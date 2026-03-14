from flask import Flask, render_template, request, jsonify, Response, g
from flask_cors import CORS
from flask_sqlalchemy import SQLAlchemy
from functools import wraps
import os, uuid, csv, io, json
from datetime import datetime, date

app = Flask(__name__)
CORS(app, resources={r"/api/*": {"origins": "*"}})

# ─────────────────────────────────────────────
# DATABASE CONFIG (SQLite locally, PostgreSQL on Render/Vercel)
# ─────────────────────────────────────────────
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATABASE_URL = os.environ.get('DATABASE_URL', f"sqlite:///{os.path.join(BASE_DIR, 'finance.db')}")

# Fix for older Render PostgreSQL URLs (postgres:// → postgresql://)
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)

app.config['SQLALCHEMY_DATABASE_URI'] = DATABASE_URL
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False

db = SQLAlchemy(app)

# ─────────────────────────────────────────────
# FIREBASE ADMIN INIT
# ─────────────────────────────────────────────
FIREBASE_ENABLED = False

def init_firebase():
    global FIREBASE_ENABLED
    try:
        import firebase_admin
        from firebase_admin import credentials

        cred_json = os.environ.get('FIREBASE_CREDENTIALS')
        sa_path   = os.path.join(BASE_DIR, 'serviceAccountKey.json')

        if cred_json:
            cred = credentials.Certificate(json.loads(cred_json))
        elif os.path.exists(sa_path):
            cred = credentials.Certificate(sa_path)
        else:
            print("⚠️  Firebase credentials not found — running in DEV mode (no auth).")
            return

        firebase_admin.initialize_app(cred)
        FIREBASE_ENABLED = True
        print("✅ Firebase Admin SDK ready.")
    except Exception as exc:
        print(f"❌ Firebase init failed: {exc}")

init_firebase()

# ─────────────────────────────────────────────
# AUTH HELPERS
# ─────────────────────────────────────────────
DEV_USER_ID = 'dev-user-local'

def _verify_token(token: str):
    """Verify Firebase ID token and return uid, or raise Exception."""
    from firebase_admin import auth as fb_auth
    decoded = fb_auth.verify_id_token(token)
    return decoded['uid']

def get_current_user():
    """Return (uid, email) tuple. If Firebase disabled returns dev placeholder."""
    if not FIREBASE_ENABLED:
        return DEV_USER_ID, 'dev@localhost'

    auth_header = request.headers.get('Authorization', '')
    if not auth_header.startswith('Bearer '):
        return None, None

    token = auth_header[7:]
    try:
        uid = _verify_token(token)
        return uid, None
    except Exception:
        return None, None

def require_auth(f):
    """Route decorator — enforces authentication."""
    @wraps(f)
    def decorated(*args, **kwargs):
        uid, _ = get_current_user()
        if uid is None:
            return jsonify({'error': 'Unauthorized. Please log in.'}), 401
        g.user_id = uid
        return f(*args, **kwargs)
    return decorated

# ─────────────────────────────────────────────
# MODELS
# ─────────────────────────────────────────────

