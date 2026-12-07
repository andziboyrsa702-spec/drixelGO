import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  Vibration,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import {
  applyQueuedTaxiSeatChange,
  completeTripAndReleaseSeat,
  confirmPassengerBoardingAndStartTrip,
  driverMarkArrived,
  driverRespondToBooking,
  fetchRoadRoute,
  formatZar,
  PlaceSuggestion,
  RoadRouteResult,
  searchMapPlaces,
  SeatBooking,
  UberMapPayload,
  updateTaxiLocationAndRoute,
  updateTaxiOccupancyAtomic,
} from '@drixgo/shared';
import { useDriver } from '../context/DriverContext';
import { COLORS } from '../theme';
import { SeatMatrix } from '../components/SeatMatrix';
import { UberStreetMap } from '../components/UberStreetMap';

interface DispatchScreenProps {
  selectedTaxiId: string;
  onSelectTaxiId: (id: string) => void;
  onGoToVehicleTab: () => void;
  onOpenSos: (taxiId?: string) => void;
}

export function DispatchScreen({
  selectedTaxiId,
  onSelectTaxiId,
  onGoToVehicleTab,
  onOpenSos,
}: DispatchScreenProps) {
  const {
    firebaseUser,
    setAuthModalOpen,
    driverLocation,
    myTaxis,
    driverDocuments,
    detectedHubs,
    bookings,
    dataLoading,
  } = useDriver();

  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingSeatChanges,setPendingSeatChanges]=useState(0);
  const [undoState,setUndoState]=useState<{capacity:number;occupiedSeats:number;acceptingRequests:boolean}|null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [pinInputs, setPinInputs] = useState<Record<string, string>>({});
  const [gpsBroadcast, setGpsBroadcast] = useState(false);
  const [destSearchOpen, setDestSearchOpen] = useState(false);
  const [destQuery, setDestQuery] = useState('');
  const [destResults, setDestResults] = useState<PlaceSuggestion[]>([]);
  const [destSearching, setDestSearching] = useState(false);
  const [headingTarget, setHeadingTarget] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [roadRoute, setRoadRoute] = useState<RoadRouteResult | null>(null);
  const [requestSheetId,setRequestSheetId]=useState<string|null>(null);
  const [recenterKey, setRecenterKey] = useState(0);
  const lastPushRef = useRef<number>(0);

  const activeTaxi = useMemo(
    () => myTaxis.find((t) => t.id === selectedTaxiId) ?? myTaxis[0] ?? null,
    [myTaxis, selectedTaxiId]
  );

  // Continuous live GPS broadcast while enabled & online
  useEffect(() => {
    if (!gpsBroadcast || !activeTaxi || !activeTaxi.isOnline) return;
    let subscription: Location.LocationSubscription | null = null;
    let mounted = true;

    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted' || !mounted) {
        setGpsBroadcast(false);
        return;
      }
      subscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.High,
          timeInterval: 6000,
          distanceInterval: 15,
        },
        (loc) => {
          const now = Date.now();
          if (now - lastPushRef.current < 5500) return;
          lastPushRef.current = now;
          void updateTaxiLocationAndRoute(activeTaxi.id, {
            lat: loc.coords.latitude,
            lng: loc.coords.longitude,
            heading: Math.max(0, Math.round(loc.coords.heading ?? 0)),
          });
        }
      );
    })();

    return () => {
      mounted = false;
      subscription?.remove();
    };
  }, [gpsBroadcast, activeTaxi?.id, activeTaxi?.isOnline]);

  // Debounced live Nominatim destination search for driver
  useEffect(() => {
    if (!destSearchOpen) return;
    const q = destQuery.trim();
    if (q.length < 2) {
      setDestResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setDestSearching(true);
      try {
        const res = await searchMapPlaces(q, driverLocation);
        if (!cancelled) setDestResults(res);
      } finally {
        if (!cancelled) setDestSearching(false);
      }
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [destQuery, destSearchOpen, driverLocation]);

  const taxiBookings = useMemo(() => {
    if (!activeTaxi) return [];
    return bookings.filter((b) => b.taxiId === activeTaxi.id);
  }, [bookings, activeTaxi]);

  const incomingRequests = useMemo(
    () => taxiBookings.filter((b) => b.status === 'requested'),
    [taxiBookings]
  );

  // Keep a repeating foreground vibration active while at least one request
  // awaits a response. Cleanup stops the alert as soon as the queue clears.
  const incomingRequestKey = incomingRequests
    .map((request) => request.id)
    .sort()
    .join('|');

  useEffect(() => {
    if (!incomingRequestKey) {
      Vibration.cancel();
      return;
    }

    Vibration.vibrate([0, 500, 250, 500], true);
    // Also raise a high-priority local alert while Dispatch is active. Remote
    // background delivery still depends on configured server push delivery.
    const newest = incomingRequests[0];
    if (newest) {
      void Notifications.scheduleNotificationAsync({
        content: {
          title: 'New DrixGO ride request',
          body: newest.passengerName + ' · ' + newest.seatsRequested + ' seat(s) · ' + formatZar(newest.fareZar),
          sound: 'default',
          priority: Notifications.AndroidNotificationPriority.MAX,
          data: { bookingId: newest.id },
        },
        trigger: null,
      }).catch((error) => console.warn('Ride alert could not be displayed:', error));
    }
    return () => Vibration.cancel();
  }, [incomingRequestKey]);

  useEffect(()=>{if(incomingRequests.length>0&&!requestSheetId)setRequestSheetId(incomingRequests[0].id);},[incomingRequestKey,requestSheetId]);
  const requestInSheet=incomingRequests.find(request=>request.id===requestSheetId)??null;

  const activeTrips = useMemo(
    () =>
      taxiBookings.filter((b) =>
        ['accepted', 'arrived', 'boarded', 'in_progress'].includes(b.status)
      ),
    [taxiBookings]
  );

  // Compute live OSRM road route to active passenger target OR driver heading destination
  const routeTarget = useMemo(() => {
    const firstActive = activeTrips[0];
    if (firstActive) {
      const toDropoff = ['boarded', 'in_progress'].includes(firstActive.status);
      return {
        lat: toDropoff ? firstActive.destinationLat : firstActive.pickupLat,
        lng: toDropoff ? firstActive.destinationLng : firstActive.pickupLng,
        label: toDropoff ? firstActive.destinationAddress : firstActive.pickupAddress,
      };
    }
    return headingTarget;
  }, [activeTrips, headingTarget]);

  useEffect(() => {
    if (!routeTarget) {
      setRoadRoute(null);
      return;
    }
    let cancelled = false;
    void fetchRoadRoute(
      { lat: driverLocation.lat, lng: driverLocation.lng },
      { lat: routeTarget.lat, lng: routeTarget.lng }
    ).then((res) => {
      if (!cancelled) setRoadRoute(res);
    });
    return () => {
      cancelled = true;
    };
  }, [driverLocation.lat, driverLocation.lng, routeTarget?.lat, routeTarget?.lng]);

  const mapPayload = useMemo<UberMapPayload>(() => {
    return {
      center: { lat: driverLocation.lat, lng: driverLocation.lng },
      userLocation: { lat: driverLocation.lat, lng: driverLocation.lng },
      pickup: {
        lat: driverLocation.lat,
        lng: driverLocation.lng,
        label: activeTaxi?.registrationPlate || 'Your Taxi',
        etaMin: roadRoute?.durationMin,
      },
      destination: routeTarget
        ? { lat: routeTarget.lat, lng: routeTarget.lng, label: routeTarget.label }
        : null,
      routeCoords: roadRoute?.coordinates ?? [],
      hubs: detectedHubs.slice(0, 12).map((h) => ({
        id: h.id,
        name: h.name,
        kind: h.kind,
        lat: h.lat,
        lng: h.lng,
      })),
      showPickupRadius: !routeTarget,
      fitToRoute: Boolean(routeTarget && roadRoute && roadRoute.coordinates.length > 1),
    };
  }, [driverLocation, activeTaxi, routeTarget, roadRoute, detectedHubs]);

  const SEAT_QUEUE_KEY='@drixgo/driver-seat-queue-v1';
  const queueSeatChange=async(kind:'plus'|'minus',taxiId:string)=>{
    const raw=await AsyncStorage.getItem(SEAT_QUEUE_KEY);
    const queue=raw?JSON.parse(raw):[];
    queue.push({id:'seat_'+Date.now()+'_'+Math.random().toString(36).slice(2,8),kind,taxiId});
    await AsyncStorage.setItem(SEAT_QUEUE_KEY,JSON.stringify(queue));
    setPendingSeatChanges(queue.length);
    setFeedback({type:'err',msg:'Offline: saved on this device. Passenger availability remains server-confirmed until sync.'});
  };
  const syncSeatQueue=async()=>{
    const raw=await AsyncStorage.getItem(SEAT_QUEUE_KEY);
    const queue=raw?JSON.parse(raw):[];
    const remaining=[];
    for(let i=0;i<queue.length;i++){
      const item=queue[i];
      try{await applyQueuedTaxiSeatChange(item.taxiId,item.id,item.kind==='plus'?1:-1);}
      catch{remaining.push(...queue.slice(i));break;}
    }
    await AsyncStorage.setItem(SEAT_QUEUE_KEY,JSON.stringify(remaining));
    setPendingSeatChanges(remaining.length);
    if(queue.length>remaining.length)setFeedback({type:'ok',msg:String(queue.length-remaining.length)+' queued seat change(s) synced.'});
  };
  useEffect(()=>{
    AsyncStorage.getItem(SEAT_QUEUE_KEY).then(raw=>setPendingSeatChanges(raw?JSON.parse(raw).length:0));
    const sub=AppState.addEventListener('change',state=>{if(state==='active')void syncSeatQueue();});
    const timer=setInterval(()=>{if(AppState.currentState==='active')void syncSeatQueue();},15000);
    return()=>{sub.remove();clearInterval(timer);};
  },[]);
  const runSeatChange=async(kind:'plus'|'minus',fn:()=>Promise<void>)=>{
    try{await fn();setFeedback({type:'ok',msg:kind==='plus'?'+1 passenger boarded.':'-1 passenger exited.'});}
    catch(error){const message=error instanceof Error?error.message:String(error);if(/network|offline|unavailable|timeout|connection/i.test(message)){if(activeTaxi)await queueSeatChange(kind,activeTaxi.id);throw new Error('Offline: seat change queued. Passenger availability updates after server sync.');}else throw error;}
  };
  const runAction = async (key: string, fn: () => Promise<void>, successMsg: string) => {
    setBusyId(key);
    setFeedback(null);
    try {
      await fn();
      setFeedback({ type: 'ok', msg: successMsg });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Action failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const applyDestination = async (target: { lat: number; lng: number; name: string }) => {
    setHeadingTarget({ lat: target.lat, lng: target.lng, label: target.name });
    setDestSearchOpen(false);
    if (!activeTaxi) return;
    await runAction(
      'dest_update',
      () =>
        updateTaxiLocationAndRoute(activeTaxi.id, {
          lat: driverLocation.lat,
          lng: driverLocation.lng,
          destinationName: target.name,
          routeName: `To ${target.name}`,
        }),
      `Live destination set to ${target.name}.`
    );
  };

  const openExternalNav = (lat: number, lng: number, label: string) => {
    const url =
      Platform.OS === 'ios'
        ? `maps://?daddr=${lat},${lng}&q=${encodeURIComponent(label)}`
        : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
    void Linking.openURL(url);
  };

  if (!firebaseUser) {
    return (
      <View style={styles.gate}>
        <Ionicons name="car-sport-outline" size={44} color="#111827" />
        <Text style={styles.gateTitle}>DrixGO Driver Dispatch</Text>
        <Text style={styles.gateSub}>
          Sign in to go online on the live street map, manage seats atomically, and accept
          passengers heading your way.
        </Text>
        <Pressable onPress={() => setAuthModalOpen(true)} style={styles.primaryBtn}>
          <Text style={styles.primaryBtnText}>Sign In as Driver</Text>
        </Pressable>
      </View>
    );
  }

  if (dataLoading) {
    return (
      <View style={styles.gate}>
        <ActivityIndicator size="large" color="#111827" />
        <Text style={styles.gateSub}>Loading your vehicle telemetry...</Text>
      </View>
    );
  }

  if (!activeTaxi) {
    return (
      <View style={styles.gate}>
        <Ionicons name="document-text-outline" size={44} color="#111827" />
        <Text style={styles.gateTitle}>Register Your Vehicle</Text>
        <Text style={styles.gateSub}>
          Add your plate, capacity, and PrDP documents once. Routes follow real map roads
          automatically.
        </Text>
        <Pressable onPress={onGoToVehicleTab} style={styles.primaryBtn}>
          <Text style={styles.primaryBtnText}>Complete Vehicle & KYC Setup</Text>
        </Pressable>
      </View>
    );
  }

  const isApproved = activeTaxi.verificationStatus === 'approved';
  const activeKyc = driverDocuments.find((document) => document.taxiId === activeTaxi.id);
  const hasValidKyc = Boolean(
    activeKyc?.reviewStatus === 'verified' &&
    activeKyc.licenceExpiryAt &&
    activeKyc.licenceExpiryAt.toMillis() >= Date.now()
  );
  const canStartService = isApproved && hasValidKyc;

  return (
    <>
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      {/* UBER-STYLE LIVE STREET MAP WITH REAL ROADS & DETECTED RANKS */}
      <View style={styles.mapWrap}>
        <UberStreetMap
          payload={mapPayload}
          recenterKey={recenterKey}
          onHubPress={(hub) => void applyDestination(hub)}
        />
        <Pressable onPress={() => setRecenterKey((k) => k + 1)} style={styles.locateFab}>
          <Ionicons name="locate" size={18} color="#111827" />
        </Pressable>
        <Pressable onPress={() => onOpenSos(activeTaxi.id)} style={styles.sosFab}>
          <Text style={styles.sosFabText}>SOS</Text>
        </Pressable>
      </View>

      {feedback && (
        <View
          style={[
            styles.feedbackBox,
            feedback.type === 'ok' ? styles.feedbackOk : styles.feedbackErr,
          ]}
        >
          <Text
            style={[
              styles.feedbackText,
              { color: feedback.type === 'ok' ? '#166534' : COLORS.red700 },
            ]}
          >
            {feedback.msg}
          </Text>
        </View>
      )}

      {myTaxis.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.switcherRow}>
          {myTaxis.map((t) => (
            <Pressable
              key={t.id}
              onPress={() => onSelectTaxiId(t.id)}
              style={[styles.switchChip, t.id === activeTaxi.id && styles.switchChipActive]}
            >
              <Text
                style={[styles.switchChipText, t.id === activeTaxi.id && styles.switchChipTextActive]}
              >
                {t.registrationPlate}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}

      {!isApproved && (
        <View style={styles.pendingBanner}>
          <Ionicons name="time-outline" size={18} color="#92400E" />
          <Text style={styles.pendingText}>
            Vehicle {activeTaxi.registrationPlate} is{' '}
            <Text style={{ fontWeight: '800' }}>{activeTaxi.verificationStatus.toUpperCase()}</Text>.
            Approve it in DrixGO Control to go live.
          </Text>
        </View>
      )}

      {isApproved && !hasValidKyc && (
        <View style={styles.pendingBanner}>
          <Ionicons name="alert-circle-outline" size={18} color="#92400E" />
          <Text style={styles.pendingText}>
            Your PrDP/licence record is not verified, is expired, or needs to be re-submitted.
            Online service is blocked until a valid document is approved.
          </Text>
        </View>
      )}

      {/* Online / GPS / Destination Command Card */}
      <View style={styles.commandCard}>
        <View style={styles.commandTop}>
          <View style={{ flex: 1 }}>
            <Text style={styles.plateBig}>{activeTaxi.registrationPlate}</Text>
            <Text style={styles.modelSub}>
              {activeTaxi.vehicleModel} · {formatZar(activeTaxi.fareZar)}/seat
            </Text>
          </View>
          <Pressable
            onPress={() => {
              setDestQuery('');
              setDestSearchOpen(true);
            }}
            style={styles.destBtn}
          >
            <Ionicons name="search" size={14} color="#FFFFFF" />
            <Text style={styles.destBtnText}>Set Destination</Text>
          </Pressable>
        </View>

        {routeTarget && (
          <View style={styles.routeStrip}>
            <Ionicons name="navigate" size={14} color="#FFFFFF" />
            <Text style={styles.routeStripText} numberOfLines={1}>
              Heading to: {routeTarget.label}
              {roadRoute ? ` (${roadRoute.distanceKm} km · ${roadRoute.durationMin} min)` : ''}
            </Text>
          </View>
        )}

        <View style={styles.toggleRow}>
          <Pressable
            disabled={(!activeTaxi.isOnline && !canStartService) || busyId === 'online'}
            onPress={() =>
              void runAction(
                'online',
                async () => {
                  if (!activeTaxi.isOnline) {
                    const permission = await Location.requestForegroundPermissionsAsync();
                    if (permission.status !== 'granted') {
                      throw new Error('Allow location access before going online so passengers can see your live vehicle position.');
                    }
                    setGpsBroadcast(true);
                  } else {
                    setGpsBroadcast(false);
                  }
                  await updateTaxiOccupancyAtomic(activeTaxi.id, (cur) => ({
                    isOnline: !cur.isOnline,
                    acceptingRequests: !cur.isOnline && cur.availableSeats > 0,
                  }));
                },
                activeTaxi.isOnline ? 'Vehicle set Offline.' : 'Vehicle is now ONLINE · sharing GPS.'
              )
            }
            style={[
              styles.powerBtn,
              activeTaxi.isOnline ? styles.powerOnline : styles.powerOffline,
            ]}
          >
            <Ionicons name="power" size={18} color="#FFFFFF" />
            <Text style={styles.powerBtnText}>
              {activeTaxi.isOnline ? 'GO OFFLINE' : 'GO ONLINE'}
            </Text>
          </Pressable>

          <View style={styles.gpsStatus}>
            <Ionicons name="radio" size={15} color={gpsBroadcast && activeTaxi.isOnline ? COLORS.emerald600 : COLORS.slate500} />
            <Text style={styles.gpsStatusText}>
              {activeTaxi.isOnline && gpsBroadcast ? 'Online · sharing GPS' : activeTaxi.isOnline ? 'Online · GPS unavailable' : 'Offline'}
            </Text>
          </View>
        </View>
      </View>

      {pendingSeatChanges>0&&<View style={styles.offlineQueue}><Text style={styles.offlineQueueText}>{pendingSeatChanges} seat change(s) waiting to sync. Passenger availability is unchanged until server confirmation.</Text><Pressable onPress={()=>void syncSeatQueue()}><Text style={styles.retryText}>Retry</Text></Pressable></View>}
      {undoState&&<View style={styles.undoBanner}><Text style={styles.undoText}>Seat count changed.</Text><Pressable onPress={()=>{const old=undoState;setUndoState(null);void runAction('undo',()=>updateTaxiOccupancyAtomic(activeTaxi.id,()=>({capacity:old.capacity,occupiedSeats:old.occupiedSeats,acceptingRequests:old.acceptingRequests})),'Previous seat count restored.');}}><Text style={styles.undoAction}>Undo</Text></Pressable></View>}
      {/* Atomic Live Seat Capacity Control */}
      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <Text style={styles.cardTitle}>Live Seat Capacity Control</Text>
          <Pressable
            disabled={!activeTaxi.isOnline || busyId === 'pause'}
            onPress={() =>
              void runAction(
                'pause',
                () =>
                  updateTaxiOccupancyAtomic(activeTaxi.id, (cur) => ({
                    acceptingRequests: !cur.acceptingRequests,
                  })),
                activeTaxi.acceptingRequests ? 'Requests paused.' : 'Accepting requests.'
              )
            }
            style={styles.pauseChip}
          >
            <Text style={styles.pauseChipText}>
              {activeTaxi.acceptingRequests ? 'Pause Requests' : 'Resume Requests'}
            </Text>
          </Pressable>
        </View>

        <View style={styles.seatSummary}><Text style={styles.seatCount}>{Math.max(0, activeTaxi.capacity - activeTaxi.occupiedSeats - (activeTaxi.reservedSeats ?? 0))}</Text><View style={{flex:1}}><Text style={styles.seatSummaryTitle}>Seats available</Text><Text style={styles.seatSummaryMeta}>{activeTaxi.occupiedSeats} boarded · {activeTaxi.reservedSeats ?? 0} reserved · {activeTaxi.capacity} total</Text></View><Text style={styles.fullLabel}>{activeTaxi.availableSeats <= 0 ? 'FULL' : 'OPEN'}</Text></View><SeatMatrix capacity={activeTaxi.capacity} occupiedSeats={activeTaxi.occupiedSeats} reservedSeats={activeTaxi.reservedSeats ?? 0} />

        <View style={styles.seatBtnGrid}>
          <Pressable
            disabled={busyId !== null || activeTaxi.occupiedSeats + (activeTaxi.reservedSeats ?? 0) >= activeTaxi.capacity}
            onPress={() =>
              void runAction(
                'inc',
                () => runSeatChange('plus',()=>updateTaxiOccupancyAtomic(activeTaxi.id,cur=>({occupiedSeats:cur.occupiedSeats+1}))),
                '+1 passenger boarded.'
              )
            }
            style={[styles.seatActionBtn, { backgroundColor: '#000000' }]}
          >
            <Ionicons name="add-circle" size={20} color="#FFFFFF" />
            <Text style={[styles.seatActionText, { color: '#FFFFFF' }]}>+1 Boarded</Text>
          </Pressable>

          <Pressable
            disabled={busyId !== null || activeTaxi.occupiedSeats <= 0}
            onPress={() =>
              void runAction(
                'dec',
                () => runSeatChange('minus',()=>updateTaxiOccupancyAtomic(activeTaxi.id,cur=>({occupiedSeats:Math.max(0,cur.occupiedSeats-1),acceptingRequests:cur.isOnline}))),
                '-1 passenger exited.'
              )
            }
            style={[styles.seatActionBtn, { backgroundColor: '#F3F4F6' }]}
          >
            <Ionicons name="remove-circle" size={20} color="#111827" />
            <Text style={[styles.seatActionText, { color: '#111827' }]}>-1 Exited</Text>
          </Pressable>
        </View>

        <View style={styles.seatBtnGrid}>
          <Pressable
            disabled={busyId !== null}
            onPress={() =>
              void runAction(
                'full',
                async () => {
                  setUndoState({capacity:activeTaxi.capacity,occupiedSeats:activeTaxi.occupiedSeats,acceptingRequests:activeTaxi.acceptingRequests});
                  await updateTaxiOccupancyAtomic(activeTaxi.id, (cur) => ({occupiedSeats:cur.capacity-(cur.reservedSeats??0),acceptingRequests:false}));
                },
                'Marked taxi FULL.'
              )
            }
            style={[styles.seatSmallBtn, { backgroundColor: COLORS.red50, borderColor: COLORS.red200 }]}
          >
            <Text style={[styles.seatSmallText, { color: COLORS.red700 }]}>Mark Full</Text>
          </Pressable>

          <Pressable
            disabled={busyId !== null}
            onPress={() =>
              void runAction(
                'empty',
                async () => {
                  setUndoState({capacity:activeTaxi.capacity,occupiedSeats:activeTaxi.occupiedSeats,acceptingRequests:activeTaxi.acceptingRequests});
                  await updateTaxiOccupancyAtomic(activeTaxi.id, (cur) => ({occupiedSeats:0,acceptingRequests:cur.isOnline}));
                },
                'All seats opened.'
              )
            }
            style={[styles.seatSmallBtn, { backgroundColor: COLORS.emerald100, borderColor: '#BBF7D0' }]}
          >
            <Text style={[styles.seatSmallText, { color: '#166534' }]}>Open All Seats</Text>
          </Pressable>
        </View>
      </View>

      {/* Incoming Seat Requests Queue */}
      <Text style={styles.sectionTitle}>Incoming Requests ({incomingRequests.length})</Text>
      {incomingRequests.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>No pending seat requests right now.</Text>
        </View>
      ) : (
        incomingRequests.map((req: SeatBooking) => (
          <View key={req.id} style={styles.requestCard}>
            <View style={styles.reqTop}>
              <Text style={styles.reqName}>{req.passengerName}</Text>
              <Text style={styles.reqFare}>
                {req.seatsRequested} seat(s) · {formatZar(req.fareZar)}
              </Text>
            </View>
            <Text style={styles.reqAddr}>Pickup: {req.pickupAddress}</Text>
            <Text style={styles.reqAddr}>Drop-off: {req.destinationAddress}</Text>
            <View style={styles.reqBtns}>
              <Pressable
                disabled={busyId !== null}
                onPress={() =>
                  void runAction(
                    `acc_${req.id}`,
                    () => driverRespondToBooking(req.id, true),
                    `Accepted ${req.passengerName}.`
                  )
                }
                style={styles.acceptBtn}
              >
                <Text style={styles.acceptBtnText}>Accept Ride</Text>
              </Pressable>
              <Pressable
                disabled={busyId !== null}
                onPress={() =>
                  void runAction(
                    `dec_${req.id}`,
                    () => driverRespondToBooking(req.id, false),
                    'Declined request.'
                  )
                }
                style={styles.declineBtn}
              >
                <Text style={styles.declineBtnText}>Decline</Text>
              </Pressable>
            </View>
          </View>
        ))
      )}

      {/* Active Passengers */}
      <Text style={styles.sectionTitle}>Active Passengers ({activeTrips.length})</Text>
      {activeTrips.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>No active accepted or onboard passengers.</Text>
        </View>
      ) : (
        activeTrips.map((trip) => (
          <View key={trip.id} style={styles.tripCard}>
            <View style={styles.reqTop}>
              <Text style={styles.reqName}>{trip.passengerName}</Text>
              <View style={styles.statusPill}>
                <Text style={styles.statusPillText}>{trip.status.replace('_', ' ').toUpperCase()}</Text>
              </View>
            </View>
            <Text style={styles.reqAddr}>
              {trip.seatsRequested} seat(s) · {formatZar(trip.fareZar)} ({trip.paymentMethod})
            </Text>
            <Text style={styles.reqAddr}>Pickup: {trip.pickupAddress}</Text>
            <Text style={styles.reqAddr}>Drop-off: {trip.destinationAddress}</Text>

            <Pressable
              onPress={() =>
                openExternalNav(
                  trip.status === 'in_progress' ? trip.destinationLat : trip.pickupLat,
                  trip.status === 'in_progress' ? trip.destinationLng : trip.pickupLng,
                  trip.status === 'in_progress' ? trip.destinationAddress : trip.pickupAddress
                )
              }
              style={styles.navLink}
            >
              <Ionicons name="navigate" size={15} color="#111827" />
              <Text style={styles.navLinkText}>
                Open Turn-by-Turn Navigation ({trip.status === 'in_progress' ? 'Drop-off' : 'Pickup'})
              </Text>
            </Pressable>

            {trip.status === 'accepted' && (
              <Pressable
                disabled={busyId !== null}
                onPress={() =>
                  void runAction(
                    `arr_${trip.id}`,
                    () => driverMarkArrived(trip.id, trip.passengerUid, activeTaxi.registrationPlate),
                    `Notified ${trip.passengerName} that you arrived.`
                  )
                }
                style={styles.darkBtn}
              >
                <Text style={styles.darkBtnText}>Mark Arrived at Pickup</Text>
              </Pressable>
            )}

            {['accepted', 'arrived'].includes(trip.status) && (
              <View style={styles.boardBox}>
                <View style={styles.pinRow}>
                  <TextInput
                    style={styles.pinInput}
                    value={pinInputs[trip.id] ?? ''}
                    onChangeText={(val) => setPinInputs((prev) => ({ ...prev, [trip.id]: val }))}
                    placeholder="4-digit PIN"
                    keyboardType="numeric"
                    maxLength={4}
                  />
                  <Pressable
                    disabled={busyId !== null}
                    onPress={() =>
                      void runAction(
                        `pin_${trip.id}`,
                        () =>
                          confirmPassengerBoardingAndStartTrip({
                            bookingId: trip.id,
                            method: 'pin_verified',
                            enteredPin: pinInputs[trip.id] ?? '',
                          }),
                        `${trip.passengerName} boarded!`
                      )
                    }
                    style={styles.verifyPinBtn}
                  >
                    <Text style={styles.verifyPinText}>Verify PIN & Start</Text>
                  </Pressable>
                </View>


              </View>
            )}

            {['boarded', 'in_progress'].includes(trip.status) && (
              <Pressable
                disabled={busyId !== null}
                onPress={() =>
                  void runAction(
                    `done_${trip.id}`,
                    () => completeTripAndReleaseSeat(trip.id),
                    `Trip completed! ${formatZar(trip.driverEarningsZar)} earned.`
                  )
                }
                style={styles.completeBtn}
              >
                <Ionicons name="checkmark-done" size={18} color="#FFFFFF" />
                <Text style={styles.completeBtnText}>Complete Trip & Release Seat</Text>
              </Pressable>
            )}
          </View>
        ))
      )}

      {/* LIVE MAP DESTINATION SEARCH FOR DRIVER */}
      <Modal visible={destSearchOpen} animationType="slide">
        <View style={styles.searchModal}>
          <View style={styles.searchTop}>
            <Pressable onPress={() => setDestSearchOpen(false)} style={{ padding: 4 }}>
              <Ionicons name="arrow-back" size={22} color="#000000" />
            </Pressable>
            <Text style={styles.searchTitle}>Set Live Destination</Text>
          </View>

          <View style={styles.searchBox}>
            <Ionicons name="search" size={18} color="#6B7280" />
            <TextInput
              style={styles.searchInput}
              autoFocus
              value={destQuery}
              onChangeText={setDestQuery}
              placeholder="Search any town, rank, station, or road..."
              placeholderTextColor="#9CA3AF"
            />
            {destSearching && <ActivityIndicator size="small" color="#000000" />}
          </View>

          <ScrollView contentContainerStyle={styles.searchList}>
            {destResults.map((p) => (
              <Pressable
                key={p.id}
                onPress={() => void applyDestination(p)}
                style={styles.searchRow}
              >
                <Ionicons name="location" size={18} color="#111827" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.searchName} numberOfLines={1}>{p.name}</Text>
                  <Text style={styles.searchAddr} numberOfLines={1}>{p.address}</Text>
                </View>
              </Pressable>
            ))}

            {destQuery.trim().length < 2 && detectedHubs.length > 0 && (
              <>
                <Text style={styles.searchSubHead}>Nearby Taxi Ranks & Bus Stations</Text>
                {detectedHubs.slice(0, 10).map((h) => (
                  <Pressable
                    key={h.id}
                    onPress={() => void applyDestination(h)}
                    style={styles.searchRow}
                  >
                    <Ionicons
                      name={h.kind === 'taxi_rank' ? 'car' : 'bus'}
                      size={18}
                      color="#111827"
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.searchName} numberOfLines={1}>{h.name}</Text>
                      <Text style={styles.searchAddr} numberOfLines={1}>{h.address}</Text>
                    </View>
                  </Pressable>
                ))}
              </>
            )}
          </ScrollView>
        </View>
      </Modal>
    </ScrollView>
      <Modal visible={Boolean(requestInSheet)} transparent animationType="slide" onRequestClose={()=>setRequestSheetId(null)}>
        <View style={styles.sheetBackdrop}>
          <Pressable style={styles.sheetDismiss} onPress={()=>setRequestSheetId(null)}/>
          {requestInSheet&&<View style={styles.requestSheet}>
            <View style={styles.sheetHandle}/>
            <Text style={styles.sheetEyebrow}>NEW SEAT REQUEST</Text>
            <Text style={styles.sheetPassenger}>{requestInSheet.passengerName}</Text>
            <Text style={styles.sheetFare}>{requestInSheet.seatsRequested} seat(s) · {formatZar(requestInSheet.fareZar)}</Text>
            <Text style={styles.reqAddr}>Pickup: {requestInSheet.pickupAddress}</Text>
            <Text style={styles.reqAddr}>Drop-off: {requestInSheet.destinationAddress}</Text>
            <Text style={styles.sheetPayment}>Payment: {requestInSheet.paymentMethod==='cash'?'Cash':'In-app'}</Text>
            <View style={styles.reqBtns}>
              <Pressable style={styles.acceptBtn} disabled={busyId!==null} onPress={()=>{const req=requestInSheet;setRequestSheetId(null);void runAction('sheet_accept_'+req.id,()=>driverRespondToBooking(req.id,true),'Booking accepted.');}}><Text style={styles.acceptBtnText}>Accept request</Text></Pressable>
              <Pressable style={styles.declineBtn} disabled={busyId!==null} onPress={()=>{const req=requestInSheet;setRequestSheetId(null);void runAction('sheet_decline_'+req.id,()=>driverRespondToBooking(req.id,false),'Request declined.');}}><Text style={styles.declineBtnText}>Decline</Text></Pressable>
            </View>
            <Pressable onPress={()=>setRequestSheetId(null)} style={styles.sheetLater}><Text style={styles.sheetLaterText}>Review later</Text></Pressable>
          </View>}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FAF8F5' },
  content: { padding: 14, gap: 12, paddingBottom: 32 },
  mapWrap: {
    height: 250,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    position: 'relative',
  },
  locateFab: {
    position: 'absolute',
    right: 10,
    top: 10,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  sosFab: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    paddingHorizontal: 11,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  sosFabText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  gate: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 10 },
  gateTitle: { fontSize: 19, fontWeight: '800', color: '#111827', textAlign: 'center' },
  gateSub: { fontSize: 13, color: '#6B7280', textAlign: 'center', lineHeight: 20 },
  primaryBtn: { marginTop: 8, backgroundColor: '#000000', paddingHorizontal: 22, paddingVertical: 13, borderRadius: 8 },
  primaryBtnText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  feedbackBox: { borderRadius: 10, padding: 12 },
  feedbackOk: { backgroundColor: COLORS.emerald100 },
  feedbackErr: { backgroundColor: COLORS.red50 },
  feedbackText: { fontSize: 12, fontWeight: '700' },
  switcherRow: { gap: 8 },
  switchChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D1D5DB',
  },
  switchChipActive: { backgroundColor: '#000000', borderColor: '#000000' },
  switchChipText: { fontSize: 12, fontWeight: '700', color: '#374151' },
  switchChipTextActive: { color: '#FFFFFF' },
  pendingBanner: {
    backgroundColor: COLORS.amber100,
    borderRadius: 10,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pendingText: { flex: 1, fontSize: 12, color: '#92400E', lineHeight: 18 },
  commandCard: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, gap: 12, borderWidth: 0.5, borderColor: '#DEDAD3' },
  commandTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  plateBig: { color: '#1A1A1A', fontSize: 20, fontWeight: '600' },
  modelSub: { color: '#6B6B6B', fontSize: 13, marginTop: 3 },
  destBtn: {
    backgroundColor: '#1A1A1A',
    borderWidth: 1,
    borderColor: '#1A1A1A',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  destBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  routeStrip: {
    backgroundColor: '#F1EEE8',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  routeStripText: { color: '#1A1A1A', fontSize: 12, fontWeight: '600', flex: 1 },
  toggleRow: { flexDirection: 'row', gap: 10 },
  powerBtn: {
    flex: 1,
    height: 46,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  powerOnline: { backgroundColor: '#15803D' },
  powerOffline: { backgroundColor: '#1A1A1A', borderWidth: 1, borderColor: '#1A1A1A' },
  powerBtnText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
  gpsStatus: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, minHeight: 48 },
  gpsStatusText: { fontSize: 11, color: COLORS.slate600, fontWeight: '600' },
  gpsBtn: {
    flex: 1,
    height: 46,
    borderRadius: 10,
    backgroundColor: '#27272A',
    borderWidth: 1,
    borderColor: '#3F3F46',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  gpsBtnActive: { borderColor: '#22C55E' },
  gpsBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 15,
    borderWidth: 1,
    borderColor: '#DEDAD3',
    gap: 12,
  },
  cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 17, fontWeight: '500', color: '#1A1A1A' },
  pauseChip: { backgroundColor: '#F3F4F6', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  pauseChipText: { fontSize: 11, fontWeight: '700', color: '#111827' },
  undoBanner:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',padding:12,borderRadius:10,backgroundColor:'#F1EEE8'},undoText:{color:'#1A1A1A',fontSize:13},undoAction:{color:'#E8590C',fontWeight:'700'},
  offlineQueue:{flexDirection:'row',alignItems:'center',gap:8,padding:10,borderRadius:10,backgroundColor:'#FFF4E0'},offlineQueueText:{flex:1,color:'#92400E',fontSize:12},retryText:{color:'#92400E',fontWeight:'700'},
  seatSummary:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:6},
  seatCount:{fontSize:36,fontWeight:'500',color:'#1A1A1A',minWidth:56},
  seatSummaryTitle:{fontSize:14,fontWeight:'500',color:'#1A1A1A'},
  seatSummaryMeta:{fontSize:11,color:'#6B6B6B',marginTop:3},
  fullLabel:{fontSize:10,fontWeight:'700',color:'#B84700',backgroundColor:'#FFF4E0',paddingHorizontal:9,paddingVertical:5,borderRadius:999},
  seatBtnGrid: { flexDirection: 'row', gap: 10 },
  seatActionBtn: {
    flex: 1,
    height: 48,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  seatActionText: { fontSize: 14, fontWeight: '700' },
  seatSmallBtn: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seatSmallText: { fontSize: 12, fontWeight: '700' },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: '#111827', marginTop: 4 },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  emptyText: { fontSize: 12, color: '#6B7280' },
  requestCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 15,
    borderWidth: 2,
    borderColor: '#000000',
    gap: 6,
  },
  tripCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 15,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    gap: 8,
  },
  reqTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  reqName: { fontSize: 15, fontWeight: '800', color: '#111827' },
  reqFare: { fontSize: 13, fontWeight: '800', color: '#15803D' },
  reqAddr: { fontSize: 12, color: '#4B5563' },
  reqBtns: { flexDirection: 'row', gap: 10, marginTop: 6 },
  acceptBtn: {
    flex: 1,
    height: 44,
    borderRadius: 8,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  acceptBtnText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  declineBtn: {
    flex: 1,
    height: 44,
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  declineBtnText: { fontSize: 13, fontWeight: '700', color: '#374151' },
  statusPill: { backgroundColor: '#111827', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  statusPillText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  navLink: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  navLinkText: { fontSize: 12, fontWeight: '700', color: '#2563EB', textDecorationLine: 'underline' },
  darkBtn: { height: 44, borderRadius: 8, backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center' },
  darkBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  boardBox: { gap: 8, paddingTop: 4 },
  pinRow: { flexDirection: 'row', gap: 8 },
  pinInput: {
    width: 110,
    height: 44,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 3,
    color: '#111827',
  },
  verifyPinBtn: { flex: 1, height: 44, borderRadius: 8, backgroundColor: '#15803D', alignItems: 'center', justifyContent: 'center' },
  verifyPinText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  quickBoardBtn: { height: 40, borderRadius: 8, borderWidth: 1, borderColor: '#D1D5DB', alignItems: 'center', justifyContent: 'center' },
  quickBoardText: { fontSize: 12, fontWeight: '700', color: '#374151' },
  completeBtn: {
    height: 46,
    borderRadius: 8,
    backgroundColor: '#15803D',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  completeBtnText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  sheetBackdrop:{flex:1,justifyContent:'flex-end',backgroundColor:'rgba(0,0,0,0.38)'},sheetDismiss:{flex:1},requestSheet:{backgroundColor:'#fff',borderTopLeftRadius:22,borderTopRightRadius:22,padding:20,paddingBottom:30,gap:10},sheetHandle:{alignSelf:'center',width:42,height:5,borderRadius:9,backgroundColor:'#D6D3D1',marginBottom:8},sheetEyebrow:{fontSize:11,fontWeight:'700',letterSpacing:1,color:'#E8590C'},sheetPassenger:{fontSize:22,fontWeight:'600',color:'#1A1A1A'},sheetFare:{fontSize:16,fontWeight:'600',color:'#1F7A3A'},sheetPayment:{fontSize:13,color:'#6B6B6B'},sheetLater:{minHeight:42,alignItems:'center',justifyContent:'center'},sheetLaterText:{fontSize:13,color:'#6B6B6B',fontWeight:'600'},
  searchModal: { flex: 1, backgroundColor: '#FFFFFF', paddingTop: 48 },
  searchTop: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 12, gap: 12 },
  searchTitle: { fontSize: 18, fontWeight: '800', color: '#111827' },
  searchBox: {
    marginHorizontal: 16,
    height: 46,
    borderRadius: 10,
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 15, color: '#111827' },
  searchList: { padding: 16, gap: 4 },
  searchSubHead: {
    fontSize: 12,
    fontWeight: '700',
    color: '#6B7280',
    textTransform: 'uppercase',
    marginTop: 10,
    marginBottom: 6,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  searchName: { fontSize: 14, fontWeight: '700', color: '#111827' },
  searchAddr: { fontSize: 12, color: '#6B7280', marginTop: 2 },
});
