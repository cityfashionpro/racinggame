// verify-purchase: the app sends { productId, token } after a Google Play
// purchase. This checks the purchase with Google, adds the coins once,
// and tells Google the coins were delivered (consume), so the pack can be
// bought again.
//
// Secrets (supabase secrets set ...):
//   PLAY_SERVICE_ACCOUNT_JSON  service account key with access to your app in Play Console
//   PLAY_PACKAGE_NAME          optional, defaults to com.ludoadda.game
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are set by Supabase itself.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { cors, googleToken, json, serviceAccount } from '../_shared/google.ts';

const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/';

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, reason: 'method' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    // who is asking: the player's own login
    const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
    });
    const { data: { user } } = await asUser.auth.getUser();
    if (!user) return json({ ok: false, reason: 'login' }, 401);

    const { productId, token } = await req.json();
    if (typeof productId !== 'string' || !/^[a-z0-9][a-z0-9._]{0,99}$/.test(productId) || typeof token !== 'string' || token.length < 10 || token.length > 4000) {
      return json({ ok: false, reason: 'bad request' }, 400);
    }

    const pkg = Deno.env.get('PLAY_PACKAGE_NAME') || 'com.ludoadda.game';
    const access = await googleToken(serviceAccount('PLAY_SERVICE_ACCOUNT_JSON'), 'https://www.googleapis.com/auth/androidpublisher');
    const base = `${API}${encodeURIComponent(pkg)}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(token)}`;
    const g = await fetch(base, { headers: { Authorization: `Bearer ${access}` } });
    const p = await g.json();
    if (!g.ok) return json({ ok: false, reason: 'google', detail: p?.error?.message || g.status }, 400);

    // 0 = paid, 1 = cancelled, 2 = pending
    if (p.purchaseState === 2) return json({ ok: false, reason: 'pending' });
    if (p.purchaseState !== 0) return json({ ok: false, reason: 'not paid' });
    // the app puts the player's id in the purchase; it must be this player
    if (p.obfuscatedExternalAccountId && p.obfuscatedExternalAccountId !== user.id) return json({ ok: false, reason: 'other account' }, 403);

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const order = p.orderId || ('token:' + token.slice(0, 120));
    const { data, error } = await admin.rpc('credit_purchase', { p_user: user.id, p_order: order, p_product: productId, p_token: token });
    if (error) return json({ ok: false, reason: 'credit', detail: error.message }, 500);

    // consumed = Google knows the coins were given (0 = not yet)
    if (p.consumptionState === 0) {
      const c = await fetch(base + ':consume', { method: 'POST', headers: { Authorization: `Bearer ${access}` } });
      if (!c.ok) console.warn('consume failed', c.status, await c.text());
    }
    return json({ ok: true, added: data.duplicate ? 0 : data.added, coins: data.coins });
  } catch (e) {
    console.error(e);
    return json({ ok: false, reason: 'error', detail: String(e?.message || e) }, 500);
  }
});
