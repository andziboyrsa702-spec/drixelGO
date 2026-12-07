import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as Location from 'expo-location';
import { registerDrixgoPushToken } from '../pushNotifications';
import { stopDriverBackgroundLocation } from '../backgroundLocation';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import { collection, doc, getDoc, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  DEFAULT_MAP_CENTER,
  DEFAULT_PLATFORM_CONFIG,
  DetectedTransitHub,
  detectNearbyTransitHubs,
  updateTaxiOccupancyAtomic,
  DriverDocument,
  ensureUserProfile,
  PlatformConfig,
  SeatBooking,
  TaxiRank,
  TaxiRoute,
  TaxiVehicle,
  UserNotification,
  UserProfile,
} from '@drixgo/shared';
import { driverAuth } from '../firebase';

interface DriverContextValue {
  firebaseUser: User | null;
  authReady: boolean;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (name: string, phone: string, email: string, password: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;

  driverLocation: { lat: number; lng: number; heading: number };
  gpsLive: boolean;
  gpsError: string | null;
  requestGpsLocation: () => Promise<void>;

  routes: TaxiRoute[];
  ranks: TaxiRank[];
  detectedHubs: DetectedTransitHub[];
  myTaxis: TaxiVehicle[];
  bookings: SeatBooking[];
  driverDocuments: DriverDocument[];
  notifications: UserNotification[];
  platformConfig: PlatformConfig;
  dataLoading: boolean;
}

const DriverContext = createContext<DriverContextValue | null>(null);

export function DriverProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  useEffect(() => {
    if (!firebaseUser) return;
    registerDrixgoPushToken(firebaseUser.uid).catch((error) => {
      console.warn('Driver push registration unavailable:', error);
    });
  }, [firebaseUser?.uid]);

  const [driverLocation, setDriverLocation] = useState({
    lat: DEFAULT_MAP_CENTER.lat,
    lng: DEFAULT_MAP_CENTER.lng,
    heading: 0,
  });
  const [gpsLive, setGpsLive] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [routes, setRoutes] = useState<TaxiRoute[]>([]);
  const [ranks, setRanks] = useState<TaxiRank[]>([]);
  const [detectedHubs, setDetectedHubs] = useState<DetectedTransitHub[]>([]);
  const [myTaxis, setMyTaxis] = useState<TaxiVehicle[]>([]);
  const [bookings, setBookings] = useState<SeatBooking[]>([]);
  const [driverDocuments, setDriverDocuments] = useState<DriverDocument[]>([]);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [platformConfig, setPlatformConfig] = useState<PlatformConfig>(DEFAULT_PLATFORM_CONFIG);
  const [dataLoading, setDataLoading] = useState(true);

  const loadDriverProfile = useCallback(async (u: User) => {
    const bootstrapped =
      Boolean(u.emailVerified) &&
      u.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

    let adminDocExists = false;
    try {
      const snap = await getDoc(doc(db, 'admins', u.uid));
      adminDocExists = snap.exists();
    } catch {
      adminDocExists = false;
    }

    const adminFlag = bootstrapped || adminDocExists;
    setIsAdmin(adminFlag);

    try {
      const profile = await ensureUserProfile({
        uid: u.uid,
        displayName: u.displayName || u.phoneNumber || 'Driver',
        email: u.email || '',
        phone: u.phoneNumber || '+27 ',
        avatarUrl: u.photoURL || '',
        isAdminUser: adminFlag,
        defaultRole: 'driver',
      });
      setUserProfile(profile);
    } catch (err) {
      console.warn('Deferred driver profile sync:', err);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(driverAuth, async (u) => {
      setFirebaseUser(u);
      if (u) {
        await loadDriverProfile(u);
      } else {
        setUserProfile(null);
        setIsAdmin(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [loadDriverProfile]);

  const requestGpsLocation = useCallback(async () => {
    try {
      setGpsError(null);
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setGpsLive(false);
        setGpsError('Location permission declined — enable GPS to broadcast live location.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      const coords = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        heading: Math.max(0, Math.round(pos.coords.heading ?? 0)),
      };
      setDriverLocation(coords);
      setGpsLive(true);
      void detectNearbyTransitHubs({ lat: coords.lat, lng: coords.lng }, 8000).then(setDetectedHubs);
    } catch {
      setGpsLive(false);
      setGpsError('GPS signal unavailable — check device location settings.');
    }
  }, []);

  useEffect(() => {
    void requestGpsLocation();
  }, [requestGpsLocation]);

  useEffect(() => {
    if (!authReady) return;

    const unsubRoutes = onSnapshot(
      query(collection(db, 'routes'), where('active', '==', true), limit(100)),
      (snap) => setRoutes(snap.docs.map((d) => d.data() as TaxiRoute)),
      (err) => console.warn('Routes listener warning:', err.message)
    );

    const unsubRanks = onSnapshot(
      query(collection(db, 'ranks'), where('active', '==', true), limit(100)),
      (snap) => setRanks(snap.docs.map((d) => d.data() as TaxiRank)),
      (err) => console.warn('Ranks listener warning:', err.message)
    );

    const unsubConfig = onSnapshot(
      doc(db, 'platformConfig', 'default'),
      (snap) => {
        if (snap.exists()) setPlatformConfig(snap.data() as PlatformConfig);
      },
      (err) => console.warn('Platform config warning:', err.message)
    );

    return () => {
      unsubRoutes();
      unsubRanks();
      unsubConfig();
    };
  }, [authReady]);

  const uid = firebaseUser?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) {
      setMyTaxis([]);
      setBookings([]);
      setDriverDocuments([]);
      setNotifications([]);
      setDataLoading(false);
      return;
    }

    const isOperator = userProfile?.role === 'operator';
    const taxisQuery = isAdmin
      ? query(collection(db, 'taxis'), limit(100))
      : isOperator
        ? query(collection(db, 'taxis'), where('operatorUid', '==', uid), limit(50))
        : query(collection(db, 'taxis'), where('driverUid', '==', uid), limit(20));

    const bookingsQuery = isAdmin
      ? query(collection(db, 'bookings'), limit(100))
      : isOperator
        ? query(collection(db, 'bookings'), where('operatorUid', '==', uid), limit(50))
        : query(collection(db, 'bookings'), where('driverUid', '==', uid), limit(50));

    const docsQuery = isAdmin
      ? query(collection(db, 'driverDocuments'), limit(100))
      : query(collection(db, 'driverDocuments'), where('driverUid', '==', uid), limit(20));

    const unsubTaxis = onSnapshot(
      taxisQuery,
      (snap) => {
        setMyTaxis(snap.docs.map((d) => d.data() as TaxiVehicle));
        setDataLoading(false);
      },
      (err) => {
        setDataLoading(false);
        console.warn('Taxis listener warning:', err.message);
      }
    );

    const unsubBookings = onSnapshot(
      bookingsQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as SeatBooking)
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setBookings(list);
      },
      (err) => console.warn('Bookings listener warning:', err.message)
    );

    const unsubDocs = onSnapshot(
      docsQuery,
      (snap) => setDriverDocuments(snap.docs.map((d) => d.data() as DriverDocument)),
      (err) => console.warn('Driver docs listener warning:', err.message)
    );

    const unsubNotifs = onSnapshot(
      query(collection(db, 'notifications'), where('recipientUid', '==', uid), limit(30)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as UserNotification)
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setNotifications(list);
      },
      (err) => console.warn('Notifications listener warning:', err.message)
    );

    return () => {
      unsubTaxis();
      unsubBookings();
      unsubDocs();
      unsubNotifs();
    };
  }, [authReady, uid, isAdmin, userProfile?.role]);

