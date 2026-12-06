import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatTimestamp, markNotificationRead } from '@drixgo/shared';
import { usePassenger } from '../context/PassengerContext';
import { COLORS } from '../theme';

export function NotificationsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { notifications } = usePassenger();

  return (
    <Modal visible={open} animationType="slide" transparent>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Notifications</Text>
            <Pressable onPress={onClose}>
              <Ionicons name="close" size={22} color={COLORS.navy900} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.body}>
            {notifications.length === 0 ? (
              <Text style={styles.empty}>No notifications yet.</Text>
            ) : (
              notifications.map((n) => (
                <Pressable
                  key={n.id}
                  onPress={() => void markNotificationRead(n.id)}
                  style={[styles.card, !n.read && styles.unread]}
                >
                  <Text style={styles.cardTitle}>{n.title}</Text>
                  <Text style={styles.cardBody}>{n.body}</Text>
                  <Text style={styles.cardTime}>{formatTimestamp(n.createdAt)}</Text>
                </Pressable>
              ))
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(5,10,20,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '75%',
  },
  header: {
    padding: 18,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.slate200,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { fontSize: 16, fontWeight: '800', color: COLORS.navy900 },
  body: { padding: 16, gap: 10 },
  empty: { textAlign: 'center', color: COLORS.slate500, paddingVertical: 30, fontSize: 13 },
  card: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.slate200,
    backgroundColor: COLORS.white,
    gap: 4,
  },
  unread: { backgroundColor: '#F7FEE7', borderColor: '#BEF264' },
  cardTitle: { fontSize: 13, fontWeight: '800', color: COLORS.navy900 },
  cardBody: { fontSize: 12, color: COLORS.slate600, lineHeight: 18 },
  cardTime: { fontSize: 10, color: COLORS.slate400, marginTop: 2 },
});
