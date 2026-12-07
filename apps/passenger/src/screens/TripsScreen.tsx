import React, { useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  formatTimestamp,
  formatZar,
  haversineDistanceKm,
  estimateEtaMinutes,
  rateBookingParticipant,
} from '@drixgo/shared';
import { usePassenger } from '../context/PassengerContext';
import { COLORS } from '../theme';
import { PayFastCheckout } from '../components/PayFastCheckout';

const BOOKING_STEPS = [
  { key: 'requested', label: 'Requested' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'arrived', label: 'Arrived' },
  { key: 'boarded', label: 'Boarded' },
  { key: 'in_progress', label: 'On trip' },
  { key: 'completed', label: 'Done' },
] as const;

export function TripsScreen() {
  const { firebaseUser, bookings, taxis, userLocation, gpsLive, setAuthModalOpen } = usePassenger();
  const [checkoutBookingId, setCheckoutBookingId] = useState<string | null>(null);

  if (!firebaseUser) {
    return (
      <View style={styles.authGate}>
        <Ionicons name="receipt-outline" size={40} color={COLORS.navy900} />
        <Text style={styles.gateTitle}>Your DrixGO Trip Receipts</Text>
        <Text style={styles.gateSub}>
          Sign in to view active boarding PINs, trip history, ZAR receipts, and driver ratings.
        </Text>
        <Pressable onPress={() => setAuthModalOpen(true)} style={styles.signInBtn}>
          <Text style={styles.signInBtnText}>Sign In or Create Account</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
    <FlatList
      style={styles.root}
      contentContainerStyle={styles.content}
      data={bookings}
      keyExtractor={(b) => b.id}
      ListHeaderComponent={
        <View style={styles.header}>
          <Text style={styles.title}>My Trips & Receipts</Text>
          <Text style={styles.subtitle}>{bookings.length} recorded trip(s)</Text>
        </View>
      }
      ListEmptyComponent={
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTitle}>No trips yet</Text>
          <Text style={styles.emptySub}>
            Discover a nearby minibus taxi on the Map tab to reserve your first seat.
          </Text>
        </View>
      }
      renderItem={({ item: b }) => (
        <View style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.plate}>{b.registrationPlate}</Text>
            <View style={styles.statusBadge}>
              <Text style={styles.statusText}>{b.status.replace('_', ' ').toUpperCase()}</Text>
            </View>
          </View>

          <Text style={styles.route}>{b.routeName}</Text>
          <Text style={styles.addr}>
            {b.pickupAddress} → {b.destinationAddress}
          </Text>
          {['rejected', 'cancelled', 'expired'].includes(b.status) ? (
            <View style={styles.terminalStatus}><Text style={styles.terminalStatusText}>Booking {b.status}. No further trip actions are available.</Text></View>
          ) : (
            <View style={styles.progressTrack}>
              {BOOKING_STEPS.map((step, index) => {
                const currentIndex = BOOKING_STEPS.findIndex((item) => item.key === b.status);
                const complete = currentIndex >= index;
                return (
                  <View key={step.key} style={styles.progressStep}>
                    <View style={[styles.progressDot, complete && styles.progressDotDone]} />
                    <Text style={[styles.progressLabel, complete && styles.progressLabelDone]}>{step.label}</Text>
                  </View>
                );
              })}
            </View>
          )}
          {['requested', 'accepted', 'arrived', 'boarded', 'in_progress'].includes(b.status) && (() => {
            const liveTaxi = taxis.find((taxi) => taxi.id === b.taxiId);
            const distanceKm = liveTaxi && gpsLive
              ? haversineDistanceKm(userLocation.lat, userLocation.lng, liveTaxi.lat, liveTaxi.lng)
              : null;
            return (
              <View style={styles.trackingCard}>
                <View style={styles.trackingTop}>
                  <Ionicons name="navigate-circle" size={20} color={COLORS.navy900} />
                  <Text style={styles.trackingTitle}>Live ride tracking</Text>
                  <View style={[styles.liveDot, { backgroundColor: liveTaxi?.isOnline ? COLORS.emerald600 : COLORS.amber600 }]} />
                  <Text style={styles.trackingState}>{liveTaxi?.isOnline ? 'LIVE' : 'UPDATING'}</Text>
                </View>
                {liveTaxi?.vehiclePhotoUrl ? (
                  <View style={styles.vehiclePhotoWrap}>
                    <Image source={{ uri: liveTaxi.vehiclePhotoUrl }} style={styles.vehiclePhoto} resizeMode="cover" />
                    <View style={styles.photoPlate}><Text style={styles.photoPlateText}>{b.registrationPlate}</Text><Text style={styles.photoPlateZa}>ZA</Text></View>
                  </View>
                ) : null}
                <Text style={styles.trackingModel}>{liveTaxi?.vehicleModel || 'Your assigned taxi'} · {b.registrationPlate}</Text>
                {distanceKm !== null ? (
                  <Text style={styles.trackingDetail}>{distanceKm.toFixed(1)} km from your current location · Approx. {estimateEtaMinutes(distanceKm)} min</Text>
                ) : (
                  <Text style={styles.trackingDetail}>{gpsLive ? 'Waiting for the driver location update…' : 'Enable your location to calculate distance and estimated arrival.'}</Text>
                )}
                <Text style={styles.trackingHint}>Distance and ETA update from the driver's latest shared GPS position. Actual arrival times can vary with traffic and stops.</Text>
              </View>
            );
          })()}

          <View style={styles.metaGrid}>
            <Text style={styles.metaItem}>
              Seats: <Text style={styles.bold}>{b.seatsRequested}</Text>
            </Text>
            <Text style={styles.metaItem}>
              Fare: <Text style={styles.bold}>{formatZar(b.fareZar)}</Text>
            </Text>
            <Text style={styles.metaItem}>
              Pay: <Text style={styles.bold}>{b.paymentMethod}</Text>
            </Text>
            <Text style={styles.metaItem}>
              PIN: <Text style={styles.bold}>{b.boardingPin}</Text>
            </Text>
          </View>

          <View style={styles.paymentRow}>
            <Text style={styles.paymentLabel}>Payment status</Text>
            <Text style={[styles.paymentValue, b.paymentStatus === 'paid' ? styles.paymentPaid : styles.paymentPending]}>
              {b.paymentStatus === 'paid'
                ? 'Confirmed'
                : b.paymentMethod === 'cash'
                  ? 'Awaiting driver confirmation'
                  : 'Awaiting payment confirmation'}
            </Text>
          </View>
          <Text style={styles.time}>{formatTimestamp(b.createdAt)}</Text>

          {b.paymentMethod !== 'cash' && b.paymentStatus === 'pending' && !['cancelled', 'rejected', 'expired'].includes(b.status) && (
            <Pressable onPress={() => setCheckoutBookingId(b.id)} style={styles.payButton}>
              <Text style={styles.payButtonText}>Pay securely with PayFast</Text>
            </Pressable>
          )}

          {b.status === 'completed' && (
            <View style={styles.ratingRow}>
              <Text style={styles.ratingLabel}>
                {b.driverRating > 0 ? 'Your driver rating:' : 'Rate your driver:'}
              </Text>
              <View style={styles.stars}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <Pressable
                    key={star}
                    onPress={() => void rateBookingParticipant(b.id, 'driverRating', star)}
                  >
                    <Ionicons
                      name={star <= b.driverRating ? 'star' : 'star-outline'}
                      size={22}
                      color={star <= b.driverRating ? '#F59E0B' : COLORS.slate300}
                    />
                  </Pressable>
                ))}
              </View>
            </View>
          )}
        </View>
      )}
    />
    <PayFastCheckout
      visible={checkoutBookingId !== null}
      bookingId={checkoutBookingId || ''}
      onClose={() => setCheckoutBookingId(null)}
    />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.surface },
  content: { padding: 14, gap: 12, paddingBottom: 28 },
  header: { marginBottom: 4 },
  title: { fontSize: 20, fontWeight: '900', color: COLORS.navy900 },
  subtitle: { fontSize: 12, color: COLORS.slate600, marginTop: 2 },
  authGate: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 10,
    backgroundColor: COLORS.surface,
  },
  gateTitle: { fontSize: 18, fontWeight: '800', color: COLORS.navy900 },
  gateSub: { fontSize: 13, color: COLORS.slate600, textAlign: 'center', lineHeight: 20 },
  signInBtn: {
    marginTop: 8,
    backgroundColor: COLORS.lime,
    paddingHorizontal: 22,
    paddingVertical: 14,
    borderRadius: 14,
  },
  signInBtnText: { fontSize: 14, fontWeight: '700', color: COLORS.white },
  emptyBox: { alignItems: 'center', paddingVertical: 48, gap: 6 },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: COLORS.navy900 },
  emptySub: { fontSize: 12, color: COLORS.slate500, textAlign: 'center' },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 15,
    borderWidth: 1,
    borderColor: COLORS.slate200,
    gap: 6,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  plate: { fontSize: 15, fontWeight: '900', color: COLORS.navy900 },
  statusBadge: {
    backgroundColor: COLORS.slate100,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusText: { fontSize: 10, fontWeight: '800', color: COLORS.navy800 },
  route: { fontSize: 13, fontWeight: '700', color: COLORS.navy800 },
  progressTrack: { flexDirection: 'row', justifyContent: 'space-between', gap: 3, marginTop: 8, paddingVertical: 8 },
  progressStep: { flex: 1, alignItems: 'center', gap: 5 },
  progressDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: COLORS.slate300 },
  progressDotDone: { backgroundColor: COLORS.emerald600 },
  progressLabel: { fontSize: 8, color: COLORS.slate400, textAlign: 'center' },
  progressLabelDone: { color: COLORS.navy900, fontWeight: '800' },
  terminalStatus: { padding: 10, borderRadius: 9, backgroundColor: COLORS.slate100 },
  terminalStatusText: { fontSize: 11, color: COLORS.slate700, fontWeight: '700' },
  trackingCard: { marginTop: 8, padding: 12, borderRadius: 12, backgroundColor: '#EEF2F7', gap: 5 },
  trackingTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  trackingTitle: { flex: 1, fontSize: 12, fontWeight: '800', color: COLORS.navy900 },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  trackingState: { fontSize: 9, fontWeight: '900', color: COLORS.navy800, letterSpacing: 0.7 },
  trackingModel: { fontSize: 11, fontWeight: '700', color: COLORS.navy800 },
  vehiclePhotoWrap: { height: 132, borderRadius: 10, overflow: 'hidden', backgroundColor: COLORS.slate100, position: 'relative' },
  vehiclePhoto: { width: '100%', height: '100%' },
  photoPlate: { position: 'absolute', bottom: 8, right: 8, minWidth: 100, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4, borderWidth: 2, borderColor: '#1D4ED8', backgroundColor: '#FFFFFF' },
  photoPlateText: { fontSize: 12, fontWeight: '900', letterSpacing: 1, color: '#111827' },
  photoPlateZa: { fontSize: 8, fontWeight: '900', color: '#1D4ED8' },
  trackingDetail: { fontSize: 12, color: COLORS.navy900, fontWeight: '700' },
  trackingHint: { fontSize: 10, color: COLORS.slate600, lineHeight: 14 },
  addr: { fontSize: 12, color: COLORS.slate600 },
  metaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 4 },
  metaItem: { fontSize: 12, color: COLORS.slate600 },
  bold: { fontWeight: '800', color: COLORS.navy900 },
  payButton: { alignSelf: 'flex-start', marginTop: 8, backgroundColor: COLORS.navy900, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10 },
  payButtonText: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
  paymentRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 3 },
  paymentLabel: { fontSize: 11, color: COLORS.slate600 },
  paymentValue: { fontSize: 11, fontWeight: '800' },
  paymentPaid: { color: COLORS.emerald600 },
  paymentPending: { color: COLORS.amber600 },
  time: { fontSize: 11, color: COLORS.slate400, marginTop: 2 },
  ratingRow: {
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.slate100,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  ratingLabel: { fontSize: 12, fontWeight: '700', color: COLORS.slate700 },
  stars: { flexDirection: 'row', gap: 6 },
});
