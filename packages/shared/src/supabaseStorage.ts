import { supabase, isSupabaseConfigured } from './supabase.ts';

export type DrixgoPhotoKind = 'avatar' | 'vehicle';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const MAX_KYC_BYTES = 10 * 1024 * 1024;
const ALLOWED_KYC_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = new Uint8Array(256).fill(255);
for (let i = 0; i < BASE64_CHARS.length; i++) {
  BASE64_LOOKUP[BASE64_CHARS.charCodeAt(i)] = i;
}

function decodeBase64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  let pad = 0;
  if (clean.endsWith('==')) pad = 2;
  else if (clean.endsWith('=')) pad = 1;
  const byteLength = Math.floor((clean.length * 3) / 4) - pad;
  const bytes = new Uint8Array(Math.max(0, byteLength));
  let out = 0;

  for (let i = 0; i < clean.length; i += 4) {
    const a = BASE64_LOOKUP[clean.charCodeAt(i)];
    const b = BASE64_LOOKUP[clean.charCodeAt(i + 1)];
    const c = clean[i + 2] === '=' ? 0 : BASE64_LOOKUP[clean.charCodeAt(i + 2)];
    const d = clean[i + 3] === '=' ? 0 : BASE64_LOOKUP[clean.charCodeAt(i + 3)];
    if (a === 255 || b === 255 || c === 255 || d === 255) continue;

    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    if (out < byteLength) bytes[out++] = (triple >> 16) & 0xff;
    if (out < byteLength) bytes[out++] = (triple >> 8) & 0xff;
    if (out < byteLength) bytes[out++] = triple & 0xff;
  }

  return bytes;
}

function inferMimeType(uri: string, rawType: string | undefined): string {
  const normalized = (rawType || '').trim().toLowerCase();
  if (normalized && normalized !== 'application/octet-stream') {
    if (normalized === 'image/jpg') return 'image/jpeg';
    return normalized;
  }
  const cleanPath = uri.split('?')[0].toLowerCase();
  if (cleanPath.endsWith('.png')) return 'image/png';
  if (cleanPath.endsWith('.webp')) return 'image/webp';
  if (cleanPath.endsWith('.pdf')) return 'application/pdf';
  return 'image/jpeg';
}

/**
 * Reads a Blob into an ArrayBuffer safely across Web, Node, and React Native Hermes.
 * React Native's Blob polyfill does not implement blob.arrayBuffer(), so we fall back
 * to FileReader.readAsDataURL() + pure-JS base64 decoding.
 */
async function readBlobAsArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  const maybeModern = blob as Blob & { arrayBuffer?: () => Promise<ArrayBuffer> };
  if (typeof maybeModern.arrayBuffer === 'function') {
    return maybeModern.arrayBuffer();
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read file contents from device storage.'));
      }
    };
    reader.onerror = () => {
      reject(new Error('Failed to read selected file from device storage.'));
    };
    reader.readAsDataURL(blob);
  });

  const commaIndex = dataUrl.indexOf(',');
  const base64 = commaIndex >= 0 ? dataUrl.slice(commaIndex + 1) : dataUrl;
  const bytes = decodeBase64ToUint8Array(base64);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function loadLocalFile(
  localUri: string,
  allowedTypes: Set<string>,
  maxBytes: number,
  typeErrMsg: string,
  sizeErrMsg: string
): Promise<{ arrayBuffer: ArrayBuffer; contentType: string }> {
  const response = await fetch(localUri);
  if (!response.ok) throw new Error('Could not read the selected file.');
  const blob = await response.blob();
  const contentType = inferMimeType(localUri, blob.type);
  if (!allowedTypes.has(contentType)) throw new Error(typeErrMsg);

  const arrayBuffer = await readBlobAsArrayBuffer(blob);
  if (arrayBuffer.byteLength <= 0 || arrayBuffer.byteLength > maxBytes) {
    throw new Error(sizeErrMsg);
  }
  return { arrayBuffer, contentType };
}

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

  const { arrayBuffer, contentType } = await loadLocalFile(
    localUri,
    ALLOWED_IMAGE_TYPES,
    MAX_IMAGE_BYTES,
    'Photos must be JPG, PNG, or WebP.',
    'The selected photo exceeds the 8 MB upload limit.'
  );

  const extension = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
  const folder = params.kind === 'avatar' ? 'avatars' : 'vehicles';
  const segments =
    params.kind === 'avatar'
      ? [folder, user.id]
      : [folder, params.vehicleId as string];
  const suffix = params.photoKind || 'profile';
  const objectPath = [...segments, `${suffix}.${extension}`].join('/');

  const { error } = await supabase.storage.from('drixgo-photos').upload(objectPath, arrayBuffer, {
    contentType,
    upsert: true,
    cacheControl: '3600',
  });
  if (error) throw error;
  const publicUrl = supabase.storage.from('drixgo-photos').getPublicUrl(objectPath).data.publicUrl;
  return `${publicUrl}?v=${Date.now()}`;
}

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

  const { arrayBuffer, contentType } = await loadLocalFile(
    localUri,
    ALLOWED_KYC_TYPES,
    MAX_KYC_BYTES,
    'KYC documents must be JPG, PNG, WebP, or PDF.',
    'KYC document exceeds the 10 MB upload limit.'
  );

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

  const { error } = await supabase.storage.from('drixgo-kyc-private').upload(objectPath, arrayBuffer, {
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
