// Superadmin: see every group, suspend / restore / delete. Only works for accounts with the `superadmin` claim
// (set with the Admin SDK; the security rules check the same claim, so hiding this page is not what protects the data).
import { auth, db, esc } from "./fb.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
    collection, getDocs, writeBatch, doc, getDoc, setDoc, updateDoc, deleteDoc, onSnapshot, getCountFromServer, serverTimestamp, Timestamp,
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
    $("t-panel").hidden = false;
    $("o-panel").hidden = false;
    $("u-panel").hidden = false;
    loadUsers();
    onSnapshot(collection(db, "offers"), s => { offs = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.name).localeCompare(b.name)); drawOffers(); }, e => { console.error(e); fail("Couldn't load sportsbook partners."); });
    onSnapshot(doc(db, "siteConfig", "offers"), s => { $("o-master").checked = !s.exists() || s.data().on !== false; });
    onSnapshot(collection(db, "tournaments"), s => { tours = s.docs.map(d => ({ id: d.id, ...d.data() })); drawTours(); if (resId) drawResults(); }, e => { console.error(e); fail("Couldn't load brackets."); });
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

let groupPick = null;
const gMatch = (g, q) => !q || (g.name + " " + (owners[g.ownerUid] || "")).toLowerCase().includes(q);
const gSort = (a, b) => (a.status === "active" ? 0 : 1) - (b.status === "active" ? 0 : 1) || a.name.localeCompare(b.name);
function draw() {
    const q = $("q").value.trim().toLowerCase();
    $("count").textContent = groups.length ? `${groups.length} total` : "";
    if (!q) $("list").innerHTML = "";
    else {
        const list = groups.filter(g => gMatch(g, q)).sort(gSort).slice(0, 10);
        $("list").innerHTML = list.map(g => `<button type="button" class="group-card u-hit" data-g="${esc(g.id)}"><strong>${esc(g.name)}</strong> <span class="badge ${g.status === "active" ? "pre" : ""}">${esc(g.status)}</span> <span class="muted">${esc(owners[g.ownerUid] || "")}</span></button>`).join("")
            || '<p class="empty">No groups match.</p>';
    }
    showGroup(groupPick);                                              // keep the open record in step with live changes
}
function showGroup(id) {
    groupPick = id;
    const g = groups.find(x => x.id === id);
    if (!g) { $("g-record").innerHTML = ""; return; }
    const c = counts[g.id];
    $("g-record").innerHTML = `<div class="group-card u-record" data-id="${esc(g.id)}">
        <div><strong>${esc(g.name)}</strong> <span class="badge ${g.status === "active" ? "pre" : ""}">${esc(g.status)}</span>
            ${g.status === "deleted" ? `<span class="muted">by ${esc(g.deletedBy || "?")} on ${esc(when(g.deletedAt))}</span>` : ""}</div>
        <div class="muted">Owner: ${esc(owners[g.ownerUid] || "…")}</div>
        <div class="muted">${c ? `${c.members} members &middot; ${c.bets} bets` : "…"} &middot; created ${esc(when(g.createdAt))}</div>
        <div class="muted">Group ID: <code>${esc(g.id)}</code></div>
        <div class="row-btns">
            ${g.status === "active" ? `<button class="btn" data-act="suspend">Suspend</button><button class="btn danger" data-act="delete">Delete</button>` : ""}
            ${g.status === "suspended" ? `<button class="btn primary" data-act="restore">Restore</button><button class="btn danger" data-act="delete">Delete</button>` : ""}
            ${g.status === "deleted" ? `<button class="btn primary" data-act="restore">Restore</button>` : ""}
        </div></div>`;
}
$("q").oninput = () => { groupPick = null; $("g-record").innerHTML = ""; draw(); };
$("list").onclick = e => { const b = e.target.closest("button[data-g]"); if (b) showGroup(b.dataset.g); };

