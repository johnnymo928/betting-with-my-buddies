/* One-time import of the old Google Sheet data into Firebase (group #1).

   Usage (from the migrate folder, after `npm install`):
     Dry run into the local emulators (safe, fake accounts):
       node import.mjs --snapshot live.json --emulator
     Real import (needs explicit --prod AND --yes; uses your gcloud application-default login):
       node import.mjs --snapshot live.json --emails emails.json --owner <profileId> --admins <id,id> --private-stakes stakes.json --prod --yes

   Inputs (all kept OUT of git: see .gitignore):
     --snapshot         the public GET from the Apps Script saved as JSON ({profiles, bets, comments, picks})
     --emails           { "<profileId>": "person@example.com", ... }   (from the private Emails tab)
     --owner            profileId who owns the group
     --admins           comma-separated profileIds who are admins
     --private-stakes   { "<betId>": 25, ... }  the real amounts of private bets (the sheet hides them from the public feed)

   Only profiles that have bets, comments or picks are migrated; the rest sign up fresh and join by invite code.
   Accounts are created with a random password nobody sees. People get a password-reset link instead (a separate step).
   Re-running is safe: documents use the old ids, so they are overwritten, and existing accounts are reused. */
import fs from "node:fs";
import crypto from "node:crypto";
import { initializeApp, applicationDefault } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

const arg = (k, d = null) => { const i = process.argv.indexOf("--" + k); return i < 0 ? d : (process.argv[i + 1]?.startsWith("--") || process.argv[i + 1] === undefined ? true : process.argv[i + 1]); };
const emulator = !!arg("emulator"), prod = !!arg("prod"), yes = !!arg("yes");
if (emulator === prod) { console.error("Choose exactly one of --emulator or --prod."); process.exit(1); }
if (prod && !yes) { console.error("Refusing a real import without --yes."); process.exit(1); }
const PROJECT = "bettin-buds";          // in --emulator mode this is only a label: the Admin SDK talks to the local emulators, never production
if (emulator) { process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080"; process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099"; }

const read = f => JSON.parse(fs.readFileSync(f, "utf8"));
const snap = read(arg("snapshot", "live.json"));
const emails = arg("emails") ? read(arg("emails")) : {};
const stakes = arg("private-stakes") ? read(arg("private-stakes")) : {};
const GID = arg("group-id", "bettinbuds"), GNAME = arg("group-name", "Bettin with Buddies");

initializeApp(prod ? { credential: applicationDefault(), projectId: PROJECT } : { projectId: PROJECT });
const auth = getAuth(), db = getFirestore();

/* ---------- who migrates ---------- */
const used = new Set();
snap.bets.forEach(b => used.add(b.profileId));
snap.comments.forEach(c => used.add(c.profileId));
snap.picks.forEach(p => { if (p.profileId && p.profileId !== "_") used.add(p.profileId); });
const partial = !!arg("partial");                      // only migrate people who have an email in --emails; re-run later for the rest
const people = snap.profiles.filter(p => used.has(p.id) && (!partial || emails[p.id]));
const owner = arg("owner") || people[0]?.id;
const admins = new Set(String(arg("admins", "")).split(",").filter(Boolean));
if (!people.some(p => p.id === owner)) { console.error("--owner must be a migrated profileId."); process.exit(1); }
console.log(`Migrating ${people.length} of ${snap.profiles.length} profiles into group "${GNAME}" on ${PROJECT}:`);
people.forEach(p => console.log("  -", p.name, p.id === owner ? "(owner)" : admins.has(p.id) ? "(admin)" : ""));

const emailFor = p => emails[p.id] || (emulator ? `${p.name.toLowerCase().replace(/[^a-z0-9]+/g, ".")}.${p.id.slice(-4)}@example.test` : null);
if (prod && !partial) {
    const missing = people.filter(p => !emails[p.id]);
    if (missing.length) { console.error("No email for: " + missing.map(p => p.name).join(", ")); process.exit(1); }
}

