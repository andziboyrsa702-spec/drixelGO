import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as Location from 'expo-location';
import { registerDrixgoPushToken, unregisterDrixgoPushToken } from '../pushNotifications';
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_PLATFORM_CONFIG,
  DetectedTransitHub,
  detectNearbyTransitHubs,
  DrixAuthUser,
  ensureUserProfile,
  getSupabasePlatformConfig,
  getSupabaseProfile,
  getSupabaseSession,
  isSupabaseConfigured,
  listSupabaseBookings,
  listSupabaseNotifications,
  listSupabaseRanks,
  listSupabaseVehicles,
  onSupabaseAuthStateChange,
  PlatformConfig,
  reverseGeocodePoint,
  SeatBooking,
  subscribeSupabaseTable,
  supabaseRefreshUser,
  supabaseResendVerification,
  supabaseResetPassword,
  supabaseSignIn,
  supabaseSignOut,
  supabaseSignUp,
  TaxiRank,
  TaxiVehicle,
  toDrixAuthUser,
  UserNotification,
  UserProfile,
} from '@drixgo/shared';

interface PassengerContextValue {
  authUser: DrixAuthUser | null;
  authReady: boolean;
  userProfile: UserProfile | null;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (name: string, phone: string, email: string, password: string) => Promise<{ needsEmailVerification: boolean }>;
  resendVerification: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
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
  notifications: UserNotification[];
  platformConfig: PlatformConfig;
  dataLoading: boolean;
}

const PassengerContext = createContext<PassengerContextValue | null>(null);

