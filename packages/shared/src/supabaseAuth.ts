import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from './supabase.ts';
import type { DrixAuthUser } from './types.ts';

function requireSupabaseConfiguration(): void {
  if (!isSupabaseConfigured()) {
    throw new Error(
      'Supabase is not configured. Add EXPO_PUBLIC_SUPABASE_URL/PUBLISHABLE_KEY or VITE_SUPABASE_URL/PUBLISHABLE_KEY.'
    );
  }
}

export function toDrixAuthUser(user: User | null | undefined): DrixAuthUser | null {
  if (!user) return null;
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const displayName =
    (typeof meta.display_name === 'string' && meta.display_name.trim()) ||
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    null;
  const phone =
    (typeof user.phone === 'string' && user.phone.trim()) ||
    (typeof meta.phone === 'string' && meta.phone.trim()) ||
    null;

  return {
    uid: user.id,
    email: user.email ?? null,
    displayName,
    phone,
    emailVerified: Boolean(user.email_confirmed_at || user.confirmed_at),
  };
}

export async function supabaseSignUp(
  email: string,
  password: string,
  displayName: string,
  phone = '',
  emailRedirectTo?: string
) {
  requireSupabaseConfiguration();
  const { data, error } = await supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      data: {
        display_name: displayName.trim(),
        phone: phone.trim(),
      },
      ...(emailRedirectTo ? { emailRedirectTo } : {}),
    },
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

export async function supabaseSignInWithGoogle(redirectTo?: string) {
  requireSupabaseConfiguration();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: redirectTo ? { redirectTo } : undefined,
  });
  if (error) throw error;
  return data;
}

export async function supabaseResendVerification(email: string, emailRedirectTo?: string): Promise<void> {
  requireSupabaseConfiguration();
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: email.trim().toLowerCase(),
    options: emailRedirectTo ? { emailRedirectTo } : undefined,
  });
  if (error) throw error;
}

export async function supabaseResetPassword(email: string, redirectTo?: string): Promise<void> {
  requireSupabaseConfiguration();
  const { error } = await supabase.auth.resetPasswordForEmail(
    email.trim().toLowerCase(),
    redirectTo ? { redirectTo } : undefined
  );
  if (error) throw error;
}

export async function supabaseUpdatePassword(newPassword: string): Promise<void> {
  requireSupabaseConfiguration();
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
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

export async function getSupabaseUser(): Promise<DrixAuthUser | null> {
  const { data, error } = await supabase.auth.getUser();
  if (error) return null;
  return toDrixAuthUser(data.user);
}

export async function supabaseRefreshUser(): Promise<DrixAuthUser | null> {
  const { data: sessionData } = await supabase.auth.refreshSession();
  if (sessionData.user) {
    return toDrixAuthUser(sessionData.user);
  }
  return getSupabaseUser();
}

export function onSupabaseAuthStateChange(
  callback: (event: AuthChangeEvent, session: Session | null) => void | Promise<void>
) {
  return supabase.auth.onAuthStateChange((event, session) => {
    void callback(event, session);
  });
}
