/**
 * WatchList — Web Push notification worker (Cloudflare Workers)
 *
 * Independent from cloud/sync-worker.js. Do not share the KV namespace.
 *
 * Responsibilities:
 *   A) HTTP API  — /subscribe, /unsubscribe, /update  (CORS enabled)
 *   B) SCHEDULED — every 15 min: poll AniList airing schedules, push notify
 *   C) WEB PUSH  — RFC 8291 (aes128gcm) + RFC 8292 (VAPID) via WebCrypto
 *
 * Runtime env:
 *   env.VAPID_PUBLIC_KEY   (var)    base64url 65-byte 0x04||X||Y P-256 point
 *   env.VAPID_SUBJECT      (var)    e.g. "mailto:you@example.com"
 *   env.VAPID_PRIVATE_KEY  (secret) base64url 32-byte P-256 scalar (JWK "d")
 *   env.SUBS               (KV)     subscription store, keys "sub:<sha256hex>"
 */

// ---------------------------------------------------------------------------
// base64url helpers
// ---------------------------------------------------------------------------

/** Uint8Array | ArrayBuffer -> base64url string (no padding). */
function b64urlEncode(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** base64url (or standard base64) string -> Uint8Array. */
function b64urlDecode(str) {
  let s = String(str).replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4;
  if (pad === 2) s += "==";
  else if (pad === 3) s += "=";
  else if (pad === 1) throw new Error("invalid base64url length");
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Concatenate a list of Uint8Arrays into one. */
function concatBytes(...arrays) {
  let total = 0;
  for (const a of arrays) total += a.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) {
    out.set(a, off);
    off += a.length;
  }
  return out;
}

const utf8 = (s) => new TextEncoder().encode(s);

/** SHA-256 hex digest of a string. */
async function sha256Hex(str) {
  const digest = await crypto.subtle.digest("SHA-256", utf8(str));
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, "0");
  return hex;
}

// ---------------------------------------------------------------------------
// HKDF (RFC 5869) via WebCrypto HMAC-SHA-256
// ---------------------------------------------------------------------------

async function hmacSha256(keyBytes, dataBytes) {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, dataBytes);
  return new Uint8Array(sig);
}

/**
 * HKDF: Extract-then-Expand. length must be <= 32 (single expand block),
 * which holds for all Web Push uses (PRK=32, CEK=16, NONCE=12).
 */
async function hkdf(salt, ikm, info, length) {
  const prk = await hmacSha256(salt, ikm); // HKDF-Extract
  const okm = await hmacSha256(prk, concatBytes(info, new Uint8Array([1]))); // HKDF-Expand, T(1)
  return okm.slice(0, length);
}

// ---------------------------------------------------------------------------
// VAPID public key -> JWK x/y
// ---------------------------------------------------------------------------

/** From base64url 65-byte 0x04||X||Y point, derive {x, y} base64url coords. */
function publicKeyToXY(vapidPublicKeyB64url) {
  const pub = b64urlDecode(vapidPublicKeyB64url);
  if (pub.length !== 65 || pub[0] !== 0x04) {
    throw new Error("VAPID_PUBLIC_KEY must be a 65-byte uncompressed P-256 point (0x04||X||Y)");
  }
  return {
    x: b64urlEncode(pub.slice(1, 33)),
    y: b64urlEncode(pub.slice(33, 65)),
  };
}

// ---------------------------------------------------------------------------
// VAPID JWT (ES256, RFC 8292)
// ---------------------------------------------------------------------------

async function makeVapidJwt(audience, env) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { typ: "JWT", alg: "ES256" };
  const payload = {
    aud: audience,
    exp: nowSec + 43200, // 12h
    sub: env.VAPID_SUBJECT,
  };

  const signingInput =
    b64urlEncode(utf8(JSON.stringify(header))) +
    "." +
    b64urlEncode(utf8(JSON.stringify(payload)));

  const { x, y } = publicKeyToXY(env.VAPID_PUBLIC_KEY);
  const jwk = {
    kty: "EC",
    crv: "P-256",
    d: env.VAPID_PRIVATE_KEY,
    x,
    y,
    ext: true,
  };

  const privKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );

  // WebCrypto ECDSA returns raw r||s (64 bytes) — exactly JOSE ES256 format.
  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    privKey,
    utf8(signingInput)
  );

  return signingInput + "." + b64urlEncode(sig);
}

// ---------------------------------------------------------------------------
// Web Push payload encryption (RFC 8291 aes128gcm) + send
// ---------------------------------------------------------------------------

/**
 * Encrypt + POST a Web Push message.
 * Returns the HTTP status code from the push service.
 */
async function sendPush(subscription, payloadObj, env) {
  const endpoint = subscription.endpoint;
  const audience = new URL(endpoint).origin; // scheme + host

  // --- VAPID auth header ---
  const jwt = await makeVapidJwt(audience, env);
  const authHeader = `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`;

  // --- keys/inputs ---
  const clientPub = b64urlDecode(subscription.keys.p256dh); // 65 bytes
  const authSecret = b64urlDecode(subscription.keys.auth); // 16 bytes
  if (clientPub.length !== 65 || clientPub[0] !== 0x04) {
    throw new Error("subscription.keys.p256dh is not a 65-byte P-256 point");
  }
  if (authSecret.length !== 16) {
    throw new Error("subscription.keys.auth must be 16 bytes");
  }

  // --- ephemeral ECDH keypair (application server key) ---
  const ephemeral = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );
  const ephemeralPubRaw = new Uint8Array(
    await crypto.subtle.exportKey("raw", ephemeral.publicKey)
  ); // 65 bytes

  // --- ECDH shared secret ---
  const clientPubKey = await crypto.subtle.importKey(
    "raw",
    clientPub,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: clientPubKey },
      ephemeral.privateKey,
      256
    )
  ); // 32 bytes

  // --- key derivation (RFC 8291 §3.3) ---
  // PRK_key: salt=auth, ikm=ecdhSecret, info="WebPush: info\0"||clientPub||ephemeralPub
  const keyInfo = concatBytes(
    utf8("WebPush: info\x00"),
    clientPub,
    ephemeralPubRaw
  );
  const prkKey = await hkdf(authSecret, ecdhSecret, keyInfo, 32);

  const salt16 = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(
    salt16,
    prkKey,
    utf8("Content-Encoding: aes128gcm\x00"),
    16
  );
  const nonce = await hkdf(
    salt16,
    prkKey,
    utf8("Content-Encoding: nonce\x00"),
    12
  );

  // --- plaintext = payload || 0x02 (record delimiter, single record, no pad) ---
  const payloadBytes = utf8(JSON.stringify(payloadObj));
  const plaintext = concatBytes(payloadBytes, new Uint8Array([0x02]));

  // --- AES-128-GCM encrypt (ciphertext includes 16-byte tag) ---
  const aesKey = await crypto.subtle.importKey(
    "raw",
    cek,
    { name: "AES-GCM" },
    false,
    ["encrypt"]
  );
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce, tagLength: 128 },
      aesKey,
      plaintext
    )
  );

  // --- aes128gcm content-coding header + body (RFC 8188 §2.1) ---
  // salt(16) || rs(uint32 BE) || idlen(uint8) || keyid(=ephemeralPub 65) || ciphertext
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096, false); // record size, big-endian
  const idlen = new Uint8Array([0x41]); // 65
  const body = concatBytes(salt16, rs, idlen, ephemeralPubRaw, ciphertext);

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      TTL: "86400",
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      Authorization: authHeader,
    },
    body,
  });

  return res.status;
}

// ---------------------------------------------------------------------------
// HTTP API
// ---------------------------------------------------------------------------

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

function subKey(endpoint) {
  return sha256Hex(endpoint).then((h) => "sub:" + h);
}

function isValidSubscription(sub) {
  return (
    sub &&
    typeof sub === "object" &&
    typeof sub.endpoint === "string" &&
    /^https:\/\//.test(sub.endpoint) &&
    sub.keys &&
    typeof sub.keys.p256dh === "string" &&
    typeof sub.keys.auth === "string"
  );
}

function normalizeAnimeIds(ids) {
  if (!Array.isArray(ids)) return null;
  const out = [];
  for (const v of ids) {
    const n = typeof v === "number" ? v : Number(v);
    if (Number.isInteger(n) && n > 0) out.push(n);
  }
  return [...new Set(out)];
}

