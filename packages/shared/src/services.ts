import { supabase, isSupabaseConfigured } from './supabase.ts';
import { createSupabaseSeatRequest } from './supabaseBookings.ts';
import { transitionSupabaseBooking } from './supabaseBookingLifecycle.ts';
import {
  createSupabaseIncident,
  getSupabaseProfile,
  markSupabaseNotificationRead,
  normalizeBookingRow,
  normalizeVehicleRow,
  updateSupabaseProfile,
} from './supabaseData.ts';
import { uploadSupabasePhoto } from './supabaseStorage.ts';
import { updateSupabaseDriverLocation } from './supabaseVehicles.ts';
import type {
  BoardingMethod,
  IncidentCategory,
  IncidentSeverity,
  PaymentMethod,
  PlatformConfig,
  SeatBooking,
  TaxiRank,
  TaxiRoute,
  TaxiVehicle,
  UserProfile,
  UserRole,
  VerificationStatus,
} from './types.ts';

function ensureConfigured(): void {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase is not configured. Add the Supabase URL and publishable key.');
  }
}

function makeBookingId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `bk_${Date.now().toString(36)}_${rand}`;
}

/**
 * Fetches the signed-in user's profile (created automatically by the Supabase auth.users trigger).
 * Never assigns or escalates roles client-side; role authorization is strictly enforced in PostgreSQL.
 */
export async function ensureUserProfile(params: {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  avatarUrl?: string;
}): Promise<UserProfile> {
  ensureConfigured();
  let profile = await getSupabaseProfile(params.uid);

  // Brief retry in case auth trigger commit is still propagating right after sign-up
  if (!profile) {
    await new Promise((r) => setTimeout(r, 350));
    profile = await getSupabaseProfile(params.uid);
  }
  if (!profile) {
    throw new Error('User profile was not found. Please sign out and sign in again.');
  }

  const patch: Partial<Pick<UserProfile, 'displayName' | 'phone' | 'avatarUrl'>> = {};
  if (
    params.displayName?.trim() &&
    (!profile.displayName || profile.displayName === 'DrixGO User')
  ) {
    patch.displayName = params.displayName.trim();
  }
  if (params.phone?.trim() && !profile.phone) {
    patch.phone = params.phone.trim();
  }
  if (params.avatarUrl?.trim() && !profile.avatarUrl) {
    patch.avatarUrl = params.avatarUrl.trim();
  }

  if (Object.keys(patch).length > 0) {
    await updateSupabaseProfile(params.uid, patch);
    const updated = await getSupabaseProfile(params.uid);
    if (updated) return updated;
  }

  return profile;
}

export async function updateUserPhoneAndName(
  uid: string,
  displayName: string,
  phone: string
): Promise<void> {
  await updateSupabaseProfile(uid, { displayName, phone });
}

export async function uploadUserAvatar(uid: string, localUri: string): Promise<string> {
  const publicUrl = await uploadSupabasePhoto(localUri, { kind: 'avatar' });
  await updateSupabaseProfile(uid, { avatarUrl: publicUrl });
  return publicUrl;
}

export async function uploadVehiclePhotoAndAttach(params: {
  driverUid: string;
  taxiId: string;
  localUri: string;
  photoKind?: 'front' | 'back' | 'interior' | 'plate';
}): Promise<string> {
  ensureConfigured();
  const kind = params.photoKind ?? 'front';
  const publicUrl = await uploadSupabasePhoto(params.localUri, {
    kind: 'vehicle',
    vehicleId: params.taxiId,
    photoKind: kind,
  });

  const { error } = await supabase.rpc('update_driver_vehicle_details', {
    p_vehicle_id: params.taxiId,
    p_vehicle_photo_url: publicUrl,
    p_photo_kind: kind,
  });
  if (error) throw error;
  return publicUrl;
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  await markSupabaseNotificationRead(notificationId);
}

/**
 * Atomic passenger seat reservation executed via PostgreSQL RPC create_taxi_seat_request.
 */
export async function requestTaxiSeat(params: {
  passengerUid: string;
  passengerName: string;
  taxiId: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  destinationAddress: string;
  destinationLat: number;
  destinationLng: number;
  seatsRequested: number;
  paymentMethod: PaymentMethod;
  config?: PlatformConfig;
}): Promise<SeatBooking> {
  const bookingId = makeBookingId();
  const result = await createSupabaseSeatRequest({
    bookingId,
    taxiId: params.taxiId,
    passengerName: params.passengerName,
    pickupAddress: params.pickupAddress,
    pickupLat: params.pickupLat,
    pickupLng: params.pickupLng,
    destinationAddress: params.destinationAddress,
    destinationLat: params.destinationLat,
    destinationLng: params.destinationLng,
    seatsRequested: params.seatsRequested,
    paymentMethod: params.paymentMethod,
  });

  const normalized = normalizeBookingRow(result.booking, result.boarding_pin);
  if (result.expires_at_ms && !normalized.expiresAtMs) {
    normalized.expiresAtMs = result.expires_at_ms;
  }
  return normalized;
}

