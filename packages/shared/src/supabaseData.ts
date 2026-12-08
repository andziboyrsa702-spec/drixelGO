import { supabase, isSupabaseConfigured } from './supabase.ts';
import { getCachedLocalBoardingPin, hydrateLocalBoardingPins } from './supabaseBookings.ts';
import type {
  AuditLog,
  DriverDocument,
  IncidentReport,
  PaymentRecord,
  PlatformConfig,
  SeatBooking,
  TaxiRank,
  TaxiRoute,
  TaxiVehicle,
  UserNotification,
  UserProfile,
} from './types.ts';

type Row = Record<string, unknown>;

function ready(): void {
  if (!isSupabaseConfigured()) {
    throw new Error(
      'Supabase is not configured. Set EXPO_PUBLIC_SUPABASE_URL/PUBLISHABLE_KEY or VITE_SUPABASE_URL/PUBLISHABLE_KEY.'
    );
  }
}

function num(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : value == null ? fallback : String(value);
}

function bool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function normalizeProfileRow(row: Row): UserProfile {
  return {
    uid: str(row.id),
    displayName: str(row.display_name, 'DrixGO User'),
    email: str(row.email),
    phone: str(row.phone),
    role: (str(row.role, 'passenger') as UserProfile['role']),
    status: (str(row.account_status, 'active') as UserProfile['status']),
    rating: num(row.rating, 5),
    totalTrips: num(row.total_trips, 0),
    avatarUrl: str(row.avatar_url),
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function normalizeRouteRow(row: Row): TaxiRoute {
  return {
    id: str(row.id),
    code: str(row.code),
    name: str(row.name),
    originRankId: str(row.origin_rank_id),
    originName: str(row.origin_name),
    originLat: num(row.origin_lat, -26.2041),
    originLng: num(row.origin_lng, 28.0473),
    destinationName: str(row.destination_name),
    destinationLat: num(row.destination_lat, -26.15),
    destinationLng: num(row.destination_lng, 28.05),
    stops: Array.isArray(row.stops) ? row.stops.map((s) => String(s)) : [],
    baseFareZar: num(row.base_fare_zar, 0),
    estimatedDurationMin: num(row.estimated_duration_min, 0),
    distanceKm: num(row.distance_km, 0),
    active: bool(row.active, true),
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function normalizeRankRow(row: Row): TaxiRank {
  return {
    id: str(row.id),
    name: str(row.name),
    city: str(row.city),
    address: str(row.address),
    lat: num(row.lat, -26.2041),
    lng: num(row.lng, 28.0473),
    baysCount: num(row.bays_count, 0),
    active: bool(row.active, true),
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function normalizeVehicleRow(row: Row): TaxiVehicle {
  const photos =
    row.vehicle_photos && typeof row.vehicle_photos === 'object' && !Array.isArray(row.vehicle_photos)
      ? (row.vehicle_photos as TaxiVehicle['vehiclePhotos'])
      : {};
  return {
    id: str(row.id),
    driverUid: str(row.driver_uid),
    driverName: str(row.driver_name),
    driverAvatar: str(row.driver_avatar),
    driverRating: num(row.driver_rating, 5),
    operatorUid: row.operator_uid ? str(row.operator_uid) : undefined,
    operatorName: str(row.operator_name),
    registrationPlate: str(row.registration_plate),
    vehicleModel: str(row.vehicle_model),
    vehicleYear: num(row.vehicle_year, 0),
    capacity: num(row.capacity, 15),
    occupiedSeats: num(row.occupied_seats, 0),
    reservedSeats: num(row.reserved_seats, 0),
    availableSeats: num(row.available_seats, 0),
    occupancyStatus: (str(row.occupancy_status, 'empty') as TaxiVehicle['occupancyStatus']),
    isOnline: bool(row.is_online, false),
    acceptingRequests: bool(row.accepting_requests, false),
    verificationStatus: (str(row.verification_status, 'pending') as TaxiVehicle['verificationStatus']),
    routeId: str(row.route_id),
    routeName: str(row.route_name),
    destinationName: str(row.destination_name),
    fareZar: num(row.fare_zar, 0),
    lat: num(row.lat, -26.2041),
    lng: num(row.lng, 28.0473),
    heading: num(row.heading, 0),
    currentRankId: str(row.current_rank_id),
    vehiclePhotoUrl: str(row.vehicle_photo_url),
    vehiclePhotos: photos,
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function normalizeBookingRow(row: Row, explicitPin?: string): SeatBooking {
  const id = str(row.id);
  const expiresAtIso = typeof row.expires_at === 'string' ? row.expires_at : '';
  const expiresAtMs = expiresAtIso ? Date.parse(expiresAtIso) || 0 : 0;
  return {
    id,
    passengerUid: str(row.passenger_uid),
    passengerName: str(row.passenger_name),
    driverUid: str(row.driver_uid),
    taxiId: str(row.taxi_id),
    operatorUid: row.operator_uid ? str(row.operator_uid) : undefined,
    registrationPlate: str(row.registration_plate),
    routeId: str(row.route_id),
    routeName: str(row.route_name),
    pickupAddress: str(row.pickup_address),
    pickupLat: num(row.pickup_lat, 0),
    pickupLng: num(row.pickup_lng, 0),
    destinationAddress: str(row.destination_address),
    destinationLat: num(row.destination_lat, 0),
    destinationLng: num(row.destination_lng, 0),
    seatsRequested: num(row.seats_requested, 1),
    fareZar: num(row.fare_zar, 0),
    platformFeeZar: num(row.platform_fee_zar, 0),
    driverEarningsZar: num(row.driver_earnings_zar, 0),
    paymentMethod: (str(row.payment_method, 'cash') as SeatBooking['paymentMethod']),
    paymentStatus: (str(row.payment_status, 'pending') as SeatBooking['paymentStatus']),
    status: (str(row.status, 'requested') as SeatBooking['status']),
    boardingPin: explicitPin || getCachedLocalBoardingPin(id),
    boardingMethod: (str(row.boarding_method, 'pending') as SeatBooking['boardingMethod']),
    expiresAtMs,
    cancellationFeeZar: num(row.cancellation_fee_zar, 0),
    cancelReason: str(row.cancel_reason),
    passengerRating: num(row.passenger_rating, 0),
    driverRating: num(row.driver_rating, 0),
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function normalizeDriverDocumentRow(row: Row): DriverDocument {
  const licenceExpiry = str(row.licence_expiry);
  const licenceExpiryAt =
    /^\d{4}-\d{2}-\d{2}$/.test(licenceExpiry) ? `${licenceExpiry}T23:59:59+02:00` : null;
  const privatePaths = Array.isArray(row.private_document_paths)
    ? row.private_document_paths.map((p) => String(p)).filter(Boolean)
    : [];

  return {
    id: str(row.id),
    driverAge: row.driver_age != null ? num(row.driver_age) : undefined,
    driverUid: str(row.driver_uid),
    taxiId: str(row.taxi_id),
    licenceCode: str(row.licence_code),
    pdpNumber: str(row.pdp_number),
    operatingPermitRef: str(row.operating_permit_ref),
    associationName: str(row.association_name),
    licenceExpiry,
    licenceExpiryAt,
    privateDocumentPaths: privatePaths,
    reviewStatus: (str(row.review_status, 'pending') as DriverDocument['reviewStatus']),
    reviewNotes: str(row.review_notes),
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function normalizeNotificationRow(row: Row): UserNotification {
  return {
    id: str(row.id),
    recipientUid: str(row.recipient_uid),
    title: str(row.title),
    body: str(row.body),
    type: (str(row.type, 'system') as UserNotification['type']),
    read: bool(row.is_read, false),
    bookingId: str(row.booking_id),
    createdAt: (row.created_at as string | null) ?? null,
  };
}

export function normalizeIncidentRow(row: Row): IncidentReport {
  return {
    id: str(row.id),
    reporterUid: str(row.reporter_uid),
    reporterName: str(row.reporter_name),
    reporterRole: (str(row.reporter_role, 'passenger') as IncidentReport['reporterRole']),
    bookingId: str(row.booking_id),
    taxiId: str(row.taxi_id),
    category: (str(row.category, 'safety') as IncidentReport['category']),
    severity: (str(row.severity, 'medium') as IncidentReport['severity']),
    description: str(row.description),
    lat: num(row.lat, 0),
    lng: num(row.lng, 0),
    status: (str(row.status, 'open') as IncidentReport['status']),
    adminNotes: str(row.admin_notes),
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function normalizeAuditLogRow(row: Row): AuditLog {
  return {
    id: str(row.id),
    actorUid: str(row.actor_uid),
    actorEmail: str(row.actor_email),
    action: str(row.action),
    targetType: str(row.target_type),
    targetId: str(row.target_id),
    summary: str(row.summary),
    createdAt: (row.created_at as string | null) ?? null,
  };
}

export function normalizePlatformConfigRow(row: Row): PlatformConfig {
  return {
    id: str(row.id, 'default'),
    commissionPercent: num(row.commission_percent, 10),
    cancellationFeeAfterArrivalZar: num(row.cancellation_fee_after_arrival_zar, 5),
    requestExpirySeconds: num(row.request_expiry_seconds, 90),
    cashEnabled: bool(row.cash_enabled, true),
    cardEnabled: bool(row.card_enabled, true),
    digitalWalletEnabled: bool(row.digital_wallet_enabled, true),
    emergencyHotline: str(row.emergency_hotline, '0800-374-946'),
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

export function normalizePaymentRow(row: Row): PaymentRecord {
  return {
    id: str(row.id),
    provider: str(row.provider, 'payfast'),
    bookingId: str(row.booking_id),
    passengerUid: str(row.passenger_uid),
    amountZar: num(row.amount_zar, 0),
    status: (str(row.status, 'initiated') as PaymentRecord['status']),
    providerReference: str(row.provider_reference),
    createdAt: (row.created_at as string | null) ?? null,
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}

async function selectRawRows(table: string, configure?: (query: any) => any): Promise<Row[]> {
  ready();
  let query = supabase.from(table).select('*');
  if (configure) query = configure(query);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as Row[];
}

export async function getSupabaseProfile(userId: string): Promise<UserProfile | null> {
  const result = await selectRawRows('profiles', (q) => q.eq('id', userId).limit(1));
  return result[0] ? normalizeProfileRow(result[0]) : null;
}

export async function updateSupabaseProfile(
  userId: string,
  patch: Partial<Pick<UserProfile, 'displayName' | 'phone' | 'avatarUrl'>>
): Promise<void> {
  ready();
  const payload: Row = {};
  if (patch.displayName !== undefined) payload.display_name = patch.displayName.trim().slice(0, 80);
  if (patch.phone !== undefined) payload.phone = patch.phone.trim().slice(0, 24);
  if (patch.avatarUrl !== undefined) payload.avatar_url = patch.avatarUrl;
  const { error } = await supabase.from('profiles').update(payload).eq('id', userId);
  if (error) throw error;
}

export async function listSupabaseRoutes(activeOnly = true): Promise<TaxiRoute[]> {
  const rows = await selectRawRows('routes', (q) => {
    const next = q.order('name', { ascending: true }).limit(500);
    return activeOnly ? next.eq('active', true) : next;
  });
  return rows.map(normalizeRouteRow);
}

export async function listSupabaseRanks(activeOnly = true): Promise<TaxiRank[]> {
  const rows = await selectRawRows('ranks', (q) => {
    const next = q.order('name', { ascending: true }).limit(500);
    return activeOnly ? next.eq('active', true) : next;
  });
  return rows.map(normalizeRankRow);
}

export async function listSupabaseVehicles(
  options: { approvedOnly?: boolean; driverUid?: string; operatorUid?: string } = {}
): Promise<TaxiVehicle[]> {
  const rows = await selectRawRows('vehicles', (q) => {
    let next = q.order('updated_at', { ascending: false }).limit(500);
    if (options.approvedOnly) next = next.eq('verification_status', 'approved');
    if (options.driverUid) next = next.eq('driver_uid', options.driverUid);
    if (options.operatorUid) next = next.eq('operator_uid', options.operatorUid);
    return next;
  });
  return rows.map(normalizeVehicleRow);
}

export async function listSupabaseBookings(
  options: { passengerUid?: string; driverUid?: string; operatorUid?: string; limit?: number } = {}
): Promise<SeatBooking[]> {
  const rows = await selectRawRows('bookings', (q) => {
    let next = q.order('created_at', { ascending: false }).limit(options.limit ?? 100);
    if (options.passengerUid) next = next.eq('passenger_uid', options.passengerUid);
    if (options.driverUid) next = next.eq('driver_uid', options.driverUid);
    if (options.operatorUid) next = next.eq('operator_uid', options.operatorUid);
    return next;
  });
  if (options.passengerUid) {
    await hydrateLocalBoardingPins(rows.map((r) => str(r.id)));
  }
  return rows.map((r) => normalizeBookingRow(r));
}

export async function listSupabaseNotifications(userId: string, limitCount = 30): Promise<UserNotification[]> {
  const rows = await selectRawRows('notifications', (q) =>
    q.eq('recipient_uid', userId).order('created_at', { ascending: false }).limit(limitCount)
  );
  return rows.map(normalizeNotificationRow);
}

export async function listSupabaseDriverDocuments(driverUid?: string): Promise<DriverDocument[]> {
  const rows = await selectRawRows('driver_documents', (q) => {
    const next = q.order('created_at', { ascending: false }).limit(200);
    return driverUid ? next.eq('driver_uid', driverUid) : next;
  });
  return rows.map(normalizeDriverDocumentRow);
}

export async function listSupabaseIncidents(limitCount = 100): Promise<IncidentReport[]> {
  const rows = await selectRawRows('incidents', (q) =>
    q.order('created_at', { ascending: false }).limit(limitCount)
  );
  return rows.map(normalizeIncidentRow);
}

export async function listSupabaseUsers(limitCount = 100): Promise<UserProfile[]> {
  const rows = await selectRawRows('profiles', (q) =>
    q.order('created_at', { ascending: false }).limit(limitCount)
  );
  return rows.map(normalizeProfileRow);
}

export async function listSupabaseAuditLogs(limitCount = 100): Promise<AuditLog[]> {
  const rows = await selectRawRows('audit_logs', (q) =>
    q.order('created_at', { ascending: false }).limit(limitCount)
  );
  return rows.map(normalizeAuditLogRow);
}

export async function listSupabasePayments(limitCount = 100): Promise<PaymentRecord[]> {
  const rows = await selectRawRows('payments', (q) =>
    q.order('created_at', { ascending: false }).limit(limitCount)
  );
  return rows.map(normalizePaymentRow);
}

export async function getSupabasePlatformConfig(): Promise<PlatformConfig | null> {
  const rows = await selectRawRows('platform_config', (q) => q.eq('id', 'default').limit(1));
  return rows[0] ? normalizePlatformConfigRow(rows[0]) : null;
}

export function subscribeSupabaseTable(
  table: string,
  onChange: () => void,
  filter?: { column: string; value: string }
): () => void {
  if (!isSupabaseConfigured()) return () => {};
  const channelName = `drixgo-${table}-${Math.random().toString(36).slice(2)}`;
  let channel = supabase.channel(channelName);
  channel = channel.on(
    'postgres_changes',
    {
      event: '*',
      schema: 'public',
      table,
      ...(filter ? { filter: `${filter.column}=eq.${filter.value}` } : {}),
    },
    onChange
  );
  channel.subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}

export async function markSupabaseNotificationRead(notificationId: string): Promise<void> {
  ready();
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('id', notificationId);
  if (error) throw error;
}

export async function createSupabaseIncident(
  input: Omit<IncidentReport, 'id' | 'status' | 'adminNotes' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  ready();
  const { data, error } = await supabase.rpc('create_incident_report', {
    p_reporter_name: input.reporterName,
    p_reporter_role: input.reporterRole,
    p_booking_id: input.bookingId || null,
    p_taxi_id: input.taxiId || null,
    p_category: input.category,
    p_severity: input.severity,
    p_description: input.description,
    p_lat: input.lat,
    p_lng: input.lng,
  });
  if (error) throw error;
  return String(data ?? '');
}
