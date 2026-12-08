import { supabase, isSupabaseConfigured } from './supabase.ts';

export interface SupabasePayfastCheckout {
  actionUrl: string;
  fields: Record<string, string>;
  paymentId: string;
}

/** Requests a server-signed PayFast checkout from the Supabase Edge Function. */
export async function createSupabasePayfastCheckout(bookingId: string): Promise<SupabasePayfastCheckout> {
  if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sign in with your Supabase account before starting PayFast checkout.');
  const { data, error } = await supabase.functions.invoke('create-payfast-checkout', {
    body: { bookingId },
  });
  if (error) throw error;
  if (!data?.actionUrl || !data?.fields || !data?.paymentId) throw new Error('Supabase returned an incomplete PayFast checkout.');
  return data as SupabasePayfastCheckout;
}
