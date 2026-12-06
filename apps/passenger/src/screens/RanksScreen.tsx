import React, { useMemo } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { haversineDistanceKm, PlaceSuggestion } from '@drixgo/shared';
import { usePassenger } from '../context/PassengerContext';

interface RanksScreenProps {
  onSelectHubDestination: (place: PlaceSuggestion) => void;
}

export function RanksScreen({ onSelectHubDestination }: RanksScreenProps) {
  const { detectedHubs, hubsLoading, refreshNearbyHubs, taxis, userLocation } = usePassenger();

  const enriched = useMemo(
    () =>
      detectedHubs
        .map((hub) => {
          const distKm = haversineDistanceKm(userLocation.lat, userLocation.lng, hub.lat, hub.lng);
          const nearbyTaxis = taxis.filter(
            (t) => t.isOnline && haversineDistanceKm(hub.lat, hub.lng, t.lat, t.lng) <= 2.5
          );
          return { hub, distKm, nearbyCount: nearbyTaxis.length };
        })
        .sort((a, b) => a.distKm - b.distKm),
    [detectedHubs, taxis, userLocation]
  );

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={styles.content}
      data={enriched}
      keyExtractor={(item) => item.hub.id}
      ListHeaderComponent={
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Nearby Ranks & Bus Stations</Text>
            <Text style={styles.subtitle}>
              Automatically detected from live map data around your current GPS location.
            </Text>
          </View>
          <Pressable onPress={() => void refreshNearbyHubs()} style={styles.refreshBtn}>
            {hubsLoading ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="refresh" size={18} color="#FFFFFF" />
            )}
          </Pressable>
        </View>
      }
      ListEmptyComponent={
        <View style={styles.emptyBox}>
          <Ionicons name="bus-outline" size={32} color="#9CA3AF" />
          <Text style={styles.emptyTitle}>
            {hubsLoading ? 'Detecting nearby ranks and stations...' : 'No ranks detected within 8 km'}
          </Text>
          <Text style={styles.emptySub}>
            Enable GPS or tap refresh to scan OpenStreetMap taxi ranks and bus stations in your area.
          </Text>
        </View>
      }
      renderItem={({ item: { hub, distKm, nearbyCount } }) => (
        <Pressable
          onPress={() =>
            onSelectHubDestination({
              id: hub.id,
              name: hub.name,
              address: hub.address,
              lat: hub.lat,
              lng: hub.lng,
            })
          }
          style={styles.card}
        >
          <View style={styles.iconCol}>
            <Ionicons
              name={hub.kind === 'taxi_rank' ? 'car' : 'bus'}
              size={20}
              color={hub.kind === 'bus_station' ? '#1D4ED8' : '#111827'}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{hub.name}</Text>
            <Text style={styles.meta}>
              {hub.kind === 'taxi_rank'
                ? 'Registered Taxi Rank'
                : hub.kind === 'bus_station'
                  ? 'Bus / Transit Station'
                  : 'Bus Stop'}{' '}
              · {distKm.toFixed(1)} km away
            </Text>
            {nearbyCount > 0 && (
              <Text style={styles.liveCount}>{nearbyCount} online taxi(s) nearby</Text>
            )}
          </View>
          <View style={styles.goBtn}>
            <Text style={styles.goBtnText}>Go</Text>
          </View>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  content: { padding: 16, gap: 10, paddingBottom: 28 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  title: { fontSize: 19, fontWeight: '800', color: '#111827' },
  subtitle: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  refreshBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: { alignItems: 'center', paddingVertical: 48, gap: 8 },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#111827' },
  emptySub: { fontSize: 12, color: '#6B7280', textAlign: 'center' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
  },
  iconCol: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontSize: 14, fontWeight: '700', color: '#111827' },
  meta: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  liveCount: { fontSize: 11, fontWeight: '700', color: '#15803D', marginTop: 3 },
  goBtn: {
    backgroundColor: '#000000',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  goBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
});
