import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import {
  initializeTestEnvironment, assertSucceeds, assertFails,
} from "@firebase/rules-unit-testing";
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, collectionGroup,
  query, where, getDocs, collection, serverTimestamp, Timestamp,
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

// Seed: group g1 (active, allowGlobal) owner=own, admin=adm, member=mem, mem2; outsider=out
const bet = (o = {}) => ({ authorUid: "mem", authorName: "mem", groupId: "g1", createdAt: Timestamp.now(), kickoff: future(),
  type: "single", odds: -110, book: "fd", status: "pending", private: false, stake: 10, units: null, legs: [], ...o });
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
    await setDoc(doc(db, "groups/g1/bets/b1"), bet({ private: true, stake: null }));          // private, before kickoff
    await setDoc(doc(db, "groups/g1/bets/b2"), bet({ kickoff: past() }));                      // visible stake, after kickoff
    await setDoc(doc(db, "groups/g1/bets/b1/private/stake"), { amount: 25 });
    await setDoc(doc(db, "groups/g1/squares/sq1"), { name: "Board", price: 5 });
    await setDoc(doc(db, "inviteCodes/ABC"), { gid: "g1" });
  });
}
beforeEach(seed);

test("outsider cannot read group data", async () => {
  await assertFails(getDoc(doc(as("out"), "groups/g1/bets/b2")));
  await assertFails(getDoc(doc(as("out"), "groups/g1/members/mem")));
  await assertFails(getDoc(doc(as("out"), "groups/g1/bets/b1/private/stake")));
});
test("member sees visible stakes on the bet but not private amounts", async () => {
  const s2 = await assertSucceeds(getDoc(doc(as("mem2"), "groups/g1/bets/b2")));
  if (s2.data().stake !== 10) throw new Error("visible stake missing");
  const s1 = await assertSucceeds(getDoc(doc(as("mem2"), "groups/g1/bets/b1")));
  if (s1.data().stake !== null) throw new Error("private stake leaked on bet");
  await assertFails(getDoc(doc(as("mem2"), "groups/g1/bets/b1/private/stake")));
});
test("author, admins and superadmin can read a private stake", async () => {
  await assertSucceeds(getDoc(doc(as("mem"), "groups/g1/bets/b1/private/stake")));
  await assertSucceeds(getDoc(doc(as("adm"), "groups/g1/bets/b1/private/stake")));
  await assertSucceeds(getDoc(doc(as("own"), "groups/g1/bets/b1/private/stake")));
  await assertSucceeds(getDoc(doc(as("root", { superadmin: true }), "groups/g1/bets/b1/private/stake")));
});

