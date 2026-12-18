// Shared helpers for the Edge Functions: CORS, JSON replies, and a Google
// access token from a service account key (the JSON file you download from
// Google Cloud > IAM > Service accounts > Keys).

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

type ServiceAccount = { client_email: string; private_key: string; project_id?: string; token_uri?: string };

export function serviceAccount(envName: string): ServiceAccount {
  const raw = Deno.env.get(envName);
  if (!raw) throw new Error(`secret ${envName} is not set`);
  const sa = JSON.parse(raw);
  if (!sa.client_email || !sa.private_key) throw new Error(`secret ${envName} is not a service account key`);
  return sa;
}

const b64url = (data: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const cache = new Map<string, { token: string; until: number }>();

/** OAuth access token for one scope, cached until a minute before it runs out. */
export async function googleToken(sa: ServiceAccount, scope: string): Promise<string> {
  const key = sa.client_email + ' ' + scope;
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.token;

  const now = Math.floor(Date.now() / 1000);
  const aud = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({ iss: sa.client_email, scope, aud, iat: now, exp: now + 3600 }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const k = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', k, new TextEncoder().encode(head + '.' + claim));
  const jwt = head + '.' + claim + '.' + b64url(sig);

  const r = await fetch(aud, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  const d = await r.json();
  if (!r.ok || !d.access_token) throw new Error('google token: ' + (d.error_description || d.error || r.status));
  cache.set(key, { token: d.access_token, until: Date.now() + (Number(d.expires_in || 3600) - 60) * 1000 });
  return d.access_token;
}
