# DrixGO — Supabase-only cutover decision

## Approved target

DrixGO is moving to a Supabase-only backend. Passenger, Driver, and Control must use Supabase Auth, PostgreSQL, Supabase Realtime, Supabase Storage, and Supabase Edge Functions. Firebase must not remain as an authentication, database, storage, notification-trigger, or runtime fallback dependency.

## Account policy

- Do not migrate existing Firebase Auth accounts.
- Do not link Firebase accounts to Supabase accounts.
- Do not import legacy Firebase user/account records or maintain a Firebase UID crosswalk.
- Users will create new accounts through Supabase Auth.
- Remove all Firebase account-linking code, Edge Functions, and crosswalk migrations.

## Required application cutover

1. Replace Firebase Auth in Passenger, Driver, and Control with Supabase Auth.
2. Replace Firestore listeners, reads, writes, transactions, and query helpers in all three app contexts and shared services with PostgreSQL/Supabase client calls and Realtime subscriptions.
3. Preserve existing DrixGO product behavior and domain types while mapping them to the Supabase schema.
4. Route booking creation, seat reservation, driver acceptance/rejection, arrival, boarding PIN verification, cancellation, completion, and cash confirmation through the authored atomic database RPCs.
5. Route PayFast checkout and ITN verification through Supabase Edge Functions. Never trust client payment status.
6. Use Supabase Storage for public profile/vehicle photos and private KYC documents with the intended bucket policies.
7. Use Supabase-backed Expo push-token registration and server-side push delivery. No Firebase notification fallback.
8. Connect foreground/background driver GPS to Supabase Auth and the owner-checked location RPC.
9. Replace Firebase-based admin authorization with trusted server-controlled Supabase roles/claims and RLS. Never grant admin based on a client-editable email or signup field.
10. Remove Firebase SDK dependencies, Firebase config files, Firebase app initializers, Firebase rules, Firebase Functions, Firebase project references, and Firebase-only CI/build steps once all runtime imports have been replaced.

## Current state (repository inspection)

- The migration branch contains authored Supabase schema migrations, booking/GPS RPCs, PayFast functions, push-delivery functions, and shared Supabase helpers.
- Passenger, Driver, and Control context providers still import Firebase Auth and Firestore. Shared services still use Firestore, and Firebase SDK dependencies remain in the workspace package manifests.
- The Supabase migration documentation and README still contain the previous staged Firebase account/data migration strategy and must be rewritten to match this decision.
- Supabase SQL migrations and Edge Functions have not been verified as deployed to the hosted project in this repository workflow.
- Do not claim the migration is complete, deployed, or production-tested until those steps are actually verified.

## Completion gates

- All three app contexts and all shared service functions are Supabase-only.
- No Firebase import, package, configuration, runtime reference, or fallback remains in the application repository.
- Database migrations and Edge Functions deploy successfully to the intended Supabase project.
- RLS and Storage policies are tested, including cross-user access denial and admin boundaries.
- Booking concurrency, lifecycle transitions, boarding PIN, payment callbacks, GPS ownership, push delivery/receipts, and SOS workflows pass integration tests.
- Passenger and Driver Expo typechecks/builds and Control typecheck/build pass.
- CI passes on the migration branch.
- Only after these gates pass should a pull request be marked ready and merged to main.

## Important deployment note

Removing Firebase from the application codebase does not require deleting the Firebase cloud project immediately. Do not shut down remote Firebase resources until no released application build or operational process still depends on them.
