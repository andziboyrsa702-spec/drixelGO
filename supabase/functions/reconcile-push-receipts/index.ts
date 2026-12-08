import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.0';

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const secret = Deno.env.get('DRIXGO_CRON_SECRET') || '';
  const provided = request.headers.get('x-drixgo-cron-secret') || '';
  if (!secret || !safeEqual(provided, secret)) {
    return new Response('Unauthorized', { status: 401 });
  }

  try {
    const url = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !serviceKey) {
      return Response.json({ error: 'Server misconfigured' }, { status: 500 });
    }

    const supabase = createClient(url, serviceKey);
    const nowIso = new Date().toISOString();
    const cutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const expiryCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    // Expire receipts older than 24h so missing Expo receipts never starve the queue
    await supabase
      .from('push_receipts')
      .update({
        status: 'error',
        provider_error: 'ReceiptExpired',
        provider_message: 'Expo receipt window (>24h) elapsed without receipt',
        checked_at: nowIso,
      })
      .eq('status', 'pending')
      .lt('created_at', expiryCutoff);

    const { data: pending, error } = await supabase
      .from('push_receipts')
      .select('id,ticket_id,expo_push_token,user_id')
      .eq('status', 'pending')
      .not('ticket_id', 'is', null)
      .lt('created_at', cutoff)
      .order('created_at', { ascending: true })
      .limit(100);

    if (error) throw error;
    if (!pending?.length) return Response.json({ checked: 0 });

    const expoAccessToken = Deno.env.get('EXPO_ACCESS_TOKEN');
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    if (expoAccessToken) {
      headers.Authorization = `Bearer ${expoAccessToken}`;
    }

    const response = await fetch('https://exp.host/--/api/v2/push/getReceipts', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ids: pending.map((row) => row.ticket_id) }),
    });
    if (!response.ok) throw new Error(`Expo receipt API returned ${response.status}`);
    const payload = await response.json();

    let checked = 0;
    let pruned = 0;

    for (const row of pending) {
      const receipt = payload.data?.[row.ticket_id!];
      if (!receipt) continue;
      const failed = receipt.status !== 'ok';
      const { error: updErr } = await supabase
        .from('push_receipts')
        .update({
          status: failed ? 'error' : 'delivered_to_push_provider',
          provider_message: String(receipt.message || ''),
          provider_error: String(receipt.details?.error || ''),
          checked_at: nowIso,
        })
        .eq('id', row.id);
      if (updErr) {
        console.error('Could not update push_receipt:', row.id, updErr.message);
        continue;
      }
      if (receipt.details?.error === 'DeviceNotRegistered') {
        const { error: delErr } = await supabase
          .from('push_tokens')
          .delete()
          .eq('user_id', row.user_id)
          .eq('expo_push_token', row.expo_push_token);
        if (!delErr) pruned++;
      }
      checked++;
    }

    return Response.json({ checked, pruned });
  } catch (error) {
    console.error('reconcile-push-receipts:', error);
    return Response.json({ error: 'Receipt reconciliation failed.' }, { status: 500 });
  }
});
