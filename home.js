// Home page: sign up / log in, my groups, create group, join by code, global leaderboard.
import { auth, db, esc, usingEmulator } from "./fb.js";
import {
    onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword,
    signOut, sendPasswordResetEmail, updateProfile,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
    doc, getDoc, setDoc, updateDoc, writeBatch, collection, query, where,
    orderBy, limit, getDocs, onSnapshot, serverTimestamp, Timestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const $ = id => document.getElementById(id);
const show = (id, on) => { $(id).hidden = !on; };

const AUTH_ERRORS = {
    "auth/email-already-in-use": "That email already has an account. Try logging in.",
    "auth/invalid-email": "That doesn't look like a valid email address.",
    "auth/weak-password": "Pick a password with at least 8 characters.",
    "auth/missing-password": "Enter a password.",
    "auth/invalid-credential": "Email or password is wrong.",
    "auth/user-not-found": "Email or password is wrong.",
    "auth/wrong-password": "Email or password is wrong.",
    "auth/too-many-requests": "Too many attempts. Wait a few minutes and try again.",
    "auth/network-request-failed": "Can't reach the server. Check your connection.",
};
const authMsg = e => AUTH_ERRORS[e?.code] || "Something went wrong. Try again.";

// ---------- sign up / log in ----------
let mode = "signup";
function setMode(m) {
    mode = m;
    document.querySelectorAll("#auth-panel .seg button").forEach(b => {
        const on = b.dataset.mode === m;
        b.classList.toggle("on", on);
        b.setAttribute("aria-selected", on);
    });
    show("name-field", m === "signup");
    show("age-field", m === "signup");
    $("auth-title").textContent = m === "signup" ? "Create your account" : "Welcome back";
    $("auth-submit").textContent = m === "signup" ? "Create account" : "Log in";
    $("auth-pass").autocomplete = m === "signup" ? "new-password" : "current-password";
    show("forgot", m === "login");
    $("auth-error").textContent = "";
}
document.querySelectorAll("#auth-panel .seg button").forEach(b => b.onclick = () => setMode(b.dataset.mode));

let busy = false;
$("auth-form").addEventListener("submit", async ev => {
    ev.preventDefault();
    if (busy) return;
    const email = $("auth-email").value.trim();
    const pass = $("auth-pass").value;
    const name = $("auth-name").value.trim();
    const err = $("auth-error");
    err.textContent = "";
    if (!email || !pass) { err.textContent = "Enter your email and password."; return; }
    if (mode === "signup" && !name) { err.textContent = "Pick a display name."; return; }
    if (mode === "signup" && !$("auth-age").checked) { err.textContent = "Confirm you are 21 or older and agree to the terms."; return; }
    busy = true; $("auth-submit").disabled = true;
    try {
        if (mode === "signup") {
            sessionStorage.setItem("bwmb.newname", name);
            const cred = await createUserWithEmailAndPassword(auth, email, pass);
            await updateProfile(cred.user, { displayName: name }).catch(() => {});
        } else {
            await signInWithEmailAndPassword(auth, email, pass);
        }
    } catch (e) { err.textContent = authMsg(e); }
    busy = false; $("auth-submit").disabled = false;
});

$("forgot").onclick = async () => {
    const email = $("auth-email").value.trim();
    const err = $("auth-error");
    if (!email) { err.textContent = "Enter your email above first."; return; }
    try { await sendPasswordResetEmail(auth, email); } catch (e) { /* don't reveal whether the email exists */ }
    err.textContent = "If that email has an account, a reset link is on its way.";
};
$("signout").onclick = () => signOut(auth);

// ---------- signed-in state ----------
let user = null, userName = "", unsubGroups = null, memberships = new Map();

async function ensureUserDoc(u) {
    const ref = doc(db, "users", u.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) return snap.data();
    const name = (sessionStorage.getItem("bwmb.newname") || u.displayName || (u.email || "").split("@")[0] || "Player").slice(0, 40);
    const data = { displayName: name, email: u.email, createdAt: serverTimestamp(), shareDefault: false };
    await setDoc(ref, data);
    sessionStorage.removeItem("bwmb.newname");
    return { ...data, displayName: name };
}

onAuthStateChanged(auth, async u => {
    user = u;
    if (unsubGroups) { unsubGroups(); unsubGroups = null; }
    memberships = new Map(); qrTried = false;
    const signedIn = !!u;
    show("auth-panel", !signedIn);
    show("about-panel", !signedIn);
    show("groups-panel", signedIn);
    show("create-panel", signedIn);
    show("global-panel", signedIn);
    show("acct", signedIn);
    if (!signedIn) {
        // signed-out visitors land on the sales page, unless they came by QR code or chose Log in / Sign up there
        const qs = new URLSearchParams(location.search); let joining = false;
        try { joining = !!sessionStorage.getItem("bwmb.join"); } catch (e) {}
        if (!joining && !qs.get("join") && !qs.get("go") && !qs.get("emulator")) { location.replace("welcome.html"); return; }
        setMode(qs.get("mode") === "login" ? "login" : "signup"); showQrBanner(); return;
    }
    try { localStorage.setItem("bwmb.seen", "1"); } catch (e) {}
    try {
        const prof = await ensureUserDoc(u);
        userName = prof.displayName;
        if (prof.suspended === true) {                                   // locked out by the rules too; say why instead of showing empty lists
            ["groups-panel", "create-panel", "global-panel"].forEach(id => show(id, false));
            if (!$("susp-msg")) { const p = document.createElement("p"); p.id = "susp-msg"; p.className = "form-error"; p.setAttribute("role", "alert"); p.textContent = "Your account is suspended. Contact the site admin if you think this is a mistake."; $("groups-panel").before(p); }
            $("acct-name").textContent = userName;
            return;
        }
    } catch (e) { userName = u.displayName || u.email; }
    $("acct-name").textContent = userName;
    u.getIdTokenResult().then(t => { $("super-link").hidden = t.claims.superadmin !== true; }).catch(() => {});
    unsubGroups = onSnapshot(collection(db, "users", u.uid, "memberships"), snap => {
        memberships = new Map(snap.docs.map(d => [d.id, d.data()]));
        drawGroups();
        checkPending();
        if (!qrTried) { qrTried = true; joinFromQr(); }              // once we know which groups you are already in
    }, () => { $("group-list").innerHTML = '<p class="form-error">Couldn\'t load your groups.</p>'; });
    restoreDeletedGroups();
    loadLeaderboard();
});

// ---------- my groups ----------
const ROLE_LABEL = { owner: "Owner", admin: "Admin", member: "Member" };
function drawGroups() {
    const rows = [...memberships.entries()].sort((a, b) => String(a[1].groupName).localeCompare(String(b[1].groupName)));
    show("no-groups", rows.length === 0);
    $("group-list").innerHTML = rows.map(([gid, m]) => `
        <div class="group-card">
            <div>
                <strong>${esc(m.groupName)}</strong>
                <span class="role role-${esc(m.role)}">${esc(ROLE_LABEL[m.role] || m.role)}</span>
            </div>
            <div class="row-btns">
                <a class="btn primary" href="dashboard.html?g=${encodeURIComponent(gid)}">Open</a>
                ${m.role === "owner" || m.role === "admin"
                    ? `<a class="btn ghost" href="members.html?g=${encodeURIComponent(gid)}">Members</a>` : ""}
            </div>
        </div>`).join("");
}

// If an owner deleted a group within the last 30 days and signs back in, bring it back.
async function restoreDeletedGroups() {
    try {
        const snap = await getDocs(query(collection(db, "groups"), where("ownerUid", "==", user.uid), where("status", "==", "deleted")));
        const cutoff = Date.now() - 30 * 864e5;
        for (const d of snap.docs) {
            const g = d.data();
            if (g.deletedBy !== "owner" || !g.deletedAt || g.deletedAt.toMillis() < cutoff) continue;
            await updateDoc(d.ref, { status: "active", deletedAt: null, deletedBy: null });
            $("pending-note").textContent = `Welcome back. "${g.name}" was restored.`;
        }
    } catch (e) { /* nothing to restore, or offline */ }
}

// ---------- create group ----------
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
function newCode() {
    const b = crypto.getRandomValues(new Uint8Array(8));
    return [...b].map(x => CODE_CHARS[x % CODE_CHARS.length]).join("");
}
$("create-form").addEventListener("submit", async ev => {
    ev.preventDefault();
    const err = $("create-error");
    err.textContent = "";
    const name = $("group-name").value.trim();
    if (!name) { err.textContent = "Give your group a name."; return; }
    const sports = [...document.querySelectorAll('input[name="group-sports"]:checked')].map(x => x.value);
    if (!sports.length) { err.textContent = "Pick at least one sport."; return; }
    const btn = ev.submitter; if (btn) btn.disabled = true;
    try {
        const gref = doc(collection(db, "groups"));
        const code = newCode();
        const b = writeBatch(db);
        b.set(gref, { name, ownerUid: user.uid, inviteCode: code, status: "active", allowGlobal: false, sports,
            createdAt: serverTimestamp(), deletedAt: null, deletedBy: null });
        b.set(doc(db, "groups", gref.id, "members", user.uid), { role: "owner", profileName: userName, joinedAt: serverTimestamp() });
        b.set(doc(db, "inviteCodes", code), { gid: gref.id });
        b.set(doc(db, "users", user.uid, "memberships", gref.id), { role: "owner", groupName: name, joinedAt: serverTimestamp() });
        await b.commit();
        $("group-name").value = "";
        $("pending-note").textContent = `"${name}" created. Invite code: ${code}`;
    } catch (e) {
        err.textContent = "Couldn't create the group. Try again.";
    }
    if (btn) btn.disabled = false;
});

// ---------- join by code ----------
const pendKey = () => "bwmb.pending." + user.uid;
const getPending = () => { try { return JSON.parse(localStorage.getItem(pendKey()) || "[]"); } catch { return []; } };
const setPending = a => localStorage.setItem(pendKey(), JSON.stringify(a));

$("join-form").addEventListener("submit", async ev => {
    ev.preventDefault();
    const err = $("join-error");
    err.textContent = "";
    const code = $("join-code").value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code.length < 6) { err.textContent = "Enter the invite code you were given."; return; }
    const btn = ev.submitter; if (btn) btn.disabled = true;
    try {
        const c = await getDoc(doc(db, "inviteCodes", code));
        if (!c.exists()) { err.textContent = "That code isn't valid. Check it and try again."; }
        else {
            const gid = c.data().gid;
            if (memberships.has(gid)) { err.textContent = "You're already in that group."; }
            else {
                await setDoc(doc(db, "groups", gid, "requests", user.uid),
                    { displayName: userName, requestedAt: serverTimestamp(), status: "pending" });
                const p = getPending().filter(x => x.gid !== gid);
                p.push({ gid, code });
                setPending(p);
                $("join-code").value = ""; try { sessionStorage.removeItem("bwmb.join"); } catch (e) {}
                checkPending();
            }
        }
    } catch (e) {
        err.textContent = "Couldn't send the request. The code may be old, or you already asked.";
    }
    if (btn) btn.disabled = false;
});

