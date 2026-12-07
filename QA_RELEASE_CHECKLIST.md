# DrixGO End-to-End QA and Release Gate

This checklist is the acceptance plan for the Passenger, Driver and Control applications. A checked item requires a recorded test result on the target build; a code change or emulator compile alone is not device verification.

## Automated CI regression coverage

- [ ] Firestore emulator: 16 simultaneous one-seat reservations against a four-seat taxi; exactly four succeed, twelve fail, and the final reserved-seat count never exceeds capacity.
- [ ] Auth + Firestore emulator: driver KYC age 17 is rejected; an adult age declaration is accepted for review.
- [ ] Auth + Firestore emulator: a valid authenticated SOS incident is accepted; invalid latitude is rejected.
- [ ] Full CI: Firestore/Storage rules compile, Cloud Functions build, shared/Passenger/Driver/Control type-check, and Control web build pass.

## Passenger booking and tracking

- [ ] Create account, verify email, upload/replace profile photo, save name and South African mobile number.
- [ ] Discover approved taxis; verify only live approved vehicles appear and markers move from successive driver GPS updates.
- [ ] Request 1–4 seats; confirm fare, route, registration, boarding PIN and requested status.
- [ ] Test two passengers competing for the final seat; no overbooking, negative availability or duplicate reservation.
- [ ] Driver accepts, declines, arrives, verifies boarding PIN, starts trip and completes it.
- [ ] Passenger sees each lifecycle state, live/offline taxi state, distance/ETA when their GPS is available, and final receipt.
- [ ] Confirm cancellation, request expiry, driver rejection and trip completion release reserved seats exactly once.
- [ ] Confirm the driver profile photo and verified vehicle front photo are shown; the passenger's active-trip vehicle photo carries the booking registration overlay, which Control must verify against the actual plate evidence.

## Driver, vehicle and KYC

- [ ] Upload/replace driver profile photo and confirm the driver avatar synchronizes to each assigned taxi listing.
- [ ] Select the correct model from the South African model catalogue; verify actual model/year/capacity against vehicle evidence.
- [ ] Confirm the entered registration plate preview matches the submitted registration and Control's verification.
- [ ] Upload front, rear, interior and registration-plate photos; verify retry/replacement behavior and Storage permissions.
- [ ] Verify age eligibility against identity evidence; confirm age is private and never shown on public passenger cards.
- [ ] Verify licence code, PrDP, operating permit, association and expiry checks; expired or unapproved KYC must block online dispatch.
- [ ] Control can approve/reject with notes; driver sees the resulting state and cannot bypass it.

## Background GPS and push notifications

- [ ] Android: grant foreground and background location; go online; minimize/lock the app; confirm Firestore coordinates continue updating.
- [ ] Verify background task rehydrates the active taxi ID after process restart and does not continue writing after offline/sign-out.
- [ ] iOS: grant Always location permission; go online; background the app; confirm location updates continue under the configured background mode.
- [ ] Confirm the native foreground-service notification is visible on Android while background GPS is active.
- [ ] Go offline and sign out; confirm background location stops and the taxi stops accepting requests.
- [ ] Test incoming ride push while foregrounded, backgrounded and app-terminated on real Android and iOS devices.
- [ ] Verify each notification has one delivery attempt identity, retry handling, ticket/receipt state, and no duplicate user-visible alerts.
- [ ] Confirm channel/sound/vibration, notification tap-through, token refresh, Expo ticket status and receipt reconciliation.
- [ ] Test denied/revoked notification permissions, missing APNs/FCM credentials, invalid tokens, network loss and retry behavior.
- [ ] Never claim guaranteed push delivery when OS permissions or provider credentials are unavailable.

## SOS and safety

- [ ] Passenger SOS and driver SOS each create one incident with authenticated reporter, correct role, available GPS coordinates and open status.
- [ ] SOS remains usable during an active booking and from the Driver dispatch screen.
- [ ] Confirm SOS UI clearly communicates whether a report was recorded; it must not imply that police/ambulance services were automatically dispatched unless an actual integration confirms that.
- [ ] Confirm Control can review the incident and update its status; ordinary users cannot alter incident records.

## Release verification

- [ ] Test on at least one physical Android device and one physical iPhone using release-like EAS builds.
- [ ] Record OS/device/build version, permission states, network conditions, screenshots/logs and pass/fail evidence for each test above.
- [ ] Test low-connectivity/offline queue recovery, app restart, background/foreground transitions, accessibility and crash-free navigation.
- [ ] Verify Firebase project, EAS project IDs, APNs/FCM credentials, Storage rules, Firestore rules and Cloud Functions deployment target.
- [ ] Run a staging smoke test before requesting production release approval.
- [ ] Do not merge or deploy production until CI and required device tests pass and the release owner approves.

## Current evidence status

- GitHub Actions run 208 passed all three emulator tests: the 16-way/four-seat reservation race, under-18/adult KYC rule checks, and valid/invalid SOS rule checks. That run then failed the Driver type-check because the new Task Manager package had not yet been declared.
- `expo-task-manager` is now declared for the Driver app and the root lockfile has been updated. The latest dependency revision still needs a fresh CI run before it can be called green.
- Physical Android/iOS tests and release verification have not been performed from this coding session.
- The model picker and registration preview are implemented; individual generated model images still need to be added as app assets and connected to each catalogue entry. Driver-uploaded real vehicle photos remain the evidence used for verification.
