import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.0';
import CryptoJS from 'https://esm.sh/crypto-js@4.2.0';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function phpUrlEncode(value: string): string {
  return encodeURIComponent(value.trim())
    .replace(/%20/g, '+')
    .replace(/!/g, '%21')
    .replace(/'/g, '%27')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/\*/g, '%2A');
}

function signPayfastFields(fields: Record<string, string>, passphrase: string): string {
  const pairs = Object.entries(fields)
    .filter(([key, value]) => key !== 'signature' && value !== '')
    .map(([key, value]) => `${key}=${phpUrlEncode(value)}`);
  if (passphrase) {
    pairs.push(`passphrase=${phpUrlEncode(passphrase)}`);
  }
  return CryptoJS.MD5(pairs.join('&')).toString(CryptoJS.enc.Hex);
}

function isLiveMode(): boolean {
  const sandboxFlag = Deno.env.get('PAYFAST_SANDBOX');
  if (sandboxFlag !== undefined) {
    return sandboxFlag.toLowerCase() === 'false';
  }
  return (Deno.env.get('PAYFAST_MODE') || 'sandbox').toLowerCase() === 'live';
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405, headers: cors });
  }

  try {
    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '');
    if (!token) {
      return Response.json({ error: 'Sign in before paying.' }, { status: 401, headers: cors });
    }

    const url = Deno.env.get('SUPABASE_URL');
    const anon = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const merchantId = Deno.env.get('PAYFAST_MERCHANT_ID');
    const merchantKey = Deno.env.get('PAYFAST_MERCHANT_KEY');
    const publicUrl = Deno.env.get('DRIXGO_PUBLIC_URL')?.replace(/\/$/, '');
    const passphrase = Deno.env.get('PAYFAST_PASSPHRASE') || '';

    if (!url || !anon || !serviceKey || !merchantId || !merchantKey || !publicUrl) {
      console.error('create-payfast-checkout: missing required server environment variables');
      return Response.json({ error: 'Payment checkout is not configured on the server.' }, { status: 503, headers: cors });
    }

    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser(token);
    if (authError || !user) {
      return Response.json({ error: 'Invalid session.' }, { status: 401, headers: cors });
    }

    let body: { bookingId?: unknown };
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: 'Invalid JSON request body.' }, { status: 400, headers: cors });
    }

    const bookingId = body?.bookingId;
    if (typeof bookingId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(bookingId)) {
      return Response.json({ error: 'A valid booking ID is required.' }, { status: 400, headers: cors });
    }

    const admin = createClient(url, serviceKey);
    const { data: booking, error: bookingError } = await admin
      .from('bookings')
      .select('id,passenger_uid,fare_zar,payment_method,payment_status,status,expires_at')
      .eq('id', bookingId)
      .maybeSingle();

    if (bookingError) throw bookingError;
    if (!booking) {
      return Response.json({ error: 'Booking not found.' }, { status: 404, headers: cors });
    }
    if (booking.passenger_uid !== user.id) {
      return Response.json({ error: 'You can only pay for your own booking.' }, { status: 403, headers: cors });
    }
    if (
      booking.payment_method === 'cash' ||
      booking.payment_status === 'paid' ||
      booking.payment_status === 'refunded' ||
      ['cancelled', 'rejected', 'expired'].includes(booking.status)
    ) {
      return Response.json({ error: 'This booking is not eligible for online payment.' }, { status: 409, headers: cors });
    }
    if (
      booking.status === 'requested' &&
      booking.expires_at &&
      new Date(booking.expires_at).getTime() <= Date.now()
    ) {
      return Response.json({ error: 'This booking request has expired.' }, { status: 409, headers: cors });
    }

    const amount = Number(booking.fare_zar);
    if (!Number.isFinite(amount) || amount < 5 || amount > 2000) {
      return Response.json({ error: 'Booking amount is outside PayFast limits (R5–R2000).' }, { status: 400, headers: cors });
    }

    const actionUrl = isLiveMode()
      ? 'https://www.payfast.co.za/eng/process'
      : 'https://sandbox.payfast.co.za/eng/process';

    const paymentId = crypto.randomUUID().replace(/-/g, '');
    const fields: Record<string, string> = {
      merchant_id: merchantId,
      merchant_key: merchantKey,
      return_url: `${publicUrl}/payment/success?payment_id=${paymentId}`,
      cancel_url: `${publicUrl}/payment/cancel?payment_id=${paymentId}`,
      notify_url: `${url}/functions/v1/payfast-itn`,
      m_payment_id: paymentId,
      amount: amount.toFixed(2),
      item_name: `DrixGO trip ${bookingId}`,
      item_description: `Transport booking ${bookingId}`,
      custom_str1: bookingId,
      custom_str2: user.id,
    };
    fields.signature = signPayfastFields(fields, passphrase);

    const { error: insertError } = await admin.from('payments').insert({
      id: paymentId,
      provider: 'payfast',
      booking_id: bookingId,
      passenger_uid: user.id,
      amount_zar: amount,
      status: 'initiated',
    });
    if (insertError) throw insertError;

    return Response.json({ actionUrl, fields, paymentId }, { headers: cors });
  } catch (error) {
    console.error('create-payfast-checkout:', error);
    return Response.json({ error: 'Could not start PayFast checkout.' }, { status: 500, headers: cors });
  }
});
