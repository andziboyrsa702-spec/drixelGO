/**
 * DrixGO Firestore Security Rules — Dirty Dozen Verification Suite (Phase 0 Spec)
 * Defines the 12 adversarial payloads validated against firestore.rules.
 */

export interface AdversarialPayloadTest {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expectedOutcome: 'PERMISSION_DENIED';
  guardEnforced: string;
}

export const DIRTY_DOZEN_TESTS: AdversarialPayloadTest[] = [
  {
    id: 1,
    name: 'Self-Admin Escalation on User Create',
    collection: '/users/{uid}',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    guardEnforced: "incoming().role in ['passenger', 'driver'] && incoming().status == 'active'",
  },
  {
    id: 2,
    name: 'Cross-User PII Snooping',
    collection: '/users/{otherUid}',
    operation: 'get',
    expectedOutcome: 'PERMISSION_DENIED',
    guardEnforced: 'isOwner(userId) || isAdmin()',
  },
  {
    id: 3,
    name: 'Ghost Shadow Field Injection',
    collection: '/users/{uid}',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    guardEnforced: 'isValidUser(incoming()) && affectedKeys().hasOnly(...)',
  },
  {
    id: 4,
    name: 'Taxi Capacity Overflow Write',
    collection: '/taxis/{taxiId}',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    guardEnforced: 'data.occupiedSeats >= 0 && data.occupiedSeats <= data.capacity',
  },
  {
    id: 5,
    name: 'Desynced Available Seat Count',
    collection: '/taxis/{taxiId}',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    guardEnforced: 'data.availableSeats == (data.capacity - data.occupiedSeats)',
  },
  {
    id: 6,
    name: 'Driver Self-Verification Bypass',
    collection: '/taxis/{taxiId}',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    guardEnforced: "affectedKeys().hasOnly([...nonVerificationFields])",
  },
  {
    id: 7,
    name: 'Booking a Full or Offline Taxi',
    collection: '/bookings/{bookingId}',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    guardEnforced: 'taxi.availableSeats >= incoming().seatsRequested && taxi.isOnline && taxi.acceptingRequests',
  },
  {
    id: 8,
    name: 'Passenger UID Identity Spoofing',
    collection: '/bookings/{bookingId}',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    guardEnforced: 'incoming().passengerUid == request.auth.uid',
  },
  {
    id: 9,
    name: 'Terminal Booking Status Tampering',
    collection: '/bookings/{bookingId}',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    guardEnforced: "!(existing().status in ['completed', 'rejected', 'cancelled', 'expired'])",
  },
  {
    id: 10,
    name: 'Unverified Admin Email Claim Spoof',
    collection: '/routes/{routeId}',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    guardEnforced: 'request.auth.token.email_verified == true',
  },
  {
    id: 11,
    name: 'Audit Log Deletion or Tampering',
    collection: '/auditLogs/{logId}',
    operation: 'delete',
    expectedOutcome: 'PERMISSION_DENIED',
    guardEnforced: 'allow update, delete: if false;',
  },
  {
    id: 12,
    name: 'Oversized / Malformed Path ID Poisoning',
    collection: '/bookings/{bookingId}',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    guardEnforced: "isValidId(bookingId) (size <= 128 && matches '^[a-zA-Z0-9_\\-]+$')",
  },
];
