// ═══════════════════════════════════════════
//  FIREBASE CONFIGURATION — FinTracker
//  Using Firebase compat SDK (loaded via CDN)
// ═══════════════════════════════════════════

window.FIREBASE_CONFIG = {
    apiKey: "AIzaSyASN2eoTYzwhdjRhAZLv3QBVrrQUzhu0EE",
    authDomain: "expense-tracker-b672a.firebaseapp.com",
    projectId: "expense-tracker-b672a",
    storageBucket: "expense-tracker-b672a.firebasestorage.app",
    messagingSenderId: "605418861115",
    appId: "1:605418861115:web:90d0bed9d10925c490a21e",
    measurementId: "G-1RN2MM155D"
};

// API base URL — empty string means relative (works for both local + Render)
// If hosting frontend separately on Vercel, set to your Render backend URL:
// const API_BASE_URL = "https://your-fintracker.onrender.com";
const API_BASE_URL = '';
