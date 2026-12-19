import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import {
  initializeTestEnvironment, assertSucceeds, assertFails,
} from "@firebase/rules-unit-testing";
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, collectionGroup,
  query, where, getDocs, serverTimestamp, Timestamp,
} from "firebase/firestore";

let env;
const future = () => Timestamp.fromMillis(Date.now() + 3600e3);
const past = () => Timestamp.fromMillis(Date.now() - 3600e3);

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "bwmb-test",
    firestore: { rules: readFileSync("../firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
  });
});
after(async () => { await env.cleanup(); });

const as = (u, claims = {}) => env.authenticatedContext(u, { email: u + "@x.com", ...claims }).firestore();

// Seed: group g1 (active, allowGlobal) owner=own, admin=adm, member=mem; outsider=out
async function seed(extra = {}) {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "groups/g1"), {
      name: "G1", ownerUid: "own", inviteCode: "ABC", status: "active", allowGlobal: true,
      createdAt: Timestamp.now(), deletedAt: null, deletedBy: null, ...extra,
    });
    for (const [u, role] of [["own", "owner"], ["adm", "admin"], ["mem", "member"], ["mem2", "member"]])
      await setDoc(doc(db, `groups/g1/members/${u}`), { role, profileName: u, joinedAt: Timestamp.now() });
    await setDoc(doc(db, "groups/g1/bets/b1"), {
      authorUid: "mem", authorName: "mem", groupId: "g1", createdAt: Timestamp.now(), kickoff: future(),
      type: "single", odds: -110, book: "fd", status: "pending", public: true, groupAllowsGlobal: true, units: null, legs: [],
    });
    await setDoc(doc(db, "groups/g1/bets/b2"), {
      authorUid: "mem", authorName: "mem", groupId: "g1", createdAt: Timestamp.now(), kickoff: past(),
      type: "single", odds: -110, book: "fd", status: "pending", public: false, groupAllowsGlobal: true, units: null, legs: [],
    });
    await setDoc(doc(db, "groups/g1/bets/b1/private/stake"), { amount: 25 });
    await setDoc(doc(db, "inviteCodes/ABC"), { gid: "g1" });
  });
}
beforeEach(seed);

test("outsider cannot read group data", async () => {
  await assertFails(getDoc(doc(as("out"), "groups/g1/bets/b2"))); // private bet
  await assertFails(getDoc(doc(as("out"), "groups/g1/members/mem")));
  await assertSucceeds(getDoc(doc(as("out"), "groups/g1/bets/b1"))); // public bet is global by design
});
test("member can read bets, not others' stakes", async () => {
  await assertSucceeds(getDoc(doc(as("mem2"), "groups/g1/bets/b1")));
  await assertFails(getDoc(doc(as("mem2"), "groups/g1/bets/b1/private/stake")));
});
test("author and admin can read stake", async () => {
  await assertSucceeds(getDoc(doc(as("mem"), "groups/g1/bets/b1/private/stake")));
  await assertSucceeds(getDoc(doc(as("adm"), "groups/g1/bets/b1/private/stake")));
});

test("anyone signed in can create a group and become owner (batch)", async () => {
  const db = as("newbie");
  const b = writeBatch(db);
  b.set(doc(db, "groups/g2"), { name: "Mine", ownerUid: "newbie", inviteCode: "ZZZ", status: "active",
    allowGlobal: false, createdAt: Timestamp.now(), deletedAt: null, deletedBy: null });
  b.set(doc(db, "groups/g2/members/newbie"), { role: "owner", profileName: "N", joinedAt: Timestamp.now() });
  b.set(doc(db, "inviteCodes/ZZZ"), { gid: "g2" });
  b.set(doc(db, "users/newbie/memberships/g2"), { role: "owner", groupName: "Mine", joinedAt: Timestamp.now() });
  await assertSucceeds(b.commit());
});
test("cannot make yourself owner of an existing group", async () => {
  const db = as("out");
  await assertFails(setDoc(doc(db, "groups/g1/members/out"), { role: "owner", profileName: "x", joinedAt: Timestamp.now() }));
});
test("cannot add yourself as member without approval", async () => {
  const db = as("out");
  await assertFails(setDoc(doc(db, "groups/g1/members/out"), { role: "member", profileName: "x", joinedAt: Timestamp.now() }));
});

