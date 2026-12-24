/* Push notification sender. Runs from the GitHub Actions schedule (.github/workflows/notify.yml) about every 5 minutes.
   It looks for new comments on people's bets and newly graded bets, and sends a push to each of that person's devices.
   Needs FIREBASE_SERVICE_ACCOUNT (the service-account JSON) in the environment; with none set it does nothing.
   Local test: FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 DRY_RUN=1 node send.mjs */
import admin from "firebase-admin";

const DRY = process.env.DRY_RUN === "1";
const raw = process.env.FIREBASE_SERVICE_ACCOUNT || "";
const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
if (!raw && !emulator) { console.log("No FIREBASE_SERVICE_ACCOUNT set: nothing to do."); process.exit(0); }
admin.initializeApp(emulator ? { projectId: "bettin-buds" } : { credential: admin.credential.cert(JSON.parse(raw)) });
const db = admin.firestore(), msg = emulator || DRY ? null : admin.messaging();
const now = Date.now(), DAY = 864e5;

const stateRef = db.doc("system/notify");
const st = await stateRef.get();
const first = !st.exists;
const since = first ? now : (st.data().commentsSince || now);

const devCache = new Map();
async function devices(uid) {
    if (!devCache.has(uid)) devCache.set(uid, (await db.collection("users").doc(uid).collection("devices").get()).docs);
    return devCache.get(uid);
}
let sent = 0, dead = 0;
async function notify(uid, kind, title, body, url, tag) {
    for (const d of await devices(uid)) {
        const x = d.data();
        if (x[kind] === false || !x.token) continue;
        if (DRY || !msg) { console.log("[dry] to", uid, "|", title, "|", body, "|", url); sent++; continue; }
        try {
            await msg.send({ token: x.token, data: { title, body, url, tag }, webpush: { headers: { Urgency: "normal", TTL: "86400" } } });
            sent++;
        } catch (e) {
            if (/registration-token-not-registered|invalid-registration-token|invalid-argument/i.test(e.code || e.message)) { await d.ref.delete(); dead++; }
            else console.error("send failed", uid, e.code || e.message);
        }
    }
}
const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

const groups = (await db.collection("groups").where("status", "==", "active").get()).docs;
const names = new Map();
const nameOf = async (g, uid) => {
    const k = g.id + uid; if (names.has(k)) return names.get(k);
    const m = await g.ref.collection("members").doc(uid).get();
    const n = (m.exists && m.data().profileName) || "Someone"; names.set(k, n); return n;
};

for (const g of groups) {
    const gname = g.data().name || "your group";
    // 1) comments on someone's bet since the last run
    const cs = await g.ref.collection("comments").where("createdAt", ">", since).get();
    for (const c of cs.docs) {
        const d = c.data(); if (!d.betId || !d.authorUid) continue;
        const b = await g.ref.collection("bets").doc(d.betId).get();
        if (!b.exists || b.data().deleted || b.data().authorUid === d.authorUid) continue;
        const who = await nameOf(g, d.authorUid);
        if (!first) await notify(b.data().authorUid, "comments", `${who} commented on your bet`, clip(d.text, 100), `feed.html?g=${g.id}#bet-${d.betId}`, `c-${c.id}`);
    }
    // 2) bets graded (won / lost / push) in the last 3 weeks that we haven't told the author about
    // createdAt is a number for bets made on the site and a Timestamp for imported ones: look for both
    const cut = now - 21 * DAY;
    const [bn, bt] = await Promise.all([g.ref.collection("bets").where("createdAt", ">=", cut).get(), g.ref.collection("bets").where("createdAt", ">=", admin.firestore.Timestamp.fromMillis(cut)).get()]);
    for (const b of [...bn.docs, ...bt.docs]) {
        const d = b.data(); if (d.deleted || !["won", "lost", "push"].includes(d.status)) continue;
        const logRef = db.doc(`notifyLog/${g.id}_${b.id}_${d.status}`);
        if ((await logRef.get()).exists) continue;
        await logRef.set({ at: now });
        if (first) continue;                                   // first ever run: record what is already graded, tell no one
        const word = d.status === "won" ? "won 🎉" : d.status === "lost" ? "lost" : "pushed";
        await notify(d.authorUid, "graded", `Your bet ${word}`, `${clip(d.legs && d.legs[0] && d.legs[0].text, 80) || "Your bet"} · ${gname}`, `dashboard.html?g=${g.id}`, `g-${b.id}`);
    }
}
await stateRef.set({ commentsSince: now, lastRun: now, lastSent: sent }, { merge: true });
console.log(`${first ? "First run (baseline only). " : ""}Groups: ${groups.length}, notifications: ${sent}, dead tokens removed: ${dead}${DRY ? " (dry run)" : ""}`);