export async function driverRespondToBooking(
  bookingId: string,
  accept: boolean,
  rejectReason = 'Driver declined request'
): Promise<void> {
  await transitionSupabaseBooking({
    bookingId,
    action: accept ? 'accept' : 'reject',
    reason: accept ? '' : rejectReason,
  });
}

export async function driverMarkArrived(
  bookingId: string,
  _passengerUid?: string,
  _plate?: string
): Promise<void> {
  await transitionSupabaseBooking({
    bookingId,
    action: 'arrive',
  });
}

export async function confirmPassengerBoardingAndStartTrip(params: {
  bookingId: string;
  method: BoardingMethod;
  enteredPin?: string;
}): Promise<void> {
  await transitionSupabaseBooking({
    bookingId: params.bookingId,
    action: 'board',
    boardingPin: params.enteredPin ?? '',
  });
}

export async function completeTripAndReleaseSeat(bookingId: string): Promise<void> {
  await transitionSupabaseBooking({
    bookingId,
    action: 'complete',
  });
}

export async function cancelBookingByPassenger(
  booking: SeatBooking,
  reason: string,
  _config?: PlatformConfig
): Promise<void> {
  await transitionSupabaseBooking({
    bookingId: booking.id,
    action: 'cancel',
    reason,
  });
}

/**
 * Pending booking expiry is enforced server-side by the scheduled expire_stale_taxi_bookings()
 * worker and also validated atomically if a driver attempts to accept an expired booking.
 */
export async function expirePendingBooking(_bookingId: string): Promise<void> {
  // Server-authoritative expiry: clients are prohibited from forcing expiry directly.
}

export async function confirmCashPaymentReceived(bookingId: string): Promise<void> {
  await transitionSupabaseBooking({
    bookingId,
    action: 'cash_paid',
  });
}

export async function rateBookingParticipant(
  bookingId: string,
  field: 'driverRating' | 'passengerRating',
  stars: number
): Promise<void> {
  ensureConfigured();
  const { error } = await supabase.rpc('rate_booking_participant', {
    p_booking_id: bookingId,
    p_field: field === 'driverRating' ? 'driver_rating' : 'passenger_rating',
    p_stars: Math.max(1, Math.min(5, Math.round(stars))),
  });
  if (error) throw error;
}

export async function updateTaxiOccupancyAtomic(
  taxiId: string,
  updater: (taxi: TaxiVehicle) => {
    capacity?: number;
    occupiedSeats?: number;
    isOnline?: boolean;
    acceptingRequests?: boolean;
  }
): Promise<void> {
  ensureConfigured();
  const { data, error: fetchError } = await supabase
    .from('vehicles')
    .select('*')
    .eq('id', taxiId)
    .maybeSingle();
  if (fetchError) throw fetchError;
  if (!data) throw new Error('Vehicle not found.');

  const taxi = normalizeVehicleRow(data as Record<string, unknown>);
  const patch = updater(taxi);

  const { error } = await supabase.rpc('update_driver_vehicle_occupancy', {
    p_vehicle_id: taxiId,
    p_capacity: patch.capacity ?? null,
    p_occupied_seats: patch.occupiedSeats ?? null,
    p_is_online: patch.isOnline ?? null,
    p_accepting_requests: patch.acceptingRequests ?? null,
  });
  if (error) throw error;
}

export async function applyQueuedTaxiSeatChange(
  taxiId: string,
  eventId: string,
  delta: 1 | -1
): Promise<void> {
  ensureConfigured();
  const { error } = await supabase.rpc('apply_driver_seat_event', {
    p_vehicle_id: taxiId,
    p_event_id: eventId,
    p_delta: delta,
  });
  if (error) throw error;
}

export async function updateTaxiLocationAndRoute(
  taxiId: string,
  updates: Partial<{
    lat: number;
    lng: number;
    heading: number;
    routeId: string;
    routeName: string;
    destinationName: string;
    fareZar: number;
    currentRankId: string;
  }>
): Promise<void> {
  ensureConfigured();
  const hasRouteFields =
    updates.routeId !== undefined ||
    updates.routeName !== undefined ||
    updates.destinationName !== undefined ||
    updates.fareZar !== undefined ||
    updates.currentRankId !== undefined;

  if (!hasRouteFields && updates.lat !== undefined && updates.lng !== undefined) {
    await updateSupabaseDriverLocation({
      vehicleId: taxiId,
      lat: updates.lat,
      lng: updates.lng,
      heading: updates.heading ?? 0,
    });
    return;
  }

  const { error } = await supabase.rpc('update_driver_vehicle_details', {
    p_vehicle_id: taxiId,
    p_route_id: updates.routeId ?? null,
    p_route_name: updates.routeName ?? null,
    p_destination_name: updates.destinationName ?? null,
    p_fare_zar: updates.fareZar ?? null,
    p_current_rank_id: updates.currentRankId ?? null,
    p_lat: updates.lat ?? null,
    p_lng: updates.lng ?? null,
    p_heading: updates.heading ?? null,
  });
  if (error) throw error;
}

