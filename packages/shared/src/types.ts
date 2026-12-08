export type DrixTimestamp =
  | string
  | Date
  | { toDate: () => Date; toMillis?: () => number }
  | null
  | undefined;

export interface DrixAuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  phone: string | null;
  emailVerified: boolean;
}

export type UserRole = 'passenger' | 'driver' | 'operator' | 'admin';
export type AccountStatus = 'active' | 'suspended';
export type OccupancyStatus = 'empty' | 'few_seats' | 'almost_full' | 'full';
export type VerificationStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type PaymentMethod = 'cash' | 'card' | 'digital_wallet';
export type PaymentStatus = 'pending' | 'paid' | 'refunded';
export type BookingStatus =
  | 'requested'
  | 'accepted'
  | 'arrived'
  | 'boarded'
  | 'in_progress'
  | 'completed'
  | 'rejected'
  | 'cancelled'
  | 'expired';
export type BoardingMethod = 'pending' | 'driver_confirmed' | 'pin_verified';
export type IncidentCategory =
  | 'sos_emergency'
  | 'safety'
  | 'overcharging'
  | 'lost_item'
  | 'vehicle_issue'
  | 'support';
export type IncidentSeverity = 'low' | 'medium' | 'high' | 'critical';
export type IncidentStatus = 'open' | 'investigating' | 'resolved';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  phone: string;
  role: UserRole;
  status: AccountStatus;
  rating: number;
  totalTrips: number;
  avatarUrl: string;
  createdAt?: DrixTimestamp;
  updatedAt?: DrixTimestamp;
}

export interface TaxiRoute {
  id: string;
  code: string;
  name: string;
  originRankId: string;
  originName: string;
  originLat: number;
  originLng: number;
  destinationName: string;
  destinationLat: number;
  destinationLng: number;
  stops: string[];
  baseFareZar: number;
  estimatedDurationMin: number;
  distanceKm: number;
  active: boolean;
  createdAt?: DrixTimestamp;
  updatedAt?: DrixTimestamp;
}

export interface TaxiRank {
  id: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  baysCount: number;
  active: boolean;
  createdAt?: DrixTimestamp;
  updatedAt?: DrixTimestamp;
}

export interface TaxiVehicle {
  id: string;
  driverUid: string;
  driverName: string;
  driverAvatar: string;
  driverRating: number;
  registrationPlate: string;
  vehicleModel: string;
  vehiclePhotoUrl?: string;
  vehiclePhotos?: Partial<Record<'front' | 'back' | 'interior' | 'plate', string>>;
  operatorUid?: string;
  operatorName?: string;
  vehicleYear: number;
  capacity: number;
  occupiedSeats: number;
  reservedSeats?: number;
  availableSeats: number;
  occupancyStatus: OccupancyStatus;
  isOnline: boolean;
  acceptingRequests: boolean;
  verificationStatus: VerificationStatus;
  routeId: string;
  routeName: string;
  destinationName: string;
  fareZar: number;
  lat: number;
  lng: number;
  heading: number;
  currentRankId: string;
  createdAt?: DrixTimestamp;
  updatedAt?: DrixTimestamp;
}

export interface DriverDocument {
  id: string;
  /** Private age declaration, reviewed against identity documents by Control. */
  driverAge?: number;
  driverUid: string;
  taxiId: string;
  licenceCode: string;
  pdpNumber: string;
  operatingPermitRef: string;
  associationName: string;
  licenceExpiry: string;
  /** Server-enforced expiry instant for the submitted licence (end of the South African expiry day). */
  licenceExpiryAt?: DrixTimestamp;
  privateDocumentPaths?: string[];
  reviewStatus: 'pending' | 'verified' | 'rejected';
  reviewNotes: string;
  createdAt?: DrixTimestamp;
  updatedAt?: DrixTimestamp;
}

export interface SeatBooking {
  id: string;
  passengerUid: string;
  passengerName: string;
  driverUid: string;
  taxiId: string;
  operatorUid?: string;
  registrationPlate: string;
  routeId: string;
  routeName: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  destinationAddress: string;
  destinationLat: number;
  destinationLng: number;
  seatsRequested: number;
  fareZar: number;
  platformFeeZar: number;
  driverEarningsZar: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  status: BookingStatus;
  boardingPin: string;
  boardingMethod: BoardingMethod;
  expiresAtMs: number;
  cancellationFeeZar: number;
  cancelReason: string;
  passengerRating: number;
  driverRating: number;
  createdAt?: DrixTimestamp;
  updatedAt?: DrixTimestamp;
}

export interface PaymentRecord {
  id: string;
  provider: string;
  bookingId: string;
  passengerUid: string;
  amountZar: number;
  status: 'initiated' | 'pending' | 'paid' | 'failed' | 'refunded';
  providerReference: string;
  createdAt?: DrixTimestamp;
  updatedAt?: DrixTimestamp;
}

