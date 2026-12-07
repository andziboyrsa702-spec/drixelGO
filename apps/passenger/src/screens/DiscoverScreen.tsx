import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  cancelBookingByPassenger,
  DetectedTransitHub,
  estimateDynamicFareZar,
  estimateEtaMinutes,
  expirePendingBooking,
  fetchRoadRoute,
  formatClockEta,
  formatZar,
  haversineDistanceKm,
  PaymentMethod,
  PlaceSuggestion,
  requestTaxiSeat,
  reverseGeocodePoint,
  RoadRouteResult,
  searchMapPlaces,
  UberMapPayload,
} from '@drixgo/shared';
import { usePassenger } from '../context/PassengerContext';
import { UberStreetMap } from '../components/UberStreetMap';

interface DiscoverScreenProps {
  externalDestination: PlaceSuggestion | null;
  onClearExternalDestination: () => void;
  onOpenSos: (bookingId?: string, taxiId?: string) => void;
}

export function DiscoverScreen({
  externalDestination,
  onClearExternalDestination,
  onOpenSos,
}: DiscoverScreenProps) {
  const {
    firebaseUser,
    userProfile,
    setAuthModalOpen,
    userLocation,
    locationLabel,
    gpsError,
    requestGpsLocation,
    detectedHubs,
    hubsLoading,
    taxis,
    bookings,
    seatReservations,
    platformConfig,
  } = usePassenger();

  const [pickup, setPickup] = useState<{ lat: number; lng: number; label: string }>({
    lat: userLocation.lat,
    lng: userLocation.lng,
    label: locationLabel,
  });
  const [pickupCustom, setPickupCustom] = useState(false);

  const [destination, setDestination] = useState<PlaceSuggestion | null>(null);
  const [roadRoute, setRoadRoute] = useState<RoadRouteResult | null>(null);
  const [routingBusy, setRoutingBusy] = useState(false);

  // Search overlay modal
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchField, setSearchField] = useState<'destination' | 'pickup'>('destination');
  const [searchText, setSearchText] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [searching, setSearching] = useState(false);

  // Ride selection (Uber bottom sheet)
  const [selectedTaxiId, setSelectedTaxiId] = useState<string | null>(null);
  const [seatsToBook, setSeatsToBook] = useState<number>(1);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [bookingBusy, setBookingBusy] = useState(false);
  const [recenterKey, setRecenterKey] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [toast, setToast] = useState<string | null>(null);

  // Sync pickup to live GPS until user manually edits pickup
  useEffect(() => {
    if (!pickupCustom) {
      setPickup({ lat: userLocation.lat, lng: userLocation.lng, label: locationLabel });
    }
  }, [userLocation, locationLabel, pickupCustom]);

  // Accept destination picked from the Nearby Ranks / Stations tab
  useEffect(() => {
    if (externalDestination) {
      setDestination(externalDestination);
      onClearExternalDestination();
    }
  }, [externalDestination, onClearExternalDestination]);

  // Fetch real street-level driving route from OSRM whenever pickup or destination changes
  useEffect(() => {
    if (!destination) {
      setRoadRoute(null);
      return;
    }
    let cancelled = false;
    setRoutingBusy(true);
    void fetchRoadRoute(
      { lat: pickup.lat, lng: pickup.lng },
      { lat: destination.lat, lng: destination.lng }
    ).then((res) => {
      if (!cancelled) {
        setRoadRoute(res);
        setRoutingBusy(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pickup.lat, pickup.lng, destination?.lat, destination?.lng]);

  // Debounced live Nominatim place search
  useEffect(() => {
    if (!searchOpen) return;
    const q = searchText.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const results = await searchMapPlaces(q, userLocation);
        if (!cancelled) setSuggestions(results);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchText, searchOpen, userLocation]);

  const activeBooking = useMemo(
    () =>
      bookings.find((b) =>
        ['requested', 'accepted', 'arrived', 'boarded', 'in_progress'].includes(b.status)
      ) ?? null,
    [bookings]
  );

  const activeTaxi = useMemo(
    () => (activeBooking ? taxis.find((taxi) => taxi.id === activeBooking.taxiId) ?? null : null),
    [activeBooking, taxis]
  );

  // Countdown timer for pending booking
  useEffect(() => {
    if (!activeBooking || activeBooking.status !== 'requested') return;
    const timer = setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      if (t > activeBooking.expiresAtMs) {
        void expirePendingBooking(activeBooking.id);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [activeBooking]);

  const onlineTaxis = useMemo(() => {
    const tripKm = roadRoute?.distanceKm ?? 5;
    const tripMin = roadRoute?.durationMin ?? estimateEtaMinutes(tripKm);
    return taxis
      .filter((t) => t.isOnline)
      .map((t) => {
        const pickupDistKm = haversineDistanceKm(pickup.lat, pickup.lng, t.lat, t.lng);
        const pickupEtaMin = estimateEtaMinutes(pickupDistKm);
        const estimatedFare =
          t.fareZar > 0 ? t.fareZar : estimateDynamicFareZar(tripKm, 15);
        const reservedSeats = seatReservations
          .filter((reservation) => reservation.taxiId === t.id && reservation.status === 'active')
          .reduce((total, reservation) => total + reservation.seats, 0);
        return {
          taxi: { ...t, availableSeats: Math.max(0, t.availableSeats - reservedSeats) },
          pickupDistKm,
          pickupEtaMin,
          dropoffClock: formatClockEta(pickupEtaMin + tripMin),
          estimatedFare,
        };
      })
      .sort((a, b) => a.pickupDistKm - b.pickupDistKm);
  }, [taxis, seatReservations, pickup.lat, pickup.lng, roadRoute]);

  // Auto-select nearest available taxi when destination is picked
  useEffect(() => {
    if (destination && !selectedTaxiId && onlineTaxis.length > 0) {
      const open = onlineTaxis.find((x) => x.taxi.availableSeats > 0 && x.taxi.acceptingRequests);
      setSelectedTaxiId(open?.taxi.id ?? onlineTaxis[0].taxi.id);
    }
  }, [destination, selectedTaxiId, onlineTaxis]);

  const selectedEntry = useMemo(
    () => onlineTaxis.find((x) => x.taxi.id === selectedTaxiId) ?? onlineTaxis[0] ?? null,
    [onlineTaxis, selectedTaxiId]
  );

  const nearbyHubsSorted = useMemo(() => {
    return detectedHubs
      .map((h) => ({
        hub: h,
        distKm: haversineDistanceKm(userLocation.lat, userLocation.lng, h.lat, h.lng),
      }))
      .sort((a, b) => a.distKm - b.distKm)
      .slice(0, 12);
  }, [detectedHubs, userLocation]);

  const mapPayload = useMemo<UberMapPayload>(() => {
    const pickupEta = selectedEntry?.pickupEtaMin ?? (onlineTaxis[0]?.pickupEtaMin || 4);
    return {
      center: destination ? { lat: pickup.lat, lng: pickup.lng } : userLocation,
      userLocation,
      pickup: destination
        ? { lat: pickup.lat, lng: pickup.lng, label: pickup.label, etaMin: pickupEta }
        : { lat: pickup.lat, lng: pickup.lng, label: pickup.label },
      destination: destination
        ? { lat: destination.lat, lng: destination.lng, label: destination.name }
        : null,
      routeCoords: roadRoute?.coordinates ?? [],
      taxis: onlineTaxis.map(({ taxi }) => ({
        id: taxi.id,
        lat: taxi.lat,
        lng: taxi.lng,
        plate: taxi.registrationPlate,
        availableSeats: taxi.availableSeats,
        heading: taxi.heading,
        selected: taxi.id === selectedEntry?.taxi.id,
      })),
      hubs: nearbyHubsSorted.map(({ hub }) => ({
        id: hub.id,
        name: hub.name,
        kind: hub.kind,
        lat: hub.lat,
        lng: hub.lng,
      })),
      showPickupRadius: !destination,
      fitToRoute: Boolean(destination && roadRoute && roadRoute.coordinates.length > 1),
    };
  }, [
    userLocation,
    pickup,
    destination,
    roadRoute,
    onlineTaxis,
    selectedEntry,
    nearbyHubsSorted,
  ]);

  const selectHubAsDestination = (hub: DetectedTransitHub | { id: string; name: string; lat: number; lng: number }) => {
    setDestination({
      id: hub.id,
      name: hub.name,
      address: 'address' in hub ? hub.address : hub.name,
      lat: hub.lat,
      lng: hub.lng,
    });
  };

  const handleMapTap = async (coords: { lat: number; lng: number }) => {
    const label = await reverseGeocodePoint(coords);
    if (!destination) {
      setDestination({
        id: `pin_${Date.now()}`,
        name: label,
        address: label,
        lat: coords.lat,
        lng: coords.lng,
      });
    } else {
      setPickupCustom(true);
      setPickup({ lat: coords.lat, lng: coords.lng, label });
    }
  };

  const handleConfirmRide = async () => {
    if (bookingBusy) return;
    if (activeBooking) {
      Alert.alert(
        'Active Trip Already Exists',
        'Complete or cancel your current request before booking another ride.'
      );
      return;
    }
    if (!destination) {
      setSearchField('destination');
      setSearchOpen(true);
      return;
    }
    if (!selectedEntry) {
      Alert.alert(
        'No Online Taxis Nearby',
        'No approved drivers are online yet. Sign in on the Driver app and go online to appear live on the map.'
      );
      return;
    }
    if (!firebaseUser) {
      setAuthModalOpen(true);
      return;
    }

    const taxi = selectedEntry.taxi;
    if (taxi.availableSeats < seatsToBook || !taxi.acceptingRequests) {
      Alert.alert('Seats Unavailable', `${taxi.registrationPlate} has ${taxi.availableSeats} seat(s) left.`);
      return;
    }

    setBookingBusy(true);
    try {
      const booking = await requestTaxiSeat({
        passengerUid: firebaseUser.uid,
        passengerName: userProfile?.displayName || firebaseUser.displayName || 'Passenger',
        taxiId: taxi.id,
        pickupAddress: pickup.label,
        pickupLat: pickup.lat,
        pickupLng: pickup.lng,
        destinationAddress: destination.name,
        destinationLat: destination.lat,
        destinationLng: destination.lng,
        seatsRequested: seatsToBook,
        paymentMethod,
        config: platformConfig,
      });
      setToast(`Ride requested! Boarding PIN: ${booking.boardingPin}`);
    } catch (err) {
      Alert.alert('Booking Failed', err instanceof Error ? err.message : 'Could not request seat.');
    } finally {
      setBookingBusy(false);
    }
  };

  const remainingSec = activeBooking
    ? Math.max(0, Math.ceil((activeBooking.expiresAtMs - nowMs) / 1000))
    : 0;

  const paymentOptions: Array<{ id: PaymentMethod; label: string; enabled: boolean }> = [
    { id: 'cash', label: 'Cash', enabled: platformConfig.cashEnabled },
    { id: 'card', label: 'Card', enabled: platformConfig.cardEnabled },
    { id: 'digital_wallet', label: 'Wallet', enabled: platformConfig.digitalWalletEnabled },
  ];

  return (
    <View style={styles.root}>
      {/* REAL LIGHT-MODE UBER STREET MAP */}
      <View style={destination ? styles.mapHalf : styles.mapFull}>
        <UberStreetMap
          payload={mapPayload}
          recenterKey={recenterKey}
          onTaxiPress={(id) => {
            setSelectedTaxiId(id);
            const t = taxis.find((x) => x.id === id);
            if (t && !destination) {
              setToast(`${t.registrationPlate} · ${t.availableSeats} seats open · Enter destination to book`);
            }
          }}
          onHubPress={(hub) => selectHubAsDestination(hub)}
          onMapPress={(coords) => void handleMapTap(coords)}
        />

        {/* Top-left floating Uber circular back / reset button */}
        {destination && !activeBooking && (
          <Pressable
            onPress={() => {
              setDestination(null);
              setRoadRoute(null);
            }}
            style={styles.backCircle}
          >
            <Ionicons name="arrow-back" size={20} color="#000000" />
          </Pressable>
        )}

        {/* Top-right locate + SOS */}
        <View style={styles.topRightControls}>
          <Pressable
            onPress={() => {
              setPickupCustom(false);
              void requestGpsLocation();
              setRecenterKey((k) => k + 1);
            }}
            style={styles.circleBtn}
          >
            <Ionicons name="locate" size={19} color="#111827" />
          </Pressable>
          <Pressable
            onPress={() => onOpenSos(activeBooking?.id, activeBooking?.taxiId)}
            style={styles.sosCircle}
          >
            <Text style={styles.sosCircleText}>SOS</Text>
          </Pressable>
        </View>

        {toast && (
          <Pressable onPress={() => setToast(null)} style={styles.toastPill}>
            <Text style={styles.toastText} numberOfLines={2}>
              {toast}
            </Text>
          </Pressable>
        )}
      </View>

      {/* UBER CLEAN WHITE BOTTOM SHEET */}
      <View style={styles.sheet}>
        <View style={styles.dragHandle} />

        {activeBooking ? (
          /* ACTIVE RIDE SHEET */
          <View style={styles.sheetPad}>
            <View style={styles.activeRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.activeStatus}>
                  {activeBooking.status === 'requested'
                    ? `Connecting to driver (${remainingSec}s)`
                    : activeBooking.status === 'accepted'
                      ? 'Driver is heading to your pickup'
                      : activeBooking.status === 'arrived'
                        ? 'Your taxi has arrived'
                        : 'On trip to destination'}
                </Text>
                <Text style={styles.activeTitle} numberOfLines={1}>
                  {activeBooking.registrationPlate} → {activeBooking.destinationAddress}
                </Text>
                <Text style={styles.activeSub}>
                  {activeBooking.seatsRequested} seat(s) · {formatZar(activeBooking.fareZar)} ·{' '}
                  {activeBooking.paymentMethod}
                </Text>
                {activeBooking.status !== 'requested' && activeTaxi?.verificationStatus === 'approved' && (
                  <View style={styles.driverIdentity}>
                    <Ionicons name="shield-checkmark" size={14} color="#15803D" />
                    <Text style={styles.driverIdentityText} numberOfLines={1}>
                      Verified driver: {activeTaxi.driverName} · {activeTaxi.vehicleModel}
                    </Text>
                  </View>
                )}
              </View>
              <View style={styles.pinBox}>
                <Text style={styles.pinLabel}>PIN</Text>
                <Text style={styles.pinVal}>{activeBooking.boardingPin}</Text>
              </View>
            </View>

            <View style={styles.activeBtnRow}>
              {['requested', 'accepted', 'arrived'].includes(activeBooking.status) && (
                <Pressable
                  onPress={() =>
                    Alert.alert('Cancel Ride?', 'Release your reserved seat(s)?', [
                      { text: 'Keep Ride', style: 'cancel' },
                      {
                        text: 'Cancel',
                        style: 'destructive',
                        onPress: () =>
                          void cancelBookingByPassenger(
                            activeBooking,
                            'Cancelled by passenger',
                            platformConfig
                          ),
                      },
                    ])
                  }
                  style={styles.cancelBtn}
                >
                  <Text style={styles.cancelBtnText}>Cancel Ride</Text>
                </Pressable>
              )}
              <Pressable
                onPress={() => onOpenSos(activeBooking.id, activeBooking.taxiId)}
                style={styles.safetyBtn}
              >
                <Ionicons name="shield-checkmark" size={16} color="#FFFFFF" />
                <Text style={styles.safetyBtnText}>Safety & SOS</Text>
              </Pressable>
            </View>
          </View>
        ) : !destination ? (
          /* MODE 1: UBER "WHERE TO?" + AUTO-DETECTED NEARBY RANKS & BUS STATIONS */
          <View style={styles.sheetPad}>
            <Pressable
              onPress={() => {
                setSearchField('destination');
                setSearchText('');
                setSearchOpen(true);
              }}
              style={styles.whereToBox}
            >
              <Ionicons name="search" size={20} color="#000000" />
              <Text style={styles.whereToText}>Where to?</Text>
              <View style={styles.nowPill}>
                <Ionicons name="time" size={13} color="#111827" />
                <Text style={styles.nowText}>Now</Text>
              </View>
            </Pressable>

            {gpsError && <Text style={styles.gpsWarn}>{gpsError}</Text>}

            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>
                Nearby Taxi Ranks & Bus Stations ({nearbyHubsSorted.length})
              </Text>
              {hubsLoading && <ActivityIndicator size="small" color="#111827" />}
            </View>

            <ScrollView style={styles.hubList} showsVerticalScrollIndicator={false}>
              {nearbyHubsSorted.length === 0 && !hubsLoading ? (
                <Text style={styles.emptyNote}>
                  Search any destination above or tap anywhere on the map to route along real roads.
                </Text>
              ) : (
                nearbyHubsSorted.slice(0, 5).map(({ hub, distKm }) => (
                  <Pressable
                    key={hub.id}
                    onPress={() => selectHubAsDestination(hub)}
                    style={styles.hubRow}
                  >
                    <View
                      style={[
                        styles.hubIcon,
                        hub.kind === 'bus_station' && { backgroundColor: '#EFF6FF' },
                      ]}
                    >
                      <Ionicons
                        name={hub.kind === 'taxi_rank' ? 'car' : 'bus'}
                        size={17}
                        color={hub.kind === 'bus_station' ? '#1D4ED8' : '#111827'}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.hubName} numberOfLines={1}>
                        {hub.name}
                      </Text>
                      <Text style={styles.hubAddr} numberOfLines={1}>
                        {hub.kind === 'taxi_rank' ? 'Taxi Rank' : hub.kind === 'bus_station' ? 'Bus Station' : 'Transit Stop'} ·{' '}
                        {distKm.toFixed(1)} km away
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
                  </Pressable>
                ))
              )}
            </ScrollView>
          </View>
        ) : (
          /* MODE 2: UBER "CHOOSE A RIDE" SHEET (MATCHES UPLOADED SCREENSHOT) */
          <View style={styles.chooseWrap}>
            <View style={styles.chooseHeader}>
              <Text style={styles.chooseSub}>
                {routingBusy
                  ? 'Calculating road route...'
                  : roadRoute
                    ? `Choose a ride · ${roadRoute.distanceKm} km · ${roadRoute.durationMin} min`
                    : 'Choose a ride'}
              </Text>
              <Pressable
                onPress={() => {
                  setSearchField('pickup');
                  setSearchText('');
                  setSearchOpen(true);
                }}
              >
                <Text style={styles.editPickup}>Edit pickup</Text>
              </Pressable>
            </View>

            <ScrollView style={styles.rideList} showsVerticalScrollIndicator={false}>
              {onlineTaxis.length === 0 ? (
                <View style={styles.noTaxisBox}>
                  <Ionicons name="car-outline" size={26} color="#6B7280" />
                  <Text style={styles.noTaxisTitle}>No live taxis online nearby yet</Text>
                  <Text style={styles.noTaxisSub}>
                    Route calculated along real roads ({roadRoute?.distanceKm ?? '—'} km). Once a
                    driver goes online in the Driver app, they appear here automatically.
                  </Text>
                </View>
              ) : (
                onlineTaxis.map(({ taxi, pickupEtaMin, dropoffClock, estimatedFare }) => {
                  const isSel = taxi.id === selectedEntry?.taxi.id;
                  const total = estimatedFare * seatsToBook;
                  return (
                    <Pressable
                      key={taxi.id}
                      onPress={() => setSelectedTaxiId(taxi.id)}
                      style={[styles.rideRow, isSel && styles.rideRowSelected]}
                    >
                      <View style={styles.vehicleArt}>
                        <Ionicons name="bus" size={26} color="#111827" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.rideTitleRow}>
                          <Text style={styles.rideName}>{taxi.registrationPlate}</Text>
                          <Ionicons name="person" size={11} color="#111827" />
                          <Text style={styles.rideCap}>
                            {taxi.availableSeats > 0 ? `${taxi.availableSeats} left` : 'Full'}
                          </Text>
                        </View>
                        <Text style={styles.rideEta}>
                          {dropoffClock} dropoff · {pickupEtaMin} min away
                        </Text>
                        <Text style={styles.rideDriver} numberOfLines={1}>
                          {taxi.vehicleModel} · {taxi.driverName} ★ {taxi.driverRating.toFixed(1)}
                        </Text>
                      </View>
                      <Text style={styles.ridePrice}>{formatZar(total)}</Text>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>

            {/* "How many seats?" row + Payment + Solid Black CTA (Matches Uber Screen 3) */}
            <View style={styles.footerBlock}>
              <View style={styles.seatsRow}>
                <Text style={styles.seatsQuestion}>How many seats?</Text>
                <View style={styles.seatCircles}>
                  {[1, 2, 3, 4].map((num) => {
                    const active = seatsToBook === num;
                    return (
                      <Pressable
                        key={num}
                        onPress={() => setSeatsToBook(num)}
                        style={[styles.seatCircle, active && styles.seatCircleActive]}
                      >
                        <Text style={[styles.seatCircleText, active && styles.seatCircleTextActive]}>
                          {num}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.paymentRow}>
                {paymentOptions
                  .filter((p) => p.enabled)
                  .map((p) => (
                    <Pressable
                      key={p.id}
                      onPress={() => setPaymentMethod(p.id)}
                      style={[styles.payTag, paymentMethod === p.id && styles.payTagActive]}
                    >
                      <Text
                        style={[styles.payTagText, paymentMethod === p.id && styles.payTagTextActive]}
                      >
                        {p.label}
                      </Text>
                    </Pressable>
                  ))}
              </View>

              <Pressable
                disabled={bookingBusy || !selectedEntry || selectedEntry.taxi.availableSeats < 1}
                onPress={() => void handleConfirmRide()}
                style={[
                  styles.blackCta,
                  (!selectedEntry || selectedEntry.taxi.availableSeats < 1) && styles.blackCtaDisabled,
                ]}
              >
                {bookingBusy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.blackCtaText}>
                    {selectedEntry
                      ? `Choose ${selectedEntry.taxi.registrationPlate} · ${formatZar(
                          selectedEntry.estimatedFare * seatsToBook
                        )}`
                      : 'Waiting for Online Taxis'}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        )}
      </View>

      {/* LIVE MAP PLACE SEARCH MODAL (NOMINATIM + DETECTED RANKS) */}
      <Modal visible={searchOpen} animationType="slide">
        <View style={styles.searchModal}>
          <View style={styles.searchTop}>
            <Pressable onPress={() => setSearchOpen(false)} style={styles.searchBack}>
              <Ionicons name="arrow-back" size={22} color="#000000" />
            </Pressable>
            <Text style={styles.searchModalTitle}>
              {searchField === 'destination' ? 'Where to?' : 'Set pickup location'}
            </Text>
          </View>

          <View style={styles.searchInputWrap}>
            <Ionicons name="search" size={18} color="#6B7280" />
            <TextInput
              style={styles.searchInput}
              autoFocus
              value={searchText}
              onChangeText={setSearchText}
              placeholder={
                searchField === 'destination'
                  ? 'Enter any street, mall, rank, or station...'
                  : 'Enter pickup street or landmark...'
              }
              placeholderTextColor="#9CA3AF"
            />
            {searching && <ActivityIndicator size="small" color="#000000" />}
          </View>

          <ScrollView contentContainerStyle={styles.searchList}>
            {searchField === 'pickup' && (
              <Pressable
                onPress={() => {
                  setPickupCustom(false);
                  setPickup({ lat: userLocation.lat, lng: userLocation.lng, label: locationLabel });
                  setSearchOpen(false);
                }}
                style={styles.searchItem}
              >
                <View style={styles.searchIconBox}>
                  <Ionicons name="locate" size={18} color="#2563EB" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.searchItemTitle}>Use Current GPS Location</Text>
                  <Text style={styles.searchItemSub}>{locationLabel}</Text>
                </View>
              </Pressable>
            )}

            {suggestions.map((place) => (
              <Pressable
                key={place.id}
                onPress={() => {
                  if (searchField === 'destination') {
                    setDestination(place);
                  } else {
                    setPickupCustom(true);
                    setPickup({ lat: place.lat, lng: place.lng, label: place.name });
                  }
                  setSearchOpen(false);
                }}
                style={styles.searchItem}
              >
                <View style={styles.searchIconBox}>
                  <Ionicons name="location" size={18} color="#111827" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.searchItemTitle} numberOfLines={1}>
                    {place.name}
                  </Text>
                  <Text style={styles.searchItemSub} numberOfLines={1}>
                    {place.address}
                  </Text>
                </View>
              </Pressable>
            ))}

            {searchText.trim().length < 2 && nearbyHubsSorted.length > 0 && (
              <>
                <Text style={styles.searchSectionHeading}>
                  Detected Taxi Ranks & Bus Stations Near You
                </Text>
                {nearbyHubsSorted.map(({ hub, distKm }) => (
                  <Pressable
                    key={hub.id}
                    onPress={() => {
                      if (searchField === 'destination') {
                        selectHubAsDestination(hub);
                      } else {
                        setPickupCustom(true);
                        setPickup({ lat: hub.lat, lng: hub.lng, label: hub.name });
                      }
                      setSearchOpen(false);
                    }}
                    style={styles.searchItem}
                  >
                    <View style={styles.searchIconBox}>
                      <Ionicons
                        name={hub.kind === 'taxi_rank' ? 'car' : 'bus'}
                        size={17}
                        color="#111827"
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.searchItemTitle} numberOfLines={1}>
                        {hub.name}
                      </Text>
                      <Text style={styles.searchItemSub} numberOfLines={1}>
                        {hub.address} · {distKm.toFixed(1)} km
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </>
            )}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  mapFull: { flex: 1, position: 'relative' },
  mapHalf: { height: '42%', position: 'relative' },
  backCircle: {
    position: 'absolute',
    top: 14,
    left: 14,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 6,
  },
  topRightControls: {
    position: 'absolute',
    top: 14,
    right: 14,
    gap: 8,
    alignItems: 'center',
  },
  circleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 6,
  },
  sosCircle: {
    width: 42,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  sosCircleText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  toastPill: {
    position: 'absolute',
    bottom: 12,
    left: 14,
    right: 14,
    backgroundColor: '#000000',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  toastText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600', textAlign: 'center' },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 14,
    elevation: 10,
    maxHeight: '60%',
  },
  dragHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D1D5DB',
    alignSelf: 'center',
    marginTop: 8,
    marginBottom: 4,
  },
  sheetPad: { paddingHorizontal: 16, paddingBottom: 14, paddingTop: 6, gap: 10 },
  whereToBox: {
    height: 50,
    borderRadius: 10,
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  whereToText: { flex: 1, fontSize: 17, fontWeight: '700', color: '#111827' },
  nowPill: {
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  nowText: { fontSize: 12, fontWeight: '700', color: '#111827' },
  gpsWarn: { fontSize: 11, color: '#B45309', backgroundColor: '#FEF3C7', padding: 8, borderRadius: 8 },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  sectionTitle: { fontSize: 12, fontWeight: '700', color: '#6B7280', textTransform: 'uppercase' },
  hubList: { maxHeight: 200 },
  emptyNote: { fontSize: 12, color: '#6B7280', paddingVertical: 14, textAlign: 'center' },
  hubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  hubIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hubName: { fontSize: 14, fontWeight: '700', color: '#111827' },
  hubAddr: { fontSize: 12, color: '#6B7280', marginTop: 1 },
  chooseWrap: { flexShrink: 1 },
  chooseHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  chooseSub: { fontSize: 13, fontWeight: '600', color: '#374151' },
  editPickup: { fontSize: 12, fontWeight: '700', color: '#2563EB' },
  rideList: { maxHeight: 205 },
  noTaxisBox: { padding: 20, alignItems: 'center', gap: 6 },
  noTaxisTitle: { fontSize: 14, fontWeight: '700', color: '#111827' },
  noTaxisSub: { fontSize: 12, color: '#6B7280', textAlign: 'center', lineHeight: 18 },
  rideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  rideRowSelected: { backgroundColor: '#F3F4F6' },
  vehicleArt: {
    width: 48,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rideTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  rideName: { fontSize: 15, fontWeight: '800', color: '#111827' },
  rideCap: { fontSize: 12, fontWeight: '600', color: '#111827' },
  rideEta: { fontSize: 12, color: '#4B5563', marginTop: 2 },
  rideDriver: { fontSize: 11, color: '#6B7280', marginTop: 1 },
  ridePrice: { fontSize: 15, fontWeight: '800', color: '#111827' },
  footerBlock: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 14,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    gap: 10,
  },
  seatsRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  seatsQuestion: { fontSize: 13, fontWeight: '700', color: '#111827' },
  seatCircles: { flexDirection: 'row', gap: 8 },
  seatCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  seatCircleActive: { backgroundColor: '#000000' },
  seatCircleText: { fontSize: 13, fontWeight: '700', color: '#111827' },
  seatCircleTextActive: { color: '#FFFFFF' },
  paymentRow: { flexDirection: 'row', gap: 8 },
  payTag: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#F3F4F6',
  },
  payTagActive: { backgroundColor: '#111827' },
  payTagText: { fontSize: 12, fontWeight: '600', color: '#374151' },
  payTagTextActive: { color: '#FFFFFF' },
  blackCta: {
    height: 50,
    borderRadius: 8,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  blackCtaDisabled: { backgroundColor: '#9CA3AF' },
  blackCtaText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  activeRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  activeStatus: { fontSize: 12, fontWeight: '700', color: '#15803D' },
  activeTitle: { fontSize: 16, fontWeight: '800', color: '#111827', marginTop: 2 },
  driverIdentity: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 5 },
  driverIdentityText: { flex: 1, fontSize: 11, color: '#15803D', fontWeight: '700' },
  activeSub: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  pinBox: {
    backgroundColor: '#111827',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    alignItems: 'center',
  },
  pinLabel: { color: '#9CA3AF', fontSize: 9, fontWeight: '700' },
  pinVal: { color: '#FFFFFF', fontSize: 17, fontWeight: '900', letterSpacing: 1.5 },
  activeBtnRow: { flexDirection: 'row', gap: 10 },
  cancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: { fontSize: 13, fontWeight: '700', color: '#111827' },
  safetyBtn: {
    flex: 1,
    height: 44,
    borderRadius: 8,
    backgroundColor: '#DC2626',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  safetyBtnText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  searchModal: { flex: 1, backgroundColor: '#FFFFFF', paddingTop: 48 },
  searchTop: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 12,
  },
  searchBack: { padding: 4 },
  searchModalTitle: { fontSize: 18, fontWeight: '800', color: '#111827' },
  searchInputWrap: {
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
  searchSectionHeading: {
    fontSize: 12,
    fontWeight: '700',
    color: '#6B7280',
    textTransform: 'uppercase',
    marginTop: 10,
    marginBottom: 6,
  },
  searchItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  searchIconBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchItemTitle: { fontSize: 14, fontWeight: '700', color: '#111827' },
  searchItemSub: { fontSize: 12, color: '#6B7280', marginTop: 2 },
});
