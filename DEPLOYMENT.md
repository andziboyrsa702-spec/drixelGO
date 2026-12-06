# DrixGO — Multi-App Deployment & Architecture Guide

## Architecture Overview
DrixGO is organized as an npm workspaces monorepo with three separated apps backed by one shared Firebase Firestore Enterprise database (`packages/shared`) and enforced by `firestore.rules`:

1. **`apps/passenger` — Passenger App (Android & iOS, Expo / React Native)**
   - Package / Bundle ID: `com.drixgo.passenger`
   - Live native GPS map discovery (`react-native-maps` + `expo-location`), South African taxi rank directory, route filtering, visual minibus seat availability matrix, atomic seat booking with auto-expiry countdown, 4-digit boarding PIN, trip receipts, 5-star ratings, and Emergency SOS (10111 / 10177 / live GPS share / Firestore incident alert).

2. **`apps/driver` — Driver App (Android & iOS, Expo / React Native)**
   - Package / Bundle ID: `com.drixgo.driver`
   - Online/Offline status toggle, continuous GPS location broadcasting (`expo-location`), atomic seat capacity controls (`+1 Boarded`, `-1 Exited`, `Mark Full`, `Open All Seats`), route corridor switching, incoming request Accept/Decline queue, PIN-verified & driver-confirmed boarding, external turn-by-turn Maps handoff, PrDP/SANTACO vehicle KYC onboarding, and ZAR earnings tracking.

3. **`apps/control` — DrixGO Control (Web-Based Management System)**
   - Standalone Vite + React + Tailwind v4 + Google Maps Platform admin console.
   - Live fleet map telemetry, driver & PrDP document verification, route & taxi rank CRUD, transaction ledger & CSV export, real-time safety/SOS incident resolution, user management, platform commission & fee settings, and immutable audit logs.

---

## Environment & Firebase Configuration
- `firebase-applet-config.json` and `packages/shared/src/firebaseConfig.ts` link all three apps to the same Firebase project and Firestore Enterprise database (`firestoreDatabaseId`).
- **Authentication**:
  - Enable **Google** and **Email/Password** (and optionally **Phone**) under Firebase Console → Authentication → Sign-in method.
  - Because `firestore.rules` requires verified users (`email_verified == true` or `phone_number != null`) for writes, newly registered mobile accounts receive an email verification link automatically.
- **Google Maps**:
  - Set `VITE_GOOGLE_MAPS_API_KEY` in `apps/control/.env` for DrixGO Control.
  - Set `expo.android.config.googleMaps.apiKey` in `apps/passenger/app.json` and `apps/driver/app.json` before building Android binaries.

---

## Building for Production

### 1. DrixGO Control (Web)
```bash
npm install
npm run lint:control
npm run build:control
```
Deploy `apps/control/dist/` to Firebase Hosting, Cloud Run, Vercel, or Netlify.

### 2. Passenger App (Android & iOS)
```bash
cd apps/passenger
npx eas build --platform android --profile preview     # Test APK
npx eas build --platform android --profile production  # Play Store AAB
npx eas build --platform ios --profile production      # App Store IPA
```

### 3. Driver App (Android & iOS)
```bash
cd apps/driver
npx eas build --platform android --profile preview     # Test APK
npx eas build --platform android --profile production  # Play Store AAB
npx eas build --platform ios --profile production      # App Store IPA
```
