// send-push: the admin panel calls this to put a notification on players' phones (Firebase Cloud
// Messaging). Only accounts in the admins table may use it. This file stands alone (no other files),
// so it can be pasted into Supabase's dashboard editor as it is.
//
// Body: { title, body?, image?, route?, kind?, segment?, user_id?, tr? }
//   tr       v57: { en: { title, body }, hi: {...}, ur: {...} }, so each phone gets its own language (Bangla otherwise)
//   kind     admin | event | offer   (offer and event go only to players who keep offers on)
//   segment  all | one | inactive3 | nobuy | buyers   (one needs user_id)
//   route    where a tap opens: home | shop | closet | friends | notes | profile | online
//   image    an https picture shown in the notification (optional)
//
// Secret (Supabase > Edge Functions > Secrets, never in GitHub or the admin page):
//   FIREBASE_SERVICE_ACCOUNT_JSON   the key file from Firebase > Project settings > Service accounts
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

type ServiceAccount = { client_email: string; private_key: string; project_id?: string; token_uri?: string };
function serviceAccount(): ServiceAccount {
  const raw = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON');
  if (!raw) throw new Error('secret FIREBASE_SERVICE_ACCOUNT_JSON is not set');
  const sa = JSON.parse(raw);
  if (!sa.client_email || !sa.private_key || !sa.project_id) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not a Firebase service account key');
  return sa;
}
const b64url = (data: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
let cached: { token: string; until: number } | null = null;
async function googleToken(sa: ServiceAccount): Promise<string> {
  if (cached && cached.until > Date.now()) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const aud = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud, iat: now, exp: now + 3600 }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const k = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', k, new TextEncoder().encode(head + '.' + claim));
  const r = await fetch(aud, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + claim + '.' + b64url(sig) }),
  });
  const d = await r.json();
  if (!r.ok || !d.access_token) throw new Error('google token: ' + (d.error_description || d.error || r.status));
  cached = { token: d.access_token, until: Date.now() + (Number(d.expires_in || 3600) - 60) * 1000 };
  return d.access_token;
}

const KINDS = ['admin', 'event', 'offer'];
const SEGMENTS = ['all', 'one', 'inactive3', 'nobuy', 'buyers'];
const ROUTES = ['home', 'shop', 'closet', 'friends', 'notes', 'profile', 'online'];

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
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: isAdmin } = await admin.from('admins').select('user_id').eq('user_id', user.id).maybeSingle();
    if (!isAdmin) return json({ ok: false, reason: 'not admin' }, 403);

    const b = await req.json();
    const title = String(b.title || '').trim(), body = String(b.body || '').trim();
    const kind = KINDS.includes(b.kind) ? b.kind : 'admin';
    const segment = SEGMENTS.includes(b.segment) ? b.segment : (b.user_id ? 'one' : 'all');
    const route = ROUTES.includes(b.route) ? b.route : 'home';
    const image = typeof b.image === 'string' && /^https:\/\/[^\s"'<>]{4,500}$/.test(b.image) ? b.image : '';
    const userId = segment === 'one' ? String(b.user_id || '') : null;
    if (!title || title.length > 120 || body.length > 500) return json({ ok: false, reason: 'bad request' }, 400);
    if (segment === 'one' && !/^[0-9a-f-]{36}$/i.test(userId || '')) return json({ ok: false, reason: 'no player' }, 400);
    // v57: the same news in English, Hindi and Urdu (v87: and Arabic), for phones set to those languages
    const words: Record<string, { title: string; body: string }> = {};
    if (b.tr && typeof b.tr === 'object') for (const l of ['en', 'hi', 'ur', 'ar']) {
      const x = b.tr[l];
      const t = x && typeof x.title === 'string' ? x.title.trim().slice(0, 120) : '';
      if (t) words[l] = { title: t, body: typeof x.body === 'string' ? x.body.trim().slice(0, 500) : body };
    }

    const sa = serviceAccount();
    const access = await googleToken(sa);
    const send = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;
    const promo = kind === 'offer' || kind === 'event';

    let sent = 0, failed = 0, targets = 0, after: string | null = null;
    for (;;) {
      const { data: rows, error } = await admin.rpc('admin_push_targets', { p_segment: segment, p_user: userId, p_promo: promo, p_after: after, p_limit: 500 });
      if (error) throw error;
      if (!rows || !rows.length) break;
      targets += rows.length;
      // 20 at a time, so a big list doesn't flood Google
      for (let i = 0; i < rows.length; i += 20) {
        await Promise.all(rows.slice(i, i + 20).map(async (r: { id: string; push_token: string; lang?: string }) => {
          // v87: a phone in another language with no words of its own gets the English, then the Bangla
          const w = (r.lang && words[r.lang]) || (r.lang && r.lang !== 'bn' && words.en) || { title, body };
          const notification: Record<string, string> = { title: w.title, body: w.body };
          if (image) notification.image = image;
          const res = await fetch(send, {
            method: 'POST',
            headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: {
              token: r.push_token, notification,
              data: { kind, route },
              android: { priority: 'high', notification: { channel_id: 'news', ...(image ? { image } : {}) } },
            } }),
          });
          if (res.ok) { sent++; return; }
          failed++;
          // the app was removed or the token changed: forget it
          if (res.status === 404 || res.status === 410) await admin.from('profiles').update({ push_token: null }).eq('id', r.id);
        }));
      }
      if (rows.length < 500) break;
      after = rows[rows.length - 1].id;
    }
    return json({ ok: true, sent, failed, targets });
  } catch (e) {
    console.error(e);
    return json({ ok: false, reason: 'error', detail: String((e as Error)?.message || e) }, 500);
  }
});
