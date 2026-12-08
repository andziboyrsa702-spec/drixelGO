# DrixGO Supabase migration

## Decision

Supabase is the target primary backend for Passenger, Driver, and Control. The migration is staged so existing Firebase accounts, bookings, driver records, payment records, and media are not destroyed during the transition.

Supabase project reference: `mqjaadtyxslvwyqkoqrs`  
Project URL: `https://mqjaadtyxslvwyqkoqrs.supabase.co`  
Public photo bucket: `drixgo-photos`

Do not commit project keys, database passwords, service-role keys, Firebase service-account JSON, payment secrets, or identity-document data. The publishable Supabase key is intended for client use, but should still be supplied through environment configuration.

## Current repository assessment

The monorepo contains three apps:

- `apps/passenger`: Expo / React Native passenger app
- `apps/driver`: Expo / React Native driver app
- `apps/control`: Vite / React operator and administration console
- `packages/shared`: shared domain models and Firestore services
- `functions`: Firebase Cloud Functions for push delivery, payment workflows, and other server-side operations

The current app contexts and shared services still use Firebase Auth and Firestore. A photo upload helper currently calls a Firebase Cloud Function endpoint before writing the resulting URL into Firestore. Therefore, the existing app is not yet Supabase-backed, even though the Supabase project and photo bucket have been created.

## Migration safety rules

1. Do not delete or disable the Firebase project, Firestore database, Storage bucket, Auth users, or Cloud Functions during migration.
2. Do not deploy the Firebase photo-upload function as the new upload path. Replace it with Supabase Storage after Supabase Auth and Storage policies are verified.
3. Never expose a Supabase secret/service-role key in an Expo app, browser bundle, or repository.
4. Every user-facing table must have Row Level Security enabled. Client access must use the publishable key and a signed-in user's JWT.
5. Admin/operator privileges must be assigned by trusted server-side administration, never from user-editable signup metadata.
6. Keep identity, licence, permit, and other KYC documents in a separate private Storage bucket. Do not place them in the public `drixgo-photos` bucket.
7. Booking acceptance, seat allocation, boarding PIN verification, payment confirmation, and verification approval must be server-controlled atomic operations. Do not implement these as unrestricted client-side table updates.

## Database foundation

The database migrations are:

- `supabase/migrations/20261208000000_initial_drixgo_schema.sql` — core tables, RLS, Realtime, and public photo policies.
- `supabase/migrations/20261208010000_firebase_uid_crosswalk.sql` — server-only mapping from legacy Firebase UIDs to Supabase Auth UUIDs.
- `supabase/migrations/20261208020000_private_kyc_storage.sql` — private KYC bucket with owner/admin access policies.
- `supabase/migrations/20261208030000_driver_location_rpc.sql` — owner-checked driver GPS RPC.
- `supabase/migrations/20261208040000_atomic_booking_request.sql` — atomic seat-request creation, fare calculation, reservation, and boarding PIN hashing.
- `supabase/migrations/20261208050000_booking_lifecycle_rpc.sql` — driver/passenger-authorized booking state transitions.
- `supabase/migrations/20261208060000_payfast_settlement.sql` — server-only idempotent PayFast settlement.
- `supabase/migrations/20261208070000_push_receipts.sql` — server-only Expo receipt ledger.
- `supabase/migrations/20261208080000_booking_expiry_worker.sql` — trusted stale-request expiry worker.
- `supabase/migrations/20261208090000_firebase_crosswalk_service_grants.sql` — service-role access for verified account linking.
- `supabase/migrations/20261208100000_push_delivery_idempotency.sql` — per-notification/per-device push deduplication.

It creates the core PostgreSQL tables for profiles, ranks, routes, vehicles, bookings, driver documents, notifications, push tokens, incidents, audit logs, platform configuration, and payments. It enables RLS, applies initial access policies, and adds the operational tables to Supabase Realtime.

The migration intentionally does not import Firebase data and does not remove Firebase. It also intentionally leaves critical state transitions unavailable to direct client writes until the corresponding secure RPC/Edge Function migrations are implemented.

### Apply the schema

1. Open the Supabase project dashboard for `mqjaadtyxslvwyqkoqrs`.
2. Open SQL Editor.
3. Review the migration file in this repository.
4. Run it against the intended DrixGO project.
5. Confirm that all tables exist and RLS is enabled.
6. Confirm the existing `drixgo-photos` bucket remains present and that the storage policies in the migration match the chosen object paths.

The SQL has not been executed against the hosted project by this repository change. Do not treat the schema as deployed until it has been run and checked in Supabase.

## Required object paths

Public photos:

