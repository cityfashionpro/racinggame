// bkash-pay (v62): buy a coin pack on the website with bKash (Tokenized Checkout).
//
//   { action: 'create', productId }   the player picks a pack: a payment is opened with bKash and
//                                     the bKash page address comes back
//   { action: 'execute', paymentID }  bKash sent the player back to the website: the payment is
//                                     confirmed with bKash and the coins are added once
//
// The price always comes from the coin packs in the database, never from the browser. The coins
// are added only after bKash itself says the payment is Completed for that amount, and only once
// per payment, however often the page is reloaded.
//
// Secrets (Supabase > Edge Functions > Secrets):
//   BKASH_APP_KEY, BKASH_APP_SECRET, BKASH_USERNAME, BKASH_PASSWORD   from bKash (sandbox or live)
//   BKASH_MODE        'sandbox' (default) or 'live'
//   BKASH_RETURN_URL  optional, where bKash sends the player back (defaults to the website)
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are set by Supabase itself.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const env = (k: string) => Deno.env.get(k) || '';
const BASE = env('BKASH_MODE') === 'live' ? 'https://tokenized.pay.bka.sh/v1.2.0-beta' : 'https://tokenized.sandbox.bka.sh/v1.2.0-beta';
const RETURN = env('BKASH_RETURN_URL') || 'https://cityfashionpro.github.io/racinggame/ludo/';

// bKash's access token lasts an hour; keep it while this function stays warm
let tok = { id: '', until: 0 };
async function token(): Promise<string> {
  if (tok.id && Date.now() < tok.until) return tok.id;
  const r = await fetch(BASE + '/tokenized/checkout/token/grant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', username: env('BKASH_USERNAME'), password: env('BKASH_PASSWORD') },
    body: JSON.stringify({ app_key: env('BKASH_APP_KEY'), app_secret: env('BKASH_APP_SECRET') }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.id_token) throw new Error('bkash token: ' + (d.statusMessage || d.msg || r.status));
  tok = { id: d.id_token, until: Date.now() + Math.max(60, (+d.expires_in || 3600) - 300) * 1000 };
  return tok.id;
}
async function bk(path: string, body: unknown) {
  const r = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: await token(), 'X-APP-Key': env('BKASH_APP_KEY') },
    body: JSON.stringify(body),
  });
  return await r.json().catch(() => ({}));
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, reason: 'method' }, 405);
  if (!env('BKASH_APP_KEY') || !env('BKASH_APP_SECRET') || !env('BKASH_USERNAME') || !env('BKASH_PASSWORD')) return json({ ok: false, reason: 'not_set_up' }, 503);
  try {
    const url = env('SUPABASE_URL');
    const asUser = createClient(url, env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: req.headers.get('Authorization') || '' } } });
    const { data: { user } } = await asUser.auth.getUser();
    if (!user) return json({ ok: false, reason: 'login' }, 401);
    const admin = createClient(url, env('SUPABASE_SERVICE_ROLE_KEY'));
    const body = await req.json().catch(() => ({}));

    if (body.action === 'create') {
      const pid = String(body.productId || '');
      if (!/^[a-z0-9][a-z0-9._]{0,99}$/.test(pid)) return json({ ok: false, reason: 'bad request' }, 400);
      // the database checks the pack, the account and how many payments are open, and sets the price
      const { data: st, error } = await admin.rpc('web_pay_start', { p_user: user.id, p_product: pid });
      if (error) return json({ ok: false, reason: 'start', detail: error.message }, 500);
      if (!st.ok) return json(st);
      const d = await bk('/tokenized/checkout/create', {
        mode: '0011', payerReference: user.id.slice(0, 20), callbackURL: RETURN, amount: String(st.amount),
        currency: 'BDT', intent: 'sale', merchantInvoiceNumber: st.invoice,
      });
      if (!d.paymentID || !d.bkashURL) {
        await admin.rpc('web_pay_fail', { p_invoice: st.invoice, p_note: String(d.statusMessage || d.errorMessage || 'create failed').slice(0, 200) });
        return json({ ok: false, reason: 'bkash', detail: d.statusMessage || d.errorMessage || '' });
      }
      await admin.rpc('web_pay_opened', { p_invoice: st.invoice, p_payment: d.paymentID });
      return json({ ok: true, url: d.bkashURL, amount: st.amount, coins: st.coins });
    }

    if (body.action === 'execute') {
      const pay = String(body.paymentID || '');
      if (!/^[A-Za-z0-9_-]{6,80}$/.test(pay)) return json({ ok: false, reason: 'bad request' }, 400);
      // only the player who opened the payment can finish it
      const { data: row } = await admin.from('web_payments').select('user_id,status,amount_tk,product_id').eq('payment_id', pay).maybeSingle();
      if (!row || row.user_id !== user.id) return json({ ok: false, reason: 'unknown' }, 404);
      if (row.status === 'paid') {
        const { data: p } = await admin.from('profiles').select('coins').eq('id', user.id).maybeSingle();
        return json({ ok: true, added: 0, duplicate: true, coins: p?.coins });
      }
      if (row.status !== 'open' && row.status !== 'checking') return json({ ok: false, reason: row.status });
      let d = await bk('/tokenized/checkout/execute', { paymentID: pay });
      // executed before (a reload, a second tab): ask bKash how the payment stands instead
      if (d.transactionStatus !== 'Completed') {
        const q = await bk('/tokenized/checkout/payment/status', { paymentID: pay });
        if (q.transactionStatus) d = q;
      }
      const done = d.transactionStatus === 'Completed' && d.trxID && Number(d.amount) >= Number(row.amount_tk) && (!d.currency || d.currency === 'BDT');
      const { data: fin, error } = await admin.rpc('web_pay_finish', {
        p_payment: pay, p_ok: !!done, p_trx: d.trxID || null, p_amount: Number(d.amount) || 0,
        p_note: String(d.transactionStatus || d.statusMessage || d.errorMessage || '').slice(0, 200),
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
