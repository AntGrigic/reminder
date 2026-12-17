/**
 * Reminder: the notification sender. A Cloudflare Worker (free plan, no card).
 *
 * The app cannot send a notification to somebody else's phone on its own: that takes your
 * Firebase project's private key, and a key inside an app can be read by anyone who has the app.
 * This small program holds the key instead. The app calls it with
 *
 *   POST /   Authorization: Bearer <the signed-in person's Firebase ID token>
 *            { "type": "nudge",  "listId": "…" }                              "notify everybody"
 *            { "type": "change", "listId": "…", "added": ["Milk"], "done": [] }  someone added / ticked
 *            { "type": "invite", "listId": "…", "to": "<uid>" }                  a friend was invited to the list
 *
 * and for every call it
 *   1. checks the token really comes from your Firebase project (so it knows who is asking),
 *   2. reads the list and checks that this person is on it,
 *   3. sends a notification to the phones of everyone else on the list, in each person's language.
 * The sender's name and the list's name are read from the list itself, never taken from the call.
 *
 * Setup (once): the one secret it needs is SERVICE_ACCOUNT, the whole contents of the key file from
 * Firebase console → Project settings → Service accounts → "Generate new private key".
 * The README has the steps. There is nothing to edit in this file.
 */

/** One person can press "notify everybody" on a list once in this many milliseconds. */
const NUDGE_EVERY = 170 * 1000;
const CHANNEL = 'lists';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (request.method !== 'POST') return reply(405, { error: 'Send a POST request.' });
    try {
      return await handle(request, env);
    } catch (error) {
      const status = error instanceof Refused ? error.status : 500;
      if (status === 500) console.error(error);
      return reply(status, { error: error instanceof Refused ? error.message : 'Something went wrong.' });
    }
  },
};

/** A request that is turned down, with the HTTP status that says why. */
class Refused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function handle(request, env) {
  const account = serviceAccount(env);
  const project = account.project_id;

  const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const uid = await verifyIdToken(token, project);

  const body = await request.json().catch(() => null);
  const type = body?.type;
  const listId = body?.listId;
  if (!['nudge', 'change', 'invite'].includes(type) || typeof listId !== 'string' || !/^[\w-]{1,64}$/.test(listId)) {
    throw new Refused(400, 'Unknown request.');
  }
  const to = body.to;
  if (type === 'invite' && (typeof to !== 'string' || !/^[\w-]{1,128}$/.test(to))) throw new Refused(400, 'Unknown request.');
  const added = texts(body.added);
  const done = texts(body.done);
  if (type === 'change' && !added.length && !done.length) return reply(200, { sent: 0 });

