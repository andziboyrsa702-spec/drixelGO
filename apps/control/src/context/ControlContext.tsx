import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  ConfirmationResult,
  getAuth,
  onAuthStateChanged,
  RecaptchaVerifier,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  AuditLog,
  BOOTSTRAPPED_ADMIN_EMAIL,
  createGoogleAuthProvider,
  db,
  DEFAULT_MAP_CENTER,
  DEFAULT_PLATFORM_CONFIG,
  DriverDocument,
  ensureUserProfile,
  firebaseApp,
  IncidentReport,
  initializePlatformDefaults,
  PlatformConfig,
  registerAuth,
  SeatBooking,
  TaxiRank,
  TaxiRoute,
  TaxiVehicle,
  UserNotification,
  UserProfile,
} from '@drixgo/shared';

const auth = registerAuth(getAuth(firebaseApp));
const googleAuthProvider = createGoogleAuthProvider();

interface ControlContextValue {
  firebaseUser: User | null;
  authReady: boolean;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  signInGoogle: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  startPhoneSignIn: (phoneE164: string, containerId: string) => Promise<ConfirmationResult>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;

  userLocation: { lat: number; lng: number };
  routes: TaxiRoute[];
  ranks: TaxiRank[];
  taxis: TaxiVehicle[];
  bookings: SeatBooking[];
  notifications: UserNotification[];
  driverDocuments: DriverDocument[];
  incidents: IncidentReport[];
  allUsers: UserProfile[];
  auditLogs: AuditLog[];
  platformConfig: PlatformConfig;
  dataLoading: boolean;

  seeding: boolean;
  seedNetworkData: () => Promise<number>;
}

const ControlContext = createContext<ControlContextValue | null>(null);

