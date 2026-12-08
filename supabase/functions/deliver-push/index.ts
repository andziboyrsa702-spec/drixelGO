import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.0';

type NotificationRecord = {
  id: string;
  recipient_uid: string;
  title: string;
  body: string;
  type: string;
  booking_id?: string | null;
};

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
  const expected = Deno.env.get('DRIXGO_NOTIFICATION_WEBHOOK_SECRET') || '';
  const provided = request.headers.get('x-drixgo-webhook-secret') || '';
  if (!expected || !safeEqual(provided, expected)) {
    return new Response('Unauthorized', { status: 401 });
  }

  try {
    const event = await request.json();
    if (event.type && event.type !== 'INSERT') {
      return Response.json({ sent: 0, reason: 'ignored_event_type' });
    }

    const record = event.record as NotificationRecord | undefined;
    if (!record?.id || !record.recipient_uid) {
      return new Response('Missing notification record', { status: 400 });
    }

    const url = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !serviceKey) {
      return Response.json({ error: 'Server misconfigured' }, { status: 500 });
    }

    const supabase = createClient(url, serviceKey);
    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', record.recipient_uid)
      .maybeSingle();

    const channelId = profile?.role === 'driver' ? 'ride-requests' : 'ride-updates';
    const { data: tokens, error } = await supabase
      .from('push_tokens')
      .select('expo_push_token,platform')
      .eq('user_id', record.recipient_uid);
    if (error) throw error;
    if (!tokens?.length) return Response.json({ sent: 0, reason: 'no_tokens' });

    const { data: claimed, error: claimError } = await supabase
      .from('push_delivery_attempts')
      .upsert(
        tokens.map((row) => ({
          notification_id: record.id,
          expo_push_token: row.expo_push_token,
          status: 'sending',
        })),
        { onConflict: 'notification_id,expo_push_token', ignoreDuplicates: true }
      )
      .select('expo_push_token');
    if (claimError) throw claimError;

    const claimedTokens = new Set((claimed || []).map((row) => row.expo_push_token));
    const deliverable = tokens.filter((row) => claimedTokens.has(row.expo_push_token));
    if (!deliverable.length) {
      return Response.json({ sent: 0, reason: 'already_delivered_or_claimed' });
    }

    const expoAccessToken = Deno.env.get('EXPO_ACCESS_TOKEN');
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    if (expoAccessToken) {
      headers.Authorization = `Bearer ${expoAccessToken}`;
    }

    const highPriority = ['booking', 'boarding', 'safety'].includes(record.type);
    let totalSent = 0;

    for (let offset = 0; offset < deliverable.length; offset += 100) {
      const batch = deliverable.slice(offset, offset + 100);
      const batchTokenStrings = batch.map((row) => row.expo_push_token);

      const messages = batch.map((row) => ({
        to: row.expo_push_token,
        title: record.title || 'DrixGO update',
        body: record.body || 'You have a new update.',
        sound: 'default',
        priority: highPriority ? 'high' : 'default',
        channelId,
        data: {
          notificationId: record.id,
          type: record.type,
          bookingId: record.booking_id || '',
        },
      }));

      let response: Response;
      try {
        response = await fetch('https://exp.host/--/api/v2/push/send', {
          method: 'POST',
          headers,
          body: JSON.stringify(messages),
        });
      } catch (networkErr) {
        // Release idempotency claim on transient network failure so retry can succeed
        await supabase
          .from('push_delivery_attempts')
          .delete()
          .eq('notification_id', record.id)
          .in('expo_push_token', batchTokenStrings);
        throw networkErr;
      }

      if (!response.ok) {
        // Release claim on 5xx / 429 transient errors so webhook retries deliver
        if (response.status >= 500 || response.status === 429) {
          await supabase
            .from('push_delivery_attempts')
            .delete()
            .eq('notification_id', record.id)
            .in('expo_push_token', batchTokenStrings);
        } else {
          await supabase
            .from('push_delivery_attempts')
            .update({ status: 'error', updated_at: new Date().toISOString() })
            .eq('notification_id', record.id)
            .in('expo_push_token', batchTokenStrings);
        }
        throw new Error(`Expo Push API returned ${response.status}`);
      }

      const payload = await response.json();
      const tickets: Array<Record<string, unknown>> = Array.isArray(payload.data)
        ? payload.data
        : [payload.data];

      const receiptRows = tickets.map((ticket, index) => ({
        notification_id: record.id,
        user_id: record.recipient_uid,
        expo_push_token: batch[index]?.expo_push_token || '',
        ticket_id: typeof ticket?.id === 'string' ? ticket.id : null,
        status: ticket?.status === 'ok' ? 'pending' : 'error',
        provider_message: String(ticket?.message || ''),
        provider_error: String((ticket?.details as Record<string, unknown> | undefined)?.error || ''),
      }));

      const { error: receiptError } = await supabase.from('push_receipts').insert(receiptRows);
      if (receiptError) console.error('Could not persist Expo push receipts:', receiptError.message);

      const invalidTokens: string[] = [];
      await Promise.all(
        tickets.map((ticket, index) => {
          const tokenStr = batch[index]?.expo_push_token || '';
          const errCode = String((ticket?.details as Record<string, unknown> | undefined)?.error || '');
          if (errCode === 'DeviceNotRegistered' && tokenStr) {
            invalidTokens.push(tokenStr);
          }
          return supabase
            .from('push_delivery_attempts')
            .update({
              status: ticket?.status === 'ok' ? 'pending' : 'error',
              updated_at: new Date().toISOString(),
            })
            .eq('notification_id', record.id)
            .eq('expo_push_token', tokenStr);
        })
      );

      if (invalidTokens.length > 0) {
        await supabase
          .from('push_tokens')
          .delete()
          .eq('user_id', record.recipient_uid)
          .in('expo_push_token', invalidTokens);
      }

      totalSent += tickets.filter((t) => t?.status === 'ok').length;
    }

    return Response.json({ sent: totalSent });
  } catch (error) {
    console.error('deliver-push:', error);
    return Response.json({ error: 'Push delivery failed.' }, { status: 500 });
  }
});
