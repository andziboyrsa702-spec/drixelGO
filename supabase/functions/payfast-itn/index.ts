import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.0';

function encode(value: string) {
  return encodeURIComponent(value.trim()).replace(/%20/g, '+');
}
async function md5(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('MD5', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function signature(fields: Record<string,string>, passphrase: string) {
  const pairs = Object.entries(fields).filter(([k,v]) => k !== 'signature' && v !== '')
    .map(([k,v]) => k + '=' + encode(v));
  if (passphrase) pairs.push('passphrase=' + encode(passphrase));
  return md5(pairs.join('&'));
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  try {
    const raw = await request.text();
    const params = new URLSearchParams(raw);
    const payload: Record<string,string> = {};
    params.forEach((value,key) => { payload[key] = value; });
    const passphrase = Deno.env.get('PAYFAST_PASSPHRASE') || '';
    const expected = await signature(payload, passphrase);
    if (!payload.signature || payload.signature.toLowerCase() !== expected.toLowerCase()) return new Response('Invalid signature', { status: 400 });
    if (payload.merchant_id !== Deno.env.get('PAYFAST_MERCHANT_ID')) return new Response('Invalid merchant', { status: 400 });
    if (!/^[a-f0-9]{32}$/.test(payload.m_payment_id || '')) return new Response('Invalid payment reference', { status: 400 });
    if (payload.payment_status?.toUpperCase() !== 'COMPLETE') return new Response('Received; not complete', { status: 200 });

    const url = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(url, serviceKey);
    const { data: payment, error } = await admin.from('payments')
      .select('id,booking_id,passenger_uid,amount_zar,status')
      .eq('id', payload.m_payment_id).maybeSingle();
    if (error) throw error;
    if (!payment) return new Response('Unknown payment', { status: 404 });
    const gross = Number(payload.amount_gross);
    if (!Number.isFinite(gross) || Math.abs(gross - Number(payment.amount_zar)) > 0.01) return new Response('Amount mismatch', { status: 400 });
    if (payload.custom_str1 !== payment.booking_id || payload.custom_str2 !== payment.passenger_uid) return new Response('Ownership mismatch', { status: 400 });

    const validationUrl = (Deno.env.get('PAYFAST_MODE') || 'sandbox') === 'live'
      ? 'https://www.payfast.co.za/eng/query/validate'
      : 'https://sandbox.payfast.co.za/eng/query/validate';
    const validation = await fetch(validationUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(payload).toString(),
    });
    if (!validation.ok || (await validation.text()).trim() !== 'VALID') return new Response('PayFast validation failed', { status: 400 });
    const { error: settleError } = await admin.rpc('settle_payfast_payment', {
      p_payment_id: payment.id,
      p_provider_reference: payload.pf_payment_id || '',
    });
    if (settleError) throw settleError;
    return new Response('OK', { status: 200 });
  } catch (error) {
    console.error('payfast-itn:', error);
    return new Response('Internal error', { status: 500 });
  }
});