  const access = await accessToken(account);
  const base = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents`;
  const auth = { Authorization: `Bearer ${access}` };

  const listResponse = await fetch(`${base}/lists/${listId}`, { headers: auth });
  if (listResponse.status === 404) throw new Refused(404, 'No such list.');
  if (!listResponse.ok) throw new Error(`Reading the list failed: ${listResponse.status}`);
  const list = plain({ mapValue: await listResponse.json() });
  const members = list.members ?? {};
  const info = list.memberInfo ?? {};
  if (members[uid] !== true) throw new Refused(403, 'You are not on this list.');
  // What the list's owner lets this person do (see firestore.rules): "added / ticked" needs at
  // least 'add', inviting needs 'edit'. "Check the list" is open to everyone on the list.
  const role = list.ownerId === uid ? 'edit' : (list.roles?.[uid] ?? list.joinRole ?? 'edit');
  if (type === 'change' && role !== 'edit' && role !== 'add') throw new Refused(403, 'You can only look at this list.');
  if (type === 'invite' && role !== 'edit') throw new Refused(403, 'You cannot invite people to this list.');

  if (type === 'nudge') {
    const last = Number(list.nudgeSent?.[uid] ?? 0);
    const wait = NUDGE_EVERY - (Date.now() - last);
    if (wait > 0) return reply(429, { error: 'Already sent.', wait: Math.ceil(wait / 1000) });
    // Remember the press before sending, so pressing twice quickly cannot send twice.
    const mask = encodeURIComponent(`nudgeSent.\`${uid}\``);
    const stamp = await fetch(`${base}/lists/${listId}?updateMask.fieldPaths=${mask}&currentDocument.exists=true`, {
      method: 'PATCH',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { nudgeSent: { mapValue: { fields: { [uid]: { integerValue: String(Date.now()) } } } } } }),
    });
    if (!stamp.ok) throw new Error(`Saving the press failed: ${stamp.status}`);
  }

  let recipients;
  if (type === 'invite') {
    // Only for an invitation that really exists and was written by the caller, so nobody can be
    // sent notifications at will. Someone who is on the list already needs no invitation.
    const found = await fetch(`${base}/listInvites/${listId}_${to}`, { headers: auth });
    if (found.status === 404) throw new Refused(404, 'No such invitation.');
    if (!found.ok) throw new Error(`Reading the invitation failed: ${found.status}`);
    const invitation = plain({ mapValue: await found.json() });
    if (invitation.from !== uid || invitation.to !== to || invitation.listId !== listId) throw new Refused(403, 'Not your invitation.');
    recipients = members[to] === true ? [] : [to];
  } else {
    // Everyone on the list except the sender. Muting a list switches off "added / ticked", not "check the list".
    recipients = Object.keys(members).filter((id) => members[id] === true && id !== uid && (type === 'nudge' || info[id]?.muted !== true));
  }
  if (!recipients.length) return reply(200, { sent: 0 });

  const usersResponse = await fetch(`${base}:batchGet`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ documents: recipients.map((id) => `projects/${project}/databases/(default)/documents/users/${id}`) }),
  });
  if (!usersResponse.ok) throw new Error(`Reading the people failed: ${usersResponse.status}`);

  const name = firstName(info[uid]?.name);
  const sends = [];
  for (const entry of await usersResponse.json()) {
    if (!entry.found) continue;
    const user = plain({ mapValue: entry.found });
    const id = entry.found.name.split('/').pop();
    const message = compose(type, user.lang === 'hr' ? 'hr' : 'en', name, String(list.name ?? ''), added, done);
    for (const [install, device] of Object.entries(user.tokens ?? {})) {
      if (typeof device === 'string' && device) sends.push(send(project, access, device, message, { type, listId }).then((result) => ({ result, id, install })));
    }
  }
  const results = await Promise.all(sends);

  // A phone that uninstalled the app (or signed out) is taken off, so it is not tried again.
  await Promise.all(
    results
      .filter((r) => r.result === 'gone')
      .map((r) =>
        fetch(`${base}/users/${r.id}?updateMask.fieldPaths=${encodeURIComponent(`tokens.\`${r.install}\``)}&currentDocument.exists=true`, {
          method: 'PATCH',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields: {} }),
        }).catch(() => {}),
      ),
  );
  return reply(200, { sent: results.filter((r) => r.result === 'sent').length, failed: results.filter((r) => r.result === 'failed').length });
}

/** The words of a notification, in the receiver's language. */
function compose(type, lang, name, listName, added, done) {
  const hr = lang === 'hr';
  if (type === 'nudge') {
    return { title: listName, body: hr ? `${name} javlja svima da pogledaju popis.` : `${name} notified everybody to check the list.` };
  }
  if (type === 'invite') {
    return { title: listName, body: hr ? `${name} te poziva na ovaj popis. Otvori Reminder za odgovor.` : `${name} invited you to this list. Open Reminder to answer.` };
  }
  const lines = [];
  if (added.length) lines.push(hr ? `${name} · dodano: ${some(added, hr)}` : `${name} added ${some(added, hr)}`);
  if (done.length) lines.push(hr ? `${name} · riješeno: ${some(done, hr)}` : `${name} ticked off ${some(done, hr)}`);
  return { title: listName, body: lines.join('\n') };
}

/** "Milk, Eggs, Bread and 2 more" */
function some(names, hr) {
  const shown = names.slice(0, 3).join(', ');
  const more = names.length - 3;
  return more > 0 ? `${shown} ${hr ? `i još ${more}` : `and ${more} more`}` : shown;
}

function texts(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((text) => typeof text === 'string' && text.trim())
    .slice(0, 20)
    .map((text) => text.trim().slice(0, 40));
}

function firstName(name) {
  return (typeof name === 'string' && name.trim().split(/\s+/)[0].slice(0, 30)) || 'Someone';
}

/** Sends one notification to one phone. Resolves to 'sent', 'gone' (that phone no longer has the app) or 'failed'. */
async function send(project, access, device, message, data) {
  const tag = `${data.type}-${data.listId}`;
  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${project}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token: device,
        notification: message,
        data,
        android: {
          priority: 'HIGH',
          // A newer notification about the same list replaces the older one instead of piling up.
          collapse_key: tag.slice(0, 64),
          notification: { channel_id: CHANNEL, tag, icon: 'ic_stat_reminder', color: '#D6F24A' },
        },
      },
    }),
  }).catch(() => null);
  if (response?.ok) return 'sent';
  if (!response) return 'failed';
  const problem = await response.text();
  if (response.status === 404 || /UNREGISTERED|not a valid FCM registration token/i.test(problem)) return 'gone';
  // Shows up in the worker's Logs tab, with Google's own explanation of what is wrong.
  console.warn(`Cloud Messaging refused a notification: ${response.status} ${problem.slice(0, 400)}`);
  return 'failed';
}

// ───────── Who is asking: checking the Firebase ID token ─────────

let googleKeys = { keys: new Map(), until: 0 };

/** Resolves to the uid of the signed-in person the token belongs to; refuses anything else. */
async function verifyIdToken(token, project) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Refused(401, 'Sign in first.');
  let header;
  let claims;
  try {
    header = JSON.parse(text(decode(parts[0])));
    claims = JSON.parse(text(decode(parts[1])));
  } catch {
    throw new Refused(401, 'Sign in first.');
  }
  const now = Date.now() / 1000;
  const valid =
    header.alg === 'RS256' &&
    claims.aud === project &&
    claims.iss === `https://securetoken.google.com/${project}` &&
    typeof claims.sub === 'string' &&
    claims.sub.length > 0 &&
    claims.sub.length <= 128 &&
    claims.exp > now &&
    claims.iat <= now + 300;
  if (!valid) throw new Refused(401, 'Sign in again.');

  const key = await googleKey(header.kid);
  if (!key) throw new Refused(401, 'Sign in again.');
  const signed = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, decode(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!signed) throw new Refused(401, 'Sign in again.');
  return claims.sub;
}

