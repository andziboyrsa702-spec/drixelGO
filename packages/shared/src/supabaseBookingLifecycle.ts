import { supabase, isSupabaseConfigured } from './supabase.ts';

export type SupabaseBookingAction =
  | 'accept'
  | 'reject'
  | 'arrive'
  | 'board'
  | 'complete'
  | 'cancel'
  | 'cash_paid';

export interface SupabaseBookingTransitionResult {
  status: string;
  cancellation_fee_zar?: number;
  payment_status?: string;
  error?: string;
  attempts_remaining?: number;
}

export async function transitionSupabaseBooking(params: {
  bookingId: string;
  action: SupabaseBookingAction;
  reason?: string;
  boardingPin?: string;
}): Promise<SupabaseBookingTransitionResult> {
  if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error('Sign in before updating a booking.');

  const { data, error } = await supabase.rpc('transition_taxi_booking', {
    p_booking_id: params.bookingId,
    p_action: params.action,
    p_reason: params.reason ?? '',
    p_boarding_pin: params.boardingPin ?? '',
  });
  if (error) throw error;

  const result = (data ?? {}) as SupabaseBookingTransitionResult;
  if (result.error) {
    const suffix =
      typeof result.attempts_remaining === 'number'
        ? ` (${result.attempts_remaining} attempt${result.attempts_remaining === 1 ? '' : 's'} remaining)`
        : '';
    throw new Error(`${result.error}${suffix}`);
  }
  return result;
}
