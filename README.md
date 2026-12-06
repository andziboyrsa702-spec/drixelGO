# DrixGO — Connected Minibus Taxi Ecosystem

DrixGO is separated into three independent applications sharing one real-time Firebase Firestore Enterprise backend (`@drixgo/shared`):

| App | Platform | Workspace | Bundle / Package ID |
| --- | --- | --- | --- |
| **DrixGO Passenger** | Android & iOS (Expo / React Native) | `apps/passenger` | `com.drixgo.passenger` |
| **DrixGO Driver** | Android & iOS (Expo / React Native) | `apps/driver` | `com.drixgo.driver` |
| **DrixGO Control** | Web Management System (Vite + React) | `apps/control` | Web (`@drixgo/control`) |
| **Shared Core** | TypeScript + Firebase Firestore SDK | `packages/shared` | `@drixgo/shared` |

---

## Quick Start

### 1. Install dependencies (monorepo root)
```bash
npm install
```

### 2. Configure Google Maps API Key
- **DrixGO Control (Web):** Copy `.env.example` to `apps/control/.env` and set `VITE_GOOGLE_MAPS_API_KEY`.
- **Android Native Maps (Passenger & Driver):** Add your Google Maps Android SDK key under `expo.android.config.googleMaps.apiKey` in `apps/passenger/app.json` and `apps/driver/app.json`.

### 3. Run each application independently

#### DrixGO Control (Web Management System)
```bash
npm run dev:control
```
Opens at `http://localhost:3000`.

#### DrixGO Passenger App (Android & iOS)
```bash
npm run start:passenger
# or directly:
npm run android:passenger
npm run ios:passenger
```

#### DrixGO Driver App (Android & iOS)
```bash
npm run start:driver
# or directly:
npm run android:driver
npm run ios:driver
```

### 4. Type-check & Build
```bash
npm run lint
npm run build:control
```

See [DEPLOYMENT.md](DEPLOYMENT.md) for Android APK/AAB, iOS IPA (EAS Build), Firebase rules, and Web Control deployment instructions.