/* ---------- accounts ---------- */
// --extra-admins "email=Display Name,email=Display Name": people with no old profile who are admins from day one
const extras = String(arg("extra-admins", "")).split(",").filter(Boolean).map(x => { const [email, ...n] = x.split("="); return { email: email.trim(), name: n.join("=").trim() || email.split("@")[0] }; });
const extraUid = {};
const uidOf = {};
for (const p of people) {
    const email = emailFor(p);
    let u;
    try { u = await auth.getUserByEmail(email); }
    catch { u = await auth.createUser({ email, displayName: p.name, password: crypto.randomBytes(24).toString("base64url"), emailVerified: false }); }
    uidOf[p.id] = u.uid;
}

for (const x of extras) {
    let u;
    try { u = await auth.getUserByEmail(x.email); }
    catch { u = await auth.createUser({ email: x.email, displayName: x.name, password: crypto.randomBytes(24).toString("base64url"), emailVerified: false }); }
    extraUid[x.email] = u.uid;
}

/* ---------- helpers copied from the site's data layer ---------- */
const multiplier = o => o > 0 ? o / 100 : 100 / -o;
const betStatus = legs => legs.some(l => l.status === "lost") ? "lost" : legs.every(l => l.status === "won") ? "won" : "pending";
const unitsOf = (legs, odds) => { const s = betStatus(legs); return s === "won" ? multiplier(odds) : s === "lost" ? -1 : 0; };
const clean = o => JSON.parse(JSON.stringify(o));
const ts = ms => Timestamp.fromMillis(ms);

/* ---------- group, members, memberships ---------- */
const now = Date.now(), ownerUid = uidOf[owner];
const code = Array.from(crypto.randomBytes(8), b => "ABCDEFGHJKMNPQRSTUVWXYZ23456789"[b % 31]).join("");
const writes = [];                                // [ref, data]
const put = (ref, data) => writes.push([ref, data]);
const G = db.doc(`groups/${GID}`);
put(G, { name: GNAME, ownerUid, inviteCode: code, joinMode: "approval", status: "active", allowGlobal: false, createdAt: ts(now), deletedAt: null, deletedBy: null });
put(db.doc(`inviteCodes/${code}`), { gid: GID });
const t0 = Math.min(...snap.bets.map(b => b.createdAt), now);
for (const p of people) {
    const uid = uidOf[p.id], role = p.id === owner ? "owner" : admins.has(p.id) ? "admin" : "member";
    put(G.collection("members").doc(uid), { role, profileName: p.name, joinedAt: ts(t0) });
    put(db.doc(`users/${uid}`), { displayName: p.name, email: emailFor(p), createdAt: ts(now), shareDefault: false });
    put(db.doc(`users/${uid}/memberships/${GID}`), { role, groupName: GNAME, joinedAt: ts(t0) });
}

for (const x of extras) {
    const uid = extraUid[x.email];
    put(G.collection("members").doc(uid), { role: "admin", profileName: x.name, joinedAt: ts(now) });
    put(db.doc(`users/${uid}`), { displayName: x.name, email: x.email, createdAt: ts(now), shareDefault: false });
    put(db.doc(`users/${uid}/memberships/${GID}`), { role: "admin", groupName: GNAME, joinedAt: ts(now) });
}

/* ---------- bets ---------- */
let missingStakes = 0;
for (const b of snap.bets) {
    const uid = uidOf[b.profileId]; if (!uid) continue;
    const starts = b.legs.map(l => Date.parse(l.pick?.start)).filter(Number.isFinite);
    const kickoff = starts.length ? Math.min(...starts) : b.createdAt;       // old bets are mostly past kickoff already: locked, as they should be
    const priv = !!b.private;
    const doc = clean({
        authorUid: uid, groupId: GID, createdAt: b.createdAt, type: b.type, odds: b.odds, legs: b.legs, private: priv, book: b.book || "",
        status: betStatus(b.legs), units: unitsOf(b.legs, b.odds), stake: priv ? null : b.stake,
        ...(b.deleted ? { deleted: true, deletedAt: b.deletedAt || now } : {})
    });
    put(G.collection("bets").doc(b.id), { ...doc, kickoff: ts(kickoff) });
    if (priv) {
        if (stakes[b.id] != null) put(G.collection("bets").doc(b.id).collection("private").doc("stake"), { amount: Number(stakes[b.id]) });
        else missingStakes++;
    }
}

