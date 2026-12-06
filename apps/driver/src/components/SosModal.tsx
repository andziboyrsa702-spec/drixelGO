import React, { useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { IncidentCategory, reportIncidentOrSos } from '@drixgo/shared';
import { useDriver } from '../context/DriverContext';
import { COLORS } from '../theme';

const CATEGORIES: Array<{ id: IncidentCategory; label: string }> = [
  { id: 'sos_emergency', label: 'SOS Emergency' },
  { id: 'safety', label: 'Road / Route Threat' },
  { id: 'vehicle_issue', label: 'Breakdown / Mechanical' },
  { id: 'support', label: 'Dispatch Support' },
];

export function SosModal({
  open,
  onClose,
  activeTaxiId = '',
}: {
  open: boolean;
  onClose: () => void;
  activeTaxiId?: string;
}) {
  const { firebaseUser, userProfile, driverLocation, platformConfig, setAuthModalOpen } =
    useDriver();

  const [category, setCategory] = useState<IncidentCategory>('sos_emergency');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const shareGps = async () => {
    const url = `https://maps.google.com/?q=${driverLocation.lat},${driverLocation.lng}`;
    await Share.share({ message: `DrixGO Driver Emergency GPS: ${url}` });
  };

  const handleSubmit = async () => {
    if (!firebaseUser) {
      onClose();
      setAuthModalOpen(true);
      return;
    }
    if (description.trim().length < 4) {
      setError('Enter a brief description of the incident.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const id = await reportIncidentOrSos({
        reporterUid: firebaseUser.uid,
        reporterName: userProfile?.displayName || firebaseUser.displayName || 'Driver',
        reporterRole: 'driver',
        taxiId: activeTaxiId,
        category,
        severity: category === 'sos_emergency' ? 'critical' : 'high',
        description: description.trim(),
        lat: driverLocation.lat,
        lng: driverLocation.lng,
      });
      setSubmittedId(id);
      setDescription('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send driver SOS.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={open} animationType="slide" transparent>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.headerTitle}>Driver Emergency SOS</Text>
            <Pressable onPress={onClose}>
              <Ionicons name="close" size={22} color={COLORS.white} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.body}>
            <View style={styles.dialRow}>
              <Pressable onPress={() => void Linking.openURL('tel:10111')} style={styles.dialCard}>
                <Text style={[styles.dialNum, { color: COLORS.red700 }]}>10111</Text>
                <Text style={styles.dialLabel}>SAPS Police</Text>
              </Pressable>
              <Pressable onPress={() => void Linking.openURL('tel:10177')} style={styles.dialCard}>
                <Text style={[styles.dialNum, { color: COLORS.amber600 }]}>10177</Text>
                <Text style={styles.dialLabel}>Ambulance</Text>
              </Pressable>
              <Pressable
                onPress={() => void Linking.openURL(`tel:${platformConfig.emergencyHotline}`)}
                style={styles.dialCard}
              >
                <Text style={styles.dialNum} numberOfLines={1}>
                  Desk
                </Text>
                <Text style={styles.dialLabel}>{platformConfig.emergencyHotline}</Text>
              </Pressable>
            </View>

            <Pressable onPress={shareGps} style={styles.shareBtn}>
              <Ionicons name="location" size={16} color={COLORS.lime} />
              <Text style={styles.shareText}>
                Share Live GPS ({driverLocation.lat.toFixed(4)}, {driverLocation.lng.toFixed(4)})
              </Text>
            </Pressable>

            {submittedId ? (
              <View style={styles.successBox}>
                <Text style={styles.successTitle}>Driver SOS Logged ({submittedId})</Text>
                <Text style={styles.successDesc}>
                  DrixGO Control safety operators can now see your live coordinates.
                </Text>
                <Pressable
                  onPress={() => {
                    setSubmittedId(null);
                    onClose();
                  }}
                  style={styles.doneBtn}
                >
                  <Text style={styles.doneBtnText}>Close</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.form}>
                <View style={styles.chipRow}>
                  {CATEGORIES.map((c) => (
                    <Pressable
                      key={c.id}
                      onPress={() => setCategory(c.id)}
                      style={[styles.chip, category === c.id && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, category === c.id && styles.chipTextActive]}>
                        {c.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <TextInput
                  style={styles.textarea}
                  multiline
                  numberOfLines={3}
                  value={description}
                  onChangeText={setDescription}
                  placeholder="Describe emergency, breakdown, or route incident..."
                />
                {error && <Text style={styles.errorText}>{error}</Text>}

                <Pressable disabled={busy} onPress={handleSubmit} style={styles.submitBtn}>
                  {busy ? (
                    <ActivityIndicator color={COLORS.white} />
                  ) : (
                    <Text style={styles.submitText}>Send SOS to DrixGO Control</Text>
                  )}
                </Pressable>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(5,10,20,0.75)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden',
    maxHeight: '85%',
  },
  header: {
    backgroundColor: COLORS.red700,
    paddingHorizontal: 20,
    paddingVertical: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTitle: { color: COLORS.white, fontSize: 16, fontWeight: '800' },
  body: { padding: 20, gap: 14 },
  dialRow: { flexDirection: 'row', gap: 8 },
  dialCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.slate200,
  },
  dialNum: { fontSize: 15, fontWeight: '900', color: COLORS.navy900 },
  dialLabel: { fontSize: 10, color: COLORS.slate600, marginTop: 2 },
  shareBtn: {
    backgroundColor: COLORS.navy900,
    paddingVertical: 12,
    borderRadius: 12,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  shareText: { color: COLORS.white, fontSize: 12, fontWeight: '700' },
  form: { gap: 10 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.slate300,
  },
  chipActive: { backgroundColor: COLORS.red700, borderColor: COLORS.red700 },
  chipText: { fontSize: 12, fontWeight: '600', color: COLORS.slate700 },
  chipTextActive: { color: COLORS.white },
  textarea: {
    minHeight: 84,
    borderWidth: 1,
    borderColor: COLORS.slate300,
    borderRadius: 12,
    padding: 12,
    textAlignVertical: 'top',
    fontSize: 14,
  },
  errorText: { color: COLORS.red700, fontSize: 12, fontWeight: '600' },
  submitBtn: {
    height: 48,
    borderRadius: 12,
    backgroundColor: COLORS.red700,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: { color: COLORS.white, fontSize: 14, fontWeight: '800' },
  successBox: { backgroundColor: COLORS.emerald100, borderRadius: 14, padding: 14, gap: 8 },
  successTitle: { fontSize: 14, fontWeight: '800', color: '#065F46' },
  successDesc: { fontSize: 12, color: '#047857' },
  doneBtn: { backgroundColor: COLORS.navy900, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  doneBtnText: { color: COLORS.white, fontWeight: '700', fontSize: 13 },
});