export interface IncidentReport {
  id: string;
  reporterUid: string;
  reporterName: string;
  reporterRole: 'passenger' | 'driver';
  bookingId: string;
  taxiId: string;
  category: IncidentCategory;
  severity: IncidentSeverity;
  description: string;
  lat: number;
  lng: number;
  status: IncidentStatus;
  adminNotes: string;
  createdAt?: DrixTimestamp;
  updatedAt?: DrixTimestamp;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt?: DrixTimestamp;
}

export interface PlatformConfig {
  id: string;
  commissionPercent: number;
  cancellationFeeAfterArrivalZar: number;
  requestExpirySeconds: number;
  cashEnabled: boolean;
  cardEnabled: boolean;
  digitalWalletEnabled: boolean;
  emergencyHotline: string;
  updatedAt?: DrixTimestamp;
}

export interface UserNotification {
  id: string;
  recipientUid: string;
  title: string;
  body: string;
  type: 'booking' | 'boarding' | 'system' | 'safety' | 'payout';
  read: boolean;
  bookingId: string;
  createdAt?: DrixTimestamp;
}

export const DEFAULT_PLATFORM_CONFIG: PlatformConfig = {
  id: 'default',
  commissionPercent: 10,
  cancellationFeeAfterArrivalZar: 5,
  requestExpirySeconds: 90,
  cashEnabled: true,
  cardEnabled: true,
  digitalWalletEnabled: true,
  emergencyHotline: '0800-374-946',
};

export function computeOccupancyStatus(occupied: number, capacity: number): OccupancyStatus {
  const safeCap = Math.max(4, Math.min(60, Math.round(capacity)));
  const safeOcc = Math.max(0, Math.min(safeCap, Math.round(occupied)));
  const available = safeCap - safeOcc;
  if (available <= 0) return 'full';
  if (available <= 2) return 'almost_full';
  if (available <= Math.ceil(safeCap * 0.45)) return 'few_seats';
  return 'empty';
}

export function getOccupancyMeta(status: OccupancyStatus): {
  label: string;
  shortLabel: string;
  textColor: string;
  barColor: string;
  textHex: string;
  barHex: string;
  markerBg: string;
  markerText: string;
} {
  switch (status) {
    case 'empty':
      return {
        label: 'Seats available',
        shortLabel: 'Open',
        textColor: 'text-emerald-700',
        barColor: 'bg-emerald-600',
        textHex: '#15803D',
        barHex: '#16A34A',
        markerBg: '#166534',
        markerText: '#FFFFFF',
      };
    case 'few_seats':
      return {
        label: 'Few seats left',
        shortLabel: 'Few seats',
        textColor: 'text-amber-700',
        barColor: 'bg-amber-600',
        textHex: '#B45309',
        barHex: '#D97706',
        markerBg: '#92400E',
        markerText: '#FFFFFF',
      };
    case 'almost_full':
      return {
        label: 'Almost full',
        shortLabel: 'Almost full',
        textColor: 'text-orange-700',
        barColor: 'bg-orange-600',
        textHex: '#C2410C',
        barHex: '#EA580C',
        markerBg: '#9A3412',
        markerText: '#FFFFFF',
      };
    case 'full':
      return {
        label: 'Full — No seats',
        shortLabel: 'Full',
        textColor: 'text-red-700',
        barColor: 'bg-red-600',
        textHex: '#B91C1C',
        barHex: '#DC2626',
        markerBg: '#991B1B',
        markerText: '#FFFFFF',
      };
  }
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function estimateEtaMinutes(distanceKm: number): number {
  // Average Johannesburg commuter corridor speed ~28 km/h + 1 min boarding buffer
  return Math.max(2, Math.round((distanceKm / 28) * 60 + 1));
}

export function formatZar(amount: number): string {
  return `R${Number(amount || 0).toFixed(2)}`;
}

export function timestampToDate(ts?: DrixTimestamp): Date | null {
  if (!ts) return null;
  if (ts instanceof Date) return Number.isNaN(ts.getTime()) ? null : ts;
  if (typeof ts === 'string') {
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof ts === 'object' && typeof ts.toDate === 'function') {
    const d = ts.toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function timestampToMillis(ts?: DrixTimestamp): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && !(ts instanceof Date) && typeof ts.toMillis === 'function') {
    return ts.toMillis();
  }
  const d = timestampToDate(ts);
  return d ? d.getTime() : 0;
}

export function formatTimestamp(ts?: DrixTimestamp): string {
  const date = timestampToDate(ts);
  if (!date) return 'Just now';
  return date.toLocaleString('en-ZA', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