async function checkPending() {
    if (!user) return;
    const notes = [];
    const keep = [];
    for (const p of getPending()) {
        if (memberships.has(p.gid)) continue;               // approved: it's in the list now
        try {
            const s = await getDoc(doc(db, "groups", p.gid, "requests", user.uid));
            if (s.exists() && s.data().status === "pending") { keep.push(p); notes.push(`Waiting for approval (code ${p.code}).`); }
            else if (s.exists() && s.data().status === "denied") { notes.push(`A request (code ${p.code}) was declined.`); }
            // no doc and not a member: withdrawn or removed; drop it
        } catch (e) { keep.push(p); }
    }
    setPending(keep);
    if (notes.length) $("pending-note").textContent = notes.join(" ");
}

// ---------- global leaderboard ----------
let lbRows = [];
let lbRange = "all";
document.querySelectorAll("#global-panel .seg button").forEach(b => b.onclick = () => {
    lbRange = b.dataset.range;
    document.querySelectorAll("#global-panel .seg button").forEach(x => {
        x.classList.toggle("on", x === b); x.setAttribute("aria-selected", x === b);
    });
    drawLeaderboard();
});

async function loadLeaderboard() {
    try {
        const snap = await getDocs(query(collection(db, "sharedBets"), orderBy("createdAt", "desc"), limit(2000)));
        lbRows = snap.docs.map(d => d.data());
        drawLeaderboard();
    } catch (e) {
        $("leaderboard").innerHTML = '<p class="empty">Global stats are unavailable right now.</p>';
    }
}