export function PassengerProvider({ children }: { children: React.ReactNode }) {
  const [authUser, setAuthUser] = useState<DrixAuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const pushTokenRef = useRef<string | null>(null);

  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number }>(DEFAULT_MAP_CENTER);
  const [locationLabel, setLocationLabel] = useState('Current Location');
  const [gpsLive, setGpsLive] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [savedRanks, setSavedRanks] = useState<TaxiRank[]>([]);
  const [osmHubs, setOsmHubs] = useState<DetectedTransitHub[]>([]);
  const [hubsLoading, setHubsLoading] = useState(false);

  const [taxis, setTaxis] = useState<TaxiVehicle[]>([]);
  const [bookings, setBookings] = useState<SeatBooking[]>([]);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [platformConfig, setPlatformConfig] = useState<PlatformConfig>(DEFAULT_PLATFORM_CONFIG);
  const [dataLoading, setDataLoading] = useState(true);

  const loadUserProfile = useCallback(async (u: DrixAuthUser) => {
    try {
      const profile = await ensureUserProfile({
        uid: u.uid,
        displayName: u.displayName || u.phone || 'Commuter',
        email: u.email || '',
        phone: u.phone || '',
      });
      setUserProfile(profile);
    } catch (err) {
      console.warn('Deferred passenger profile sync:', err);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      setAuthReady(true);
      setDataLoading(false);
      return;
    }

    let mounted = true;

    getSupabaseSession()
      .then(async (session) => {
        if (!mounted) return;
        const user = toDrixAuthUser(session?.user ?? null);
        setAuthUser(user);
        if (user) {
          await loadUserProfile(user);
        } else {
          setUserProfile(null);
        }
        setAuthReady(true);
      })
      .catch((err) => {
        console.warn('Initial passenger session check failed:', err);
        if (mounted) setAuthReady(true);
      });

    const { data: { subscription } } = onSupabaseAuthStateChange((_event, session) => {
      const user = toDrixAuthUser(session?.user ?? null);
      setAuthUser(user);
      if (user) {
        void loadUserProfile(user);
      } else {
        setUserProfile(null);
      }
      setAuthReady(true);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadUserProfile]);

  useEffect(() => {
    if (!authUser?.uid) return;
    registerDrixgoPushToken()
      .then((token) => {
        if (token) pushTokenRef.current = token;
      })
      .catch((error) => {
        console.warn('Passenger push registration unavailable:', error);
      });
  }, [authUser?.uid]);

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

  const uid = authUser?.uid ?? null;

  // Realtime Supabase subscriptions for authenticated passenger
  useEffect(() => {
    if (!authReady) return;
    if (!uid || !isSupabaseConfigured()) {
      setSavedRanks([]);
      setTaxis([]);
      setBookings([]);
      setNotifications([]);
      setPlatformConfig(DEFAULT_PLATFORM_CONFIG);
      setDataLoading(false);
      return;
    }

    let active = true;
    setDataLoading(true);

    const refreshRanks = () => {
      listSupabaseRanks(true)
        .then((list) => {
          if (active) setSavedRanks(list);
        })
        .catch((err) => console.warn('Ranks fetch warning:', err));
    };

    const refreshTaxis = () => {
      listSupabaseVehicles({ approvedOnly: true })
        .then((list) => {
          if (active) {
            setTaxis(list);
            setDataLoading(false);
          }
        })
        .catch((err) => {
          if (active) setDataLoading(false);
          console.warn('Taxis fetch warning:', err);
        });
    };

    const refreshConfig = () => {
      getSupabasePlatformConfig()
        .then((cfg) => {
          if (active && cfg) setPlatformConfig(cfg);
        })
        .catch((err) => console.warn('Platform config warning:', err));
    };

    const refreshBookings = () => {
      listSupabaseBookings({ passengerUid: uid, limit: 50 })
        .then((list) => {
          if (active) setBookings(list);
        })
        .catch((err) => console.warn('Bookings fetch warning:', err));
    };

    const refreshNotifications = () => {
      listSupabaseNotifications(uid, 30)
        .then((list) => {
          if (active) setNotifications(list);
        })
        .catch((err) => console.warn('Notifications fetch warning:', err));
    };

    refreshRanks();
    refreshTaxis();
    refreshConfig();
    refreshBookings();
    refreshNotifications();

    const unsubRanks = subscribeSupabaseTable('ranks', refreshRanks);
    const unsubTaxis = subscribeSupabaseTable('vehicles', refreshTaxis);
    const unsubConfig = subscribeSupabaseTable('platform_config', refreshConfig);
    const unsubBookings = subscribeSupabaseTable('bookings', refreshBookings, {
      column: 'passenger_uid',
      value: uid,
    });
    const unsubNotifs = subscribeSupabaseTable('notifications', refreshNotifications, {
      column: 'recipient_uid',
      value: uid,
    });

    return () => {
      active = false;
      unsubRanks();
      unsubTaxis();
      unsubConfig();
      unsubBookings();
      unsubNotifs();
    };
  }, [authReady, uid]);

  // Merge auto-detected OSM taxi ranks / bus stations + operator-managed Supabase ranks
  const detectedHubs = useMemo<DetectedTransitHub[]>(() => {
    const customHubs: DetectedTransitHub[] = savedRanks.map((r) => ({
      id: r.id,
      name: r.name,
      kind: 'taxi_rank',
      address: `${r.address}${r.city ? `, ${r.city}` : ''}`,
      lat: r.lat,
      lng: r.lng,
      source: 'database',
    }));
    return [...customHubs, ...osmHubs];
  }, [savedRanks, osmHubs]);

  const signInEmail = useCallback(async (email: string, password: string) => {
    await supabaseSignIn(email, password);
    setAuthModalOpen(false);
  }, []);

  const signUpEmail = useCallback(
    async (name: string, phone: string, email: string, password: string) => {
      const data = await supabaseSignUp(email, password, name, phone);
      const needsEmailVerification = !data.session;
      if (data.session && data.user) {
        try {
          const profile = await ensureUserProfile({
            uid: data.user.id,
            displayName: name.trim(),
            email: email.trim().toLowerCase(),
            phone: phone.trim(),
          });
          setUserProfile(profile);
        } catch (err) {
          console.warn('Deferred passenger profile sync:', err);
        }
        setAuthModalOpen(false);
      }
      return { needsEmailVerification };
    },
    []
  );

  const resendVerification = useCallback(async () => {
    if (!authUser?.email) throw new Error('No email address on this account.');
    await supabaseResendVerification(authUser.email);
  }, [authUser?.email]);

  const sendPasswordReset = useCallback(async (email: string) => {
    if (!email.trim()) throw new Error('Enter your email address first.');
    await supabaseResetPassword(email);
  }, []);

  const logout = useCallback(async () => {
    if (pushTokenRef.current) {
      await unregisterDrixgoPushToken(pushTokenRef.current).catch(() => {});
      pushTokenRef.current = null;
    }
    await supabaseSignOut();
  }, []);

  const refreshProfile = useCallback(async () => {
    const refreshed = await supabaseRefreshUser();
    if (!refreshed) return;
    setAuthUser(refreshed);
    try {
      const profile = await getSupabaseProfile(refreshed.uid);
      if (profile) {
        setUserProfile(profile);
      } else {
        await loadUserProfile(refreshed);
      }
    } catch (err) {
      console.warn('Profile refresh warning:', err);
    }
  }, [loadUserProfile]);

  const value = useMemo<PassengerContextValue>(
    () => ({
      authUser,
      authReady,
      userProfile,
      authModalOpen,
      setAuthModalOpen,
      signInEmail,
      signUpEmail,
      resendVerification,
      sendPasswordReset,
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
      notifications,
      platformConfig,
      dataLoading,
    }),
    [
      authUser,
      authReady,
      userProfile,
      authModalOpen,
      signInEmail,
      signUpEmail,
      resendVerification,
      sendPasswordReset,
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