export async function registerDriverVehicleAndDocsWithIds(params: {
  driverUid: string;
  driverName: string;
  driverAge: number;
  registrationPlate: string;
  vehicleModel: string;
  vehicleYear: number;
  capacity: number;
  route?: TaxiRoute | null;
  customRouteName?: string;
  customDestinationName?: string;
  customFareZar?: number;
  lat: number;
  lng: number;
  licenceCode: string;
  pdpNumber: string;
  operatingPermitRef: string;
  associationName: string;
  licenceExpiry: string;
}): Promise<{ taxiId: string; documentId: string }> {
  ensureConfigured();
  const { data, error } = await supabase.rpc('register_driver_vehicle_and_docs', {
    p_registration_plate: params.registrationPlate,
    p_vehicle_model: params.vehicleModel,
    p_vehicle_year: params.vehicleYear,
    p_capacity: params.capacity,
    p_route_id: params.route?.id ?? null,
    p_route_name: params.route?.name ?? params.customRouteName ?? 'Live GPS Route',
    p_destination_name: params.route?.destinationName ?? params.customDestinationName ?? 'Local Route',
    p_fare_zar: params.route?.baseFareZar ?? params.customFareZar ?? 20,
    p_lat: params.lat,
    p_lng: params.lng,
    p_driver_age: params.driverAge,
    p_licence_code: params.licenceCode,
    p_pdp_number: params.pdpNumber,
    p_operating_permit_ref: params.operatingPermitRef,
    p_association_name: params.associationName,
    p_licence_expiry: params.licenceExpiry,
  });
  if (error) throw error;
  const result = (data ?? {}) as { taxi_id?: string; document_id?: string };
  if (!result.taxi_id || !result.document_id) {
    throw new Error('Vehicle registration did not return identifiers.');
  }
  return { taxiId: result.taxi_id, documentId: result.document_id };
}

export async function registerDriverVehicleAndDocs(params: {
  driverUid: string;
  driverName: string;
  driverAge: number;
  registrationPlate: string;
  vehicleModel: string;
  vehicleYear: number;
  capacity: number;
  route?: TaxiRoute | null;
  customRouteName?: string;
  customDestinationName?: string;
  customFareZar?: number;
  lat: number;
  lng: number;
  licenceCode: string;
  pdpNumber: string;
  operatingPermitRef: string;
  associationName: string;
  licenceExpiry: string;
  isAdminAutoApprove?: boolean;
}): Promise<string> {
  const { taxiId } = await registerDriverVehicleAndDocsWithIds(params);
  return taxiId;
}

export async function reportIncidentOrSos(params: {
  reporterUid: string;
  reporterName: string;
  reporterRole: 'passenger' | 'driver';
  bookingId?: string;
  taxiId?: string;
  category: IncidentCategory;
  severity: IncidentSeverity;
  description: string;
  lat: number;
  lng: number;
}): Promise<string> {
  return createSupabaseIncident({
    reporterUid: params.reporterUid,
    reporterName: params.reporterName,
    reporterRole: params.reporterRole,
    bookingId: params.bookingId ?? '',
    taxiId: params.taxiId ?? '',
    category: params.category,
    severity: params.severity,
    description: params.description,
    lat: params.lat,
    lng: params.lng,
  });
}

// ============================================================================
// TRUSTED ADMIN OPERATIONS (enforced via PostgreSQL is_admin() SECURITY DEFINER RPCs)
// ============================================================================

export async function adminMigrateSeatReservations(
  _actorUid?: string,
  _actorEmail?: string
): Promise<number> {
  ensureConfigured();
  const { data, error } = await supabase.rpc('admin_recalculate_seat_holds');
  if (error) throw error;
  return Number(data ?? 0);
}

export async function adminUpdateTaxiVerification(
  taxiId: string,
  verificationStatus: VerificationStatus,
  _actorUid?: string,
  _actorEmail?: string
): Promise<void> {
  ensureConfigured();
  const { error } = await supabase.rpc('admin_update_taxi_verification', {
    p_taxi_id: taxiId,
    p_verification_status: verificationStatus,
  });
  if (error) throw error;
}

