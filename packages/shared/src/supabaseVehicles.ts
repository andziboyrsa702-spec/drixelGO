import { supabase, isSupabaseConfigured } from './supabase.ts';

/**
 * Publish a driver's live position to their approved, online vehicle.
 * Authorization and ownership are enforced inside the database function.
 */
export async function updateSupabaseDriverLocation(params: {
  vehicleId: string;
  lat: number;
  lng: number;
  heading?: number;
}): Promise<void> {
  if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error('Sign in with your DrixGO account before sharing GPS.');

  const { error } = await supabase.rpc('update_driver_vehicle_location', {
    p_vehicle_id: params.vehicleId,
    p_lat: params.lat,
    p_lng: params.lng,
    p_heading: Math.max(0, Math.min(360, params.heading ?? 0)),
  });
  if (error) throw error;
}
