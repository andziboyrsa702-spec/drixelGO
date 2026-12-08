import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as Location from 'expo-location';
import { registerDrixgoPushToken, unregisterDrixgoPushToken } from '../pushNotifications';
import { stopDriverBackgroundLocation } from '../backgroundLocation';
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_PLATFORM_CONFIG,
  DetectedTransitHub,
  detectNearbyTransitHubs,
  DrixAuthUser,
  DriverDocument,
  ensureUserProfile,
  getSupabasePlatformConfig,
  getSupabaseProfile,
  getSupabaseSession,
  isSupabaseConfigured,
  listSupabaseBookings,
  listSupabaseDriverDocuments,
  listSupabaseNotifications,
  listSupabaseRanks,
  listSupabaseRoutes,
  listSupabaseVehicles,
  onSupabaseAuthStateChange,
  PlatformConfig,
  SeatBooking,
  subscribeSupabaseTable,
  supabaseRefreshUser,
  supabaseResendVerification,
  supabaseResetPassword,
  supabaseSignIn,
  supabaseSignOut,
  supabaseSignUp,
  TaxiRank,
  TaxiRoute,
  TaxiVehicle,
  toDrixAuthUser,
  updateTaxiOccupancyAtomic,
  UserNotification,
  UserProfile,
} from '@drixgo/shared';

interface DriverContextValue {
  authUser: DrixAuthUser | null;
  authReady: boolean;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (name: string, phone: string, email: string, password: string) => Promise<{ needsEmailVerification: boolean }>;
  resendVerification: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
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
  const [authUser, setAuthUser] = useState<DrixAuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const pushTokenRef = useRef<string | null>(null);

  const isAdmin = userProfile?.role === 'admin' && userProfile?.status === 'active';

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

  const loadDriverProfile = useCallback(async (u: DrixAuthUser) => {
    try {
      const profile = await ensureUserProfile({
        uid: u.uid,
        displayName: u.displayName || u.phone || 'Driver',
        email: u.email || '',
        phone: u.phone || '',
      });
      setUserProfile(profile);
    } catch (err) {
      console.warn('Deferred driver profile sync:', err);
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
          await loadDriverProfile(user);
        } else {
          setUserProfile(null);
        }
        setAuthReady(true);
      })
      .catch((err) => {
        console.warn('Initial driver session check failed:', err);
        if (mounted) setAuthReady(true);
      });

    const { data: { subscription } } = onSupabaseAuthStateChange((_event, session) => {
      const user = toDrixAuthUser(session?.user ?? null);
      setAuthUser(user);
      if (user) {
        void loadDriverProfile(user);
      } else {
        setUserProfile(null);
      }
      setAuthReady(true);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadDriverProfile]);

  useEffect(() => {
    if (!authUser?.uid) return;
    registerDrixgoPushToken()
      .then((token) => {
        if (token) pushTokenRef.current = token;
      })
      .catch((error) => {
        console.warn('Driver push registration unavailable:', error);
      });
  }, [authUser?.uid]);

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

  const uid = authUser?.uid ?? null;
  const userRole = userProfile?.role;

