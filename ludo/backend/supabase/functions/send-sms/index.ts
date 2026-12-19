// send-sms: sends the login code (OTP) by SMS through your own SMS gateway.
// Supabase calls this when a player asks for a code (Authentication > Hooks > Send SMS hook).
// Set up for BulkSMS Dhaka (https://bulksmsdhaka.net/api/v2/sms/send) out of the box; the
// address, the API key, the sender ID, the message and how the request is built are all set in
// the admin panel (Settings > SMS gateway) and kept in the server-only secrets table.
// The admin panel also calls this function to send a test SMS.
//
// One file on purpose, so it can be pasted into the Supabase dashboard's editor.
// Turn OFF "Verify JWT" for this function: Supabase's hook signs its calls with the
// hook secret instead, and this function checks that signature.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}
// the error shape Supabase's hook expects back
function hookError(message: string, status = 500): Response {
  return json({ error: { http_code: status, message } }, status);
}

// the same defaults as public.sms_defaults() in schema.sql
const DEFAULTS: Record<string, string> = {
  sms_api_url: 'https://bulksmsdhaka.net/api/v2/sms/send', sms_method: 'JSON', sms_key_in: 'bearer',
  sms_param_to: 'to', sms_param_msg: 'message', sms_param_key: 'api_key', sms_param_sender: 'sender_id',
  sms_sender_id: '', sms_number_format: 'local', sms_extra: '', sms_template: 'লুডু আড্ডা কোড: {code}',
};
const KEYS = [...Object.keys(DEFAULTS), 'sms_api_key', 'sms_hook_secret'];

function b64(bytes: Uint8Array): string { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); }
function unb64(s: string): Uint8Array { const bin = atob(s); return Uint8Array.from(bin, c => c.charCodeAt(0)); }

// Supabase signs hook calls the "Standard Webhooks" way
async function signedBySupabase(req: Request, body: string, secret: string): Promise<boolean> {
  const id = req.headers.get('webhook-id'), ts = req.headers.get('webhook-timestamp'), sig = req.headers.get('webhook-signature');
  if (!id || !ts || !sig || !secret) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  let key: Uint8Array;
  try { key = unb64(secret.replace(/^v1,/, '').replace(/^whsec_/, '')); } catch { return false; }
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = b64(new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${id}.${ts}.${body}`))));
  return sig.split(' ').some(p => p.split(',')[1] === mac);
}

// the number as the gateway wants it
function formatNumber(raw: string, fmt: string): string {
  let d = String(raw || '').replace(/\D/g, '');                     // e.g. 8801712345678
  if (d.startsWith('01') && d.length === 11) d = '88' + d;
  if (fmt === 'local' && d.startsWith('880')) return d.slice(2);    // 01712345678
  if (fmt === 'plus') return '+' + d;                               // +8801712345678
  return d;                                                         // 8801712345678
}

type Sent = { ok: boolean; status: number; code: string; detail: string };
async function sendThrough(cfg: Record<string, string>, to: string, text: string): Promise<Sent> {
  const url = cfg.sms_api_url;
  if (!/^https:\/\//.test(url)) return { ok: false, status: 0, code: 'NO_URL', detail: 'gateway address not set' };
  if (!cfg.sms_api_key) return { ok: false, status: 0, code: 'NO_KEY', detail: 'API key not set' };
  const params: Record<string, string> = {};
  params[cfg.sms_param_to] = formatNumber(to, cfg.sms_number_format);
  params[cfg.sms_param_msg] = text;
  if (cfg.sms_sender_id) params[cfg.sms_param_sender] = cfg.sms_sender_id;
  for (const pair of String(cfg.sms_extra || '').split('&')) {
    const i = pair.indexOf('=');
    if (i > 0) params[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
  }
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (cfg.sms_key_in === 'bearer') headers.Authorization = 'Bearer ' + cfg.sms_api_key;
  else if (cfg.sms_key_in === 'x-api-key') headers['X-API-Key'] = cfg.sms_api_key;
  else params[cfg.sms_param_key] = cfg.sms_api_key;
  const method = cfg.sms_method.toUpperCase();
  const signal = AbortSignal.timeout(4000);   // Supabase waits about 5 seconds for the hook
  let r: Response;
  if (method === 'GET') {
    const u = new URL(url);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    r = await fetch(u.toString(), { headers, signal });
  } else if (method === 'JSON') {
    r = await fetch(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(params), signal });
  } else {
    r = await fetch(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString(), signal });
  }
  const raw = (await r.text()).slice(0, 600);
  // BulkSMS Dhaka answers {"success":true,...} or {"success":false,"error":{"code":"...","message":"..."}}
  let ok = r.ok, code = r.ok ? 'OK' : 'HTTP_' + r.status, detail = raw.slice(0, 200);
  try {
    const j = JSON.parse(raw);
    if (j && j.success === false) ok = false;
    if (j && j.error) { code = String(j.error.code || code); detail = String(j.error.message || detail).slice(0, 200); }
    else if (ok && j && j.data && j.data.status) detail = 'status ' + String(j.data.status);
  } catch { /* not JSON: go by the HTTP status */ }
  return { ok, status: r.status, code, detail };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, reason: 'method' }, 405);
  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: rows } = await admin.from('secrets').select('key, value').in('key', KEYS);
  const cfg: Record<string, string> = { ...DEFAULTS, sms_api_key: '', sms_hook_secret: '' };
  for (const r of (rows || []) as { key: string; value: string }[]) if (r.value) cfg[r.key] = r.value;
  const body = await req.text();

  // 1. Supabase asking us to send a login code
  if (req.headers.get('webhook-id')) {
    const secret = cfg.sms_hook_secret || Deno.env.get('SEND_SMS_HOOK_SECRET') || '';
    if (!(await signedBySupabase(req, body, secret))) return hookError('bad signature', 401);
    let p: { user?: { phone?: string }; sms?: { otp?: string } };
    try { p = JSON.parse(body); } catch { return hookError('bad request', 400); }
    const phone = p.user && p.user.phone, otp = p.sms && p.sms.otp;
    if (!phone || !otp) return hookError('no phone or code', 400);
    const text = cfg.sms_template.replace(/\{code\}/g, otp);
    try {
      const r = await sendThrough(cfg, phone, text);
      if (!r.ok) return hookError(`SMS not sent: ${r.code}`, r.code === 'FLOOD_LIMIT' || r.code === 'RATE_LIMITED' ? 429 : 502);
      return json({});
    } catch (e) { return hookError('SMS gateway not reached: ' + String((e as Error)?.message || e).slice(0, 120), 502); }
  }

  // 2. the admin panel sending a test SMS (admins only)
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } } });
  const { data: { user } } = await asUser.auth.getUser();
  if (!user) return json({ ok: false, reason: 'login' }, 401);
  const { data: isAdmin } = await admin.from('admins').select('user_id').eq('user_id', user.id).maybeSingle();
  if (!isAdmin) return json({ ok: false, reason: 'not admin' }, 403);
  let to = '';
  try { to = String(JSON.parse(body).test || '').replace(/[\s-]/g, ''); } catch { /* empty */ }
  if (!/^\+?\d{11,15}$/.test(to)) return json({ ok: false, code: 'NUMBER', reason: 'number' }, 400);
  const text = cfg.sms_template.replace(/\{code\}/g, '123456');
  try {
    const r = await sendThrough(cfg, to, text);
    return json({ ok: r.ok, status: r.status, code: r.code, detail: r.detail });
  } catch (e) { return json({ ok: false, code: 'UNREACHABLE', detail: String((e as Error)?.message || e).slice(0, 120) }); }
});
