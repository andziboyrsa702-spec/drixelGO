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

const MAX_KYC_BYTES = 10 * 1024 * 1024;
const ALLOWED_KYC_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

/**
 * Upload a driver KYC file to the private bucket.
 * Returns the private object path, not a public URL. Download access must use
 * an authenticated Supabase session and the bucket's RLS policies.
 */
export async function uploadSupabaseKycDocument(
  localUri: string,
  params: { vehicleId: string; documentId: string; fileName?: string }
): Promise<string> {
  if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error('Sign in with a Supabase account before uploading KYC documents.');
  if (!localUri.trim()) throw new Error('Choose a document first.');
  if (!params.vehicleId.trim() || !params.documentId.trim()) {
    throw new Error('A vehicle ID and document ID are required.');
  }

  const response = await fetch(localUri);
  if (!response.ok) throw new Error('Could not read the selected document.');
  const blob = await response.blob();
  const contentType = blob.type || 'application/pdf';
  if (!ALLOWED_KYC_TYPES.has(contentType)) {
    throw new Error('KYC documents must be PDF, JPG, PNG, or WebP.');
  }
  if (blob.size <= 0 || blob.size > MAX_KYC_BYTES) {
    throw new Error('The selected document exceeds the 10 MB upload limit.');
  }

  const extension = contentType === 'application/pdf'
    ? 'pdf'
    : contentType === 'image/png'
      ? 'png'
      : contentType === 'image/webp'
        ? 'webp'
        : 'jpg';
  const safeDocumentId = params.documentId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const objectPath = user.id + '/' + params.vehicleId + '/' + safeDocumentId + '.' + extension;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const { error } = await supabase.storage.from('drixgo-kyc-private').upload(objectPath, bytes, {
    contentType,
    upsert: false,
    cacheControl: '0',
  });
  if (error) throw error;
  return objectPath;
}
