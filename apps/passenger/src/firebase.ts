import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FirebaseAuth from 'firebase/auth';
import type { Auth, Persistence } from 'firebase/auth';
import { firebaseApp, registerAuth } from '@drixgo/shared';

function createNativeAuth(): Auth {
  const rnPersistenceFn = (
    FirebaseAuth as unknown as {
      getReactNativePersistence?: (storage: typeof AsyncStorage) => Persistence;
    }
  ).getReactNativePersistence;

  try {
    if (rnPersistenceFn) {
      return FirebaseAuth.initializeAuth(firebaseApp, {
        persistence: rnPersistenceFn(AsyncStorage),
      });
    }
    return FirebaseAuth.getAuth(firebaseApp);
  } catch {
    return FirebaseAuth.getAuth(firebaseApp);
  }
}

export const passengerAuth = registerAuth(createNativeAuth());