  useEffect(() => {
    if (!authReady) return;
    if (!uid || !isSupabaseConfigured()) {
      setRoutes([]);
      setRanks([]);
      setMyTaxis([]);
      setBookings([]);
      setDriverDocuments([]);
      setNotifications([]);
      setPlatformConfig(DEFAULT_PLATFORM_CONFIG);
      setDataLoading(false);
      return;
    }

    let active = true;
    setDataLoading(true);

    const isOperator = userRole === 'operator';

    const refreshRoutes = () => {
      listSupabaseRoutes(true)
        .then((list) => {
          if (active) setRoutes(list);
        })
        .catch((err) => console.warn('Routes fetch warning:', err));
    };

    const refreshRanks = () => {
      listSupabaseRanks(true)
        .then((list) => {
          if (active) setRanks(list);
        })
        .catch((err) => console.warn('Ranks fetch warning:', err));
    };

    const refreshConfig = () => {
      getSupabasePlatformConfig()
        .then((cfg) => {
          if (active && cfg) setPlatformConfig(cfg);
        })
        .catch((err) => console.warn('Platform config warning:', err));
    };

    const refreshTaxis = () => {
      const opts = isAdmin
        ? {}
        : isOperator
          ? { operatorUid: uid }
          : { driverUid: uid };
      listSupabaseVehicles(opts)
        .then((list) => {
          if (active) {
            setMyTaxis(list);
            setDataLoading(false);
          }
        })
        .catch((err) => {
          if (active) setDataLoading(false);
          console.warn('Taxis fetch warning:', err);
        });
    };

    const refreshBookings = () => {
      const opts = isAdmin
        ? { limit: 100 }
        : isOperator
          ? { operatorUid: uid, limit: 50 }
          : { driverUid: uid, limit: 50 };
      listSupabaseBookings(opts)
        .then((list) => {
          if (active) setBookings(list);
        })
        .catch((err) => console.warn('Bookings fetch warning:', err));
    };

    const refreshDocs = () => {
      listSupabaseDriverDocuments(isAdmin ? undefined : uid)
        .then((list) => {
          if (active) setDriverDocuments(list);
        })
        .catch((err) => console.warn('Driver docs fetch warning:', err));
    };

    const refreshNotifs = () => {
      listSupabaseNotifications(uid, 30)
        .then((list) => {
          if (active) setNotifications(list);
        })
        .catch((err) => console.warn('Notifications fetch warning:', err));
    };

    const refreshOwnProfile = () => {
      getSupabaseProfile(uid)
        .then((p) => {
          if (active && p) setUserProfile(p);
        })
        .catch(() => {});
    };

    refreshRoutes();
    refreshRanks();
    refreshConfig();
    refreshTaxis();
    refreshBookings();
    refreshDocs();
    refreshNotifs();

    const unsubRoutes = subscribeSupabaseTable('routes', refreshRoutes);
    const unsubRanks = subscribeSupabaseTable('ranks', refreshRanks);
    const unsubConfig = subscribeSupabaseTable('platform_config', refreshConfig);
    const unsubTaxis = subscribeSupabaseTable(
      'vehicles',
      refreshTaxis,
      isAdmin ? undefined : isOperator ? { column: 'operator_uid', value: uid } : { column: 'driver_uid', value: uid }
    );
    const unsubBookings = subscribeSupabaseTable(
      'bookings',
      refreshBookings,
      isAdmin ? undefined : isOperator ? { column: 'operator_uid', value: uid } : { column: 'driver_uid', value: uid }
    );
    const unsubDocs = subscribeSupabaseTable(
      'driver_documents',
      refreshDocs,
      isAdmin ? undefined : { column: 'driver_uid', value: uid }
    );
    const unsubNotifs = subscribeSupabaseTable('notifications', refreshNotifs, {
      column: 'recipient_uid',
      value: uid,
    });
    const unsubProfile = subscribeSupabaseTable('profiles', refreshOwnProfile, {
      column: 'id',
      value: uid,
    });

    return () => {
      active = false;
      unsubRoutes();
      unsubRanks();
      unsubConfig();
      unsubTaxis();
      unsubBookings();
      unsubDocs();
      unsubNotifs();
      unsubProfile();
    };
  }, [authReady, uid, isAdmin, userRole]);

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
          console.warn('Deferred driver profile sync:', err);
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
    await Promise.all(
      myTaxis
        .filter((taxi) => taxi.isOnline)
        .map((taxi) =>
          updateTaxiOccupancyAtomic(taxi.id, () => ({
            isOnline: false,
            acceptingRequests: false,
          })).catch(() => undefined)
        )
    );
    await stopDriverBackgroundLocation().catch(() => undefined);
    if (pushTokenRef.current) {
      await unregisterDrixgoPushToken(pushTokenRef.current).catch(() => undefined);
      pushTokenRef.current = null;
    }
    await supabaseSignOut();
  }, [myTaxis]);

  const refreshProfile = useCallback(async () => {
    const refreshed = await supabaseRefreshUser();
    if (!refreshed) return;
    setAuthUser(refreshed);
    try {
      const profile = await getSupabaseProfile(refreshed.uid);
      if (profile) {
        setUserProfile(profile);
      } else {
        await loadDriverProfile(refreshed);
      }
    } catch (err) {
      console.warn('Driver profile refresh warning:', err);
    }
  }, [loadDriverProfile]);

  const value = useMemo<DriverContextValue>(
    () => ({
      authUser,
      authReady,
      userProfile,
      isAdmin,
      authModalOpen,
      setAuthModalOpen,
      signInEmail,
      signUpEmail,
      resendVerification,
      sendPasswordReset,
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
      authUser,
      authReady,
      userProfile,
      isAdmin,
      authModalOpen,
      signInEmail,
      signUpEmail,
      resendVerification,
      sendPasswordReset,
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
