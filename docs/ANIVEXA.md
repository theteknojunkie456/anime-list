# Anivexa integration (WatchList V2, web only)

WatchList's public web build can ask a self-hosted [Anivexa-API](https://github.com/walterwhite-69/Anivexa-API)
which episodes exist for a show, identified by the show's **AniList id**, and show
that information in the existing episode list. This is **metadata and episode
resolution only**.

## What it does, and does not do

| Does | Does not |
|---|---|
| Looks a show up by its stored `aniId` (AniList id) | Play video, extract streams, or read any stream/embed/playlist field |
| Reads episode numbers, titles and sub/dub availability from `GET /episodes/:anilistId` | Call `/watch/...` or `/stream/...` (never requested; a test asserts it) |
| Reads cross-platform ids from `GET /map/:anilistId` (kept in the cache entry) | Write to your list, progress, ratings, notes or statuses |
| Fills the episode strip: a count when nothing else knows one, titles AniList lacks | Replace `watchAnime(id, n)`, `routeFree()` or any Watch routing |
| Shows a Sub/Dub switch (when both exist), remembers the choice (`avx_lang`), marks episodes missing the chosen version and names the alternative | Assume every show or episode has both versions |
| Provides `AVX.step()` (next/previous episode keeping the language) and `AVX.savePos()/resumeAt()` (resume position, `avx_pos_v1`) for a future player | Mark episodes watched or change the list's progress |
| Provides `AVX.registerSource()`: a slot that accepts only adapters declaring `authorized:true` and returning https `hls`/`mp4`/`embed` | Ship any adapter: none are registered |
| Falls back silently to what the app already did | Run in the official iOS app |

Existing providers (AniList, Jikan, TVMaze, your own Sources) are untouched and
remain the fallback. If Anivexa is not configured, down, slow, or has no answer,
the episode strip is exactly what it was before.

## How it is wired

- `anivexa-web.js` (repo root) holds all integration logic: configuration, requests,
  parsing, caching, timeouts, circuit breaker.
- `index.html` has four small, guarded hooks (listed under *Shared-file changes*).
- The browser calls the backend **directly** (`GET {base}/episodes/{aniId}`, `GET {base}/map/{aniId}`).
  The backend must therefore allow the page's origin (`CORS_ORIGIN`) and be served over **https**.

### Request behaviour

| Concern | Behaviour |
|---|---|
| Timeout | 4 s per request; the caller moves on even if the request never settles |
| Cache | `localStorage` key `avx_cache_v1`, 6 h for a good answer, 10 min for a failure, capped at 120 shows. A transient failure never erases a previous good answer |
| Duplicate requests | Concurrent lookups for one show share one request pair |
| Circuit breaker | 3 consecutive failures pause all requests for 5 min |
| Loading state | Episode header shows "checking…" while a lookup runs |
| Errors | Swallowed; the UI keeps its current content |
| Validation | Only whole-number episodes 1–5000; titles trimmed to 120 chars; generic "Episode N" titles dropped; only short scalar values kept from `/map` |

## Configure the browser side

There is **no default backend**; with none set the module makes no network request.

- Per device (testing): `localStorage.setItem('avx_base', 'https://anivexa.example.com')` then reload. Remove with `localStorage.removeItem('avx_base')`.
- For everyone: set `DEFAULT_BASE` at the top of `anivexa-web.js` to your https URL and deploy.
- Accepted values: `https://…`, or `http://localhost…` / `http://127.0.0.1…` for local development. Anything else is ignored.

## Backend hosting

Anivexa-API is a Node.js service (`node server.js`). There is no hosted instance; you run it.

**Requirements:** a VPS or container host (Railway, Render, Fly, a small VM) with outbound internet. Anivexa's own README advises against Vercel (shared datacenter IPs are blocked by the sites it reads). It has no built-in authentication or rate limiting, so put it behind an HTTPS reverse proxy (Caddy, nginx or a Cloudflare Tunnel) and add rate limits there.

### Environment variables (backend)

