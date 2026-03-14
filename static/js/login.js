// ═══════════════════════════════════════════
//  FinTracker — login.js
//  Firebase Authentication — Login Page Logic
// ═══════════════════════════════════════════

(async () => {

    // ─── Dev-mode notice element ───────────────
    const devNotice = document.getElementById('dev-mode-notice');
    const btnDevCont = document.getElementById('btn-dev-continue');

    // ─── Check if backend Firebase Admin is ready ─
    let backendFirebaseEnabled = false;
    try {
        const r = await fetch('/api/auth/status');
        const d = await r.json();
        backendFirebaseEnabled = d.firebase_enabled;
    } catch { /* network error */ }

    // ─── Try to initialise Firebase JS SDK ────────
    // The frontend SDK works even if the backend hasn't set up Admin SDK yet.
    // The backend will verify tokens only when FIREBASE_CREDENTIALS env is set.
    let auth, googleProvider;
    let frontendFirebaseReady = false;

    try {
        if (!FIREBASE_CONFIG || FIREBASE_CONFIG.apiKey === 'YOUR_API_KEY') {
            throw new Error('Firebase config not filled in.');
        }
        firebase.initializeApp(FIREBASE_CONFIG);
        auth = firebase.auth();
        googleProvider = new firebase.auth.GoogleAuthProvider();
        frontendFirebaseReady = true;
    } catch (err) {
        console.warn('Firebase frontend init failed:', err.message);
    }

    // ─── Show dev mode notice only if BOTH are unavailable ───
    if (!frontendFirebaseReady) {
        devNotice.style.display = 'flex';
        document.getElementById('btn-google').disabled = true;
        document.getElementById('btn-google').style.opacity = '.4';
        if (btnDevCont) {
            btnDevCont.addEventListener('click', (e) => { e.preventDefault(); window.location.href = '/'; });
        }
        return;  // nothing more to do — no Firebase at all
    }

    // ─── If backend lacks Admin SDK, warn but let frontend auth proceed ───
    if (!backendFirebaseEnabled) {
        devNotice.style.display = 'flex';
        // Still allow login — API calls will work in dev mode (no token check on backend)
        if (btnDevCont) {
            btnDevCont.addEventListener('click', (e) => { e.preventDefault(); window.location.href = '/'; });
        }
    }

    // ─── Auto redirect if already logged in ───────
    auth.onAuthStateChanged(user => {
        if (user) window.location.href = '/';
    });

    // ─── DOM ──────────────────────────────────────
    const tabSignin = document.getElementById('tab-signin');
    const tabSignup = document.getElementById('tab-signup');
    const formSignin = document.getElementById('signin-form');
    const formSignup = document.getElementById('signup-form');

    // ─── Toast ────────────────────────────────────
    function showToast(msg, type = 'error') {
        const el = document.getElementById('auth-toast');
        const iconMap = { error: 'error', success: 'check_circle', info: 'info', warning: 'warning' };
        el.className = `auth-toast toast-${type}`;
        el.innerHTML = `<span class="material-icons-round">${iconMap[type] || 'info'}</span> ${msg}`;
        el.style.display = 'flex';
        if (type !== 'error') setTimeout(() => { el.style.display = 'none'; }, 4500);
    }

    // ─── Tab switching ────────────────────────────
    tabSignin.addEventListener('click', () => {
        tabSignin.classList.add('active'); tabSignup.classList.remove('active');
        formSignin.classList.add('active'); formSignup.classList.remove('active');
        document.getElementById('auth-toast').style.display = 'none';
    });
    tabSignup.addEventListener('click', () => {
        tabSignup.classList.add('active'); tabSignin.classList.remove('active');
        formSignup.classList.add('active'); formSignin.classList.remove('active');
        document.getElementById('auth-toast').style.display = 'none';
    });

    // ─── Password visibility toggle ───────────────
    document.querySelectorAll('.toggle-password').forEach(btn => {
        btn.addEventListener('click', () => {
            const inp = document.getElementById(btn.getAttribute('data-target'));
            const icon = btn.querySelector('.material-icons-round');
            inp.type = inp.type === 'password' ? 'text' : 'password';
            icon.textContent = inp.type === 'password' ? 'visibility' : 'visibility_off';
        });
    });

    // ─── Loading state helper ─────────────────────
    function setLoading(btnId, loading) {
        const btn = document.getElementById(btnId);
        const text = btn.querySelector('.btn-text');
        const loader = btn.querySelector('.btn-loader');
        btn.disabled = loading;
        text.style.display = loading ? 'none' : '';
        loader.style.display = loading ? '' : 'none';
    }

    // ─── Firebase error → friendly message ────────
    function friendlyError(code) {
        const map = {
            'auth/user-not-found': 'No account found with this email.',
            'auth/wrong-password': 'Incorrect password.',
            'auth/invalid-credential': 'Invalid email or password.',
            'auth/email-already-in-use': 'An account with this email already exists.',
            'auth/weak-password': 'Password must be at least 6 characters.',
            'auth/invalid-email': 'Please enter a valid email address.',
            'auth/too-many-requests': 'Too many attempts. Please try again later.',
            'auth/network-request-failed': 'Network error. Check your connection.',
            'auth/popup-closed-by-user': 'Sign-in popup was closed.',
            'auth/operation-not-allowed': 'This sign-in method is not enabled in Firebase console.',
        };
        return map[code] || `Error: ${code}`;
    }

    // ─── SIGN IN ──────────────────────────────────
    formSignin.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('signin-email').value.trim();
        const password = document.getElementById('signin-password').value;
        setLoading('btn-signin', true);
        try {
            await auth.signInWithEmailAndPassword(email, password);
            showToast('Signed in! Redirecting…', 'success');
            setTimeout(() => { window.location.href = '/'; }, 700);
        } catch (err) {
            showToast(friendlyError(err.code), 'error');
            setLoading('btn-signin', false);
        }
    });

    // ─── REGISTER ─────────────────────────────────
    formSignup.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('signup-name').value.trim();
        const email = document.getElementById('signup-email').value.trim();
        const password = document.getElementById('signup-password').value;
        setLoading('btn-signup', true);
        try {
            const cred = await auth.createUserWithEmailAndPassword(email, password);
            if (name) await cred.user.updateProfile({ displayName: name });
            showToast('Account created! Redirecting…', 'success');
            setTimeout(() => { window.location.href = '/'; }, 900);
        } catch (err) {
            showToast(friendlyError(err.code), 'error');
            setLoading('btn-signup', false);
        }
    });

    // ─── GOOGLE SIGN IN ───────────────────────────
    document.getElementById('btn-google').addEventListener('click', async () => {
        try {
            await auth.signInWithPopup(googleProvider);
            showToast('Signed in with Google! Redirecting…', 'success');
            setTimeout(() => { window.location.href = '/'; }, 700);
        } catch (err) {
            if (err.code !== 'auth/popup-closed-by-user') {
                showToast(friendlyError(err.code), 'error');
            }
        }
    });

    // ─── FORGOT PASSWORD ──────────────────────────
    document.getElementById('btn-forgot').addEventListener('click', async () => {
        const email = document.getElementById('signin-email').value.trim();
        if (!email) { showToast('Enter your email address first.', 'error'); return; }
        try {
            await auth.sendPasswordResetEmail(email);
            showToast(`Password reset email sent to ${email}`, 'success');
        } catch (err) {
            showToast(friendlyError(err.code), 'error');
        }
    });

})();
