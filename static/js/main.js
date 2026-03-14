// ═══════════════════════════════════════════
//  FinTracker — main.js  (with Firebase Auth)
// ═══════════════════════════════════════════

// ─── Authenticated fetch wrapper ───────────
async function authHeaders() {
    if (window.FinAuth) return window.FinAuth.getAuthHeaders();
    return {};
}

async function apiFetch(url, options = {}) {
    const extraHeaders = await authHeaders();
    const headers = {
        'Content-Type': 'application/json',
        ...extraHeaders,
        ...(options.headers || {}),
    };
    return fetch(url, { ...options, headers });
}

// ─── CSV export with auth ──────────────────
async function downloadCSV() {
    const extraHeaders = await authHeaders();
    const res = await fetch('/api/export/csv', { headers: extraHeaders });
    if (!res.ok) { showToastGlobal('Export failed.', 'error'); return; }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'transactions.csv'; a.click();
    URL.revokeObjectURL(url);
}

// ─── Global toast (pre-auth) ───────────────
function showToastGlobal(msg, type = 'success') {
    const tc = document.getElementById('toast-container');
    if (!tc) { console.warn(msg); return; }
    const icons = { success: 'check_circle', error: 'error', warning: 'warning', info: 'info' };
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `<div class="toast-icon"><span class="material-icons-round">${icons[type] || 'info'}</span></div><div class="toast-msg">${msg}</div>`;
    tc.appendChild(toast);
    setTimeout(() => { toast.classList.add('fade-out'); setTimeout(() => toast.remove(), 380); }, 3200);
}

