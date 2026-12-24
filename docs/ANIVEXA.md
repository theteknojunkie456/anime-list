# Anivexa integration and in-app player (WatchList V2, web only)

WatchList's public web build can ask a self-hosted [Anivexa-API](https://github.com/walterwhite-69/Anivexa-API)
which episodes exist for a show, identified by the show's **AniList id**, and show
that information in the existing episode list. It also contains a full **in-app
player** that plays whatever an *authorized playback source* supplies.

> **Status: no playback source is connected.** The player is built and tested, but it only plays what a
> registered, authorized source adapter returns, and none ship. Anivexa's own stream URLs are **not** used:
> they come from decrypting FlixCloud's protected playlists, and Re:ANIME's pages refuse framing
> (`frame-ancestors 'self'`). Until an authorized source is registered, Watch behaves exactly as before.
> See *Playback sources* below.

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
| Opens the in-app player from `routeFree()` when (and only when) an authorized source has the episode | Open it, or change Watch at all, when no source is registered |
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

## Playback sources

`AVX.registerSource(adapter)` accepts an adapter only if `adapter.authorized === true`, it has an `id`, and a
`resolve(aniId, ep, lang)` that returns `{kind:'hls'|'mp4'|'embed', url, subtitles?:[{label,lang,url}]}` or `null`.
URLs must be https (plain http only for `localhost`). Adapters are tried in order; the first usable answer wins;
`null` from all of them means "no in-app source" and the app's existing Watch routing runs.

What a source has to be: something the provider permits for use in another application (their own embed or an
API/CDN that allows it, your own media server, licensed content). What it must not be: a stream recovered by
decrypting, unwrapping or spoofing a third party's protection. `embed` sources show the provider's own player:
its controls are theirs and playback position cannot be saved.

## The player

Opened by `routeFree()` through `AVX.play(a, ep)`. Implemented in `anivexa-web.js` (`makePlayer`).

| Feature | Behaviour |
|---|---|
| Play / pause | Button, tap on the video, `Space`/`K` |
| Seek | Timeline slider; double-tap left third −10 s, right third +10 s; `←`/`→` ±10 s |
| Fullscreen | Button, double-tap the middle, `F` (iPhone Safari uses the native video fullscreen) |
| Volume | Slider and mute (`M`) |
| Subtitles | Menu of the source's tracks (WebVTT) with Off; "no separate tracks" message otherwise |
| Sub / Dub | Switch in the title bar; keeps the playback position; disabled and explained where a version is missing; falls back to the other version with a notice |
| Previous / next | Buttons, `P`/`N`; keeps the chosen language where it exists |
| Autoplay next | On by default, toggle in the control bar, remembered (`avx_autoplay`) |
| Resume | Position saved every 5 s, on pause, on close and when the tab hides (`avx_pos_v1`); reopening the same episode resumes; under 10 s or within 30 s of the end it does not |
| Progress | At 90% (and a minimum watch time) the episode is banked through the app's own `autoMarkWatched()`, so the existing Undo bar appears; never lowers progress |
| Loading / errors | Spinner; 20 s startup deadline; clear messages for network, decode and unsupported-source failures; *Try again* and *Use my usual source* (hands the episode to the existing Watch routing) |
| Controls | Appear on interaction, hide after 3 s while playing |

