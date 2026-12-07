import React from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { formatZar } from '@drixgo/shared';
import { useDriver } from '../context/DriverContext';
import { COLORS } from '../theme';

export function OperatorFleetScreen() {
  const { myTaxis, bookings, dataLoading } = useDriver();
  const online = myTaxis.filter((taxi) => taxi.isOnline && taxi.verificationStatus === 'approved').length;
  const occupied = myTaxis.reduce((sum, taxi) => sum + taxi.occupiedSeats, 0);
  const reserved = myTaxis.reduce((sum, taxi) => sum + (taxi.reservedSeats ?? 0), 0);
  const completed = bookings.filter((booking) => booking.status === 'completed');
  const gross = completed.reduce((sum, booking) => sum + booking.fareZar, 0);

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Operator Fleet Overview</Text>
      <Text style={styles.sub}>Vehicles assigned to your operator account</Text>
      <View style={styles.metrics}>
        <Metric label="Fleet vehicles" value={String(myTaxis.length)} />
        <Metric label="Online" value={String(online)} />
        <Metric label="Seats occupied / reserved" value={`${occupied} / ${reserved}`} />
        <Metric label="Completed trip value" value={formatZar(gross)} />
      </View>
      <Text style={styles.section}>Your vehicles</Text>
      {dataLoading ? <Text style={styles.sub}>Loading fleet…</Text> : myTaxis.length === 0 ? (
        <Text style={styles.empty}>No vehicles have been assigned to your operator account yet. Contact DrixGO Control.</Text>
      ) : myTaxis.map((taxi) => (
        <View key={taxi.id} style={styles.card}>
          {taxi.vehiclePhotoUrl ? <Image source={{ uri: taxi.vehiclePhotoUrl }} style={styles.photo} /> : null}
          <View style={styles.cardHead}>
            <Text style={styles.plate}>{taxi.registrationPlate}</Text>
            <Text style={styles.status}>{taxi.verificationStatus.toUpperCase()}</Text>
          </View>
          <Text style={styles.sub}>{taxi.vehicleModel} ({taxi.vehicleYear}) · {taxi.driverName}</Text>
          <Text style={styles.details}>Route: {taxi.routeName || 'Not assigned'}</Text>
          <Text style={styles.details}>Seats: {taxi.occupiedSeats} occupied · {taxi.reservedSeats ?? 0} reserved · {taxi.availableSeats} available of {taxi.capacity}</Text>
          <Text style={styles.details}>Driver status: {taxi.isOnline ? 'Online' : 'Offline'}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <View style={styles.metric}><Text style={styles.metricValue}>{value}</Text><Text style={styles.metricLabel}>{label}</Text></View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.surface },
  content: { padding: 16, gap: 12, paddingBottom: 28 },
  title: { fontSize: 20, fontWeight: '900', color: COLORS.navy900 },
  sub: { fontSize: 12, color: COLORS.slate600 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metric: { minWidth: '47%', flexGrow: 1, padding: 14, borderRadius: 14, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.slate200 },
  metricValue: { fontSize: 18, fontWeight: '900', color: COLORS.navy900 },
  metricLabel: { fontSize: 11, color: COLORS.slate600, marginTop: 4 },
  section: { fontSize: 15, fontWeight: '900', color: COLORS.navy900, marginTop: 6 },
  empty: { padding: 18, backgroundColor: COLORS.white, borderRadius: 12, color: COLORS.slate600, lineHeight: 20 },
  card: { padding: 14, backgroundColor: COLORS.white, borderRadius: 14, borderWidth: 1, borderColor: COLORS.slate200, gap: 5 },
  photo: { width: '100%', height: 150, borderRadius: 10, marginBottom: 4 },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  plate: { fontSize: 15, fontWeight: '900', color: COLORS.navy900 },
  status: { fontSize: 10, fontWeight: '900', color: COLORS.navy900, backgroundColor: COLORS.slate100, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 99 },
  details: { fontSize: 12, color: COLORS.slate700 },
});
