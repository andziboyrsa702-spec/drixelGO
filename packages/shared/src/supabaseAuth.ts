import { supabase, isSupabaseConfigured } from './supabase.ts';

function requireSupabaseConfiguration(): void {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase is not configured. Add the Supabase URL and publishable key to the app environment.');
  }
}

export async function supabaseSignUp(email: string, password: string, displayName: string, phone = '') {
  requireSupabaseConfiguration();
  const { data, error } = await supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: { data: { display_name: displayName.trim(), phone: phone.trim() } },
  });
  if (error) throw error;
  return data;
}

export async function supabaseSignIn(email: string, password: string) {
  requireSupabaseConfiguration();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw error;
  return data;
}

export async function supabaseSignOut(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function getSupabaseSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

export function onSupabaseAuthStateChange(
  callback: Parameters<typeof supabase.auth.onAuthStateChange>[0]
) {
  return supabase.auth.onAuthStateChange(callback);
}
