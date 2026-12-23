// Group members screen for owners and admins: approvals, roles, removal, invite code, settings.
import { auth, db, esc } from "./fb.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
    doc, getDoc, setDoc, updateDoc, writeBatch, collection, onSnapshot, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const $ = id => document.getElementById(id);
const gid = new URLSearchParams(location.search).get("g");
let me = null, group = null, myRole = null, members = [], unsubs = [];
const fail = (id, m) => { $(id).textContent = m; };

function code8() {
    const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    return [...crypto.getRandomValues(new Uint8Array(8))].map(x => A[x % A.length]).join("");
}

onAuthStateChanged(auth, async u => {
    unsubs.forEach(f => f()); unsubs = [];
    if (!u) { location.href = "index.html"; return; }
    if (!gid) { fail("top-error", "No group selected."); return; }
    me = u;
    try {
        const g = await getDoc(doc(db, "groups", gid));
        if (!g.exists()) throw new Error("none");
        group = g.data();
        const m = await getDoc(doc(db, "groups", gid, "members", u.uid));
        myRole = m.exists() ? m.data().role : null;
    } catch (e) { fail("top-error", "You don't have access to this group."); return; }
    if (group.status !== "active") { fail("top-error", "This group is not active."); return; }
    if (myRole !== "owner" && myRole !== "admin") { fail("top-error", "Only the owner or an admin can manage members."); return; }
    $("gname").textContent = group.name;
    ["req-panel", "mem-panel", "invite-panel"].forEach(id => $(id).hidden = false);
    $("owner-panel").hidden = myRole !== "owner";
    $("join-panel").hidden = false;
    $("g-autojoin").checked = group.autoJoin === true;
    $("features-panel").hidden = false;
    try { const f = await getDoc(doc(db, "groups", gid, "settings", "fantasy")); $("g-fantasy").checked = f.exists() && f.data().enabled === true; } catch (e) { /* stays off */ }
    $("sports-panel").hidden = false;                         // owners and admins (this page is already limited to them)
    $("g-name").value = group.name;
    $("g-global").checked = !!group.allowGlobal;
    const legacy = group.sports || (group.sport === "basketball" ? ["nba", "ncaab"] : group.sport && group.sport !== "football" ? [group.sport] : ["nfl", "ncaaf"]);
    document.querySelectorAll('input[name="g-sports"]').forEach(x => { x.checked = legacy.includes(x.value); });
    $("code").textContent = group.inviteCode;
    unsubs.push(onSnapshot(collection(db, "groups", gid, "members"), s => {
        members = s.docs.map(d => ({ uid: d.id, ...d.data() }));
        drawMembers();
    }, () => fail("top-error", "Couldn't load members.")));
    unsubs.push(onSnapshot(collection(db, "groups", gid, "requests"), s => drawRequests(s.docs.map(d => ({ uid: d.id, ...d.data() }))),
        () => fail("top-error", "Couldn't load requests.")));
});

// ---------- requests ----------
function drawRequests(reqs) {
    const pending = reqs.filter(r => r.status === "pending");
    $("no-req").hidden = pending.length > 0;
    $("req-list").innerHTML = pending.map(r => `
        <div class="group-card"><strong>${esc(r.displayName)}</strong>
            <div class="row-btns">
                <button class="btn primary" data-act="approve" data-uid="${esc(r.uid)}" data-name="${esc(r.displayName)}">Approve</button>
                <button class="btn danger" data-act="deny" data-uid="${esc(r.uid)}">Deny</button>
            </div></div>`).join("");
}
$("req-list").onclick = async e => {
    const b = e.target.closest("button"); if (!b) return;
    b.disabled = true; fail("top-error", "");
    const uid = b.dataset.uid;
    try {
        if (b.dataset.act === "approve") {
            const batch = writeBatch(db);
            batch.set(doc(db, "groups", gid, "members", uid), { role: "member", profileName: b.dataset.name, joinedAt: serverTimestamp() });
            batch.set(doc(db, "users", uid, "memberships", gid), { role: "member", groupName: group.name, joinedAt: serverTimestamp() });
            batch.delete(doc(db, "groups", gid, "requests", uid));
            await batch.commit();
        } else {
            await updateDoc(doc(db, "groups", gid, "requests", uid), { status: "denied" });
        }
    } catch (err) { fail("top-error", "That didn't work. Try again."); b.disabled = false; }
};

