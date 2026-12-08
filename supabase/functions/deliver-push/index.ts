import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.0';

type NotificationRecord = {
  id: string;
  recipient_uid: string;
  title: string;
  body: string;
  type: string;
  booking_id?: string | null;
};

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const expected = Deno.env.get('DRIXGO_NOTIFICATION_WEBHOOK_SECRET');
  if (!expected || request.headers.get('x-drixgo-webhook-secret') !== expected) {
    return new Response('Unauthorized', { status: 401 });
  }
  try {
    const event = await request.json();
    const record = event.record as NotificationRecord | undefined;
    if (!record?.id || !record.recipient_uid) return new Response('Missing notification record', { status: 400 });

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: profile } = await supabase.from('profiles').select('role').eq('id',record.recipient_uid).maybeSingle();
    const channelId = profile?.role === 'driver' ? 'ride-requests' : 'ride-updates';
    const { data: tokens, error } = await supabase.from('push_tokens')
      .select('expo_push_token,platform').eq('user_id', record.recipient_uid);
    if (error) throw error;
    if (!tokens?.length) return Response.json({ sent: 0, reason: 'no_tokens' });

    const messages = tokens.map((row) => ({
      to: row.expo_push_token,
      title: record.title || 'DrixGO update',
      body: record.body || 'You have a new update.',
      sound: 'default',
      priority: record.type === 'booking' ? 'high' : 'default',
      channelId,
      data: { notificationId: record.id, type: record.type, bookingId: record.booking_id || '' },
    }));
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error('Expo Push API returned ' + response.status);
    const tickets = Array.isArray(payload.data) ? payload.data : [payload.data];
    const receiptRows = tickets.map((ticket: Record<string, unknown>, index: number) => ({
      notification_id: record.id,
      user_id: record.recipient_uid,
      expo_push_token: tokens[index]?.expo_push_token || '',
      ticket_id: typeof ticket?.id === 'string' ? ticket.id : null,
      status: ticket?.status === 'ok' ? 'pending' : 'error',
      provider_message: String(ticket?.message || ''),
      provider_error: String((ticket?.details as Record<string,unknown> | undefined)?.error || ''),
    }));
    const { error: receiptError } = await supabase.from('push_receipts').insert(receiptRows);
    if (receiptError) console.error('Could not persist Expo push receipts:', receiptError.message);
    return Response.json({ sent: tickets.filter((t: Record<string,unknown>) => t?.status === 'ok').length });
  } catch (error) {
    console.error('deliver-push:', error);
    return Response.json({ error: 'Push delivery failed.' }, { status: 500 });
  }
});
