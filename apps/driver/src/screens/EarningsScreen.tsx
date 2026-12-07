import React, { useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { driverConfirmCashPayment, formatTimestamp, formatZar, rateBookingParticipant } from '@drixgo/shared';
import { useDriver } from '../context/DriverContext';
import { COLORS } from '../theme';

export function EarningsScreen() {
  const { firebaseUser, bookings, setAuthModalOpen } = useDriver();
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);

  const completed = useMemo(
    () => bookings.filter((b) => b.status === 'completed'),
    [bookings]
  );

  const summary = useMemo(() => {
    const confirmed = completed.filter((b) => b.paymentStatus === 'paid');
    const pending = completed.filter((b) => b.paymentStatus === 'pending');
    const gross = confirmed.reduce((s, b) => s + b.fareZar, 0);
    const fee = confirmed.reduce((s, b) => s + b.platformFeeZar, 0);
    const net = confirmed.reduce((s, b) => s + b.driverEarningsZar, 0);
    const pendingNet = pending.reduce((s, b) => s + b.driverEarningsZar, 0);
    const seats = confirmed.reduce((s, b) => s + b.seatsRequested, 0);
    return { gross, fee, net, pendingNet, seats };
  }, [completed]);

  if (!firebaseUser) {
    return (
      <View style={styles.gate}>
        <Text style={styles.gateTitle}>Driver ZAR Earnings</Text>
        <Text style={styles.gateSub}>Sign in to view completed trip payouts and commission breakdown.</Text>
        <Pressable onPress={() => setAuthModalOpen(true)} style={styles.primaryBtn}>
          <Text style={styles.primaryBtnText}>Sign In</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={styles.content}
      data={completed}
      keyExtractor={(b) => b.id}
      ListHeaderComponent={
        <View style={styles.headerWrap}>
          <View style={styles.heroCard}>
            <Text style={styles.heroLabel}>CONFIRMED NET PAYOUT (ZAR)</Text>
            <Text style={styles.heroVal}>{formatZar(summary.net)}</Text>
            <View style={styles.heroRow}>
              <Text style={styles.heroMeta}>Gross: {formatZar(summary.gross)}</Text>
              <Text style={styles.heroMeta}>Platform Fee: {formatZar(summary.fee)}</Text>
              <Text style={styles.heroMeta}>Seats: {summary.seats}</Text>
            </View>
            <Text style={styles.pendingMeta}>Pending confirmation: {formatZar(summary.pendingNet)}</Text>
          </View>
          <Text style={styles.listTitle}>Completed Trips ({completed.length})</Text>
        </View>
      }
      ListEmptyComponent={
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>Complete your first trip to record ZAR earnings here.</Text>
        </View>
      }
      renderItem={({ item: b }) => (
        <View style={styles.tripCard}>
          <View style={styles.row}>
            <Text style={styles.name}>{b.passengerName}</Text>
            <Text style={styles.netVal}>+{formatZar(b.driverEarningsZar)}</Text>
          </View>
          <Text style={styles.meta}>
            {b.routeName} · {b.seatsRequested} seat(s) · {b.paymentMethod}
          </Text>
          <Text style={styles.time}>{formatTimestamp(b.createdAt)}</Text>
          <Text style={[styles.paymentState, b.paymentStatus === 'paid' ? styles.paymentPaid : styles.paymentPending]}>
            {b.paymentStatus === 'paid' ? 'Payment confirmed' : 'Payment pending confirmation'}
          </Text>
          {b.paymentMethod === 'cash' && b.paymentStatus === 'pending' && (
            <Pressable
              disabled={busyPaymentId !== null}
              onPress={() => {
                setBusyPaymentId(b.id);
                void driverConfirmCashPayment(b.id)
                  .catch((error) => Alert.alert(
                    'Cash confirmation failed',
                    error instanceof Error ? error.message : 'Could not confirm cash received.'
                  ))
                  .finally(() => setBusyPaymentId(null));
              }}
              style={styles.confirmCashBtn}
            >
              <Text style={styles.confirmCashText}>
                {busyPaymentId === b.id ? 'Confirming…' : 'Confirm cash received'}
              </Text>
            </Pressable>
          )}

          <View style={styles.rateRow}>
            <Text style={styles.rateLabel}>Rate passenger:</Text>
            <View style={styles.stars}>
              {[1, 2, 3, 4, 5].map((star) => (
                <Pressable
                  key={star}
                  onPress={() => void rateBookingParticipant(b.id, 'passengerRating', star)}
                >
                  <Ionicons
                    name={star <= b.passengerRating ? 'star' : 'star-outline'}
                    size={20}
                    color={star <= b.passengerRating ? '#F59E0B' : COLORS.slate300}
                  />
                </Pressable>
              ))}
            </View>
          </View>
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.surface },
  content: { padding: 14, gap: 12, paddingBottom: 28 },
  gate: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 10 },
  gateTitle: { fontSize: 18, fontWeight: '900', color: COLORS.navy900 },
  gateSub: { fontSize: 13, color: COLORS.slate600, textAlign: 'center' },
  primaryBtn: { backgroundColor: COLORS.lime, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 12 },
  primaryBtnText: { fontWeight: '700', color: COLORS.white },
  headerWrap: { gap: 14, marginBottom: 4 },
  heroCard: {
    backgroundColor: COLORS.navy900,
    borderRadius: 18,
    padding: 18,
    gap: 6,
  },
  heroLabel: { color: COLORS.slate300, fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  heroVal: { color: COLORS.white, fontSize: 30, fontWeight: '800' },
  pendingMeta: { color: '#FCD34D', fontSize: 11, fontWeight: '700', marginTop: 3 },
  paymentState: { fontSize: 11, fontWeight: '700', marginTop: 2 },
  paymentPaid: { color: '#15803D' },
  paymentPending: { color: '#B45309' },
  confirmCashBtn: { alignSelf: 'flex-start', marginTop: 5, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: '#ECFDF5' },
  confirmCashText: { color: '#166534', fontSize: 11, fontWeight: '800' },
  heroRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  heroMeta: { color: COLORS.slate300, fontSize: 11, fontWeight: '600' },
  listTitle: { fontSize: 15, fontWeight: '900', color: COLORS.navy900 },
  emptyBox: { paddingVertical: 36, alignItems: 'center' },
  emptyText: { fontSize: 12, color: COLORS.slate500 },
  tripCard: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.slate200,
    gap: 5,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  name: { fontSize: 14, fontWeight: '800', color: COLORS.navy900 },
  netVal: { fontSize: 15, fontWeight: '900', color: COLORS.emerald600 },
  meta: { fontSize: 12, color: COLORS.slate600 },
  time: { fontSize: 11, color: COLORS.slate400 },
  rateRow: {
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.slate100,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  rateLabel: { fontSize: 12, fontWeight: '600', color: COLORS.slate600 },
  stars: { flexDirection: 'row', gap: 5 },
});
