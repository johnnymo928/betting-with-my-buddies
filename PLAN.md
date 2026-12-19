# Bettin with Buddies: users, groups, global stats

Status: design. Nothing built yet. Backend: Firebase (Firestore + Auth).

## Decisions so far
- Backend is Firebase (Firestore + Auth + Hosting or GitHub Pages).
- Login is **email and password only**. No Google sign-in.
- Users create accounts on the home page, then log in.
- Users can create groups and join groups. A user can be in many groups.
- Current group becomes group #1. Existing profiles are claimed by users on first login.

## Roles
| Role | Scope | Can do |
|---|---|---|
| Superadmin | Platform | See and manage all groups and users; suspend, restore, delete groups; transfer ownership |
| Owner | One group (exactly one) | Everything an admin can, plus promote/demote admins, delete group, transfer ownership |
| Admin | One group | Grade/fix bets, remove members, manage invite code (replaces the admin PIN) |
| Member | One group | Place bets, comment, pick, feedback |

Superadmin is a Firebase custom claim, not an editable field.

## Data model
- `users/{uid}`: displayName, email, createdAt, shareDefault
- `groups/{gid}`: name, ownerUid, inviteCode, joinMode, status (active|suspended|deleted), allowGlobal, createdAt
- `groups/{gid}/members/{uid}`: role (owner|admin|member), profileName, joinedAt
- `groups/{gid}/bets`, `comments`, `picks`, `settings`, `feedback`
- Private stake stays in `bets/{id}/private/stake`

## Flows
1. Home: sign up / log in, plus global stats and leaderboards.
2. Logged in: My groups, Create group, Join with code.
3. Create group: creator becomes owner, invite code generated.
4. Owner/admin members screen: promote, demote, remove, reset invite code.
5. Group pages are today's pages loaded with `?g=<groupId>`; rules check membership.

