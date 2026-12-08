# DrixGO Supabase Backend & Deployment Guide

DrixGO uses **Supabase** (`mqjaadtyxslvwyqkoqrs`) as its sole backend for authentication, PostgreSQL database, Row Level Security, Realtime subscriptions, Storage (public photos + private KYC), and Edge Functions (PayFast payments & Expo push notifications). All Firebase SDKs, Firestore services, Firebase Storage, and Cloud Functions have been removed.

## 1. Database Migrations

Apply all migrations in `supabase/migrations/` in order against project `mqjaadtyxslvwyqkoqrs`:

```bash
supabase login
supabase link --project-ref mqjaadtyxslvwyqkoqrs
supabase migration list
supabase db push
```

Key migrations:
- `20261208000000_initial_drixgo_schema.sql` — Core tables, RLS, `handle_new_auth_user()`, `is_admin()`, `drixgo-photos` policies.
- `20261208020000_private_kyc_storage.sql` — Private `drixgo-kyc-private` bucket and owner/admin policies.
- `20261208030000_driver_location_rpc.sql` — `update_driver_vehicle_location` RPC.
- `20261208040000_atomic_booking_request.sql` — `create_taxi_seat_request` atomic seat reservation RPC.
- `20261208050000_booking_lifecycle_rpc.sql` — `transition_taxi_booking` server-authoritative lifecycle RPC.
- `20261208060000_payfast_settlement.sql` — `settle_payfast_payment` service-role settlement RPC.
- `20261208070000_push_receipts.sql` — `push_receipts` delivery tracking table.
- `20261208080000_booking_expiry_worker.sql` — `expire_stale_taxi_bookings()` worker.
- `20261208100000_push_delivery_idempotency.sql` — `push_delivery_attempts` idempotency table.
- `20261208110000_complete_supabase_cutover.sql` — Fixes `pgcrypto` `search_path`, adds `driver_age`, `pin_attempts`, `vehicle_seat_events`, `payments` partial unique paid index, `drixgo-photos` bucket creation, `platform_config` default seed, `updated_at` triggers, Realtime publication tables, revokes direct client table writes on `bookings`/`vehicles`/`driver_documents`/`incidents`, adds Driver/Vehicle/KYC/Incident/Rating/Push-Token RPCs and all Admin Control RPCs.

## 2. Bootstrapping the First Administrator

All new signups default to `role = 'passenger'`. To grant initial administrator access to a trusted account, run once in the Supabase SQL Editor:

```sql
update public.profiles
set role = 'admin', account_status = 'active'
where email = 'your-admin@drixgo.co.za';
```

## 3. Supabase Edge Functions & Secrets

Configure server-only secrets (never commit to GitHub):

```bash
supabase secrets set \
  PAYFAST_MERCHANT_ID="10000100" \
  PAYFAST_MERCHANT_KEY="46f0cd694581a" \
  PAYFAST_PASSPHRASE="" \
  PAYFAST_SANDBOX="true" \
  DRIXGO_PUBLIC_URL="https://<your-control-domain>" \
  DRIXGO_NOTIFICATION_WEBHOOK_SECRET="<strong-random-secret>" \
  DRIXGO_CRON_SECRET="<strong-random-secret>" \
  EXPO_ACCESS_TOKEN="<optional-expo-token>"
```

Deploy all 4 Edge Functions:

```bash
supabase functions deploy create-payfast-checkout
supabase functions deploy payfast-itn --no-verify-jwt
supabase functions deploy deliver-push --no-verify-jwt
supabase functions deploy reconcile-push-receipts --no-verify-jwt
```

### PayFast Callback Configuration
- **Notify URL (ITN)**: `https://mqjaadtyxslvwyqkoqrs.supabase.co/functions/v1/payfast-itn`
- **Return URL**: `<DRIXGO_PUBLIC_URL>/payment/success`
- **Cancel URL**: `<DRIXGO_PUBLIC_URL>/payment/cancel`
- Keep `PAYFAST_SANDBOX="true"` until sandbox ITN settlement is verified; switch to `PAYFAST_SANDBOX="false"` with live merchant credentials and passphrase for production.

### Database Webhook & Scheduled Jobs
1. **Notification Push Webhook** (Supabase Dashboard -> Database -> Webhooks):
   - Table: `public.notifications`, Event: `INSERT`
   - URL: `https://mqjaadtyxslvwyqkoqrs.supabase.co/functions/v1/deliver-push`
   - HTTP Header: `x-drixgo-webhook-secret: <DRIXGO_NOTIFICATION_WEBHOOK_SECRET>`
2. **Booking Expiry Cron** (`pg_cron`, every minute):
   ```sql
   select cron.schedule('drixgo-expire-stale-bookings', '* * * * *', 'select public.expire_stale_taxi_bookings();');
   ```
3. **Push Receipt Reconciliation Cron** (every 15 minutes, POST to `/functions/v1/reconcile-push-receipts` with header `x-drixgo-cron-secret: <DRIXGO_CRON_SECRET>`).

## 4. Supabase Auth Redirect URLs

In Supabase Dashboard -> Authentication -> URL Configuration:
- **Site URL**: `https://<your-control-domain>`
- **Additional Redirect URLs**:
  - `https://<your-control-domain>/**`
  - `drixgo-passenger://**`
  - `drixgo-driver://**`

## 5. Control Dashboard & Mobile App Builds

- **Control Dashboard** (`apps/control`): Deploy with Vercel/Netlify/Cloudflare Pages using `vercel.json` (`npm run build:control`, output `apps/control/dist`), setting `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
- **Passenger & Driver Android Builds** (`apps/passenger`, `apps/driver`): Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in EAS project environment variables and run `eas build --platform android --profile production` inside each app directory.
