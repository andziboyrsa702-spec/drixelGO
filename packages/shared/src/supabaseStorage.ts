import { supabase, isSupabaseConfigured } from './supabase.ts';

export type DrixgoPhotoKind = 'avatar' | 'vehicle';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Uploads to the public photo bucket using the signed-in Supabase user's JWT.
 * RLS policies enforce that the first storage path segment is auth.uid().
 * KYC/identity documents must use a separate private bucket and are not accepted here.
 */
export async function uploadSupabasePhoto(
  localUri: string,
  params: { kind: DrixgoPhotoKind; vehicleId?: string; photoKind?: 'front' | 'back' | 'interior' | 'plate' }
): Promise<string> {
  if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error('Sign in with a Supabase account before uploading a photo.');
  if (!localUri.trim()) throw new Error('Choose a photo first.');
  if (params.kind === 'vehicle' && !params.vehicleId) throw new Error('A vehicle ID is required.');

  const response = await fetch(localUri);
  if (!response.ok) throw new Error('Could not read the selected photo.');
  const blob = await response.blob();
  const contentType = blob.type || 'image/jpeg';
  if (!ALLOWED_IMAGE_TYPES.has(contentType)) throw new Error('Photos must be JPG, PNG, or WebP.');
  if (blob.size <= 0 || blob.size > MAX_IMAGE_BYTES) throw new Error('The selected photo exceeds the 8 MB upload limit.');

  const extension = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
  const folder = params.kind === 'avatar' ? 'avatars' : 'vehicles';
  const segments = params.kind === 'avatar'
    ? [folder, user.id]
    : [folder, params.vehicleId as string];
  const suffix = params.photoKind || 'profile';
  const objectPath = [...segments, suffix + '.' + extension].join('/');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const { error } = await supabase.storage.from('drixgo-photos').upload(objectPath, bytes, {
    contentType,
    upsert: true,
    cacheControl: '3600',
  });
  if (error) throw error;
  return supabase.storage.from('drixgo-photos').getPublicUrl(objectPath).data.publicUrl;
}
