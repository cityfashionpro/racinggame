// online-pay (v71): buy a coin pack on the website with "Online pay" (in place of bKash).
//
//   { action: 'create', productId }            the player picks a pack: a payment is opened with the
//                                              payment service and its payment page address comes back
//   { action: 'verify', invoice, transactionId } the player came back to the website: the payment is
//                                              checked with the payment service and the coins are added once
//
// The price always comes from the coin packs in the database, never from the browser. The coins are
// added only after the payment service itself says the payment is COMPLETED, for at least the price,
// for this very invoice (the invoice travels with the payment and comes back in its details), and
// only once per payment, however often the page is reloaded.
//
// Secrets (Supabase > Edge Functions > Secrets):
//   ONLINEPAY_API_KEY, ONLINEPAY_SECRET_KEY, ONLINEPAY_BRAND_KEY   from the payment service's panel
//   ONLINEPAY_BASE        optional, the service's address (default https://pay.euddok.com)
//   ONLINEPAY_RETURN_URL  optional, where the player comes back to (defaults to the website)
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are set by Supabase itself.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const env = (k: string) => Deno.env.get(k) || '';
const BASE = (env('ONLINEPAY_BASE') || 'https://pay.euddok.com').replace(/\/+$/, '');
const RETURN = env('ONLINEPAY_RETURN_URL') || 'https://cityfashionpro.github.io/racinggame/ludo/';

async function op(path: string, body: unknown) {
  const r = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'API-KEY': env('ONLINEPAY_API_KEY'), 'SECRET-KEY': env('ONLINEPAY_SECRET_KEY'), 'BRAND-KEY': env('ONLINEPAY_BRAND_KEY') },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  // the service's own examples sometimes have a trailing comma; read past it
  try { return JSON.parse(text); } catch { try { return JSON.parse(text.replace(/,\s*([}\]])/g, '$1')); } catch { return { status: false, message: 'bad answer ' + r.status }; } }
}
const meta = (d: Record<string, unknown>) => {
  const m = d.metadata ?? d.meta_data;
  if (typeof m === 'string') { try { return JSON.parse(m); } catch { return {}; } }
  return (m && typeof m === 'object') ? m as Record<string, unknown> : {};
};

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, reason: 'method' }, 405);
  if (!env('ONLINEPAY_API_KEY') || !env('ONLINEPAY_SECRET_KEY') || !env('ONLINEPAY_BRAND_KEY')) return json({ ok: false, reason: 'not_set_up' }, 503);
  try {
    const url = env('SUPABASE_URL');
    const asUser = createClient(url, env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: req.headers.get('Authorization') || '' } } });
    const { data: { user } } = await asUser.auth.getUser();
    if (!user) return json({ ok: false, reason: 'login' }, 401);
    const admin = createClient(url, env('SUPABASE_SERVICE_ROLE_KEY'));
    const body = await req.json().catch(() => ({}));
    // the payment service needs an email for the receipt; a player who signed in with a phone has none
    const email = user.email || `player-${user.id.slice(0, 8)}@example.com`;

    if (body.action === 'create') {
      const pid = String(body.productId || '');
      if (!/^[a-z0-9][a-z0-9._]{0,99}$/.test(pid)) return json({ ok: false, reason: 'bad request' }, 400);
      const { data: st, error } = await admin.rpc('online_pay_start', { p_user: user.id, p_product: pid });
      if (error) return json({ ok: false, reason: 'start', detail: error.message }, 500);
      if (!st.ok) return json(st);
      const back = (k: string) => RETURN + (RETURN.includes('?') ? '&' : '?') + 'opay=' + st.invoice + '&op=' + k;
      const d = await op('/pay/api/payment/create', {
        cus_name: String(st.name || 'Ludo player').slice(0, 60) || 'Ludo player', cus_email: email,
        amount: String(st.amount), success_url: back('ok'), cancel_url: back('cancel'),
        meta_data: { invoice: st.invoice, product: pid },
      });
      const payUrl = String(d.payment_url || '');
      if (!d.status || !/^https:\/\//.test(payUrl)) {
        await admin.rpc('web_pay_fail', { p_invoice: st.invoice, p_note: String(d.message || 'create failed').slice(0, 200) });
        return json({ ok: false, reason: 'gateway', detail: d.message || '' });
      }
      await admin.rpc('web_pay_opened', { p_invoice: st.invoice, p_payment: 'op:' + st.invoice });
      return json({ ok: true, url: payUrl, amount: st.amount, coins: st.coins });
    }

    if (body.action === 'verify') {
      const inv = String(body.invoice || ''), trx = String(body.transactionId || '');
      if (!/^LA[0-9A-Z]{6,20}$/.test(inv)) return json({ ok: false, reason: 'bad request' }, 400);
      // only the player who opened the payment can finish it
      const { data: row } = await admin.from('web_payments').select('user_id,status,amount_tk,method').eq('invoice', inv).maybeSingle();
      if (!row || row.user_id !== user.id || row.method !== 'online') return json({ ok: false, reason: 'unknown' }, 404);
      if (row.status === 'paid') {
        const { data: p } = await admin.from('profiles').select('coins').eq('id', user.id).maybeSingle();
        return json({ ok: true, added: 0, duplicate: true, coins: p?.coins });
      }
      if (row.status !== 'open') return json({ ok: false, reason: row.status });
      if (!/^[A-Za-z0-9_-]{4,80}$/.test(trx)) return json({ ok: false, reason: 'pending' });   // came back without a payment (cancelled)
      const d = await op('/pay/api/payment/verify', { transaction_id: trx });
      const st = String(d.status ?? '').toUpperCase();
      const m = meta(d);
      // the payment must be for this invoice: its own details carry the invoice it was opened with
      const mine = m.invoice ? m.invoice === inv : String(d.cus_email || '').toLowerCase() === email.toLowerCase();
      const amount = Number(d.amount) || 0;
      const done = st === 'COMPLETED' && mine && amount >= Number(row.amount_tk) && String(d.transaction_id || trx) === trx;
      const { data: fin, error } = await admin.rpc('online_pay_finish', {
        p_invoice: inv, p_ok: !!done, p_trx: done ? trx : null, p_amount: amount,
        p_note: (st || String(d.message || '')).slice(0, 60) + (st === 'COMPLETED' && !mine ? ' (another payment)' : ''),
      });
      if (error) return json({ ok: false, reason: 'credit', detail: error.message }, 500);
      return json(fin);
    }
    return json({ ok: false, reason: 'bad request' }, 400);
  } catch (e) {
    console.error(e);
    return json({ ok: false, reason: 'error', detail: String((e as Error)?.message || e) }, 500);
  }
});
