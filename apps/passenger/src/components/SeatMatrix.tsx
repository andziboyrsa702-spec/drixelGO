import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { computeOccupancyStatus, getOccupancyMeta } from '@drixgo/shared';
import { COLORS } from '../theme';

interface SeatMatrixProps {
  capacity: number;
  occupiedSeats: number;
  compact?: boolean;
}

export function SeatMatrix({ capacity, occupiedSeats, compact = false }: SeatMatrixProps) {
  const safeCap = Math.max(4, Math.min(30, capacity));
  const safeOcc = Math.max(0, Math.min(safeCap, occupiedSeats));
  const available = safeCap - safeOcc;
  const status = computeOccupancyStatus(safeOcc, safeCap);
  const meta = getOccupancyMeta(status);
  const pct = Math.round((safeOcc / safeCap) * 100);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={[styles.statusText, { color: meta.textHex }]}>
          {meta.shortLabel} · {safeOcc}/{safeCap} occupied
        </Text>
        <Text style={styles.availText}>
          {available} {available === 1 ? 'seat' : 'seats'} left
        </Text>
      </View>

      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: meta.barHex }]} />
      </View>

      {!compact && (
        <View style={styles.gridWrap}>
          <View style={styles.grid}>
            {Array.from({ length: safeCap }).map((_, idx) => {
              const isOccupied = idx < safeOcc;
              return (
                <View
                  key={idx}
                  style={[styles.seatCell, isOccupied ? styles.seatOccupied : styles.seatOpen]}
                >
                  <Text
                    style={[
                      styles.seatNumber,
                      isOccupied ? styles.seatNumberOccupied : styles.seatNumberOpen,
                    ]}
                  >
                    {idx + 1}
                  </Text>
                </View>
              );
            })}
          </View>
          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: COLORS.lime }]} />
              <Text style={styles.legendLabel}>Available ({available})</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: COLORS.navy900 }]} />
              <Text style={styles.legendLabel}>Occupied ({safeOcc})</Text>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 8 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusText: { fontSize: 12, fontWeight: '600' },
  availText: { fontSize: 13, fontWeight: '800', color: COLORS.navy900 },
  barTrack: {
    height: 7,
    backgroundColor: COLORS.slate200,
    borderRadius: 999,
    overflow: 'hidden',
  },
  barFill: { height: '100%', borderRadius: 999 },
  gridWrap: { marginTop: 4, gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  seatCell: {
    width: 26,
    height: 26,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seatOccupied: { backgroundColor: COLORS.navy900 },
  seatOpen: {
    backgroundColor: COLORS.lime,
    borderWidth: 1,
    borderColor: 'rgba(8,16,30,0.18)',
  },
  seatNumber: { fontSize: 10, fontWeight: '700' },
  seatNumberOccupied: { color: COLORS.slate300 },
  seatNumberOpen: { color: COLORS.white },
  legendRow: { flexDirection: 'row', gap: 16 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 10, height: 10, borderRadius: 3 },
  legendLabel: { fontSize: 11, color: COLORS.slate500 },
});
