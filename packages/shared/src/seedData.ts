import { getSupabasePlatformConfig } from './supabaseData.ts';
import { adminSavePlatformConfig } from './services.ts';
import { DEFAULT_PLATFORM_CONFIG } from './types.ts';

export const ASSET_LOGO_MARK = '/assets/images/drixgo_logo_mark_1796428058022.jpg';

// Neutral geographic center of South Africa — only used before live device GPS locks
export const DEFAULT_MAP_CENTER = { lat: -28.4793, lng: 24.6727 };

/**
 * Ensures default platform configuration exists in Supabase without injecting
 * fake hardcoded cities, ranks, routes, or dummy vehicles.
 */
export async function initializePlatformDefaults(
  _adminUid?: string,
  _adminEmail?: string
): Promise<number> {
  const existing = await getSupabasePlatformConfig();
  if (!existing) {
    await adminSavePlatformConfig(DEFAULT_PLATFORM_CONFIG);
    return 1;
  }
  return 0;
}
