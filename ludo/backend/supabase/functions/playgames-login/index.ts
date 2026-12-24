// playgames-login (v77): Google Play Games as a way into the game's own account.
//
//   { code }   the one-time code the Android app got from Play Games (requestServerSideAccess, with the
//              player's Google id). It is turned into a Google ID token here, because that needs the
//              Web client's secret, which never goes into the app.
//
// The app then signs in with that ID token exactly like "Sign in with Google", so a Play Games player
// and a Google player with the same Google account share one game account (coins, level, friends).
//
// Secrets (Supabase > Edge Functions > Secrets):
//   GOOGLE_WEB_CLIENT_SECRET  the secret of the Web client (Google Cloud > Credentials), the same client
//                             whose ID is in the admin panel as google_client_id and in Supabase's Google sign-in
//   GOOGLE_WEB_CLIENT_ID      optional; without it the function reads google_client_id from app_config
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are set by Supabase itself.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const env = (k: string) => Deno.env.get(k) || '';
const CLIENT_RX = /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/;

// the claims of a JWT, without checking it (Supabase checks the signature when the app signs in with it)
function claims(jwt: string): Record<string, unknown> {
  try { return JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return {}; }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, reason: 'method' }, 405);
  if (!env('GOOGLE_WEB_CLIENT_SECRET')) return json({ ok: false, reason: 'not_set_up' }, 503);
  try {
    const url = env('SUPABASE_URL');
    // only for someone already in the game (a guest counts): it isn't a door for anyone on the internet
    const asUser = createClient(url, env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: req.headers.get('Authorization') || '' } } });
    const { data: { user } } = await asUser.auth.getUser();
    if (!user) return json({ ok: false, reason: 'login' }, 401);
    const body = await req.json().catch(() => ({}));
    const code = String(body.code || '');
    if (!/^[A-Za-z0-9/_.\-]{10,512}$/.test(code)) return json({ ok: false, reason: 'bad request' }, 400);
    let clientId = env('GOOGLE_WEB_CLIENT_ID');
    if (!clientId) {
      const admin = createClient(url, env('SUPABASE_SERVICE_ROLE_KEY'));
      const { data } = await admin.from('app_config').select('value').eq('key', 'google_client_id').maybeSingle();
      clientId = typeof data?.value === 'string' ? data.value.trim() : '';
    }
    if (!CLIENT_RX.test(clientId)) return json({ ok: false, reason: 'not_set_up' }, 503);
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: clientId, client_secret: env('GOOGLE_WEB_CLIENT_SECRET'), redirect_uri: '' }),
    });
    const d = await r.json().catch(() => ({}));
    const idToken = String(d.id_token || '');
    if (!r.ok || !idToken) return json({ ok: false, reason: d.id_token === undefined && r.ok ? 'no_id' : 'google', detail: String(d.error_description || d.error || '').slice(0, 120) });
    const c = claims(idToken);
    if (c.aud !== clientId || !/^(https:\/\/)?accounts\.google\.com$/.test(String(c.iss || ''))) return json({ ok: false, reason: 'google', detail: 'token' });
    return json({ ok: true, idToken, name: String(c.name || '').slice(0, 40) });
  } catch (e) {
    console.error(e);
    return json({ ok: false, reason: 'error', detail: String((e as Error)?.message || e).slice(0, 120) }, 500);
  }
});
