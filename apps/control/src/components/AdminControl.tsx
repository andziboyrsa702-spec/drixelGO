import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  MapPin,
  Route,
  Settings,
  Shield,
  Truck,
  Users,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useControl } from '../context/ControlContext.tsx';
import {
  adminDeleteTaxi,
  adminMigrateSeatReservations,
  adminAssignTaxiToOperator,
  adminReviewDriverDocument,
  createSupabaseKycSignedUrl,
  adminSavePlatformConfig,
  adminSaveRank,
  adminSaveRoute,
  adminUpdateIncident,
  adminUpdateTaxiVerification,
  adminUpdateUserStatusOrRole,
  formatTimestamp,
  formatZar,
  getOccupancyMeta,
  timestampToMillis,
} from '@drixgo/shared';
import { LiveTaxiMap } from './LiveTaxiMap.tsx';

type AdminSection =
  | 'overview'
  | 'fleet'
  | 'routes'
  | 'trips'
  | 'incidents'
  | 'users'
  | 'settings';

export function AdminControl() {
  const {
    authUser,
    isAdmin,
    setAuthModalOpen,
    userLocation,
    routes,
    ranks,
    taxis,
    bookings,
    payments,
    driverDocuments,
    incidents,
    allUsers,
    auditLogs,
    platformConfig,
    seeding,
    seedNetworkData,
  } = useControl();

  const [section, setSection] = useState<AdminSection>('overview');
  const [selectedTaxiId, setSelectedTaxiId] = useState<string | null>(null);
  const [tripStatusFilter, setTripStatusFilter] = useState<string>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // New Route Form
  const [routeCode, setRouteCode] = useState('');
  const [routeName, setRouteName] = useState('');
  const [routeOriginRankId, setRouteOriginRankId] = useState('');
  const [routeDestName, setRouteDestName] = useState('');
  const [routeStops, setRouteStops] = useState('');
  const [routeFare, setRouteFare] = useState(22);
  const [routeDuration, setRouteDuration] = useState(25);
  const [routeDist, setRouteDist] = useState(12);

  // New Rank Form
  const [rankName, setRankName] = useState('');
  const [rankCity, setRankCity] = useState('');
  const [rankAddress, setRankAddress] = useState('');
  const [rankLat, setRankLat] = useState(userLocation.lat);
  const [rankLng, setRankLng] = useState(userLocation.lng);
  const [rankBays, setRankBays] = useState(20);

  // Platform Config Editor
  const [cfgCommission, setCfgCommission] = useState(platformConfig.commissionPercent);
  const [cfgCancelFee, setCfgCancelFee] = useState(platformConfig.cancellationFeeAfterArrivalZar);
  const [cfgExpiry, setCfgExpiry] = useState(platformConfig.requestExpirySeconds);
  const [cfgCash, setCfgCash] = useState(platformConfig.cashEnabled);
  const [cfgCard, setCfgCard] = useState(platformConfig.cardEnabled);
  const [cfgDigital, setCfgDigital] = useState(platformConfig.digitalWalletEnabled);
  const [cfgHotline, setCfgHotline] = useState(platformConfig.emergencyHotline);

  useEffect(() => {
    setCfgCommission(platformConfig.commissionPercent);
    setCfgCancelFee(platformConfig.cancellationFeeAfterArrivalZar);
    setCfgExpiry(platformConfig.requestExpirySeconds);
    setCfgCash(platformConfig.cashEnabled);
    setCfgCard(platformConfig.cardEnabled);
    setCfgDigital(platformConfig.digitalWalletEnabled);
    setCfgHotline(platformConfig.emergencyHotline);
  }, [platformConfig]);

  const metrics = useMemo(() => {
    const onlineTaxis = taxis.filter((t) => t.isOnline && t.verificationStatus === 'approved');
    const totalCap = onlineTaxis.reduce((acc, t) => acc + t.capacity, 0);
    const totalOcc = onlineTaxis.reduce((acc, t) => acc + t.occupiedSeats, 0);
    const occupancyPct = totalCap > 0 ? Math.round((totalOcc / totalCap) * 100) : 0;

    const completed = bookings.filter((b) => b.status === 'completed');
    const grossZar = completed.reduce((acc, b) => acc + b.fareZar, 0);
    const platformFeeZar = completed.reduce((acc, b) => acc + b.platformFeeZar, 0);
    const openIncidents = incidents.filter((i) => i.status !== 'resolved').length;
    const pendingDrivers = taxis.filter((t) => t.verificationStatus === 'pending').length;

    const occupancyByTaxi = onlineTaxis.map((t) => ({
      plate: t.registrationPlate,
      occupied: t.occupiedSeats,
      available: t.availableSeats,
    }));

    return {
      onlineCount: onlineTaxis.length,
      totalTaxis: taxis.length,
      totalCap,
      totalOcc,
      occupancyPct,
      grossZar,
      platformFeeZar,
      completedCount: completed.length,
      openIncidents,
      pendingDrivers,
      occupancyByTaxi,
    };
  }, [taxis, bookings, incidents]);

  const operators = useMemo(
    () => allUsers.filter((user) => user.role === 'operator' && user.status === 'active'),
    [allUsers],
  );

  const filteredBookings = useMemo(() => {
    if (tripStatusFilter === 'all') return bookings;
    return bookings.filter((b) => b.status === tripStatusFilter);
  }, [bookings, tripStatusFilter]);

  const runAdminTask = async (key: string, fn: () => Promise<void>, okMsg: string) => {
    setBusy(key);
    setBanner(null);
    try {
      await fn();
      setBanner({ type: 'ok', msg: okMsg });
    } catch (err) {
      setBanner({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Admin operation failed.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Booking ID',
      'Status',
      'Route',
      'Plate',
      'Passenger',
      'Seats',
      'Gross Fare (ZAR)',
      'Platform Fee (ZAR)',
      'Driver Net (ZAR)',
      'Payment Method',
      'Payment Status',
    ];
    const rows = bookings.map((b) => [
      b.id,
      b.status,
      `"${b.routeName.replace(/"/g, '""')}"`,
      b.registrationPlate,
      `"${b.passengerName.replace(/"/g, '""')}"`,
      b.seatsRequested,
      b.fareZar.toFixed(2),
      b.platformFeeZar.toFixed(2),
      b.driverEarningsZar.toFixed(2),
      b.paymentMethod,
      b.paymentStatus,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `drixgo-financial-report-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (!authUser) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 bg-[#F4F6FA]">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-zinc-900 text-white flex items-center justify-center mx-auto">
            <Shield className="w-6 h-6" />
          </div>
          <h1 className="font-display text-2xl font-bold text-zinc-900">DrixGO Control</h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Sign in with your verified administrator account to manage drivers, vehicles, South African taxi routes, ranks, fares, and safety incidents.
          </p>
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="w-full h-12 rounded-xl bg-zinc-900 text-white font-display font-bold text-sm"
          >
            Sign In to DrixGO Control
          </button>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 bg-[#F4F6FA]">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
          <Shield className="w-9 h-9 text-amber-600 mx-auto" />
          <h1 className="font-display text-xl font-bold text-zinc-900">
            Administrator Access Required
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Your signed-in account ({authUser.email || authUser.phone}) has standard commuter/driver permissions. Contact DrixGO Operations to be added to the Control administrators registry.
          </p>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: AdminSection; label: string; icon: React.ReactNode; count?: number }> = [
    { id: 'overview', label: 'Live Monitor', icon: <MapPin className="w-4 h-4" /> },
    { id: 'fleet', label: 'Drivers & Fleet', icon: <Truck className="w-4 h-4" />, count: metrics.pendingDrivers },
    { id: 'routes', label: 'Routes & Ranks', icon: <Route className="w-4 h-4" /> },
    { id: 'trips', label: 'Trips & Finance', icon: <FileSpreadsheet className="w-4 h-4" /> },
    { id: 'incidents', label: 'Safety & Support', icon: <AlertTriangle className="w-4 h-4" />, count: metrics.openIncidents },
    { id: 'users', label: 'Accounts & Audit', icon: <Users className="w-4 h-4" /> },
    { id: 'settings', label: 'Fares & Rules', icon: <Settings className="w-4 h-4" /> },
  ];

  const actorUid = authUser.uid;
  const actorEmail = authUser.email || '';

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden bg-[#F4F6FA]">
      {/* SIDEBAR */}
      <aside className="w-full lg:w-[250px] shrink-0 bg-zinc-900 text-white border-r border-white/10 flex flex-col">
        <div className="px-5 py-4 border-b border-white/10">
          <div className="font-display text-base font-bold tracking-tight">DrixGO Control</div>
          <div className="text-[11px] text-slate-400 truncate mt-0.5">{actorEmail}</div>
        </div>

        <nav className="flex lg:flex-col overflow-x-auto lg:overflow-y-auto p-2.5 gap-1">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                section === item.id
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5">
                {item.icon}
                {item.label}
              </span>
              {item.count !== undefined && item.count > 0 && (
                <span
                  className={`font-mono text-[11px] font-bold tabular-nums ${
                    section === item.id ? 'text-zinc-900' : 'text-emerald-700'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="mt-auto p-3.5 border-t border-white/10 hidden lg:block space-y-2">
          <button
            type="button"
            disabled={seeding}
            onClick={() =>
              void runAdminTask(
                'seed_db',
                async () => {
                  await seedNetworkData();
                },
                'Default platform settings saved to Supabase.'
              )
            }
            className="w-full h-10 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-white flex items-center justify-center gap-2 transition-colors"
          >
            <Database className="w-3.5 h-3.5 text-zinc-300" />
            {seeding ? 'Initializing...' : 'Init Platform Settings'}
          </button>
        </div>
      </aside>

      {/* MAIN ADMIN WORKSPACE */}
      <main className="flex-1 overflow-y-auto p-5 lg:p-7 space-y-6">
        {/* Contextual Workspace Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <div className="text-xs text-slate-500">DrixGO Control / {navItems.find((n) => n.id === section)?.label}</div>
            <h1 className="font-display text-2xl font-bold text-zinc-900 mt-0.5">
              {navItems.find((n) => n.id === section)?.label}
            </h1>
          </div>
          <div className="flex items-center gap-2.5">
            {taxis.length === 0 && (
              <button
                type="button"
                disabled={seeding}
                onClick={() =>
                  void runAdminTask(
                    'seed_top',
                    async () => {
                      await seedNetworkData();
                    },
                    'Default platform settings initialized.'
                  )
                }
                className="h-10 px-4 rounded-lg bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-emerald-800 whitespace-nowrap"
              >
                <Database className="w-4 h-4" />
                {seeding ? 'Initializing...' : 'Init Platform Config'}
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              className="h-10 px-4 rounded-xl bg-zinc-900 text-white text-xs font-semibold flex items-center gap-2 hover:bg-[#27272A] whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-emerald-700" />
              Export CSV Report
            </button>
          </div>
        </div>

        {banner && (
          <div
            className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
              banner.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            <span>{banner.msg}</span>
            <button type="button" onClick={() => setBanner(null)} aria-label="Dismiss message">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* SECTION 1: OVERVIEW & LIVE FLEET MONITOR */}
        {section === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="p-4 rounded-2xl bg-white border border-slate-200">
                <div className="text-xs text-slate-500">Online Fleet</div>
                <div className="font-mono text-2xl font-bold text-zinc-900 tabular-nums mt-1">
                  {metrics.onlineCount} / {metrics.totalTaxis}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  {ranks.length} active ranks · {routes.length} routes
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-white border border-slate-200">
                <div className="text-xs text-slate-500">Live Network Occupancy</div>
                <div className="font-mono text-2xl font-bold text-zinc-900 tabular-nums mt-1">
                  {metrics.occupancyPct}%
                </div>
                <div className="text-[11px] font-mono text-slate-500 tabular-nums mt-1">
                  {metrics.totalOcc} occupied / {metrics.totalCap} seats
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-white border border-slate-200">
                <div className="text-xs text-slate-500">Gross Fare Volume</div>
                <div className="font-mono text-2xl font-bold text-zinc-900 tabular-nums mt-1">
                  {formatZar(metrics.grossZar)}
                </div>
                <div className="text-[11px] font-mono text-emerald-700 tabular-nums mt-1">
                  Platform fees: {formatZar(metrics.platformFeeZar)} ({platformConfig.commissionPercent}%)
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-white border border-slate-200">
                <div className="text-xs text-slate-500">Open Safety & KYC</div>
                <div className="font-mono text-2xl font-bold text-zinc-900 tabular-nums mt-1">
                  {metrics.openIncidents + metrics.pendingDrivers}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  {metrics.openIncidents} incidents · {metrics.pendingDrivers} pending vehicles
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
              <div className="xl:col-span-2 rounded-2xl overflow-hidden border border-slate-200 bg-white h-[420px]">
                <LiveTaxiMap
                  taxis={taxis}
                  ranks={ranks}
                  userLocation={userLocation}
                  selectedTaxiId={selectedTaxiId}
                  onSelectTaxi={(t) => setSelectedTaxiId(t.id)}
                />
              </div>

              <div className="p-5 rounded-2xl border border-slate-200 bg-white flex flex-col">
                <h2 className="font-display text-base font-bold text-zinc-900 mb-1">
                  Live Seat Utilization by Taxi
                </h2>
                <p className="text-xs text-slate-500 mb-4">
                  Occupied vs available seats across online minibus fleet
                </p>
                <div className="flex-1 min-h-[260px]">
                  {metrics.occupancyByTaxi.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={metrics.occupancyByTaxi} layout="vertical">
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis type="number" tick={{ fontSize: 11 }} />
                        <YAxis dataKey="plate" type="category" width={78} tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Bar dataKey="occupied" stackId="a" fill="#18181B" name="Occupied" />
                        <Bar dataKey="available" stackId="a" fill="#15803D" name="Available" />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-slate-400">
                      No online taxis yet.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SECTION 2: DRIVERS, VEHICLES & KYC VERIFICATION */}
        {section === 'fleet' && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h2 className="font-display text-base font-bold text-zinc-900">
                    Registered Minibus Fleet ({taxis.length})
                  </h2>
                  <p className="mt-1 text-[11px] text-slate-500">Seat reservations include requested, accepted and arrived bookings</p>
                </div>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void runAdminTask(
                      'migrate_seats',
                      async () => {
                        const count = await adminMigrateSeatReservations(actorUid, actorEmail);
                        setBanner({ type: 'ok', msg: `Recalculated seat reservations for ${count} vehicles.` });
                      },
                      'Seat reservation counters recalculated.',
                    )
                  }
                  className="rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-bold hover:bg-slate-50 disabled:opacity-50"
                >
                  Recalculate seat holds
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Plate & Vehicle</th>
                      <th className="py-3 px-4 font-semibold">Driver</th>
                      <th className="py-3 px-4 font-semibold">Operator / Fleet</th>
                      <th className="py-3 px-4 font-semibold">Route</th>
                      <th className="py-3 px-4 font-semibold text-right">Seats</th>
                      <th className="py-3 px-4 font-semibold">Verification</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {taxis.map((t) => {
                      const occ = getOccupancyMeta(t.occupancyStatus);
                      return (
                        <tr key={t.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4">
                            <div className="font-mono font-bold text-zinc-900">{t.registrationPlate}</div>
                            <div className="text-[11px] text-slate-500">
                              {t.vehicleModel} ({t.vehicleYear})
                            </div>
                            {t.vehiclePhotoUrl ? (
                              <a href={t.vehiclePhotoUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block">
                                <img src={t.vehiclePhotoUrl} alt={`${t.registrationPlate} vehicle`} className="h-14 w-24 rounded-lg border border-slate-200 object-cover" />
                              </a>
                            ) : (
                              <span className="mt-2 inline-block rounded bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-700">Vehicle photo missing</span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-zinc-900">{t.driverName}</div>
                            <div className="text-[11px] text-slate-500">
                              {t.isOnline ? 'Online' : 'Offline'} · ★ {t.driverRating.toFixed(1)}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <select
                              value={t.operatorUid || ''}
                              disabled={busy !== null}
                              onChange={(event) => {
                                const operatorUid = event.target.value || null;
                                void runAdminTask(
                                  `operator_${t.id}`,
                                  () => adminAssignTaxiToOperator(t.id, operatorUid, actorUid, actorEmail),
                                  operatorUid ? 'Vehicle assigned to operator fleet.' : 'Vehicle removed from operator fleet.',
                                );
                              }}
                              className="max-w-[170px] rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                            >
                              <option value="">Unassigned</option>
                              {operators.map((operator) => (
                                <option key={operator.uid} value={operator.uid}>{operator.displayName}</option>
                              ))}
                            </select>
                            {t.operatorName && <div className="mt-1 text-[10px] text-slate-500">{t.operatorName}</div>}
                          </td>
                          <td className="py-3 px-4 max-w-[200px] truncate text-slate-700">
                            {t.routeName}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            <div className="font-bold text-zinc-900">
                              {t.occupiedSeats}/{t.capacity}
                            </div>
                            <div className={`text-[11px] font-sans font-semibold ${occ.textColor}`}>
                              {t.availableSeats} free
                            </div>
                          </td>
                          <td className="py-3 px-4 capitalize font-semibold text-zinc-900">
                            {t.verificationStatus}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {t.verificationStatus !== 'approved' && (
                                <button
                                  type="button"
                                  disabled={busy !== null}
                                  onClick={() =>
                                    void runAdminTask(
                                      `approve_${t.id}`,
                                      () =>
                                        adminUpdateTaxiVerification(
                                          t.id,
                                          'approved',
                                          actorUid,
                                          actorEmail
                                        ),
                                      `${t.registrationPlate} approved and enabled.`
                                    )
                                  }
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white font-bold hover:bg-emerald-800"
                                >
                                  Approve
                                </button>
                              )}
                              {t.verificationStatus !== 'suspended' && (
                                <button
                                  type="button"
                                  disabled={busy !== null}
                                  onClick={() =>
                                    void runAdminTask(
                                      `suspend_${t.id}`,
                                      () =>
                                        adminUpdateTaxiVerification(
                                          t.id,
                                          'suspended',
                                          actorUid,
                                          actorEmail
                                        ),
                                      `${t.registrationPlate} suspended.`
                                    )
                                  }
                                  className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 font-semibold hover:bg-red-50"
                                >
                                  Suspend
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busy !== null}
                                onClick={() =>
                                  void runAdminTask(
                                    `delete_${t.id}`,
                                    () => adminDeleteTaxi(t.id, actorUid, actorEmail),
                                    `${t.registrationPlate} deleted from Supabase.`
                                  )
                                }
                                className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white font-semibold hover:bg-red-700"
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Driver Licence & Operating Permit Compliance Records */}
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <h2 className="font-display text-base font-bold text-zinc-900">
                  Driver Licences & Operating Permits ({driverDocuments.length})
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-3 px-4 font-semibold">PrDP Number</th>
                      <th className="py-3 px-4 font-semibold">Licence & Permit</th>
                      <th className="py-3 px-4 font-semibold">Association</th>
                      <th className="py-3 px-4 font-semibold">Expiry</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Verify</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {driverDocuments.map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-mono font-bold text-zinc-900">{d.pdpNumber}</td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-zinc-900">{d.licenceCode}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {d.operatingPermitRef}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-600">{d.associationName}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600">
                          <div>{d.licenceExpiry}</div>
                          <div className={`mt-1 text-[10px] font-semibold ${
                            !d.licenceExpiryAt
                              ? 'text-amber-700'
                              : timestampToMillis(d.licenceExpiryAt) >= Date.now()
                                ? 'text-emerald-700'
                                : 'text-red-700'
                          }`}>
                            {!d.licenceExpiryAt
                              ? 'Re-submission required'
                              : timestampToMillis(d.licenceExpiryAt) >= Date.now()
                                ? 'Valid'
                                : 'Expired'}
                          </div>
                        </td>
                        <td className="py-3 px-4 capitalize font-semibold">
                          <div>{d.reviewStatus}</div>
                          {d.privateDocumentPaths && d.privateDocumentPaths.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {d.privateDocumentPaths.map((docPath, idx) => (
                                <button
                                  key={docPath}
                                  type="button"
                                  onClick={() =>
                                    void runAdminTask(
                                      `kyc_view_${d.id}_${idx}`,
                                      async () => {
                                        const signedUrl = await createSupabaseKycSignedUrl(docPath, 300);
                                        window.open(signedUrl, '_blank', 'noopener,noreferrer');
                                      },
                                      'Opened time-limited signed URL for private KYC document.'
                                    )
                                  }
                                  className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[10px] font-semibold text-zinc-800"
                                >
                                  View Doc {idx + 1}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right space-x-1.5">
                          <button
                            type="button"
                            disabled={!d.licenceExpiryAt || timestampToMillis(d.licenceExpiryAt) < Date.now()}
                            title={!d.licenceExpiryAt ? 'This legacy record must be re-submitted with a verifiable expiry date.' : undefined}
                            onClick={() =>
                              void runAdminTask(
                                `doc_ok_${d.id}`,
                                () =>
                                  adminReviewDriverDocument(
                                    d.id,
                                    'verified',
                                    'Verified by DrixGO Control',
                                    actorUid,
                                    actorEmail
                                  ),
                                `Verified PrDP ${d.pdpNumber}.`
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            Verify
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void runAdminTask(
                                `doc_rej_${d.id}`,
                                () =>
                                  adminReviewDriverDocument(
                                    d.id,
                                    'rejected',
                                    'Documentation expired or illegible',
                                    actorUid,
                                    actorEmail
                                  ),
                                `Rejected ${d.pdpNumber}.`
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 font-semibold hover:bg-red-50"
                          >
                            Reject
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* SECTION 3: ROUTES & TAXI RANKS */}
        {section === 'routes' && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* Manage Routes */}
            <div className="space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const rank = ranks.find((r) => r.id === routeOriginRankId) ?? ranks[0];
                  void runAdminTask(
                    'add_route',
                    async () => {
                      await adminSaveRoute(
                        {
                          code: routeCode,
                          name: routeName,
                          originRankId: rank?.id || '',
                          originName: rank?.name || 'Origin Rank',
                          originLat: rank?.lat ?? -26.2041,
                          originLng: rank?.lng ?? 28.0473,
                          destinationName: routeDestName,
                          destinationLat: -26.15,
                          destinationLng: 28.05,
                          stops: routeStops
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                          baseFareZar: routeFare,
                          estimatedDurationMin: routeDuration,
                          distanceKm: routeDist,
                          active: true,
                        },
                        actorUid,
                        actorEmail
                      );
                      setRouteCode('');
                      setRouteName('');
                      setRouteDestName('');
                      setRouteStops('');
                    },
                    'New taxi route published live.'
                  );
                }}
                className="p-5 rounded-2xl border border-slate-200 bg-white space-y-3"
              >
                <h2 className="font-display text-base font-bold text-zinc-900">Add South African Route</h2>
                <div className="grid grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    placeholder="Route code (e.g. CPT-01)"
                    value={routeCode}
                    onChange={(e) => setRouteCode(e.target.value)}
                    className="h-10 px-3 rounded-xl border border-slate-300 font-mono text-xs uppercase"
                    required
                  />
                  <input
                    type="text"
                    placeholder="Route Name (e.g. Bree → Pretoria)"
                    value={routeName}
                    onChange={(e) => setRouteName(e.target.value)}
                    className="col-span-2 h-10 px-3 rounded-xl border border-slate-300 text-xs"
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <select
                    value={routeOriginRankId}
                    onChange={(e) => setRouteOriginRankId(e.target.value)}
                    className="h-10 px-3 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="">Origin Rank (Default CBD)</option>
                    {ranks.map((rk) => (
                      <option key={rk.id} value={rk.id}>
                        {rk.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="Destination Hub"
                    value={routeDestName}
                    onChange={(e) => setRouteDestName(e.target.value)}
                    className="h-10 px-3 rounded-xl border border-slate-300 text-xs"
                    required
                  />
                </div>
                <input
                  type="text"
                  placeholder="Intermediate stops (comma-separated, e.g. Midrand, Centurion)"
                  value={routeStops}
                  onChange={(e) => setRouteStops(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs"
                />
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-[11px] text-slate-500">Fare (ZAR)</label>
                    <input
                      type="number"
                      min={5}
                      max={500}
                      value={routeFare}
                      onChange={(e) => setRouteFare(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500">Duration (min)</label>
                    <input
                      type="number"
                      min={5}
                      max={300}
                      value={routeDuration}
                      onChange={(e) => setRouteDuration(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500">Distance (km)</label>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={routeDist}
                      onChange={(e) => setRouteDist(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono text-xs"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy !== null}
                  className="w-full h-10 rounded-xl bg-zinc-900 text-white text-xs font-bold"
                >
                  Save Route
                </button>
              </form>

              <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100">
                {routes.map((r) => (
                  <div key={r.id} className="p-4 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono font-bold text-zinc-900">
                        {r.code} · {formatZar(r.baseFareZar)}
                      </div>
                      <div className="text-sm font-bold text-zinc-900">{r.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {r.distanceKm} km · ~{r.estimatedDurationMin} min · {r.stops.join(' · ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void runAdminTask(
                          `toggle_rt_${r.id}`,
                          () => adminSaveRoute({ ...r, active: !r.active }, actorUid, actorEmail),
                          `Route ${r.code} ${r.active ? 'paused' : 'activated'}.`
                        )
                      }
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50 whitespace-nowrap"
                    >
                      {r.active ? 'Active' : 'Paused'}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Manage Taxi Ranks */}
            <div className="space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAdminTask(
                    'add_rank',
                    async () => {
                      await adminSaveRank(
                        {
                          name: rankName,
                          city: rankCity,
                          address: rankAddress,
                          lat: rankLat,
                          lng: rankLng,
                          baysCount: rankBays,
                          active: true,
                        },
                        actorUid,
                        actorEmail
                      );
                      setRankName('');
                      setRankAddress('');
                    },
                    'New taxi rank published.'
                  );
                }}
                className="p-5 rounded-2xl border border-slate-200 bg-white space-y-3"
              >
                <h2 className="font-display text-base font-bold text-zinc-900">Add Recognised Taxi Rank</h2>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    placeholder="Rank Name (e.g. Bosman Rank)"
                    value={rankName}
                    onChange={(e) => setRankName(e.target.value)}
                    className="h-10 px-3 rounded-xl border border-slate-300 text-xs"
                    required
                  />
                  <input
                    type="text"
                    placeholder="City"
                    value={rankCity}
                    onChange={(e) => setRankCity(e.target.value)}
                    className="h-10 px-3 rounded-xl border border-slate-300 text-xs"
                    required
                  />
                </div>
                <input
                  type="text"
                  placeholder="Street address / intersection"
                  value={rankAddress}
                  onChange={(e) => setRankAddress(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs"
                  required
                />
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-[11px] text-slate-500">Latitude</label>
                    <input
                      type="number"
                      step="0.0001"
                      value={rankLat}
                      onChange={(e) => setRankLat(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500">Longitude</label>
                    <input
                      type="number"
                      step="0.0001"
                      value={rankLng}
                      onChange={(e) => setRankLng(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500">Loading Bays</label>
                    <input
                      type="number"
                      min={1}
                      max={200}
                      value={rankBays}
                      onChange={(e) => setRankBays(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono text-xs"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy !== null}
                  className="w-full h-10 rounded-xl bg-zinc-900 text-white text-xs font-bold"
                >
                  Save Taxi Rank
                </button>
              </form>

              <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100">
                {ranks.map((rk) => (
                  <div key={rk.id} className="p-4 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-zinc-900">{rk.name}</div>
                      <div className="text-xs text-slate-500">
                        {rk.city} · {rk.address} · {rk.baysCount} bays
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {rk.lat.toFixed(3)}, {rk.lng.toFixed(3)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* SECTION 4: TRIPS & FINANCIAL LEDGER */}
        {section === 'trips' && (
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-base font-bold text-zinc-900">
                Live Bookings & Transaction Ledger ({filteredBookings.length})
              </h2>
              <select
                value={tripStatusFilter}
                onChange={(e) => setTripStatusFilter(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-200 text-xs bg-slate-50"
              >
                <option value="all">All Statuses</option>
                <option value="requested">Requested</option>
                <option value="accepted">Accepted</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
                <option value="expired">Expired</option>
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Timestamp</th>
                    <th className="py-3 px-4 font-semibold">Passenger & Route</th>
                    <th className="py-3 px-4 font-semibold">Taxi</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold">Payment</th>
                    <th className="py-3 px-4 font-semibold text-right">Fare / Fee</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBookings.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        No bookings match the selected filter.
                      </td>
                    </tr>
                  ) : (
                    filteredBookings.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {formatTimestamp(b.createdAt)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-zinc-900">
                            {b.passengerName} ({b.seatsRequested} seat)
                          </div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[240px]">
                            {b.routeName}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono font-bold text-zinc-900">
                          {b.registrationPlate}
                        </td>
                        <td className="py-3 px-4 capitalize font-semibold text-zinc-900">
                          {b.status.replace('_', ' ')}
                        </td>
                        <td className="py-3 px-4 capitalize text-slate-600">
                          {b.paymentMethod.replace('_', ' ')} · {b.paymentStatus}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          <div className="font-bold text-zinc-900">{formatZar(b.fareZar)}</div>
                          <div className="text-[11px] text-emerald-700">
                            Fee {formatZar(b.platformFeeZar)}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="border-t border-slate-200 px-5 py-4 bg-slate-50/50">
              <h3 className="font-display text-sm font-bold text-zinc-900">
                Online Payment Records ({payments.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Time</th>
                    <th className="py-2.5 px-4 font-semibold">Payment ID</th>
                    <th className="py-2.5 px-4 font-semibold">Booking</th>
                    <th className="py-2.5 px-4 font-semibold">Provider Ref</th>
                    <th className="py-2.5 px-4 font-semibold">Status</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-500">
                        No online PayFast payment records yet.
                      </td>
                    </tr>
                  ) : (
                    payments.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {formatTimestamp(p.createdAt)}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-zinc-900">
                          {p.id.slice(0, 12)}…
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600">
                          {p.bookingId}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600">
                          {p.providerReference || '—'}
                        </td>
                        <td className="py-2.5 px-4 capitalize font-semibold text-zinc-900">
                          {p.status}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-zinc-900">
                          {formatZar(p.amountZar)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SECTION 5: SAFETY INCIDENTS & SUPPORT */}
        {section === 'incidents' && (
          <div className="space-y-3">
            {incidents.length === 0 ? (
              <div className="p-8 rounded-2xl border border-slate-200 bg-white text-center text-xs text-slate-500">
                <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto mb-2" />
                No safety incidents or support tickets reported.
              </div>
            ) : (
              incidents.map((inc) => (
                <div
                  key={inc.id}
                  className="p-5 rounded-2xl border border-slate-200 bg-white space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-mono font-bold uppercase text-red-700">
                        {inc.severity} · {inc.category.replace('_', ' ')} · {inc.status}
                      </div>
                      <div className="font-display text-sm font-bold text-zinc-900 mt-0.5">
                        {inc.reporterName} ({inc.reporterRole})
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {formatTimestamp(inc.createdAt)} · GPS {inc.lat.toFixed(4)}, {inc.lng.toFixed(4)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {inc.status !== 'investigating' && (
                        <button
                          type="button"
                          onClick={() =>
                            void runAdminTask(
                              `inv_${inc.id}`,
                              () =>
                                adminUpdateIncident(
                                  inc.id,
                                  'investigating',
                                  'Operator assigned to safety investigation.',
                                  actorUid,
                                  actorEmail
                                ),
                              'Incident marked Investigating.'
                            )
                          }
                          className="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 text-xs font-semibold"
                        >
                          Investigate
                        </button>
                      )}
                      {inc.status !== 'resolved' && (
                        <button
                          type="button"
                          onClick={() =>
                            void runAdminTask(
                              `res_${inc.id}`,
                              () =>
                                adminUpdateIncident(
                                  inc.id,
                                  'resolved',
                                  'Resolved and verified with commuter/driver.',
                                  actorUid,
                                  actorEmail
                                ),
                              'Incident marked Resolved.'
                            )
                          }
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                        >
                          Mark Resolved
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">{inc.description}</p>
                  {inc.adminNotes && (
                    <div className="text-[11px] text-slate-500 border-t border-slate-100 pt-2">
                      Control Note: {inc.adminNotes}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* SECTION 6: USER ACCOUNTS & IMMUTABLE AUDIT LOGS */}
        {section === 'users' && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="font-display text-base font-bold text-zinc-900">
                  Registered Accounts ({allUsers.length})
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Name & Contact</th>
                      <th className="py-3 px-4 font-semibold">Role</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {allUsers.map((u) => (
                      <tr key={u.uid} className="hover:bg-slate-50">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-zinc-900">{u.displayName}</div>
                          <div className="text-[11px] text-slate-500">
                            {u.email} · {u.phone}
                          </div>
                        </td>
                        <td className="py-3 px-4 capitalize font-semibold">{u.role}</td>
                        <td className="py-3 px-4 capitalize font-semibold">{u.status}</td>
                        <td className="py-3 px-4 text-right">
                          {u.uid !== actorUid && (
                            <div className="inline-flex flex-wrap justify-end gap-2">
                              {u.role !== 'admin' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void runAdminTask(
                                      `role_${u.uid}`,
                                      () => adminUpdateUserStatusOrRole(
                                        u.uid,
                                        { role: u.role === 'operator' ? 'driver' : 'operator' },
                                        actorUid,
                                        actorEmail,
                                      ),
                                      u.role === 'operator' ? 'Operator role removed.' : 'User promoted to operator.',
                                    )
                                  }
                                  className="px-3 py-1.5 rounded-lg border border-slate-200 font-semibold hover:bg-slate-50"
                                >
                                  {u.role === 'operator' ? 'Remove operator' : 'Make operator'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  void runAdminTask(
                                    `usr_${u.uid}`,
                                    () =>
                                      adminUpdateUserStatusOrRole(
                                        u.uid,
                                        { status: u.status === 'active' ? 'suspended' : 'active' },
                                        actorUid,
                                        actorEmail
                                      ),
                                    `Updated ${u.displayName} account status.`
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg border border-slate-200 font-semibold hover:bg-slate-50"
                              >
                                {u.status === 'active' ? 'Suspend' : 'Reactivate'}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="font-display text-base font-bold text-zinc-900">
                  Immutable Audit Trail ({auditLogs.length})
                </h2>
              </div>
              <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {auditLogs.map((log) => (
                  <div key={log.id} className="px-5 py-3 flex items-center justify-between gap-4 text-xs">
                    <div>
                      <span className="font-mono font-bold text-zinc-900">{log.action}</span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="text-slate-700">{log.summary}</span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 shrink-0">
                      {formatTimestamp(log.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* SECTION 7: PLATFORM FARES, FEES & PAYMENT CONFIG */}
        {section === 'settings' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runAdminTask(
                'save_cfg',
                () =>
                  adminSavePlatformConfig(
                    {
                      id: 'default',
                      commissionPercent: cfgCommission,
                      cancellationFeeAfterArrivalZar: cfgCancelFee,
                      requestExpirySeconds: cfgExpiry,
                      cashEnabled: cfgCash,
                      cardEnabled: cfgCard,
                      digitalWalletEnabled: cfgDigital,
                      emergencyHotline: cfgHotline,
                    },
                    actorUid,
                    actorEmail
                  ),
                'Platform fare rules and payment options updated live.'
              );
            }}
            className="max-w-xl p-6 rounded-2xl border border-slate-200 bg-white space-y-4"
          >
            <h2 className="font-display text-base font-bold text-zinc-900">
              Platform Commission, Cancellation & Payment Configuration
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Platform Commission (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={40}
                  value={cfgCommission}
                  onChange={(e) => setCfgCommission(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Late Cancel Fee (ZAR)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={cfgCancelFee}
                  onChange={(e) => setCfgCancelFee(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Request Expiry (sec)
                </label>
                <input
                  type="number"
                  min={30}
                  max={300}
                  value={cfgExpiry}
                  onChange={(e) => setCfgExpiry(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Emergency Safety Desk Hotline
              </label>
              <input
                type="text"
                value={cfgHotline}
                onChange={(e) => setCfgHotline(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono text-sm"
              />
            </div>

            <div className="space-y-2 pt-2">
              <div className="text-xs font-semibold text-slate-700">Enabled Commuter Payment Methods</div>
              <label className="flex items-center gap-2.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={cfgCash}
                  onChange={(e) => setCfgCash(e.target.checked)}
                />
                Cash on boarding (Recommended — South African taxi standard)
              </label>
              <label className="flex items-center gap-2.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={cfgCard}
                  onChange={(e) => setCfgCard(e.target.checked)}
                />
                Card payments (supported gateway checkout)
              </label>
              <label className="flex items-center gap-2.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={cfgDigital}
                  onChange={(e) => setCfgDigital(e.target.checked)}
                />
                Digital wallets (QR / Instant EFT)
              </label>
            </div>

            <button
              type="submit"
              disabled={busy !== null}
              className="h-11 px-6 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-zinc-900 font-display font-bold text-xs"
            >
              Save Platform Configuration
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