## Global stats and leaderboards
- Private by default. Opt-in at two levels: group `allowGlobal` and per-bet `public: true` (default from the user's `shareDefault`).
- Public bets show display name, no stake. Units and ROI only, never dollars.
- Leaderboards: units, ROI, win %, streak; weekly/all-time; minimum bet count.
- Computed client-side from public bets at first; precompute with a scheduled function if it grows.

## Superadmin page (`/super.html`)
- List all groups: owner, members, bets, created, status. Search.
- Actions: suspend, restore, transfer ownership, remove user, delete group.
- Delete requires typing the group name. Recommended: soft delete, purge after 30 days.
- Purging subcollections needs a Cloud Function (Blaze plan).

## Join requests
- Entering an invite code creates a pending request at `groups/{gid}/requests/{uid}`; it does not grant access.
- Owner and admins see pending requests and approve or deny. Approve creates the member doc (role member).
- Requests expire after 30 days. Rate-limit requests per user.

## Group deletion (soft delete)
- Owner (or superadmin) deletes: type the group name to confirm. Status becomes `deleted`, `deletedAt` and `deletedBy` are set. Data is hidden but kept.
- Auto-restore: if the owner signs back in within 30 days, the group is restored automatically.
- Superadmin deletes (`deletedBy: superadmin`) do NOT auto-restore, otherwise the owner logging in would undo them. Only the superadmin can restore those.
- After 30 days a scheduled Cloud Function purges the group and all its subcollections.
- Requires the Blaze plan (pay-as-you-go) with a budget alert (~$5).

## Decided
- Join: invite code plus owner/admin approval.
- Global sharing: private by default; users opt in.
- Deletion: soft delete, 30-day purge, owner sign-in restores.
- Cost: Firebase Blaze with budget alert.

## Build order
1. Firebase project, Auth, groups and membership security rules, tested in the emulator.
2. Sign-up/login on the home page, My groups, create/join.
3. Move existing data under group #1; claim-profile flow.
4. Roles screens (members, admins).
5. Global sharing flag, global stats, leaderboards.
6. Superadmin page and group deletion.

## Built so far (rules)
- `firestore.rules`, `firestore.indexes.json`, `firebase.json`, `.firebaserc`, and `tests/` (22 emulator tests, all passing).
- Run tests: `npx firebase-tools@13.35.1 emulators:exec --only firestore --project bwmb-test "cd tests && npm test"` (firebase-tools 14+ needs Java 25; this machine has Java 19).
- Not yet deployed. Group member/bet counters were dropped; the superadmin page will use count() queries instead.

## Known limit: global flag is copied onto each bet
Bets carry `groupAllowsGlobal` (copied from the group) because rules can't look up the group inside a collection-group query.
When a group turns `allowGlobal` off, or is suspended/deleted, a Cloud Function (Blaze) must set `groupAllowsGlobal=false` on that group's bets,
otherwise their public bets stay visible in global stats. Same function re-enables on restore. Needed before launch.

## Grading trust
Authors and admins can update `legs`, `status`, `units` on a bet at any time (needed so each client can auto-grade).
That means an author could edit their own grading. Acceptable for friend groups; a grading Cloud Function would close it later.

## Revised data model (after auditing the live site)
- **Stakes**: non-private bets keep `stake` on the bet (the whole group sees it, as today). Private bets have `private: true`, `stake: null`, and the amount in `bets/{id}/private/stake` (author, group admins/owner, superadmin can read).
- **Global leaderboard**: top-level `sharedBets/{betId}`: sanitized copy (authorUid, authorName, groupId, createdAt, type, odds, status, units). No stake, no legs. Written by the author only when the group has `allowGlobal`, and result fields must match the real bet. Turning sharing off = client deletes the group's sharedBets (Cloud Function later).
- **Units** (provisional): profit / stake, so a win at odds +O is +O/100 (or 100/-O), a loss is -1, a push is 0. Stake-independent, so nothing leaks.
- **The old `picks` table is split**: `poolPicks` (pickem/survivor, locked at game start, id `pe:uid:eventId` / `sv:uid:season:week`), `flags` (flaggame/flagplayer, any member), `squares` (boards, admin only), `squareClaims` (id `boardId_n` so a square can be claimed once; locked after the draw), `settings` (admin).
- Rules: 27 emulator tests passing. Deployed to the bettin-buds project.

## Decisions (round 3)
- Admins can see private stakes.
- Only the 8 profiles with bets are migrated; the other 13 (no bets, picks, or comments) sign up fresh and join by invite code.
- Admins of group #1 will be set by the owner.
- Emails are collected on main at /email.html into a private "Emails" sheet tab.
- Migration access: gcloud application-default login (cloud-platform scope only; Sheets scope is blocked). The 4 private stakes will be read off the sheet by the owner.

## Still to build
1. Data layer (`store.js` -> Firestore, group-scoped) and the pages that use it.
2. Import script (accounts from Emails tab, bets/comments/picks/flags/squares/settings, kickoff from first leg start).
3. Authorized domain for github.io in Firebase Auth; Blaze plan + budget alert; screenshot import as a Cloud Function.
4. Superadmin page; terms/privacy; email verification.

## Future enhancements
- **March Madness brackets (basketball), target before mid-March 2027.** Per-group bracket pool:
  - Admin creates a bracket for the year; 64 teams entered by region and seed after Selection Sunday (or pulled from the scores feed).
  - Members pick all 63 games on a clickable bracket; editable until first tip-off, then locked. Others' brackets hidden until lock (enforced by rules).
  - Tiebreaker: predicted total points in the championship game.
  - Scoring: 1-2-4-8-16-32 per round; optional upset bonus (winner's seed).
  - Results from the scores feed with admin override; leaderboard shows points and max possible; bracket view marks correct/wrong/eliminated.
  - Global leaderboard opt-in, like bets.
  - Data: `groups/{gid}/brackets/{bid}` (teams, lock time, results) and `brackets/{bid}/entries/{uid}` (picks, tiebreaker).
  - Open questions: women's tournament too? Upset bonus? Multiple entries per member?
  - Build after the data-layer rewrite, on the Firebase version only.