/* a scrollable list of every group, in a pop-up; picking one opens its record above */
function drawGModal() {
    const q = $("g-modal-q").value.trim().toLowerCase(), st = $("g-modal-status").value;
    const list = groups.filter(g => (!st || g.status === st) && gMatch(g, q)).sort(gSort);
    $("g-modal-count").textContent = `(${list.length}${q || st ? " of " + groups.length : ""})`;
    $("g-modal-list").innerHTML = list.map(g => {
        const c = counts[g.id];
        return `<button type="button" class="u-row" data-g="${esc(g.id)}">
            <span><strong>${esc(g.name)}</strong> <span class="badge ${g.status === "active" ? "pre" : ""}">${esc(g.status)}</span><br><span class="muted">${esc(owners[g.ownerUid] || "…")}</span></span>
            <span class="muted u-row-r">${esc(when(g.createdAt))}<br>${c ? c.members + " members" : "…"}</span></button>`;
    }).join("") || '<p class="empty">No groups match.</p>';
}
const closeGModal = () => { $("g-modal").hidden = true; document.body.classList.remove("modal-open"); };
$("g-all").onclick = () => { $("g-modal-q").value = ""; $("g-modal-status").value = ""; drawGModal(); $("g-modal").hidden = false; document.body.classList.add("modal-open"); $("g-modal-q").focus(); };
$("g-modal-q").oninput = drawGModal; $("g-modal-status").onchange = drawGModal;
$("g-modal-close").onclick = closeGModal;
$("g-modal").onclick = e => { if (e.target === $("g-modal")) closeGModal(); };
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("g-modal").hidden) closeGModal(); });
$("g-modal-list").onclick = e => {
    const b = e.target.closest("button[data-g]"); if (!b) return;
    closeGModal(); $("q").value = ""; draw(); showGroup(b.dataset.g);
    $("g-record").scrollIntoView({ behavior: "smooth", block: "center" });
};

