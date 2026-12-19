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
