import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  AuditLog,
  DEFAULT_MAP_CENTER,
  DEFAULT_PLATFORM_CONFIG,
  DriverDocument,
  DrixAuthUser,
  ensureUserProfile,
  getSupabasePlatformConfig,
  getSupabaseProfile,
  getSupabaseSession,
  IncidentReport,
  initializePlatformDefaults,
  isSupabaseConfigured,
  listSupabaseAuditLogs,
  listSupabaseBookings,
  listSupabaseDriverDocuments,
  listSupabaseIncidents,
  listSupabaseNotifications,
  listSupabasePayments,
  listSupabaseRanks,
  listSupabaseRoutes,
  listSupabaseUsers,
  listSupabaseVehicles,
  onSupabaseAuthStateChange,
  PaymentRecord,
  PlatformConfig,
  SeatBooking,
  subscribeSupabaseTable,
  supabaseRefreshUser,
  supabaseResetPassword,
  supabaseSignIn,
  supabaseSignInWithGoogle,
  supabaseSignOut,
  TaxiRank,
  TaxiRoute,
  TaxiVehicle,
  toDrixAuthUser,
  UserNotification,
  UserProfile,
} from '@drixgo/shared';

interface ControlContextValue {
  authUser: DrixAuthUser | null;
  authReady: boolean;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  signInGoogle: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;

