// Firebase bootstrap (ES module). Pages import { auth, db } from "./fb.js".
// On localhost with ?emulator=1 (remembered for the tab) it talks to the local emulators, never to production.
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, connectAuthEmulator } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { initializeFirestore, connectFirestoreEmulator } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const app = initializeApp(window.FIREBASE_CONFIG);
export { app };
export const auth = getAuth(app);
// Safari on iPads (and some networks, VPNs and content blockers) can't keep Firestore's default streaming connection open and
// report "offline". Auto-detect lets the SDK fall back to plain long-polling there, which works everywhere.
export const db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true });

const local = ["localhost", "127.0.0.1"].includes(location.hostname);
if (local && new URLSearchParams(location.search).has("emulator")) sessionStorage.setItem("bwmb.emulator", "1");
export const usingEmulator = local && sessionStorage.getItem("bwmb.emulator") === "1";
if (usingEmulator) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
}

export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