async function handleSubscribe(body, env) {
  if (!isValidSubscription(body.subscription)) {
    return json({ ok: false, error: "invalid subscription" }, 400);
  }
  const animeIds = normalizeAnimeIds(body.animeIds);
  if (animeIds === null) {
    return json({ ok: false, error: "animeIds must be an array of numbers" }, 400);
  }
  const tz = typeof body.tz === "string" ? body.tz : null;
  const key = await subKey(body.subscription.endpoint);
  const record = {
    subscription: {
      endpoint: body.subscription.endpoint,
      keys: {
        p256dh: body.subscription.keys.p256dh,
        auth: body.subscription.keys.auth,
      },
    },
    animeIds,
    mangaIds: normalizeAnimeIds(body.mangaIds) || [],
    tz,
    notified: {},
    chapters: {},
  };
  await env.SUBS.put(key, JSON.stringify(record));
  return json({ ok: true });
}

async function handleUnsubscribe(body, env) {
  if (typeof body.endpoint !== "string" || !body.endpoint) {
    return json({ ok: false, error: "endpoint required" }, 400);
  }
  const key = await subKey(body.endpoint);
  await env.SUBS.delete(key);
  return json({ ok: true });
}

async function handleUpdate(body, env) {
  if (typeof body.endpoint !== "string" || !body.endpoint) {
    return json({ ok: false, error: "endpoint required" }, 400);
  }
  const animeIds = normalizeAnimeIds(body.animeIds);
  if (animeIds === null) {
    return json({ ok: false, error: "animeIds must be an array of numbers" }, 400);
  }
  const key = await subKey(body.endpoint);
  const raw = await env.SUBS.get(key);
  if (!raw) {
    return json({ ok: false, error: "subscription not found" }, 404);
  }
  const record = JSON.parse(raw);

  // Refuse an update that would gut the tracked list.
  //
  // The client sends whatever it holds at that instant and this replaces the
  // stored copy outright, so one call made before the list loaded — or while
  // the app was locked — wiped it. That happened: 99 shows and 3 manga became 1
  // and 0, and every episode and chapter alert stopped without a word.
  //
  // The client now guards against it, but clients update on their own schedule
  // and a stale cached build is exactly what caused it. Guarding here protects
  // every device immediately, including ones that will not see new code for
  // days.
  //
  // It matters doubly because the prune below drops chapter baselines for ids
  // no longer listed. A collapse therefore didn't just stop alerts, it erased
  // the record of which chapter each series was last at — and since a first
  // sighting is deliberately silent, the next real chapter would be swallowed
  // too.
  const mangaIdsRaw = normalizeAnimeIds(body.mangaIds);
  {
    const beforeN = (record.animeIds || []).length + (record.mangaIds || []).length;
    const afterN = animeIds.length + (mangaIdsRaw !== null ? mangaIdsRaw.length : (record.mangaIds || []).length);
    if (beforeN >= 10 && afterN < beforeN * 0.4) {
      // ok:true, not an error — an old client would just retry an error forever,
      // and there is nothing for it to fix. The stored list simply stands.
      return json({ ok: true, ignored: "collapse", kept: beforeN, sent: afterN });
    }
  }

  record.animeIds = animeIds;
  // Manga rides alongside. Anime has an airing schedule; manga has only a
  // chapter COUNT, so tracking here means noticing when that count goes up.
  const mangaIds = mangaIdsRaw;
  if (mangaIds !== null) {
    record.mangaIds = mangaIds;
    if (record.chapters && typeof record.chapters === "object") {
      const keep = {};
      for (const id of mangaIds) if (record.chapters[id] !== undefined) keep[id] = record.chapters[id];
      record.chapters = keep;
    } else record.chapters = {};
  }
  // Drop notified entries for ids no longer tracked (keeps map tidy).
  if (record.notified && typeof record.notified === "object") {
    const keep = {};
    for (const id of animeIds) {
      if (record.notified[id] !== undefined) keep[id] = record.notified[id];
    }
    record.notified = keep;
  } else {
    record.notified = {};
  }
  await env.SUBS.put(key, JSON.stringify(record));
  return json({ ok: true });
}

async function handleFetch(request, env) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);

  if (request.method !== "POST") {
    return json({ ok: false, error: "method not allowed" }, 405);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "invalid JSON body" }, 400);
  }
  if (!body || typeof body !== "object") {
    return json({ ok: false, error: "invalid body" }, 400);
  }

  switch (url.pathname) {
    case "/subscribe":
      return handleSubscribe(body, env);
    case "/unsubscribe":
      return handleUnsubscribe(body, env);
    case "/update":
      return handleUpdate(body, env);
    case "/test":
      return handleTest(body, env);
    case "/broadcast":
      return handleBroadcast(body, env);
    case "/join":
      return handleJoin(body, env);
    case "/status":
      return handleStatus(body, env);
    case "/members":
      return handleMembers(body, env);
    case "/manga-tracked":
      return handleMangaTracked(body, env);
    case "/chapters":
      return handleChapters(body, env);
    case "/mu-list":
      return handleMuList(body, env);
    case "/mu-pin":
      return handleMuPin(body, env);
    case "/titles-set":
      return handleTitlesSet(body, env);
    case "/fun-set":
      return handleFunSet(body, env);
    case "/fun-hit":
      return handleFunHit(body, env);
    case "/setup-set":
      return handleSetupSet(body, env);
    case "/rename":
      return handleRename(body, env);
    case "/approve":
      return handleDecide(body, env, "approved");
    case "/deny":
      return handleDecide(body, env, "denied");
    case "/invite":
      return handleInvite(body, env);
    case "/kit-new":
      return handleKitNew(body, env);
    case "/kit-peek":
      return handleKitPeek(body, env);
    case "/kit-claim":
      return handleKitClaim(body, env);
    case "/kit-list":
      return handleKitList(body, env);
    case "/kit-revoke":
      return handleKitRevoke(body, env);
    case "/ai":
      return handleAiProxy(body, env);
    case "/ai-budget":
      return handleAiBudget(body, env);
    case "/forget":
      return handleForget(body, env);
    case "/admin-register":
      return handleAdminRegister(body, env);
    case "/cap":
      return handleSetCap(body, env);
    case "/message":
      return handleMessageGet(body, env);
    case "/message-set":
      return handleMessageSet(body, env);
    case "/sources":
      return handleSourcesGet(env);
    case "/sources-set":
      return handleSourcesSet(body, env);
    default:
      return json({ ok: false, error: "not found" }, 404);
  }
}

/**
 * Send a push to one subscription on demand.
 *
 * Without this, the only proof notifications work is waiting for an episode to
 * air — which, for a list of mostly finished shows, can be weeks. Silence then
 * reads as "broken" when it usually means "nothing aired". This makes the whole
 * chain (VAPID signing → Apple/Google push service → service worker) verifiable
 * in two seconds.
 */
async function handleTest(body, env) {
  if (typeof body.endpoint !== "string" || !body.endpoint) {
    return json({ ok: false, error: "endpoint required" }, 400);
  }
  const key = await subKey(body.endpoint);
  const raw = await env.SUBS.get(key);
  if (!raw) {
    return json({ ok: false, error: "subscription not found" }, 404);
  }
  const record = JSON.parse(raw);

  let status;
  try {
    status = await sendPush(
      record.subscription,
      {
        title: "WatchList",
        body: "Notifications are working — new episodes and chapters both land here.",
        url: "/",
        tag: "watchlist-test",
      },
      env,
    );
  } catch (e) {
    return json({ ok: false, error: "push failed: " + (e && e.message) }, 502);
  }

  // The push service is the authority on whether an endpoint is still alive;
  // a dead one should clean itself up here rather than linger in KV forever.
  if (status === 404 || status === 410) {
    await env.SUBS.delete(key);
    return json({ ok: false, error: "subscription expired", status }, 410);
  }
  if (status < 200 || status >= 300) {
    return json({ ok: false, error: "push rejected", status }, 502);
  }
  return json({ ok: true, tracking: (record.animeIds || []).length });
}

/**
 * Broadcast one push to EVERY subscriber — used to announce a new app version.
 *
 * Guarded by a shared secret (env.ADMIN_TOKEN): without it, anyone who found the
 * URL could push a banner to every user. Send it as `token` in the body; a
 * missing or wrong token is a 401, and if the secret isn't configured at all the
 * endpoint stays disabled rather than open.
 *
 * Reaches everyone who ENABLED notifications — a real system notification even
 * when the app is closed. Users who never turned notifications on can't receive
 * a push (there's no subscription); they still get the in-app "What's new" sheet
 * on next open. That split is a web-push fact, not a choice.
 */
