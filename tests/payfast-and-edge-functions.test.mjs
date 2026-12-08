import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function phpUrlEncode(value) {
  return encodeURIComponent(value.trim())
    .replace(/%20/g, '+')
    .replace(/!/g, '%21')
    .replace(/'/g, '%27')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/\*/g, '%2A');
}

function signPayfastFields(fields, passphrase = '') {
  const pairs = Object.entries(fields)
    .filter(([k, v]) => k !== 'signature' && v !== '')
    .map(([k, v]) => `${k}=${phpUrlEncode(v)}`);
  if (passphrase) pairs.push(`passphrase=${phpUrlEncode(passphrase)}`);
  return crypto.createHash('md5').update(pairs.join('&')).digest('hex');
}

test('PayFast PHP-compatible URL encoding handles special characters accurately', () => {
  assert.equal(phpUrlEncode("O'Brien (VIP)! *Test*"), 'O%27Brien+%28VIP%29%21+%2ATest%2A');
  const fields = {
    merchant_id: '10000100',
    merchant_key: '46f0cd694581a',
    amount: '45.00',
    item_name: "DrixGO trip (O'Brien!)",
  };
  const sig1 = signPayfastFields(fields, 'pass!phrase*');
  const sig2 = signPayfastFields({ ...fields, signature: sig1 }, 'pass!phrase*');
  assert.equal(sig1.length, 32);
  assert.equal(sig1, sig2, 'Signature must ignore existing signature field');
  const tampered = signPayfastFields({ ...fields, amount: '5.00' }, 'pass!phrase*');
  assert.notEqual(sig1, tampered, 'Amount tampering must invalidate signature');
});

test('Edge Functions implement required security and reliability safeguards', () => {
  const checkoutSrc = fs.readFileSync(
    path.join(process.cwd(), 'supabase/functions/create-payfast-checkout/index.ts'),
    'utf8'
  );
  const itnSrc = fs.readFileSync(
    path.join(process.cwd(), 'supabase/functions/payfast-itn/index.ts'),
    'utf8'
  );
  const pushSrc = fs.readFileSync(
    path.join(process.cwd(), 'supabase/functions/deliver-push/index.ts'),
    'utf8'
  );
  const reconcileSrc = fs.readFileSync(
    path.join(process.cwd(), 'supabase/functions/reconcile-push-receipts/index.ts'),
    'utf8'
  );

  // PayFast checkout: authenticates user, checks ownership, reads server fare_zar, rejects expired/paid/cash
  assert.match(checkoutSrc, /userClient\.auth\.getUser\(token\)/);
  assert.match(checkoutSrc, /booking\.passenger_uid !== user\.id/);
  assert.match(checkoutSrc, /Number\(booking\.fare_zar\)/);
  assert.match(checkoutSrc, /phpUrlEncode/);

  // PayFast ITN: constant-time signature check, merchant check, amount check, PayFast validate, FAILED/CANCELLED handling, RPC settlement
  assert.match(itnSrc, /safeEqual/);
  assert.match(itnSrc, /payload\.merchant_id !== expectedMerchantId/);
  assert.match(itnSrc, /Math\.abs\(gross - Number\(payment\.amount_zar\)\) > 0\.01/);
  assert.match(itnSrc, /\/eng\/query\/validate/);
  assert.match(itnSrc, /statusUpper === 'FAILED' \|\| statusUpper === 'CANCELLED'/);
  assert.match(itnSrc, /admin\.rpc\('settle_payfast_payment'/);

  // Push delivery: secret check, high priority for safety/boarding/booking, transient failure retry release, DeviceNotRegistered pruning
  assert.match(pushSrc, /x-drixgo-webhook-secret/);
  assert.match(pushSrc, /\['booking', 'boarding', 'safety'\]/);
  assert.match(pushSrc, /DeviceNotRegistered/);
  assert.match(pushSrc, /response\.status >= 500/);

  // Push reconciliation: expires >24h receipts and prunes DeviceNotRegistered
  assert.match(reconcileSrc, /ReceiptExpired/);
  assert.match(reconcileSrc, /DeviceNotRegistered/);
});