test("anyone signed in can create a group and become owner (batch)", async () => {
  const db = as("newbie");
  const b = writeBatch(db);
  b.set(doc(db, "groups/g2"), { name: "Mine", ownerUid: "newbie", inviteCode: "ZZZ", status: "active", sports: ["nfl"],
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

test("create bets: stake shape and author are enforced", async () => {
  const db = as("mem");
  await assertSucceeds(setDoc(doc(db, "groups/g1/bets/n1"), bet()));                                   // visible stake
  await assertFails(setDoc(doc(db, "groups/g1/bets/n2"), bet({ authorUid: "mem2" })));                  // spoofed author
  await assertFails(setDoc(doc(db, "groups/g1/bets/n3"), bet({ private: true, stake: 5 })));            // private must not expose stake
  await assertFails(setDoc(doc(db, "groups/g1/bets/n4"), bet({ private: false, stake: null })));        // visible needs a stake
  await assertFails(setDoc(doc(db, "groups/g1/bets/n5"), bet({ stake: -3 })));
  const b = writeBatch(db);                                                                              // private bet + its stake
  b.set(doc(db, "groups/g1/bets/n6"), bet({ private: true, stake: null }));
  b.set(doc(db, "groups/g1/bets/n6/private/stake"), { amount: 40 });
  await assertSucceeds(b.commit());
});
test("only the author or an admin can write a private stake", async () => {
  await assertFails(setDoc(doc(as("mem2"), "groups/g1/bets/b1/private/stake"), { amount: 1 }));
  await assertSucceeds(setDoc(doc(as("mem"), "groups/g1/bets/b1/private/stake"), { amount: 30 }));
  await assertSucceeds(setDoc(doc(as("adm"), "groups/g1/bets/b1/private/stake"), { amount: 31 }));
  await assertFails(setDoc(doc(as("mem"), "groups/g1/bets/b2/private/stake"), { amount: 1 }));         // b2 is not private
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
test("cash out / adjusted payout: author or admin can record it, others cannot", async () => {
  await assertSucceeds(updateDoc(doc(as("mem"), "groups/g1/bets/b2"), { payoutX: 1.6, cashedOut: true, status: "won", units: 0.6 }));
  await assertSucceeds(updateDoc(doc(as("adm"), "groups/g1/bets/b2"), { payoutX: null, cashedOut: false, status: "pending", units: 0 }));
  await assertFails(updateDoc(doc(as("mem2"), "groups/g1/bets/b2"), { payoutX: 5, status: "won" }));
});
test("admin can correct a visible stake but not a private bet stake field", async () => {
  await assertSucceeds(updateDoc(doc(as("adm"), "groups/g1/bets/b2"), { stake: 12 }));
  await assertFails(updateDoc(doc(as("adm"), "groups/g1/bets/b1"), { stake: 12 }));
  await assertFails(updateDoc(doc(as("mem2"), "groups/g1/bets/b2"), { stake: 99 }));
});

test("global sharing: author shares a sanitized copy, anyone signed in can read it", async () => {
  const share = (o = {}) => ({ authorUid: "mem", authorName: "mem", groupId: "g1", createdAt: Timestamp.now(),
    type: "single", odds: -110, status: "pending", units: null, ...o });
  await assertSucceeds(setDoc(doc(as("mem"), "sharedBets/b2"), share()));
  await assertSucceeds(getDoc(doc(as("out"), "sharedBets/b2")));
  await assertFails(setDoc(doc(as("mem"), "sharedBets/b1"), share({ odds: 999 })));                     // must match the real bet
  await assertFails(setDoc(doc(as("mem2"), "sharedBets/b2"), share({ authorUid: "mem2" })));            // not their bet
  await assertFails(setDoc(doc(as("mem"), "sharedBets/b2x"), { ...share(), stake: 10 }));               // no stake field allowed
  await assertFails(setDoc(doc(as("out"), "sharedBets/zz"), share({ authorUid: "out" })));              // not a member
});
test("global sharing needs the group to allow it; admin can take a shared bet down", async () => {
  await env.withSecurityRulesDisabled(async (c) => updateDoc(doc(c.firestore(), "groups/g1"), { allowGlobal: false }));
  await assertFails(setDoc(doc(as("mem"), "sharedBets/b2"), { authorUid: "mem", authorName: "mem", groupId: "g1",
    createdAt: Timestamp.now(), type: "single", odds: -110, status: "pending", units: null }));
  await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), "sharedBets/b2"), { authorUid: "mem", groupId: "g1", odds: -110 }));
  await assertSucceeds(deleteDoc(doc(as("adm"), "sharedBets/b2")));
  await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), "sharedBets/b2"), { authorUid: "mem", groupId: "g1", odds: -110 }));
  await assertFails(deleteDoc(doc(as("mem2"), "sharedBets/b2")));
});

