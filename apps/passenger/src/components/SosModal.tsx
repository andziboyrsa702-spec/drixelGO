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
import { usePassenger } from '../context/PassengerContext';
import { COLORS } from '../theme';

interface SosModalProps {
  open: boolean;
  onClose: () => void;
  activeBookingId?: string;
  activeTaxiId?: string;
}

const CATEGORIES: Array<{ id: IncidentCategory; label: string }> = [
  { id: 'sos_emergency', label: 'SOS Emergency' },
  { id: 'safety', label: 'Safety Concern' },
  { id: 'overcharging', label: 'Fare Dispute' },
  { id: 'lost_item', label: 'Lost Property' },
  { id: 'vehicle_issue', label: 'Vehicle Issue' },
];

export function SosModal({
  open,
  onClose,
  activeBookingId = '',
  activeTaxiId = '',
}: SosModalProps) {
  const { firebaseUser, userProfile, userLocation, platformConfig, setAuthModalOpen } =
    usePassenger();

  const [category, setCategory] = useState<IncidentCategory>('sos_emergency');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const shareGps = async () => {
    const url = `https://maps.google.com/?q=${userLocation.lat},${userLocation.lng}`;
    await Share.share({
      message: `DrixGO Live Emergency Location: ${url}`,
    });
  };

  const handleSendAlert = async () => {
    if (!firebaseUser) {
      onClose();
      setAuthModalOpen(true);
      return;
    }
    if (description.trim().length < 4) {
      setError('Please describe the emergency or issue briefly.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const id = await reportIncidentOrSos({
        reporterUid: firebaseUser.uid,
        reporterName: userProfile?.displayName || firebaseUser.displayName || 'Passenger',
        reporterRole: 'passenger',
        bookingId: activeBookingId,
        taxiId: activeTaxiId,
        category,
        severity:
          category === 'sos_emergency' ? 'critical' : category === 'safety' ? 'high' : 'medium',
        description: description.trim(),
        lat: userLocation.lat,
        lng: userLocation.lng,
      });
      setSubmittedId(id);
      setDescription('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to transmit alert.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={open} animationType="slide" transparent>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerRow}>
              <Ionicons name="alert-circle" size={22} color={COLORS.white} />
              <View>
                <Text style={styles.headerTitle}>Emergency & Safety SOS</Text>
                <Text style={styles.headerSub}>SA rapid response & DrixGO Safety Desk</Text>
              </View>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={COLORS.white} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            <View style={styles.dialRow}>
              <Pressable
                onPress={() => void Linking.openURL('tel:10111')}
                style={[styles.dialCard, { backgroundColor: COLORS.red50, borderColor: COLORS.red200 }]}
              >
                <Text style={[styles.dialNum, { color: COLORS.red700 }]}>10111</Text>
                <Text style={styles.dialLabel}>SAPS Police</Text>
              </Pressable>
              <Pressable
                onPress={() => void Linking.openURL('tel:10177')}
                style={[styles.dialCard, { backgroundColor: COLORS.amber100, borderColor: '#FDE68A' }]}
              >
                <Text style={[styles.dialNum, { color: '#92400E' }]}>10177</Text>
                <Text style={styles.dialLabel}>Ambulance</Text>
              </Pressable>
              <Pressable
                onPress={() => void Linking.openURL(`tel:${platformConfig.emergencyHotline}`)}
                style={[styles.dialCard, { backgroundColor: COLORS.slate100, borderColor: COLORS.slate200 }]}
              >
                <Text style={[styles.dialNum, { color: COLORS.navy900, fontSize: 12 }]} numberOfLines={1}>
                  {platformConfig.emergencyHotline}
                </Text>
                <Text style={styles.dialLabel}>DrixGO Desk</Text>
              </Pressable>
            </View>

            <View style={styles.gpsBox}>
              <View>
                <Text style={styles.gpsTitle}>Live GPS Coordinates</Text>
                <Text style={styles.gpsCoords}>
                  {userLocation.lat.toFixed(5)}, {userLocation.lng.toFixed(5)}
                </Text>
              </View>
              <Pressable onPress={shareGps} style={styles.shareBtn}>
                <Ionicons name="share-social" size={16} color={COLORS.lime} />
                <Text style={styles.shareText}>Share GPS</Text>
              </Pressable>
            </View>

            {submittedId ? (
              <View style={styles.successBox}>
                <Text style={styles.successTitle}>Alert Logged with DrixGO Control</Text>
                <Text style={styles.successDesc}>
                  Reference {submittedId} is live on the DrixGO Control safety board with your GPS
                  coordinates.
                </Text>
                <Pressable
                  onPress={() => {
                    setSubmittedId(null);
                    onClose();
                  }}
                  style={styles.doneBtn}
                >
                  <Text style={styles.doneBtnText}>Done</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.form}>
                <Text style={styles.label}>Incident Type</Text>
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

                <Text style={styles.label}>Details for DrixGO Safety Desk</Text>
                <TextInput
                  style={styles.textarea}
                  multiline
                  numberOfLines={3}
                  value={description}
                  onChangeText={setDescription}
                  placeholder="Describe the situation, taxi plate, or help needed..."
                />

                {error && <Text style={styles.errorText}>{error}</Text>}

                <Pressable disabled={busy} onPress={handleSendAlert} style={styles.sosSubmitBtn}>
                  {busy ? (
                    <ActivityIndicator color={COLORS.white} />
                  ) : (
                    <Text style={styles.sosSubmitText}>Transmit Alert to DrixGO Control</Text>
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
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(5,10,20,0.75)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden',
    maxHeight: '88%',
  },
  header: {
    backgroundColor: COLORS.red700,
    paddingHorizontal: 20,
    paddingVertical: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerTitle: { color: COLORS.white, fontSize: 16, fontWeight: '800' },
  headerSub: { color: '#FEE2E2', fontSize: 12 },
  closeBtn: { padding: 6 },
  body: { padding: 20, gap: 16 },
  dialRow: { flexDirection: 'row', gap: 8 },
  dialCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
  },
  dialNum: { fontSize: 15, fontWeight: '800' },
  dialLabel: { fontSize: 11, color: COLORS.slate600, marginTop: 2 },
  gpsBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.slate100,
    padding: 14,
    borderRadius: 14,
  },
  gpsTitle: { fontSize: 12, fontWeight: '700', color: COLORS.navy900 },
  gpsCoords: { fontSize: 12, color: COLORS.slate600, marginTop: 2 },
  shareBtn: {
    backgroundColor: COLORS.navy900,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  shareText: { color: COLORS.white, fontSize: 12, fontWeight: '700' },
  form: { gap: 10 },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.slate700 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.slate300,
    backgroundColor: COLORS.white,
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
    color: COLORS.navy900,
  },
  errorText: { color: COLORS.red700, fontSize: 12, fontWeight: '600' },
  sosSubmitBtn: {
    height: 50,
    borderRadius: 14,
    backgroundColor: COLORS.red700,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  sosSubmitText: { color: COLORS.white, fontSize: 15, fontWeight: '800' },
  successBox: {
    backgroundColor: COLORS.emerald100,
    borderRadius: 14,
    padding: 16,
    gap: 8,
  },
  successTitle: { fontSize: 15, fontWeight: '800', color: '#065F46' },
  successDesc: { fontSize: 13, color: '#047857', lineHeight: 19 },
  doneBtn: {
    backgroundColor: COLORS.navy900,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 4,
  },
  doneBtnText: { color: COLORS.white, fontWeight: '700', fontSize: 13 },
});