export function ControlProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number }>(DEFAULT_MAP_CENTER);

  const [routes, setRoutes] = useState<TaxiRoute[]>([]);
  const [ranks, setRanks] = useState<TaxiRank[]>([]);
  const [taxis, setTaxis] = useState<TaxiVehicle[]>([]);
  const [bookings, setBookings] = useState<SeatBooking[]>([]);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [driverDocuments, setDriverDocuments] = useState<DriverDocument[]>([]);
  const [incidents, setIncidents] = useState<IncidentReport[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [platformConfig, setPlatformConfig] = useState<PlatformConfig>(DEFAULT_PLATFORM_CONFIG);
  const [dataLoading, setDataLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);

  // Center map on the operator's actual browser geolocation when allowed
  useEffect(() => {
    if (!('geolocation' in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {},
      { enableHighAccuracy: false, timeout: 6000 }
    );
  }, []);

  const checkAndLoadProfile = useCallback(async (u: User) => {
    const bootstrapped =
      Boolean(u.emailVerified) &&
      u.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

    let adminDocExists = false;
    try {
      const adminSnap = await getDoc(doc(db, 'admins', u.uid));
      adminDocExists = adminSnap.exists();
    } catch {
      adminDocExists = false;
    }

    const adminFlag = bootstrapped || adminDocExists;
    setIsAdmin(adminFlag);

    try {
      const profile = await ensureUserProfile({
        uid: u.uid,
        displayName: u.displayName || u.phoneNumber || 'Operator',
        email: u.email || '',
        phone: u.phoneNumber || '+27 ',
        avatarUrl: u.photoURL || '',
        isAdminUser: adminFlag,
      });
      setUserProfile(profile);
    } catch (err) {
      console.warn('Could not sync operator profile:', err);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setFirebaseUser(u);
      if (u) {
        await checkAndLoadProfile(u);
      } else {
        setUserProfile(null);
        setIsAdmin(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [checkAndLoadProfile]);

  useEffect(() => {
    if (!authReady) return;

    const routesQ = isAdmin
      ? query(collection(db, 'routes'), limit(100))
      : query(collection(db, 'routes'), where('active', '==', true), limit(100));

    const ranksQ = isAdmin
      ? query(collection(db, 'ranks'), limit(100))
      : query(collection(db, 'ranks'), where('active', '==', true), limit(100));

    const taxisQ = isAdmin
      ? query(collection(db, 'taxis'), limit(100))
      : query(collection(db, 'taxis'), where('verificationStatus', '==', 'approved'), limit(100));

    const unsubRoutes = onSnapshot(
      routesQ,
      (snap) => setRoutes(snap.docs.map((d) => d.data() as TaxiRoute)),
      (err) => console.warn('Routes listener warning:', err.message)
    );

    const unsubRanks = onSnapshot(
      ranksQ,
      (snap) => setRanks(snap.docs.map((d) => d.data() as TaxiRank)),
      (err) => console.warn('Ranks listener warning:', err.message)
    );

    const unsubTaxis = onSnapshot(
      taxisQ,
      (snap) => {
        setTaxis(snap.docs.map((d) => d.data() as TaxiVehicle));
        setDataLoading(false);
      },
      (err) => {
        setDataLoading(false);
        console.warn('Taxis listener warning:', err.message);
      }
    );

    const unsubConfig = onSnapshot(
      doc(db, 'platformConfig', 'default'),
      (snap) => {
        if (snap.exists()) {
          setPlatformConfig(snap.data() as PlatformConfig);
        }
      },
      (err) => console.warn('Config listener warning:', err.message)
    );

    return () => {
      unsubRoutes();
      unsubRanks();
      unsubTaxis();
      unsubConfig();
    };
  }, [authReady, isAdmin]);

  const uid = firebaseUser?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) {
      setBookings([]);
      setNotifications([]);
      setDriverDocuments([]);
      setIncidents([]);
      setAllUsers([]);
      setAuditLogs([]);
      return;
    }

    const unsubs: Array<() => void> = [];

    if (isAdmin) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'bookings'), orderBy('createdAt', 'desc'), limit(100)),
          (snap) => setBookings(snap.docs.map((d) => d.data() as SeatBooking)),
          (err) => console.warn('Bookings listener warning:', err.message)
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'driverDocuments'), limit(100)),
          (snap) => setDriverDocuments(snap.docs.map((d) => d.data() as DriverDocument)),
          (err) => console.warn('Driver docs listener warning:', err.message)
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'incidents'), orderBy('createdAt', 'desc'), limit(100)),
          (snap) => setIncidents(snap.docs.map((d) => d.data() as IncidentReport)),
          (err) => console.warn('Incidents listener warning:', err.message)
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'users'), limit(100)),
          (snap) => setAllUsers(snap.docs.map((d) => d.data() as UserProfile)),
          (err) => console.warn('Users listener warning:', err.message)
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(100)),
          (snap) => setAuditLogs(snap.docs.map((d) => d.data() as AuditLog)),
          (err) => console.warn('Audit logs listener warning:', err.message)
        )
      );
    }

    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), where('recipientUid', '==', uid), limit(30)),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as UserNotification)
            .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
          setNotifications(list);
        },
        (err) => console.warn('Notifications listener warning:', err.message)
      )
    );

    return () => unsubs.forEach((fn) => fn());
  }, [authReady, uid, isAdmin]);

  const signInGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleAuthProvider);
    setAuthModalOpen(false);
  }, []);

  const signInEmail = useCallback(async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
    setAuthModalOpen(false);
  }, []);

  const startPhoneSignIn = useCallback(async (phoneE164: string, containerId: string) => {
    const verifier = new RecaptchaVerifier(auth, containerId, { size: 'invisible' });
    return signInWithPhoneNumber(auth, phoneE164, verifier);
  }, []);

  const logout = useCallback(async () => {
    await signOut(auth);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload().catch(() => {});
    await auth.currentUser.getIdToken(true).catch(() => {});
    const snap = await getDoc(doc(db, 'users', auth.currentUser.uid));
    if (snap.exists()) {
      setUserProfile(snap.data() as UserProfile);
    }
  }, []);

  const seedNetworkData = useCallback(async () => {
    if (!firebaseUser || !isAdmin) {
      throw new Error('Administrator sign-in required.');
    }
    setSeeding(true);
    try {
      return await initializePlatformDefaults(
        firebaseUser.uid,
        firebaseUser.email || BOOTSTRAPPED_ADMIN_EMAIL
      );
    } finally {
      setSeeding(false);
    }
  }, [firebaseUser, isAdmin]);

  const value = useMemo<ControlContextValue>(
    () => ({
      firebaseUser,
      authReady,
      userProfile,
      isAdmin,
      authModalOpen,
      setAuthModalOpen,
      signInGoogle,
      signInEmail,
      startPhoneSignIn,
      logout,
      refreshProfile,
      userLocation,
      routes,
      ranks,
      taxis,
      bookings,
      notifications,
      driverDocuments,
      incidents,
      allUsers,
      auditLogs,
      platformConfig,
      dataLoading,
      seeding,
      seedNetworkData,
    }),
    [
      firebaseUser,
      authReady,
      userProfile,
      isAdmin,
      authModalOpen,
      signInGoogle,
      signInEmail,
      startPhoneSignIn,
      logout,
      refreshProfile,
      userLocation,
      routes,
      ranks,
      taxis,
      bookings,
      notifications,
      driverDocuments,
      incidents,
      allUsers,
      auditLogs,
      platformConfig,
      dataLoading,
      seeding,
      seedNetworkData,
    ]
  );

  return <ControlContext.Provider value={value}>{children}</ControlContext.Provider>;
}

export function useControl() {
  const ctx = useContext(ControlContext);
  if (!ctx) throw new Error('useControl must be used within ControlProvider');
  return ctx;
}