async function handleBroadcast(body, env) {
  if (!env.ADMIN_TOKEN) {
    return json({ ok: false, error: "broadcast disabled (no ADMIN_TOKEN set)" }, 503);
  }
  if (body.token !== env.ADMIN_TOKEN) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }
  const title = typeof body.title === "string" && body.title ? body.title : "WatchList";
  const bodyText = typeof body.body === "string" ? body.body : "";
  if (!bodyText) {
    return json({ ok: false, error: "body text required" }, 400);
  }
  const tag = typeof body.tag === "string" && body.tag ? body.tag : "watchlist-update";
  const url = typeof body.url === "string" && body.url ? body.url : "/";

  const subs = await loadAllSubs(env);
  let sent = 0, dead = 0, failed = 0;
  // Small batches with a pause — the same courtesy the scheduled sender shows the
  // push services, so a broadcast to many users doesn't hammer them.
  for (const batch of chunk(subs, 50)) {
    for (const { key, record } of batch) {
      let status;
      try {
        status = await sendPush(record.subscription, { title, body: bodyText, url, tag }, env);
      } catch (e) {
        failed++;
        continue;
      }
      if (status === 404 || status === 410) {
        await env.SUBS.delete(key);
        dead++;
      } else if (status >= 200 && status < 300) {
        sent++;
      } else {
        failed++;
      }
    }
    await sleep(200);
  }
  return json({ ok: true, sent, dead, failed, total: subs.length });
}

// ---------------------------------------------------------------------------
// MEMBERSHIP — invite-only network with admin approval
// ---------------------------------------------------------------------------
//
// The public page opens for anyone (a static site can't stop that), but the
// NETWORK — cloud sync, notifications, friends, admin messages — is gated to
// devices the admin approves. Manual approval is the point: it's the bot filter
// and it caps the network at real people you recognise.
//
// KV (in SUBS), all with distinct prefixes so they never collide with "sub:":
//   dev:<deviceId>   {id,status:'pending'|'approved'|'denied',name,invite,joinedAt,decidedAt}
//   inv:<code>       {code,mode:'request'|'auto',uses,maxUses,createdAt}
//   admin:endpoint   the admin's push endpoint, so joins can ping just them
//
// deviceId is a client-generated opaque token. It isn't a secret — approval is
// the gate, not the id — so trusting it as a KV key is fine here.

const DEFAULT_CAP = 50;
// The cap lives in KV so the admin can raise/lower it from the control center
// without a redeploy. Absent/invalid → the default.
async function getCap(env) {
  const raw = await env.SUBS.get("cfg:cap");
  const n = parseInt(raw, 10);
  return n > 0 ? n : DEFAULT_CAP;
}
const devKey = (id) => "dev:" + String(id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);

