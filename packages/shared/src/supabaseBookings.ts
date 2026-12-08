import { supabase, isSupabaseConfigured } from './supabase.ts';

export interface SupabaseSeatRequestInput {
  bookingId: string;
  taxiId: string;
  passengerName: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  destinationAddress: string;
  destinationLat: number;
  destinationLng: number;
  seatsRequested: number;
  paymentMethod: 'cash' | 'card' | 'digital_wallet';
}

export interface SupabaseSeatRequestResult {
  booking: Record<string, unknown>;
  boarding_pin: string;
  expires_at_ms: number;
}

/**
 * Creates a seat request through the atomic database RPC. The vehicle row is
 * locked while availability is checked and reserved, preventing overbooking.
 */
export async function createSupabaseSeatRequest(
  input: SupabaseSeatRequestInput
): Promise<SupabaseSeatRequestResult> {
  if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error('Sign in before requesting a taxi seat.');

  const { data, error } = await supabase.rpc('create_taxi_seat_request', {
    p_booking_id: input.bookingId,
    p_taxi_id: input.taxiId,
    p_passenger_name: input.passengerName,
    p_pickup_address: input.pickupAddress,
    p_pickup_lat: input.pickupLat,
    p_pickup_lng: input.pickupLng,
    p_destination_address: input.destinationAddress,
    p_destination_lat: input.destinationLat,
    p_destination_lng: input.destinationLng,
    p_seats_requested: input.seatsRequested,
    p_payment_method: input.paymentMethod,
  });
  if (error) throw error;
  return data as SupabaseSeatRequestResult;
}
