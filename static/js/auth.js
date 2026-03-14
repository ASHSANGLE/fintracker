// ═══════════════════════════════════════════
//  FinTracker — auth.js
//  Firebase Auth state management
//  Runs on EVERY page (loaded in <head>)
// ═══════════════════════════════════════════

window.FinAuth = {
    user: null,
    idToken: null,
    firebaseEnabled: false,   // true when frontend Firebase SDK is ready

    /** Returns Authorization header if user is logged in via Firebase. */
    async getAuthHeaders() {
        if (!this.firebaseEnabled || !this.user) return {};
        try {
            this.idToken = await this.user.getIdToken(false);
            return { 'Authorization': `Bearer ${this.idToken}` };
        } catch {
            return {};
        }
    },

    /** Sign out and redirect to /login. */
    async signOut() {
        if (this.firebaseEnabled && window._fbAuth) {
            await window._fbAuth.signOut();
        }
        window.location.href = '/login';
    }
};

// ─────────────────────────────────────────────
// Bootstrap auth on page load
// ─────────────────────────────────────────────
(async function initAuth() {

    // ── 1. Try to initialise Firebase frontend SDK ──
    let firebaseReady = false;

    try {
        if (!window.FIREBASE_CONFIG || FIREBASE_CONFIG.apiKey === 'YOUR_API_KEY') {
            throw new Error('Firebase config not set.');
        }
        // Only init once (guard against double-load)
        if (!firebase.apps.length) {
            firebase.initializeApp(FIREBASE_CONFIG);
        }
        window._fbAuth = firebase.auth();
        firebaseReady = true;
        window.FinAuth.firebaseEnabled = true;
    } catch (err) {
        console.warn('🔓 Firebase SDK not initialised — dev mode:', err.message);
    }

    // ── 2. No Firebase config → dev mode, fire immediately ──
    if (!firebaseReady) {
        console.warn('🔓 Running in dev mode — no Firebase auth enforced.');
        document.dispatchEvent(new Event('auth:ready'));
        return;
    }

    // ── 3. Firebase ready: listen for auth state ──
    window._fbAuth.onAuthStateChanged(async (user) => {
        if (user) {
            // ✅ Logged in
            window.FinAuth.user = user;
            window.FinAuth.idToken = await user.getIdToken();

            // On login page with valid user → redirect to dashboard
            if (window.location.pathname === '/login') {
                window.location.href = '/';
                return;
            }
            // Fire ready event so main.js can initialise
            document.dispatchEvent(new Event('auth:ready'));

        } else {
            // 🚫 Not logged in
            window.FinAuth.user = null;
            window.FinAuth.idToken = null;

            // Redirect to login from protected pages
            if (window.location.pathname !== '/login') {
                window.location.href = '/login';
            }
            // On login page — nothing to do, login.js handles it
        }
    });

})();
