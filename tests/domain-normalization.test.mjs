import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Supabase data normalization maps snake_case database columns to exact DrixGO domain fields', () => {
  const dataSrc = fs.readFileSync(
    path.join(process.cwd(), 'packages/shared/src/supabaseData.ts'),
    'utf8'
  );

  // Critical field mappings that naive camelCase misses:
  assert.match(dataSrc, /uid:\s*str\(row\.id\)/, 'profiles.id must map to UserProfile.uid');
  assert.match(dataSrc, /status:\s*\(str\(row\.account_status/, 'profiles.account_status must map to UserProfile.status');
  assert.match(dataSrc, /read:\s*bool\(row\.is_read/, 'notifications.is_read must map to UserNotification.read');
  assert.match(dataSrc, /expiresAtMs/, 'bookings.expires_at must map to SeatBooking.expiresAtMs');
  assert.match(dataSrc, /licenceExpiryAt/, 'driver_documents.licence_expiry must derive DriverDocument.licenceExpiryAt');
  assert.match(dataSrc, /privateDocumentPaths/, 'driver_documents.private_document_paths must map to DriverDocument.privateDocumentPaths');
  assert.match(dataSrc, /listSupabasePayments/, 'payments ledger reader must be exported for Control');
});

test('No client context uses hardcoded admin emails or client-side admin elevation', () => {
  const files = [
    'apps/passenger/src/context/PassengerContext.tsx',
    'apps/driver/src/context/DriverContext.tsx',
    'apps/control/src/context/ControlContext.tsx',
    'packages/shared/src/services.ts',
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    assert.doesNotMatch(src, /andziboyrsa702@gmail\.com/i, `${rel} must not contain hardcoded admin email`);
    assert.doesNotMatch(src, /isAdminUser/, `${rel} must not pass client-side isAdminUser`);
  }
});


test('supabase.ts uses static process.env.EXPO_PUBLIC_* references for Expo and Vite inlining', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'packages/shared/src/supabase.ts'), 'utf8');
  assert.match(src, /process\.env\.EXPO_PUBLIC_SUPABASE_URL/);
  assert.match(src, /process\.env\.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY/);
  assert.doesNotMatch(src, /process\??\.env\??\[/);
});


test('supabaseStorage.ts provides React Native FileReader fallback instead of unguarded blob.arrayBuffer()', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'packages/shared/src/supabaseStorage.ts'), 'utf8');
  assert.match(src, /typeof maybeModern\.arrayBuffer === 'function'/);
  assert.match(src, /reader\.readAsDataURL\(blob\)/);
  assert.match(src, /decodeBase64ToUint8Array/);
});