async function countApproved(env) {
  let cursor, n = 0;
  do {
    const page = await env.SUBS.list({ prefix: "dev:", cursor });
    for (const k of page.keys) {
      const raw = await env.SUBS.get(k.name);
      if (raw) { try { if (JSON.parse(raw).status === "approved") n++; } catch {} }
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return n;
}

// A device announces itself. New devices land 'pending' (or 'approved' if they
// carried a valid auto-invite), and the admin is pinged once about a new request.
// Let the admin label a device. Names are optional and often absent — someone
// grandfathered in never typed one — so the roster needs a way to say "this is
// Faiz" without waiting on the user. An alias set here wins over any name they
// send later, so it never gets clobbered.
async function handleRename(body, env) {
  if (!adminOK(body, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const id = String(body.deviceId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  if (!id) return json({ ok: false, error: "deviceId required" }, 400);
  const key = devKey(id);
  const raw = await env.SUBS.get(key);
  if (!raw) return json({ ok: false, error: "not found" }, 404);
  const rec = JSON.parse(raw);
  const alias = String(body.alias || "").slice(0, 40).trim();
  if (alias) rec.alias = alias; else delete rec.alias;
  await env.SUBS.put(key, JSON.stringify(rec));
  return json({ ok: true, alias: rec.alias || "" });
}
// A device id lives in localStorage, and iOS throws a home-screen app's
// localStorage away — on eviction, after a stretch of not opening it, when
// storage is cleared. The app then generates a fresh id, the server sees someone
// it has never met, and the admin gets ANOTHER "wants in" for a person who has
// been a member for weeks. That is where a roster of fourteen anonymous rows
// comes from, not from people opening the app.
//
// The SYNC code only — deliberately not the friend code.
//
// These were treated as "the same kind of secret". They are not. The sync code is
// private: it is the whole identity system, never shown to anyone else. The
// FRIEND code is published on purpose — there is a copy button for it, you hand
// it to people so they can add you, and rec_send addresses recommendations to it.
//
// Accepting it here made a shared identifier an authentication secret: anyone
// holding your friend code could send it to /join and take your membership
// record onto their device. The line below deletes the previous row, so the real
// owner's device would lose its record and be dropped back to the invite gate by
// someone who only ever had the code you gave them on purpose.
//
// Rejoining by sync code still works, which is the path that was actually
// intended — that code is private, and losing it already means losing the list.
const idxKey = (v) => "idn:" + String(v).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
async function adoptByIdentity(id, body, env) {
  const ids = [body.sync].filter(v => typeof v === "string" && v.length >= 10);
  for (const v of ids) {
    const prevId = await env.SUBS.get(idxKey(v));
    if (!prevId || prevId === id) continue;
    const raw = await env.SUBS.get(devKey(prevId));
    if (!raw) continue;
    const rec = JSON.parse(raw);
    rec.id = id;
    rec.rejoinedAt = Date.now();
    rec.devices = Math.min(50, (rec.devices || 1) + 1);   // how many times this person has been re-issued an id
    await env.SUBS.put(devKey(id), JSON.stringify(rec));
    // The old row STAYS. Deleting it kept the roster tidy and signed people out:
    // one person with a phone and a laptop shares one sync code, so each device
    // that opened the app stole the record from the other and left it with
    // nothing — back to the invite gate, over and over. That is the "it keeps
    // signing me out" nobody could explain.
    //
    // A duplicate row costs a line in a list of fourteen. Being locked out of
    // your own account costs the account. Tidiness is not worth that trade.
    for (const v2 of ids) await env.SUBS.put(idxKey(v2), id);
    return rec;
  }
  return null;
}
// Friend codes are alphanumeric and self-minted by the client; anything else is
// not one and is not stored.
function fcodeOf(body) {
  const v = String((body && body.fcode) || "");
  return /^[A-Za-z0-9]{10,64}$/.test(v) ? v : "";
}
// Same cloud key means the same account — that is what the key IS. But the code
// itself restores a whole library, and /members hands its answer to a browser,
// so the code must not travel with it. A hash groups exactly as well and carries
// nothing: it cannot be turned back into a key, and two devices only collide if
// they really are signed into the same account.
async function syncAccountHash(sync) {
  if (typeof sync !== "string" || sync.length < 10) return "";
  return (await sha256Hex("wl-acct:" + sync)).slice(0, 16);
}
async function rememberIdentity(id, body, env) {
  // Only the sync code is indexed, for the same reason it is the only one
  // accepted above — indexing the friend code would keep the door standing even
  // with the lock removed.
  //
  // Read before writing. Devices now check in once a day so this index actually
  // gets written (it never used to be, which is what broke rejoining by key),
  // and an unconditional put would turn every check-in into one of the thousand
  // KV writes a day the whole account shares. The value is a device id that
  // changes almost never, so almost every check-in costs a read instead.
  for (const v of [body.sync]) {
    if (typeof v !== "string" || v.length < 10) continue;
    const k = idxKey(v);
    const cur = await env.SUBS.get(k);
    if (cur !== id) await env.SUBS.put(k, id);
  }
}
async function handleJoin(body, env) {
  const id = String(body.deviceId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  if (!id) return json({ ok: false, error: "deviceId required" }, 400);
  const key = devKey(id);
  const existing = await env.SUBS.get(key);
  if (!existing) {
    const adopted = await adoptByIdentity(id, body, env);
    if (adopted) return json({ ok: true, status: adopted.status, name: adopted.alias || adopted.name || "", rejoined: true });
  }
  if (existing) {
    // Already known — report status, don't re-notify. But do fill in a name if we
    // never got one: grandfathered devices register as "(existing)", which is why
    // the roster was a list of placeholders. A real name arriving later should
    // land, while a name the admin set by hand is never overwritten.
    const rec = JSON.parse(existing);
    const incoming = String(body.name || "").slice(0, 40).trim();
    const placeholder = !rec.name || rec.name === "(existing)";
    let dirty = false;
    if (incoming && placeholder && !rec.alias) { rec.name = incoming; dirty = true; }
    // Everyone who joined before this existed has no friend code on file. They
    // pick one up the next time their app checks in, rather than having to
    // rejoin.
    const fc = fcodeOf(body);
    if (fc && rec.fcode !== fc) { rec.fcode = fc; dirty = true; }
    // Backfills itself: every device picks this up on its next daily check-in,
    // so the roster stops double-counting people without anyone doing anything.
    const acct = await syncAccountHash(body.sync);
    if (acct && rec.acct !== acct) { rec.acct = acct; dirty = true; }
    if (dirty) await env.SUBS.put(key, JSON.stringify(rec));
    await rememberIdentity(id, body, env);
    return json({ ok: true, status: rec.status, name: rec.alias || rec.name || "" });
  }

  // A PROBE is the app asking "where do I stand?" on launch, before the person
  // has seen the join screen. It must never create anything: registering here is
  // what filled the roster with nameless pending rows and pushed the admin a
  // request for someone who had not asked for anything yet. Unknown device +
  // probe = say so and write nothing.
  if (body.probe) return json({ ok: true, status: "unknown", probe: true });

  // A name is required to CREATE a record, and the server is where that has to
  // be enforced. The join form already refuses a blank name, but a client
  // running an older cached bundle doesn't — which is exactly how three
  // nameless rows appeared on Jul 31 - Aug 1, after the form was fixed. An
  // unnamed row is one the admin has to guess at later, and guessing is the
  // thing this is meant to stop. Stale clients self-heal on next open (the
  // service worker is network-first), so this rejects rather than accommodates.
  const nm = String(body.name || "").trim().slice(0, 40);
  if (nm.length < 2) return json({ ok: false, error: "name required" }, 400);
  // "(existing)" is what grandfathered devices were filed under before a name was
  // required. It is a placeholder that LOOKS like a name, which is worse than a
  // blank: the roster shows it, the admin reads it as something someone typed,
  // and nobody ever taps it to fix it. No new record may carry one.
  if (/^\(|^(guest|unknown|someone)$/i.test(nm)) return json({ ok: false, error: "real name required" }, 400);

  // Optional invite: an 'auto' code approves on the spot (still counts toward the
  // cap); a 'request' code just tags where they came from.
  let status = "pending", inviteCode = "";
  if (body.invite) {
    const iraw = await env.SUBS.get("inv:" + String(body.invite).slice(0, 40));
    if (iraw) {
      const inv = JSON.parse(iraw);
      inviteCode = inv.code;
      if (inv.maxUses && inv.uses >= inv.maxUses) {
        // used up — falls through as a plain pending request
      } else {
        inv.uses = (inv.uses || 0) + 1;
        await env.SUBS.put("inv:" + inv.code, JSON.stringify(inv));
        if (inv.mode === "auto" && (await countApproved(env)) < (await getCap(env))) status = "approved";
      }
    }
  }

  // The friend code the app already sends on every join, kept on the record so the
  // admin roster can offer "add friend" instead of the owner reading a code out
  // over Messages and talking somebody through pasting it.
  //
  // Kept, NOT indexed. rememberIdentity deliberately indexes only the sync code,
  // because an index is a way IN — a device that presents a matching value gets
  // adopted. This is the opposite direction: a value the admin reads back out.
  const rec = {
    id, status,
    name: nm,
    source: String(body.source || "").slice(0, 40),   // how they heard about it
    invite: inviteCode,
    fcode: fcodeOf(body),
    acct: await syncAccountHash(body.sync),
    joinedAt: Date.now(),
  };
  await env.SUBS.put(key, JSON.stringify(rec));
  await rememberIdentity(id, body, env);

  // Tell the admin about EVERY new person. It only fired for pending before, so
  // anyone arriving through an auto-approve invite joined invisibly — the admin
  // had no idea their app had gained a user.
  try {
    const aep = await env.SUBS.get("admin:endpoint");
    if (aep) {
      const asub = JSON.parse(aep);
      const who = rec.name || "Someone";
      const heard = rec.source ? " (heard: " + rec.source + ")" : "";
      const payload = status === "pending"
        ? { title: "Someone wants in", body: who + " requested access" + heard + ". Approve them in Admin.", url: "/?admin=members", tag: "wl-join-" + id }
        : { title: "New member", body: who + " joined with an invite" + heard + ".", url: "/?admin=members", tag: "wl-join-" + id };
      await sendPush(asub, payload, env);
    }
  } catch {}
  return json({ ok: true, status });
}

// Client polls this to know whether the network is open to it yet.
// Presence rides on the poll the app already makes — no extra request, and no
// extra endpoint. The write is coalesced to once every PRESENCE_EVERY_MS because
// KV on the free plan allows 1,000 writes a day account-wide, and an app left
// open in a tab polls 720 times a day on its own.
const PRESENCE_EVERY_MS = 5 * 60000;

async function handleStatus(body, env) {
  const raw = await env.SUBS.get(devKey(body.deviceId));
  if (!raw) return json({ ok: true, status: "unknown" });
  const rec = JSON.parse(raw);
  let dirty = false;
  if (rec.status === "approved" && Date.now() - (rec.lastSeen || 0) > PRESENCE_EVERY_MS) {
    rec.lastSeen = Date.now();
    dirty = true;
  }
  // The old "mess with" redirect is gone. Any record still carrying one is
  // cleaned up the first time that device checks in, so nothing lingers.
  if (rec.prank || rec.pranked) { delete rec.prank; delete rec.pranked; dirty = true; }
  // Renamed titles ride along the same poll. Passive, so no trigger count — just
  // a clock, and the admin can put the real names back at any time.
  // A staged setup rides the same poll renamed titles do. It is handed over as
  // many times as the device asks; the device decides whether it has already
  // applied this one, because only the device knows that.
  const setup = rec.setup || null;
  let titles = null;
  if (rec.titles) {
    if (rec.titles.until && Date.now() > rec.titles.until) { delete rec.titles; dirty = true; }
    else titles = rec.titles;
  }
  // "Fun": an admin-armed redirect. Self-limiting on a clock AND a hit count.
  let fun = null;
  if (rec.fun) {
    const f = rec.fun;
    if ((f.until && Date.now() > f.until) || (f.maxHits && (f.hits || 0) >= f.maxHits)) { delete rec.fun; dirty = true; }
    else fun = f;
  }
  if (dirty) await env.SUBS.put(devKey(body.deviceId), JSON.stringify(rec));
  return json({ ok: true, status: rec.status, titles, setup, fun });
}

// Public: how many chapters a series has, so the app can draw a chapter list.
// Same MangaUpdates lookup the alerts use and the same permanent cache, so this
// is nearly always a single KV read — the app asks once per series and the
// answer is shared by everyone.
async function handleChapters(body, env) {
  const aniId = Math.max(0, parseInt(body.aniId, 10) || 0);
  const title = String(body.title || "").slice(0, 160);
  if (!aniId && !title) return json({ ok: false, error: "aniId or title required" }, 400);
  const feed = await chapterFeed();
  let rec = aniId ? feed[String(aniId)] : null;
  // Fall back to the name. An AniList id only lands after a cover pass resolves
  // it, and a series the app hasn't resolved yet would otherwise show nothing
  // even though the count is sitting right here. The feed keeps every name each
  // series is known by, so the title alone is enough to find it.
  if (!rec && title) {
    const flat = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const want = flat(title);
    if (want.length >= 4) {
      for (const v of Object.values(feed)) {
        const names = [...(v.names || []), v.title].filter(Boolean);
        if (names.some((n) => {
          const f = flat(n);
          return f && (f === want || (f.length >= 6 && want.length >= 6 && (f.includes(want) || want.includes(f))));
        })) { rec = v; break; }
      }
    }
  }
  return json({ ok: true, latest: Math.max((rec && rec.chapter) || 0, (rec && rec.readChapter) || 0), title: (rec && rec.title) || "", type: (rec && rec.type) || "" });
}

// The Action asks for this: every series anyone is tracking, with the names to
// search MangaUpdates by. Admin-gated — it's a list of what the group reads.
async function handleMangaTracked(body, env) {
  if (!adminOK(body, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const subs = await loadAllSubs(env);
  const idSet = new Set();
  for (const { record } of subs) for (const id of record.mangaIds || []) idSet.add(id);
  const ids = [...idSet].slice(0, 300);
  if (!ids.length) return json({ ok: true, series: [] });
  const titles = await anilistMangaTitles(ids);
  return json({
    ok: true,
    series: ids.map((id) => ({ aniId: id, names: (titles.get(id) || {}).names || [] })),
  });
}

// Admin: what each tracked series resolved to, straight from the published feed.
async function handleMuList(body, env) {
  if (!adminOK(body, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const subs = await loadAllSubs(env);
  const idSet = new Set();
  for (const { record } of subs) for (const id of record.mangaIds || []) idSet.add(id);
  const ids = [...idSet].slice(0, 200);
  if (!ids.length) return json({ ok: true, series: [] });
  const feed = await chapterFeed();
  const titles = await anilistMangaTitles(ids);
  return json({
    ok: true,
    series: ids.map((id) => {
      const t = titles.get(id) || {};
      const f = feed[String(id)] || {};
      return {
        aniId: id,
        title: (t.names && t.names[0]) || "",
        country: t.country || "",
        muId: f.muId || null,
        muTitle: f.title || "",
        muType: f.type || "",
        chapter: f.chapter || null,
        matched: !!f.muId,
        unresolved: !!f && f.muId === null,
      };
    }),
  });
}

// Admin: rename the titles one device sees. `all` renames every title; `map`
// renames specific ones by AniList id. Cosmetic only — the device keeps the real
// names for storage, sync and watch links, so nothing it saves is corrupted.
// Stage a device's SETTINGS before anybody has opened the app on it.
//
// Somebody invited to this list arrives at a blank app and has to be told which
// sources to turn on before it is useful to them. The admin already knows the
// answer, so they can leave it waiting: the next time that device checks in it
// picks the settings up and applies them once.
//
// Settings only, and only from a fixed list of keys. This endpoint can never
// write somebody's LIST, and a device that has already been set up this way
// ignores a repeat of the same stamp — being handed a configuration once is
// help, being handed it on every poll is the admin overruling you forever.
const SETUP_KEYS = [
  "wl_sources", "wl_src_pref", "wl_src_hidden", "wl_my_services",
  "animetheme", "retro_on", "retro_bits", "wl_kind",
];
async function handleSetupSet(body, env) {
  if (!adminOK(body, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const key = devKey(body.deviceId);
  const raw = await env.SUBS.get(key);
  if (!raw) return json({ ok: false, error: "not found" }, 404);
  const rec = JSON.parse(raw);
  if (body.clear) {
    delete rec.setup;
    await env.SUBS.put(key, JSON.stringify(rec));
    return json({ ok: true, cleared: true });
  }
  const keys = {};
  if (body.keys && typeof body.keys === "object") {
    for (const k of Object.keys(body.keys)) {
      if (SETUP_KEYS.indexOf(k) < 0) continue;            // not on the list, not written
      const v = body.keys[k];
      if (typeof v !== "string") continue;
      keys[k] = v.slice(0, 4000);
    }
  }
  if (!Object.keys(keys).length) return json({ ok: false, error: "nothing to set up" }, 400);
  rec.setup = { at: Date.now(), keys };
  await env.SUBS.put(key, JSON.stringify(rec));
  return json({ ok: true, staged: Object.keys(keys).length });
}
async function handleTitlesSet(body, env) {
  if (!adminOK(body, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const key = devKey(body.deviceId);
  const raw = await env.SUBS.get(key);
  if (!raw) return json({ ok: false, error: "not found" }, 404);
  const rec = JSON.parse(raw);
  if (body.clear) {
    delete rec.titles;
    await env.SUBS.put(key, JSON.stringify(rec));
    return json({ ok: true, cleared: true });
  }
  const all = String(body.all || "").slice(0, 120);
  const map = {};
  if (body.map && typeof body.map === "object") {
    for (const k of Object.keys(body.map).slice(0, 200)) {
      const v = String(body.map[k] || "").slice(0, 120);
      if (v) map[String(k).slice(0, 24)] = v;
    }
  }
  if (!all && !Object.keys(map).length) return json({ ok: false, error: "nothing to rename" }, 400);
  const mins = Math.max(1, Math.min(720, parseInt(body.minutes, 10) || 720));
  const prev = (rec.titles && rec.titles.map) || {};
  rec.titles = { all, map: { ...prev, ...map }, until: Date.now() + mins * 60000 };
  await env.SUBS.put(key, JSON.stringify(rec));
  return json({ ok: true, titles: rec.titles });
}

// Fun: whatever this person presses opens a show + episode the admin chose.
// Limits are the point: a clock (12h ceiling) and a hit count, instant Stop.
async function handleFunHit(body, env) {
  const key = devKey(body.deviceId);
  const raw = await env.SUBS.get(key);
  if (!raw) return json({ ok: true });
  const rec = JSON.parse(raw);
  if (rec.fun) { rec.fun.hits = (rec.fun.hits || 0) + 1; await env.SUBS.put(key, JSON.stringify(rec)); }
  return json({ ok: true, hits: (rec.fun && rec.fun.hits) || 0 });
}
async function handleFunSet(body, env) {
  if (!adminOK(body, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const key = devKey(body.deviceId);
  const raw = await env.SUBS.get(key);
  if (!raw) return json({ ok: false, error: "not found" }, 404);
  const rec = JSON.parse(raw);
  if (body.clear) { delete rec.fun; await env.SUBS.put(key, JSON.stringify(rec)); return json({ ok: true, cleared: true }); }
  const title = String(body.title || "").trim().slice(0, 160);
  if (!title) return json({ ok: false, error: "title required" }, 400);
  const mins = Math.max(1, Math.min(720, parseInt(body.minutes, 10) || 60));
  rec.fun = {
    title,
    ep: Math.max(1, Math.min(9999, parseInt(body.ep, 10) || 1)),
    until: Date.now() + mins * 60000,
    maxHits: Math.max(1, Math.min(50, parseInt(body.maxHits, 10) || 10)),
    hits: 0,
  };
  await env.SUBS.put(key, JSON.stringify(rec));
  return json({ ok: true, fun: rec.fun });
}

// --- admin-only below (all guarded by ADMIN_TOKEN) ---

function adminOK(body, env) { return env.ADMIN_TOKEN && body.token === env.ADMIN_TOKEN; }

// The admin's own device registers its push endpoint here, so join requests can
// notify just them rather than broadcasting.
async function handleAdminRegister(body, env) {
  if (!adminOK(body, env)) return json({ ok: false, error: "unauthorized" }, 401);
  if (!body.subscription || !body.subscription.endpoint) return json({ ok: false, error: "subscription required" }, 400);
  await env.SUBS.put("admin:endpoint", JSON.stringify(body.subscription));
  return json({ ok: true });
}

// Admin: delete a device record outright. There was no way to remove one, so a
// roster that filled up with re-registrations could only grow.
async function handleForget(body, env) {
  if (!adminOK(body, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const id = String(body.deviceId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  if (!id) return json({ ok: false, error: "deviceId required" }, 400);
  await env.SUBS.delete(devKey(id));
  return json({ ok: true, forgotten: id });
}

async function handleMembers(body, env) {
  if (!adminOK(body, env)) return json({ ok: false, error: "unauthorized" }, 401);
  let cursor; const devs = [];
  do {
    const page = await env.SUBS.list({ prefix: "dev:", cursor });
    for (const k of page.keys) {
      const raw = await env.SUBS.get(k.name);
      if (raw) { try { devs.push(JSON.parse(raw)); } catch {} }
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  devs.sort((a, b) => (b.joinedAt || 0) - (a.joinedAt || 0));
  const approved = devs.filter((d) => d.status === "approved").length;
  return json({ ok: true, devices: devs, approved, cap: await getCap(env) });
}

async function handleDecide(body, env, status) {
  if (!adminOK(body, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const id = String(body.deviceId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  if (!id) return json({ ok: false, error: "deviceId required" }, 400);
  const key = devKey(id);
  const raw = await env.SUBS.get(key);
  const cap = await getCap(env);
  // An admin approving an id the roster has never seen is the owner unlocking a
  // FRESH device: cookies cleared, new id, and no /join yet because the launch
  // probe deliberately writes nothing. Refusing that as "device not found" is
  // what made the unlock button fail on exactly the device it exists for, and
  // the client reported it as a bad token. Approving an unknown id creates the
  // row; denying one still has nothing to deny.
  if (!raw) {
    if (status !== "approved") return json({ ok: false, error: "device not found" }, 404);
    if ((await countApproved(env)) >= cap) {
      return json({ ok: false, error: "at capacity (" + cap + ")" }, 409);
    }
    const nm = String(body.name || "").trim().slice(0, 40) || "Admin device";
    const rec = { id, status: "approved", name: nm, invite: "", joinedAt: Date.now(), decidedAt: Date.now() };
    await env.SUBS.put(key, JSON.stringify(rec));
    await rememberIdentity(id, body, env);
    return json({ ok: true, status: "approved", created: true });
  }
  if (status === "approved" && (await countApproved(env)) >= cap) {
    return json({ ok: false, error: "at capacity (" + cap + ")" }, 409);
  }
  const rec = JSON.parse(raw);
  rec.status = status; rec.decidedAt = Date.now();
  await env.SUBS.put(key, JSON.stringify(rec));
  return json({ ok: true, status });
}

async function handleInvite(body, env) {
  if (!adminOK(body, env)) return json({ ok: false, error: "unauthorized" }, 401);
  // Short readable code; 'request' (default) sends a request you approve, 'auto'
  // approves on use (for people you trust to share it).
  const code = (Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 6)).toUpperCase();
  const inv = {
    code,
    mode: body.mode === "auto" ? "auto" : "request",
    uses: 0,
    maxUses: Number(body.maxUses) || 0, // 0 = unlimited
    createdAt: Date.now(),
  };
  await env.SUBS.put("inv:" + code, JSON.stringify(inv));
  return json({ ok: true, code, mode: inv.mode });
}

// ---------------------------------------------------------------------------
// SETUP KITS — a link that arrives already configured
// ---------------------------------------------------------------------------
// Handing someone this app used to mean a call: let them in, read them a code,
// talk them through the theme, the sources, notifications, the AI key. Every
// step is one the person inviting them already knows the answer to, which is
// the definition of work that should not be happening on a call.
//
// A kit is that answer set, stored once and claimed once. It carries no
// secrets of the sender's: not their sync code (their list is theirs), and not
// their AI key — see handleAiProxy for why that one is a server matter.
//
// SINGLE USE, BOUND ON FIRST CLAIM. A link cannot know who will open it, and
// pretending otherwise would be a lie told in a UI. So the first device to
// claim one takes it, the kit records that device, and every other device is
// refused. The claiming device may re-claim as many times as it likes — the
// same person reopening the link, or finishing a reinstall, is not an attack.
const KIT_RE = /^[a-z0-9]{8,24}$/;
const kitKey = id => "kit:" + id;
// Device ids arrive the same way everywhere in here: sanitised on the way in,
// never trusted as sent. Kits and the AI proxy accept `dev` as well as
// `deviceId` because the client calls them from code that already had it under
// the shorter name.
const devIdOf = b => String(b.deviceId || b.dev || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);

async function handleKitNew(body, env) {
  if (!adminOK(body, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const payload = body.payload && typeof body.payload === "object" ? body.payload : null;
  if (!payload) return json({ ok: false, error: "nothing to set up" }, 400);
  const enc = JSON.stringify(payload);
  // A kit is a handful of settings. Anything this size is a list, and a list
  // belongs to its owner, not in an invite.
  if (enc.length > 100_000) return json({ ok: false, error: "kit too big" }, 413);
  const id = (Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6)).replace(/[^a-z0-9]/g, "").slice(0, 14);
  if (!KIT_RE.test(id)) return json({ ok: false, error: "could not mint an id" }, 500);
  const days = Math.max(1, Math.min(365, Number(body.days) || 30));
  const rec = {
    id,
    label: String(body.label || "").slice(0, 60),
    payload,
    aiCap: Math.max(0, Math.min(100000, Number(body.aiCap) || 0)),
    createdAt: Date.now(),
    expiresAt: Date.now() + days * 86400000,
    claimedBy: "",
    claimedAt: 0,
  };
  // expirationTtl lets the store forget a kit nobody used, so an unclaimed link
  // is not a thing that works forever because everyone forgot about it.
  await env.SUBS.put(kitKey(id), JSON.stringify(rec), { expirationTtl: days * 86400 });
  return json({ ok: true, id, label: rec.label, expiresAt: rec.expiresAt });
}

// Public, and deliberately says nothing about what is inside. Enough to draw an
// honest welcome screen before anyone commits to claiming.
async function handleKitPeek(body, env) {
  const id = String(body.id || "");
  if (!KIT_RE.test(id)) return json({ ok: false, error: "no such invite" }, 404);
  const raw = await env.SUBS.get(kitKey(id));
  if (!raw) return json({ ok: false, error: "no such invite" }, 404);
  const k = JSON.parse(raw);
  const dev = String(body.dev || "");
  const mine = !!k.claimedBy && k.claimedBy === dev;
  return json({
    ok: true, label: k.label, from: k.payload && k.payload.fromName ? String(k.payload.fromName) : "",
    used: !!k.claimedBy && !mine, mine,
    expired: Date.now() > k.expiresAt,
  });
}

async function handleKitClaim(body, env) {
  const id = String(body.id || "");
  if (!KIT_RE.test(id)) return json({ ok: false, error: "no such invite" }, 404);
  const dev = devIdOf(body);
  if (!dev) return json({ ok: false, error: "no device id" }, 400);
  const raw = await env.SUBS.get(kitKey(id));
  if (!raw) return json({ ok: false, error: "no such invite" }, 404);
  const k = JSON.parse(raw);
  if (Date.now() > k.expiresAt) return json({ ok: false, error: "expired" }, 410);
  if (k.claimedBy && k.claimedBy !== dev) return json({ ok: false, error: "used" }, 409);

  if (!k.claimedBy) {
    k.claimedBy = dev;
    k.claimedAt = Date.now();
    const left = Math.max(1, Math.ceil((k.expiresAt - Date.now()) / 1000));
    await env.SUBS.put(kitKey(id), JSON.stringify(k), { expirationTtl: left });
    // The budget is written once, at claim, and belongs to the DEVICE rather
    // than the kit — a kit is spent, a person keeps using the app.
    if (k.aiCap > 0) await env.SUBS.put("aib:" + dev, JSON.stringify({ cap: k.aiCap, used: 0, kit: id, at: Date.now() }));
  }

  // Claiming is also joining: the whole point is that nobody has to be let in
  // by hand afterwards. Still counted against the cap, and the admin is still
  // told, because a member who appears without a trace is how a roster becomes
  // a mystery.
  const name = String(body.name || "").trim().slice(0, 40);
  let joined = "pending";
  try {
    const mkey = devKey(dev);
    const had = await env.SUBS.get(mkey);
    if (had) {
      const rec = JSON.parse(had);
      if (rec.status !== "approved" && (await countApproved(env)) < (await getCap(env))) {
        rec.status = "approved"; rec.decidedAt = Date.now();
        await env.SUBS.put(mkey, JSON.stringify(rec));
      }
      joined = rec.status;
    } else if ((await countApproved(env)) < (await getCap(env))) {
      await env.SUBS.put(mkey, JSON.stringify({
        id: dev, status: "approved", name: name || (k.label || "Invited"),
        source: "invite", invite: id, joinedAt: Date.now(), decidedAt: Date.now(),
      }));
      joined = "approved";
    } else {
      joined = "full";   // the cap is the cap; say so rather than silently approving
    }
  } catch { joined = "pending"; }

  try {
    const aep = await env.SUBS.get("admin:endpoint");
    if (aep) await sendPush(JSON.parse(aep), {
      title: "Invite used",
      body: (name || k.label || "Someone") + " opened the link you sent and is set up.",
      url: "/?admin=members", tag: "wl-kit-" + id,
    }, env);
  } catch {}

  return json({ ok: true, payload: k.payload, aiCap: k.aiCap, joined });
}

async function handleKitList(body, env) {
  if (!adminOK(body, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const out = [];
  let cursor;
  do {
    const page = await env.SUBS.list({ prefix: "kit:", cursor });
    for (const k of page.keys) {
      const raw = await env.SUBS.get(k.name);
      if (!raw) continue;
      const v = JSON.parse(raw);
      out.push({ id: v.id, label: v.label, createdAt: v.createdAt, expiresAt: v.expiresAt,
                 claimedAt: v.claimedAt, claimed: !!v.claimedBy, aiCap: v.aiCap });
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  out.sort((a, b) => b.createdAt - a.createdAt);
  return json({ ok: true, kits: out });
}

async function handleKitRevoke(body, env) {
  if (!adminOK(body, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const id = String(body.id || "");
  if (!KIT_RE.test(id)) return json({ ok: false, error: "no such invite" }, 404);
  await env.SUBS.delete(kitKey(id));
  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// BORROWED AI — the sender's key, spent on the server, counted per person
// ---------------------------------------------------------------------------
// The app calls Anthropic and Gemini straight from the browser, which is right
// for a key somebody typed in themselves: it is theirs, it never touches us.
// It is exactly wrong for a key handed out in an invite. Ship that key to the
// browser and it is in the recipient's developer tools in five seconds, and
// any limit counted in their localStorage is a number they can edit. A cap is
// either enforced where the key lives or it is decoration.
//
// So a borrowed key never leaves the worker. The client sends a prompt and its
// device id; the budget is read, spent and written here. When it runs out the
// answer says so, and the app asks the person for a key of their own — which
// then goes back to being a direct browser call, as it should be.
async function handleAiProxy(body, env) {
  const dev = devIdOf(body);
  if (!dev) return json({ ok: false, error: "no device id" }, 400);
  if (!env.AI_KEY) return json({ ok: false, error: "no shared key configured" }, 503);
  const braw = await env.SUBS.get("aib:" + dev);
  if (!braw) return json({ ok: false, error: "no budget" }, 403);
  const b = JSON.parse(braw);
  if (!(b.cap > 0) || b.used >= b.cap) return json({ ok: false, error: "spent", used: b.used, cap: b.cap }, 429);
  const prompt = String(body.prompt || "").slice(0, 8000);
  if (!prompt) return json({ ok: false, error: "nothing to ask" }, 400);

  // Counted BEFORE the call, not after. A reply that fails to arrive still cost
  // the upstream request, and counting on the way back is how a loop of failing
  // calls spends a budget that says it is untouched.
  b.used = (b.used || 0) + 1;
  await env.SUBS.put("aib:" + dev, JSON.stringify(b));

  const model = String(env.AI_MODEL || "claude-haiku-5-5");
  let r, text = "";
  try {
    r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": env.AI_KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: 900, messages: [{ role: "user", content: prompt }] }),
    });
    if (!r.ok) return json({ ok: false, error: "upstream " + r.status, used: b.used, cap: b.cap }, 502);
    const d = await r.json();
    text = (d.content && d.content[0] && d.content[0].text) || "";
  } catch (e) {
    return json({ ok: false, error: "upstream unreachable", used: b.used, cap: b.cap }, 502);
  }
  return json({ ok: true, text, used: b.used, cap: b.cap });
}

// How much of a borrowed budget is left, for the app to show and for the admin
// to read back. Costs no upstream call and no write.
async function handleAiBudget(body, env) {
  const dev = devIdOf(body);
  if (!dev) return json({ ok: false, error: "no device id" }, 400);
  const braw = await env.SUBS.get("aib:" + dev);
  if (!braw) return json({ ok: true, has: false });
  const b = JSON.parse(braw);
  return json({ ok: true, has: true, used: b.used || 0, cap: b.cap || 0 });
}

// Admin raises/lowers the member cap live.
async function handleSetCap(body, env) {
  if (!adminOK(body, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const n = parseInt(body.cap, 10);
  if (!(n > 0) || n > 100000) return json({ ok: false, error: "cap must be 1–100000" }, 400);
  await env.SUBS.put("cfg:cap", String(n));
  return json({ ok: true, cap: n });
}

// ---------------------------------------------------------------------------
// ON-SCREEN MESSAGE — an admin card everyone's app shows
// ---------------------------------------------------------------------------
// Not a push — an in-app card. The admin sets one; every client fetches it on
// load/focus and shows it (a note, or a "watch anime on ___" nudge with a link).
// Clients skip a card whose id they've already dismissed, so it shows once.

// Public: clients poll this to get the current card (no auth).
// Cards are stored per platform so web and iOS are independent: the admin can put a
// card on one, clear it on one, or manage both together. The client asks for its own
// platform's card (body.p). "cfg:message" is the pre-split legacy key, still honored
// as a fallback so a card set before this change keeps showing until replaced.
async function handleMessageGet(body, env) {
  const p = (body && (body.p === "ios" || body.p === "web")) ? body.p : "web";
  let raw = await env.SUBS.get("cfg:msg:" + p);
  if (!raw) raw = await env.SUBS.get("cfg:message");   // legacy single-slot fallback
  return json({ ok: true, message: raw ? JSON.parse(raw) : null });
}
// Admin: set (or clear) the card, scoped to the chosen platform(s).
async function handleMessageSet(body, env) {
  if (!adminOK(body, env)) return json({ ok: false, error: "unauthorized" }, 401);
  // Android is its own target now. The APK is a wrapper around the same site, so
  // it reports as its own platform rather than hiding inside "web" — otherwise a
  // card meant for phone users lands on desktops too.
  const PLATFORMS = ["web", "ios", "android"];
  const targets = PLATFORMS.includes(body.target) ? [body.target] : PLATFORMS;
  if (body.clear) {
    await Promise.all([...targets.map(p => env.SUBS.delete("cfg:msg:" + p)), env.SUBS.delete("cfg:message")]);
    return json({ ok: true, cleared: true, target: body.target || "all" });
  }
  const msg = {
    id: "m" + Date.now(),
    title: String(body.title || "").slice(0, 80),
    body: String(body.body || "").slice(0, 280),
    ctaLabel: String(body.ctaLabel || "").slice(0, 40),
    ctaUrl: String(body.ctaUrl || "").slice(0, 400),
    target: PLATFORMS.includes(body.target) ? body.target : "all",
    at: Date.now(),
  };
  if (!msg.title && !msg.body) return json({ ok: false, error: "title or body required" }, 400);
  await Promise.all(targets.map(p => env.SUBS.put("cfg:msg:" + p, JSON.stringify(msg))));
  await env.SUBS.delete("cfg:message");   // supersede any legacy single-slot card
  return json({ ok: true, message: msg });
}

// ---------------------------------------------------------------------------
// ADMIN-CURATED SOURCES — the streaming services the admin recommends to the
// whole network. Everyone starts with the built-ins hidden (a clean Watch
// slate), so this is how the admin seeds working sources for all 50 members at
// once instead of each person configuring their own. Clients apply a list once
// per id (they unhide exactly these names), then it just shows in Watch.
// ---------------------------------------------------------------------------

// Public: clients poll this for the current recommended set (no auth).
async function handleSourcesGet(env) {
  const raw = await env.SUBS.get("cfg:sources");
  return json({ ok: true, sources: raw ? JSON.parse(raw) : null });
}
// Admin: replace (or clear) the recommended set. `list` = [{name,url}].
async function handleSourcesSet(body, env) {
  if (!adminOK(body, env)) return json({ ok: false, error: "unauthorized" }, 401);
  if (body.clear) { await env.SUBS.delete("cfg:sources"); return json({ ok: true, cleared: true }); }
  const list = (Array.isArray(body.list) ? body.list : [])
    .map((s) => ({ name: String(s && s.name || "").slice(0, 60), url: String(s && s.url || "").slice(0, 400) }))
    .filter((s) => s.name && /^https?:\/\//i.test(s.url))
    .slice(0, 40);
  if (!list.length) return json({ ok: false, error: "at least one source required" }, 400);
  const set = { id: "s" + Date.now(), list, at: Date.now() };
  await env.SUBS.put("cfg:sources", JSON.stringify(set));
  return json({ ok: true, sources: set });
}

// ---------------------------------------------------------------------------
// SCHEDULED — AniList airing poll + notify
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** List every "sub:" record from KV, following pagination cursors. */
async function loadAllSubs(env) {
  const records = [];
  let cursor;
  do {
    const page = await env.SUBS.list({ prefix: "sub:", cursor });
    for (const k of page.keys) {
      const raw = await env.SUBS.get(k.name);
      if (!raw) continue;
      try {
        const record = JSON.parse(raw);
        records.push({ key: k.name, record });
      } catch {
        // skip corrupt entry
      }
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return records;
}

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/**
 * Query AniList for airing schedules of the given media ids within
 * [afterSec, beforeSec]. Handles >50 ids via chunking + sequential delays.
 * Returns array of { mediaId, episode, airingAt, title }.
 */
async function fetchAiredSchedules(ids, afterSec, beforeSec) {
  const query = `
    query ($ids: [Int], $after: Int, $before: Int) {
      Page(perPage: 50) {
        airingSchedules(
          mediaId_in: $ids
          airingAt_greater: $after
          airingAt_lesser: $before
        ) {
          mediaId
          episode
          airingAt
          media { title { romaji english } }
        }
      }
    }`;

  const results = [];
  const batches = chunk(ids, 50);
  for (let i = 0; i < batches.length; i++) {
    if (i > 0) await sleep(700); // be gentle with AniList rate limits

    let res;
    try {
      res = await fetch("https://graphql.anilist.co", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          query,
          variables: { ids: batches[i], after: afterSec, before: beforeSec },
        }),
      });
    } catch (e) {
      console.error("AniList fetch error", e);
      continue;
    }

    if (res.status === 429) {
      const retry = Number(res.headers.get("Retry-After") || "2");
      await sleep((Number.isFinite(retry) ? retry : 2) * 1000);
      i--; // retry this batch
      continue;
    }
    if (!res.ok) {
      console.error("AniList non-OK", res.status);
      continue;
    }

    let data;
    try {
      data = await res.json();
    } catch {
      continue;
    }
    const schedules = data?.data?.Page?.airingSchedules || [];
    for (const s of schedules) {
      const title =
        s.media?.title?.english ||
        s.media?.title?.romaji ||
        `Anime #${s.mediaId}`;
      results.push({
        mediaId: s.mediaId,
        episode: s.episode,
        airingAt: s.airingAt,
        title,
      });
    }
  }
  return results;
}

/**
 * CHAPTER RELEASES — MangaUpdates
 *
 * AniList can't do this: its `chapters` field is a TOTAL and stays null for the
 * whole time a series is releasing, so the ongoing series people actually want
 * alerts for have no number to watch. MangaUpdates tracks releases themselves
 * and reports latest_chapter for ongoing series (One Piece 1189, Berserk 386),
 * keyless. So the count comes from there.
 *
 * Their service is small and volunteer-run, so this is deliberately gentle: the
 * AniList-id -> MangaUpdates-id mapping is looked up once and cached forever,
 * each series is one GET, calls are spaced out, and the whole pass runs at most
 * hourly rather than on the 15-minute airing cadence. Chapters are weekly.
 */
// MangaUpdates answers 403 to Worker egress (Cloudflare bot protection) and 403
// to browsers as well, so neither this file nor the app can ask it directly.
// A scheduled GitHub Action does the lookup from a runner it doesn't block and
// commits the result; Pages serves it, and this reads it from there.
// Read the repo directly, not GitHub Pages.
//
// The Action commits chapter refreshes with [skip ci], which tells GitHub to
// skip every workflow for that commit — including the Pages build. So Pages
// only picked up new chapter data when some unrelated push happened to trigger
// a rebuild, and sat 30 hours stale in between. The worker compared today's
// chapters against yesterday's feed, saw no change, and sent nothing: two real
// chapter releases passed with no alert.
//
// raw.githubusercontent serves what is actually on main, with no build step in
// between, so a chapter committed at 16:10 is readable at 16:10.
const CHAPTERS_URL = "https://raw.githubusercontent.com/theteknojunkie456/anime-list/main/data/chapters.json";
let _chFeed = null, _chFeedAt = 0;
async function chapterFeed() {
  if (_chFeed && Date.now() - _chFeedAt < 900000) return _chFeed;
  try {
    const r = await fetch(CHAPTERS_URL, { cf: { cacheTtl: 600 } });
    if (!r.ok) return _chFeed || {};
    const d = await r.json();
    _chFeed = (d && d.series) || {};
    _chFeedAt = Date.now();
  } catch { return _chFeed || {}; }
  return _chFeed;
}

/** AniList ids -> titles, so a series can be found on MangaUpdates by name. */
async function anilistMangaTitles(ids) {
  const out = new Map();
  for (const batch of chunk(ids, 50)) {
    const q = `query($ids:[Int]){Page(perPage:50){media(id_in:$ids,type:MANGA){id countryOfOrigin title{romaji english native}}}}`;
    try {
      const r = await fetch("https://graphql.anilist.co", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ query: q, variables: { ids: batch } }),
      });
      const d = await r.json().catch(() => null);
      for (const m of d?.data?.Page?.media || []) {
        if (!m || !m.id) continue;
        const t = m.title || {};
        // Every name it goes by. Manhwa in particular is romanised differently
        // by every database, so one spelling isn't enough to find it.
        out.set(m.id, { names: [t.english, t.romaji, t.native].filter(Boolean), country: m.countryOfOrigin || "" });
      }
    } catch { /* next run */ }
    await sleep(700);
  }
  return out;
}

async function notifyNewChapters(env, subs) {
  // Weekly releases don't need a quarter-hourly poll, and the feed only moves
  // when the Action runs. One pass an hour.
  const lastRaw = await env.SUBS.get("cfg:mangaRunAt");
  if (lastRaw && Date.now() - Number(lastRaw) < 55 * 60000) return;
  await env.SUBS.put("cfg:mangaRunAt", String(Date.now()));

  const feed = await chapterFeed();
  if (!feed || !Object.keys(feed).length) return;

  for (const { key, record } of subs) {
    if (!record.chapters || typeof record.chapters !== "object") record.chapters = {};
    let dirty = false, expired = false;
    for (const id of record.mangaIds || []) {
      const cur = feed[String(id)];
      if (!cur) continue;
      // Whichever source is further ahead. MangaUpdates is curated and usually
      // right, but the reader is what the user actually opens — if a chapter is
      // already sitting there, "it's out" is true, and waiting for the database
      // to catch up would just deliver the news late.
      const latest = Math.max(Number(cur.chapter) || 0, Number(cur.readChapter) || 0);
      if (!latest) continue;
      const seen = record.chapters[id];
      // First sighting is remembered silently — otherwise adding a series would
      // announce a chapter that came out months ago.
      if (seen === undefined) { record.chapters[id] = latest; dirty = true; continue; }
      if (latest <= seen) continue;
      const res = await sendPush(record.subscription, {
        title: cur.title || "New chapter",
        body: `Chapter ${latest} is out`,
        url: "/",
        tag: "wl-ch-" + id,
      }, env);
      if (res && res.expired) { expired = true; break; }
      record.chapters[id] = latest;
      dirty = true;
      await sleep(250);
    }
    if (expired) { await env.SUBS.delete(key); continue; }
    if (dirty) await env.SUBS.put(key, JSON.stringify(record));
  }
}

async function handleScheduled(env) {
  const subs = await loadAllSubs(env);
  if (subs.length === 0) return;
  // Manga first and independently: an early return in the airing pass (nothing
  // aired in the last 40 minutes, which is most runs) must not skip it.
  try { await notifyNewChapters(env, subs); } catch (e) {}

  // Union of tracked ids.
  const idSet = new Set();
  for (const { record } of subs) {
    for (const id of record.animeIds || []) idSet.add(id);
  }
  const ids = [...idSet];
  if (ids.length === 0) return;

  const nowSec = Math.floor(Date.now() / 1000);
  const windowStart = nowSec - 2400; // 40 min window (> 15 min cadence)

  const aired = await fetchAiredSchedules(ids, windowStart, nowSec);
  if (aired.length === 0) return;

  // Index latest aired episode per mediaId (in case of multiple in window).
  const byMedia = new Map();
  for (const a of aired) {
    const prev = byMedia.get(a.mediaId);
    if (!prev || a.episode > prev.episode) byMedia.set(a.mediaId, a);
  }

  for (const { key, record } of subs) {
    if (!record.notified || typeof record.notified !== "object") {
      record.notified = {};
    }
    let dirty = false;
    let expired = false;

    for (const mediaId of record.animeIds || []) {
      const airing = byMedia.get(mediaId);
      if (!airing) continue;
      const already = record.notified[mediaId];
      if (already === airing.episode) continue; // already notified this ep

      const payload = {
        title: airing.title,
        body: `Episode ${airing.episode} is out!`,
        // Deep-link straight at the show in their list, rather than the home
        // screen — the whole point of the alert is "go watch this one".
        url: `/?show=${mediaId}`,
        tag: `aired-${mediaId}-${airing.episode}`,
      };

      let status;
      try {
        status = await sendPush(record.subscription, payload, env);
      } catch (e) {
        console.error("sendPush error", mediaId, e);
        continue;
      }

      if (status === 404 || status === 410) {
        // Subscription gone — remove it and stop pushing to it.
        expired = true;
        break;
      }
      if (status >= 200 && status < 300) {
        record.notified[mediaId] = airing.episode;
        dirty = true;
      } else {
        console.error("push failed", mediaId, status);
      }
    }

    if (expired) {
      await env.SUBS.delete(key);
    } else if (dirty) {
      await env.SUBS.put(key, JSON.stringify(record));
    }
  }
}

// ---------------------------------------------------------------------------
// Worker entrypoints
// ---------------------------------------------------------------------------

export default {
  async fetch(request, env, ctx) {
    try {
      return await handleFetch(request, env);
    } catch (e) {
      console.error("fetch handler error", e);
      return json({ ok: false, error: "internal error" }, 500);
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(handleScheduled(env));
  },
};

// Exported for local self-test harness (harmless in Workers runtime).
export const __test__ = {
  b64urlEncode,
  b64urlDecode,
  concatBytes,
  hkdf,
  publicKeyToXY,
  makeVapidJwt,
  sha256Hex,
};