- `avatars/{auth-user-uuid}/profile.jpg`
- `vehicles/{vehicle-id}/front.jpg`
- `vehicles/{vehicle-id}/back.jpg`
- `vehicles/{vehicle-id}/interior.jpg`
- `vehicles/{vehicle-id}/plate.jpg`

Private KYC documents use the `drixgo-kyc-private` bucket created by the third migration. Object paths follow `{driver-auth-uuid}/{taxi-id}/{document-id}.{ext}`; drivers can upload/read their own files and administrators can read them. They must never be uploaded to `drixgo-photos`.

## Migration sequence

### Phase 1 — PostgreSQL foundation
- Apply and verify the initial schema.
- Compare every Firestore collection and field with the new relational schema.
- Add migration-specific indexes and any missing tables before moving app traffic.

### Phase 2 — secure backend operations
- [x] Author transactional RPCs for booking creation, driver acceptance/rejection, arrival, boarding PIN verification, cancellation, completion, cash settlement, and expiry (SQL migrations authored; not yet applied/tested).
- [x] Author Supabase Edge Functions for verified account linking, PayFast checkout/ITN, Expo push dispatch, and push receipt reconciliation (not yet deployed).
- [ ] Configure Supabase Database Webhook for notification inserts and schedule expiry/receipt jobs.
- [ ] Add automated RLS, booking concurrency, PayFast sandbox, and push delivery tests.

### Phase 3 — application clients
- [x] Add a shared Supabase client with persistent Expo Auth sessions.
- [x] Add web client configuration for Control.
- [x] Add shared Supabase email/password auth helpers (not yet wired into app screens).
- [x] Add direct Supabase Storage photo upload helper using the existing bucket RLS object paths (not yet wired into profile/vehicle screens).
- [x] Add a private KYC upload helper that returns a private object path (not yet wired into driver document submission).
- [x] Add Supabase push-token registration and per-user notification Realtime helpers; driver/passenger push registration now uses Supabase when a Supabase session exists, with Firebase fallback during migration.
- [ ] Replace Firebase Auth and Firestore listeners in all three app contexts; they remain Firebase-backed pending account/data import.
- [x] Add a dedicated private KYC Storage bucket and owner/admin object policies (migration authored; must still be applied and tested in Supabase).
- [ ] Replace shared Firestore services behind stable domain-level service functions.
- [ ] Migrate Passenger, Driver, and Control contexts to Supabase Auth and Realtime; the current contexts still depend on Firebase UID and Firestore document shapes.
- Replace Firebase photo proxy uploads with direct authenticated Supabase Storage uploads. The new helper requires a Supabase Auth session; it must not be called by the still-Firebase-authenticated app until account sign-in/crosswalk migration is complete.

### Phase 4 — data and account migration
- Export and reconcile Firestore records before import.
- Populate `firebase_uid_map` from trusted migration tooling; do not expose this crosswalk to client apps.
- The existing app's Firebase UIDs are not guaranteed to be UUIDs, while Supabase Auth IDs are UUIDs. The crosswalk is required wherever legacy records refer to a Firebase UID.
- Import users using a supported Firebase-to-Supabase Auth migration process. Password-hash migration requires the exact Firebase hash configuration; otherwise users will need a secure password-reset/sign-in transition.
- Preserve stable user IDs where the import process supports it, and map old Firebase UIDs to Supabase Auth UUIDs where it does not.
- Import profiles, routes, ranks, vehicles, bookings, documents metadata, notifications, and payment history in dependency order.
- Verify record counts and representative records before switching reads/writes.

### Phase 5 — cutover and Firebase retirement
- Run both backends in a controlled migration window with one authoritative writer at a time.
- Switch production reads/writes only after account, booking, storage, realtime, push, and payment tests pass.
- Keep Firebase read-only for a rollback window.
- Remove Firebase SDKs, configuration, rules, and Functions only after successful production cutover and backup verification.

## Completion criteria

The migration is not complete until:

- Passenger, Driver, and Control authenticate through Supabase Auth.
- Existing user accounts have a tested migration or reset path.
- Profile and vehicle uploads work with ownership-restricted Storage policies.
- Booking acceptance and seat reservations are atomic under concurrent requests.
- Driver location and booking state update through Realtime.
- Push notifications work in foreground/background under supported device conditions.
- KYC documents are private and administrator access is audited.
- Payment creation and provider callbacks are verified server-side.
- RLS tests prove one user cannot read or modify another user's private records.
- Both app builds and Control web build pass their checks.
- Firebase is retired only after the cutover and rollback window are complete.

### Driver live GPS (database function)

Apply `supabase/migrations/20261208030000_driver_location_rpc.sql`. It adds `update_driver_vehicle_location`, a security-definer RPC that accepts GPS updates only from the authenticated Supabase user who owns an approved, online vehicle. The client helper is `updateSupabaseDriverLocation` in `packages/shared/src/supabaseVehicles.ts`. Do not connect the background task until the driver app has migrated to Supabase Auth and its background task can safely restore the Supabase session; the current background task still uses Firebase Auth/Firestore.

