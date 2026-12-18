// send-push: the admin panel calls this to put a notification on players'
// phones (Firebase Cloud Messaging). Only accounts in the admins table may
// use it. Body: { user_id: null for everyone, title, body }.
//
// Secret (supabase secrets set ...):
//   FIREBASE_SERVICE_ACCOUNT_JSON  key from Firebase console > Project settings > Service accounts
import { createClient } from 'npm:@supabase/supabase-js@2';
import { cors, googleToken, json, serviceAccount } from '../_shared/google.ts';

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

    const { user_id, title, body } = await req.json();
    if (typeof title !== 'string' || !title.trim() || title.length > 120 || (body && String(body).length > 500)) return json({ ok: false, reason: 'bad request' }, 400);

    const sa = serviceAccount('FIREBASE_SERVICE_ACCOUNT_JSON');
    const access = await googleToken(sa, 'https://www.googleapis.com/auth/firebase.messaging');
    const send = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;

    let sent = 0, failed = 0, from = 0;
    const PAGE = 500;
    for (;;) {
      let q = admin.from('profiles').select('id, push_token').not('push_token', 'is', null).eq('banned', false).order('id').range(from, from + PAGE - 1);
      if (user_id) q = q.eq('id', user_id);
      const { data: rows, error } = await q;
      if (error) throw error;
      // 20 at a time, so a big list doesn't flood Google
      for (let i = 0; i < rows.length; i += 20) {
        await Promise.all(rows.slice(i, i + 20).map(async r => {
          const res = await fetch(send, {
            method: 'POST',
            headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: { token: r.push_token, notification: { title, body: body || '' }, data: { kind: 'admin' }, android: { priority: 'high' } } }),
          });
          if (res.ok) { sent++; return; }
          failed++;
          // the app was removed or the token changed: forget it
          if (res.status === 404) await admin.from('profiles').update({ push_token: null }).eq('id', r.id);
        }));
      }
      if (user_id || rows.length < PAGE) break;
      from += PAGE;
    }
    return json({ ok: true, sent, failed });
  } catch (e) {
    console.error(e);
    return json({ ok: false, reason: 'error', detail: String(e?.message || e) }, 500);
  }
});
