import { supabase, isSupabaseConfigured } from './supabase.ts';

/**
 * Links a currently signed-in legacy Firebase account to the currently
 * signed-in Supabase account. The Edge Function verifies both JWTs and only
 * accepts matching verified email addresses.
 */
export async function linkFirebaseAccountToSupabase(firebaseIdToken: string): Promise<string> {
  if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
  if (!firebaseIdToken.trim()) throw new Error('A Firebase sign-in session is required.');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sign in to Supabase before linking your existing account.');
  const { data, error } = await supabase.functions.invoke('link-firebase-account', {
    headers: { 'x-firebase-id-token': firebaseIdToken },
    body: {},
  });
  if (error) throw error;
  if (!data?.linked || !data?.supabaseUserId) throw new Error('Account linking was not confirmed.');
  return data.supabaseUserId as string;
}
