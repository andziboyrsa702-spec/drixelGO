import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.0';
import CryptoJS from 'https://esm.sh/crypto-js@4.2.0';

function phpUrlEncode(value: string): string {
  return encodeURIComponent(value.trim())
    .replace(/%20/g, '+')
    .replace(/!/g, '%21')
    .replace(/'/g, '%27')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/\*/g, '%2A');
}

function buildParamString(fields: Record<string, string>, passphrase: string): string {
  const pairs = Object.entries(fields)
    .filter(([key, value]) => key !== 'signature' && value !== '')
    .map(([key, value]) => `${key}=${phpUrlEncode(value)}`);
  if (passphrase) {
    pairs.push(`passphrase=${phpUrlEncode(passphrase)}`);
  }
  return pairs.join('&');
}

function signPayfastFields(fields: Record<string, string>, passphrase: string): string {
  return CryptoJS.MD5(buildParamString(fields, passphrase)).toString(CryptoJS.enc.Hex);
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function isLiveMode(): boolean {
  const sandboxFlag = Deno.env.get('PAYFAST_SANDBOX');
  if (sandboxFlag !== undefined) {
    return sandboxFlag.toLowerCase() === 'false';
  }
  return (Deno.env.get('PAYFAST_MODE') || 'sandbox').toLowerCase() === 'live';
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  try {
    const url = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const expectedMerchantId = Deno.env.get('PAYFAST_MERCHANT_ID');
    const passphrase = Deno.env.get('PAYFAST_PASSPHRASE') || '';

    if (!url || !serviceKey || !expectedMerchantId) {
      console.error('payfast-itn: missing required server environment variables');
      return new Response('Server misconfigured', { status: 500 });
    }

    const raw = await request.text();
    const params = new URLSearchParams(raw);
    const payload: Record<string, string> = {};
    params.forEach((value, key) => {
      payload[key] = value;
    });

    const expectedSignature = signPayfastFields(payload, passphrase);
    const receivedSignature = (payload.signature || '').toLowerCase();
    if (!receivedSignature || !safeEqual(receivedSignature, expectedSignature.toLowerCase())) {
      return new Response('Invalid signature', { status: 400 });
    }
    if (payload.merchant_id !== expectedMerchantId) {
      return new Response('Invalid merchant', { status: 400 });
    }
    if (!/^[a-f0-9]{32}$/.test(payload.m_payment_id || '')) {
      return new Response('Invalid payment reference', { status: 400 });
    }

    const admin = createClient(url, serviceKey);
    const { data: payment, error } = await admin
      .from('payments')
      .select('id,booking_id,passenger_uid,amount_zar,status')
      .eq('id', payload.m_payment_id)
      .maybeSingle();

    if (error) throw error;
    if (!payment) return new Response('Unknown payment', { status: 404 });

    if (payload.custom_str1 !== payment.booking_id || payload.custom_str2 !== payment.passenger_uid) {
      return new Response('Ownership mismatch', { status: 400 });
    }

    const gross = Number(payload.amount_gross);
    if (!Number.isFinite(gross) || Math.abs(gross - Number(payment.amount_zar)) > 0.01) {
      return new Response('Amount mismatch', { status: 400 });
    }

    const validationUrl = isLiveMode()
      ? 'https://www.payfast.co.za/eng/query/validate'
      : 'https://sandbox.payfast.co.za/eng/query/validate';

    const validationBody = buildParamString(payload, '');
    const validation = await fetch(validationUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: validationBody,
    });
    if (!validation.ok || (await validation.text()).trim() !== 'VALID') {
      return new Response('PayFast validation failed', { status: 400 });
    }

    const statusUpper = (payload.payment_status || '').toUpperCase();
    if (statusUpper === 'FAILED' || statusUpper === 'CANCELLED') {
      if (payment.status === 'initiated' || payment.status === 'pending') {
        await admin
          .from('payments')
          .update({
            status: 'failed',
            provider_reference: payload.pf_payment_id || '',
            updated_at: new Date().toISOString(),
          })
          .eq('id', payment.id);
      }
      return new Response('OK', { status: 200 });
    }

    if (statusUpper !== 'COMPLETE') {
      return new Response('Received; not complete', { status: 200 });
    }

    const { data: settleResult, error: settleError } = await admin.rpc('settle_payfast_payment', {
      p_payment_id: payment.id,
      p_provider_reference: payload.pf_payment_id || '',
    });
    if (settleError) throw settleError;

    console.log('payfast-itn settled:', payment.id, settleResult);
    return new Response('OK', { status: 200 });
  } catch (error) {
    console.error('payfast-itn:', error);
    return new Response('Internal error', { status: 500 });
  }
});