export async function adminReviewDriverDocument(
  docId: string,
  reviewStatus: 'pending' | 'verified' | 'rejected',
  reviewNotes: string,
  _actorUid?: string,
  _actorEmail?: string
): Promise<void> {
  ensureConfigured();
  const { error } = await supabase.rpc('admin_review_driver_document', {
    p_doc_id: docId,
    p_review_status: reviewStatus,
    p_review_notes: reviewNotes,
  });
  if (error) throw error;
}

export async function adminSaveRoute(
  route: Omit<TaxiRoute, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  _actorUid?: string,
  _actorEmail?: string
): Promise<void> {
  ensureConfigured();
  const { error } = await supabase.rpc('admin_save_route', {
    p_id: route.id ?? null,
    p_code: route.code,
    p_name: route.name,
    p_origin_rank_id: route.originRankId || null,
    p_origin_name: route.originName,
    p_origin_lat: route.originLat,
    p_origin_lng: route.originLng,
    p_destination_name: route.destinationName,
    p_destination_lat: route.destinationLat,
    p_destination_lng: route.destinationLng,
    p_stops: route.stops ?? [],
    p_base_fare_zar: route.baseFareZar,
    p_estimated_duration_min: route.estimatedDurationMin,
    p_distance_km: route.distanceKm,
    p_active: route.active,
  });
  if (error) throw error;
}

export async function adminSaveRank(
  rank: Omit<TaxiRank, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  _actorUid?: string,
  _actorEmail?: string
): Promise<void> {
  ensureConfigured();
  const { error } = await supabase.rpc('admin_save_rank', {
    p_id: rank.id ?? null,
    p_name: rank.name,
    p_city: rank.city,
    p_address: rank.address,
    p_lat: rank.lat,
    p_lng: rank.lng,
    p_bays_count: rank.baysCount,
    p_active: rank.active,
  });
  if (error) throw error;
}

export async function adminAssignTaxiToOperator(
  taxiId: string,
  operatorUid: string | null,
  _actorUid?: string,
  _actorEmail?: string
): Promise<void> {
  ensureConfigured();
  const { error } = await supabase.rpc('admin_assign_taxi_to_operator', {
    p_taxi_id: taxiId,
    p_operator_uid: operatorUid || null,
  });
  if (error) throw error;
}

export async function adminUpdateUserStatusOrRole(
  targetUid: string,
  updates: { status?: 'active' | 'suspended'; role?: UserRole },
  _actorUid?: string,
  _actorEmail?: string
): Promise<void> {
  ensureConfigured();
  const { error } = await supabase.rpc('admin_update_user_status_or_role', {
    p_target_uid: targetUid,
    p_status: updates.status ?? null,
    p_role: updates.role ?? null,
  });
  if (error) throw error;
}

export async function adminUpdateIncident(
  incidentId: string,
  status: 'open' | 'investigating' | 'resolved',
  adminNotes: string,
  _actorUid?: string,
  _actorEmail?: string
): Promise<void> {
  ensureConfigured();
  const { error } = await supabase.rpc('admin_update_incident', {
    p_incident_id: incidentId,
    p_status: status,
    p_admin_notes: adminNotes,
  });
  if (error) throw error;
}

export async function adminSavePlatformConfig(
  config: Omit<PlatformConfig, 'updatedAt'>,
  _actorUid?: string,
  _actorEmail?: string
): Promise<void> {
  ensureConfigured();
  const { error } = await supabase.rpc('admin_save_platform_config', {
    p_commission_percent: config.commissionPercent,
    p_cancellation_fee_after_arrival_zar: config.cancellationFeeAfterArrivalZar,
    p_request_expiry_seconds: config.requestExpirySeconds,
    p_cash_enabled: config.cashEnabled,
    p_card_enabled: config.cardEnabled,
    p_digital_wallet_enabled: config.digitalWalletEnabled,
    p_emergency_hotline: config.emergencyHotline,
  });
  if (error) throw error;
}

export async function adminDeleteTaxi(
  taxiId: string,
  _actorUid?: string,
  _actorEmail?: string
): Promise<void> {
  ensureConfigured();
  const { error } = await supabase.rpc('admin_delete_taxi', {
    p_taxi_id: taxiId,
  });
  if (error) throw error;
}

export async function adminDeleteRoute(
  routeId: string,
  _actorUid?: string,
  _actorEmail?: string
): Promise<void> {
  ensureConfigured();
  const { error } = await supabase.rpc('admin_delete_route', {
    p_route_id: routeId,
  });
  if (error) throw error;
}

export async function adminDeleteRank(
  rankId: string,
  _actorUid?: string,
  _actorEmail?: string
): Promise<void> {
  ensureConfigured();
  const { error } = await supabase.rpc('admin_delete_rank', {
    p_rank_id: rankId,
  });
  if (error) throw error;
}