// ─────────────────────────────────────────────────────
//  MAIN APP — initialised after auth resolves
// ─────────────────────────────────────────────────────
document.addEventListener('auth:ready', () => {

    // ──────────────────────────────────────
    // STATE
    // ──────────────────────────────────────
    const state = {
        currency: localStorage.getItem('ft_currency') || 'USD',
        darkMode: localStorage.getItem('ft_dark') === 'true',
        currentPage: 1,
        perPage: 10,
        totalPages: 1,
        filters: { search: '', type: '', category: '', date_from: '', date_to: '' },
        confirmCb: null,
    };

    if (state.darkMode) document.documentElement.setAttribute('data-theme', 'dark');

    // ──────────────────────────────────────
    // CURRENCY
    // ──────────────────────────────────────
    const CURRENCIES = {
        USD: { locale: 'en-US', code: 'USD' },
        INR: { locale: 'en-IN', code: 'INR' },
        EUR: { locale: 'de-DE', code: 'EUR' },
        GBP: { locale: 'en-GB', code: 'GBP' },
        JPY: { locale: 'ja-JP', code: 'JPY' },
    };

    const formatCurrency = (amount) => {
        const c = CURRENCIES[state.currency] || CURRENCIES.USD;
        return new Intl.NumberFormat(c.locale, { style: 'currency', currency: c.code }).format(amount);
    };

    const formatDate = (d) =>
        new Date(d + 'T00:00:00').toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });

    // ──────────────────────────────────────
    // DOM SHORTCUTS
    // ──────────────────────────────────────
    const $ = (id) => document.getElementById(id);
    const $$ = (sel) => document.querySelectorAll(sel);

    // Navigation
    const navItems = $$('.nav-links li');
    const viewSections = $$('.view-section');
    const pageTitle = $('page-title');

    // Header
    const btnAddTransaction = $('btn-add-transaction');
    const btnExport = $('btn-export-csv');
    const btnSignout = $('btn-signout');
    const userBadge = $('user-badge');
    const userEmailEl = $('user-email');

    // Theme
    const darkToggle = $('dark-mode-toggle');
    const darkIcon = $('dark-mode-icon');
    const currencySelect = $('currency-select');

    // Summary
    const summaryBalance = $('summary-balance');
    const summaryIncome = $('summary-income');
    const summaryExpense = $('summary-expense');

    // Transaction modal
    const addModal = $('add-modal');
    const modalTitle = $('modal-title');
    const addForm = $('add-transaction-form');
    const txIdInput = $('transaction-id');
    const dateInput = $('date');

    // Filters
    const filterSearch = $('filter-search');
    const filterType = $('filter-type');
    const filterCategory = $('filter-category');
    const filterDateFrom = $('filter-date-from');
    const filterDateTo = $('filter-date-to');
    const btnClearFilters = $('btn-clear-filters');

    const transactionsBody = $('transactions-body');
    const paginationBar = $('pagination-bar');

    // Budgets
    const budgetMonthPicker = $('budget-month-picker');
    const budgetsGrid = $('budgets-grid');
    const budgetsEmpty = $('budgets-empty');
    const btnAddBudget = $('btn-add-budget');
    const btnAddBudget2 = $('btn-add-budget-2');
    const budgetModal = $('budget-modal');
    const budgetForm = $('budget-form');

    // Recurring
    const recurringList = $('recurring-list');
    const recurringEmpty = $('recurring-empty');
    const btnAddRecurring = $('btn-add-recurring');
    const recurringModal = $('recurring-modal');
    const recurringForm = $('recurring-form');

    // Confirm modal
    const confirmModal = $('confirm-modal');
    const btnConfirmDelete = $('btn-confirm-delete');

    let pieChart = null, barChart = null, lineChart = null;

    // ──────────────────────────────────────
    // USER DISPLAY
    // ──────────────────────────────────────
    if (window.FinAuth && window.FinAuth.user) {
        const u = window.FinAuth.user;
        if (userEmailEl) userEmailEl.textContent = u.displayName || u.email || 'Account';
        if (userBadge) userBadge.style.display = 'flex';
        if (btnSignout) btnSignout.style.display = 'flex';
    }
    if (btnSignout) {
        btnSignout.addEventListener('click', () => {
            if (window.FinAuth) window.FinAuth.signOut();
            else window.location.href = '/login';
        });
    }

    // ──────────────────────────────────────
    // TOAST SYSTEM
    // ──────────────────────────────────────
    const toastContainer = $('toast-container');
    function showToast(msg, type = 'success') {
        const icons = { success: 'check_circle', error: 'error', warning: 'warning', info: 'info' };
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        toast.innerHTML = `<div class="toast-icon"><span class="material-icons-round">${icons[type]}</span></div><div class="toast-msg">${msg}</div>`;
        toastContainer.appendChild(toast);
        setTimeout(() => { toast.classList.add('fade-out'); setTimeout(() => toast.remove(), 380); }, 3200);
    }

    // ──────────────────────────────────────
    // MODAL SYSTEM
    // ──────────────────────────────────────
    const openModal = (el) => { el.classList.add('active'); document.body.style.overflow = 'hidden'; };
    const closeModal = (el) => { el.classList.remove('active'); document.body.style.overflow = ''; };

    $$('.close-modal').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-modal');
            if (id) closeModal($(id));
        });
    });
    $$('.modal-overlay').forEach(overlay => {
        overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(overlay); });
    });

    btnConfirmDelete.addEventListener('click', () => {
        if (state.confirmCb) state.confirmCb();
        closeModal(confirmModal);
    });

    function askConfirm(title, msg, cb) {
        $('confirm-title').textContent = title;
        $('confirm-msg').textContent = msg;
        state.confirmCb = cb;
        openModal(confirmModal);
    }

    // ──────────────────────────────────────
    // NAVIGATION
    // ──────────────────────────────────────
    navItems.forEach(item => {
        item.addEventListener('click', () => {
            navItems.forEach(n => n.classList.remove('active'));
            item.classList.add('active');
            const tab = item.getAttribute('data-tab');
            viewSections.forEach(s => s.classList.remove('active'));
            $(`view-${tab}`).classList.add('active');
            pageTitle.textContent = tab.charAt(0).toUpperCase() + tab.slice(1);
            if (tab === 'dashboard') loadDashboard();
            if (tab === 'transactions') loadTransactions();
            if (tab === 'budgets') loadBudgets();
            if (tab === 'recurring') loadRecurring();
        });
    });

    // ──────────────────────────────────────
    // DARK MODE
    // ──────────────────────────────────────
    if (state.darkMode && darkIcon) darkIcon.textContent = 'light_mode';
    if (currencySelect) currencySelect.value = state.currency;

    if (darkToggle) {
        darkToggle.addEventListener('click', () => {
            state.darkMode = !state.darkMode;
            localStorage.setItem('ft_dark', state.darkMode);
            document.documentElement.setAttribute('data-theme', state.darkMode ? 'dark' : 'light');
            if (darkIcon) darkIcon.textContent = state.darkMode ? 'light_mode' : 'dark_mode';
            loadDashboard();
        });
    }

    // ──────────────────────────────────────
    // CURRENCY
    // ──────────────────────────────────────
    if (currencySelect) {
        currencySelect.addEventListener('change', () => {
            state.currency = currencySelect.value;
            localStorage.setItem('ft_currency', state.currency);
            loadDashboard();
            if ($('view-transactions') && $('view-transactions').classList.contains('active')) loadTransactions();
        });
    }

    // ──────────────────────────────────────
    // EXPORT CSV (authenticated download)
    // ──────────────────────────────────────
    if (btnExport) {
        btnExport.addEventListener('click', async () => {
            showToast('Preparing CSV download…', 'info');
            await downloadCSV();
        });
    }

    // ──────────────────────────────────────
    // TRANSACTION MODAL — open / validation
    // ──────────────────────────────────────
    function clearFormErrors() {
        ['err-amount', 'err-date', 'err-category'].forEach(id => { const e = $(id); if (e) e.textContent = ''; });
        ['amount', 'date', 'category'].forEach(id => { const e = $(id); if (e) e.classList.remove('invalid'); });
    }
    function setFieldError(fieldId, errId, msg) {
        const f = $(fieldId), e = $(errId);
        if (f) f.classList.add('invalid');
        if (e) e.textContent = msg;
    }

    function openAddModal(isEdit = false, txData = null) {
        clearFormErrors();
        if (isEdit && txData) {
            modalTitle.textContent = 'Edit Transaction';
            txIdInput.value = txData.id;
            addForm.elements['type'].value = txData.type;
            addForm.elements['amount'].value = txData.amount;
            addForm.elements['date'].value = txData.date;
            addForm.elements['category'].value = txData.category;
            addForm.elements['description'].value = txData.description || '';
        } else {
            modalTitle.textContent = 'New Transaction';
            txIdInput.value = '';
            addForm.reset();
            if (dateInput) dateInput.valueAsDate = new Date();
            const expRadio = addForm.querySelector('input[value="expense"]');
            if (expRadio) expRadio.checked = true;
        }
        openModal(addModal);
    }

    if (btnAddTransaction) btnAddTransaction.addEventListener('click', () => openAddModal(false));

    // ──────────────────────────────────────
    // TRANSACTION — Submit (add / edit)
    // ──────────────────────────────────────
    addForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        clearFormErrors();
        const formData = new FormData(addForm);
        const txId = formData.get('id');
        let valid = true;
        if (!formData.get('amount') || parseFloat(formData.get('amount')) <= 0) {
            setFieldError('amount', 'err-amount', 'Enter a valid amount greater than 0');
            valid = false;
        }
        if (!formData.get('date')) {
            setFieldError('date', 'err-date', 'Date is required');
            valid = false;
        }
        if (!formData.get('category').trim()) {
            setFieldError('category', 'err-category', 'Category is required');
            valid = false;
        }
        if (!valid) return;

        const payload = {
            type: formData.get('type'),
            amount: parseFloat(formData.get('amount')),
            date: formData.get('date'),
            category: formData.get('category').trim(),
            description: formData.get('description').trim(),
        };

        const isEdit = !!txId;
        const btn = $('btn-save-transaction');
        btn.disabled = true;
        btn.textContent = 'Saving…';

        try {
            const res = await apiFetch(isEdit ? `/api/transactions/${txId}` : '/api/transactions', {
                method: isEdit ? 'PUT' : 'POST',
                body: JSON.stringify(payload),
            });
            const data = await res.json();
            if (res.ok) {
                closeModal(addModal);
                showToast(isEdit ? 'Transaction updated!' : 'Transaction added!', 'success');
                loadDashboard();
                if ($('view-transactions') && $('view-transactions').classList.contains('active')) loadTransactions();
            } else {
                showToast(data.error || 'Failed to save.', 'error');
            }
        } catch {
            showToast('Network error. Please try again.', 'error');
        } finally {
            btn.disabled = false;
            btn.innerHTML = '<span class="material-icons-round">save</span> Save';
        }
    });

    // ──────────────────────────────────────
    // TRANSACTIONS — Load with filters & pagination
    // ──────────────────────────────────────
    function buildFilterParams() {
        const p = new URLSearchParams();
        p.set('page', state.currentPage);
        p.set('per_page', state.perPage);
        if (state.filters.search) p.set('search', state.filters.search);
        if (state.filters.type) p.set('type', state.filters.type);
        if (state.filters.category) p.set('category', state.filters.category);
        if (state.filters.date_from) p.set('date_from', state.filters.date_from);
        if (state.filters.date_to) p.set('date_to', state.filters.date_to);
        return p.toString();
    }

    async function loadTransactions() {
        try {
            const res = await apiFetch(`/api/transactions?${buildFilterParams()}`);
            const json = await res.json();
            renderTable(json.data || []);
            state.totalPages = json.pages || 1;
            renderPagination(json.total || 0);
        } catch {
            showToast('Failed to load transactions.', 'error');
        }
    }

    function renderTable(data) {
        transactionsBody.innerHTML = '';
        if (!data.length) {
            transactionsBody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:2.5rem;">
                No transactions found. ${state.filters.search || state.filters.type ? 'Try adjusting filters.' : 'Add your first transaction!'}
            </td></tr>`;
            return;
        }
        data.forEach(item => {
            const isIncome = item.type === 'income';
            const sign = isIncome ? '+' : '-';
            const colorCls = isIncome ? 'text-positive' : 'text-negative';
            const recurIcon = item.is_recurring ?
                `<span class="recurring-tag"><span class="material-icons-round">repeat</span></span>` : '';
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${formatDate(item.date)}</td>
                <td style="font-weight:500">${item.description || '—'}${recurIcon}</td>
                <td>${item.category}</td>
                <td><span class="type-badge badge-${item.type}">${item.type}</span></td>
                <td class="amount-col ${colorCls}">${sign}${formatCurrency(item.amount)}</td>
                <td class="actions-col">
                    <div class="table-actions">
                        <button class="action-btn edit-btn" title="Edit" data-tx='${JSON.stringify(item)}'>
                            <span class="material-icons-round">edit</span>
                        </button>
                        <button class="action-btn delete-btn" title="Delete" data-id="${item.id}">
                            <span class="material-icons-round">delete</span>
                        </button>
                    </div>
                </td>`;
            tr.querySelector('.edit-btn').addEventListener('click', (ev) => {
                const tx = JSON.parse(ev.currentTarget.getAttribute('data-tx'));
                openAddModal(true, tx);
            });
            tr.querySelector('.delete-btn').addEventListener('click', (ev) => {
                const id = ev.currentTarget.getAttribute('data-id');
                askConfirm('Delete Transaction?', 'This action cannot be undone.', () => deleteTransaction(id));
            });
            transactionsBody.appendChild(tr);
        });
    }

    async function deleteTransaction(id) {
        try {
            const res = await apiFetch(`/api/transactions/${id}`, { method: 'DELETE' });
            if (res.ok) {
                showToast('Transaction deleted.', 'success');
                loadDashboard();
                loadTransactions();
            } else {
                const d = await res.json();
                showToast(d.error || 'Failed to delete.', 'error');
            }
        } catch { showToast('Network error.', 'error'); }
    }

    // ──────────────────────────────────────
    // PAGINATION
    // ──────────────────────────────────────
    function renderPagination(total) {
        paginationBar.innerHTML = '';
        if (state.totalPages <= 1) return;

        const addBtn = (label, page, isActive = false, disabled = false, isIcon = false) => {
            const btn = document.createElement('button');
            btn.className = `page-btn${isActive ? ' active' : ''}`;
            btn.disabled = disabled;
            btn.innerHTML = isIcon ? `<span class="material-icons-round" style="font-size:1rem">${label}</span>` : label;
            btn.addEventListener('click', () => { state.currentPage = page; loadTransactions(); });
            paginationBar.appendChild(btn);
        };

        const info = document.createElement('span');
        info.className = 'page-info';
        info.textContent = `${total} record${total !== 1 ? 's' : ''}`;

        addBtn('chevron_left', state.currentPage - 1, false, state.currentPage <= 1, true);
        const maxPages = 5;
        let start = Math.max(1, state.currentPage - Math.floor(maxPages / 2));
        let end = Math.min(state.totalPages, start + maxPages - 1);
        if (end - start + 1 < maxPages) start = Math.max(1, end - maxPages + 1);

        if (start > 1) {
            addBtn(1, 1);
            if (start > 2) { const sp = document.createElement('span'); sp.className = 'page-info'; sp.textContent = '…'; paginationBar.appendChild(sp); }
        }
        for (let i = start; i <= end; i++) addBtn(i, i, i === state.currentPage);
        if (end < state.totalPages) {
            if (end < state.totalPages - 1) { const sp = document.createElement('span'); sp.className = 'page-info'; sp.textContent = '…'; paginationBar.appendChild(sp); }
            addBtn(state.totalPages, state.totalPages);
        }
        paginationBar.appendChild(info);
        addBtn('chevron_right', state.currentPage + 1, false, state.currentPage >= state.totalPages, true);
    }

    // ──────────────────────────────────────
    // FILTERS
    // ──────────────────────────────────────
    let filterTimer;
    const applyFilters = () => {
        state.currentPage = 1;
        state.filters.search = filterSearch.value.trim();
        state.filters.type = filterType.value;
        state.filters.category = filterCategory.value.trim();
        state.filters.date_from = filterDateFrom.value;
        state.filters.date_to = filterDateTo.value;
        loadTransactions();
    };

    [filterSearch, filterCategory].forEach(el => el.addEventListener('input', () => {
        clearTimeout(filterTimer); filterTimer = setTimeout(applyFilters, 350);
    }));
    [filterType, filterDateFrom, filterDateTo].forEach(el => el.addEventListener('change', applyFilters));

    btnClearFilters.addEventListener('click', () => {
        [filterSearch, filterCategory].forEach(el => { el.value = ''; });
        [filterType, filterDateFrom, filterDateTo].forEach(el => { el.value = ''; });
        state.filters = { search: '', type: '', category: '', date_from: '', date_to: '' };
        state.currentPage = 1;
        loadTransactions();
    });

    // ──────────────────────────────────────
    // DASHBOARD — Summary + Charts
    // ──────────────────────────────────────
    async function loadDashboard() {
        try {
            const [sumRes, monthlyRes] = await Promise.all([
                apiFetch('/api/summary'),
                apiFetch('/api/monthly'),
            ]);
            const sumData = await sumRes.json();
            const monthlyData = await monthlyRes.json();

            summaryBalance.textContent = formatCurrency(sumData.balance);
            summaryIncome.textContent = formatCurrency(sumData.total_income);
            summaryExpense.textContent = formatCurrency(sumData.total_expense);
            summaryBalance.style.color = sumData.balance >= 0 ? 'var(--primary)' : 'var(--expense)';

            renderCharts(sumData.expenses_by_category || {}, monthlyData || []);
        } catch {
            showToast('Failed to load dashboard data.', 'error');
        }
    }

    const chartColors = () => ['#4f46e5', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316', '#84cc16', '#14b8a6'];

    function renderCharts(catData, monthlyData) {
        const isDark = state.darkMode;
        const gridColor = isDark ? 'rgba(255,255,255,.08)' : '#e5e7eb';
        const labelClr = isDark ? '#94a3b8' : '#6b7280';

        Chart.defaults.font.family = "'Inter', sans-serif";
        Chart.defaults.color = labelClr;

        if (pieChart) pieChart.destroy();
        if (barChart) barChart.destroy();
        if (lineChart) lineChart.destroy();

        const cats = Object.keys(catData);
        const amounts = Object.values(catData);
        const colors = chartColors();

        // Doughnut
        const ctxPie = $('categoryPieChart').getContext('2d');
        pieChart = new Chart(ctxPie, {
            type: 'doughnut',
            data: { labels: cats, datasets: [{ data: amounts, backgroundColor: colors, borderWidth: 0, hoverOffset: 6 }] },
            options: {
                responsive: true, maintainAspectRatio: false, cutout: '68%',
                plugins: {
                    legend: { position: 'right', labels: { boxWidth: 12, usePointStyle: true, padding: 14 } },
                    tooltip: { callbacks: { label: (ctx) => ` ${ctx.label}: ${formatCurrency(ctx.raw)}` } },
                },
            },
        });

        // Bar
        const ctxBar = $('categoryBarChart').getContext('2d');
        barChart = new Chart(ctxBar, {
            type: 'bar',
            data: { labels: cats, datasets: [{ label: 'Amount', data: amounts, backgroundColor: colors.map(c => c + 'cc'), borderRadius: 8, borderSkipped: false }] },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => ` ${formatCurrency(ctx.raw)}` } } },
                scales: {
                    y: { beginAtZero: true, grid: { color: gridColor }, ticks: { callback: (v) => formatCurrency(v) } },
                    x: { grid: { display: false } },
                },
            },
        });

        // Monthly Line
        if (monthlyData.length) {
            const ctxLine = $('monthlyLineChart').getContext('2d');
            lineChart = new Chart(ctxLine, {
                type: 'line',
                data: {
                    labels: monthlyData.map(m => m.month),
                    datasets: [
                        { label: 'Income', data: monthlyData.map(m => m.income), borderColor: '#10b981', backgroundColor: 'rgba(16,185,129,.15)', fill: true, tension: .4, borderWidth: 2.5, pointRadius: 4, pointHoverRadius: 7 },
                        { label: 'Expense', data: monthlyData.map(m => m.expense), borderColor: '#ef4444', backgroundColor: 'rgba(239,68,68,.12)', fill: true, tension: .4, borderWidth: 2.5, pointRadius: 4, pointHoverRadius: 7 },
                    ],
                },
                options: {
                    responsive: true, maintainAspectRatio: false,
                    plugins: {
                        legend: { position: 'top', labels: { usePointStyle: true } },
                        tooltip: { callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${formatCurrency(ctx.raw)}` } },
                    },
                    scales: {
                        y: { beginAtZero: true, grid: { color: gridColor }, ticks: { callback: (v) => formatCurrency(v) } },
                        x: { grid: { display: false } },
                    },
                    interaction: { mode: 'index', intersect: false },
                },
            });
        }
    }

    // ──────────────────────────────────────
    // BUDGETS
    // ──────────────────────────────────────
    const todayYM = new Date().toISOString().slice(0, 7);
    if (budgetMonthPicker) budgetMonthPicker.value = todayYM;

    if (btnAddBudget) btnAddBudget.addEventListener('click', () => openModal(budgetModal));
    if (btnAddBudget2) btnAddBudget2.addEventListener('click', () => openModal(budgetModal));
    if (budgetMonthPicker) budgetMonthPicker.addEventListener('change', loadBudgets);

    async function loadBudgets() {
        const month = (budgetMonthPicker && budgetMonthPicker.value) || todayYM;
        try {
            const res = await apiFetch(`/api/budgets?month=${month}`);
            const data = await res.json();
            budgetsGrid.innerHTML = '';
            if (!data.length) {
                budgetsEmpty.style.display = '';
                budgetsGrid.style.display = 'none';
            } else {
                budgetsEmpty.style.display = 'none';
                budgetsGrid.style.display = '';
                data.forEach(renderBudgetCard);
            }
        } catch { showToast('Failed to load budgets.', 'error'); }
    }

    function renderBudgetCard(b) {
        const pct = Math.min(b.percentage, 100);
        const fillCls = pct >= 90 ? 'fill-danger' : pct >= 70 ? 'fill-warning' : 'fill-safe';
        const card = document.createElement('div');
        card.className = 'budget-card';
        card.innerHTML = `
            <div class="budget-card-header">
                <h4>${b.category}</h4>
                <button class="action-btn delete-btn" data-bid="${b.id}" title="Remove budget">
                    <span class="material-icons-round">delete</span>
                </button>
            </div>
            <div class="budget-amounts">
                <span>Spent: <strong class="spent">${formatCurrency(b.spent)}</strong></span>
                <span>Limit: ${formatCurrency(b.amount)}</span>
            </div>
            <div class="budget-progress">
                <div class="budget-progress-fill ${fillCls}" style="width:${pct}%"></div>
            </div>
            <div class="budget-pct">${b.percentage}% used · ${b.remaining >= 0
                ? formatCurrency(b.remaining) + ' left'
                : formatCurrency(Math.abs(b.remaining)) + ' over budget!'}</div>`;
        card.querySelector('.delete-btn').addEventListener('click', () => {
            askConfirm('Remove Budget?', `Remove the "${b.category}" budget?`, async () => {
                await apiFetch(`/api/budgets/${b.id}`, { method: 'DELETE' });
                showToast('Budget removed.', 'success');
                loadBudgets();
            });
        });
        budgetsGrid.appendChild(card);
    }

    budgetForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const month = (budgetMonthPicker && budgetMonthPicker.value) || todayYM;
        const category = $('budget-category').value.trim();
        const amount = parseFloat($('budget-amount').value);
        if (!category || isNaN(amount) || amount <= 0) {
            showToast('Please fill in all fields correctly.', 'warning');
            return;
        }
        try {
            const res = await apiFetch('/api/budgets', {
                method: 'POST',
                body: JSON.stringify({ category, amount, month }),
            });
            const d = await res.json();
            if (res.ok) {
                closeModal(budgetModal);
                budgetForm.reset();
                showToast('Budget saved!', 'success');
                loadBudgets();
            } else { showToast(d.error, 'error'); }
        } catch { showToast('Network error.', 'error'); }
    });

    // ──────────────────────────────────────
    // RECURRING TRANSACTIONS
    // ──────────────────────────────────────
    if (btnAddRecurring) {
        btnAddRecurring.addEventListener('click', () => {
            recurringForm.reset();
            const nd = $('r-next-date');
            if (nd) nd.valueAsDate = new Date();
            openModal(recurringModal);
        });
    }

    async function loadRecurring() {
        try {
            const res = await apiFetch('/api/recurring');
            const data = await res.json();
            recurringList.innerHTML = '';
            const active = data.filter(r => r.active);
            if (!active.length) {
                recurringEmpty.style.display = '';
                recurringList.style.display = 'none';
            } else {
                recurringEmpty.style.display = 'none';
                recurringList.style.display = '';
                active.forEach(renderRecurringItem);
            }
        } catch { showToast('Failed to load recurring transactions.', 'error'); }
    }

    function renderRecurringItem(r) {
        const isIncome = r.type === 'income';
        const item = document.createElement('div');
        item.className = 'recurring-item';
        item.innerHTML = `
            <div class="recurring-icon ${isIncome ? 'ri-income' : 'ri-expense'}">
                <span class="material-icons-round">repeat</span>
            </div>
            <div class="recurring-info">
                <h4>${r.category}${r.description ? ' — ' + r.description : ''}</h4>
                <p>Next: ${formatDate(r.next_date)} &nbsp;·&nbsp; <span class="freq-badge">${r.frequency}</span></p>
            </div>
            <span class="recurring-amount ${isIncome ? 'ri-income-amt' : 'ri-expense-amt'}">
                ${isIncome ? '+' : '-'}${formatCurrency(r.amount)}
            </span>
            <button class="action-btn delete-btn" data-rid="${r.id}" title="Deactivate">
                <span class="material-icons-round">delete</span>
            </button>`;
        item.querySelector('.delete-btn').addEventListener('click', () => {
            askConfirm('Remove Recurring?', `Deactivate this recurring ${r.category} transaction?`, async () => {
                await apiFetch(`/api/recurring/${r.id}`, { method: 'DELETE' });
                showToast('Recurring transaction removed.', 'success');
                loadRecurring();
            });
        });
        recurringList.appendChild(item);
    }

    recurringForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = {
            type: recurringForm.elements['r-type'].value,
            amount: parseFloat($('r-amount').value),
            frequency: $('r-frequency').value,
            category: $('r-category').value.trim(),
            next_date: $('r-next-date').value,
            description: $('r-description').value.trim(),
        };
        if (!payload.category || isNaN(payload.amount) || payload.amount <= 0 || !payload.next_date) {
            showToast('Please fill all required fields.', 'warning');
            return;
        }
        try {
            const res = await apiFetch('/api/recurring', {
                method: 'POST',
                body: JSON.stringify(payload),
            });
            const d = await res.json();
            if (res.ok) {
                closeModal(recurringModal);
                recurringForm.reset();
                showToast('Recurring transaction added!', 'success');
                loadRecurring();
            } else { showToast(d.error, 'error'); }
        } catch { showToast('Network error.', 'error'); }
    });

    // ──────────────────────────────────────
    // INIT — load first view
    // ──────────────────────────────────────
    loadDashboard();
    loadTransactions();

}); // end auth:ready
