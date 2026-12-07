import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

const app = initializeApp();

const DATABASE_ID = 'ai-studio-0939ff8a-29b5-4835-a5c3-6efdd9b87a6e';
const REGION = 'africa-south1';
const db = getFirestore(app, DATABASE_ID);

function safeText(value: unknown, max = 180): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function makeNotificationId(prefix: string, uid: string): string {
  const suffix = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now()}_${uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}_${suffix}`;
}
async function createServerNotification(params: {
  id?: string;
  recipientUid: string;
  title: string;
  body: string;
  type: 'booking' | 'boarding' | 'system' | 'safety' | 'payout';
  bookingId?: string;
}): Promise<void> {
  if (!params.recipientUid) return;
  const id = safeText(params.id, 128) || makeNotificationId('event', params.recipientUid);
  await db.collection('notifications').doc(id).set({
    id,
    recipientUid: params.recipientUid,
    title: safeText(params.title, 100),
    body: safeText(params.body, 260),
    type: params.type,
    read: false,
    bookingId: safeText(params.bookingId, 64),
    createdAt: FieldValue.serverTimestamp(),
  });
}


/**
 * Escalate every newly-created incident into each Control administrator's
 * in-app notification centre. This is an in-app escalation, not a replacement
 * for police, ambulance, or a staffed emergency-response service.
 */
export const notifyAdminsOfIncident = onDocumentCreated(
  {
    document: 'incidents/{incidentId}',
    database: DATABASE_ID,
    region: REGION,
    retry: true,
  },
  async (event) => {
    const incident = event.data?.data();
    if (!incident) return;

    const admins = await db.collection('admins').get();
    if (admins.empty) {
      logger.error('SOS incident created but no admin accounts are registered.', {
        incidentId: event.params.incidentId,
      });
      return;
    }

    const notifications = db.collection('notifications');
    const batch = db.batch();
    const reporter = safeText(incident.reporterName, 80) || 'DrixGO user';
    const category = safeText(incident.category, 40) || 'safety';
    const description = safeText(incident.description, 150);
    const locationUrl =
      typeof incident.lat === 'number' && typeof incident.lng === 'number'
        ? ` https://maps.google.com/?q=${incident.lat},${incident.lng}`
        : '';

    for (const admin of admins.docs) {
      const id = `incident_${safeText(event.params.incidentId, 64)}_${safeText(admin.id, 24)}`;
      batch.set(notifications.doc(id), {
        id,
        recipientUid: admin.id,
        title: category === 'sos_emergency' ? 'URGENT: New SOS incident' : 'New safety incident',
        body: `${reporter}: ${description || category}.${locationUrl}`.slice(0, 260),
        type: 'safety',
        read: false,
        bookingId: safeText(incident.bookingId, 64),
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    await batch.commit();
    logger.info('SOS incident escalated to Control administrators.', {
      incidentId: event.params.incidentId,
      adminCount: admins.size,
    });
  }
);

/**
 * Expire abandoned driver requests even if neither mobile app is currently open.
 * Only requested bookings are expired; accepted trips are never auto-cancelled.
 */
export const expireStaleBookingRequests = onSchedule(
  {
    schedule: 'every 1 minutes',
    timeZone: 'Africa/Johannesburg',
    region: REGION,
    retryCount: 2,
  },
  async () => {
    const now = Date.now();
    const stale = await db
      .collection('bookings')
      .where('status', '==', 'requested')
      .where('expiresAtMs', '<=', now)
      .limit(100)
      .get();

    if (stale.empty) return;

    let expiredCount = 0;
    for (const snapshot of stale.docs) {
      const didExpire = await db.runTransaction(async (transaction) => {
        const fresh = await transaction.get(snapshot.ref);
        if (!fresh.exists) return false;
        const booking = fresh.data();
        if (
          booking?.status !== 'requested' ||
          typeof booking.expiresAtMs !== 'number' ||
          booking.expiresAtMs > Date.now()
        ) {
          return false;
        }

        transaction.update(snapshot.ref, {
          status: 'expired',
          cancelReason: 'No driver accepted within the response window',
          cancellationFeeZar: 0,
          updatedAt: FieldValue.serverTimestamp(),
        });
        return true;
      });

      if (didExpire) {
        expiredCount += 1;

      }
    }

    if (expiredCount > 0) {
      logger.info('Expired stale DrixGO booking requests.', { expiredCount });
    }
  }
);


/**
 * Verify boarding PINs on a trusted server. The client is not permitted to
 * directly move a booking into the onboard/in-progress state.
 */
export const confirmPassengerBoarding = onCall(
  { region: REGION },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Sign in as the assigned driver.');

    const bookingId = safeText(request.data?.bookingId, 128);
    const enteredPin = typeof request.data?.enteredPin === 'string' ? request.data.enteredPin.trim() : '';
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(bookingId) || !/^\\d{4}$/.test(enteredPin)) {
      throw new HttpsError('invalid-argument', 'A booking ID and 4-digit boarding PIN are required.');
    }

    const bookingRef = db.collection('bookings').doc(bookingId);
    const attemptsRef = db.collection('boardingPinAttempts').doc(bookingId);

    const result = await db.runTransaction(async (transaction) => {
      const bookingSnap = await transaction.get(bookingRef);
      const attemptsSnap = await transaction.get(attemptsRef);
      if (!bookingSnap.exists) {
        throw new HttpsError('not-found', 'Booking not found.');
      }

      const booking = bookingSnap.data()!;
      if (booking.driverUid !== uid) {
        throw new HttpsError('permission-denied', 'Only the assigned driver can confirm boarding.');
      }
      if (!['accepted', 'arrived'].includes(booking.status)) {
        throw new HttpsError('failed-precondition', 'This booking is not awaiting boarding.');
      }

      const attempts = attemptsSnap.exists ? Number(attemptsSnap.data()?.attempts || 0) : 0;
      if (attempts >= 5) {
        throw new HttpsError('resource-exhausted', 'Too many incorrect PIN attempts. Contact DrixGO support.');
      }

      if (enteredPin !== booking.boardingPin) {
        transaction.set(attemptsRef, {
          bookingId,
          driverUid: uid,
          attempts: attempts + 1,
          updatedAt: FieldValue.serverTimestamp(),
        });
        return { success: false as const };
      }

      const taxiRef = db.collection('taxis').doc(booking.taxiId);
      const taxiSnap = await transaction.get(taxiRef);
      if (!taxiSnap.exists) {
        throw new HttpsError('not-found', 'Registered vehicle not found.');
      }

      const taxi = taxiSnap.data()!;
      if (taxi.driverUid !== uid || taxi.verificationStatus !== 'approved') {
        throw new HttpsError('permission-denied', 'The assigned vehicle is not approved for this driver.');
      }

      const capacity = Number(taxi.capacity);
      const occupied = Number(taxi.occupiedSeats);
      const reserved = Math.max(0, Number(taxi.reservedSeats || 0));
      const seats = Number(booking.seatsRequested);
      if (!Number.isFinite(seats) || seats < 1 || occupied + seats > capacity) {
        throw new HttpsError('failed-precondition', 'The vehicle does not have enough physical capacity.');
      }
      if (reserved > 0 && reserved < seats) {
        throw new HttpsError('failed-precondition', 'Reserved seat count is inconsistent. Contact DrixGO support.');
      }

      const nextReserved = Math.max(0, reserved - seats);
      const nextOccupied = occupied + seats;
      const nextAvailable = capacity - nextOccupied;
      const occupancyStatus =
        nextAvailable <= 0 ? 'full' :
        nextAvailable <= 2 ? 'almost_full' :
        nextAvailable <= Math.ceil(capacity * 0.45) ? 'few_seats' : 'empty';

      transaction.update(taxiRef, {
        occupiedSeats: nextOccupied,
        availableSeats: nextAvailable,
        reservedSeats: nextReserved,
        lastReservationBookingId: bookingId,
        occupancyStatus,
        acceptingRequests: Boolean(taxi.isOnline) && nextAvailable > nextReserved,
        updatedAt: FieldValue.serverTimestamp(),
      });
      transaction.update(bookingRef, {
        status: 'in_progress',
        boardingMethod: 'pin_verified',
        updatedAt: FieldValue.serverTimestamp(),
      });
      transaction.delete(attemptsRef);

      return { success: true as const };
    });

    if (!result.success) {
      throw new HttpsError('permission-denied', 'Incorrect boarding PIN. Ask the passenger to confirm the code.');
    }
    return { success: true };
  }
);