test("pool picks: author only, locked at game start, id must match", async () => {
  const pick = (o = {}) => ({ authorUid: "mem", mode: "pickem", season: 2026, week: 14, eventId: "e1", teamId: "30", start: future(), createdAt: Timestamp.now(), ...o });
  await assertSucceeds(setDoc(doc(as("mem"), "groups/g1/poolPicks/pe:mem:e1"), pick()));
  await assertSucceeds(updateDoc(doc(as("mem"), "groups/g1/poolPicks/pe:mem:e1"), { teamId: "31" }));
  await assertFails(updateDoc(doc(as("mem2"), "groups/g1/poolPicks/pe:mem:e1"), { teamId: "32" }));    // someone else's pick
  await assertFails(setDoc(doc(as("mem"), "groups/g1/poolPicks/pe:mem:e2"), pick({ eventId: "e1" }))); // id mismatch
  await assertFails(setDoc(doc(as("mem"), "groups/g1/poolPicks/pe:mem:e3"), pick({ eventId: "e3", start: past() }))); // already started
  await assertSucceeds(setDoc(doc(as("mem"), "groups/g1/poolPicks/sv:mem:2026:14"), pick({ mode: "survivor" })));
  await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), "groups/g1/poolPicks/pe:mem:old"), pick({ eventId: "old", start: past() })));
  await assertFails(updateDoc(doc(as("mem"), "groups/g1/poolPicks/pe:mem:old"), { teamId: "1" }));     // locked
  await assertFails(deleteDoc(doc(as("mem"), "groups/g1/poolPicks/pe:mem:old")));
});
test("squares: admins make boards; each square is claimed once; locked after the draw", async () => {
  await assertFails(setDoc(doc(as("mem"), "groups/g1/squares/sq2"), { name: "x" }));
  await assertSucceeds(setDoc(doc(as("adm"), "groups/g1/squares/sq2"), { name: "x" }));
  const claim = (u, n = 7) => ({ authorUid: u, boardId: "sq1", n, createdAt: Timestamp.now() });
  await assertSucceeds(setDoc(doc(as("mem"), "groups/g1/squareClaims/sq1_7"), claim("mem")));
  await assertFails(setDoc(doc(as("mem2"), "groups/g1/squareClaims/sq1_7"), claim("mem2")));            // already taken
  await assertFails(setDoc(doc(as("mem2"), "groups/g1/squareClaims/sq1_9"), claim("mem2", 8)));         // id must match n
  await assertSucceeds(deleteDoc(doc(as("mem"), "groups/g1/squareClaims/sq1_7")));
  await env.withSecurityRulesDisabled(async (c) => updateDoc(doc(c.firestore(), "groups/g1/squares/sq1"), { numbers: [1, 2] }));
  await assertFails(setDoc(doc(as("mem2"), "groups/g1/squareClaims/sq1_3"), claim("mem2", 3)));          // drawn: locked
});
test("flags: any member can keep score; settings are admin only", async () => {
  await assertSucceeds(setDoc(doc(as("mem"), "groups/g1/flags/flg1"), { mode: "flaggame", flags: 3 }));
  await assertFails(setDoc(doc(as("mem"), "groups/g1/flags/flg2"), { mode: "other" }));
  await assertSucceeds(setDoc(doc(as("adm"), "groups/g1/settings/pool"), { hidden: false }));
  await assertFails(setDoc(doc(as("mem"), "groups/g1/settings/pool"), { hidden: true }));
  await assertFails(getDoc(doc(as("out"), "groups/g1/flags/flg1")));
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

test("admins can soft-delete and restore a bet; members cannot", async () => {
  await assertSucceeds(updateDoc(doc(as("adm"), "groups/g1/bets/b2"), { deleted: true, deletedAt: Date.now() }));
  await assertFails(updateDoc(doc(as("mem2"), "groups/g1/bets/b2"), { deleted: true, deletedAt: Date.now() }));
  await assertSucceeds(updateDoc(doc(as("own"), "groups/g1/bets/b2"), { deleted: false, deletedAt: Date.now() }));
});
test("feedback: members post and read, only admins set the status", async () => {
  await assertSucceeds(setDoc(doc(as("mem"), "groups/g1/feedback/f1"), { authorUid: "mem", text: "idea", category: "Idea", status: "New", createdAt: Date.now() }));
  await assertSucceeds(getDoc(doc(as("mem2"), "groups/g1/feedback/f1")));
  await assertFails(getDoc(doc(as("out"), "groups/g1/feedback/f1")));
  await assertFails(updateDoc(doc(as("mem"), "groups/g1/feedback/f1"), { status: "Done" }));
  await assertSucceeds(updateDoc(doc(as("adm"), "groups/g1/feedback/f1"), { status: "Done" }));
  await assertFails(updateDoc(doc(as("adm"), "groups/g1/feedback/f1"), { text: "edited" }));
});

test("superadmin can list all groups; a normal user cannot", async () => {
  await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), "groups/g2"), { name: "G2", ownerUid: "x", inviteCode: "Q", status: "active", allowGlobal: false, createdAt: Timestamp.now(), deletedAt: null, deletedBy: null }));
  const all = await assertSucceeds(getDocs(collection(as("root", { superadmin: true }), "groups")));
  if (all.size !== 2) throw new Error("expected 2 groups, got " + all.size);
  await assertFails(getDocs(collection(as("mem"), "groups")));
});

