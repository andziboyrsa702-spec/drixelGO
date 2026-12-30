# DrixGO deployment and release guide

## Android app releases (Passenger and Driver)

The repository uses **Expo Application Services (EAS Build)**. Each app has its own Expo project and an internal Android APK profile:

- Passenger: `apps/passenger/eas.json` and `apps/passenger/app.json`
- Driver: `apps/driver/eas.json` and `apps/driver/app.json`

### Automatic APK builds

The **DrixGO Android cloud APKs** workflow runs when app/shared source changes are pushed to `main`. It can also be started manually from GitHub Actions.

The workflow:

1. Checks out the exact commit being built.
2. Installs dependencies from the committed npm lockfile.
3. Verifies the `EXPO_TOKEN` GitHub Actions secret and each app's existing EAS project ID.
4. Starts Passenger and Driver Android preview builds on EAS and waits for each build to finish.
5. Finds the finished build for the exact Git commit, downloads its APK and uploads it as a GitHub Actions artifact.
6. Adds the Expo installation page to the workflow summary.

A successful app job means an APK was actually downloaded and uploaded. A build submission alone is not considered success. Download the APK from the workflow run's **Artifacts** section. Artifacts are retained for 14 days. The Expo build page also provides the EAS-hosted install flow/QR code for internal distribution.

### Required GitHub secret

- `EXPO_TOKEN`: an Expo access token authorized for the `drixgoo` account and both EAS projects.

Do not put access tokens or API keys in the repository.

### Google Maps API keys

Both app configs support a dynamic `GOOGLE_MAPS_API_KEY` environment variable through their `app.config.js` files. Create `GOOGLE_MAPS_API_KEY` in each Expo project under Project settings → Environment variables, using the `preview` environment for internal APKs and `production` for store builds. Use Sensitive visibility (not Secret) because EAS CLI must resolve the dynamic app config; the key is embedded in the Android app and must be restricted in Google Cloud to the relevant Android package name and signing certificate SHA-1, with only the required Maps SDK enabled. Do not commit the key. The `eas.json` profiles explicitly select their matching Expo environments.

The build workflow warns if this key is not configured. APK compilation can still complete without it, but native Google Maps tiles may not load.

### Manual local build

From the repository root:

```bash
npm ci
cd apps/passenger
eas build --platform android --profile preview
```

Repeat from `apps/driver` for the Driver APK. Use the same Expo account that owns the configured projects.

## Firebase production deployment

The Firebase deployment target is the project configured in `.firebaserc`. This repository contains the deploy configuration for the named Firestore database, Storage rules, Cloud Functions, and the Control web app.

### Required owner-controlled setup

1. Confirm the configured Firestore database ID and its region in Firebase Console. The app currently targets `ai-studio-0939ff8a-29b5-4835-a5c3-6efdd9b87a6e`; do not create a replacement database or change regions without confirming the existing production data.
2. Enable Firebase Storage and Cloud Functions. Cloud Functions deployment requires a billing-enabled Firebase project.
3. Create a deployment service account with the minimum Firebase/Google Cloud deployment roles and add its JSON key as the GitHub Actions secret `FIREBASE_SERVICE_ACCOUNT`. Never commit the JSON key.
4. Configure the Firebase Functions parameter `DRIXGO_PUBLIC_URL` to the actual Control/Passenger web return domain.
5. Configure PayFast merchant secrets in Firebase Functions Secret Manager. An authorized business account holder must provide the merchant credentials:
   ```bash
   firebase functions:secrets:set PAYFAST_MERCHANT_ID
   firebase functions:secrets:set PAYFAST_MERCHANT_KEY
   firebase functions:secrets:set PAYFAST_PASSPHRASE
   ```
   Set `PAYFAST_MODE=sandbox` and `DRIXGO_PUBLIC_URL` in the project-specific Functions environment file (for example `functions/.env.gen-lang-client-0730244793`). Keep this file out of Git. Do not enable live mode until sandbox ITN verification has passed and the authorized business account holder approves it.
6. Configure Android FCM v1 credentials and Apple APNs credentials in EAS for the corresponding app. A real development/production build is required; Expo Go is not a substitute for testing remote notifications.
7. Configure the restricted Google Maps key as described above.

### Deploy

After owner-controlled credentials and production settings have been verified, run the **Deploy DrixGO to Firebase** workflow manually. It deploys Firestore rules, Storage rules, Cloud Functions and the Control Hosting build.

For a local deployment by an authorized project maintainer:

```bash
npm ci
npm --prefix functions install
npm --prefix functions run build
npx firebase-tools deploy --project gen-lang-client-0730244793 --only firestore:rules,storage,functions,hosting
```

## One-time operational migrations

- After the new seat-counter code and Firestore rules are deployed, have drivers finish or cancel existing trips, then use **Control → Fleet → Recalculate seat holds** during a maintenance window. The action temporarily pauses new requests while it rebuilds each taxi's reserved-seat count from active bookings. Resolve any over-capacity taxi before reopening it.
- Promote existing registered accounts to the **operator** role in Control, then assign each vehicle to its operator in the fleet table. Operators sign in through the Driver app to see their assigned fleet overview.

## Production verification still required

- Verify the actual Firestore database ID and region before deploying named-database rules and event triggers.
- Confirm Storage bucket provisioning and test owner-only image upload rules.
- Test push delivery on physical Android and iOS devices with the app foregrounded, backgrounded and terminated.
- Test PayFast sandbox checkout and ITN confirmation using an authorized merchant account before changing `PAYFAST_MODE` to `live`.
- Run end-to-end seat reservation concurrency tests against the Firebase Emulator Suite and staging project.
- Confirm SOS staffing, escalation contacts and operating procedures before presenting SOS as a staffed emergency service.
- Test actual Passenger and Driver APKs on supported physical Android devices before public release.