/** Send the driver a durable in-app alert when a passenger request is committed. */
export const notifyDriverOfNewBooking = onDocumentCreated(
  {
    document: 'bookings/{bookingId}',
    database: DATABASE_ID,
    region: REGION,
    retry: true,
  },
  async (event) => {
    const booking = event.data?.data();
    if (!booking || booking.status !== 'requested') return;

    await createServerNotification({
      id: `booking_${safeText(event.params.bookingId, 64)}_new_${safeText(booking.driverUid, 24)}`,
      recipientUid: safeText(booking.driverUid, 128),
      title: `New Seat Request (${Number(booking.seatsRequested) || 1} seat(s))`,
      body: `${safeText(booking.passengerName, 80)} at ${safeText(booking.pickupAddress, 90)} → ${safeText(booking.destinationAddress, 90)} (R${Number(booking.fareZar || 0).toFixed(0)}).`,
      type: 'booking',
      bookingId: event.params.bookingId,
    });
  }
);

/** Notify the relevant passenger or driver after a booking state transition. */
export const notifyBookingLifecycle = onDocumentUpdated(
  {
    document: 'bookings/{bookingId}',
    database: DATABASE_ID,
    region: REGION,
    retry: true,
  },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;

    const bookingId = event.params.bookingId;
    if (before.status !== after.status) {
      const plate = safeText(after.registrationPlate, 20);
      const destination = safeText(after.destinationAddress, 120);
      const passenger = safeText(after.passengerName, 80) || 'Passenger';

      switch (after.status) {
        case 'accepted':
          await createServerNotification({
            id: `booking_${safeText(bookingId, 64)}_accepted_${safeText(after.passengerUid, 24)}`,
            recipientUid: safeText(after.passengerUid, 128),
            title: 'Seat Request Accepted',
            body: `${plate} is heading to your pickup point. Boarding PIN: ${safeText(after.boardingPin, 4)}.`,
            type: 'booking',
            bookingId,
          });
          break;
        case 'rejected':
          await createServerNotification({
            id: `booking_${safeText(bookingId, 64)}_rejected_${safeText(after.passengerUid, 24)}`,
            recipientUid: safeText(after.passengerUid, 128),
            title: 'Seat Request Declined',
            body: `${plate} could not take your request. Choose another available taxi.`,
            type: 'booking',
            bookingId,
          });
          break;
        case 'expired':
          await createServerNotification({
            id: `booking_${safeText(bookingId, 64)}_expired_${safeText(after.passengerUid, 24)}`,
            recipientUid: safeText(after.passengerUid, 128),
            title: 'Seat Request Expired',
            body: 'No driver accepted your request before the response window ended. Please choose another available vehicle.',
            type: 'booking',
            bookingId,
          });
          break;
        case 'arrived':
          await createServerNotification({
            id: `booking_${safeText(bookingId, 64)}_arrived_${safeText(after.passengerUid, 24)}`,
            recipientUid: safeText(after.passengerUid, 128),
            title: 'Your Taxi Has Arrived',
            body: `${plate} is at your pickup point. Share your 4-digit PIN when boarding.`,
            type: 'boarding',
            bookingId,
          });
          break;
        case 'in_progress':
          await createServerNotification({
            id: `booking_${safeText(bookingId, 64)}_in_progress_${safeText(after.passengerUid, 24)}`,
            recipientUid: safeText(after.passengerUid, 128),
            title: 'Boarding Confirmed — Trip Started',
            body: `You are on board ${plate} heading to ${destination}.`,
            type: 'boarding',
            bookingId,
          });
          break;
        case 'completed':
          await createServerNotification({
            id: `booking_${safeText(bookingId, 64)}_completed_${safeText(after.passengerUid, 24)}`,
            recipientUid: safeText(after.passengerUid, 128),
            title: 'Trip Completed',
            body: `Arrived at ${destination}. Fare: R${Number(after.fareZar || 0).toFixed(2)}. Payment remains pending until confirmed.`,
            type: 'payout',
            bookingId,
          });
          break;
        case 'cancelled':
          await createServerNotification({
            id: `booking_${safeText(bookingId, 64)}_cancelled_${safeText(after.driverUid, 24)}`,
            recipientUid: safeText(after.driverUid, 128),
            title: 'Seat Request Cancelled',
            body: `${passenger} cancelled their request on ${plate}.`,
            type: 'booking',
            bookingId,
          });
          break;
      }
    }

    if (before.paymentStatus !== 'paid' && after.paymentStatus === 'paid') {
      await createServerNotification({
        id: `booking_${safeText(bookingId, 64)}_paid_${safeText(after.passengerUid, 24)}`,
        recipientUid: safeText(after.passengerUid, 128),
        title: 'Payment Confirmed',
        body: `Payment of R${Number(after.fareZar || 0).toFixed(2)} for ${safeText(after.registrationPlate, 20)} has been confirmed.`,
        type: 'payout',
        bookingId,
      });
    }
  }
);
