import { createHash, randomUUID } from 'node:crypto';
import { defineSecret, defineString } from 'firebase-functions/params';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';

const app = initializeApp();
const DATABASE_ID = 'ai-studio-0939ff8a-29b5-4835-a5c3-6efdd9b87a6e';
const db = getFirestore(app, DATABASE_ID);
const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

type DrixgoNotification = {
  recipientUid?: string;
  title?: string;
  body?: string;
  type?: string;
  bookingId?: string;
};

type PushToken = {
  expoPushToken?: string;
  platform?: string;
};

async function sendExpoPush(uid: string, notification: DrixgoNotification, notificationId: string) {
  const tokenSnapshot = await db.collection('pushTokens').doc(uid).get();
  if (!tokenSnapshot.exists) {
    logger.info('No registered push token for notification recipient', { uid, notificationId });
    return;
  }

  const token = (tokenSnapshot.data() as PushToken | undefined)?.expoPushToken;
  if (!token || !(token.startsWith('ExpoPushToken[') || token.startsWith('ExponentPushToken['))) {
    logger.warn('Invalid or missing Expo push token', { uid, notificationId });
    return;
  }

  const userSnapshot = await db.collection('users').doc(uid).get();
  const recipientRole = userSnapshot.data()?.role;
  const channelId = recipientRole === 'driver' ? 'ride-requests' : 'ride-updates';
  const response = await fetch(EXPO_PUSH_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Accept-Encoding': 'gzip, deflate',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      to: token,
      title: notification.title || 'DrixGO update',
      body: notification.body || 'You have a new update.',
      sound: 'default',
      priority: notification.type === 'booking' ? 'high' : 'default',
      channelId,
      data: {
        notificationId,
        type: notification.type || 'system',
        bookingId: notification.bookingId || '',
      },
    }),
  });

  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Expo Push API returned ${response.status}: ${details.slice(0, 500)}`);
  }

  const payload = await response.json() as {
    data?: { status?: string; message?: string; id?: string; details?: { error?: string } }
      | Array<{ status?: string; message?: string; id?: string; details?: { error?: string } }>;
  };
  const ticket = Array.isArray(payload.data) ? payload.data[0] : payload.data;
  if (!ticket || ticket.status !== 'ok' || !ticket.id) {
    const message = ticket?.message || ticket?.details?.error || 'Expo returned no successful push ticket.';
    logger.error('Expo rejected push notification', { uid, notificationId, message });
    throw new Error(`Expo push ticket failed: ${message}`);
  }

  // Expo tickets are not delivery receipts. Persist the ticket for later
  // receipt polling so device-token errors and provider delivery failures are visible.
  await db.collection('pushReceipts').doc(ticket.id).set({
    ticketId: ticket.id,
    uid,
    notificationId,
    expoPushToken: token,
    status: 'pending',
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

/**
 * Every app-created notification is forwarded to the recipient's registered
 * Expo token. Expo delivers remote notifications while the app is backgrounded
 * or closed, subject to the device's OS permissions and APNs/FCM credentials.
 */
export const deliverUserPushNotification = onDocumentCreated(
  {
    document: 'notifications/{notificationId}',
    database: DATABASE_ID,
    retry: true,
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;
    const notification = snapshot.data() as DrixgoNotification;
    if (!notification.recipientUid) {
      logger.warn('Notification has no recipient UID', { notificationId: event.params.notificationId });
      return;
    }
    await sendExpoPush(notification.recipientUid, notification, event.params.notificationId);
  },
);


/** Poll Expo delivery receipts after the provider's processing window. */
export const reconcileExpoPushReceipts = onSchedule(
  { schedule: 'every 15 minutes', region: 'us-central1', timeZone: 'Africa/Johannesburg' },
  async () => {
    const pending = await db.collection('pushReceipts').where('status', '==', 'pending').limit(100).get();
    const ready = pending.docs.filter((doc) => {
      const createdAt = doc.data().createdAt;
      const createdMs = typeof createdAt?.toMillis === 'function' ? createdAt.toMillis() : new Date(createdAt).getTime();
      return Number.isFinite(createdMs) && Date.now() - createdMs >= 15 * 60 * 1000;
    });
    if (!ready.length) return;

    const ids = ready.map((doc) => doc.id);
    const response = await fetch('https://exp.host/--/api/v2/push/getReceipts', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    });
    if (!response.ok) throw new Error(`Expo receipt API returned ${response.status}: ${(await response.text()).slice(0, 300)}`);
    const payload = await response.json() as { data?: Record<string, { status?: string; message?: string; details?: { error?: string } }> };
    const batch = db.batch();
    for (const receiptDoc of ready) {
      const receipt = payload.data?.[receiptDoc.id];
      if (!receipt) continue;
      const failed = receipt.status !== 'ok';
      batch.set(receiptDoc.ref, {
        status: failed ? 'error' : 'delivered_to_push_provider',
        providerMessage: receipt.message || '',
        providerError: receipt.details?.error || '',
        checkedAt: new Date(),
        updatedAt: new Date(),
      }, { merge: true });
      if (receipt.details?.error === 'DeviceNotRegistered') {
        const uid = String(receiptDoc.data().uid || '');
        const token = String(receiptDoc.data().expoPushToken || '');
        const tokenRef = db.collection('pushTokens').doc(uid);
        const tokenSnap = await tokenRef.get();
        if (tokenSnap.exists && tokenSnap.data()?.expoPushToken === token) {
          batch.delete(tokenRef);
        }
      }
    }
    await batch.commit();
  },
);

const PAYFAST_MERCHANT_ID = defineSecret('PAYFAST_MERCHANT_ID');
const PAYFAST_MERCHANT_KEY = defineSecret('PAYFAST_MERCHANT_KEY');
const PAYFAST_PASSPHRASE = defineSecret('PAYFAST_PASSPHRASE');
const PAYFAST_MODE = defineString('PAYFAST_MODE', { default: 'sandbox' });
const DRIXGO_PUBLIC_URL = defineString('DRIXGO_PUBLIC_URL');

function payfastEncode(value: string): string {
  return encodeURIComponent(value.trim()).replace(/%20/g, '+');
}

function payfastSignature(fields: Record<string, unknown>, passphrase: string): string {
  const pairs = Object.entries(fields)
    .filter(([key, value]) => key !== 'signature' && value !== undefined && value !== null && String(value) !== '')
    .map(([key, value]) => `${key}=${payfastEncode(String(value))}`);
  if (passphrase) pairs.push(`passphrase=${payfastEncode(passphrase)}`);
  return createHash('md5').update(pairs.join('&')).digest('hex');
}

function payfastProcessUrl(): string {
  return PAYFAST_MODE.value() === 'live'
    ? 'https://www.payfast.co.za/eng/process'
    : 'https://sandbox.payfast.co.za/eng/process';
}

function payfastValidateUrl(): string {
  return PAYFAST_MODE.value() === 'live'
    ? 'https://www.payfast.co.za/eng/query/validate'
    : 'https://sandbox.payfast.co.za/eng/query/validate';
}

/**
 * Creates a server-signed PayFast checkout. Merchant credentials and the
 * passphrase remain in Cloud Functions secrets and are never sent to the app.
 */
export const createPayfastCheckout = onCall(
  {
    secrets: [PAYFAST_MERCHANT_ID, PAYFAST_MERCHANT_KEY, PAYFAST_PASSPHRASE],
  },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in before paying.');
    const bookingId = String(request.data?.bookingId || '');
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(bookingId)) {
      throw new HttpsError('invalid-argument', 'A valid booking ID is required.');
    }

    const bookingRef = db.collection('bookings').doc(bookingId);
    const bookingSnap = await bookingRef.get();
    if (!bookingSnap.exists) throw new HttpsError('not-found', 'Booking not found.');
    const booking = bookingSnap.data()!;
    if (booking.passengerUid !== request.auth.uid) {
      throw new HttpsError('permission-denied', 'You can only pay for your own booking.');
    }
    if (booking.paymentMethod === 'cash') {
      throw new HttpsError('failed-precondition', 'Cash bookings do not use online checkout.');
    }
    if (booking.paymentStatus === 'paid') {
      throw new HttpsError('already-exists', 'This booking has already been paid.');
    }
    if (['cancelled', 'rejected', 'expired'].includes(String(booking.status))) {
      throw new HttpsError('failed-precondition', 'This booking is no longer payable.');
    }

    const amount = Number(booking.fareZar);
    if (!Number.isFinite(amount) || amount < 5 || amount > 2000) {
      throw new HttpsError('failed-precondition', 'The booking amount is outside PayFast limits.');
    }

    const paymentId = randomUUID().replace(/-/g, '');
    const baseUrl = DRIXGO_PUBLIC_URL.value().replace(/\/$/, '');
    const notifyUrl = 'https://us-central1-gen-lang-client-0730244793.cloudfunctions.net/payfastItn';
    const fields: Record<string, string> = {
      merchant_id: PAYFAST_MERCHANT_ID.value(),
      merchant_key: PAYFAST_MERCHANT_KEY.value(),
      return_url: `${baseUrl}/payment/success?payment_id=${paymentId}`,
      cancel_url: `${baseUrl}/payment/cancel?payment_id=${paymentId}`,
      notify_url: notifyUrl,
      m_payment_id: paymentId,
      amount: amount.toFixed(2),
      item_name: `DrixGO trip ${bookingId}`,
      item_description: `Transport booking ${bookingId}`,
      custom_str1: bookingId,
      custom_str2: request.auth.uid,
    };
    fields.signature = payfastSignature(fields, PAYFAST_PASSPHRASE.value());

    await db.collection('payments').doc(paymentId).create({
      id: paymentId,
      provider: 'payfast',
      bookingId,
      passengerUid: request.auth.uid,
      amountZar: Number(amount.toFixed(2)),
      status: 'initiated',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    return {
      actionUrl: payfastProcessUrl(),
      fields,
      paymentId,
    };
  },
);

/**
 * PayFast ITN endpoint: verifies signature, merchant, amount and PayFast's
 * server-to-server validation response before settling the booking.
 */
export const payfastItn = onRequest(
  {
    region: 'us-central1',
    secrets: [PAYFAST_MERCHANT_ID, PAYFAST_PASSPHRASE],
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).send('Method not allowed');
      return;
    }
    const payload = (request.body || {}) as Record<string, unknown>;
    const signature = String(payload.signature || '');
    if (!signature || signature !== payfastSignature(payload, PAYFAST_PASSPHRASE.value())) {
      logger.warn('PayFast ITN signature validation failed');
      response.status(400).send('Invalid signature');
      return;
    }
    if (String(payload.merchant_id || '') !== PAYFAST_MERCHANT_ID.value()) {
      response.status(400).send('Invalid merchant');
      return;
    }

    const paymentId = String(payload.m_payment_id || '');
    if (!/^[a-f0-9]{32}$/.test(paymentId)) {
      response.status(400).send('Invalid payment reference');
      return;
    }
    const paymentRef = db.collection('payments').doc(paymentId);
    const paymentSnap = await paymentRef.get();
    if (!paymentSnap.exists) {
      response.status(404).send('Payment reference not found');
      return;
    }
    const payment = paymentSnap.data()!;
    const gross = Number(payload.amount_gross);
    if (!Number.isFinite(gross) || Math.abs(gross - Number(payment.amountZar)) > 0.01) {
      response.status(400).send('Payment amount mismatch');
      return;
    }
    if (String(payload.payment_status || '').toUpperCase() !== 'COMPLETE') {
      response.status(200).send('Notification received; payment not complete');
      return;
    }

    if (
      String(payload.custom_str1 || '') !== String(payment.bookingId) ||
      String(payload.custom_str2 || '') !== String(payment.passengerUid)
    ) {
      response.status(400).send('Payment ownership reference mismatch');
      return;
    }
    const validationParams = new URLSearchParams();
    for (const [key, value] of Object.entries(payload)) {
      validationParams.set(key, String(value ?? ''));
    }
    const validationBody = validationParams.toString();
    const validationResponse = await fetch(payfastValidateUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: validationBody,
    });
    const validationText = (await validationResponse.text()).trim();
    if (!validationResponse.ok || validationText !== 'VALID') {
      logger.warn('PayFast server validation rejected ITN', { status: validationResponse.status, validationText });
      response.status(400).send('PayFast server validation failed');
      return;
    }

    const bookingRef = db.collection('bookings').doc(String(payment.bookingId));
    await db.runTransaction(async (transaction) => {
      const [freshPayment, freshBooking] = await Promise.all([
        transaction.get(paymentRef),
        transaction.get(bookingRef),
      ]);
      if (!freshPayment.exists || !freshBooking.exists) throw new Error('Payment or booking record missing.');
      if (freshPayment.data()?.status === 'paid' || freshBooking.data()?.paymentStatus === 'paid') return;
      const booking = freshBooking.data()!;
      if (booking.passengerUid !== payment.passengerUid || booking.paymentMethod === 'cash') {
        throw new Error('Payment ownership or method mismatch.');
      }
      if (['cancelled', 'rejected', 'expired'].includes(String(booking.status))) {
        throw new Error('Booking is no longer payable.');
      }
      transaction.update(paymentRef, {
        status: 'paid',
        providerPaymentId: String(payload.pf_payment_id || ''),
        paidAt: new Date(),
        updatedAt: new Date(),
      });
      transaction.update(bookingRef, {
        paymentStatus: 'paid',
        updatedAt: new Date(),
      });
    });
    response.status(200).send('OK');
  },
);


const SUPABASE_SERVICE_ROLE_KEY = defineSecret('SUPABASE_SERVICE_ROLE_KEY');
const SUPABASE_PROJECT_URL = 'https://mqjaadtyxslvwyqkoqrs.supabase.co';

/**
 * Firebase-authenticated photo upload proxy. The Supabase service key stays
 * server-side; Firebase UID ownership is checked before a file is accepted.
 */
export const uploadDrixgoPhoto = onRequest(
  { region: 'us-central1', secrets: [SUPABASE_SERVICE_ROLE_KEY], memory: '256MiB', timeoutSeconds: 60 },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      const authorization = String(request.headers.authorization || '');
      const match = authorization.match(/^Bearer (.+)$/i);
      if (!match) {
        response.status(401).json({ error: 'Sign in before uploading a photo.' });
        return;
      }
      const decoded = await getAuth(app).verifyIdToken(match[1]);
      const uid = decoded.uid;
      const kind = String(request.query.kind || '');
      const taxiId = String(request.query.taxiId || '');
      const photoKind = String(request.query.photoKind || 'front');
      const contentType = String(request.headers['content-type'] || '').split(';')[0].toLowerCase();
      const allowedTypes: Record<string, string> = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
      };
      const extension = allowedTypes[contentType];
      if (!extension) {
        response.status(415).json({ error: 'Photos must be JPG, PNG, or WebP.' });
        return;
      }
      const maxBytes = kind === 'avatar' ? 5 * 1024 * 1024 : 8 * 1024 * 1024;
      const body = request.rawBody;
      if (!body || body.length === 0 || body.length > maxBytes) {
        response.status(413).json({ error: 'The selected photo is empty or exceeds the upload size limit.' });
        return;
      }

      let objectPath = '';
      if (kind === 'avatar') {
        objectPath = 'userPhotos/' + uid + '/avatar-' + Date.now() + '.' + extension;
      } else if (kind === 'vehicle') {
        if (!/^[A-Za-z0-9_-]{1,128}$/.test(taxiId) || !['front', 'back', 'interior', 'plate'].includes(photoKind)) {
          response.status(400).json({ error: 'Invalid vehicle photo details.' });
          return;
        }
        const taxiSnap = await db.collection('taxis').doc(taxiId).get();
        if (!taxiSnap.exists || taxiSnap.data()?.driverUid !== uid) {
          response.status(403).json({ error: 'This vehicle is not registered to the signed-in driver.' });
          return;
        }
        objectPath = 'vehiclePhotos/' + uid + '/' + taxiId + '/' + photoKind + '-' + Date.now() + '.' + extension;
      } else {
        response.status(400).json({ error: 'Unsupported photo type.' });
        return;
      }

      const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/');
      const uploadResponse = await fetch(SUPABASE_PROJECT_URL + '/storage/v1/object/drixgo-photos/' + encodedPath, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_SERVICE_ROLE_KEY.value(),
          Authorization: 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY.value(),
          'Content-Type': contentType,
          'x-upsert': 'false',
        },
        body,
      });
      if (!uploadResponse.ok) {
        const details = (await uploadResponse.text()).slice(0, 500);
        logger.error('Supabase photo upload failed', { uid, status: uploadResponse.status, details });
        response.status(502).json({ error: 'Photo storage rejected the upload. Please try again.' });
        return;
      }
      const publicUrl = SUPABASE_PROJECT_URL + '/storage/v1/object/public/drixgo-photos/' + encodedPath;
      response.status(200).json({ photoUrl: publicUrl, path: objectPath });
    } catch (error) {
      logger.warn('DrixGO photo upload request failed', {
        message: error instanceof Error ? error.message : String(error),
      });
      response.status(401).json({ error: 'Your sign-in session could not be verified. Please sign in again.' });
    }
  },
);
