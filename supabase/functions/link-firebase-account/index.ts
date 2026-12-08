import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.0';
import { createRemoteJWKSet, jwtVerify } from 'https://deno.land/x/jose@v5.9.6/index.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-firebase-id-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const FIREBASE_PROJECT_ID = Deno.env.get('FIREBASE_PROJECT_ID')!;
const FIREBASE_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405, headers: cors });
  try {
    const supabaseToken = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i,'');
    const firebaseToken = request.headers.get('x-firebase-id-token') || '';
    if (!supabaseToken || !firebaseToken) return Response.json({ error:'Both signed-in sessions are required.' },{ status:401, headers:cors });

    const { payload } = await jwtVerify(firebaseToken, FIREBASE_JWKS, {
      issuer: 'https://securetoken.google.com/' + FIREBASE_PROJECT_ID,
      audience: FIREBASE_PROJECT_ID,
    });
    const firebaseUid = String(payload.sub || '');
    const firebaseEmail = String(payload.email || '').trim().toLowerCase();
    if (!firebaseUid || !payload.email_verified || !firebaseEmail) {
      return Response.json({ error:'A verified Firebase email account is required for secure linking.' },{ status:403, headers:cors });
    }

    const url = Deno.env.get('SUPABASE_URL')!;
    const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const userClient = createClient(url, anon, { global: { headers: { Authorization:'Bearer '+supabaseToken } } });
    const { data: { user }, error: userError } = await userClient.auth.getUser(supabaseToken);
    if (userError || !user) return Response.json({ error:'Invalid Supabase session.' },{ status:401, headers:cors });
    if (!user.email_confirmed_at) return Response.json({ error:'Confirm your Supabase email before linking accounts.' },{ status:403, headers:cors });
    if ((user.email || '').trim().toLowerCase() !== firebaseEmail) {
      return Response.json({ error:'The Firebase and Supabase accounts must use the same verified email.' },{ status:403, headers:cors });
    }

    const admin = createClient(url, serviceKey);
    const { data: existingByFirebase, error: lookupError } = await admin.from('firebase_uid_map')
      .select('firebase_uid,supabase_user_id').eq('firebase_uid',firebaseUid).maybeSingle();
    if (lookupError) throw lookupError;
    if (existingByFirebase && existingByFirebase.supabase_user_id !== user.id) {
      return Response.json({ error:'This Firebase account is already linked to a different Supabase account.' },{ status:409, headers:cors });
    }
    const { data: existingBySupabase, error: reverseError } = await admin.from('firebase_uid_map')
      .select('firebase_uid,supabase_user_id').eq('supabase_user_id',user.id).maybeSingle();
    if (reverseError) throw reverseError;
    if (existingBySupabase && existingBySupabase.firebase_uid !== firebaseUid) {
      return Response.json({ error:'This Supabase account is already linked to a different Firebase account.' },{ status:409, headers:cors });
    }
    const { error: mapError } = await admin.from('firebase_uid_map').upsert({
      firebase_uid: firebaseUid, supabase_user_id: user.id,
    },{ onConflict:'firebase_uid' });
    if (mapError) throw mapError;

    const metadata = user.user_metadata || {};
    const { error: profileError } = await admin.from('profiles').update({
      display_name: String(metadata.display_name || user.email || 'DrixGO User').slice(0,80),
      email: user.email || '',
      phone: String(metadata.phone || user.phone || '').slice(0,24),
      updated_at: new Date().toISOString(),
    }).eq('id',user.id);
    if (profileError) throw profileError;

    return Response.json({ linked:true, supabaseUserId:user.id }, { headers:cors });
  } catch (error) {
    console.error('link-firebase-account:',error);
    return Response.json({ error:'Could not securely link these accounts.' },{ status:500, headers:cors });
  }
});