  userLocation: { lat: number; lng: number };
  routes: TaxiRoute[];
  ranks: TaxiRank[];
  taxis: TaxiVehicle[];
  bookings: SeatBooking[];
  payments: PaymentRecord[];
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
  const [authUser, setAuthUser] = useState<DrixAuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number }>(DEFAULT_MAP_CENTER);

  const [routes, setRoutes] = useState<TaxiRoute[]>([]);
  const [ranks, setRanks] = useState<TaxiRank[]>([]);
  const [taxis, setTaxis] = useState<TaxiVehicle[]>([]);
  const [bookings, setBookings] = useState<SeatBooking[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [driverDocuments, setDriverDocuments] = useState<DriverDocument[]>([]);
  const [incidents, setIncidents] = useState<IncidentReport[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [platformConfig, setPlatformConfig] = useState<PlatformConfig>(DEFAULT_PLATFORM_CONFIG);
  const [dataLoading, setDataLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);

  // Trusted database role check (enforced server-side by PostgreSQL RLS and is_admin())
  const isAdmin = Boolean(userProfile && userProfile.role === 'admin' && userProfile.status === 'active');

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

  const loadOperatorProfile = useCallback(async (u: DrixAuthUser) => {
    try {
      const profile = await ensureUserProfile({
        uid: u.uid,
        displayName: u.displayName || u.phone || 'Operator',
        email: u.email || '',
        phone: u.phone || '',
      });
      setUserProfile(profile);
    } catch (err) {
      console.warn('Could not sync operator profile:', err);
      setUserProfile(null);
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
          await loadOperatorProfile(user);
        } else {
          setUserProfile(null);
        }
        setAuthReady(true);
      })
      .catch((err) => {
        console.warn('Initial Control session check failed:', err);
        if (mounted) setAuthReady(true);
      });

    const { data: { subscription } } = onSupabaseAuthStateChange((_event, session) => {
      const user = toDrixAuthUser(session?.user ?? null);
      setAuthUser(user);
      if (user) {
        void loadOperatorProfile(user);
      } else {
        setUserProfile(null);
      }
      setAuthReady(true);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadOperatorProfile]);

  const uid = authUser?.uid ?? null;

  // Authenticated Control data & realtime subscriptions
  useEffect(() => {
    if (!authReady) return;
    if (!uid || !isSupabaseConfigured()) {
      setRoutes([]);
      setRanks([]);
      setTaxis([]);
      setBookings([]);
      setPayments([]);
      setDriverDocuments([]);
      setIncidents([]);
      setAllUsers([]);
      setAuditLogs([]);
      setNotifications([]);
      setPlatformConfig(DEFAULT_PLATFORM_CONFIG);
      setDataLoading(false);
      return;
    }

    let active = true;

    const refreshNotifications = () => {
      listSupabaseNotifications(uid, 30)
        .then((list) => {
          if (active) setNotifications(list);
        })
        .catch((err) => console.warn('Notifications fetch warning:', err));
    };

    refreshNotifications();
    const unsubNotifs = subscribeSupabaseTable('notifications', refreshNotifications, {
      column: 'recipient_uid',
      value: uid,
    });

    if (!isAdmin) {
      setRoutes([]);
      setRanks([]);
      setTaxis([]);
      setBookings([]);
      setPayments([]);
      setDriverDocuments([]);
      setIncidents([]);
      setAllUsers([]);
      setAuditLogs([]);
      setDataLoading(false);
      return () => {
        active = false;
        unsubNotifs();
      };
    }

    setDataLoading(true);

    const refreshRoutes = () => {
      listSupabaseRoutes(false)
        .then((list) => { if (active) setRoutes(list); })
        .catch((err) => console.warn('Routes warning:', err));
    };
    const refreshRanks = () => {
      listSupabaseRanks(false)
        .then((list) => { if (active) setRanks(list); })
        .catch((err) => console.warn('Ranks warning:', err));
    };
    const refreshTaxis = () => {
      listSupabaseVehicles({})
        .then((list) => {
          if (active) {
            setTaxis(list);
            setDataLoading(false);
          }
        })
        .catch((err) => {
          if (active) setDataLoading(false);
          console.warn('Taxis warning:', err);
        });
    };
    const refreshConfig = () => {
      getSupabasePlatformConfig()
        .then((cfg) => { if (active && cfg) setPlatformConfig(cfg); })
        .catch((err) => console.warn('Platform config warning:', err));
    };
    const refreshBookings = () => {
      listSupabaseBookings({ limit: 100 })
        .then((list) => { if (active) setBookings(list); })
        .catch((err) => console.warn('Bookings warning:', err));
    };
    const refreshPayments = () => {
      listSupabasePayments(100)
        .then((list) => { if (active) setPayments(list); })
        .catch((err) => console.warn('Payments warning:', err));
    };
    const refreshDocs = () => {
      listSupabaseDriverDocuments()
        .then((list) => { if (active) setDriverDocuments(list); })
        .catch((err) => console.warn('Driver docs warning:', err));
    };
    const refreshIncidents = () => {
      listSupabaseIncidents(100)
        .then((list) => { if (active) setIncidents(list); })
        .catch((err) => console.warn('Incidents warning:', err));
    };
    const refreshUsers = () => {
      listSupabaseUsers(100)
        .then((list) => { if (active) setAllUsers(list); })
        .catch((err) => console.warn('Users warning:', err));
    };
    const refreshAudit = () => {
      listSupabaseAuditLogs(100)
        .then((list) => { if (active) setAuditLogs(list); })
        .catch((err) => console.warn('Audit logs warning:', err));
    };

    refreshRoutes();
    refreshRanks();
    refreshTaxis();
    refreshConfig();
    refreshBookings();
    refreshPayments();
    refreshDocs();
    refreshIncidents();
    refreshUsers();
    refreshAudit();

    const unsubs = [
      unsubNotifs,
      subscribeSupabaseTable('routes', refreshRoutes),
      subscribeSupabaseTable('ranks', refreshRanks),
      subscribeSupabaseTable('vehicles', refreshTaxis),
      subscribeSupabaseTable('platform_config', refreshConfig),
      subscribeSupabaseTable('bookings', refreshBookings),
      subscribeSupabaseTable('payments', refreshPayments),
      subscribeSupabaseTable('driver_documents', refreshDocs),
      subscribeSupabaseTable('incidents', refreshIncidents),
      subscribeSupabaseTable('profiles', refreshUsers),
      subscribeSupabaseTable('audit_logs', refreshAudit),
    ];

    return () => {
      active = false;
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, uid, isAdmin]);

  const signInGoogle = useCallback(async () => {
    const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
    await supabaseSignInWithGoogle(redirectTo);
  }, []);

  const signInEmail = useCallback(async (email: string, password: string) => {
    await supabaseSignIn(email, password);
    setAuthModalOpen(false);
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    if (!email.trim()) throw new Error('Enter your admin email address first.');
    const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
    await supabaseResetPassword(email, redirectTo);
  }, []);

  const logout = useCallback(async () => {
    await supabaseSignOut();
  }, []);

  const refreshProfile = useCallback(async () => {
    const refreshed = await supabaseRefreshUser();
    if (!refreshed) return;
    setAuthUser(refreshed);
    const profile = await getSupabaseProfile(refreshed.uid);
    if (profile) {
      setUserProfile(profile);
    } else {
      await loadOperatorProfile(refreshed);
    }
  }, [loadOperatorProfile]);

  const seedNetworkData = useCallback(async () => {
    if (!authUser || !isAdmin) {
      throw new Error('Sign in with an administrator account to initialize platform settings.');
    }
    setSeeding(true);
    try {
      return await initializePlatformDefaults(authUser.uid, authUser.email || 'admin@drixgo.co.za');
    } finally {
      setSeeding(false);
    }
  }, [authUser, isAdmin]);

  const value = useMemo<ControlContextValue>(
    () => ({
      authUser,
      authReady,
      userProfile,
      isAdmin,
      authModalOpen,
      setAuthModalOpen,
      signInGoogle,
      signInEmail,
      sendPasswordReset,
      logout,
      refreshProfile,
      userLocation,
      routes,
      ranks,
      taxis,
      bookings,
      payments,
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
      authUser,
      authReady,
      userProfile,
      isAdmin,
      authModalOpen,
      signInGoogle,
      signInEmail,
      sendPasswordReset,
      logout,
      refreshProfile,
      userLocation,
      routes,
      ranks,
      taxis,
      bookings,
      payments,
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