| Variable | Default | Notes |
|---|---|---|
| `CORS_ORIGIN` | `*` | **Set to `https://theteknojunkie456.github.io`.** Comma-separated list allowed. Only matching origins get CORS headers |
| `CORS_ENABLED` | `true` | Leave on |
| `CACHE_ENABLED` | `false` | **Set `true` in production** (memory + disk, plus Redis if set) |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | empty | Optional shared cache; recommended where the disk is not persistent |
| `DEFAULT_REDIS_TTL` | `900` | Fallback Redis expiry (seconds) |
| `PORT` | `4000` | Listen port |
| `PROXY_URL` | empty | Optional outbound proxy (`socks5://`, `http://`, `https://`); fails closed; treat as a secret |
| `COMPRESSION_ENABLED` / `COMPRESSION_THRESHOLD_BYTES` / `COMPRESSION_QUALITY` | `true` / `1024` / `6` | Disable compression if your reverse proxy already compresses |

### Deploy (Docker)

```sh
cp deploy/anivexa/.env.example deploy/anivexa/.env      # edit CORS_ORIGIN etc.
docker compose -f deploy/anivexa/docker-compose.yml --env-file deploy/anivexa/.env up -d --build
```

The image pins Anivexa-API to a reviewed commit (`ANIVEXA_REF` in `deploy/anivexa/Dockerfile`). It
listens on `127.0.0.1:4000`; put your HTTPS reverse proxy in front.

Without Docker: `git clone` Anivexa-API at the pinned commit, `npm ci --omit=dev`, set the variables
above, `node server.js`.

### Verify a deployment

```sh
curl -s https://anivexa.example.com/map/16498                  # ids for Attack on Titan
curl -s https://anivexa.example.com/episodes/anihq/16498       # episode lists (one provider)
curl -si -H 'Origin: https://theteknojunkie456.github.io' https://anivexa.example.com/map/16498 | grep -i access-control-allow-origin
curl -si -H 'Origin: https://evil.example'                https://anivexa.example.com/map/16498 | grep -i access-control-allow-origin   # must print nothing
```

Then in the app: `localStorage.setItem('avx_base','https://anivexa.example.com')`, reload, open a show with an
AniList match; the episode header briefly says "checking…" and the strip fills in.

## iOS isolation

The official iOS app loads the same live `index.html` and sets the user agent `WatchListNative`
(`IS_NATIVE`). Three independent layers keep this feature out of it:

1. `index.html` requests `anivexa-web.js` only if `V1_PUBLIC && !IS_NATIVE`.
2. `anivexa-web.js` re-checks `V1_PUBLIC`, `IS_NATIVE` and the `WatchListNative` user agent before
   creating `window.AVX`, so it cannot run even if the loader were changed.
3. Every use in `index.html` is guarded by `window.AVX&&`; `window.AVX` does not exist natively.

No Swift, Xcode, iOS workflow or app-bundle file is changed. `scripts/anivexa-isolation-test.mjs`
asserts all of the above, including that no native file differs from `origin/main`.

### Shared-file changes (unavoidable)

- **`index.html`** (four hooks): the guarded loader after `V1_PUBLIC` is defined; a `prime` call when a
  show's detail sheet opens; `peek` in `richDetailHTML` to fill the episode count/titles; a "checking…"
  tag. Because the iOS app loads this file, it receives these lines, but they do nothing there.
- **`friends.html`**: regenerated from `index.html` by the pre-commit hook (same file, different storage key).
- **`sw.js`**: the cache name is re-stamped from `index.html` by the same hook.
- **`.gitignore`**: ignores `deploy/anivexa/.env`.

## Tests

```sh
node scripts/anivexa-isolation-test.mjs      # plain Node, no browser: gating, endpoints, parsing, Sub/Dub, stepping, resume, source registry, timeout, cache, breaker, data safety
node scripts/anivexa-runtime-test.mjs        # real Chromium: web build vs the WatchListNative user agent (skips without Playwright)
sh scripts/suite.sh --ci                     # the existing non-browser suite
```

## Known limits

- **No playback and no player UI yet.** Nothing here plays video. The language, stepping, resume and source-slot logic exist and are tested, but no authorized source is connected and no player screen is built. Watch still opens your configured sources.
- **Episode progress** keeps using the existing mechanisms; Anivexa has no progress endpoint.
- **Reliability and licensing are the operator's.** Anivexa aggregates 14 third-party sites that change or
  go offline independently, and its Reanime/FlixCloud playback code is out of scope here. Re:ANIME's
  terms limit its content to personal, non-commercial viewing, so review the terms of anything you
  deploy. This integration reads only episode numbers and titles.
- **Coverage varies per show**; an unmatched show simply shows no Anivexa data.
