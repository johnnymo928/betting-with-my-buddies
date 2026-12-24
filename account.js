/* Delete my account: removes what the rules let a member remove, leaves the group, then deletes the sign-in.
   Past bets and picks stay in the group's history (see the page text). Nothing here needs a server. */
import { auth, db, esc } from "./fb.js";
import { onAuthStateChanged, EmailAuthProvider, reauthenticateWithCredential, deleteUser } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { collection, collectionGroup, doc, getDoc, getDocs, deleteDoc, query, where } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const $ = id => document.getElementById(id);
let user = null, mems = [], busy = false;
const say = m => { $("ac-status").textContent = m || ""; };
const err = m => { $("ac-error").textContent = m || ""; };

onAuthStateChanged(auth, async u => {
    if (!u) { location.replace("index.html"); return; }
    user = u;
    const s = await getDocs(collection(db, "users", u.uid, "memberships")).catch(() => ({ docs: [] }));
    mems = await Promise.all(s.docs.map(async d => {
        const g = await getDoc(doc(db, "groups", d.id)).catch(() => null);
        return { id: d.id, role: (g && g.exists() && g.data().ownerUid === u.uid) ? "owner" : d.data().role, name: (g && g.exists() && g.data().name) || d.data().groupName || d.id, status: g && g.exists() ? g.data().status : "gone" };
    }));
    const owned = mems.filter(m => m.role === "owner" && m.status !== "deleted" && m.status !== "gone");
    if (owned.length) {
        $("ac-blocked").hidden = false;
        $("ac-blocked").innerHTML = `<div class="form-error" style="display:block">You own ${owned.map(o => `<b>${esc(o.name)}</b>`).join(", ")}. Delete ${owned.length > 1 ? "those groups" : "that group"} first (open the group, then Admin, then Delete group), then come back here.</div>`;
        $("ac-form").hidden = true;
    }
    $("ac-groups").textContent = mems.length ? "You will be removed from: " + mems.map(m => m.name).join(", ") + "." : "You aren't in any groups.";
});

const del = async ref => { try { await deleteDoc(ref); } catch (e) { /* not ours to delete or already gone: the group keeps it */ } };
const delWhere = async (q, onDoc) => { try { const s = await getDocs(q); for (const d of s.docs) { if (onDoc) await onDoc(d); await del(d.ref); } } catch (e) { /* skip */ } };

async function cleanGroup(m) {
    const uid = user.uid, g = ["groups", m.id];
    if (m.status === "active") {
        await delWhere(query(collection(db, ...g, "comments"), where("authorUid", "==", uid)));
        await delWhere(query(collection(db, ...g, "posts"), where("authorUid", "==", uid)));
        await delWhere(query(collection(db, ...g, "poolPicks"), where("authorUid", "==", uid)));            // only ones not started are removable
        await delWhere(query(collection(db, ...g, "bets"), where("authorUid", "==", uid)), async d => { const k = d.data().kickoff; if (k && k.toMillis && k.toMillis() > Date.now()) await del(doc(db, ...g, "bets", d.id, "private", "stake")); });   // only ones not started are removable
        try { const ps = await getDocs(collection(db, ...g, "pulls")); for (const p of ps.docs) await del(doc(db, ...g, "pulls", p.id, "entries", uid)); } catch (e) {}
        await del(doc(db, ...g, "members", uid));                                                            // leave the group
    }
    await del(doc(db, "users", uid, "memberships", m.id));
}

$("ac-form").onsubmit = async e => {
    e.preventDefault(); if (busy) return; err("");
    const pass = $("ac-pass").value;
    if (!pass) return err("Enter your password.");
    if ($("ac-confirm").value.trim() !== "DELETE") return err("Type DELETE to confirm.");
    if (!confirm("Delete your account for good? This can't be undone.")) return;
    busy = true; $("ac-go").disabled = true;
    try {
        say("Checking your password…");
        try { await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, pass)); }
        catch (x) { busy = false; $("ac-go").disabled = false; say(""); return err(["auth/wrong-password", "auth/invalid-credential"].includes(x.code) ? "That password isn't right." : "Couldn't confirm your password (" + (x.code || x.message) + ")."); }
        say("Removing you from your groups…");
        for (const m of mems) await cleanGroup(m);
        say("Removing your shared stats…");
        await delWhere(query(collection(db, "sharedBets"), where("authorUid", "==", user.uid)));
        say("Deleting your profile…");
        try { const ds = await getDocs(collection(db, "users", user.uid, "devices")); for (const d of ds.docs) await del(d.ref); } catch (x) {}   // push notification addresses
        await del(doc(db, "users", user.uid));
        say("Deleting your sign-in…");
        await deleteUser(user);
        try { localStorage.clear(); sessionStorage.clear(); } catch (x) {}
        location.replace("welcome.html?deleted=1");
    } catch (x) {
        busy = false; $("ac-go").disabled = false; say("");
        err("Something went wrong (" + (x.code || x.message) + "). Your account may be partly cleaned up. Try again, or email bettinwithbuddies@gmail.com.");
    }
};
