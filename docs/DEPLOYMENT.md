# DrixGO production deployment

The Firebase deployment target is the project configured in `.firebaserc`. This repository contains the deploy configuration for the named Firestore database, Storage rules, Cloud Functions, and the Control web app.

## Required owner-controlled setup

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
   Set `PAYFAST_MODE=sandbox` and `DRIXGO_PUBLIC_URL` in the project-specific Functions environment file (for example `functions/.env.gen-lang-client-0730244793`). Keep this file out of Git. The live mode must not be enabled until sandbox ITN verification has passed and the authorized business account holder approves it. Do not place merchant values in source code, app configuration, or GitHub commits.
6. Run `eas init` separately inside `apps/driver` and `apps/passenger` to attach each app to its EAS project. Add the resulting EAS project ID to each app's `expo.extra.eas.projectId`. Configure Android FCM v1 credentials and Apple APNs credentials in EAS for the corresponding app. A real development/production build is required; Expo Go is not a substitute for testing remote notifications.
7. Add valid Google Maps API keys to both app configurations before shipping map builds.

## Deploy

After the above setup, run the **Deploy DrixGO to Firebase** GitHub Actions workflow manually. It deploys Firestore rules, Storage rules, Cloud Functions and the Control Hosting build.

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
- Test push delivery on physical Android and iOS devices with app foregrounded, backgrounded and terminated.
- Test PayFast sandbox checkout and ITN confirmation using an authorized merchant account before changing `PAYFAST_MODE` to `live`.
- Run end-to-end seat reservation concurrency tests against the Firebase Emulator Suite and staging project.
- Confirm SOS staffing, escalation contacts and operating procedures before presenting SOS as a staffed emergency service.
