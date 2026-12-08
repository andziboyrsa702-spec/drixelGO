import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.0';

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const secret = Deno.env.get('DRIXGO_CRON_SECRET');
  if (!secret || request.headers.get('x-drixgo-cron-secret') !== secret) return new Response('Unauthorized', { status: 401 });
  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const cutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { data: pending, error } = await supabase.from('push_receipts')
      .select('id,ticket_id,expo_push_token,user_id')
      .eq('status','pending').not('ticket_id','is',null).lt('created_at',cutoff).limit(100);
    if (error) throw error;
    if (!pending?.length) return Response.json({ checked: 0 });

    const response = await fetch('https://exp.host/--/api/v2/push/getReceipts', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: pending.map((row) => row.ticket_id) }),
    });
    if (!response.ok) throw new Error('Expo receipt API returned ' + response.status);
    const payload = await response.json();
    let checked = 0;
    for (const row of pending) {
      const receipt = payload.data?.[row.ticket_id!];
      if (!receipt) continue;
      const failed = receipt.status !== 'ok';
      await supabase.from('push_receipts').update({
        status: failed ? 'error' : 'delivered_to_push_provider',
        provider_message: receipt.message || '',
        provider_error: receipt.details?.error || '',
        checked_at: new Date().toISOString(),
      }).eq('id',row.id);
      if (receipt.details?.error === 'DeviceNotRegistered') {
        await supabase.from('push_tokens').delete()
          .eq('user_id',row.user_id).eq('expo_push_token',row.expo_push_token);
      }
      checked++;
    }
    return Response.json({ checked });
  } catch (error) {
    console.error('reconcile-push-receipts:',error);
    return Response.json({ error:'Receipt reconciliation failed.' },{ status:500 });
  }
});