const MIN_SETTLED = 3;
function drawLeaderboard() {
    const since = lbRange === "week" ? Date.now() - 7 * 864e5 : 0;
    const rows = lbRows.filter(b => !since || (b.createdAt?.toMillis?.() ?? 0) >= since);
    const settled = rows.filter(b => ["won", "lost", "push"].includes(b.status));
    const players = new Map();
    for (const b of settled) {
        const p = players.get(b.authorUid) || { name: b.authorName, w: 0, l: 0, p: 0, units: 0 };
        if (b.status === "won") p.w++; else if (b.status === "lost") p.l++; else p.p++;
        p.units += Number(b.units) || 0;
        players.set(b.authorUid, p);
    }
    $("global-stats").innerHTML = [
        ["Shared bets", rows.length], ["Settled", settled.length],
        ["Players", new Set(rows.map(b => b.authorUid)).size], ["Groups", new Set(rows.map(b => b.groupId)).size],
    ].map(([k, v]) => `<div class="stat"><span class="stat-n">${v}</span><span class="stat-k">${k}</span></div>`).join("");
    $("global-info").textContent = `Min ${MIN_SETTLED} settled bets to rank`;

    const ranked = [...players.values()].filter(p => p.w + p.l + p.p >= MIN_SETTLED)
        .sort((a, b) => b.units - a.units || b.w - a.w).slice(0, 25);
    $("leaderboard").innerHTML = ranked.length ? `
        <table class="lb"><thead><tr><th>#</th><th>Player</th><th>Record</th><th>Win %</th><th>Units</th></tr></thead><tbody>
        ${ranked.map((p, i) => {
            const dec = p.w + p.l;
            const pct = dec ? Math.round(100 * p.w / dec) + "%" : "&ndash;";
            const u = (p.units > 0 ? "+" : "") + p.units.toFixed(2);
            return `<tr><td>${i + 1}</td><td>${esc(p.name)}</td><td>${p.w}-${p.l}${p.p ? "-" + p.p : ""}</td><td>${pct}</td>
                <td class="${p.units > 0 ? "pos" : p.units < 0 ? "neg" : ""}">${u}</td></tr>`;
        }).join("")}</tbody></table>`
        : '<p class="empty">No one has enough shared, settled bets yet. Share your bets from the group settings to appear here.</p>';
}