$("g-record").onclick = async e => {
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


/* ---------- everyone who has signed up ---------- */
let users = [];
async function loadUsers() {
    $("u-count").textContent = "loading…";
    try {
        const us = await getDocs(collection(db, "users"));
        users = await Promise.all(us.docs.map(async d => {
            const g = await getDocs(collection(db, "users", d.id, "memberships")).catch(() => ({ docs: [] }));
            return { id: d.id, name: d.data().displayName || "", email: d.data().email || "", at: d.data().createdAt, suspended: d.data().suspended === true,
                groups: g.docs.map(x => ({ gid: x.id, name: x.data().groupName || "Group", role: x.data().role || "member" })).sort((p, q) => p.name.localeCompare(q.name)) };
        }));
        drawUsers();
    } catch (e) { console.error(e); $("u-count").textContent = ""; fail("Couldn't load users: " + (e.code || e.message)); }
}
let userPick = null;
function drawUsers() {
    const q = $("u-q").value.trim().toLowerCase();
    $("u-count").textContent = users.length ? `${users.length} signed up` : "";
    if (!q) { $("u-list").innerHTML = ""; if (!userPick) $("u-record").innerHTML = ""; return; }
    const list = users.filter(u => (u.name + " " + u.email + " " + u.groups.map(g => g.name).join(" ")).toLowerCase().includes(q))
        .sort((a, b) => a.name.localeCompare(b.name)).slice(0, 10);
    $("u-list").innerHTML = list.map(u => `<button type="button" class="group-card u-hit" data-u="${esc(u.id)}"><strong>${esc(u.name || "(no name)")}</strong> <span class="muted">${esc(u.email)}</span>${u.suspended ? ' <span class="badge">suspended</span>' : ""}</button>`).join("")
        || '<p class="empty">No one matches.</p>';
}
function showUser(id) {
    const u = users.find(x => x.id === id); userPick = id;
    const mine = new Set((u?.groups || []).map(g => g.gid));
    const open = groups.filter(g => g.status === "active" && !mine.has(g.id)).sort((a, b) => a.name.localeCompare(b.name));
    $("u-record").innerHTML = u ? `<div class="group-card u-record" data-u="${esc(u.id)}">
        <div><strong>${esc(u.name || "(no name)")}</strong>${u.suspended ? ' <span class="badge">suspended</span>' : ""}</div>
        <div class="muted">Email: ${esc(u.email || "-")}</div>
        <div class="muted">Signed up: ${esc(when(u.at))}</div>
        <div class="muted">User ID: <code>${esc(u.id)}</code></div>
        <div class="muted">Groups: ${u.groups.length ? u.groups.map(g => esc(g.name) + " (" + esc(g.role) + ")").join(", ") : "none"}</div>
        <div class="row-btns u-add">
            <select id="u-add-group" aria-label="Group to add them to">${open.length ? open.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join("") : '<option value="">No other active groups</option>'}</select>
            <select id="u-add-role" aria-label="Role"><option value="member">Member</option><option value="admin">Admin</option></select>
            <button class="btn" type="button" data-uact="add" ${open.length ? "" : "disabled"}>Add to group</button>
            <button class="btn ${u.suspended ? "primary" : "danger"}" type="button" data-uact="suspend">${u.suspended ? "Restore account" : "Suspend account"}</button>
        </div>
        <p class="hint">Suspending locks them out of every group right away, and nothing is deleted. Restore brings it all back.</p>
        <div class="form-error" id="u-error" role="alert"></div></div>` : "";
}
$("u-record").onclick = async e => {
    const b = e.target.closest("button[data-uact]"); if (!b) return;
    const id = b.closest("[data-u]").dataset.u, u = users.find(x => x.id === id), err = $("u-error"); err.textContent = "";
    try {
        if (b.dataset.uact === "suspend") {
            if (id === auth.currentUser?.uid) { err.textContent = "You can't suspend your own account."; return; }
            const on = !u.suspended;
            if (on && !confirm(`Suspend ${u.name || u.email}? They lose access to every group until you restore them.`)) return;
            await updateDoc(doc(db, "users", id), { suspended: on, suspendedAt: on ? serverTimestamp() : null });
            u.suspended = on;
        } else if (b.dataset.uact === "add") {
            const gid = $("u-add-group").value, role = $("u-add-role").value, g = groups.find(x => x.id === gid);
            if (!g) return;
            const w = writeBatch(db);
            w.set(doc(db, "groups", gid, "members", id), { role, profileName: (u.name || "Member").slice(0, 40), joinedAt: serverTimestamp() });
            w.set(doc(db, "users", id, "memberships", gid), { role, groupName: g.name, joinedAt: serverTimestamp() });
            await w.commit();
            u.groups = [...u.groups, { gid, name: g.name, role }].sort((p, q) => p.name.localeCompare(q.name));
        }
        showUser(id); drawUsers();
    } catch (er) { console.error(er); err.textContent = "That didn't go through: " + (er.code || er.message); }
};
$("u-list").onclick = e => { const b = e.target.closest("button[data-u]"); if (b) showUser(b.dataset.u); };
$("u-q").oninput = () => { userPick = null; $("u-record").innerHTML = ""; drawUsers(); };
$("u-refresh").onclick = loadUsers;

/* a scrollable list of everyone, in a pop-up; picking a name opens their record above */
function drawModal() {
    const q = $("u-modal-q").value.trim().toLowerCase();
    const list = users.filter(u => !q || (u.name + " " + u.email).toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
    $("u-modal-count").textContent = `(${list.length}${q ? " of " + users.length : ""})`;
    $("u-modal-list").innerHTML = list.map(u => `<button type="button" class="u-row" data-u="${esc(u.id)}">
        <span><strong>${esc(u.name || "(no name)")}</strong>${u.suspended ? ' <span class="badge">suspended</span>' : ""}<br><span class="muted">${esc(u.email)}</span></span>
        <span class="muted u-row-r">${esc(when(u.at))}<br>${u.groups.length} group${u.groups.length === 1 ? "" : "s"}</span></button>`).join("") || '<p class="empty">No one matches.</p>';
}
const closeModal = () => { $("u-modal").hidden = true; document.body.classList.remove("modal-open"); };
$("u-all").onclick = () => { $("u-modal-q").value = ""; drawModal(); $("u-modal").hidden = false; document.body.classList.add("modal-open"); $("u-modal-q").focus(); };
$("u-modal-q").oninput = drawModal;
$("u-modal-close").onclick = closeModal;
$("u-modal").onclick = e => { if (e.target === $("u-modal")) closeModal(); };
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("u-modal").hidden) closeModal(); });
$("u-modal-list").onclick = e => {
    const b = e.target.closest("button[data-u]"); if (!b) return;
    closeModal(); $("u-q").value = ""; drawUsers(); showUser(b.dataset.u);
    $("u-record").scrollIntoView({ behavior: "smooth", block: "center" });
};

/* ---------- tournament brackets (built here once, pulled by groups) ---------- */
let tours = [], editId = null, resId = null, resTab = 0;