// ---------- members ----------
const RANK = { owner: 0, admin: 1, member: 2 };
function drawMembers() {
    const list = [...members].sort((a, b) => RANK[a.role] - RANK[b.role] || String(a.profileName).localeCompare(String(b.profileName)));
    $("mem-count").textContent = `${list.length} member${list.length === 1 ? "" : "s"}`;
    $("mem-list").innerHTML = list.map(m => {
        const isMe = m.uid === me.uid;
        const canRole = myRole === "owner" && m.role !== "owner";
        const canRemove = m.role !== "owner" && !isMe && (myRole === "owner" || (myRole === "admin" && m.role === "member"));
        return `<div class="group-card"><div><strong>${esc(m.profileName)}</strong>${isMe ? " (you)" : ""}
            <span class="role role-${esc(m.role)}">${esc(m.role)}</span></div>
            <div class="row-btns">
                ${canRole ? `<select data-uid="${esc(m.uid)}" aria-label="Role for ${esc(m.profileName)}">
                    <option value="member" ${m.role === "member" ? "selected" : ""}>Member</option>
                    <option value="admin" ${m.role === "admin" ? "selected" : ""}>Admin</option></select>` : ""}
                ${canRemove ? `<button class="btn danger" data-remove="${esc(m.uid)}" data-name="${esc(m.profileName)}">Remove</button>` : ""}
            </div></div>`;
    }).join("");
}
$("mem-list").onchange = async e => {
    const s = e.target.closest("select"); if (!s) return;
    fail("top-error", "");
    try {
        const batch = writeBatch(db);
        batch.update(doc(db, "groups", gid, "members", s.dataset.uid), { role: s.value });
        batch.update(doc(db, "users", s.dataset.uid, "memberships", gid), { role: s.value });
        await batch.commit();
    } catch (err) { fail("top-error", "Couldn't change that role."); drawMembers(); }
};
$("mem-list").onclick = async e => {
    const b = e.target.closest("button[data-remove]"); if (!b) return;
    if (!confirm(`Remove ${b.dataset.name} from the group?`)) return;
    fail("top-error", "");
    try {
        const batch = writeBatch(db);
        batch.delete(doc(db, "groups", gid, "members", b.dataset.remove));
        batch.delete(doc(db, "users", b.dataset.remove, "memberships", gid));
        await batch.commit();
    } catch (err) { fail("top-error", "Couldn't remove that member."); }
};

// ---------- invite code ----------
$("copy-code").onclick = async () => {
    try { await navigator.clipboard.writeText(group.inviteCode); $("invite-note").textContent = "Copied."; }
    catch { $("invite-note").textContent = "Select the code and copy it."; }
};
$("reset-code").onclick = async () => {
    if (!confirm("Make a new code? The old one stops working.")) return;
    const old = group.inviteCode, nu = code8();
    try {
        const batch = writeBatch(db);
        batch.delete(doc(db, "inviteCodes", old));
        batch.set(doc(db, "inviteCodes", nu), { gid });
        batch.update(doc(db, "groups", gid), { inviteCode: nu });
        await batch.commit();
        group.inviteCode = nu; $("code").textContent = nu; $("invite-note").textContent = "New code ready.";
    } catch (err) { $("invite-note").textContent = "Couldn't make a new code."; }
};

// ---------- owner settings ----------
$("name-form").onsubmit = async e => {
    e.preventDefault(); fail("owner-error", "");
    const name = $("g-name").value.trim(); if (!name) return;
    try { await updateDoc(doc(db, "groups", gid), { name }); group.name = name; $("gname").textContent = name; }
    catch { fail("owner-error", "Couldn't rename the group."); }
};
$("g-sports").onchange = async e => {
    fail("owner-error", "");
    const sports = [...document.querySelectorAll('input[name="g-sports"]:checked')].map(x => x.value);
    if (!sports.length) { e.target.checked = true; return fail("sports-msg", "A group needs at least one sport."); }
    try { await updateDoc(doc(db, "groups", gid), { sports }); group.sports = sports; fail("sports-msg", "Saved."); }
    catch { e.target.checked = !e.target.checked; fail("sports-msg", "Couldn't change the sports."); }
};
$("g-global").onchange = async e => {
    fail("owner-error", "");
    try { await updateDoc(doc(db, "groups", gid), { allowGlobal: e.target.checked }); group.allowGlobal = e.target.checked; }
    catch { e.target.checked = !e.target.checked; fail("owner-error", "Couldn't change that setting."); }
};
$("del-form").onsubmit = async e => {
    e.preventDefault(); fail("owner-error", "");
    if ($("del-name").value.trim() !== group.name) { fail("owner-error", "Type the group name exactly to confirm."); return; }
    try {
        await updateDoc(doc(db, "groups", gid), { status: "deleted", deletedBy: "owner", deletedAt: serverTimestamp() });
        location.href = "index.html";
    } catch { fail("owner-error", "Couldn't delete the group."); }
};

$("g-fantasy").onchange = async e => {
    const on = e.target.checked;
    try {
        const ref = doc(db, "groups", gid, "settings", "fantasy"), cur = await getDoc(ref);
        await setDoc(ref, { leagues: cur.exists() ? (cur.data().leagues || []) : [], enabled: on });
        fail("features-msg", on ? "Fantasy is on. Everyone in the group now sees it in the menu." : "Fantasy is off and hidden from the menu.");
    } catch { e.target.checked = !on; fail("features-msg", "Couldn't change that."); }
};

$("g-autojoin").onchange = async e => {
    const on = e.target.checked;
    try { await updateDoc(doc(db, "groups", gid), { autoJoin: on }); group.autoJoin = on; fail("join-msg", on ? "On: people who scan the QR code join right away." : "Off: scanning sends a request you approve."); }
    catch { e.target.checked = !on; fail("join-msg", "Couldn't change that."); }
};
