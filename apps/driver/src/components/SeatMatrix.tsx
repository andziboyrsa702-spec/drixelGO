import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { computeOccupancyStatus, getOccupancyMeta } from '@drixgo/shared';
import { COLORS } from '../theme';

export function SeatMatrix({
  capacity,
  occupiedSeats,
}: {
  capacity: number;
  occupiedSeats: number;
}) {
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
          {meta.shortLabel} · {safeOcc}/{safeCap} onboard
        </Text>
        <Text style={styles.availText}>
          {available} {available === 1 ? 'seat' : 'seats'} open
        </Text>
      </View>

      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: meta.barHex }]} />
      </View>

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
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 8 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  statusText: { fontSize: 12, fontWeight: '700' },
  availText: { fontSize: 13, fontWeight: '900', color: COLORS.navy900 },
  barTrack: {
    height: 8,
    backgroundColor: COLORS.slate200,
    borderRadius: 999,
    overflow: 'hidden',
  },
  barFill: { height: '100%', borderRadius: 999 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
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
});