/** Google's public keys for Firebase sign-in tokens, kept for as long as Google says they are good. */
async function googleKey(kid) {
  if (Date.now() > googleKeys.until || !googleKeys.keys.has(kid)) {
    const response = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
    if (!response.ok) throw new Error(`Fetching Google's keys failed: ${response.status}`);
    const maxAge = Number(/max-age=(\d+)/.exec(response.headers.get('Cache-Control') ?? '')?.[1] ?? 3600);
    const keys = new Map();
    for (const jwk of (await response.json()).keys ?? []) {
      keys.set(jwk.kid, await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
    }
    googleKeys = { keys, until: Date.now() + maxAge * 1000 };
  }
  return googleKeys.keys.get(kid) ?? null;
}

// ───────── Acting as your Firebase project: the service account ─────────

let access = { token: '', until: 0, email: '' };

function serviceAccount(env) {
  try {
    const account = JSON.parse(env.SERVICE_ACCOUNT);
    if (account.project_id && account.client_email && account.private_key) return account;
  } catch {
    /* falls through */
  }
  throw new Error('The SERVICE_ACCOUNT secret is missing or is not the key file from Firebase.');
}

/** A short-lived pass for Firestore and Cloud Messaging, made from the service account's key. Reused until it runs out. */
async function accessToken(account) {
  if (access.token && access.email === account.client_email && Date.now() < access.until) return access.token;
  const now = Math.floor(Date.now() / 1000);
  const uri = account.token_uri ?? 'https://oauth2.googleapis.com/token';
  const unsigned = `${encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${encode(
    JSON.stringify({
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore',
      aud: uri,
      iat: now,
      exp: now + 3600,
    }),
  )}`;
  const pem = account.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const key = await crypto.subtle.importKey('pkcs8', decode(pem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const response = await fetch(uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${unsigned}.${encode(signature)}`,
  });
  if (!response.ok) throw new Error(`Google did not accept the service account: ${response.status} ${await response.text()}`);
  const result = await response.json();
  access = { token: result.access_token, until: Date.now() + (result.expires_in - 120) * 1000, email: account.client_email };
  return access.token;
}

// ───────── Small helpers ─────────

function reply(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

/** A value as Firestore's REST API writes it ({ stringValue: … }, { mapValue: … }) → a plain JavaScript value. */
function plain(value) {
  if (!value || typeof value !== 'object') return null;
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('arrayValue' in value) return (value.arrayValue.values ?? []).map(plain);
  if ('mapValue' in value) return Object.fromEntries(Object.entries(value.mapValue.fields ?? {}).map(([key, inner]) => [key, plain(inner)]));
  return null;
}

/** base64 or base64url → bytes */
function decode(input) {
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

/** text or bytes → base64url */
function encode(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function text(bytes) {
  return new TextDecoder().decode(bytes);
}