test("a group is created with one or more valid sports; the owner can change them, members cannot", async () => {
  const g = (o = {}) => ({ name: "Hoops", ownerUid: "newbie2", inviteCode: "A", status: "active", sports: ["nba", "ncaab"], allowGlobal: false, createdAt: Timestamp.now(), deletedAt: null, deletedBy: null, ...o });
  const db = as("newbie2");
  { const x = g(); delete x.sports; await assertFails(setDoc(doc(db, "groups/g3"), x)); }
  await assertFails(setDoc(doc(db, "groups/g3"), g({ sports: [] })));
  await assertFails(setDoc(doc(db, "groups/g3"), g({ sports: ["curling"] })));
  await assertFails(setDoc(doc(db, "groups/g3"), g({ sports: ["football"] })));
  await assertSucceeds(setDoc(doc(db, "groups/g3"), g()));
  await assertSucceeds(updateDoc(doc(db, "groups/g3"), { sports: ["nhl", "mlb", "nfl", "soccer"] }));
  await assertFails(updateDoc(doc(db, "groups/g3"), { sports: [] }));
  await assertFails(updateDoc(doc(db, "groups/g3"), { sports: ["curling"] }));
  await assertFails(updateDoc(doc(as("mem"), "groups/g1"), { sports: ["nhl"] }));
});
test("a group made before sports existed can still be renamed and can then choose sports", async () => {
  await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), "groups/old1"), { name: "Old", ownerUid: "oldowner", inviteCode: "OLD", status: "active", sport: "football", allowGlobal: false, createdAt: Timestamp.now(), deletedAt: null, deletedBy: null }));
  const db = as("oldowner");
  await assertSucceeds(updateDoc(doc(db, "groups/old1"), { name: "Old renamed" }));
  await assertSucceeds(updateDoc(doc(db, "groups/old1"), { sports: ["nfl", "ncaaf"] }));
});

test("an admin can change the group's sports but nothing else; a member cannot", async () => {
  await assertSucceeds(updateDoc(doc(as("adm"), "groups/g1"), { sports: ["nfl", "soccer"] }));
  await assertFails(updateDoc(doc(as("adm"), "groups/g1"), { sports: [] }));
  await assertFails(updateDoc(doc(as("adm"), "groups/g1"), { sports: ["curling"] }));
  await assertFails(updateDoc(doc(as("adm"), "groups/g1"), { name: "Renamed by admin" }));
  await assertFails(updateDoc(doc(as("adm"), "groups/g1"), { allowGlobal: false }));
  await assertFails(updateDoc(doc(as("mem"), "groups/g1"), { sports: ["nfl"] }));
});

