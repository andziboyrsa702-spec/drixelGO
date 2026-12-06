import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase.ts';

export const ASSET_LOGO_MARK = '/assets/images/drixgo_logo_mark_1796428058022.jpg';

// Neutral geographic center of South Africa — only used before live device GPS locks
export const DEFAULT_MAP_CENTER = { lat: -28.4793, lng: 24.6727 };

/**
 * Ensures default platform configuration exists in Firestore without injecting
 * fake hardcoded cities, ranks, routes, or dummy vehicles.
 */
export async function initializePlatformDefaults(adminUid: string, adminEmail: string): Promise<number> {
  try {
    const configRef = doc(db, 'platformConfig', 'default');
    const existingCfg = await getDoc(configRef);
    const now = serverTimestamp();

    if (!existingCfg.exists()) {
      await setDoc(configRef, {
        id: 'default',
        commissionPercent: 10,
        cancellationFeeAfterArrivalZar: 5,
        requestExpirySeconds: 90,
        cashEnabled: true,
        cardEnabled: true,
        digitalWalletEnabled: true,
        emergencyHotline: '0800-374-946',
        updatedAt: now,
      });

      const logId = `log_init_${Date.now()}`;
      await setDoc(doc(db, 'auditLogs', logId), {
        id: logId,
        actorUid: adminUid,
        actorEmail: adminEmail.slice(0, 120),
        action: 'INIT_PLATFORM_CONFIG',
        targetType: 'platformConfig',
        targetId: 'default',
        summary: 'Initialized default platform configuration.',
        createdAt: serverTimestamp(),
      });
      return 1;
    }

    return 0;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'platformConfig/default');
  }
}
