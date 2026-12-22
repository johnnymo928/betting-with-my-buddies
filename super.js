// Superadmin: see every group, suspend / restore / delete. Only works for accounts with the `superadmin` claim
// (set with the Admin SDK; the security rules check the same claim, so hiding this page is not what protects the data).
import { auth, db, esc } from "./fb.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
    collection, doc, getDoc, updateDoc, onSnapshot, getCountFromServer, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const $ = id => document.getElementById(id);
const fail = m => { $("top-error").textContent = m || ""; };
let groups = [], owners = {}, counts = {}, unsub = null;

onAuthStateChanged(auth, async u => {
    if (unsub) { unsub(); unsub = null; }
    if (!u) { location.href = "index.html"; return; }
    const t = await u.getIdTokenResult(true);                        // fresh token, so a just-granted claim shows up
    if (t.claims.superadmin !== true) { fail("This page is for the site's superadmins."); return; }
    $("groups-panel").hidden = false;
    unsub = onSnapshot(collection(db, "groups"), s => {
        groups = s.docs.map(d => ({ id: d.id, ...d.data() }));
        draw(); loadExtras();
    }, e => { console.error(e); fail("Couldn't load groups."); });
});

async function loadExtras() {
    await Promise.all(groups.map(async g => {
        try {
            if (!(g.ownerUid in owners)) {
                const o = await getDoc(doc(db, "users", g.ownerUid));
                owners[g.ownerUid] = o.exists() ? `${o.data().displayName} (${o.data().email})` : g.ownerUid;
            }
            if (!(g.id in counts)) {
                const [m, b] = await Promise.all([
                    getCountFromServer(collection(db, "groups", g.id, "members")),
                    getCountFromServer(collection(db, "groups", g.id, "bets")),
                ]);
                counts[g.id] = { members: m.data().count, bets: b.data().count };
            }
        } catch (e) { console.warn("extras", g.id, e.code || e); }
    }));
    draw();
}

const when = t => { const ms = t?.toMillis ? t.toMillis() : t; return ms ? new Date(ms).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) : "-"; };

function draw() {
    const q = $("q").value.trim().toLowerCase(), st = $("status-filter").value;
    const list = groups
        .filter(g => (!st || g.status === st) && (!q || (g.name + " " + (owners[g.ownerUid] || "")).toLowerCase().includes(q)))
        .sort((a, b) => (a.status === "active" ? 0 : 1) - (b.status === "active" ? 0 : 1) || a.name.localeCompare(b.name));
    $("count").textContent = `${list.length} of ${groups.length}`;
    $("list").innerHTML = list.map(g => {
        const c = counts[g.id];
        return `<div class="group-card" data-id="${esc(g.id)}">
            <div><strong>${esc(g.name)}</strong> <span class="badge ${g.status === "active" ? "pre" : ""}">${esc(g.status)}</span>
                ${g.status === "deleted" ? `<span class="muted">by ${esc(g.deletedBy || "?")} on ${esc(when(g.deletedAt))}</span>` : ""}</div>
            <div class="muted">Owner: ${esc(owners[g.ownerUid] || "…")} &middot; ${c ? `${c.members} members &middot; ${c.bets} bets` : "…"} &middot; created ${esc(when(g.createdAt))}</div>
            <div class="row-btns">
                ${g.status === "active" ? `<button class="btn" data-act="suspend">Suspend</button><button class="btn danger" data-act="delete">Delete</button>` : ""}
                ${g.status === "suspended" ? `<button class="btn primary" data-act="restore">Restore</button><button class="btn danger" data-act="delete">Delete</button>` : ""}
                ${g.status === "deleted" ? `<button class="btn primary" data-act="restore">Restore</button>` : ""}
            </div></div>`;
    }).join("") || `<p class="empty">No groups match.</p>`;
}
$("q").oninput = draw;
$("status-filter").onchange = draw;

$("list").onclick = async e => {
    const b = e.target.closest("button[data-act]"); if (!b) return;
    const id = b.closest(".group-card").dataset.id, g = groups.find(x => x.id === id), act = b.dataset.act;
    fail("");
    try {
        if (act === "suspend") {
            if (!confirm(`Suspend "${g.name}"? Its members lose access until you restore it. Nothing is deleted.`)) return;
            await updateDoc(doc(db, "groups", id), { status: "suspended" });
        } else if (act === "delete") {
            const typed = prompt(`Delete "${g.name}"? It disappears for everyone and the owner can't restore it; only you can, here.\n\nType the group name to confirm:`);
            if (typed === null) return;
            if (typed.trim() !== g.name) return fail("The name didn't match, so nothing was deleted.");
            await updateDoc(doc(db, "groups", id), { status: "deleted", deletedBy: "superadmin", deletedAt: serverTimestamp() });
        } else if (act === "restore") {
            if (!confirm(`Restore "${g.name}"?`)) return;
            await updateDoc(doc(db, "groups", id), { status: "active", deletedBy: null, deletedAt: null });
        }
    } catch (err) { console.error(err); fail("That didn't go through: " + (err.code || err.message)); }
};