test("join request flow: request then admin approval", async () => {
  await assertSucceeds(getDoc(doc(as("out"), "inviteCodes/ABC")));
  await assertSucceeds(setDoc(doc(as("out"), "groups/g1/requests/out"),
    { displayName: "Out", requestedAt: Timestamp.now(), status: "pending" }));
  await assertFails(getDoc(doc(as("mem"), "groups/g1/requests/out"))); // plain member can't see
  await assertSucceeds(getDoc(doc(as("adm"), "groups/g1/requests/out")));
  const adm = as("adm");
  const b = writeBatch(adm);
  b.set(doc(adm, "groups/g1/members/out"), { role: "member", profileName: "Out", joinedAt: Timestamp.now() });
  b.delete(doc(adm, "groups/g1/requests/out"));
  await assertSucceeds(b.commit());
});
test("plain member cannot approve", async () => {
  await setDoc(doc(as("out"), "groups/g1/requests/out"),
    { displayName: "Out", requestedAt: Timestamp.now(), status: "pending" });
  await assertFails(setDoc(doc(as("mem"), "groups/g1/members/out"), { role: "member", profileName: "Out", joinedAt: Timestamp.now() }));
});
test("cannot list invite codes", async () => {
  await assertFails(getDocs(query(collectionGroup(as("out"), "inviteCodes"))));
});

test("only owner changes roles; admin cannot promote", async () => {
  await assertSucceeds(updateDoc(doc(as("own"), "groups/g1/members/mem"), { role: "admin" }));
  await assertFails(updateDoc(doc(as("adm"), "groups/g1/members/mem2"), { role: "admin" }));
});
test("owner cannot be demoted or removed", async () => {
  await assertFails(updateDoc(doc(as("own"), "groups/g1/members/own"), { role: "member" }));
  await assertFails(deleteDoc(doc(as("adm"), "groups/g1/members/own")));
  await assertFails(deleteDoc(doc(as("own"), "groups/g1/members/own")));
});
test("admin removes member but not another admin", async () => {
  await assertSucceeds(deleteDoc(doc(as("adm"), "groups/g1/members/mem2")));
  await assertFails(deleteDoc(doc(as("mem"), "groups/g1/members/adm")));
});

test("member creates own bet; cannot spoof author", async () => {
  const bet = (author) => ({ authorUid: author, authorName: "x", groupId: "g1", createdAt: Timestamp.now(),
    kickoff: future(), type: "single", odds: 150, book: "dk", status: "pending", public: false,
    groupAllowsGlobal: true, units: null, legs: [] });
  await assertSucceeds(setDoc(doc(as("mem"), "groups/g1/bets/n1"), bet("mem")));
  await assertFails(setDoc(doc(as("mem"), "groups/g1/bets/n2"), bet("mem2")));
});
test("cannot claim public when group disallows global", async () => {
  await env.withSecurityRulesDisabled(async (c) => updateDoc(doc(c.firestore(), "groups/g1"), { allowGlobal: false }));
  await assertFails(setDoc(doc(as("mem"), "groups/g1/bets/n3"), {
    authorUid: "mem", authorName: "x", groupId: "g1", createdAt: Timestamp.now(), kickoff: future(),
    type: "single", odds: 100, book: "dk", status: "pending", public: true, groupAllowsGlobal: true, units: null, legs: [] }));
});
test("author edits before kickoff, not after", async () => {
  await assertSucceeds(updateDoc(doc(as("mem"), "groups/g1/bets/b1"), { odds: 200 }));
  await assertFails(updateDoc(doc(as("mem"), "groups/g1/bets/b2"), { odds: 200 }));
});
test("grading fields updatable after kickoff by author/admin only", async () => {
  await assertSucceeds(updateDoc(doc(as("mem"), "groups/g1/bets/b2"), { status: "won", units: 1.5, legs: [] }));
  await assertSucceeds(updateDoc(doc(as("adm"), "groups/g1/bets/b2"), { status: "lost", units: -1 }));
  await assertFails(updateDoc(doc(as("mem2"), "groups/g1/bets/b2"), { status: "won" }));
  await assertFails(updateDoc(doc(as("adm"), "groups/g1/bets/b2"), { odds: 999 }));
});

