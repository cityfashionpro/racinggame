// turn: gives a signed-in player short-lived TURN servers from Cloudflare, so voice
// chat and online games also connect on mobile networks that block direct links.
// The Cloudflare key never reaches the app: only this function holds it.
//
// The keys: entered in the admin panel (Settings > Voice: Cloudflare TURN), kept in the
// server-only secrets table. If those are empty it uses the Supabase secrets instead:
//   CF_TURN_KEY_ID         the TURN key's ID
//   CF_TURN_KEY_API_TOKEN  the TURN key's API token (shown once when the key is made)
import { createClient } from 'npm:@supabase/supabase-js@2';

// one file on purpose, so it can be pasted into the Supabase dashboard's editor
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

const TTL = 6 * 3600;   // credentials last six hours

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, reason: 'method' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
    });
    const { data: { user } } = await asUser.auth.getUser();
    if (!user) return json({ ok: false, reason: 'login' }, 401);
    // the keys: the ones the admin entered in the admin panel, else the Supabase secrets
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: rows } = await admin.from('secrets').select('key, value').in('key', ['cf_turn_key_id', 'cf_turn_key_api_token']);
    const saved = Object.fromEntries((rows || []).map((r: { key: string; value: string }) => [r.key, r.value]));
    const keyId = saved.cf_turn_key_id || Deno.env.get('CF_TURN_KEY_ID');
    const token = saved.cf_turn_key_api_token || Deno.env.get('CF_TURN_KEY_API_TOKEN');
    if (!keyId || !token) return json({ ok: false, reason: 'not set up' }, 503);
    // at most 30 asks an hour per player, so nobody can drain the free allowance
    const { data: allowed } = await admin.rpc('rate_ok', { p_user: user.id, p_action: 'turn', p_max: 30, p_window: '1 hour' });
    if (allowed === false) return json({ ok: false, reason: 'limit' }, 429);
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: TTL, customIdentifier: user.id.replace(/-/g, '').slice(0, 32) }),
    });
    if (!r.ok) return json({ ok: false, reason: 'cloudflare ' + r.status }, 502);   // 401/403: a wrong key
    const { iceServers } = await r.json();
    return json({ ok: true, iceServers, ttl: TTL });
  } catch (e) {
    return json({ ok: false, reason: String(e && e.message || e).slice(0, 200) }, 500);
  }
});
