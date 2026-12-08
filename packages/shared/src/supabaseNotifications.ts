import { supabase, isSupabaseConfigured } from './supabase.ts';

export type DrixgoPushPlatform = 'ios' | 'android' | 'web' | 'unknown';

/**
 * Register or reassign an Expo push token for the currently authenticated user.
 * Uses the SECURITY DEFINER RPC so shared-device handoffs safely reassign the token.
 */
export async function registerSupabasePushToken(
  expoPushToken: string,
  platform: DrixgoPushPlatform = 'unknown',
  deviceId?: string
): Promise<void> {
  if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error('Sign in before registering push notifications.');
  const token = expoPushToken.trim();
  if (!token) throw new Error('Expo push token is required.');

  const { error } = await supabase.rpc('register_push_token', {
    p_expo_push_token: token,
    p_platform: platform,
    p_device_id: deviceId ?? null,
  });
  if (error) throw error;
}

export async function unregisterSupabasePushToken(expoPushToken: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const token = expoPushToken.trim();
  if (!token) return;
  const { error } = await supabase.rpc('unregister_push_token', {
    p_expo_push_token: token,
  });
  if (error) throw error;
}

export async function subscribeToSupabaseNotifications(
  onChange: (payload: {
    eventType: string;
    new: Record<string, unknown>;
    old: Record<string, unknown>;
  }) => void
): Promise<() => void> {
  if (!isSupabaseConfigured()) return () => {};
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return () => {};

  const channel = supabase
    .channel(`drixgo-notifications-${user.id}-${Math.random().toString(36).slice(2)}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: `recipient_uid=eq.${user.id}`,
      },
      (payload) => {
        onChange({
          eventType: payload.eventType,
          new: (payload.new ?? {}) as Record<string, unknown>,
          old: (payload.old ?? {}) as Record<string, unknown>,
        });
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
