# DrixGO local preview

This repository contains three separate apps:

- **Passenger** — Expo / React Native Android app
- **Driver** — Expo / React Native Android app
- **Control** — Vite web dashboard

This guide runs the existing apps locally. It does not deploy anything or change the production Firebase project.

## 1. Install the local tools

Install:

- Node.js 20 LTS
- Git
- Android Studio
- Android SDK Platform 35 and Android SDK Platform-Tools
- Android Emulator
- JDK 17

In Android Studio, open **Tools → Device Manager**, create a virtual phone (a recent Pixel profile is fine), and start it.

On Windows, Android Studio normally installs the SDK under `%LOCALAPPDATA%\\Android\\Sdk`. Make sure `ANDROID_HOME` points to that SDK directory and that the SDK `platform-tools` directory is on your PATH.

## 2. Get the preview branch

```bash
git clone https://github.com/andziboyrsa702-spec/drixelGO.git
cd drixelGO
git fetch origin
git checkout feat/local-android-preview
npm ci
```

If you already have the repository, run `git fetch origin` and check out the branch above.

## 3. Preview Passenger on Android

Start the Android emulator first, then run:

```bash
npm run android:passenger
```

Expo will generate the native Android project if needed, compile the app, install it in the emulator, and launch it. The first build can take several minutes.

## 4. Preview Driver on Android

With the emulator running:

```bash
npm run android:driver
```

You can use a second emulator instance if you want Passenger and Driver open at the same time.

## 5. Preview the Control dashboard

In a separate terminal:

```bash
npm run preview:control:dev
```

Open [http://localhost:3000](http://localhost:3000).

## 6. Preview from a physical Android phone

Enable Developer Options and USB debugging on the phone, connect it to the computer, accept the debugging prompt, then run either:

```bash
npm run android:passenger
```

or

```bash
npm run android:driver
```

To check that Android can see the device, run `adb devices`.

The `preview:passenger` and `preview:driver` commands start Expo's LAN development server and display a QR code. They are useful with a compatible Expo Go client. If Expo Go reports an SDK compatibility error, use the native Android commands above instead.

## Preview limitations

- This is a development preview, not a signed release APK or Play Store build.
- Use a dedicated Firebase staging project and test accounts. The app may connect to the Firebase project configured in the shared app settings; do not test bookings or payments against production data.
- The Google Maps API key in the Android app configuration is currently blank, so Google Maps features may not display until a valid restricted key is configured locally.
- Cloud Functions and Firestore rules must be deployed to a staging Firebase project before testing server-verified boarding, scheduled expiry, or server-side notifications end-to-end.
- Payment provider, background push, and other integrations listed in the main deployment notes are not made production-ready by this preview setup.
- Never commit Firebase service-account files, API secrets, signing keys, or local environment files.

## 7. Build installable APKs in the cloud (no Android SDK on your laptop)

The repository includes a GitHub Actions workflow at `.github/workflows/android-cloud-build.yml`. It uses Expo Application Services (EAS) to build Passenger and Driver APKs on Expo's build servers. Your computer does not compile Android or need Android Studio for this route.

### One-time account setup

1. Create or sign in to an Expo account at [expo.dev](https://expo.dev/).
2. Create a personal access token at [Expo access tokens](https://expo.dev/settings/access-tokens). Treat it like a password; never paste it into a chat or commit it to the repository.
3. In GitHub, open **Settings → Secrets and variables → Actions → New repository secret**.
4. Name the secret exactly `EXPO_TOKEN` and paste the token as its value.

The first cloud run will link each app to a separate Expo project under the Expo account represented by that token. The workflow commits the generated project IDs back to this branch, then queues the APK builds. This project-linking step is performed automatically in the cloud; it does not require a local Android SDK.

### Start the cloud build

1. Open the repository's **Actions** tab.
2. Select **DrixGO Android cloud APKs**.
3. Choose **Run workflow**, select the `feat/local-android-preview` branch, and start it. A new push to this branch also triggers the workflow automatically.
4. Open the workflow run. Each EAS build prints a link to its build page. When each build finishes, download the APK from that Expo build page.

The workflow builds both Passenger and Driver. The generated APKs are internal preview builds, not Play Store releases. The GitHub workflow uses a repository secret for authentication and does not expose the token in source code.

For EAS project linking and CI authentication, see [Expo programmatic access](https://docs.expo.dev/accounts/programmatic-access/) and [Expo builds on CI](https://docs.expo.dev/build/building-on-ci/). For APK output, see [Expo APK build configuration](https://docs.expo.dev/build-reference/apk/).
