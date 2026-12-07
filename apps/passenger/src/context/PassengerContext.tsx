import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as Location from 'expo-location';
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
  db,
  DEFAULT_MAP_CENTER,
  DEFAULT_PLATFORM_CONFIG,
  DetectedTransitHub,
  detectNearbyTransitHubs,
  ensureUserProfile,
  PlatformConfig,
  reverseGeocodePoint,
  SeatBooking,
  SeatReservation,
  TaxiRank,
  TaxiVehicle,
  UserNotification,
  UserProfile,
} from '@drixgo/shared';
import { passengerAuth } from '../firebase';

interface PassengerContextValue {
  firebaseUser: User | null;
  authReady: boolean;
  userProfile: UserProfile | null;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (name: string, phone: string, email: string, password: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;

  userLocation: { lat: number; lng: number };
  locationLabel: string;
  gpsLive: boolean;
  gpsError: string | null;
  requestGpsLocation: () => Promise<void>;

  detectedHubs: DetectedTransitHub[];
  hubsLoading: boolean;
  refreshNearbyHubs: () => Promise<void>;

  taxis: TaxiVehicle[];
  bookings: SeatBooking[];
  seatReservations: SeatReservation[];
  notifications: UserNotification[];
  platformConfig: PlatformConfig;
  dataLoading: boolean;
}

const PassengerContext = createContext<PassengerContextValue | null>(null);

export function PassengerProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number }>(DEFAULT_MAP_CENTER);
  const [locationLabel, setLocationLabel] = useState('Current Location');
  const [gpsLive, setGpsLive] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [firestoreRanks, setFirestoreRanks] = useState<TaxiRank[]>([]);
  const [osmHubs, setOsmHubs] = useState<DetectedTransitHub[]>([]);
  const [hubsLoading, setHubsLoading] = useState(false);

  const [taxis, setTaxis] = useState<TaxiVehicle[]>([]);
  const [bookings, setBookings] = useState<SeatBooking[]>([]);
  const [seatReservations, setSeatReservations] = useState<SeatReservation[]>([]);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [platformConfig, setPlatformConfig] = useState<PlatformConfig>(DEFAULT_PLATFORM_CONFIG);
  const [dataLoading, setDataLoading] = useState(true);

  const loadUserProfile = useCallback(async (u: User) => {
    try {
      const profile = await ensureUserProfile({
        uid: u.uid,
        displayName: u.displayName || u.phoneNumber || 'Commuter',
        email: u.email || '',
        phone: u.phoneNumber || '+27 ',
        avatarUrl: u.photoURL || '',
        defaultRole: 'passenger',
      });
      setUserProfile(profile);
    } catch (err) {
      console.warn('Deferred passenger profile sync:', err);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(passengerAuth, async (u) => {
      setFirebaseUser(u);
      if (u) {
        await loadUserProfile(u);
      } else {
        setUserProfile(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [loadUserProfile]);

  const loadHubsForCoords = useCallback(async (coords: { lat: number; lng: number }) => {
    setHubsLoading(true);
    try {
      const found = await detectNearbyTransitHubs(coords, 8000);
      setOsmHubs(found);
    } finally {
      setHubsLoading(false);
    }
  }, []);

  const requestGpsLocation = useCallback(async () => {
    try {
      setGpsError(null);
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setGpsLive(false);
        setGpsError('Enable location permission to detect nearby taxis, ranks, and bus stations.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      setUserLocation(coords);
      setGpsLive(true);

      // Reverse geocode actual street/suburb & auto-detect real nearby taxi ranks/bus stations
      void (async () => {
        try {
          const places = await Location.reverseGeocodeAsync({
            latitude: coords.lat,
            longitude: coords.lng,
          });
          const first = places[0];
          const label = first
            ? [first.street, first.district || first.subregion, first.city]
                .filter(Boolean)
                .slice(0, 2)
                .join(', ')
            : '';
          if (label) {
            setLocationLabel(label);
          } else {
            const fallback = await reverseGeocodePoint(coords);
            setLocationLabel(fallback);
          }
        } catch {
          const fallback = await reverseGeocodePoint(coords);
          setLocationLabel(fallback);
        }
      })();

      void loadHubsForCoords(coords);
    } catch {
      setGpsLive(false);
      setGpsError('Could not lock GPS signal — tap the locate button to retry.');
    }
  }, [loadHubsForCoords]);

  useEffect(() => {
    void requestGpsLocation();
  }, [requestGpsLocation]);

  const refreshNearbyHubs = useCallback(async () => {
    await loadHubsForCoords(userLocation);
  }, [loadHubsForCoords, userLocation]);

  // Real-time Firestore approved taxis, custom ranks, platformConfig
  useEffect(() => {
    if (!authReady) return;

    const unsubRanks = onSnapshot(
      query(collection(db, 'ranks'), where('active', '==', true), limit(100)),
      (snap) => setFirestoreRanks(snap.docs.map((d) => d.data() as TaxiRank)),
      (err) => console.warn('Ranks listener warning:', err.message)
    );

    const unsubTaxis = onSnapshot(
      query(collection(db, 'taxis'), where('verificationStatus', '==', 'approved'), limit(100)),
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
        if (snap.exists()) setPlatformConfig(snap.data() as PlatformConfig);
      },
      (err) => console.warn('Platform config warning:', err.message)
    );

    return () => {
      unsubRanks();
      unsubTaxis();
      unsubConfig();
    };
  }, [authReady]);

  // Merge auto-detected OSM taxi ranks / bus stations + any operator-added Firestore ranks
  const detectedHubs = useMemo<DetectedTransitHub[]>(() => {
    const customHubs: DetectedTransitHub[] = firestoreRanks.map((r) => ({
      id: r.id,
      name: r.name,
      kind: 'taxi_rank',
      address: `${r.address}${r.city ? `, ${r.city}` : ''}`,
      lat: r.lat,
      lng: r.lng,
      source: 'firestore',
    }));
    return [...customHubs, ...osmHubs];
  }, [firestoreRanks, osmHubs]);

  const uid = firebaseUser?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) {
      setBookings([]);
      setSeatReservations([]);
      setNotifications([]);
      return;
    }

    const unsubBookings = onSnapshot(
      query(collection(db, 'bookings'), where('passengerUid', '==', uid), limit(50)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as SeatBooking)
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setBookings(list);
      },
      (err) => console.warn('Bookings listener warning:', err.message)
    );

    const unsubSeatReservations = onSnapshot(
      query(collection(db, 'seatReservations'), where('status', '==', 'active'), limit(500)),
      (snap) => setSeatReservations(snap.docs.map((d) => d.data() as SeatReservation)),
      (err) => console.warn('Seat reservation listener warning:', err.message)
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
      unsubBookings();
      unsubSeatReservations();
      unsubNotifs();
    };
  }, [authReady, uid]);

  const signInEmail = useCallback(async (email: string, password: string) => {
    const cred = await signInWithEmailAndPassword(passengerAuth, email.trim(), password);
    await cred.user.getIdToken(true).catch(() => {});
    setAuthModalOpen(false);
  }, []);

  const signUpEmail = useCallback(
    async (name: string, phone: string, email: string, password: string) => {
      const cred = await createUserWithEmailAndPassword(passengerAuth, email.trim(), password);
      await updateProfile(cred.user, { displayName: name.trim() });
      await cred.user.getIdToken(true).catch(() => {});
      await sendEmailVerification(cred.user).catch(() => {});
      try {
        const profile = await ensureUserProfile({
          uid: cred.user.uid,
          displayName: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          defaultRole: 'passenger',
        });
        setUserProfile(profile);
      } catch (err) {
        console.warn('Deferred passenger profile write:', err);
      }
      setAuthModalOpen(false);
    },
    []
  );

  const resendVerification = useCallback(async () => {
    if (passengerAuth.currentUser) {
      await sendEmailVerification(passengerAuth.currentUser);
    }
  }, []);

  const logout = useCallback(async () => {
    await signOut(passengerAuth);
  }, []);

  const refreshProfile = useCallback(async () => {
    const u = passengerAuth.currentUser;
    if (!u) return;
    await u.reload().catch(() => {});
    await u.getIdToken(true).catch(() => {});
    setFirebaseUser(passengerAuth.currentUser);
    try {
      const snap = await getDoc(doc(db, 'users', u.uid));
      if (snap.exists()) {
        setUserProfile(snap.data() as UserProfile);
      } else {
        await loadUserProfile(u);
      }
    } catch (err) {
      console.warn('Profile refresh warning:', err);
    }
  }, [loadUserProfile]);

  const value = useMemo<PassengerContextValue>(
    () => ({
      firebaseUser,
      authReady,
      userProfile,
      authModalOpen,
      setAuthModalOpen,
      signInEmail,
      signUpEmail,
      resendVerification,
      logout,
      refreshProfile,
      userLocation,
      locationLabel,
      gpsLive,
      gpsError,
      requestGpsLocation,
      detectedHubs,
      hubsLoading,
      refreshNearbyHubs,
      taxis,
      bookings,
      seatReservations,
      notifications,
      platformConfig,
      dataLoading,
    }),
    [
      firebaseUser,
      authReady,
      userProfile,
      authModalOpen,
      signInEmail,
      signUpEmail,
      resendVerification,
      logout,
      refreshProfile,
      userLocation,
      locationLabel,
      gpsLive,
      gpsError,
      requestGpsLocation,
      detectedHubs,
      hubsLoading,
      refreshNearbyHubs,
      taxis,
      bookings,
      seatReservations,
      notifications,
      platformConfig,
      dataLoading,
    ]
  );

  return <PassengerContext.Provider value={value}>{children}</PassengerContext.Provider>;
}

export function usePassenger() {
  const ctx = useContext(PassengerContext);
  if (!ctx) throw new Error('usePassenger must be used within PassengerProvider');
  return ctx;
}
