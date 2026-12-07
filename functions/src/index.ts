import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';

initializeApp();

const DATABASE_ID = 'ai-studio-0939ff8a-29b5-4835-a5c3-6efdd9b87a6e';
const REGION = 'africa-south1';
const db = getFirestore(undefined, DATABASE_ID);

function safeText(value: unknown, max = 180): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function makeNotificationId(prefix: string, uid: string): string {
  const suffix = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now()}_${uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}_${suffix}`;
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
      const id = makeNotificationId('sos', admin.id);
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
        const booking = snapshot.data();
        const id = makeNotificationId('expired', safeText(booking.passengerUid, 64));
        await db.collection('notifications').doc(id).set({
          id,
          recipientUid: booking.passengerUid,
          title: 'Seat Request Expired',
          body: 'No driver accepted your request before the response window ended. Please choose another available vehicle.',
          type: 'booking',
          read: false,
          bookingId: booking.id,
          createdAt: FieldValue.serverTimestamp(),
        });
      }
    }

    if (expiredCount > 0) {
      logger.info('Expired stale DrixGO booking requests.', { expiredCount });
    }
  }
);
