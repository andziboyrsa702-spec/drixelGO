import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATIONS_DIR = path.join(process.cwd(), 'supabase', 'migrations');
const migrationFiles = fs
  .readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();

const allSql = migrationFiles
  .map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8'))
  .join('\n\n');

const latestCutoverSql = fs.readFileSync(
  path.join(MIGRATIONS_DIR, '20261208110000_complete_supabase_cutover.sql'),
  'utf8'
);

test('all SQL migrations have balanced dollar-quoted blocks', () => {
  assert.ok(migrationFiles.length >= 10, 'Expected at least 10 SQL migrations');
  for (const file of migrationFiles) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    const markers = sql.match(/\$\$/g) ?? [];
    assert.equal(markers.length % 2, 0, `${file} has unbalanced $$ delimiters`);
  }
});

test('all required domain tables exist and enable Row Level Security', () => {
  const requiredTables = [
    'profiles',
    'ranks',
    'routes',
    'vehicles',
    'bookings',
    'driver_documents',
    'notifications',
    'push_tokens',
    'incidents',
    'audit_logs',
    'platform_config',
    'payments',
    'push_receipts',
    'push_delivery_attempts',
    'vehicle_seat_events',
  ];
  const hasLoopRls = /execute format\('alter table public\.%I enable row level security', t\)/i.test(allSql);
  for (const table of requiredTables) {
    assert.match(allSql, new RegExp(`create table if not exists public\\.${table}\\b`, 'i'), `Missing table ${table}`);
    const explicitRls = new RegExp(`alter table public\\.${table} enable row level security`, 'i').test(allSql);
    const listedInLoop = hasLoopRls && allSql.includes(`'${table}'`);
    assert.ok(explicitRls || listedInLoop, `RLS not enabled on ${table}`);
  }
});

test('cutover migration enforces strict security invariants', () => {
  // New accounts always default to passenger
  assert.match(latestCutoverSql, /'passenger',\s*\n\s*'active'/);
  // pgcrypto RPCs include extensions schema in search_path
  assert.match(latestCutoverSql, /create_taxi_seat_request[\s\S]*?set search_path = public, extensions/);
  assert.match(latestCutoverSql, /transition_taxi_booking[\s\S]*?set search_path = public, extensions/);
  assert.match(latestCutoverSql, /settle_payfast_payment[\s\S]*?set search_path = public, extensions/);
  // Direct client table inserts/updates revoked on sensitive tables
  assert.match(latestCutoverSql, /revoke insert on public\.bookings from authenticated/i);
  assert.match(latestCutoverSql, /revoke insert, update on public\.vehicles from authenticated/i);
  assert.match(latestCutoverSql, /revoke insert on public\.driver_documents from authenticated/i);
  assert.match(latestCutoverSql, /revoke insert on public\.incidents from authenticated/i);
  // Single paid payment partial unique index prevents double-settlement
  assert.match(latestCutoverSql, /create unique index if not exists payments_one_paid_per_booking_idx/i);
  // Driver notification created on new booking request
  assert.match(latestCutoverSql, /'New Seat Request'/);
  // All admin RPCs exist and check public.is_admin()
  const adminRpcs = [
    'admin_update_taxi_verification',
    'admin_review_driver_document',
    'admin_assign_taxi_to_operator',
    'admin_delete_taxi',
    'admin_save_route',
    'admin_delete_route',
    'admin_save_rank',
    'admin_delete_rank',
    'admin_update_user_status_or_role',
    'admin_update_incident',
    'admin_save_platform_config',
    'admin_recalculate_seat_holds',
  ];
  for (const rpc of adminRpcs) {
    const match = latestCutoverSql.match(new RegExp(`create or replace function public\\.${rpc}[\\s\\S]*?\\$\\$;`, 'i'));
    assert.ok(match, `Missing admin RPC ${rpc}`);
    assert.match(match[0], /if not public\.is_admin\(\)/i, `Admin RPC ${rpc} must enforce public.is_admin()`);
    assert.match(match[0], /insert into public\.audit_logs/i, `Admin RPC ${rpc} must write audit_logs`);
  }
});

test('private KYC storage bucket is private and enforces owner or admin read', () => {
  const kycSql = fs.readFileSync(
    path.join(MIGRATIONS_DIR, '20261208020000_private_kyc_storage.sql'),
    'utf8'
  );
  assert.match(kycSql, /'drixgo-kyc-private'/);
  assert.match(kycSql, /false,\s*10485760/);
  assert.match(kycSql, /public\.is_admin\(\)/);
});
