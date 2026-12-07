import { getApp, getApps, initializeApp } from 'firebase/app';
import { Auth, getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { BOOTSTRAPPED_ADMIN_EMAIL, FIREBASE_CONFIG } from './firebaseConfig.ts';

export const firebaseApp =
  getApps().length > 0 ? getApp() : initializeApp(FIREBASE_CONFIG);

// CRITICAL: Pass firestoreDatabaseId from firebase-applet-config.json
export const db = getFirestore(firebaseApp, FIREBASE_CONFIG.firestoreDatabaseId);
export const storage = getStorage(firebaseApp);

let registeredAuth: Auth | null = null;

/**
 * Allows React Native (Expo) apps to register their AsyncStorage-persisted
 * Firebase Auth instance before any auth calls execute.
 */
export function registerAuth(authInstance: Auth): Auth {
  registeredAuth = authInstance;
  return authInstance;
}

/**
 * Returns the registered Auth instance, falling back to default Web Auth.
 */
export function getActiveAuth(): Auth {
  if (!registeredAuth) {
    registeredAuth = getAuth(firebaseApp);
  }
  return registeredAuth;
}

export function createGoogleAuthProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

export { BOOTSTRAPPED_ADMIN_EMAIL, FIREBASE_CONFIG };

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = registeredAuth?.currentUser ?? null;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