/* ---------- comments ---------- */
for (const c of snap.comments) {
    const uid = uidOf[c.profileId]; if (!uid) continue;
    put(G.collection("comments").doc(c.id), { betId: c.betId, authorUid: uid, text: c.text, createdAt: c.createdAt });
}

/* ---------- picks: pool, flags, squares, settings ---------- */
const stats = { pool: 0, flags: 0, squares: 0, claims: 0 };
for (const p of snap.picks) {
    if (p.mode === "pickem" || p.mode === "survivor") {
        if (p.cleared) continue;
        const uid = uidOf[p.profileId]; if (!uid) continue;
        const id = p.mode === "survivor" ? `sv:${uid}:${p.season}:${p.week}` : `pe:${uid}:${p.eventId}`;
        put(G.collection("poolPicks").doc(id), { ...clean({ mode: p.mode, authorUid: uid, season: p.season, week: p.week, eventId: p.eventId, teamId: p.teamId,
            teamAbbr: p.teamAbbr, teamName: p.teamName, gameLabel: p.gameLabel, createdAt: p.createdAt }), start: ts(Date.parse(p.start)) });
        stats.pool++;
    } else if (p.mode === "flaggame" || p.mode === "flagplayer") {
        const { id, profileId, eventId, teamId, ...rest } = p;
        put(G.collection("flags").doc(id), clean({ ...rest, authorUid: ownerUid }));
        stats.flags++;
    } else if (p.mode === "sqboard") {
        const { id, profileId, eventId, teamId, mode, ...rest } = p;
        put(G.collection("squares").doc(id), clean(rest)); stats.squares++;
    } else if (p.mode === "sq" && p.profileId !== "_") {
        const uid = uidOf[p.profileId]; if (!uid) continue;
        put(G.collection("squareClaims").doc(`${p.boardId}_${p.n}`), { boardId: p.boardId, n: p.n, authorUid: uid, createdAt: p.createdAt });
        stats.claims++;
    } else if (p.mode === "setting" && p.id === "setting:pool-hidden") {
        put(G.collection("settings").doc("pool"), { hidden: p.hidden !== false });
    }
}

/* ---------- write (batches of 400) ---------- */
for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    writes.slice(i, i + 400).forEach(([ref, data]) => batch.set(ref, data));
    await batch.commit();
}
const out = arg("uidmap", "out/uidmap.json");
fs.mkdirSync(out.split("/").slice(0, -1).join("/") || ".", { recursive: true });
fs.writeFileSync(out, JSON.stringify({ project: PROJECT, groupId: GID, inviteCode: code, uids: uidOf }, null, 2));
console.log(`Done: ${writes.length} documents written. Bets ${snap.bets.filter(b => uidOf[b.profileId]).length}, comments ${snap.comments.length}, pool picks ${stats.pool}, flags ${stats.flags}, squares ${stats.squares}/${stats.claims}.`);
if (missingStakes) console.log(`NOTE: ${missingStakes} private bet(s) have no stake amount (pass --private-stakes). Their stake will show as hidden until it is added.`);
if (arg("reset-links")) {
    const links = {};
    const all = [...people.map(p => [p.name, emailFor(p)]), ...extras.map(x => [x.name, x.email])];
    for (const [name, email] of all) links[email] = { name, link: await auth.generatePasswordResetLink(email, { url: arg("continue-url", "https://bettinwithbuddies.com/") }) };
    fs.writeFileSync("out/reset-links.json", JSON.stringify(links, null, 2));
    console.log("Reset links saved to out/reset-links.json (keep private).");
}
console.log("Group id:", GID, " invite code:", code, " uid map saved to", out);