if (usingEmulator) document.title += " (emulator)";

// arriving from the group's QR code: keep the invite code through sign-in and fill it in
{
    const j = new URLSearchParams(location.search).get("join");
    if (j) { try { sessionStorage.setItem("bwmb.join", j); } catch (e) {} }
    let saved = null; try { saved = sessionStorage.getItem("bwmb.join"); } catch (e) {}
    if (saved && $("join-code")) $("join-code").value = saved.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
}

/* ---------- scanned the group's QR code ----------
   Signed out: the sign-up form shows first. Signed in: the invite code from the QR is used right away. If the group lets QR scans in
   automatically you are added and taken to Place Bet in that group; otherwise a join request is sent for an admin to approve. */
function qrCode() { try { return sessionStorage.getItem("bwmb.join") || ""; } catch (e) { return ""; } }
function showQrBanner() {
    if (!qrCode() || $("qr-banner")) return;
    const b = document.createElement("p");
    b.id = "qr-banner"; b.className = "hint"; b.style.cssText = "font-weight:700;color:var(--gold)";
    b.textContent = "You're joining a group. Create your profile and you'll be added.";
    $("auth-panel").querySelector(".panel-head")?.after(b);
}
let qrBusy = false, qrTried = false;
async function joinFromQr() {
    const code = qrCode().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!code || qrBusy || !user) return;
    qrBusy = true;
    const note = $("pending-note");
    try {
        const c = await getDoc(doc(db, "inviteCodes", code));
        if (!c.exists()) { note.textContent = "That QR code is out of date. Ask for a new one."; sessionStorage.removeItem("bwmb.join"); return; }
        const gid = c.data().gid;
        if (memberships.has(gid)) { sessionStorage.removeItem("bwmb.join"); location.href = "bet.html?g=" + encodeURIComponent(gid); return; }
        try {                                                   // join straight away, if the group allows it
            await setDoc(doc(db, "groups", gid, "members", user.uid), { role: "member", profileName: userName, joinedAt: serverTimestamp(), joinCode: code });
            const g = await getDoc(doc(db, "groups", gid));
            await setDoc(doc(db, "users", user.uid, "memberships", gid), { role: "member", groupName: g.data()?.name || "Group", joinedAt: serverTimestamp() });
            sessionStorage.removeItem("bwmb.join");
            location.href = "bet.html?g=" + encodeURIComponent(gid);
            return;
        } catch (e) { /* not allowed to join directly: ask instead */ }
        await setDoc(doc(db, "groups", gid, "requests", user.uid), { displayName: userName, requestedAt: serverTimestamp(), status: "pending" });
        const p = getPending().filter(x => x.gid !== gid); p.push({ gid, code }); setPending(p);
        sessionStorage.removeItem("bwmb.join");
        $("join-code").value = "";
        checkPending();
        note.textContent = "Request sent. An admin will approve you shortly, then you can place bets.";
    } catch (e) {
        note.textContent = "Couldn't finish joining. Enter the invite code below instead.";
    } finally { qrBusy = false; }
}
