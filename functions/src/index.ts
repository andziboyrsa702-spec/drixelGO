import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';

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
      channelId: notification.type === 'booking' ? 'ride-requests' : 'ride-updates',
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

  const payload = await response.json() as { data?: { status?: string; message?: string } };
  if (payload.data?.status === 'error') {
    logger.error('Expo rejected push notification', {
      uid,
      notificationId,
      message: payload.data.message || 'Unknown push error',
    });
  }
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