test("tournaments: only the superadmin builds them; admins pull published ones; members pick until the lock", async () => {
  await seed();
  const sup = () => as("boss", { superadmin: true });
  const tour = (o = {}) => ({ kind: "ncaam", name: "March Madness", year: 2027, regions: [], lock: future(), results: {}, published: true, ...o });
  const entry = (u, o = {}) => ({ authorUid: u, picks: { "1-0": "0-1" }, tiebreak: 140, updatedAt: Date.now(), ...o });
  const E = (u) => `groups/g1/pulls/t1/entries/${u}`;
  // only the superadmin writes; signed-in users read published ones; drafts stay hidden
  await assertFails(setDoc(doc(as("adm"), "tournaments/t1"), tour()));
  await assertSucceeds(setDoc(doc(sup(), "tournaments/t1"), tour()));
  await assertSucceeds(setDoc(doc(sup(), "tournaments/draft"), tour({ published: false })));
  await assertSucceeds(getDoc(doc(as("mem"), "tournaments/t1")));
  await assertFails(getDoc(doc(as("mem"), "tournaments/draft")));
  await assertSucceeds(getDocs(query(collection(as("mem"), "tournaments"), where("published", "==", true))));
  await assertFails(getDocs(collection(as("mem"), "tournaments")));
  await assertSucceeds(getDoc(doc(sup(), "tournaments/draft")));
  // not pulled yet: nobody can enter
  await assertFails(setDoc(doc(as("mem"), E("mem")), entry("mem")));
  // pulling: admins only, published only
  const pull = u => ({ pulledAt: Date.now(), pulledBy: u });
  await assertFails(setDoc(doc(as("mem"), "groups/g1/pulls/t1"), pull("mem")));
  await assertFails(setDoc(doc(as("adm"), "groups/g1/pulls/draft"), pull("adm")));
  await assertFails(setDoc(doc(as("adm"), "groups/g1/pulls/t1"), pull("own")));                    // as someone else
  await assertSucceeds(setDoc(doc(as("adm"), "groups/g1/pulls/t1"), pull("adm")));
  await assertSucceeds(getDoc(doc(as("mem"), "groups/g1/pulls/t1")));
  await assertFails(getDoc(doc(as("out"), "groups/g1/pulls/t1")));
  // entries until the lock
  await assertSucceeds(setDoc(doc(as("mem"), E("mem")), entry("mem")));
  await assertSucceeds(setDoc(doc(as("mem"), E("mem")), entry("mem", { tiebreak: 150 })));
  await assertFails(setDoc(doc(as("mem"), E("mem2")), entry("mem2")));                             // not for someone else
  await assertFails(setDoc(doc(as("mem"), E("mem")), entry("mem", { extra: 1 })));
  await assertFails(setDoc(doc(as("out"), E("out")), entry("out")));                               // outsider
  await assertSucceeds(setDoc(doc(as("mem2"), E("mem2")), entry("mem2")));
  await assertSucceeds(getDoc(doc(as("mem"), E("mem"))));
  await assertFails(getDoc(doc(as("mem"), E("mem2"))));
  await assertSucceeds(getDocs(query(collection(as("mem"), "groups/g1/pulls/t1/entries"), where("authorUid", "==", "mem"))));
  await assertFails(getDocs(collection(as("mem"), "groups/g1/pulls/t1/entries")));
  await assertSucceeds(getDocs(collection(as("adm"), "groups/g1/pulls/t1/entries")));
  // after the lock (the superadmin moves it): no edits, everyone reads
  await setDoc(doc(sup(), "tournaments/t1"), tour({ lock: past() }));
  await assertFails(setDoc(doc(as("mem"), E("mem")), entry("mem", { tiebreak: 99 })));
  await assertFails(deleteDoc(doc(as("mem"), E("mem"))));
  await assertSucceeds(getDocs(collection(as("mem"), "groups/g1/pulls/t1/entries")));
  await assertSucceeds(deleteDoc(doc(as("adm"), E("mem2"))));                                      // admins can still remove an entry
  await assertFails(deleteDoc(doc(as("mem"), "groups/g1/pulls/t1")));
  await assertSucceeds(deleteDoc(doc(as("adm"), "groups/g1/pulls/t1")));
});

test("QR auto-join: only when the group allows it, with the current code, as a plain member", async () => {
  const db = as("newbie9");
  const row = (o = {}) => ({ role: "member", profileName: "N", joinedAt: Timestamp.now(), joinCode: "ABC", ...o });
  await assertFails(setDoc(doc(db, "groups/g1/members/newbie9"), row()));                         // group has not switched it on
  await env.withSecurityRulesDisabled(async (c) => updateDoc(doc(c.firestore(), "groups/g1"), { autoJoin: true }));
  await assertFails(setDoc(doc(db, "groups/g1/members/newbie9"), row({ joinCode: "WRONG" })));   // wrong code
  await assertFails(setDoc(doc(db, "groups/g1/members/newbie9"), row({ role: "admin" })));       // never above member
  await assertFails(setDoc(doc(as("newbie8"), "groups/g1/members/newbie9"), row()));             // only for yourself
  await assertSucceeds(setDoc(doc(db, "groups/g1/members/newbie9"), row()));
  await assertSucceeds(getDoc(doc(db, "groups/g1")));                                              // now a member, can read the group
  // admins and the owner flip the switch; members cannot
  await assertSucceeds(updateDoc(doc(as("adm"), "groups/g1"), { autoJoin: false }));
  await assertSucceeds(updateDoc(doc(as("own"), "groups/g1"), { autoJoin: true }));
  await assertFails(updateDoc(doc(as("mem"), "groups/g1"), { autoJoin: false }));
  await assertFails(updateDoc(doc(as("own"), "groups/g1"), { autoJoin: "yes" }));
});