  const signInEmail = useCallback(async (email: string, password: string) => {
    const cred = await signInWithEmailAndPassword(driverAuth, email.trim(), password);
    await cred.user.getIdToken(true).catch(() => {});
    setAuthModalOpen(false);
  }, []);

  const signUpEmail = useCallback(
    async (name: string, phone: string, email: string, password: string) => {
      const cred = await createUserWithEmailAndPassword(driverAuth, email.trim(), password);
      await updateProfile(cred.user, { displayName: name.trim() });
      await cred.user.getIdToken(true).catch(() => {});
      await sendEmailVerification(cred.user).catch(() => {});
      try {
        const profile = await ensureUserProfile({
          uid: cred.user.uid,
          displayName: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          defaultRole: 'driver',
        });
        setUserProfile(profile);
      } catch (err) {
        // Don't fail signup if live Firestore rules still require email verification first
        console.warn('Deferred driver profile write:', err);
      }
      setAuthModalOpen(false);
    },
    []
  );

  const resendVerification = useCallback(async () => {
    if (driverAuth.currentUser) {
      await sendEmailVerification(driverAuth.currentUser);
    }
  }, []);

  const logout = useCallback(async () => {
    await Promise.all(myTaxis.filter((taxi) => taxi.isOnline).map((taxi) =>
      updateTaxiOccupancyAtomic(taxi.id, () => ({ isOnline: false, acceptingRequests: false })).catch(() => undefined)
    ));
    await stopDriverBackgroundLocation().catch(() => undefined);
    await signOut(driverAuth);
  }, [myTaxis]);

  const refreshProfile = useCallback(async () => {
    const u = driverAuth.currentUser;
    if (!u) return;
    await u.reload().catch(() => {});
    await u.getIdToken(true).catch(() => {});
    setFirebaseUser(driverAuth.currentUser);
    try {
      const snap = await getDoc(doc(db, 'users', u.uid));
      if (snap.exists()) {
        setUserProfile(snap.data() as UserProfile);
      } else {
        await loadDriverProfile(u);
      }
    } catch (err) {
      console.warn('Driver profile refresh warning:', err);
    }
  }, [loadDriverProfile]);

  const value = useMemo<DriverContextValue>(
    () => ({
      firebaseUser,
      authReady,
      userProfile,
      isAdmin,
      authModalOpen,
      setAuthModalOpen,
      signInEmail,
      signUpEmail,
      resendVerification,
      logout,
      refreshProfile,
      driverLocation,
      gpsLive,
      gpsError,
      requestGpsLocation,
      routes,
      ranks,
      detectedHubs,
      myTaxis,
      bookings,
      driverDocuments,
      notifications,
      platformConfig,
      dataLoading,
    }),
    [
      firebaseUser,
      authReady,
      userProfile,
      isAdmin,
      authModalOpen,
      signInEmail,
      signUpEmail,
      resendVerification,
      logout,
      refreshProfile,
      driverLocation,
      gpsLive,
      gpsError,
      requestGpsLocation,
      routes,
      ranks,
      detectedHubs,
      myTaxis,
      bookings,
      driverDocuments,
      notifications,
      platformConfig,
      dataLoading,
    ]
  );

  return <DriverContext.Provider value={value}>{children}</DriverContext.Provider>;
}

export function useDriver() {
  const ctx = useContext(DriverContext);
  if (!ctx) throw new Error('useDriver must be used within DriverProvider');
  return ctx;
}
