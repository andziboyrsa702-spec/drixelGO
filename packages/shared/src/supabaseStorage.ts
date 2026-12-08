import { supabase, isSupabaseConfigured } from './supabase.ts';

export type DrixgoPhotoKind = 'avatar' | 'vehicle';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Uploads to the public photo bucket using the signed-in Supabase user's JWT.
 * RLS policies enforce ownership of avatars/{auth.uid()} and vehicles/{vehicleId}.
 * Sensitive KYC documents must use uploadSupabaseKycDocument instead.
 */
export async function uploadSupabasePhoto(
  localUri: string,
  params: { kind: DrixgoPhotoKind; vehicleId?: string; photoKind?: 'front' | 'back' | 'interior' | 'plate' }
): Promise<string> {
  if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error('Sign in with your DrixGO account before uploading a photo.');
  if (!localUri.trim()) throw new Error('Choose a photo first.');
  if (params.kind === 'vehicle' && !params.vehicleId) throw new Error('A vehicle ID is required.');

  const response = await fetch(localUri);
  if (!response.ok) throw new Error('Could not read the selected photo.');
  const blob = await response.blob();
  const contentType = blob.type || 'image/jpeg';
  if (!ALLOWED_IMAGE_TYPES.has(contentType)) throw new Error('Photos must be JPG, PNG, or WebP.');
  if (blob.size <= 0 || blob.size > MAX_IMAGE_BYTES) {
    throw new Error('The selected photo exceeds the 8 MB upload limit.');
  }

  const extension = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
  const folder = params.kind === 'avatar' ? 'avatars' : 'vehicles';
  const segments =
    params.kind === 'avatar'
      ? [folder, user.id]
      : [folder, params.vehicleId as string];
  const suffix = params.photoKind || 'profile';
  const objectPath = [...segments, `${suffix}.${extension}`].join('/');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const { error } = await supabase.storage.from('drixgo-photos').upload(objectPath, bytes, {
    contentType,
    upsert: true,
    cacheControl: '3600',
  });
  if (error) throw error;
  const publicUrl = supabase.storage.from('drixgo-photos').getPublicUrl(objectPath).data.publicUrl;
  return `${publicUrl}?v=${Date.now()}`;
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
 * Returns the private object path (never a public URL).
 */
export async function uploadSupabaseKycDocument(
  localUri: string,
  params: { vehicleId: string; documentId: string; fileName?: string }
): Promise<string> {
  if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error('Sign in with your DrixGO account before uploading KYC documents.');
  if (!localUri.trim()) throw new Error('Choose a document first.');
  if (!params.vehicleId.trim() || !params.documentId.trim()) {
    throw new Error('Vehicle and document identifiers are required.');
  }

  const response = await fetch(localUri);
  if (!response.ok) throw new Error('Could not read the selected document.');
  const blob = await response.blob();
  const contentType = blob.type || 'image/jpeg';
  if (!ALLOWED_KYC_TYPES.has(contentType)) {
    throw new Error('KYC documents must be JPG, PNG, WebP, or PDF.');
  }
  if (blob.size <= 0 || blob.size > MAX_KYC_BYTES) {
    throw new Error('KYC document exceeds the 10 MB upload limit.');
  }

  const ext =
    contentType === 'application/pdf'
      ? 'pdf'
      : contentType === 'image/png'
      ? 'png'
      : contentType === 'image/webp'
      ? 'webp'
      : 'jpg';
  const safeBase = (params.fileName || params.documentId)
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/\.[^.]+$/, '')
    .slice(0, 64);
  const objectPath = `${user.id}/${params.vehicleId}/${safeBase}_${Date.now()}.${ext}`;
  const bytes = new Uint8Array(await blob.arrayBuffer());

  const { error } = await supabase.storage.from('drixgo-kyc-private').upload(objectPath, bytes, {
    contentType,
    upsert: true,
  });
  if (error) throw error;
  return objectPath;
}

/**
 * Uploads a KYC file to private storage and attaches its private path to driver_documents.
 */
export async function uploadAndAttachSupabaseKycDocument(
  localUri: string,
  params: { vehicleId: string; documentId: string; fileName?: string }
): Promise<string> {
  const storagePath = await uploadSupabaseKycDocument(localUri, params);
  const { error } = await supabase.rpc('attach_driver_kyc_document', {
    p_document_id: params.documentId,
    p_storage_path: storagePath,
  });
  if (error) throw error;
  return storagePath;
}

/**
 * Creates a short-lived signed URL for an authorized driver or administrator
 * to inspect a private KYC document stored in drixgo-kyc-private.
 */
export async function createSupabaseKycSignedUrl(
  storagePath: string,
  expiresInSeconds = 300
): Promise<string> {
  if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
  const cleanPath = storagePath.trim();
  if (!cleanPath) throw new Error('KYC document path is required.');
  const clampedExpiry = Math.max(30, Math.min(3600, Math.round(expiresInSeconds)));
  const { data, error } = await supabase.storage
    .from('drixgo-kyc-private')
    .createSignedUrl(cleanPath, clampedExpiry);
  if (error || !data?.signedUrl) {
    throw error ?? new Error('Could not generate signed URL for private KYC document.');
  }
  return data.signedUrl;
}