test("feed posts: members post as themselves; only the author or an admin removes; outsiders see nothing", async () => {
  await seed();
  const ok = { authorUid: "mem", text: "hello", createdAt: Date.now() };
  await assertSucceeds(setDoc(doc(as("mem"), "groups/g1/posts/p1"), ok));
  await assertFails(setDoc(doc(as("mem"), "groups/g1/posts/p2"), { ...ok, authorUid: "mem2" }));      // as someone else
  await assertFails(setDoc(doc(as("mem"), "groups/g1/posts/p3"), { ...ok, text: "" }));              // empty
  await assertFails(setDoc(doc(as("mem"), "groups/g1/posts/p4"), { ...ok, text: "x".repeat(501) })); // too long
  await assertFails(setDoc(doc(as("mem"), "groups/g1/posts/p5"), { ...ok, extra: 1 }));              // unknown field
  await assertFails(setDoc(doc(as("out"), "groups/g1/posts/p6"), { ...ok, authorUid: "out" }));      // not in the group
  await assertSucceeds(getDoc(doc(as("mem2"), "groups/g1/posts/p1")));
  await assertFails(getDoc(doc(as("out"), "groups/g1/posts/p1")));
  await assertFails(deleteDoc(doc(as("mem2"), "groups/g1/posts/p1")));
  await assertSucceeds(deleteDoc(doc(as("mem"), "groups/g1/posts/p1")));
  await setDoc(doc(as("mem"), "groups/g1/posts/p7"), ok);
  await assertSucceeds(deleteDoc(doc(as("adm"), "groups/g1/posts/p7")));
});

test("symbols: members set their own symbol on their member doc, and nothing else about it", async () => {
  await seed();
  const m = u => doc(as(u), `groups/g1/members/${u}`);
  await assertSucceeds(updateDoc(m("mem"), { symbol: "🔥" }));
  await assertSucceeds(updateDoc(m("mem"), { symbol: "" }));
  await assertFails(updateDoc(m("mem"), { symbol: "x".repeat(13) }));       // too long
  await assertFails(updateDoc(m("mem"), { symbol: 5 }));                    // not text
  await assertFails(updateDoc(doc(as("mem"), "groups/g1/members/mem2"), { symbol: "🔥" }));   // someone else's
  await assertFails(updateDoc(m("mem"), { symbol: "🔥", role: "admin" }));  // no sneaking in a promotion
});

test("sportsbook partners: any signed-in user reads them; only the superadmin writes, https links only", async () => {
  await seed();
  const good = { name: "Book", blurb: "x", url: "https://example.com/a?b=1", states: "", active: true, order: 1, updatedAt: serverTimestamp() };
  await assertSucceeds(setDoc(doc(as("boss", { superadmin: true }), "offers/o1"), good));
  await assertFails(setDoc(doc(as("boss", { superadmin: true }), "offers/o2"), { ...good, url: "http://insecure.com" }));
  await assertFails(setDoc(doc(as("boss", { superadmin: true }), "offers/o3"), { ...good, url: "javascript:alert(1)" }));
  await assertFails(setDoc(doc(as("boss", { superadmin: true }), "offers/o4"), { ...good, extra: 1 }));
  await assertFails(setDoc(doc(as("own"), "offers/o5"), good));              // a group owner is not the superadmin
  await assertSucceeds(getDoc(doc(as("mem"), "offers/o1")));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "offers/o1")));
  await assertSucceeds(setDoc(doc(as("boss", { superadmin: true }), "siteConfig/offers"), { on: false }));
  await assertFails(setDoc(doc(as("mem"), "siteConfig/offers"), { on: true }));
  await assertSucceeds(getDoc(doc(as("mem"), "siteConfig/offers")));
});

