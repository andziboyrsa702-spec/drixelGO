import { supabase, isSupabaseConfigured } from './supabase.ts';

export type DrixgoPushPlatform = 'ios' | 'android' | 'web' | 'unknown';

/**
 * Store an Expo push token against the authenticated Supabase account.
 * The push_tokens RLS policy restricts all writes to auth.uid().
 */
export async function registerSupabasePushToken(
  expoPushToken: string,
  platform: DrixgoPushPlatform = 'unknown',
  deviceId?: string
): Promise<void> {
  if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
  const token = expoPushToken.trim();
  if (!token.startsWith('ExpoPushToken[') && !token.startsWith('ExponentPushToken[')) {
    throw new Error('The Expo push token is invalid.');
  }
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error('Sign in before registering push notifications.');

  const { error } = await supabase.from('push_tokens').upsert({
    user_id: user.id,
    expo_push_token: token,
    platform,
    device_id: deviceId || null,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'expo_push_token' });
  if (error) throw error;
}

export async function unregisterSupabasePushToken(expoPushToken: string): Promise<void> {
  if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error('Sign in before unregistering push notifications.');

  const { error } = await supabase
    .from('push_tokens')
    .delete()
    .eq('user_id', user.id)
    .eq('expo_push_token', expoPushToken.trim());
  if (error) throw error;
}

/**
 * Subscribe to the signed-in user's notification inserts/updates.
 * The callback receives the raw Supabase row; map snake_case fields at the UI boundary.
 */
export async function subscribeToSupabaseNotifications(
  onChange: (payload: { eventType: string; new: Record<string, unknown>; old: Record<string, unknown> }) => void
) {
  if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error('Sign in before subscribing to notifications.');

  const channel = supabase
    .channel('drixgo-notifications-' + user.id)
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'notifications',
      filter: 'recipient_uid=eq.' + user.id,
    }, (payload) => onChange({
      eventType: payload.eventType,
      new: (payload.new || {}) as Record<string, unknown>,
      old: (payload.old || {}) as Record<string, unknown>,
    }))
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
