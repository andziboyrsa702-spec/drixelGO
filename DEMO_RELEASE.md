# DrixGO working demonstration release

## Goal

Deliver a coherent, testable Passenger + Driver + Control demonstration using the existing Expo / React Native and Firebase architecture. Preserve existing working functionality. Do not introduce a payment provider or pretend that unavailable integrations are live.

## In scope for this demonstration

- Passenger and driver authentication.
- Passenger pickup and destination selection.
- Discovery of approved, online vehicles and current seat availability.
- Seat booking request and request expiry.
- Driver request queue with accept and decline.
- Backend-controlled booking assignment and duplicate-accept protection.
- Passenger-visible booking status and driver/vehicle identification from registered records.
- Boarding PIN verification and seat-capacity updates.
- Trip completion and booking history.
- Driver online/offline and location updates while the app is active and permitted.
- Admin review of driver/vehicle verification and basic booking visibility.
- In-app notification history and safety incident reporting.

## Explicitly deferred

- Card processing, wallet top-ups, refunds and payment-provider reconciliation.
- Rewards, loyalty and promotional campaigns.
- Advanced route optimisation and multi-country expansion.
- Full operator/fleet analytics and complex staff permissions.
- Guaranteed background/locked-screen ride alerts until FCM credentials, device registration, Android notification channels and physical-device tests are configured.

Cash is a demo payment selection only where the existing application supports it. No payment is marked settled without a verified payment event.

## End-to-end acceptance run

Use a dedicated Firebase staging project and two separate test accounts/devices.

1. Register/sign in as a passenger and as a driver.
2. Complete the driver/vehicle approval flow in Control. Only approved vehicles may appear as bookable.
3. Sign in on Driver, select the approved vehicle, enable online status and grant location permission.
4. On Passenger, select pickup and destination; confirm the available vehicle and seat count.
5. Request one seat. Confirm exactly one booking record is created and the driver receives the in-app request.
6. Accept on Driver. Confirm Passenger sees the accepted state and the actual registered vehicle/driver fields.
7. Try to accept the same booking from another eligible driver/session. Confirm the backend rejects the second acceptance.
8. Verify the passenger's PIN on Driver. Confirm booking state and seat counts update once.
9. Complete the trip. Confirm the booking history and available seat count update.
10. Repeat with decline, expiry, cancellation and temporary network interruption.

## Release gates

- Install dependencies from the committed lockfile.
- Run workspace type checks and the Control build.
- Build Firebase Functions.
- Deploy rules/functions only to staging after reviewing the target project and database.
- Test the end-to-end run above on physical Android devices.
- Test notifications with app foregrounded, backgrounded and device locked; document device/permission limitations.
- Produce Passenger and Driver preview APKs through EAS and verify both install and launch.

A green CI build is not proof that Firebase integrations, GPS, push notifications or booking flows work on physical devices. Do not call this demonstration complete until the release gates are evidenced.
