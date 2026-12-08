import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

declare const process: { env?: Record<string, string | undefined> } | undefined;

function readEnv(key: string): string | undefined {
  try {
    if (typeof process !== 'undefined' && process?.env?.[key]) {
      return process.env[key];
    }
  } catch {
    // ignore in strict browser environments
  }
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
    if (metaEnv?.[key]) return metaEnv[key];
  } catch {
    // ignore in non-ESM environments
  }
  return undefined;
}

const isBrowserDom =
  typeof globalThis !== 'undefined' &&
  typeof (globalThis as { window?: unknown; document?: unknown }).window !== 'undefined' &&
  typeof (globalThis as { document?: unknown }).document !== 'undefined';

const supabaseUrl =
  readEnv('EXPO_PUBLIC_SUPABASE_URL') ||
  readEnv('VITE_SUPABASE_URL') ||
  'https://mqjaadtyxslvwyqkoqrs.supabase.co';

const supabasePublishableKey =
  readEnv('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY') ||
  readEnv('VITE_SUPABASE_PUBLISHABLE_KEY') ||
  '';

if (!supabaseUrl || !supabasePublishableKey) {
  console.warn(
    '[DrixGO] Supabase publishable key is not configured. Set EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY (mobile) or VITE_SUPABASE_PUBLISHABLE_KEY (web).'
  );
}

const browserStorage = isBrowserDom
  ? {
      getItem: (key: string) => Promise.resolve(globalThis.localStorage.getItem(key)),
      setItem: (key: string, value: string) => {
        globalThis.localStorage.setItem(key, value);
        return Promise.resolve();
      },
      removeItem: (key: string) => {
        globalThis.localStorage.removeItem(key);
        return Promise.resolve();
      },
    }
  : AsyncStorage;

/**
 * Shared Supabase client for Passenger, Driver, and Control applications.
 *
 * Uses only the client-safe publishable key. Authorization is enforced by
 * Supabase Auth and PostgreSQL Row Level Security; never use a service-role key here.
 */
export const supabase = createClient(
  supabaseUrl,
  supabasePublishableKey || 'missing-publishable-key',
  {
    auth: {
      storage: browserStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: isBrowserDom,
    },
  }
);

export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseUrl && supabasePublishableKey && supabasePublishableKey !== 'missing-publishable-key');
}

export function getSupabaseUrl(): string {
  return supabaseUrl;
}