class Transaction(db.Model):
    __tablename__ = 'transactions'
    id            = db.Column(db.String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id       = db.Column(db.String(128), nullable=False, index=True)
    date          = db.Column(db.String(10),  nullable=False)
    amount        = db.Column(db.Float,       nullable=False)
    type          = db.Column(db.String(10),  nullable=False)
    category      = db.Column(db.String(100), nullable=False)
    description   = db.Column(db.String(255), default='')
    is_recurring  = db.Column(db.Boolean, default=False)
    recurring_id  = db.Column(db.String(36),  nullable=True)

    def to_dict(self):
        return dict(id=self.id, date=self.date, amount=self.amount, type=self.type,
                    category=self.category, description=self.description,
                    is_recurring=self.is_recurring, recurring_id=self.recurring_id)


class Budget(db.Model):
    __tablename__ = 'budgets'
    id       = db.Column(db.Integer, primary_key=True, autoincrement=True)
    user_id  = db.Column(db.String(128), nullable=False, index=True)
    category = db.Column(db.String(100), nullable=False)
    amount   = db.Column(db.Float,       nullable=False)
    month    = db.Column(db.String(7),   nullable=False)

    def to_dict(self):
        return dict(id=self.id, category=self.category, amount=self.amount, month=self.month)


class RecurringTransaction(db.Model):
    __tablename__ = 'recurring_transactions'
    id          = db.Column(db.String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id     = db.Column(db.String(128), nullable=False, index=True)
    amount      = db.Column(db.Float,       nullable=False)
    type        = db.Column(db.String(10),  nullable=False)
    category    = db.Column(db.String(100), nullable=False)
    description = db.Column(db.String(255), default='')
    frequency   = db.Column(db.String(20),  nullable=False)
    next_date   = db.Column(db.String(10),  nullable=False)
    active      = db.Column(db.Boolean,     default=True)

    def to_dict(self):
        return dict(id=self.id, amount=self.amount, type=self.type, category=self.category,
                    description=self.description, frequency=self.frequency,
                    next_date=self.next_date, active=self.active)

# ─────────────────────────────────────────────
# HELPERS
# ─────────────────────────────────────────────

def validate_tx_payload(d):
    try:
        amount = float(d.get('amount', 0))
        if amount <= 0:
            return None, 'Amount must be > 0'
        datetime.strptime(d.get('date', ''), "%Y-%m-%d")
    except (ValueError, TypeError):
        return None, 'Invalid date or amount'
    t = d.get('type', '')
    if t not in ('income', 'expense'):
        return None, 'Type must be income or expense'
    cat = d.get('category', '').strip()
    if not cat:
        return None, 'Category is required'
    return dict(amount=amount, date=d['date'], type=t, category=cat,
                description=d.get('description', '').strip(),
                is_recurring=d.get('is_recurring', False),
                recurring_id=d.get('recurring_id')), None

# ─────────────────────────────────────────────
# PAGES
# ─────────────────────────────────────────────

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/login')
def login_page():
    return render_template('login.html')

# ─────────────────────────────────────────────
# AUTH STATUS ENDPOINT
# ─────────────────────────────────────────────

@app.route('/api/auth/status', methods=['GET'])
def auth_status():
    return jsonify({'firebase_enabled': FIREBASE_ENABLED})

# ─────────────────────────────────────────────
# TRANSACTIONS
# ─────────────────────────────────────────────

@app.route('/api/transactions', methods=['GET'])
@require_auth
def get_transactions():
    q = Transaction.query.filter_by(user_id=g.user_id)

    t_type    = request.args.get('type')
    category  = request.args.get('category')
    date_from = request.args.get('date_from')
    date_to   = request.args.get('date_to')
    search    = request.args.get('search', '').strip()
    page      = int(request.args.get('page', 1))
    per_page  = int(request.args.get('per_page', 10))

    if t_type:    q = q.filter(Transaction.type == t_type)
    if category:  q = q.filter(Transaction.category.ilike(f'%{category}%'))
    if date_from: q = q.filter(Transaction.date >= date_from)
    if date_to:   q = q.filter(Transaction.date <= date_to)
    if search:    q = q.filter(
        (Transaction.description.ilike(f'%{search}%')) |
        (Transaction.category.ilike(f'%{search}%'))
    )

    q     = q.order_by(Transaction.date.desc())
    total = q.count()
    items = q.offset((page - 1) * per_page).limit(per_page).all()

    return jsonify(dict(data=[t.to_dict() for t in items],
                        total=total, page=page, per_page=per_page,
                        pages=max(1, (total + per_page - 1) // per_page)))


@app.route('/api/transactions', methods=['POST'])
@require_auth
def add_transaction():
    payload, err = validate_tx_payload(request.json)
    if err: return jsonify({'error': err}), 400
    t = Transaction(user_id=g.user_id, **payload)
    db.session.add(t); db.session.commit()
    return jsonify({'message': 'Transaction added', 'transaction': t.to_dict()}), 201


@app.route('/api/transactions/<tid>', methods=['PUT'])
@require_auth
def update_transaction(tid):
    t = Transaction.query.filter_by(id=tid, user_id=g.user_id).first()
    if not t: return jsonify({'error': 'Not found'}), 404
    payload, err = validate_tx_payload(request.json)
    if err: return jsonify({'error': err}), 400
    for k, v in payload.items(): setattr(t, k, v)
    db.session.commit()
    return jsonify({'message': 'Updated', 'transaction': t.to_dict()})


@app.route('/api/transactions/<tid>', methods=['DELETE'])
@require_auth
def delete_transaction(tid):
    t = Transaction.query.filter_by(id=tid, user_id=g.user_id).first()
    if not t: return jsonify({'error': 'Not found'}), 404
    db.session.delete(t); db.session.commit()
    return jsonify({'message': 'Deleted'})

# ─────────────────────────────────────────────
# SUMMARY & CHARTS
# ─────────────────────────────────────────────

@app.route('/api/summary', methods=['GET'])
@require_auth
def get_summary():
    all_t = Transaction.query.filter_by(user_id=g.user_id).all()
    income  = sum(t.amount for t in all_t if t.type == 'income')
    expense = sum(t.amount for t in all_t if t.type == 'expense')
    by_cat  = {}
    for t in all_t:
        if t.type == 'expense':
            by_cat[t.category] = by_cat.get(t.category, 0) + t.amount
    return jsonify(dict(total_income=income, total_expense=expense,
                        balance=income - expense, expenses_by_category=by_cat))


@app.route('/api/monthly', methods=['GET'])
@require_auth
def get_monthly():
    all_t = Transaction.query.filter_by(user_id=g.user_id).order_by(Transaction.date).all()
    m = {}
    for t in all_t:
        k = t.date[:7]
        if k not in m: m[k] = {'income': 0, 'expense': 0}
        m[k][t.type] += t.amount
    sorted_months = sorted(m.keys())[-12:]
    return jsonify([{'month': k, **m[k]} for k in sorted_months])


@app.route('/api/categories', methods=['GET'])
@require_auth
def get_categories():
    rows = db.session.query(Transaction.category).filter_by(user_id=g.user_id).distinct().all()
    return jsonify([r[0] for r in rows])

# ─────────────────────────────────────────────
# BUDGETS
# ─────────────────────────────────────────────

@app.route('/api/budgets', methods=['GET'])
@require_auth
def get_budgets():
    month   = request.args.get('month', date.today().strftime('%Y-%m'))
    budgets = Budget.query.filter_by(user_id=g.user_id, month=month).all()
    result  = []
    for b in budgets:
        spent = db.session.query(db.func.sum(Transaction.amount)).filter(
            Transaction.user_id   == g.user_id,
            Transaction.category  == b.category,
            Transaction.type      == 'expense',
            Transaction.date.like(f'{month}%')
        ).scalar() or 0
        d = b.to_dict()
        d['spent']      = spent
        d['remaining']  = b.amount - spent
        d['percentage'] = round((spent / b.amount) * 100, 1) if b.amount else 0
        result.append(d)
    return jsonify(result)


@app.route('/api/budgets', methods=['POST'])
@require_auth
def set_budget():
    data     = request.json
    category = data.get('category', '').strip()
    month    = data.get('month', date.today().strftime('%Y-%m'))
    try:
        amount = float(data.get('amount', 0))
        if amount <= 0: return jsonify({'error': 'Amount must be > 0'}), 400
    except (ValueError, TypeError):
        return jsonify({'error': 'Invalid amount'}), 400

    existing = Budget.query.filter_by(user_id=g.user_id, category=category, month=month).first()
    if existing:
        existing.amount = amount
    else:
        db.session.add(Budget(user_id=g.user_id, category=category, amount=amount, month=month))
    db.session.commit()
    return jsonify({'message': 'Budget saved'})


@app.route('/api/budgets/<int:bid>', methods=['DELETE'])
@require_auth
def delete_budget(bid):
    b = Budget.query.filter_by(id=bid, user_id=g.user_id).first()
    if not b: return jsonify({'error': 'Not found'}), 404
    db.session.delete(b); db.session.commit()
    return jsonify({'message': 'Budget deleted'})

# ─────────────────────────────────────────────
# RECURRING
# ─────────────────────────────────────────────

@app.route('/api/recurring', methods=['GET'])
@require_auth
def get_recurring():
    return jsonify([r.to_dict() for r in RecurringTransaction.query.filter_by(user_id=g.user_id).all()])


@app.route('/api/recurring', methods=['POST'])
@require_auth
def add_recurring():
    d = request.json
    try:
        amount = float(d.get('amount', 0))
        if amount <= 0: return jsonify({'error': 'Amount must be > 0'}), 400
        datetime.strptime(d.get('next_date', ''), "%Y-%m-%d")
    except (ValueError, TypeError):
        return jsonify({'error': 'Invalid amount or date'}), 400
    freq = d.get('frequency', 'monthly')
    if freq not in ('daily', 'weekly', 'monthly'):
        return jsonify({'error': 'Invalid frequency'}), 400
    r = RecurringTransaction(user_id=g.user_id, amount=amount, type=d.get('type','expense'),
                             category=d.get('category','').strip(),
                             description=d.get('description','').strip(),
                             frequency=freq, next_date=d['next_date'], active=True)
    db.session.add(r); db.session.commit()
    return jsonify({'message': 'Recurring added', 'recurring': r.to_dict()}), 201


@app.route('/api/recurring/<rid>', methods=['DELETE'])
@require_auth
def delete_recurring(rid):
    r = RecurringTransaction.query.filter_by(id=rid, user_id=g.user_id).first()
    if not r: return jsonify({'error': 'Not found'}), 404
    r.active = False; db.session.commit()
    return jsonify({'message': 'Deactivated'})

# ─────────────────────────────────────────────
# EXPORT
# ─────────────────────────────────────────────

@app.route('/api/export/csv', methods=['GET'])
@require_auth
def export_csv():
    items = Transaction.query.filter_by(user_id=g.user_id).order_by(Transaction.date.desc()).all()
    out   = io.StringIO()
    w     = csv.writer(out)
    w.writerow(['Date', 'Description', 'Category', 'Type', 'Amount'])
    for t in items:
        w.writerow([t.date, t.description, t.category, t.type, t.amount])
    out.seek(0)
    return Response(out.getvalue(), mimetype='text/csv',
                    headers={'Content-Disposition': 'attachment; filename=transactions.csv'})

# ─────────────────────────────────────────────
# STARTUP
# ─────────────────────────────────────────────

with app.app_context():
    db.create_all()

if __name__ == '__main__':
    app.run(debug=True, port=3000)
