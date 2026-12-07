import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { DriverProvider, useDriver } from './context/DriverContext';
import { DispatchScreen } from './screens/DispatchScreen';
import { EarningsScreen } from './screens/EarningsScreen';
import { VehicleScreen } from './screens/VehicleScreen';
import { OperatorFleetScreen } from './screens/OperatorFleetScreen';
import { AuthModal } from './components/AuthModal';
import { SosModal } from './components/SosModal';
import { NotificationsModal } from './components/NotificationsModal';
import { COLORS } from './theme';

type DriverTab = 'dispatch' | 'earnings' | 'vehicle';

function DriverShell() {
  const { firebaseUser, userProfile, setAuthModalOpen, notifications, myTaxis } = useDriver();
  const isOperator = userProfile?.role === 'operator';

  const [tab, setTab] = useState<DriverTab>('dispatch');
  const [selectedTaxiId, setSelectedTaxiId] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [sosState, setSosState] = useState<{ open: boolean; taxiId?: string }>({ open: false });

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <StatusBar style="dark" backgroundColor={COLORS.surface} />

      {/* Driver Top Bar */}
      <View style={styles.header}>
        <View style={styles.brand}>
          <Text style={styles.brandText}>DrixGO</Text>
          <View style={styles.rolePill}>
            <Text style={styles.rolePillText}>{isOperator ? 'OPERATOR' : 'DRIVER'}</Text>
          </View>
        </View>

        <View style={styles.headerActions}>
          {firebaseUser && (
            <Pressable onPress={() => setNotifOpen(true)} style={styles.iconBtn}>
              <Ionicons name="notifications-outline" size={20} color={COLORS.white} />
              {unreadCount > 0 && (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{unreadCount}</Text>
                </View>
              )}
            </Pressable>
          )}

          <Pressable
            onPress={() => setAuthModalOpen(true)}
            style={firebaseUser ? styles.profileBtn : styles.signInPill}
          >
            <Ionicons
              name="person"
              size={14}
              color={COLORS.white}
            />
            <Text style={firebaseUser ? styles.profileBtnText : styles.signInPillText} numberOfLines={1}>
              {firebaseUser ? userProfile?.displayName?.split(' ')[0] || 'Driver' : 'Sign In'}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Active Screen */}
      <View style={styles.body}>
        {isOperator ? (
          <OperatorFleetScreen />
        ) : (
          <>
        {tab === 'dispatch' && (
          <DispatchScreen
            selectedTaxiId={selectedTaxiId}
            onSelectTaxiId={setSelectedTaxiId}
            onGoToVehicleTab={() => setTab('vehicle')}
            onOpenSos={(taxiId) => setSosState({ open: true, taxiId })}
          />
        )}
        {tab === 'earnings' && <EarningsScreen />}
        {tab === 'vehicle' && <VehicleScreen />}
          </>
        )}
      </View>

      {/* Driver Bottom Tabs */}
      {!isOperator && <View style={styles.tabBar}>
        <Pressable onPress={() => setTab('dispatch')} style={styles.tabItem}>
          <Ionicons
            name={tab === 'dispatch' ? 'speedometer' : 'speedometer-outline'}
            size={22}
            color={tab === 'dispatch' ? COLORS.navy900 : COLORS.slate400}
          />
          <Text style={[styles.tabLabel, tab === 'dispatch' && styles.tabLabelActive]}>
            Dispatch
          </Text>
        </Pressable>

        <Pressable onPress={() => setTab('earnings')} style={styles.tabItem}>
          <Ionicons
            name={tab === 'earnings' ? 'wallet' : 'wallet-outline'}
            size={22}
            color={tab === 'earnings' ? COLORS.navy900 : COLORS.slate400}
          />
          <Text style={[styles.tabLabel, tab === 'earnings' && styles.tabLabelActive]}>
            Earnings
          </Text>
        </Pressable>

        <Pressable onPress={() => setTab('vehicle')} style={styles.tabItem}>
          <Ionicons
            name={tab === 'vehicle' ? 'shield-checkmark' : 'shield-checkmark-outline'}
            size={22}
            color={tab === 'vehicle' ? COLORS.navy900 : COLORS.slate400}
          />
          <Text style={[styles.tabLabel, tab === 'vehicle' && styles.tabLabelActive]}>
            Vehicle & KYC
          </Text>
        </Pressable>
      </View>}

      {firebaseUser && <Pressable accessibilityRole="button" accessibilityLabel="Emergency SOS" onPress={() => setSosState({open:true,taxiId:selectedTaxiId || myTaxis[0]?.id})} style={styles.globalSos}><Ionicons name="alert-circle" size={18} color="#FFFFFF"/><Text style={styles.globalSosText}>SOS</Text></Pressable>}
      <AuthModal />
      <NotificationsModal open={notifOpen} onClose={() => setNotifOpen(false)} />
      <SosModal
        open={sosState.open}
        onClose={() => setSosState({ open: false })}
        activeTaxiId={sosState.taxiId}
      />
    </SafeAreaView>
  );
}

class DriverErrorBoundary extends React.Component<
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
            DrixGO Driver Error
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
      <DriverErrorBoundary>
        <DriverProvider>
          <DriverShell />
        </DriverProvider>
      </DriverErrorBoundary>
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
  iconBtn: { padding: 8, position: 'relative' },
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
    height: 34,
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
    height: 34,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  signInPillText: { color: COLORS.white, fontSize: 12, fontWeight: '700' },
  body: { flex: 1, backgroundColor: COLORS.surface },
  globalSos:{position:'absolute',right:16,bottom:76,zIndex:30,minWidth:64,height:48,borderRadius:24,backgroundColor:COLORS.red600,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5,paddingHorizontal:14,elevation:5},
  globalSosText:{color:'#fff',fontSize:12,fontWeight:'700'},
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
