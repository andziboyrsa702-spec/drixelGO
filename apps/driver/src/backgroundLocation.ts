import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, supabase, updateSupabaseDriverLocation } from '@drixgo/shared';

export const DRIXGO_DRIVER_LOCATION_TASK = 'DRIXGO_DRIVER_BACKGROUND_LOCATION';

type LocationTaskData = { locations?: Location.LocationObject[] };

TaskManager.defineTask(DRIXGO_DRIVER_LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    console.warn('DrixGO background location task failed:', error.message);
    return;
  }
  const locations = (data as LocationTaskData | undefined)?.locations;
  const latest = locations?.[locations.length - 1];
  if (!latest) return;
  const taxiId = await AsyncStorage.getItem('drixgo.activeTaxiId');
  if (!taxiId) return;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
      await updateSupabaseDriverLocation({
        vehicleId: taxiId,
        lat: latest.coords.latitude,
        lng: latest.coords.longitude,
        heading: Math.max(0, Math.round(latest.coords.heading ?? 0)),
      });
      return;
    }

    // Temporary dual-run bridge for existing Firebase-only driver sessions.
    await updateDoc(doc(db, 'taxis', taxiId), {
      lat: latest.coords.latitude,
      lng: latest.coords.longitude,
      heading: Math.max(0, Math.round(latest.coords.heading ?? 0)),
      updatedAt: serverTimestamp(),
    });
  } catch (writeError) {
    console.warn('DrixGO background GPS update was not synced:', writeError);
  }
});

export async function startDriverBackgroundLocation(taxiId: string): Promise<void> {
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (foreground.status !== 'granted') {
    throw new Error('Allow location access before going online.');
  }
  const background = await Location.requestBackgroundPermissionsAsync();
  if (background.status !== 'granted') {
    throw new Error('Allow background location so passengers can track your taxi while DrixGO is minimized.');
  }
  await AsyncStorage.setItem('drixgo.activeTaxiId', taxiId);
  if (await Location.hasStartedLocationUpdatesAsync(DRIXGO_DRIVER_LOCATION_TASK)) {
    await Location.stopLocationUpdatesAsync(DRIXGO_DRIVER_LOCATION_TASK);
  }
  await Location.startLocationUpdatesAsync(DRIXGO_DRIVER_LOCATION_TASK, {
    accuracy: Location.Accuracy.High,
    timeInterval: 6000,
    distanceInterval: 15,
    deferredUpdatesInterval: 10000,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    activityType: Location.ActivityType.AutomotiveNavigation,
    foregroundService: {
      notificationTitle: 'DrixGO driver location is active',
      notificationBody: 'Sharing your live taxi position while you are online.',
      notificationColor: '#08101E',
    },
  });
}

export async function stopDriverBackgroundLocation(): Promise<void> {
  if (await Location.hasStartedLocationUpdatesAsync(DRIXGO_DRIVER_LOCATION_TASK)) {
    await Location.stopLocationUpdatesAsync(DRIXGO_DRIVER_LOCATION_TASK);
  }
  await AsyncStorage.removeItem('drixgo.activeTaxiId');
}
