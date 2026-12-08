import { supabase, isSupabaseConfigured } from './supabase.ts';
import type {
  AuditLog,
  DriverDocument,
  IncidentReport,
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
  if (!isSupabaseConfigured()) throw new Error('Supabase is not configured. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY.');
}

function camelKey(key: string): string {
  return key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

function toAppShape<T>(row: Row): T {
  const result: Row = {};
  for (const [key, value] of Object.entries(row)) {
    result[camelKey(key)] = value;
  }
  return result as T;
}

function rows<T>(data: Row[] | null): T[] {
  return (data ?? []).map((row) => toAppShape<T>(row));
}

async function selectRows<T>(table: string, configure?: (query: any) => any): Promise<T[]> {
  ready();
  let query = supabase.from(table).select('*');
  if (configure) query = configure(query);
  const { data, error } = await query;
  if (error) throw error;
  return rows<T>(data as Row[] | null, table);
}

export async function getSupabaseProfile(userId: string): Promise<UserProfile | null> {
  const result = await selectRows<UserProfile>('profiles', (q) => q.eq('id', userId).limit(1));
  return result[0] ?? null;
}

export async function updateSupabaseProfile(userId: string, patch: Partial<Pick<UserProfile, 'displayName' | 'phone' | 'avatarUrl'>>): Promise<void> {
  ready();
  const payload: Row = {};
  if (patch.displayName !== undefined) payload.display_name = patch.displayName.trim().slice(0, 80);
  if (patch.phone !== undefined) payload.phone = patch.phone.trim().slice(0, 24);
  if (patch.avatarUrl !== undefined) payload.avatar_url = patch.avatarUrl;
  const { error } = await supabase.from('profiles').update(payload).eq('id', userId);
  if (error) throw error;
}

export async function listSupabaseRoutes(activeOnly = true): Promise<TaxiRoute[]> {
  return selectRows<TaxiRoute>('routes', (q) => {
    const next = q.order('name', { ascending: true }).limit(500);
    return activeOnly ? next.eq('active', true) : next;
  });
}

export async function listSupabaseRanks(activeOnly = true): Promise<TaxiRank[]> {
  return selectRows<TaxiRank>('ranks', (q) => {
    const next = q.order('name', { ascending: true }).limit(500);
    return activeOnly ? next.eq('active', true) : next;
  });
}

export async function listSupabaseVehicles(options: { approvedOnly?: boolean; driverUid?: string } = {}): Promise<TaxiVehicle[]> {
  return selectRows<TaxiVehicle>('vehicles', (q) => {
    let next = q.order('updated_at', { ascending: false }).limit(500);
    if (options.approvedOnly) next = next.eq('verification_status', 'approved');
    if (options.driverUid) next = next.eq('driver_uid', options.driverUid);
    return next;
  });
}

export async function listSupabaseBookings(options: { passengerUid?: string; driverUid?: string; limit?: number } = {}): Promise<SeatBooking[]> {
  return selectRows<SeatBooking>('bookings', (q) => {
    let next = q.order('created_at', { ascending: false }).limit(options.limit ?? 100);
    if (options.passengerUid) next = next.eq('passenger_uid', options.passengerUid);
    if (options.driverUid) next = next.eq('driver_uid', options.driverUid);
    return next;
  });
}

export async function listSupabaseNotifications(userId: string, limitCount = 30): Promise<UserNotification[]> {
  return selectRows<UserNotification>('notifications', (q) => q.eq('recipient_uid', userId).order('created_at', { ascending: false }).limit(limitCount));
}

export async function listSupabaseDriverDocuments(driverUid?: string): Promise<DriverDocument[]> {
  return selectRows<DriverDocument>('driver_documents', (q) => {
    const next = q.order('created_at', { ascending: false }).limit(200);
    return driverUid ? next.eq('driver_uid', driverUid) : next;
  });
}

export async function listSupabaseIncidents(limitCount = 100): Promise<IncidentReport[]> {
  return selectRows<IncidentReport>('incidents', (q) => q.order('created_at', { ascending: false }).limit(limitCount));
}

export async function listSupabaseUsers(limitCount = 100): Promise<UserProfile[]> {
  return selectRows<UserProfile>('profiles', (q) => q.order('created_at', { ascending: false }).limit(limitCount));
}

export async function listSupabaseAuditLogs(limitCount = 100): Promise<AuditLog[]> {
  return selectRows<AuditLog>('audit_logs', (q) => q.order('created_at', { ascending: false }).limit(limitCount));
}

export async function getSupabasePlatformConfig(): Promise<PlatformConfig | null> {
  const result = await selectRows<PlatformConfig>('platform_config', (q) => q.eq('id', 'default').limit(1));
  return result[0] ?? null;
}

export function subscribeSupabaseTable(
  table: string,
  onChange: () => void,
  filter?: { column: string; value: string }
): () => void {
  ready();
  const channelName = 'drixgo-' + table + '-' + Math.random().toString(36).slice(2);
  let channel = supabase.channel(channelName);
  channel = channel.on('postgres_changes', {
    event: '*',
    schema: 'public',
    table,
    ...(filter ? { filter: filter.column + '=eq.' + filter.value } : {}),
  }, onChange);
  channel.subscribe();
  return () => { void supabase.removeChannel(channel); };
}

export async function markSupabaseNotificationRead(notificationId: string): Promise<void> {
  ready();
  const { error } = await supabase.from('notifications').update({ is_read: true }).eq('id', notificationId);
  if (error) throw error;
}

export async function createSupabaseIncident(input: Omit<IncidentReport, 'createdAt' | 'updatedAt'>): Promise<void> {
  ready();
  const { error } = await supabase.from('incidents').insert({
    id: input.id,
    reporter_uid: input.reporterUid,
    reporter_name: input.reporterName,
    reporter_role: input.reporterRole,
    booking_id: input.bookingId || null,
    taxi_id: input.taxiId || null,
    category: input.category,
    severity: input.severity,
    description: input.description,
    lat: input.lat,
    lng: input.lng,
    status: input.status,
    admin_notes: input.adminNotes,
  });
  if (error) throw error;
}
