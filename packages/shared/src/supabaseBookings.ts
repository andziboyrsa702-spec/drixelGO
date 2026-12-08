import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase, isSupabaseConfigured } from './supabase.ts';

const PIN_CACHE_PREFIX = 'drixgo.boardingPin.';
const memoryPins = new Map<string, string>();

const isBrowserDom =
  typeof globalThis !== 'undefined' &&
  typeof (globalThis as { window?: unknown; document?: unknown }).window !== 'undefined' &&
  typeof (globalThis as { document?: unknown }).document !== 'undefined';

export async function cacheLocalBoardingPin(bookingId: string, pin: string): Promise<void> {
  if (!bookingId || !pin) return;
  memoryPins.set(bookingId, pin);
  try {
    if (isBrowserDom) {
      globalThis.localStorage.setItem(`${PIN_CACHE_PREFIX}${bookingId}`, pin);
    } else {
      await AsyncStorage.setItem(`${PIN_CACHE_PREFIX}${bookingId}`, pin);
    }
  } catch {
    // Non-fatal: in-memory pin cache still holds the PIN for the active session
  }
}

export function getCachedLocalBoardingPin(bookingId: string): string {
  if (!bookingId) return '';
  const fromMem = memoryPins.get(bookingId);
  if (fromMem) return fromMem;
  if (isBrowserDom) {
    try {
      const fromStorage = globalThis.localStorage.getItem(`${PIN_CACHE_PREFIX}${bookingId}`);
      if (fromStorage) {
        memoryPins.set(bookingId, fromStorage);
        return fromStorage;
      }
    } catch {
      // ignore
    }
  }
  return '';
}

export async function hydrateLocalBoardingPins(bookingIds: string[]): Promise<void> {
  if (isBrowserDom || bookingIds.length === 0) return;
  const missing = bookingIds.filter((id) => !memoryPins.has(id));
  if (missing.length === 0) return;
  try {
    const entries = await AsyncStorage.multiGet(missing.map((id) => `${PIN_CACHE_PREFIX}${id}`));
    for (const [key, value] of entries) {
      if (value) {
        const id = key.slice(PIN_CACHE_PREFIX.length);
        memoryPins.set(id, value);
      }
    }
  } catch {
    // ignore
  }
}

export async function clearLocalBoardingPin(bookingId: string): Promise<void> {
  memoryPins.delete(bookingId);
  try {
    if (isBrowserDom) {
      globalThis.localStorage.removeItem(`${PIN_CACHE_PREFIX}${bookingId}`);
    } else {
      await AsyncStorage.removeItem(`${PIN_CACHE_PREFIX}${bookingId}`);
    }
  } catch {
    // ignore
  }
}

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

export async function createSupabaseSeatRequest(
  input: SupabaseSeatRequestInput
): Promise<SupabaseSeatRequestResult> {
  if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error('Sign in before booking a seat.');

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

  const result = data as SupabaseSeatRequestResult;
  if (result?.boarding_pin) {
    await cacheLocalBoardingPin(input.bookingId, result.boarding_pin);
  }
  return result;
}
