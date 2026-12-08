import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, registerSupabasePushToken, supabase } from '@drixgo/shared';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/**
 * Registers this installation for remote ride updates. A development or
 * production EAS build and valid EAS project ID are required for push tokens.
 */
export async function registerDrixgoPushToken(uid: string): Promise<string | null> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('ride-requests', {
      name: 'Ride requests',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      sound: 'default',
    });
  }

  const current = await Notifications.getPermissionsAsync();
  const permission = current.granted ? current : await Notifications.requestPermissionsAsync();
  if (!permission.granted) return null;

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId;
  if (!projectId || projectId === 'REPLACE_WITH_EAS_PROJECT_ID') {
    console.warn('DrixGO push registration skipped: configure the EAS project ID after running eas init.');
    return null;
  }

  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  const { data: { session } } = await supabase.auth.getSession();
  if (session) {
    await registerSupabasePushToken(token, Platform.OS as 'ios' | 'android' | 'web' | 'unknown');
    return token;
  }

  // Temporary migration bridge: keep Firebase token registration only for
  // accounts that have not yet moved to Supabase Auth.
  await setDoc(doc(db, 'pushTokens', uid), {
    uid,
    expoPushToken: token,
    platform: Platform.OS,
    updatedAt: serverTimestamp(),
  }, { merge: true });
  return token;
}