test("delete my account: you can delete your own profile, never someone else's", async () => {
  await seed();
  await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), "users/mem"), { displayName: "m", email: "mem@x.com", createdAt: Timestamp.now(), shareDefault: false }); await setDoc(doc(ctx.firestore(), "users/mem2"), { displayName: "m2", email: "mem2@x.com", createdAt: Timestamp.now(), shareDefault: false }); });
  await assertFails(deleteDoc(doc(as("mem"), "users/mem2")));
  await assertSucceeds(deleteDoc(doc(as("mem"), "users/mem")));
});

test("push devices: only you read or write your own; shape is checked", async () => {
  await seed();
  const ok = { token: "t".repeat(60), comments: true, graded: true, createdAt: 1, ua: "x" };
  await assertSucceeds(setDoc(doc(as("mem"), "users/mem/devices/d1"), ok));
  await assertSucceeds(updateDoc(doc(as("mem"), "users/mem/devices/d1"), { comments: false }));
  await assertSucceeds(getDoc(doc(as("mem"), "users/mem/devices/d1")));
  await assertFails(getDoc(doc(as("mem2"), "users/mem/devices/d1")));
  await assertFails(setDoc(doc(as("mem2"), "users/mem/devices/d2"), ok));
  await assertFails(setDoc(doc(as("mem"), "users/mem/devices/d3"), { ...ok, token: "short" }));
  await assertFails(setDoc(doc(as("mem"), "users/mem/devices/d4"), { ...ok, extra: 1 }));
  await assertFails(setDoc(doc(as("mem"), "users/mem/devices/d5"), { ...ok, comments: "yes" }));
  await assertSucceeds(deleteDoc(doc(as("mem"), "users/mem/devices/d1")));
});

test("superadmin can add someone to a group; nobody else can add other people", async () => {
  const sa = as("root", { superadmin: true });
  const b = writeBatch(sa);
  b.set(doc(sa, "groups/g1/members/newbie"), { role: "member", profileName: "Newbie", joinedAt: serverTimestamp() });
  b.set(doc(sa, "users/newbie/memberships/g1"), { role: "member", groupName: "G1", joinedAt: serverTimestamp() });
  await assertSucceeds(b.commit());
  await assertSucceeds(setDoc(doc(sa, "groups/g1/members/newadm"), { role: "admin", profileName: "Adm", joinedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(sa, "groups/g1/members/boss"), { role: "owner", profileName: "Boss", joinedAt: serverTimestamp() }));      // not as owner
  await assertFails(setDoc(doc(as("mem"), "groups/g1/members/pal"), { role: "member", profileName: "Pal", joinedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(as("mem"), "users/pal/memberships/g1"), { role: "member", groupName: "G1", joinedAt: serverTimestamp() }));
});
test("suspended accounts lose group access; only the superadmin can suspend or restore", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "users/mem"), { displayName: "mem", email: "mem@x.com", createdAt: Timestamp.now(), shareDefault: false });
  });
  await assertSucceeds(getDoc(doc(as("mem"), "groups/g1/bets/b2")));                                    // fine before
  await assertFails(updateDoc(doc(as("mem"), "users/mem"), { suspended: false }));                      // can't touch the flag
  await assertFails(updateDoc(doc(as("adm"), "users/mem"), { suspended: true }));                       // group admins can't either
  const sa = as("root", { superadmin: true });
  await assertSucceeds(updateDoc(doc(sa, "users/mem"), { suspended: true, suspendedAt: serverTimestamp() }));
  await assertFails(getDoc(doc(as("mem"), "groups/g1/bets/b2")));                                       // locked out of the group
  await assertFails(getDoc(doc(as("mem"), "groups/g1/members/mem2")));
  await assertSucceeds(getDoc(doc(as("mem"), "users/mem")));                                            // can still read its own profile (to see why)
  await assertSucceeds(getDoc(doc(as("mem2"), "groups/g1/bets/b2")));                                   // others unaffected
  await assertFails(updateDoc(doc(as("mem"), "users/mem"), { suspended: false }));                      // can't lift it
  await assertSucceeds(updateDoc(doc(sa, "users/mem"), { suspended: false }));
  await assertSucceeds(getDoc(doc(as("mem"), "groups/g1/bets/b2")));                                    // restored
});