Formats: HLS (native on Safari, hls.js elsewhere), direct files the browser can decode (MP4/WebM), or a provider embed.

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
node scripts/anivexa-player-test.mjs         # real Chromium + a generated clip: every player control, Sub/Dub, resume, progress/Undo, errors, native UA (skips without Playwright/ffmpeg)
sh scripts/suite.sh --ci                     # the existing non-browser suite
```

## Known limits

- **No real streaming source is connected.** The player is verified against a generated test clip served from localhost, not against any streaming provider. Until an authorized adapter is registered, Watch opens your configured sources as before.
- **Not verified:** the 20 s startup deadline (no test waits that long), hls.js playback (no HLS test source), subtitle sync beyond what the browser does, and iPhone Safari behaviour.
- **Episode progress** keeps using the existing mechanisms; Anivexa has no progress endpoint.
- **Reliability and licensing are the operator's.** Anivexa aggregates 14 third-party sites that change or
  go offline independently, and its Reanime/FlixCloud playback code is out of scope here. Re:ANIME's
  terms limit its content to personal, non-commercial viewing, so review the terms of anything you
  deploy. This integration reads only episode numbers and titles.
- **Coverage varies per show**; an unmatched show simply shows no Anivexa data.

## Several in-app players (AniSrc, Animepapa, VidRift)

Settings → Watching → **Watch inside WatchList** opens a list of third-party players. Each has a switch and
a Good / Not so good list; Animepapa is on until the user chooses otherwise (it reports picture quality, so the player moves on below 720p); the rest are off. The choice is stored in `avx_src` as a comma list; a key never written means the default, an empty string means all off.
Only each provider's documented iframe embed and documented open APIs are used. Nothing is extracted,
decrypted or proxied.

| Source | Covers | Documented pieces used |
|---|---|---|
| AniSrc | Anime | `/embed/anime/{anilistId}/{ep}[-dub]`, published id lists, `PLAYER_EVENT` |
| Animepapa | Anime | `/embed/ani/{anilistId}/{ep}/{sub\|dub}`, `/api/v1/lookup` and `/api/v1/series`, `animepapa.player` messages |
| VidRift | Anime, films, TV | `/embed/anilist/…`, `/embed/movie/{tmdb}`, `/embed/tv/{tmdb}/{s}/{e}`, `vidrift:*` messages |

How a source is picked (`resolveSource`): sources that say they have the episode in the wanted language
first, then sources that cannot say, then the rest. The player moves to the next source, keeping the
position, when one reports it cannot play or reports a best picture under 720p (only Animepapa reports
quality). VidRift's documentation rules out a sandboxed frame, so it alone runs without one.

Films and TV have no AniList id. They are keyed `imdb:tt…` (films) and `tvm:{TVmaze id}` (TV); VidRift needs
TMDB ids, which come from Wikidata (IMDb id → P4947 film / P4983 TV), and TV season/episode numbers come
from TVmaze. A pinned link or a connected Jellyfin server still wins for these titles.

Not verified from the build machine: real video playback on any of the three, and the Wikidata lookup in a
real browser (it answered 429 to that machine's address). Checked and not added: ani.pm and VidBolt (bot
check blocked reading their docs), AnimeEmbed (site down), megavid.buzz, Zokoanime and shonen.to (no
readable embed documentation).

## Playback problem reports

When an in-app player cannot play, moves to another source, reports a best picture under 720p, or is too slow
to start, the web app posts a small report to the sync worker (`op: pf_send`): source, show number, episode,
language, reason, the source it moved to, which sources are on, and the browser family. No sync code, title,
full user agent or address is sent or stored; the worker checks every field against a pattern and keeps
reports 30 days. It is on by default and has a switch in Settings → Privacy and alerts (`avx_report=0` is off).
Read them at `playback-reports.html` with the worker's `ADMIN_TOKEN` (`op: pf_list`).

## Comments between friends

The in-app player shows comments under the episode list (a link in the list's header jumps to them).
A comment belongs to one episode of one show and is shown only on that episode. Only WatchList friends
see it: the app asks the sync worker for the comments of the friend codes in your own friends list
(and your own), nothing else.

- A comment can carry a time in the episode (typed, or the "Now" button), a spoiler mark (blurred for
  readers until they tap it) and one picture (shrunk on the device to a JPEG of 1280px at most).
  Tapping a time tag takes the video there: a `seek` command on Animepapa, a reload at that time elsewhere.
- Worker ops: `cm_send`, `cm_list`, `cm_del`, `cm_img` in `cloud/sync-worker.js`. One key per person
  per show (`cm:<friend code>:<show>`), pictures beside it (`cmi:<friend code>:<comment id>`), 300
  comments per show per person, 500 characters each. Stored in the `LISTBOX` Durable Objects rather than
  KV (the free plan allows about 100,000 writes a day there against 1,000), and kept until deleted.
- A friend code is shared on purpose, so it is not enough to write. The first comment registers a
  write key made on that device (`avx_cmkey`; only its hash is stored). The private sync code also
  proves ownership, which is how a second device of the same person can comment.
- Web build only. Tests: `cloud/comments.test.mjs` and the comments block in `scripts/anivexa-player-test.mjs`.
