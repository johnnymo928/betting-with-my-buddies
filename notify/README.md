# Push notification sender

`send.mjs` runs on a GitHub schedule (`.github/workflows/notify.yml`, every ~5 minutes). It sends a push when someone
comments on your bet and when your bet is graded. Devices opt in on the Profile page.

## One-time setup (repo admin)
1. Firebase console > Project settings > Service accounts > **Generate new private key** (downloads a JSON file).
2. GitHub repo > Settings > Secrets and variables > Actions > **New repository secret**:
   name `FIREBASE_SERVICE_ACCOUNT`, value = the whole contents of that JSON file.
3. Delete the downloaded JSON file from your computer. Never commit it.
4. Actions tab > "Push notifications" > **Run workflow** once. The first run only records a baseline (it tells nobody).

Test without sending: `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 DRY_RUN=1 node send.mjs` (against the emulator).