test("global leaderboard: public bets of opted-in groups only", async () => {
  const db = as("out"); // not a member of anything
  const q = query(collectionGroup(db, "bets"), where("public", "==", true), where("groupAllowsGlobal", "==", true));
  const snap = await assertSucceeds(getDocs(q));
  if (snap.size !== 1) throw new Error("expected 1 public bet, got " + snap.size);
  await assertFails(getDoc(doc(db, "groups/g1/bets/b1/private/stake")));
  await assertFails(getDocs(query(collectionGroup(db, "bets")))); // unfiltered list denied
});

test("soft delete by owner, then auto-restore by owner", async () => {
  await assertSucceeds(updateDoc(doc(as("own"), "groups/g1"), { status: "deleted", deletedBy: "owner", deletedAt: serverTimestamp() }));
  await assertFails(getDoc(doc(as("mem"), "groups/g1/bets/b2")));         // hidden while deleted
  await assertSucceeds(getDoc(doc(as("own"), "groups/g1")));               // owner can still see group
  await assertSucceeds(updateDoc(doc(as("own"), "groups/g1"), { status: "active", deletedBy: null, deletedAt: null }));
  await assertSucceeds(getDoc(doc(as("mem"), "groups/g1/bets/b2")));
});
test("superadmin deletion is not undone by owner", async () => {
  const sa = as("root", { superadmin: true });
  await assertSucceeds(updateDoc(doc(sa, "groups/g1"), { status: "deleted", deletedBy: "superadmin", deletedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(as("own"), "groups/g1"), { status: "active", deletedBy: null, deletedAt: null }));
  await assertSucceeds(updateDoc(doc(sa, "groups/g1"), { status: "active", deletedBy: null, deletedAt: null }));
});
test("non-owner cannot delete or suspend group; superadmin can read everything", async () => {
  await assertFails(updateDoc(doc(as("adm"), "groups/g1"), { status: "deleted", deletedBy: "owner", deletedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(as("own"), "groups/g1"), { status: "suspended" }));
  const sa = as("root", { superadmin: true });
  await assertSucceeds(getDoc(doc(sa, "groups/g1/bets/b1/private/stake")));
  await assertSucceeds(deleteDoc(doc(sa, "groups/g1")));
  await assertFails(deleteDoc(doc(as("own"), "groups/g1")));
});
test("suspended group blocks member access", async () => {
  await env.withSecurityRulesDisabled(async (c) => updateDoc(doc(c.firestore(), "groups/g1"), { status: "suspended" }));
  await assertFails(getDoc(doc(as("mem"), "groups/g1/bets/b2")));
});
test("users can only touch their own profile; cannot set superadmin", async () => {
  await assertSucceeds(setDoc(doc(as("u1"), "users/u1"), { displayName: "U", email: "u1@x.com", createdAt: Timestamp.now(), shareDefault: false }));
  await assertFails(setDoc(doc(as("u1"), "users/u2"), { displayName: "U", email: "u1@x.com", createdAt: Timestamp.now(), shareDefault: false }));
  await assertFails(setDoc(doc(as("u3"), "users/u3"), { displayName: "U", email: "u3@x.com", createdAt: Timestamp.now(), shareDefault: false, superadmin: true }));
});