### Atomic seat-request creation

Apply `supabase/migrations/20261208040000_atomic_booking_request.sql`. The `create_taxi_seat_request` RPC locks the selected vehicle row, validates availability and payment-method settings, calculates the fare and commission, reserves seats, stores only a salted hash of the boarding PIN, and returns the PIN once to the requesting passenger. The client wrapper is `createSupabaseSeatRequest` in `packages/shared/src/supabaseBookings.ts`. This is a backend foundation only; the passenger context and booking UI remain on Firebase until Supabase Auth IDs and all booking state transitions are migrated together.


## Additional Supabase backend work authored on the migration branch

### Booking lifecycle and GPS

- `supabase/migrations/20261208030000_driver_location_rpc.sql` and `packages/shared/src/supabaseVehicles.ts`: authenticated driver-owned location update. The driver's background task now uses this RPC whenever a Supabase session is available; Firebase remains a fallback for accounts not yet linked.
- `supabase/migrations/20261208040000_atomic_booking_request.sql` and `packages/shared/src/supabaseBookings.ts`: atomic seat reservation and one-time PIN return.
- `supabase/migrations/20261208050000_booking_lifecycle_rpc.sql` and `packages/shared/src/supabaseBookingLifecycle.ts`: secure accept, reject, arrive, board, complete, passenger cancellation, and cash-payment confirmation transitions. Expiry is intentionally server-only.
- `supabase/migrations/20261208080000_booking_expiry_worker.sql`: trusted scheduled expiry function.

### Payments

- `supabase/functions/create-payfast-checkout/index.ts`: checks the Supabase-authenticated passenger and booking before generating signed checkout fields.
- `supabase/functions/payfast-itn/index.ts`: verifies PayFast signature, merchant, amount, booking ownership, and PayFast server validation before settlement.
- `supabase/migrations/20261208060000_payfast_settlement.sql`: idempotent service-role-only settlement RPC.
- `packages/shared/src/supabasePayments.ts`: client helper. The passenger checkout component uses the Supabase Edge Function when a Supabase session exists and retains the Firebase checkout only as a migration fallback.

### Push notifications

- `supabase/functions/deliver-push/index.ts`: sends notification inserts to Expo using Supabase push tokens.
- `supabase/functions/reconcile-push-receipts/index.ts`: checks Expo receipts and removes invalid device tokens.
- `supabase/migrations/20261208070000_push_receipts.sql`: server-only receipt table.
- Driver/passenger push registration now stores tokens in Supabase when a Supabase session exists; Firebase registration remains a fallback for old sessions.

### Account linking

- `supabase/functions/link-firebase-account/index.ts` verifies a Firebase ID token and the active Supabase session, requires the same verified email, and writes the legacy UID crosswalk using the service role.
- `packages/shared/src/supabaseAccountLink.ts` exposes the linking call.
- This links identities only; it does not import Firestore records or promote driver/admin roles. Do not treat the account as fully migrated until data is imported and the role is confirmed by trusted server-side migration tooling.

## Edge Function configuration still required

Deploy the function directories under `supabase/functions/` using the Supabase CLI or dashboard-supported deployment flow. Configure secrets only in Supabase Edge Function secrets (never in the app or Git):

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `FIREBASE_PROJECT_ID=gen-lang-client-0730244793` (account-linking bridge only)
- `PAYFAST_MERCHANT_ID`
- `PAYFAST_MERCHANT_KEY`
- `PAYFAST_PASSPHRASE`
- `PAYFAST_MODE=sandbox` initially
- `DRIXGO_PUBLIC_URL`
- `DRIXGO_NOTIFICATION_WEBHOOK_SECRET`
- `DRIXGO_CRON_SECRET`

After deploying `deliver-push`, configure a Supabase Database Webhook on `public.notifications` for INSERT events, targeting `/functions/v1/deliver-push`, and send the `x-drixgo-webhook-secret` header. The push delivery ledger deduplicates retries per notification/device token. Configure a scheduled call to `reconcile-push-receipts` every 15 minutes with `x-drixgo-cron-secret`. Schedule `select public.expire_stale_taxi_bookings();` every minute using Supabase Cron, with service-role execution. Use PayFast sandbox credentials and complete a verified end-to-end test before enabling live mode.

## Current verification status

No Supabase SQL migration in this branch has been applied by the code changes, no Edge Function has been deployed, and no app build/typecheck or integration test has been run. The three app contexts and shared Firestore service layer still use Firebase. Firebase remains required and must not be removed yet.