/* ---------- sportsbook affiliate partners ---------- */
let offs = [];
const oerr = m => { $("o-error").textContent = m || ""; };
function drawOffers() {
    $("o-list").innerHTML = offs.map(o => `<div class="group-card" data-id="${esc(o.id)}"><div class="gc-main"><b>${esc(o.name)}</b> <span class="pill ${o.active ? "w" : ""}">${o.active ? "Active" : "Hidden"}</span>
        <div class="muted">${esc(o.blurb || "")}${o.states ? " · " + esc(o.states) : ""}</div><div class="muted" style="word-break:break-all">${esc(o.url)}</div></div>
        <div class="row-btns"><button class="btn" data-o="toggle">${o.active ? "Hide" : "Activate"}</button><button class="btn" data-o="edit">Edit</button><button class="btn danger" data-o="del">Delete</button></div></div>`).join("") || '<p class="empty">No partners yet. Add one below.</p>';
}
$("o-master").onchange = async e => { oerr(""); try { await setDoc(doc(db, "siteConfig", "offers"), { on: e.target.checked }); } catch (er) { oerr("Couldn't save: " + (er.code || er.message)); e.target.checked = !e.target.checked; } };
let offEdit = null;
$("o-add").onclick = async () => {
    oerr("");
    const name = $("o-name").value.trim(), url = $("o-url").value.trim();
    if (!name) return oerr("Enter the partner's name.");
    if (!/^https:\/\//.test(url)) return oerr("The link must start with https://");
    const prev = offs.find(x => x.id === offEdit);
    const data = { name, url, blurb: $("o-blurb").value.trim(), states: $("o-states").value.trim(), active: prev ? !!prev.active : false, order: prev ? (prev.order || 0) : offs.length + 1, updatedAt: serverTimestamp() };
    try {
        await setDoc(doc(db, "offers", offEdit || "o" + Date.now().toString(36)), data);
        offEdit = null; ["o-name", "o-url", "o-blurb", "o-states"].forEach(i => { $(i).value = ""; }); $("o-add").textContent = "Add partner";
    } catch (er) { oerr("Couldn't save: " + (er.code || er.message)); }
};
$("o-list").onclick = async e => {
    const b = e.target.closest("button[data-o]"); if (!b) return; oerr("");
    const id = b.closest(".group-card").dataset.id, o = offs.find(x => x.id === id); if (!o) return;
    try {
        if (b.dataset.o === "toggle") await updateDoc(doc(db, "offers", id), { active: !o.active, updatedAt: serverTimestamp() });
        else if (b.dataset.o === "edit") { offEdit = id; $("o-name").value = o.name; $("o-url").value = o.url; $("o-blurb").value = o.blurb || ""; $("o-states").value = o.states || ""; $("o-add").textContent = "Save changes"; $("o-name").focus(); }
        else if (b.dataset.o === "del" && confirm('Delete "' + o.name + '"?')) await deleteDoc(doc(db, "offers", id));
    } catch (er) { oerr("Couldn't save: " + (er.code || er.message)); }
};
const ms = t => (t?.toMillis ? t.toMillis() : t) || 0;
const toLocalInput = v => { if (!v) return ""; const d = new Date(v - new Date(v).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
const shape = t => { try { return BK.structure(t); } catch (e) { return null; } };
const fmt = v => v ? new Date(v).toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "no lock set";
const asT = d => ({ ...d, regions: d.regions || [], results: d.results || {}, lock: ms(d.lock) });

function drawTours() {
    $("t-list").innerHTML = tours.slice().sort((a, b) => (b.year || 0) - (a.year || 0)).map(d => {
        const t = asT(d), n = Object.keys(t.results).length;
        return `<div class="group-card" data-id="${esc(d.id)}">
            <div><strong>${esc(d.name)}</strong> <span class="badge ${d.published ? "pre" : ""}">${d.published ? "published" : "draft"}</span> <span class="muted">${esc(BK.KINDS[d.kind]?.label || d.kind)} &middot; ${esc(String(d.year || ""))}</span></div>
            <div class="muted">Locks ${esc(fmt(t.lock))} &middot; ${n} result${n === 1 ? "" : "s"} entered</div>
            <div class="row-btns"><button class="btn" data-t="edit">Edit teams &amp; settings</button><button class="btn" data-t="results">Enter results</button><button class="btn danger" data-t="del">Delete</button></div></div>`;
    }).join("") || `<p class="empty">No brackets yet. Click &ldquo;+ New bracket&rdquo;.</p>`;
}
$("t-list").onclick = async e => {
    const b = e.target.closest("button[data-t]"); if (!b) return;
    const id = b.closest(".group-card").dataset.id, d = tours.find(x => x.id === id); fail("");
    if (b.dataset.t === "edit") openEditor(d);
    else if (b.dataset.t === "results") openResults(id);
    else if (b.dataset.t === "del") {
        if (!confirm(`Delete "${d.name}"? Groups that added it lose it, and their members' picks become unreachable.`)) return;
        try { await deleteDoc(doc(db, "tournaments", id)); if (editId === id) $("t-editor").hidden = true; if (resId === id) closeResults(); } catch (er) { fail("Couldn't delete: " + (er.code || er.message)); }
    }
};

const kindOptions = () => Object.entries(BK.KINDS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join("");
$("te-kind").innerHTML = kindOptions();
function drawRegionBoxes(kind, data) {
    const K = BK.KINDS[kind], have = data?.regions || [];
    if (kind === "ncaam") {
        $("te-regions").innerHTML = [0, 1, 2, 3].map(i => `<fieldset class="bk-region"><legend>Region ${i + 1}</legend>
            <input id="te-rn${i}" type="text" maxlength="24" value="${esc(have[i]?.name || K.defaultNames[i])}" aria-label="Region ${i + 1} name">
            <textarea id="te-rt${i}" rows="16" placeholder="One team per line, seed 1 first and seed 16 last" aria-label="Region ${i + 1} teams">${esc((have[i]?.teams || []).join("\n"))}</textarea></fieldset>`).join("");
        $("te-hint").textContent = "After Selection Sunday, enter the 64 teams: 16 per region, one per line, in seed order (1 seed first, 16 seed last). Put the regions in Final Four order: regions 1 and 2 meet in one semifinal, 3 and 4 in the other. Fix a team's spelling any time without losing anyone's picks.";
    } else {
        $("te-regions").innerHTML = `<fieldset class="bk-region" style="grid-column:1/-1"><legend>Knockout teams</legend>
            <textarea id="te-rt0" rows="18" placeholder="One team per line, in bracket order" aria-label="Teams in bracket order">${esc((have[0]?.teams || []).join("\n"))}</textarea></fieldset>`;
        $("te-hint").textContent = "One team per line in bracket order: the first two teams meet in the first game, the next two in the second, and so on. Use 8, 16, 32 or 64 teams. The winners of games 1 and 2 meet in the next round, so list the teams the way the official bracket reads from top to bottom.";
    }
}
function openEditor(d) {
    editId = d?.id || null; resId = null; $("t-results").hidden = true;
    const kind = d?.kind || "ncaam", y = d?.year || (new Date().getMonth() >= 6 ? new Date().getFullYear() + 1 : new Date().getFullYear());
    $("te-title").textContent = d ? d.name : "New bracket";
    $("te-kind").value = kind; $("te-kind").disabled = !!d;
    $("te-name").value = d?.name || (kind === "ncaam" ? "March Madness" : "World Cup");
    $("te-year").value = y; $("te-lock").value = toLocalInput(ms(d?.lock) || (kind === "ncaam" ? new Date(y, 2, 19, 12, 0).getTime() : 0));
    $("te-pub").checked = !!d?.published; $("te-error").textContent = ""; $("te-msg").textContent = "";
    drawRegionBoxes(kind, d); $("t-editor").hidden = false; $("t-editor").scrollIntoView({ behavior: "smooth", block: "start" });
}
$("t-new").onclick = () => openEditor(null);
$("te-kind").onchange = () => {
    const k = $("te-kind").value; $("te-name").value = k === "ncaam" ? "March Madness" : "World Cup";
    $("te-lock").value = k === "ncaam" ? toLocalInput(new Date(Number($("te-year").value) || 2027, 2, 19, 12, 0).getTime()) : "";
    drawRegionBoxes(k, null);
};
$("te-cancel").onclick = () => { $("t-editor").hidden = true; editId = null; };
$("te-save").onclick = async () => {
    const err = $("te-error"); err.textContent = ""; fail("");
    const kind = $("te-kind").value, name = $("te-name").value.trim(), year = Number($("te-year").value), lock = new Date($("te-lock").value).getTime();
    const lines = id => $(id).value.split("\n").map(x => x.replace(/^\s*\d{1,2}[.)]\s+/, "").trim()).filter(Boolean);
    if (!name) { err.textContent = "Give the bracket a name."; return; }
    if (!year) { err.textContent = "Enter the year."; return; }
    if (!lock) { err.textContent = "Pick the date and time the picks lock."; return; }
    let regions;
    if (kind === "ncaam") {
        regions = [0, 1, 2, 3].map(i => ({ name: $("te-rn" + i).value.trim() || `Region ${i + 1}`, teams: lines("te-rt" + i) }));
        const bad = regions.findIndex(r => r.teams.length !== 16);
        if (bad >= 0) { err.textContent = `${regions[bad].name} needs exactly 16 teams (it has ${regions[bad].teams.length}).`; return; }
    } else {
        const teams = lines("te-rt0");
        if (![8, 16, 32, 64].includes(teams.length)) { err.textContent = `Use 8, 16, 32 or 64 teams (you have ${teams.length}).`; return; }
        regions = [{ name: "Knockout stage", teams }];
    }
    if ($("te-pub").checked && regions.some(r => new Set(r.teams.map(x => x.toLowerCase())).size !== r.teams.length) &&
        !confirm("Two teams in a region share a name. Publish anyway?")) return;
    const prev = editId ? tours.find(x => x.id === editId) : null;
    let results = prev?.results || {}, finalScore = prev?.finalScore ?? null;
    const sameShape = prev && prev.regions?.length === regions.length && prev.regions[0].teams.length === regions[0].teams.length;
    if (prev && !sameShape) {
        if (!confirm("The number of teams changed, so the official results will be cleared. Continue?")) return;
        results = {}; finalScore = null;
    }
    let id = editId;
    if (!id) { id = `${kind}-${year}`; let n = 2; while (tours.some(x => x.id === id)) id = `${kind}-${year}-${n++}`; }
    try {
        await setDoc(doc(db, "tournaments", id), { kind, name, year, regions, lock: Timestamp.fromMillis(lock), results, finalScore, published: $("te-pub").checked, updatedAt: serverTimestamp() });
        editId = id; $("te-title").textContent = name; $("te-kind").disabled = true;
        $("te-msg").textContent = "Saved."; setTimeout(() => { $("te-msg").textContent = ""; }, 3000);
    } catch (e) { console.error(e); err.textContent = "Couldn't save: " + (e.code || e.message); }
};

// results: click the winner of each game
function openResults(id) { resId = id; resTab = 0; $("t-editor").hidden = true; editId = null; $("t-results").hidden = false; drawResults(); $("t-results").scrollIntoView({ behavior: "smooth", block: "start" }); }
function closeResults() { resId = null; $("t-results").hidden = true; }
$("tr-close").onclick = closeResults;
function drawResults() {
    const d = tours.find(x => x.id === resId); if (!d) { closeResults(); return; }
    const t = asT(d), s = shape(t); if (!s) return;
    $("tr-title").textContent = `${d.name} ${d.year || ""}`;
    const names = BK.tabNames(t, s); if (resTab >= names.length) resTab = 0;
    $("tr-tabs").innerHTML = names.map((n, i) => `<button type="button" data-tab="${i}" class="${i === resTab ? "on" : ""}" role="tab">${esc(n)}</button>`).join("");
    $("tr-tabs").hidden = names.length < 2;
    $("tr-board").innerHTML = BK.board(esc, t, s, resTab, t.results, t.results, true, true);
    $("tr-count").textContent = `${s.all.filter(g => t.results[g]).length} of ${s.all.length} results entered`;
    if (document.activeElement !== $("tr-final")) $("tr-final").value = d.finalScore ?? "";
}
$("tr-tabs").onclick = e => { const b = e.target.closest("button[data-tab]"); if (!b) return; resTab = Number(b.dataset.tab); drawResults(); };
$("tr-board").onclick = async e => {
    const b = e.target.closest("button[data-g]"); if (!b) return;
    const d = tours.find(x => x.id === resId), t = asT(d), s = shape(t), g = b.dataset.g, key = b.dataset.t;
    const res = { ...t.results };
    if (res[g] === key) delete res[g]; else res[g] = key;
    BK.tidy(s, res); $("tr-error").textContent = "";
    d.results = res; drawResults();
    try { await updateDoc(doc(db, "tournaments", resId), { results: res, updatedAt: serverTimestamp() }); } catch (er) { $("tr-error").textContent = "Couldn't save: " + (er.code || er.message); }
};
$("tr-final").onchange = async () => {
    const v = $("tr-final").value;
    try { await updateDoc(doc(db, "tournaments", resId), { finalScore: v === "" ? null : Number(v), updatedAt: serverTimestamp() }); } catch (er) { $("tr-error").textContent = "Couldn't save: " + (er.code || er.message); }
};
