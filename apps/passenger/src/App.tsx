import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { PlaceSuggestion } from '@drixgo/shared';
import { PassengerProvider, usePassenger } from './context/PassengerContext';
import { DiscoverScreen } from './screens/DiscoverScreen';
import { RanksScreen } from './screens/RanksScreen';
import { TripsScreen } from './screens/TripsScreen';
import { AuthModal } from './components/AuthModal';
import { SosModal } from './components/SosModal';
import { NotificationsModal } from './components/NotificationsModal';
import { COLORS } from './theme';

type TabKey = 'discover' | 'ranks' | 'trips';

function PassengerShell() {
  const { firebaseUser, userProfile, setAuthModalOpen, notifications } = usePassenger();

  const [tab, setTab] = useState<TabKey>('discover');
  const [externalDestination, setExternalDestination] = useState<PlaceSuggestion | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [sosState, setSosState] = useState<{ open: boolean; bookingId?: string; taxiId?: string }>({
    open: false,
  });

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <StatusBar style="dark" backgroundColor={COLORS.surface} />

      {/* Mobile Top App Bar */}
      <View style={styles.header}>
        <View style={styles.brand}>
          <Text style={styles.brandText}>DrixGO</Text>
          <View style={styles.rolePill}>
            <Text style={styles.rolePillText}>PASSENGER</Text>
          </View>
        </View>

        <View style={styles.headerActions}>
          {firebaseUser && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
              onPress={() => setNotifOpen(true)}
              style={styles.iconBtn}
            >
              <Ionicons name="notifications-outline" size={20} color={COLORS.navy900} />
              {unreadCount > 0 && (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{unreadCount}</Text>
                </View>
              )}
            </Pressable>
          )}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={firebaseUser ? 'Open account' : 'Sign in'}
            onPress={() => setAuthModalOpen(true)}
            style={firebaseUser ? styles.profileBtn : styles.signInPill}
          >
            <Ionicons
              name="person"
              size={14}
              color={firebaseUser ? COLORS.navy900 : COLORS.white}
            />
            <Text style={firebaseUser ? styles.profileBtnText : styles.signInPillText} numberOfLines={1}>
              {firebaseUser
                ? userProfile?.displayName?.split(' ')[0] || 'Account'
                : 'Sign In'}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Active Screen */}
      <View style={styles.body}>
        {tab === 'discover' && (
          <DiscoverScreen
            externalDestination={externalDestination}
            onClearExternalDestination={() => setExternalDestination(null)}
            onOpenSos={(bookingId, taxiId) => setSosState({ open: true, bookingId, taxiId })}
          />
        )}
        {tab === 'ranks' && (
          <RanksScreen
            onSelectHubDestination={(place) => {
              setExternalDestination(place);
              setTab('discover');
            }}
          />
        )}
        {tab === 'trips' && <TripsScreen />}
      </View>

      {/* Bottom Tab Bar */}
      <View style={styles.tabBar}>
        <Pressable onPress={() => setTab('discover')} style={styles.tabItem}>
          <Ionicons
            name={tab === 'discover' ? 'map' : 'map-outline'}
            size={22}
            color={tab === 'discover' ? COLORS.navy900 : COLORS.slate400}
          />
          <Text style={[styles.tabLabel, tab === 'discover' && styles.tabLabelActive]}>
            Discover
          </Text>
        </Pressable>

        <Pressable onPress={() => setTab('ranks')} style={styles.tabItem}>
          <Ionicons
            name={tab === 'ranks' ? 'location' : 'location-outline'}
            size={22}
            color={tab === 'ranks' ? COLORS.navy900 : COLORS.slate400}
          />
          <Text style={[styles.tabLabel, tab === 'ranks' && styles.tabLabelActive]}>
            Taxi Ranks
          </Text>
        </Pressable>

        <Pressable onPress={() => setTab('trips')} style={styles.tabItem}>
          <Ionicons
            name={tab === 'trips' ? 'receipt' : 'receipt-outline'}
            size={22}
            color={tab === 'trips' ? COLORS.navy900 : COLORS.slate400}
          />
          <Text style={[styles.tabLabel, tab === 'trips' && styles.tabLabelActive]}>
            My Trips
          </Text>
        </Pressable>
      </View>

      <AuthModal />
      <NotificationsModal open={notifOpen} onClose={() => setNotifOpen(false)} />
      <SosModal
        open={sosState.open}
        onClose={() => setSosState({ open: false })}
        activeBookingId={sosState.bookingId}
        activeTaxiId={sosState.taxiId}
      />
    </SafeAreaView>
  );
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected error' };
  }
  render() {
    if (this.state.hasError) {
      return (
        <SafeAreaView style={[styles.safeArea, { justifyContent: 'center', padding: 24 }]}>
          <Text style={{ color: COLORS.lime, fontSize: 18, fontWeight: '900', marginBottom: 8 }}>
            DrixGO Passenger Error
          </Text>
          <Text style={{ color: COLORS.white, fontSize: 13, marginBottom: 16 }}>
            {this.state.message}
          </Text>
          <Pressable
            onPress={() => this.setState({ hasError: false, message: '' })}
            style={{ backgroundColor: COLORS.lime, padding: 12, borderRadius: 10, alignItems: 'center' }}
          >
            <Text style={{ color: COLORS.navy900, fontWeight: '800' }}>Retry</Text>
          </Pressable>
        </SafeAreaView>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppErrorBoundary>
        <PassengerProvider>
          <PassengerShell />
        </PassengerProvider>
      </AppErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.surface },
  header: {
    height: 56,
    backgroundColor: COLORS.white,
    borderBottomWidth: 0.5,
    borderBottomColor: COLORS.slate200,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandText: { color: COLORS.navy900, fontSize: 20, fontWeight: '500', letterSpacing: -0.4 },
  brandAccent: { color: COLORS.lime },
  rolePill: {
    backgroundColor: COLORS.slate100,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  rolePillText: { color: COLORS.slate600, fontSize: 9, fontWeight: '500', letterSpacing: 0.8 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: 3,
    right: 3,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: COLORS.red600,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: { color: COLORS.white, fontSize: 10, fontWeight: '800' },
  profileBtn: {
    backgroundColor: COLORS.slate100,
    paddingHorizontal: 12,
    minHeight: 44,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: 130,
  },
  profileBtnText: { color: COLORS.navy900, fontSize: 12, fontWeight: '500' },
  signInPill: {
    backgroundColor: COLORS.lime,
    paddingHorizontal: 14,
    minHeight: 44,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  signInPillText: { color: COLORS.white, fontSize: 12, fontWeight: '700' },
  body: { flex: 1, backgroundColor: COLORS.surface },
  tabBar: {
    height: 60,
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.slate200,
    flexDirection: 'row',
  },
  tabItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  tabLabel: { fontSize: 11, fontWeight: '600', color: COLORS.slate400 },
  tabLabelActive: { color: COLORS.navy900, fontWeight: '700' },
});
