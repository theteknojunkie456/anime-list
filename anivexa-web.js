/* anivexa-web.js — WatchList V2: anime metadata + episode resolution via Anivexa-API.
 *
 * WEB ONLY. index.html loads this file only when V1_PUBLIC is true, and the file
 * refuses to run again on its own if V1_PUBLIC is false or the user agent carries
 * WatchListNative (the official iOS app). Two independent gates, on purpose: the
 * loader can be broken by a future edit; this file still will not execute natively.
 *
 * SCOPE: identification by AniList id, episode list, episode titles. It reads
 * only /map/:anilistId and /episodes/:anilistId, and only the fields number,
 * title and the sub/dub lists. It never requests /watch or /stream, never reads
 * a stream, embed or playlist field, and plays nothing. Watch routing, statuses,
 * progress, ratings, notes and lists are not touched: nothing here writes to the
 * anime list or to animelist_v4. Everything it stores lives under its own
 * localStorage keys (avx_base, avx_cache_v1).
 *
 * CONFIGURATION: the backend is self-hosted (see docs/ANIVEXA.md). There is no
 * default instance. With no base URL configured the module is inert and makes no
 * network request. Set it with  localStorage.setItem('avx_base','https://host')
 * or by editing DEFAULT_BASE below at deploy time.
 */
(function(root){
  'use strict';

  var DEFAULT_BASE = '';              // e.g. 'https://anivexa.example.com' — empty = disabled
  var KEY_BASE = 'avx_base';
  var KEY_CACHE = 'avx_cache_v1';
  var KEY_LANG = 'avx_lang';
  var KEY_AUTO = 'avx_autoplay';    // '0' turns autoplay-next off; anything else = on
  var KEY_POS = 'avx_pos_v1';       // resume positions, kept apart from the list (never synced into it)
  var TIMEOUT_MS = 4000;              // /episodes can be slower than a cached AniList hit
  var TTL_OK = 6 * 3600 * 1000;       // a good answer is reused for six hours
  var TTL_FAIL = 10 * 60 * 1000;      // a failure is remembered briefly, so we do not hammer
  var MAX_ENTRIES = 120;
  var BREAKER_FAILS = 3;              // consecutive failures before pausing all requests
  var BREAKER_PAUSE = 5 * 60 * 1000;

  function create(env){
    var store = env.storage, fetchFn = env.fetch, now = env.now || Date.now;
    var adapters = [], inflight = {}, fails = 0, pausedUntil = 0, TIMEOUT = env.timeoutMs || TIMEOUT_MS;

    function lsGet(k){ try{ return store.getItem(k); }catch(e){ return null; } }
    function lsSet(k,v){ try{ store.setItem(k,v); }catch(e){} }

    function base(){
      var b = String(lsGet(KEY_BASE) || DEFAULT_BASE || '').trim().replace(/\/+$/,'');
      if(!b) return '';
      // https only; plain http is allowed for a local development backend and nothing else.
      if(/^https:\/\/[^\s/]+/i.test(b)) return b;
      if(/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(b)) return b;
      return '';
    }
    function enabled(){ return !!base(); }

    function readCache(){
      try{ var o = JSON.parse(lsGet(KEY_CACHE) || '{}'); return (o && typeof o === 'object') ? o : {}; }
      catch(e){ return {}; }
    }
    function writeCache(o){
      var ids = Object.keys(o);
      if(ids.length > MAX_ENTRIES){
        ids.sort(function(a,b){ return (o[a].at||0) - (o[b].at||0); });
        ids.slice(0, ids.length - MAX_ENTRIES).forEach(function(k){ delete o[k]; });
      }
      lsSet(KEY_CACHE, JSON.stringify(o));
    }

    // Pull only what the UI needs out of an /episodes response. The response is keyed
    // by provider ({anihq:{episodes:{sub:[...],dub:[...]}}, ...}); anything that is not
    // an episode number, a title or a sub/dub marker is deliberately never read.
    function parseEpisodes(json){
      var eps = {}, provs = [], total = 0;
      if(!json || typeof json !== 'object') return null;
      Object.keys(json).forEach(function(p){
        var v = json[p];
        if(!v || typeof v !== 'object' || !v.episodes || typeof v.episodes !== 'object') return;
        var any = false;
        ['sub','dub'].forEach(function(audio){
          var list = v.episodes[audio];
          if(!Array.isArray(list)) return;
          list.forEach(function(e){
            var n = Number(e && e.number);
            if(!isFinite(n) || n < 1 || Math.floor(n) !== n || n > 5000) return;   // whole episodes only
            any = true;
            var r = eps[n] || (eps[n] = {sub:false, dub:false, t:''});
            r[audio] = true;
            var t = e && typeof e.title === 'string' ? e.title.trim().slice(0,120) : '';
            if(t && !r.t && !/^(episode|ep\.?)\s*\d+$/i.test(t)) r.t = t;
            if(n > total) total = n;
          });
        });
        if(any) provs.push(p);
      });
      if(!total) return null;
      return {total: total, eps: eps, providers: provs};
    }

    function parseMap(json){
      var m = json && typeof json === 'object' ? (json.mappings && typeof json.mappings === 'object' ? json.mappings : json) : null;
      if(!m) return null;
      var out = {}, any = false;
      Object.keys(m).forEach(function(k){
        var x = m[k];
        if((typeof x === 'number' && isFinite(x)) || (typeof x === 'string' && x.length < 80)){ out[k] = x; any = true; }
      });
      return any ? out : null;
    }

    // fetch + JSON with a hard deadline. Abort is requested but not relied on: the race
    // guarantees the caller moves on even if the other side never settles.
    function getJSON(url, ms){
      var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var timer, timeout = new Promise(function(res){
        timer = setTimeout(function(){ try{ ctl && ctl.abort(); }catch(e){} res({__timeout:true}); }, ms);
      });
      var req = Promise.resolve().then(function(){
        return fetchFn(url, {headers:{Accept:'application/json'}, signal: ctl ? ctl.signal : undefined});
      }).then(function(r){
        if(!r || !r.ok) throw new Error('http ' + (r && r.status));
        return r.json();
      });
      return Promise.race([req, timeout]).then(function(v){
        clearTimeout(timer);
        if(v && v.__timeout) throw new Error('timeout');
        return v;
      }, function(e){ clearTimeout(timer); throw e; });
    }

    function validId(id){ id = Number(id); return (isFinite(id) && id > 0 && Math.floor(id) === id) ? id : 0; }
    // Saved positions also cover films and TV, which are keyed by their own database id (imdb:tt…, tvm:…). The backend never sees those.
    function posKey(id){ return /^(imdb:tt\d{5,10}|tvm:\d{1,9})$/.test(String(id)) ? String(id) : validId(id); }

    // Cached data for a show, fresh or stale, never touching the network. Stale data is
    // still better than nothing for a list of episode titles, so the UI uses it.
    function peek(aniId){
      var id = validId(aniId); if(!id) return null;
      var e = readCache()[id];
      return (e && e.ok && e.d) ? e.d : null;
    }

    function resolve(aniId){
      var id = validId(aniId), b = base();
      if(!id || !b) return Promise.resolve(null);
      var c = readCache()[id];
      if(c && (now() - c.at) < (c.ok ? TTL_OK : TTL_FAIL)) return Promise.resolve(c.ok ? c.d : null);
      if(now() < pausedUntil) return Promise.resolve(peek(id));
      if(inflight[id]) return inflight[id];
      var p = Promise.all([
        getJSON(b + '/episodes/' + id, TIMEOUT),
        getJSON(b + '/map/' + id, TIMEOUT).then(parseMap, function(){ return null; })   // ids are a bonus
      ]).then(function(r){
        var d = parseEpisodes(r[0]);
        if(!d) throw new Error('no episodes');
        d.ids = r[1] || null;
        d.at = now();
        var o = readCache(); o[id] = {at: now(), ok: true, d: d}; writeCache(o);
        fails = 0;
        return d;
      }).catch(function(){
        fails++;
        if(fails >= BREAKER_FAILS){ pausedUntil = now() + BREAKER_PAUSE; fails = 0; }
        var o = readCache(), old = o[id];
        // Keep a previous good answer; a transient failure must not erase it.
        o[id] = (old && old.ok) ? {at: now(), ok: true, d: old.d} : {at: now(), ok: false};
        writeCache(o);
        return peek(id);
      }).then(function(d){ delete inflight[id]; return d; });
      inflight[id] = p;
      return p;
    }

    // Start a lookup; call cb(data) only if it produced something new for the caller to paint.
    function prime(aniId, cb){
      var before = peek(aniId);
      return resolve(aniId).then(function(d){
        if(d && (!before || before.at !== d.at) && typeof cb === 'function'){ try{ cb(d); }catch(e){} }
        return d;
      });
    }

    // True while a lookup for this show is running, so the UI can show a loading state.
    function pending(aniId){ var id = validId(aniId); return !!(id && inflight[id]); }

    // ── Sub / Dub ─────────────────────────────────────────────────────────────
    // The preference is remembered per device under its own key. Availability comes from
    // the cached /episodes answer; nothing is assumed: a show or episode may have either,
    // both, or neither.
    function pref(){ var v = lsGet(KEY_LANG); return v === 'dub' ? 'dub' : 'sub'; }
    function setPref(v){ if(v === 'sub' || v === 'dub') lsSet(KEY_LANG, v); return pref(); }
    // What can be used for episode n: the wanted language if it exists, otherwise the
    // other one (fellBack), otherwise nothing (use === null).
    function lang(aniId, n){
      var d = peek(aniId), want = pref(), e = d && d.eps && d.eps[n];
      var has = {sub: !!(e && e.sub), dub: !!(e && e.dub)};
      var other = want === 'sub' ? 'dub' : 'sub';
      var use = has[want] ? want : (has[other] ? other : null);
      return {want: want, has: has, use: use, fellBack: !!use && use !== want, known: !!e};
    }
    // How many episodes exist in each language, for showing the Sub/Dub switch.
    function langs(aniId){
      var d = peek(aniId), c = {sub: 0, dub: 0};
      if(d && d.eps) Object.keys(d.eps).forEach(function(k){ if(d.eps[k].sub) c.sub++; if(d.eps[k].dub) c.dub++; });
      return c;
    }

    // ── Next / previous episode, keeping the chosen language where possible ────────
    // Returns the nearest episode after (dir=1) or before (dir=-1) n that has any video
    // version, with the language to use for it. null at either end of the list.
    function step(aniId, n, dir){
      var d = peek(aniId); if(!d || !d.eps) return null;
      for(var k = n + dir; k >= 1 && k <= d.total; k += dir){
        var l = lang(aniId, k);
        if(l.known && l.use) return {ep: k, lang: l.use, fellBack: l.fellBack};
      }
      return null;
    }

    // ── Resume position ────────────────────────────────────────────────────────────
    // Stored per show under avx_pos_v1 as {ep, t, dur, lang, at}. Only the latest
    // position per show is kept (no duplicate entries), at most 120 shows. This never
    // touches the list's own episode counter; marking an episode watched stays with the
    // app's existing tracking.
    function readPos(){ try{ var o = JSON.parse(lsGet(KEY_POS) || '{}'); return (o && typeof o === 'object') ? o : {}; }catch(e){ return {}; } }
    function savePos(aniId, ep, t, dur, language){
      var id = posKey(aniId); ep = Number(ep); t = Number(t); dur = Number(dur);
      if(!id || !(ep >= 1) || !isFinite(t) || t < 0 || !isFinite(dur) || dur <= 0 || t > dur + 5) return false;
      var o = readPos();
      o[id] = {ep: Math.floor(ep), t: Math.floor(t), dur: Math.floor(dur), lang: language === 'dub' ? 'dub' : 'sub', at: now()};
      var ids = Object.keys(o);
      if(ids.length > MAX_ENTRIES){ ids.sort(function(a,b){ return o[a].at - o[b].at; }); ids.slice(0, ids.length - MAX_ENTRIES).forEach(function(k){ delete o[k]; }); }
      lsSet(KEY_POS, JSON.stringify(o));
      return true;
    }
    // Where to resume: the saved spot, unless it is within 30 s of the end (then start the next
    // episode) or in the first 10 s (then just start over).
    function resumeAt(aniId){
      var r = readPos()[posKey(aniId)]; if(!r) return null;
      if(r.dur - r.t < 30){ var nx = step(aniId, r.ep, 1); return nx ? {ep: nx.ep, t: 0, lang: nx.lang} : {ep: r.ep, t: 0, lang: r.lang}; }
      return {ep: r.ep, t: r.t < 10 ? 0 : r.t, lang: r.lang};
    }

    function autoplay(){ return lsGet(KEY_AUTO) !== '0'; }
    function setAutoplay(on){ lsSet(KEY_AUTO, on ? '1' : '0'); return autoplay(); }
    // Saved position for this exact episode (0 if none, if it is under 10 s in, or within 30 s of the end).
    function posFor(aniId, ep){
      var r = readPos()[posKey(aniId)];
      if(!r || r.ep !== Number(ep) || r.dur - r.t < 30 || r.t < 10) return 0;
      return r.t;
    }
    function hasSources(){ return adapters.length > 0; }
    // What a playback source itself says it has (an adapter may offer has(aniId, ep, lang) -> true|false|null and ready()).
    // true/false is the source's own answer; null means unknown. This is what lets Sub/Dub work with no backend episode list.
    function srcHas(aniId, ep, language){
      var seen = null;
      for(var i = 0; i < adapters.length; i++){
        var a = adapters[i]; if(typeof a.has !== 'function') continue;
        var r = null; try{ r = a.has(aniId, ep, language); }catch(e){}
        if(r === true) return true; if(r === false) seen = false;
      }
      return seen;
    }
    function srcReady(aniId){ return Promise.all(adapters.map(function(a){ try{ return Promise.resolve(typeof a.ready === 'function' ? a.ready(aniId) : null).catch(function(){ return null; }); }catch(e){ return null; } })); }
    function unregisterSource(id){ var n = adapters.length; adapters = adapters.filter(function(x){ return x.id !== id; }); return adapters.length < n; }

    // ── Playback sources ──────────────────────────────────────────────────────
    // Which adapters may supply video is decided here, not by whatever a backend
    // returns. An adapter must declare itself authorized and implement
    // resolve(aniId, ep, lang) -> Promise<{kind:'hls'|'mp4'|'embed', url, subtitles?}|null>.
    // None are registered: Anivexa's own stream/embed fields are never read, and no
    // adapter here decrypts or bypasses anything.
    function registerSource(a){
      if(!a || a.authorized !== true || typeof a.resolve !== 'function' || !a.id) return false;
      if(adapters.some(function(x){ return x.id === a.id; })) return false;
      adapters.push(a); return true;
    }
    // https anywhere; plain http only for a local development host.
    function okUrl(u){ return typeof u === 'string' && (/^https:\/\//i.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(u)); }
    // Sources are tried in a useful order: the ones that say they have this episode in the wanted language first,
    // then the ones that cannot say, then the ones that say they do not (they may still offer the other language).
    // `skip` lists source ids to leave out, which is how the player moves on from one that failed or was low quality.
    function resolveSource(aniId, ep, language, skip){
      return srcReady(aniId).then(function(){ return resolveNow(aniId, ep, language, skip); });
    }
    function prefSrc(){ var v = lsGet('avx_prefsrc') || ''; return /^[a-z0-9-]{1,20}$/.test(v) ? v : ''; }
    function setPrefSrc(id){ lsSet('avx_prefsrc', /^[a-z0-9-]{1,20}$/.test(String(id)) ? String(id) : ''); }
    // The sources that are on, in the order they are tried, each with its own answer for one episode and language.
    function sourceList(aniId, ep, language){ return adapters.map(function(a){ var r = null; try{ r = typeof a.has === 'function' ? a.has(aniId, ep, language) : null; }catch(e){} return {id: a.id, name: String(a.name || a.id), has: r}; }); }
    function resolveNow(aniId, ep, language, skip){
      var l = srcHas(aniId, ep, language) === true ? language : (lang(aniId, ep).use || language);   // a language the source itself lists wins
      var y = [], u = [], n = [];
      adapters.forEach(function(a){
        if(skip && skip.indexOf(a.id) >= 0) return;
        var r = null; try{ r = typeof a.has === 'function' ? a.has(aniId, ep, l) : null; }catch(e){}
        (r === true ? y : r === false ? n : u).push(a);
      });
      var pf = prefSrc(), first = function(L){ return L.filter(function(a){ return a.id === pf; }).concat(L.filter(function(a){ return a.id !== pf; })); };   // the source the user picked in the player leads its group
      var list = first(y).concat(first(u), n), i = 0;
      function next(){
        if(i >= list.length) return Promise.resolve(null);   // nothing authorized: the caller falls back
        var a = list[i++];
        return Promise.resolve().then(function(){ return a.resolve(aniId, ep, l); }).then(function(r){
          var ok = r && /^(hls|mp4|embed)$/.test(r.kind) && okUrl(r.url);
          var subs = ok && Array.isArray(r.subtitles) ? r.subtitles.filter(function(t){ return t && okUrl(t.url); }).slice(0, 12).map(function(t){ return {url: t.url, label: String(t.label || t.lang || 'Subtitles').slice(0, 40), lang: String(t.lang || '').slice(0, 12)}; }) : [];
          return ok ? {kind: r.kind, url: r.url, subtitles: subs, by: a.id, name: String(a.name || a.id).slice(0, 30), sandbox: r.sandbox !== false, crop: (typeof r.crop === 'number' && r.crop >= 0 && r.crop <= 80) ? r.crop : null, resume: r.resume === 'vidrift' ? 'vidrift' : '', hello: r.hello === 'animepapa' ? 'animepapa' : '', lang: (r.lang === 'sub' || r.lang === 'dub') ? r.lang : l, startParam: (typeof r.startParam === 'string' && /^\w{1,20}$/.test(r.startParam)) ? r.startParam : ''} : next();
        }, next);
      }
      return next();
    }

    return {autoplay: autoplay, setAutoplay: setAutoplay, posFor: posFor, hasSources: hasSources, pref: pref, setPref: setPref, lang: lang, langs: langs, step: step, savePos: savePos, resumeAt: resumeAt, registerSource: registerSource, sourceList: sourceList, prefSrc: prefSrc, setPrefSrc: setPrefSrc, sourceNames: function(){ return adapters.map(function(a){ return String(a.name || ''); }); }, unregisterSource: unregisterSource, srcHas: srcHas, srcReady: srcReady, resolveSource: resolveSource,
            enabled: enabled, base: base, peek: peek, resolve: resolve, prime: prime, pending: pending,
            _parseEpisodes: parseEpisodes, _parseMap: parseMap};
  }

  // ═════════════════════════════════════════════════════════════════════════════
  // In-app player. Plays ONLY what core.resolveSource() returns, and that is only
  // what an authorized adapter supplied (none are registered by default). With no
  // adapter, play() returns false at once and the app's own Watch routing runs
  // exactly as before. E supplies the app hooks so the player can be driven in tests.
  // E = {document, window, find(id), mark(id,ep), say(msg), fallback(a,ep)}
  // ═════════════════════════════════════════════════════════════════════════════
  var CSS = [
    '.avx-pl{position:fixed;inset:0;z-index:100000;background:#000;color:var(--t1,#fff);font-family:var(--fb,system-ui,sans-serif);user-select:none;-webkit-user-select:none;touch-action:manipulation}',
    '.avx-pl video,.avx-pl iframe{position:absolute;inset:0;width:100%;height:100%;border:0;background:#000;object-fit:contain}',
    '.avx-tap{position:absolute;inset:0;z-index:2}',
    '.avx-top,.avx-bot{position:absolute;left:0;right:0;z-index:3;padding:10px 14px;display:flex;align-items:center;gap:10px;transition:opacity .2s;background:linear-gradient(180deg,rgba(0,0,0,.75),rgba(0,0,0,0))}',
    '.avx-top{top:0;padding-top:max(10px,env(safe-area-inset-top))}',
    '.avx-top,.avx-bot{padding-left:max(14px,env(safe-area-inset-left));padding-right:max(14px,env(safe-area-inset-right))}',
    '.avx-bot{bottom:0;flex-wrap:wrap;background:linear-gradient(0deg,rgba(0,0,0,.8),rgba(0,0,0,0));padding-bottom:max(12px,env(safe-area-inset-bottom))}',
    '.avx-pl.idle .avx-top,.avx-pl.idle .avx-bot{opacity:0;pointer-events:none}',
    '.avx-pl.idle{cursor:none}',
    '.avx-ttl{flex:1;min-width:0;font-weight:700;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.avx-ttl small{display:block;font-weight:500;font-size:12px;color:var(--t2,#bbb)}',
    '.avx-b{background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.18);color:inherit;border-radius:10px;min-width:40px;height:40px;padding:0 10px;display:inline-flex;align-items:center;justify-content:center;gap:6px;font:inherit;font-size:13px;cursor:pointer}',
    '.avx-b:hover{background:rgba(255,255,255,.2)}',
    '.avx-b[disabled]{opacity:.35;cursor:default}',
    '.avx-b.on{background:var(--ag,rgba(255,255,255,.2));border-color:var(--a,#fff);color:var(--a,#fff)}',
    '.avx-b svg{width:20px;height:20px;fill:currentColor}',
    '.avx-lang{display:inline-flex;gap:0}','.avx-pl.live .avx-lang{display:none}',
    '.avx-lang .avx-b{border-radius:0;min-width:48px}',
    '.avx-lang .avx-b:first-child{border-radius:10px 0 0 10px}',
    '.avx-lang .avx-b:last-child{border-radius:0 10px 10px 0}',
    '.avx-seek{flex:1 1 100%;display:flex;align-items:center;gap:10px;font-size:12px;font-variant-numeric:tabular-nums}',
    '.avx-seek input{flex:1;accent-color:var(--a,#fff);height:28px}',
    '.avx-vol{width:84px;accent-color:var(--a,#fff)}',
    '.avx-sp{flex:1}',
    '.avx-spin,.avx-err,.avx-note,.avx-hint{position:absolute;z-index:4}',
    '.avx-spin{left:50%;top:50%;width:46px;height:46px;margin:-23px;border:4px solid rgba(255,255,255,.25);border-top-color:var(--a,#fff);border-radius:50%;animation:avxs 1s linear infinite;display:none}',
    '.avx-pl.busy .avx-spin{display:block}',
    '@keyframes avxs{to{transform:rotate(360deg)}}',
    '.avx-err{left:50%;top:50%;transform:translate(-50%,-50%);max-width:min(440px,88vw);background:rgba(20,20,24,.94);border:1px solid rgba(255,255,255,.18);border-radius:14px;padding:18px;text-align:center;display:none}',
    '.avx-pl.failed .avx-err{display:block}',
    '.avx-err p{margin:0 0 12px;line-height:1.4}',
    '.avx-err .avx-b{margin:3px}',
    '.avx-nab{display:none}.avx-err.na .avx-nab{display:flex;flex-direction:column;gap:8px}.avx-err.na>.avx-b{display:none}.avx-nab .avx-b{width:100%;justify-content:center;margin:0}',
    '.avx-b.na{opacity:.45}',
    '.avx-note{left:50%;top:64px;transform:translateX(-50%);background:rgba(20,20,24,.92);border:1px solid rgba(255,255,255,.18);border-radius:999px;padding:6px 14px;font-size:13px;display:none;max-width:90vw;text-align:center}',
    '.avx-hint{top:50%;margin-top:-26px;width:104px;height:52px;border-radius:26px;background:rgba(0,0,0,.55);display:none;align-items:center;justify-content:center;font-weight:700;font-size:15px}',
    '.avx-hint.l{left:12%}.avx-hint.r{right:12%}.avx-hint.on{display:flex}',
    '.avx-menu{position:absolute;right:14px;bottom:86px;z-index:5;background:rgba(20,20,24,.96);border:1px solid rgba(255,255,255,.18);border-radius:12px;padding:6px;min-width:170px;display:none}',
    '.avx-menu.on{display:block}',
    '.avx-menu button{display:block;width:100%;text-align:left;background:none;border:0;color:inherit;font:inherit;font-size:14px;padding:9px 12px;border-radius:8px;cursor:pointer}',
    '.avx-menu button:hover,.avx-menu button.on{background:var(--ag,rgba(255,255,255,.14))}',
    '.avx-menu button.on{color:var(--a,#fff)}',
    '.avx-prov{position:absolute;inset:0;z-index:1}',
    // A provider draws its own title and controls, so for an embed the page is laid out as a watch page:
    // our bar on top, the provider's player in a 16:9 box under it, our episode buttons below it.
    '.avx-pl.emb{display:flex;flex-direction:column;background:var(--bg,#000)}',
    '.avx-pl.emb .avx-top{order:1}.avx-pl.emb .avx-stage{order:2}.avx-pl.emb .avx-bot{order:3}',
    '.avx-pl.emb .avx-top{position:relative;flex:none;background:var(--bg,#000);padding-top:max(10px,env(safe-area-inset-top));opacity:1!important;pointer-events:auto!important}',
    // The provider draws its own title across the top of its picture; ours is already in the bar. The frame is
    // pushed up by --avx-crop inside a clipped box, so that row falls outside. Its controls (bottom) stay put.
    '.avx-pl.emb{--avx-crop:44px}',
    '.avx-pl.emb .avx-stage{position:relative;flex:none;width:100%;height:max(180px,min(calc(100vw * 9 / 16 - var(--avx-crop)),calc(100vh - 340px)));overflow:hidden;background:#000}',
    '.avx-pl.emb .avx-prov{position:absolute;left:0;top:calc(-1 * var(--avx-crop));width:100%;height:calc(100% + var(--avx-crop));border:0;background:#000}',
    '.avx-pl.emb .avx-bot{position:relative;flex:none;justify-content:flex-start;gap:10px;padding:14px 14px 8px;background:var(--bg,#000);opacity:1!important;pointer-events:auto!important}',
    '.avx-pl.emb .avx-seek,.avx-pl.emb .avx-bot [data-a="pp"],.avx-pl.emb .avx-bot [data-a="mute"],.avx-pl.emb .avx-vol,.avx-pl.emb .avx-bot [data-a="cc"]{display:none}',
    '.avx-pl.emb .avx-bot .avx-b{min-width:48px;height:46px}',
    '.avx-pl.emb .avx-note{top:auto;bottom:max(24px,env(safe-area-inset-bottom))}.avx-pl.emb.full .avx-note{display:none!important}',
    '.avx-help{display:none}',
    '.avx-pl.emb .avx-help{display:flex;order:4;align-items:center;gap:6px;flex-wrap:wrap;padding:0 14px 10px;font-size:12.5px;color:var(--t2,#999)}',
    '.avx-help button{background:none;border:0;color:var(--a,#fff);font:inherit;font-size:12.5px;padding:6px 8px;border-radius:8px;cursor:pointer;text-decoration:underline;text-underline-offset:3px}',
    '.avx-pl.emb.full .avx-help,.avx-pl.emb .avx-help{}',
    '.avx-now{display:none}',
    '.avx-eps,.avx-info,.avx-keys{display:none}',
    // Episodes: a header (count, Sub/Dub filter, list or grid), a search field on long shows, then the list.
    '.avx-pl.emb .avx-eps{display:block;order:5;flex:1;min-height:0;overflow-y:auto;padding:4px 14px max(16px,env(safe-area-inset-bottom));background:var(--bg,#000)}',
    '.avx-eph{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:6px 2px 8px;background:var(--bg,#000)}',
    '.avx-epht{flex:1;min-width:0;font-family:var(--fd,inherit);font-weight:700;font-size:17px}.avx-epht small{font-family:var(--fb,inherit);font-weight:500;font-size:12px;color:var(--t2,#999);margin-left:6px;font-variant-numeric:tabular-nums}',
    '.avx-seg{display:inline-flex;border:1px solid var(--bn,rgba(255,255,255,.09));border-radius:10px;overflow:hidden}',
    '.avx-seg button{background:none;border:0;color:var(--t2,#999);font:inherit;font-size:12px;font-weight:600;height:30px;min-width:34px;padding:0 9px;display:inline-flex;align-items:center;justify-content:center;cursor:pointer}',
    '.avx-seg button:hover{color:var(--t1,#fff)}.avx-seg button[aria-pressed="true"]{background:var(--bg3,rgba(255,255,255,.1));color:var(--t1,#fff)}',
    '.avx-seg svg{width:16px;height:16px;fill:currentColor}',
    '.avx-eq{display:block;width:100%;box-sizing:border-box;height:38px;margin:0 0 8px;padding:0 12px;border:1px solid var(--bn,rgba(255,255,255,.09));border-radius:10px;background:none;color:inherit;font:inherit;font-size:15px;user-select:text;-webkit-user-select:text;-webkit-appearance:none;appearance:none}',
    '.avx-eq::placeholder{color:var(--t2,#999)}.avx-eq:focus{outline:none;border-color:var(--a,#fff)}',
    '.avx-epe{margin:16px 2px;font-size:13px;color:var(--t2,#999)}',
    '.avx-eps [hidden]{display:none!important}',
    // Comments: always under the episode list, per episode, only between WatchList friends.
    '.avx-cmgo{background:none;border:0;color:var(--a,#fff);font:inherit;font-size:12.5px;font-weight:600;padding:6px 2px;cursor:pointer}',
    '.avx-cm{margin:18px 0 4px;padding:12px 2px 0;border-top:1px solid var(--bn,rgba(255,255,255,.09))}.avx-cm h4{margin:0 0 2px;font-family:var(--fd,inherit);font-weight:700;font-size:17px}.avx-cm h4 small{font-family:var(--fb,inherit);font-weight:500;font-size:12px;color:var(--t2,#999);margin-left:6px}',
    '.avx-cmh{margin:0 0 10px;font-size:12.5px;line-height:1.4;color:var(--t2,#999)}',
    '.avx-cmf textarea{display:block;width:100%;box-sizing:border-box;min-height:42px;max-height:120px;resize:none;padding:10px 12px;border:1px solid var(--bn,rgba(255,255,255,.09));border-radius:12px;background:none;color:inherit;font:inherit;font-size:16px;line-height:1.3;user-select:text;-webkit-user-select:text;-webkit-appearance:none;appearance:none}',
    '.avx-cmf textarea::placeholder,.avx-cmt::placeholder{color:var(--t2,#999)}.avx-cmf textarea:focus,.avx-cmt:focus{outline:none;border-color:var(--a,#fff)}',
    '.avx-cmo{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:8px 0 12px}.avx-cmo .avx-b{height:36px;min-width:36px;padding:0 10px;font-size:12.5px}.avx-cmo .avx-b[aria-pressed="true"]{border-color:var(--a,#fff);color:var(--a,#fff)}',
    '.avx-cmt{width:62px;box-sizing:border-box;height:36px;padding:0 8px;border:1px solid var(--bn,rgba(255,255,255,.09));border-radius:10px;background:none;color:inherit;font:inherit;font-size:14px;font-variant-numeric:tabular-nums;text-align:center;user-select:text;-webkit-user-select:text;-webkit-appearance:none;appearance:none}',
    '.avx-cmo .avx-cmsend{margin-left:auto;padding:0 16px;font-weight:700;font-size:14px;background:var(--a,#fff);border-color:var(--a,#fff);color:var(--bg,#000)}.avx-cmo .avx-cmsend[disabled]{opacity:.45}',
    '.avx-cmpv{position:relative;display:inline-block;margin:8px 0 0}.avx-cmpv img{display:block;max-width:140px;max-height:100px;border-radius:10px}.avx-cmpv button{position:absolute;top:4px;right:4px;width:26px;height:26px;border-radius:50%;border:0;background:rgba(0,0,0,.7);color:#fff;font-size:15px;line-height:1;cursor:pointer}',
    '.avx-cmi{padding:10px 0;border-top:1px solid var(--bn,rgba(255,255,255,.09))}.avx-cmi header{display:flex;align-items:baseline;gap:8px;font-size:12px;color:var(--t2,#999)}.avx-cmi header b{font-size:13.5px;color:var(--t1,#fff);font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.avx-cmi header .avx-cmat{background:none;border:0;padding:6px 2px;font:inherit;font-size:12px;font-variant-numeric:tabular-nums;color:var(--a,#fff);text-decoration:underline;cursor:pointer}.avx-cmi header [data-a="cmdel"]{margin-left:auto;background:none;border:0;color:var(--t2,#999);font:inherit;font-size:12px;padding:6px 4px;cursor:pointer}.avx-cmi header [data-a="cmdel"]:hover{color:var(--t1,#fff)}',
    '.avx-cmb{position:relative;margin-top:3px}.avx-cmb p{margin:0;font-size:14.5px;line-height:1.4;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text}.avx-cmb img{display:block;max-width:100%;max-height:280px;border-radius:10px;margin-top:6px;background:var(--bg3,rgba(255,255,255,.07))}.avx-cmb .ph{width:160px;height:100px;border-radius:10px;margin-top:6px;background:var(--bg3,rgba(255,255,255,.07))}',
    // A spoiler is blurred until its reader asks for it.
    '.avx-cmb.sp>*:not(.avx-cmr){filter:blur(9px);user-select:none;-webkit-user-select:none;pointer-events:none}.avx-cmb.sp{min-height:40px;overflow:hidden;border-radius:10px}',
    '.avx-cmr{display:none}.avx-cmb.sp .avx-cmr{display:flex;position:absolute;inset:0;align-items:center;justify-content:center;background:rgba(0,0,0,.25);border:0;border-radius:10px;color:var(--t1,#fff);font:inherit;font-size:13px;font-weight:700;cursor:pointer}',
    '.avx-cme{margin:10px 0;font-size:13px;line-height:1.45;color:var(--t2,#999)}',
    '.avx-srcp{margin:18px 0 4px;padding:12px 2px 0;border-top:1px solid var(--bn,rgba(255,255,255,.09))}',
    '.avx-srcp h4{margin:0 0 2px;font-family:var(--fd,inherit);font-weight:700;font-size:17px}.avx-srcp p{margin:0 0 10px;font-size:12.5px;line-height:1.4;color:var(--t2,#999)}',
    '.avx-srcl{display:flex;flex-wrap:wrap;gap:8px}',
    '.avx-srcl .avx-b{height:40px;padding:0 14px;border-color:transparent;background:var(--bg3,rgba(255,255,255,.07));color:var(--t1,#fff);font-size:14px}',
    '.avx-srcl .avx-b.on{background:var(--a,#fff);border-color:var(--a,#fff);color:var(--bg,#000);font-weight:700}',
    '.avx-srcl .avx-b.na:not(.on){opacity:.5}',
    '.avx-srcl .avx-b[data-a="srcs"]{background:none;border-color:var(--bn,rgba(255,255,255,.14));color:var(--t2,#bbb)}',
    // When the row would not fit under the episodes (a long list, or a phone held sideways) it is a button in the control bar instead.
    '.avx-srcb{display:none!important;max-width:150px}.avx-pl.emb.srcbar .avx-srcb{display:inline-flex!important;gap:6px;padding:0 12px;font-size:13.5px}',
    '.avx-srcb span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.avx-srcb svg{width:12px;height:12px;fill:currentColor;flex:none}',
    '.avx-pl.emb.srcbar .avx-srcp{display:none}.avx-pl.emb.full .avx-srcb{display:none!important}',
    // Held sideways there is room in the bar, so the sources are listed there outright; the button and menu are for when they would not fit.
    '.avx-srci{display:none}.avx-pl.emb.srcbar.srcin .avx-srci{display:flex;gap:6px;flex:0 1 auto;min-width:0;overflow:hidden}.avx-pl.emb.srcbar.srcin .avx-srcb{display:none!important}.avx-pl.emb.full .avx-srci{display:none!important}',
    '.avx-srci .avx-b{flex:none;padding:0 11px;font-size:13px;border-color:transparent;background:var(--bg3,rgba(255,255,255,.07));color:var(--t1,#fff)}.avx-srci .avx-b.on{background:var(--a,#fff);border-color:var(--a,#fff);color:var(--bg,#000);font-weight:700}.avx-srci .avx-b.na:not(.on){opacity:.5}',
    '.avx-pl.emb.srcbar .avx-bot{flex-wrap:nowrap}.avx-pl.emb.srcbar .avx-bot>.avx-b{flex:none}.avx-pl.emb.srcbar .avx-bot>.avx-srcb{flex:0 1 auto;min-width:44px}',   // one row always: the source name gives way first
    '@media (max-width:430px){.avx-pl.emb.srcbar .avx-bot{gap:6px}.avx-pl.emb.srcbar .avx-srcb{padding:0 9px}}',
    '@media (max-width:350px){.avx-pl.emb.srcbar .avx-bot{gap:4px;padding-left:8px;padding-right:8px}.avx-pl.emb.srcbar .avx-bot [data-a="auto"]{padding:0 8px;font-size:12px}}',
    '.avx-epl{display:grid;grid-template-columns:repeat(auto-fill,minmax(54px,1fr));gap:8px;align-content:start}',
    '.avx-epl .avx-b[data-e]{min-width:0;height:40px;padding:0;border-color:transparent;background:var(--bg3,rgba(255,255,255,.07));color:var(--t2,#bbb);font-variant-numeric:tabular-nums}',
    '.avx-epl .avx-b[data-e].on{background:var(--a,#fff);border-color:var(--a,#fff);color:var(--bg,#000);font-weight:700}',
    '.avx-epl .avx-b[data-e].seen:not(.on){opacity:.55}',
    // Rows: a still (or the number) beside the episode's name. An episode without its own still shows the cover, dimmed, under its number.
    '.avx-epl.rows{grid-template-columns:minmax(0,1fr);gap:2px}',
    '.avx-ep{display:flex;align-items:center;gap:12px;width:100%;min-width:0;padding:6px;border:0;border-radius:10px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}',
    '.avx-ep:hover{background:var(--bg3,rgba(255,255,255,.07))}',
    '.avx-ep.on{background:var(--ag,rgba(255,255,255,.14))}',
    '.avx-eth{position:relative;flex:none;width:112px;aspect-ratio:16/9;border-radius:6px;overflow:hidden;background:var(--bg3,rgba(255,255,255,.07));display:flex;align-items:center;justify-content:center;color:var(--t2,#bbb);font-weight:700;font-size:15px;font-variant-numeric:tabular-nums}',
    '.avx-eth img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}',
    '.avx-eth b{position:relative}.avx-eth:not(.gen) img+b{display:none}.avx-eth.gen img{opacity:.3}',
    '.avx-epl.noart .avx-eth{width:44px;aspect-ratio:1}',
    // the one playing: its still dims under a play mark; a saved position shows as a line along the bottom of the still
    '.avx-ep.on .avx-eth img{opacity:.35}.avx-ep.on .avx-eth b{display:none!important}',
    '.avx-ep.on .avx-eth::after{content:"";position:relative;border-style:solid;border-width:7px 0 7px 12px;border-color:transparent transparent transparent var(--a,#fff)}',
    '.avx-epp{position:absolute;left:0;bottom:0;height:3px;background:var(--a,#fff)}',
    '.avx-etx{min-width:0;display:flex;flex-direction:column;gap:2px}',
    '.avx-etx small{font-size:12px;color:var(--t2,#999);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.avx-etx b{font-size:14px;font-weight:600;line-height:1.3;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}',
    '.avx-ep.on .avx-etx b{color:var(--a,#fff)}',
    '.avx-ep.seen:not(.on) .avx-eth img{opacity:.4}.avx-ep.seen:not(.on) .avx-etx{opacity:.6}',
    '.avx-lb,.avx-pl [data-a="theater"],.avx-pl [data-a="keys"]{display:none}',
    // Keyboard shortcuts card
    '.avx-keys{position:absolute;z-index:6;left:50%;top:50%;transform:translate(-50%,-50%);width:min(340px,88vw);background:var(--bg2,rgba(20,20,24,.97));border:1px solid var(--bn,rgba(255,255,255,.18));border-radius:14px;padding:16px 18px}',
    '.avx-keys.on{display:block}',
    '.avx-keys h3{margin:0 0 10px;font-family:var(--fd,inherit);font-size:17px;font-weight:700}',
    '.avx-keys dl{margin:0;display:grid;grid-template-columns:auto 1fr;gap:8px 14px;align-items:center;font-size:13px}.avx-keys dd{margin:0;color:var(--t2,#bbb)}',
    '.avx-keys kbd{display:inline-block;min-width:22px;padding:2px 6px;border:1px solid var(--bn,rgba(255,255,255,.18));border-radius:6px;font:inherit;font-size:12px;font-weight:600;text-align:center}',
    // A phone held sideways: the video fills the left, the episodes run down a slim column on the right.
    '@media (orientation:landscape) and (max-height:520px){.avx-pl.emb{display:grid;padding-left:env(safe-area-inset-left);grid-template-columns:minmax(0,1fr) calc(232px + env(safe-area-inset-right));grid-template-rows:auto minmax(0,1fr) auto}.avx-pl.emb .avx-top{grid-column:1;grid-row:1;padding:max(6px,env(safe-area-inset-top)) 14px 6px}.avx-pl.emb .avx-stage{grid-column:1;grid-row:2;width:auto;height:auto;min-height:0}.avx-pl.emb .avx-bot{grid-column:1;grid-row:3;padding:6px 14px max(6px,env(safe-area-inset-bottom))}.avx-pl.emb .avx-bot .avx-b{height:36px}.avx-pl.emb .avx-help{display:none}.avx-pl.emb .avx-eps{grid-column:2;grid-row:1/-1;padding:max(6px,env(safe-area-inset-top)) max(10px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) 10px}.avx-eth{width:76px}.avx-etx b{-webkit-line-clamp:1}.avx-eq,.avx-seg{display:none}}',
    // A desktop window is a watch page: the video in the middle with a labelled toolbar under it, the episodes down the
    // right, and (when there is room) what the show is down the left. Theater mode gives the video the whole width.
    '@media (min-width:1000px) and (min-height:521px){',
    '.avx-pl.emb{--avx-side:380px;--avx-iw:0px;--avx-ml:14px;--avx-sh:max(180px,min(calc((100vw - var(--avx-side) - var(--avx-iw) - var(--avx-ml)) * 9 / 16 - var(--avx-crop)),calc(100vh - 204px)));display:grid;grid-template-columns:var(--avx-iw) minmax(0,1fr) var(--avx-side);grid-template-rows:auto auto auto auto minmax(0,1fr)}',
    '.avx-pl.emb .avx-top{grid-column:1/-1;grid-row:1}',
    '.avx-pl.emb .avx-stage{grid-column:2;grid-row:2;width:auto;height:var(--avx-sh);margin-left:var(--avx-ml);border-radius:10px}',
    '.avx-pl.emb .avx-bot{grid-column:2;grid-row:3;gap:2px;padding:8px 4px 8px calc(var(--avx-ml) - 10px + 4px);margin-left:0;border-bottom:1px solid var(--bn,rgba(255,255,255,.09))}',
    '.avx-pl.emb .avx-bot .avx-b{min-width:0;height:36px;padding:0 10px;gap:8px;background:none;border-color:transparent;font-size:13px;font-weight:600}',
    '.avx-pl.emb .avx-bot .avx-b:hover:not([disabled]){background:var(--bg3,rgba(255,255,255,.07))}',
    '.avx-pl.emb .avx-bot .avx-b.on{color:var(--a,#fff)}',
    '.avx-pl.emb .avx-bot .avx-b svg{width:18px;height:18px}',
    '.avx-pl.emb .avx-lb{display:inline}',
    '.avx-pl.emb [data-a="theater"],.avx-pl.emb [data-a="keys"]{display:inline-flex}',
    '.avx-pl.emb .avx-help{grid-column:2;grid-row:4;padding:14px 14px 14px calc(var(--avx-ml) + 4px);gap:4px;flex-wrap:nowrap}',
    '.avx-pl.emb .avx-now{display:flex;flex-direction:column;gap:2px;flex:1;min-width:0}',
    '.avx-now small{font-size:12px;color:var(--t2,#999)}.avx-now b{font-size:15px;font-weight:600;color:var(--t1,#fff);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.avx-pl.emb .avx-eps{grid-column:3;grid-row:2/-1;min-height:0;padding-top:0}',
    '.avx-pl.emb .avx-eph{position:sticky;top:0;z-index:2;padding-top:0}',
    '.avx-pl.emb .avx-spin{left:calc(var(--avx-iw) + var(--avx-ml) + (100% - var(--avx-side) - var(--avx-iw) - var(--avx-ml)) / 2);top:calc(60px + var(--avx-sh) / 2)}',
    '.avx-pl.emb .avx-keys{left:calc(var(--avx-iw) + var(--avx-ml) + (100% - var(--avx-side) - var(--avx-iw) - var(--avx-ml)) / 2)}',
    '.avx-pl.emb .avx-note{left:calc(var(--avx-iw) + var(--avx-ml) + (100% - var(--avx-side) - var(--avx-iw) - var(--avx-ml)) / 2);max-width:calc(100% - var(--avx-side) - var(--avx-iw) - var(--avx-ml) - 28px)}',
    '.avx-pl.emb.theater{--avx-sh:max(180px,min(calc(100vw * 9 / 16 - var(--avx-crop)),calc(100vh - 114px)));display:flex;overflow-y:auto}',
    '.avx-pl.emb.theater .avx-stage{width:100%;margin-left:0;border-radius:0}',
    '.avx-pl.emb.theater .avx-bot{padding-left:8px;padding-right:8px}.avx-pl.emb.theater .avx-help{padding-left:18px}',
    '.avx-pl.emb.theater .avx-eps{flex:none;overflow:visible;padding-top:4px}',
    '.avx-pl.emb.theater .avx-epl.rows{grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:2px 12px}',
    '.avx-pl.emb.theater .avx-eph{position:static}.avx-pl.emb.theater .avx-eq{max-width:380px}',
    '.avx-pl.emb.theater .avx-spin,.avx-pl.emb.theater .avx-keys,.avx-pl.emb.theater .avx-note{left:50%}.avx-pl.emb.theater .avx-note{max-width:90vw;position:fixed}',
    '.avx-pl.emb.full .avx-stage{margin:0;border-radius:0}',
    '}',
    '@media (min-width:1320px) and (min-height:521px){',
    '.avx-pl.emb:not(.theater){--avx-iw:296px;--avx-ml:0px}',
    '.avx-pl.emb:not(.theater):not(.full) .avx-info{display:block;grid-column:1;grid-row:2/-1;min-height:0;overflow-y:auto;padding:0 20px 20px 14px}',
    '.avx-pl.emb:not(.theater) .avx-bot{padding-left:0}.avx-pl.emb:not(.theater) .avx-help{padding-left:10px}',
    '.avx-icv{display:block;width:168px;aspect-ratio:2/3;object-fit:cover;border-radius:6px;margin:0 auto 14px;background:var(--bg3,rgba(255,255,255,.07))}',
    '.avx-info h2{margin:0;font-family:var(--fd,inherit);font-size:22px;font-weight:700;line-height:1.2;text-align:center;user-select:text;-webkit-user-select:text}',
    '.avx-ia{margin:4px 0 0;font-size:12px;color:var(--t2,#999);text-align:center}',
    '.avx-if{margin:10px 0 0;font-size:12px;color:var(--t2,#999);text-align:center;font-variant-numeric:tabular-nums}',
    '.avx-ip{margin:16px 0 0;padding:12px 0;border-top:1px solid var(--bn,rgba(255,255,255,.09));border-bottom:1px solid var(--bn,rgba(255,255,255,.09))}',
    '.avx-ip small{display:block;font-size:12px;color:var(--t2,#999)}.avx-ip b{display:block;margin-top:2px;font-size:15px;font-weight:600;font-variant-numeric:tabular-nums}',
    '.avx-ipb{display:block;height:3px;margin-top:10px;border-radius:99px;background:var(--bg3,rgba(255,255,255,.1));overflow:hidden}.avx-ipb i{display:block;height:100%;background:var(--a,#fff)}',
    '.avx-id{margin:14px 0 0;font-size:13px;line-height:1.5;color:var(--t1,#ddd);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:5;overflow:hidden;cursor:pointer;user-select:text;-webkit-user-select:text}.avx-id.open{display:block}',
    '.avx-info dl{margin:14px 0 0;display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 14px;font-size:13px}.avx-info dt{color:var(--t2,#999)}.avx-info dd{margin:0}',
    '}',
    '.avx-pl.emb.full .avx-eps,.avx-pl.emb.full .avx-help,.avx-pl.emb.full .avx-keys{display:none}',
    '.avx-exit{display:none;position:absolute;top:max(12px,env(safe-area-inset-top));right:max(12px,env(safe-area-inset-right));z-index:6}',
    '.avx-pl.emb.full .avx-top,.avx-pl.emb.full .avx-bot{display:none}',
    '.avx-pl.emb.full{background:#000}',
    '.avx-pl.emb.full .avx-stage{position:fixed;inset:0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);width:auto;height:auto;z-index:1}',
    // Fullscreen is landscape. Where the browser can lock the screen to landscape it does (Android); where it cannot (iPhone
    // Safari) and the phone is held upright, the player is turned a quarter turn to fill the screen sideways.
    '@media (orientation:portrait){.avx-pl.emb.full .avx-stage{inset:auto;top:0;left:0;width:calc(100vh - env(safe-area-inset-top) - env(safe-area-inset-bottom));width:calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom));height:100vw;transform-origin:0 0;transform:translate(100vw,env(safe-area-inset-top)) rotate(90deg)}.avx-pl.emb.full .avx-exit{top:0;left:0;right:auto;width:132px;justify-content:center;transform-origin:0 0;transform:translateX(100vw) rotate(90deg) translate(calc(100dvh - 144px - env(safe-area-inset-bottom)),12px)}}',
    '.avx-pl.emb.full .avx-exit{display:inline-flex}'
  ].join('\n');
  var I = {
    play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
    prev: '<svg viewBox="0 0 24 24"><path d="M6 6h2v12H6zM9.5 12 18 18V6z"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/></svg>',
    back: '<svg viewBox="0 0 24 24"><path d="M15.4 5.4 14 4l-8 8 8 8 1.4-1.4L8.8 12z"/></svg>',
    cc: '<svg viewBox="0 0 24 24"><path d="M19 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zM11 11H9.5v-.5h-2v3h2V13H11v1a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1zm7 0h-1.5v-.5h-2v3h2V13H18v1a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1z"/></svg>',
    keys: '<svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="M3 6h18v12H3zm2 2v8h14V8zm2 2h2v2H7zm4 0h2v2h-2zm4 0h2v2h-2zm-7 3h8v2H8z"/></svg>',
    list: '<svg viewBox="0 0 24 24"><path d="M4 6h4v4H4zm6 1h10v2H10zM4 14h4v4H4zm6 1h10v2H10z"/></svg>',
    grid: '<svg viewBox="0 0 24 24"><path d="M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z"/></svg>',
    theater: '<svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="M3 6h18v12H3zm2 2v8h14V8z"/></svg>',
    full: '<svg viewBox="0 0 24 24"><path d="M5 5h5v2H7v3H5zm9 0h5v5h-2V7h-3zM5 14h2v3h3v2H5zm12 0h2v5h-5v-2h3z"/></svg>',
    vol: '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 4V5L7 9zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z"/></svg>',
    mute: '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 4V5L7 9zm13 .6L14.6 11 16 12.4 14.6 13.8 16 15.2l1.4-1.4 1.4 1.4 1.4-1.4-1.4-1.4 1.4-1.4-1.4-1.4-1.4 1.4z"/></svg>'
  };
  function fmt(t){ t = Math.max(0, Math.floor(t || 0)); var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60; return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (s < 10 ? '0' : '') + s; }
  function esc(x){ return String(x == null ? '' : x).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }

  function makePlayer(core, E){
    var doc = E.document, win = E.window, S = null;
    var LOAD_MS = 20000, SAVE_MS = 5000, HIDE_MS = 3000, MIN_Q = 720;   // a source reporting a best picture under MIN_Q is left for the next one

    function css(){ if(doc.getElementById('avx-css')) return; var s = doc.createElement('style'); s.id = 'avx-css'; s.textContent = CSS; doc.head.appendChild(s); }
    function q(sel){ return S && S.root.querySelector(sel); }

    function liveKey(a){
      try{
        var im = String((a.live && a.live.imdb) || a.imdb || ''), tv = +(a.live && a.live.tvId) || 0;
        if(/^tt\d{5,10}$/.test(im) && ((a.live && a.live.fmt) || a.fmt) === 'movie') return 'imdb:' + im;
        if(tv > 0) return 'tvm:' + tv;
      }catch(e){}
      return '';
    }
    function isLive(){ return !!(S && /^(imdb|tvm):/.test(String(S.a.aniId))); }
    function play(a, ep){
      if(!a || !core.hasSources()) return Promise.resolve(false);
      if(!a.aniId){   // a film or live-action show: keyed by its own database id, never an AniList id
        var k = liveKey(a); if(!k) return Promise.resolve(false);
        var c = {}; for(var p in a) c[p] = a[p]; c.aniId = k; a = c;
      }
      ep = Math.floor(Number(ep)) || 1;
      var l = core.lang(a.aniId, ep);
      return core.resolveSource(a.aniId, ep, core.pref()).then(function(src){
        if(!src) return false;                       // nothing authorized for this episode: existing routing runs
        open(a, ep, src);
        return true;
      }, function(){ return false; });
    }

    function open(a, ep, src){
      close(true); css();
      var root = doc.createElement('div'); root.className = 'avx-pl busy'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Player');
      root.innerHTML =
        '<div class="avx-stage"></div><div class="avx-tap"></div><div class="avx-spin"></div>' +
        '<div class="avx-hint l">\u2212 10 s</div><div class="avx-hint r">+ 10 s</div>' +
        '<div class="avx-note"></div>' +
        '<div class="avx-err"><p class="avx-errt"></p><div class="avx-nab"></div><button class="avx-b" data-a="retry">Try again</button><button class="avx-b" data-a="out">Use my usual source</button><button class="avx-b" data-a="close">Close</button></div>' +
        '<div class="avx-top"><button class="avx-b" data-a="close" aria-label="Back">' + I.back + '</button><div class="avx-ttl"></div>' +
        '<div class="avx-lang" role="group" aria-label="Language"><button class="avx-b" data-l="sub">Sub</button><button class="avx-b" data-l="dub">Dub</button></div></div>' +
        '<button class="avx-b avx-exit" data-a="fsx" aria-label="Exit fullscreen">Exit fullscreen</button><div class="avx-menu" role="menu"></div>' +
        '<div class="avx-bot"><div class="avx-seek"><span class="avx-cur">0:00</span><input class="avx-tl" type="range" min="0" max="1000" value="0" step="1" aria-label="Seek"><span class="avx-dur">0:00</span></div>' +
        '<button class="avx-b" data-a="prev" aria-label="Previous episode">' + I.prev + '<span class="avx-lb">Previous</span></button>' +
        '<button class="avx-b" data-a="pp" aria-label="Play or pause">' + I.play + '</button>' +
        '<button class="avx-b" data-a="nextep" aria-label="Next episode">' + I.next + '<span class="avx-lb">Next</span></button>' +
        '<button class="avx-b avx-srcb" data-a="srcm" aria-label="Source" aria-haspopup="menu" aria-expanded="false"><span></span><svg viewBox="0 0 24 24"><path d="M5 8h14l-7 9z"/></svg></button><div class="avx-srci" role="group" aria-label="Source"></div>' +
        '<button class="avx-b" data-a="mute" aria-label="Mute">' + I.vol + '</button><input class="avx-vol" type="range" min="0" max="1" step="0.05" value="1" aria-label="Volume">' +
        '<span class="avx-sp"></span>' +
        '<button class="avx-b" data-a="auto" aria-label="Autoplay next episode">Autoplay</button>' +
        '<button class="avx-b" data-a="cc" aria-label="Subtitles">' + I.cc + '</button>' +
        '<button class="avx-b" data-a="theater" aria-label="Theater mode" aria-pressed="false">' + I.theater + '<span class="avx-lb">Theater</span></button>' +
        '<button class="avx-b" data-a="keys" aria-label="Keyboard shortcuts" aria-expanded="false">' + I.keys + '<span class="avx-lb">Keys</span></button>' +
        '<button class="avx-b" data-a="fs" aria-label="Fullscreen">' + I.full + '<span class="avx-lb">Fullscreen</span></button></div>' +
        '<div class="avx-help"><div class="avx-now"><small>You are watching</small><b class="avx-nowt"></b></div><span>Trouble playing?</span><button data-a="reload">Reload</button><button data-a="tab">Open in tab</button><button data-a="diag">Copy details</button></div>' +
        '<div class="avx-eps" aria-label="Episodes"></div>' +
        '<aside class="avx-info" aria-label="About this show"></aside><div class="avx-keys" role="dialog" aria-label="Keyboard shortcuts"></div>';
      doc.body.appendChild(root);
      var st = S = {a: a, ep: ep, lang: src.lang, src: src, root: root, vid: null, hls: null, marked: false, lastSave: 0, timers: {}, taps: {t: 0, z: ''}, prevFocus: doc.activeElement, closed: false, subIdx: -1};
      wire(); try{ if(win.localStorage.getItem('avx_theater') === '1') theater(true, true); }catch(e){}
      root.classList.toggle('live', isLive());
      var at0 = core.posFor(a.aniId, ep); attach(src, at0); chrome();
      if(src.kind === 'embed' && at0 >= 10) note((src.startParam || src.resume) ? 'Resuming episode ' + ep + ' at ' + fmt(at0) + '.' : 'Your last timestamp was ' + fmt(at0) + '.', 6000);   // coming back to a show: say where it picks up
      core.srcReady(a.aniId).then(function(){ if(S === st) chrome(); });
      return S;
    }

    // Episode stepping. The backend's episode list drives it when there is one; an embed source without a
    // backend list steps by number, bounded by the show's known episode count (the provider reports a missing one).
    function epTotal(){
      var d = core.peek(S.a.aniId), it = null; try{ it = E.find(S.a.id); }catch(e){}
      return Math.max((d && d.total) | 0, (it && it.epTotal) | 0);
    }
    function stepEp(dir){
      var r = core.step(S.a.aniId, S.ep, dir); if(r) return r;
      if(S.src && S.src.kind === 'embed'){ var n = S.ep + dir, tot = epTotal(); if(n >= 1 && (!tot || n <= tot)) return {ep: n, lang: S.lang}; }
      return null;
    }
    // Theater mode (desktop): the video takes the full width, the episodes move under it. Remembered.
    function theater(on, quiet){
      if(!S) return; if(on == null) on = !S.root.classList.contains('theater');
      S.root.classList.toggle('theater', !!on);
      var b = q('[data-a="theater"]'); if(b){ b.classList.toggle('on', !!on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }
      if(!quiet){ try{ win.localStorage.setItem('avx_theater', on ? '1' : '0'); }catch(e){} }
    }
    // The episode list. A show with stills or episode titles gets rows (still, number, title); one with neither gets
    // numbered boxes. The header switches rows/boxes (remembered) and, when a show has both, filters to Sub or Dub.
    function meta(){ var st = S, m = null; try{ m = E.meta ? E.meta(S.a, function(){ if(S === st){ renderEps(); renderInfo(); } }) : null; }catch(e){} return m || {eps: {}, info: null}; }
    // Which source is playing, and a way to change it: under the episode list, or above it in the side column of a
    // phone held sideways. Shown for provider players only; a source that says it lacks this episode is dimmed.
    function renderSrcs(box){
      var old = box.querySelector('.avx-srcp'); if(old) old.remove();
      S.root.classList.remove('srcbar'); S.root.classList.remove('srcin'); if(!S.src || S.src.kind !== 'embed') return;
      var list = []; try{ list = core.sourceList(S.a.aniId, S.ep, S.lang).filter(function(x){ return x.name !== 'test'; }); }catch(e){}
      if(!list.length) return;
      var w = doc.createElement('div'); w.className = 'avx-srcp'; w.setAttribute('role', 'group'); w.setAttribute('aria-label', 'Source');
      w.innerHTML = '<h4>Source</h4><p>' + (list.length > 1 ? 'Playing from ' + esc(S.src.name) + '. Pick another if this one is slow or missing something.' : 'Playing from ' + esc(S.src.name) + '. Turn on more players to have a choice.') + '</p><div class="avx-srcl">' +
        list.map(function(x){ var on = x.id === S.src.by; return '<button class="avx-b' + (on ? ' on' : '') + (x.has === false ? ' na' : '') + '" data-p="' + esc(x.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(x.name) + '</button>'; }).join('') +
        (E.manage ? '<button class="avx-b" data-a="srcs">Manage</button>' : '') + '</div>';
      S.root.classList.remove('srcbar'); box.insertBefore(w, box.querySelector('.avx-cm'));
      var side = false; try{ side = win.matchMedia('(orientation:landscape) and (max-height:520px)').matches; }catch(e){}
      var cmEl = box.querySelector('.avx-cm'); if(cmEl) cmEl.style.display = 'none';   // the row is placed by whether the EPISODES fit; comments scroll below either way
      S.root.classList.toggle('srcbar', side || box.scrollHeight > box.clientHeight + 1); if(cmEl) cmEl.style.display = '';
      var si = q('.avx-srci'), wide = false; try{ wide = win.innerWidth > win.innerHeight; }catch(e){}
      S.root.classList.remove('srcin');
      if(si){
        si.innerHTML = list.map(function(x){ var on = x.id === S.src.by; return '<button class="avx-b' + (on ? ' on' : '') + (x.has === false ? ' na' : '') + '" data-p="' + esc(x.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(x.name) + '</button>'; }).join('');
        if(wide && S.root.classList.contains('srcbar')){ S.root.classList.add('srcin'); if(si.scrollWidth > si.clientWidth + 1) S.root.classList.remove('srcin'); }   // all of them, or the button: never a cut-off list
      }
      var sb = q('.avx-srcb'); if(sb){ sb.querySelector('span').textContent = S.src.name; sb.setAttribute('aria-label', 'Source: ' + S.src.name + '. Change source'); }
    }
    // The user picks a source: only that one is asked. It becomes the one tried first from now on, and for this
    // episode it is not left for a low picture, since it was chosen on purpose.
    // Where the viewer was, for a change of source: the newest position the player reported, else the saved one.
    function lastAt(){ var t = S.provLast ? S.provLast.t : 0; if(!(t > 0)){ try{ t = core.posFor(S.a.aniId, S.ep) || 0; }catch(e){ t = 0; } } return t; }
    function stamp(t){ return fmt(t); }
    // What to say about the position after a change: resumed there when the new source can be told where to start,
    // otherwise the time itself, so the viewer can find the place by hand.
    function atNote(src, at){ return at >= 10 ? ((src.startParam || src.resume) ? ' Resuming at ' + stamp(at) + '.' : ' Your last timestamp was ' + stamp(at) + '.') : ''; }
    // The same choice as a menu, opened from the button in the control bar and placed just above it.
    function menuSrcs(btn){
      var m = q('.avx-menu'); if(m.classList.contains('on')){ closeMenu(); return; }
      var list = core.sourceList(S.a.aniId, S.ep, S.lang).filter(function(x){ return x.name !== 'test'; });
      m.innerHTML = list.map(function(x){ var on = x.id === S.src.by; return '<button role="menuitemradio" aria-checked="' + (on ? 'true' : 'false') + '" data-p="' + esc(x.id) + '" class="' + (on ? 'on' : '') + '"' + (x.has === false ? ' style="opacity:.5"' : '') + '>' + esc(x.name) + '</button>'; }).join('') + (E.manage ? '<button role="menuitem" data-a="srcs">Manage\u2026</button>' : '');
      var r = btn.getBoundingClientRect(), R = S.root.getBoundingClientRect();
      m.style.right = 'auto'; m.style.left = Math.max(8, Math.min(r.left - R.left, R.width - 190)) + 'px'; m.style.bottom = (R.bottom - r.top + 8) + 'px';
      m.classList.add('on'); btn.setAttribute('aria-expanded', 'true'); var f = m.querySelector('button.on') || m.querySelector('button'); if(f) f.focus();
    }
    function closeMenu(){ var m = q('.avx-menu'); if(!m) return; m.classList.remove('on'); m.style.left = m.style.right = m.style.bottom = ''; var sb = q('.avx-srcb'); if(sb) sb.setAttribute('aria-expanded', 'false'); }
    function pickProv(id){
      if(!S || !S.src || S.moving || id === S.src.by) return;
      var st = S, all = core.sourceList(S.a.aniId, S.ep, S.lang), hit = all.filter(function(x){ return x.id === id; })[0]; if(!hit) return;
      var at = lastAt(); persist(); S.moving = true; busy(true);
      core.resolveSource(S.a.aniId, S.ep, S.lang, all.map(function(x){ return x.id; }).filter(function(x){ return x !== id; })).then(function(src){
        if(S !== st) return; S.moving = false; busy(false);
        if(!src){ note(hit.name + ' doesn\u2019t have episode ' + S.ep + ' in ' + (S.lang === 'dub' ? 'Dub' : 'Sub') + '.', 5000); return; }
        core.setPrefSrc(id); S.skip = null; attach(src, at); S.pinned = true; chrome();
        note('Now playing from ' + src.name + (src.lang !== st.lang ? ' (' + (src.lang === 'dub' ? 'Dub' : 'Sub') + ')' : '') + '.' + atNote(src, at), 7000);
      }, function(){ if(S === st){ S.moving = false; busy(false); } });
    }
    // Comments on this episode, between WatchList friends. A tab beside the episode list; what each friend wrote is
    // fetched once per show and filtered to the episode on screen, so nothing about a later episode is shown early.
    function cmShow(){ var k = String(S.a.aniId || ''); return /^(\d{1,9}|imdb:tt\d{5,10}|tvm:\d{1,9})$/.test(k) ? k : ''; }
    function cmOn(){ return !!(E.comments && S && S.src && S.src.kind === 'embed' && cmShow() && E.comments.can()); }
    function ago(at){ var d = Math.max(0, (Date.now() - at) / 1000); return d < 60 ? 'just now' : d < 3600 ? Math.floor(d / 60) + ' min ago' : d < 86400 ? Math.floor(d / 3600) + ' h ago' : d < 2592000 ? Math.floor(d / 86400) + ' d ago' : new Date(at).toLocaleDateString(); }
    function cmLoad(force){
      if(!cmOn()) return; var st = S, c = S.cm || (S.cm = {list: null, at: 0, busy: false});
      if(c.busy || (!force && c.list && Date.now() - c.at < 30000)) return; c.busy = true;
      E.comments.load(cmShow()).then(function(l){ if(S !== st) return; c.busy = false; c.list = l || []; c.at = Date.now(); c.err = false; renderEps(); },
        function(){ if(S !== st) return; c.busy = false; c.err = true; if(!c.list) c.list = []; var bx = q('.avx-eps'); if(bx) renderCm(bx); });
    }
    // "12:34", "1:02:03" or plain seconds, as seconds; 0 when it is not a time.
    function parseT(v){ v = String(v || '').trim(); if(!/^\d{1,5}(:\d{1,2}){0,2}$/.test(v)) return 0; return v.split(':').reduce(function(a, x){ return a * 60 + Number(x); }, 0); }
    function nowT(){ return S.vid ? Math.floor(S.vid.currentTime || 0) : (S.provLast ? Math.floor(S.provLast.t || 0) : 0); }
    function cmHere(){ return ((S.cm && S.cm.list) || []).filter(function(m){ return m.ep === S.ep; }); }
    function renderCm(box){
      var on = cmOn(), cm = box.querySelector('.avx-cm'), go = box.querySelector('.avx-cmgo');
      if(!on){ if(cm) cm.remove(); if(go) go.hidden = true; return; }
      if(!S.cm) cmLoad();
      var here = cmHere();
      if(go){ go.hidden = false; go.textContent = here.length ? 'Comments ' + here.length : 'Comments'; go.setAttribute('aria-label', 'Go to comments on this episode' + (here.length ? ', ' + here.length : '')); }
      if(!cm){
        cm = doc.createElement('div'); cm.className = 'avx-cm'; cm.setAttribute('role', 'region'); cm.setAttribute('aria-label', 'Comments');
        cm.innerHTML = '<h4>Comments<small></small></h4><p class="avx-cmh"></p><div class="avx-cmf"><textarea rows="1" maxlength="500" placeholder="Add a comment" aria-label="Your comment on this episode"></textarea><div class="avx-cmpv" hidden><img alt="Your picture"><button data-a="cmunpic" aria-label="Remove the picture">\u00d7</button></div>' +
          '<div class="avx-cmo"><input class="avx-cmt" type="text" inputmode="numeric" maxlength="8" placeholder="0:00" aria-label="Time in the episode this is about"><button class="avx-b" data-a="cmnow" aria-label="Tag the time the episode is at now">Now</button>' +
          '<button class="avx-b" data-a="cmsp" aria-pressed="false">Spoiler</button><button class="avx-b" data-a="cmpic" aria-label="Add a picture">Picture</button><input type="file" accept="image/*" hidden><button class="avx-b avx-cmsend" data-a="cmsend">Send</button></div></div><div class="avx-cml" role="list"></div>';
        var ta = cm.querySelector('textarea'); ta.value = S.cmDraft || '';
        ta.addEventListener('input', function(){ S.cmDraft = this.value; this.style.height = 'auto'; this.style.height = Math.min(120, this.scrollHeight + 2) + 'px'; });
        cm.querySelector('.avx-cmt').value = S.cmT || ''; cm.querySelector('.avx-cmt').addEventListener('input', function(){ S.cmT = this.value; });
        cm.querySelector('input[type=file]').addEventListener('change', function(){ var f = this.files && this.files[0]; this.value = ''; if(f) cmPic(f); });
      }
      if(cm !== box.lastElementChild) box.appendChild(cm);   // always last: under the episodes (and the source row when it is shown)
      cm.querySelector('[data-a="cmsp"]').setAttribute('aria-pressed', S.cmSp ? 'true' : 'false');
      var pv = cm.querySelector('.avx-cmpv'); pv.hidden = !S.cmImg; if(S.cmImg) pv.querySelector('img').src = 'data:image/jpeg;base64,' + S.cmImg;
      cm.querySelector('h4 small').textContent = 'Episode ' + S.ep;
      var nf = 0; try{ nf = E.comments.friends(); }catch(e){}
      cm.querySelector('.avx-cmh').textContent = 'Only your WatchList friends can see what you write here' + (nf ? '.' : ', and you have not added any yet.');
      var me = ''; try{ me = E.comments.me(); }catch(e){}
      var sig = S.ep + '|' + here.map(function(m){ return m.id; }).join() + '|' + (S.cm && S.cm.list ? 1 : 0) + '|' + (S.cm && S.cm.err ? 1 : 0), list = cm.querySelector('.avx-cml');
      if(list.getAttribute('data-n') === sig) return; list.setAttribute('data-n', sig);
      var shown = S.cmShown || (S.cmShown = {});
      list.innerHTML = !(S.cm && S.cm.list) ? '<p class="avx-cme">Loading\u2026</p>' : here.length ? here.slice().reverse().map(function(m){
        var mine = m.code === me, sp = m.sp && !mine && !shown[m.id];
        return '<div class="avx-cmi" role="listitem"><header><b>' + esc(mine ? 'You' : (E.comments.name(m) || 'Friend')) + '</b>' + (m.t >= 1 ? '<button class="avx-cmat" data-a="cmat" data-v="' + Math.floor(m.t) + '" aria-label="Jump to ' + fmt(m.t) + '">at ' + fmt(m.t) + '</button>' : '') + '<span>' + esc(ago(m.at)) + (m.sp ? ' \u00b7 spoiler' : '') + '</span>' + (mine ? '<button data-a="cmdel" data-v="' + esc(m.id) + '" aria-label="Delete your comment">Delete</button>' : '') + '</header>' +
          '<div class="avx-cmb' + (sp ? ' sp' : '') + '">' + (m.text ? '<p>' + esc(m.text) + '</p>' : '') + (m.img ? '<div class="ph" data-img="' + esc(m.code) + ':' + esc(m.id) + '"></div>' : '') + '<button class="avx-cmr" data-a="cmrev" data-v="' + esc(m.id) + '">Spoiler \u00b7 tap to show</button></div></div>';
      }).join('') : '<p class="avx-cme">' + (S.cm.err ? 'Comments could not be loaded just now.' : 'No comments on this episode yet.') + '</p>';
      // Pictures arrive separately, one request each, and are remembered for the sitting.
      var st = S, pics = S.cmPics || (S.cmPics = {});
      [].forEach.call(list.querySelectorAll('[data-img]'), function(ph){
        var k = ph.getAttribute('data-img'), put = function(u){ if(S !== st || !ph.parentNode || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(u || '')) return; var im = doc.createElement('img'); im.alt = 'Picture'; im.src = u; ph.parentNode.replaceChild(im, ph); };
        if(pics[k]){ put(pics[k]); return; }
        E.comments.img(k.split(':')[0], k.split(':')[1]).then(function(u){ if(u){ pics[k] = u; put(u); } }, function(){});
      });
    }
    // A chosen photo is shrunk on the device before it goes anywhere: 1280px at most on its long side, a JPEG small enough to send.
    function cmPic(file){
      var st = S; if(!/^image\//.test(file.type || '')){ note('That file is not a picture.', 4000); return; }
      var url = win.URL.createObjectURL(file), im = new win.Image();
      im.onload = function(){
        try{
          var k = Math.min(1, 1280 / Math.max(im.naturalWidth, im.naturalHeight)), c = doc.createElement('canvas'); c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
          c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
          var out = '', ql = [0.82, 0.7, 0.55, 0.4, 0.28];
          for(var i = 0; i < ql.length; i++){ out = c.toDataURL('image/jpeg', ql[i]).replace(/^data:image\/jpeg;base64,/, ''); if(out.length <= 400000) break; }
          win.URL.revokeObjectURL(url); if(S !== st) return;
          if(!/^\/9j\//.test(out) || out.length > 400000){ note('That picture is too large to send.', 5000); return; }
          S.cmImg = out; renderCm(q('.avx-eps'));
        }catch(e){ if(S === st) note('That picture could not be read.', 5000); }
      };
      im.onerror = function(){ win.URL.revokeObjectURL(url); if(S === st) note('That picture could not be read.', 5000); };
      im.src = url;
    }
    // A time tag on a comment: take the video there. The player is the provider's, so it is asked in the way that
    // provider documents: Animepapa takes a seek command; the others are reopened starting at that time.
    function jumpTo(t){
      if(!S || !S.src || !(t >= 1) || S.moving) return;
      if(S.vid){ S.vid.currentTime = t; return; }
      if(S.src.hello === 'animepapa' && S.provLast && S.prov){
        try{ S.prov.contentWindow.postMessage({ns: 'animepapa.player', v: 1, type: 'command', id: 'wl-s', command: 'seek', args: {seconds: t}}, new URL(S.src.url).origin); note('Jumping to ' + fmt(t) + '.', 3000); return; }catch(e){}
      }
      if(S.src.startParam || S.src.resume){ var pinned = S.pinned; attach(S.src, t); S.pinned = pinned; chrome(); note('Jumping to ' + fmt(t) + '.', 3000); return; }
      note(S.src.name + ' cannot be moved from here. Go to ' + fmt(t) + ' in its player.', 6000);
    }
    function cmSend(){
      var cm = q('.avx-cm'); if(!cm || !cmOn()) return; var ta = cm.querySelector('textarea'), btn = cm.querySelector('[data-a="cmsend"]'), text = String(ta.value || '').replace(/\s+/g, ' ').trim(); if((!text && !S.cmImg) || btn.disabled) return;
      var st = S, ep = S.ep; btn.disabled = true;
      E.comments.send(cmShow(), ep, text, {t: parseT(S.cmT), sp: !!S.cmSp, img: S.cmImg || ''}).then(function(m){
        if(S !== st) return; btn.disabled = false;
        if(!m){ note('That comment could not be sent. Try again in a moment.', 5000); return; }
        if(m.img && S.cmImg) (S.cmPics || (S.cmPics = {}))[m.code + ':' + m.id] = 'data:image/jpeg;base64,' + S.cmImg;
        ta.value = ''; S.cmDraft = ''; ta.style.height = ''; S.cmT = ''; cm.querySelector('.avx-cmt').value = ''; S.cmSp = false; S.cmImg = '';
        if(S.cm && S.cm.list) S.cm.list.push(m); renderEps();
      }, function(){ if(S === st){ btn.disabled = false; note('That comment could not be sent. Try again in a moment.', 5000); } });
    }
    function cmDel(id){
      if(!cmOn() || !S.cm || !S.cm.list) return; var st = S, keep = S.cm.list;
      S.cm.list = keep.filter(function(m){ return m.id !== id; }); renderEps();
      E.comments.del(cmShow(), id).then(function(ok){ if(S === st && !ok){ S.cm.list = keep; renderEps(); note('That comment could not be deleted just now.', 5000); } }, function(){ if(S === st){ S.cm.list = keep; renderEps(); } });
    }
    function epView(){ try{ var v = win.localStorage.getItem('avx_epview'); return v === 'grid' || v === 'list' ? v : ''; }catch(e){ return ''; } }
    function renderEps(){
      var box = q('.avx-eps'); if(!box) return; var tot = Math.min(epTotal(), 600), i;
      var art = meta().eps || {}, d = core.peek(S.a.aniId), eps = (d && d.eps) || {}, nArt = 0, nT = 0;
      function ttl(n){ return (eps[n] && eps[n].t) || (art[n] && art[n].title) || ''; }
      for(i = 1; i <= tot; i++){ if(art[i] && art[i].img) nArt++; if(ttl(i)) nT++; }
      var view = epView(), rows = view ? view === 'list' : nArt + nT > 0, lc = core.langs(S.a.aniId), both = lc.sub > 0 && lc.dub > 0;
      if(!both) S.epf = 'all';
      var sig = tot + '|' + nArt + '|' + nT + '|' + rows + '|' + both;
      if(box.getAttribute('data-n') !== sig){
        box.setAttribute('data-n', sig);
        var cover = (nArt && /^https:\/\/[^"'<>\s\\]+$/.test(S.a.img || '')) ? S.a.img : '';
        var seg = function(g, v, lbl, name){ return '<button data-a="' + g + '" data-v="' + v + '" aria-label="' + name + '" aria-pressed="false">' + lbl + '</button>'; };
        var h = '<div class="avx-eph"><span class="avx-epht">Episodes' + (tot ? '<small>' + tot + '</small>' : '') + '</span>' +
          (both ? '<span class="avx-seg" role="group" aria-label="Show">' + seg('epf', 'all', 'All', 'All episodes') + seg('epf', 'sub', 'Sub', 'Subbed episodes') + seg('epf', 'dub', 'Dub', 'Dubbed episodes') + '</span>' : '') +
          '<button class="avx-cmgo" data-a="cmgo" hidden></button>' + (tot ? '<span class="avx-seg" role="group" aria-label="Layout">' + seg('epv', 'list', I.list, 'Rows') + seg('epv', 'grid', I.grid, 'Numbers') + '</span>' : '') + '</div>' +
          '<input class="avx-eq" type="search" placeholder="Search episodes" aria-label="Search episodes" autocomplete="off"' + (tot >= 10 ? '' : ' hidden') + '>' +
          '<div class="avx-epl' + (rows ? ' rows' + (nArt ? '' : ' noart') : '') + '" role="list">';
        for(i = 1; i <= tot; i++){
          var t = ttl(i);
          if(!rows){ h += '<button class="avx-b" data-e="' + i + '" aria-label="Episode ' + i + '"' + (t ? ' title="' + esc(t) + '"' : '') + '>' + i + '</button>'; continue; }
          var img = (art[i] && art[i].img) || '', src = img || cover, e = eps[i], lg = (both && e) ? [e.sub ? 'Sub' : '', e.dub ? 'Dub' : ''].filter(Boolean).join(' \u00b7 ') : '';
          h += '<button class="avx-ep" data-e="' + i + '" aria-label="Episode ' + i + (t ? ': ' + esc(t) : '') + '">' +
            '<span class="avx-eth' + (img ? '' : ' gen') + '">' + (src ? '<img loading="lazy" decoding="async" alt="" src="' + esc(src) + '">' : '') + '<b>' + i + '</b></span>' +
            '<span class="avx-etx">' + (t ? '<small>Episode ' + i + (lg ? ' \u00b7 ' + lg : '') + '</small><b>' + esc(t) + '</b>' : '<b>Episode ' + i + '</b>' + (lg ? '<small>' + lg + '</small>' : '')) + '</span></button>';
        }
        box.innerHTML = h + '</div><p class="avx-epe" hidden>No episode matches.</p>';
        var inp = box.querySelector('.avx-eq'); inp.value = S.epq || '';
        inp.addEventListener('input', function(){ S.epq = this.value; filterEps(); });
      }
      [].forEach.call(box.querySelectorAll('.avx-seg button'), function(b){ var g = b.getAttribute('data-a'), v = b.getAttribute('data-v'); b.setAttribute('aria-pressed', (g === 'epf' ? (S.epf || 'all') === v : (rows ? 'list' : 'grid') === v) ? 'true' : 'false'); });
      var seen = 0; try{ var it = E.find(S.a.id); seen = (it && it.ep) | 0; }catch(e){}
      var pos = null; try{ pos = JSON.parse(win.localStorage.getItem('avx_pos_v1') || '{}')[S.a.aniId] || null; }catch(e){}
      var list = box.querySelector('.avx-epl'), cur = null, old = list.querySelector('.avx-epp'); if(old) old.remove();
      [].forEach.call(list.children, function(b){
        var n = Number(b.getAttribute('data-e')); if(!n) return; var on = n === S.ep; b.classList.toggle('on', on); b.classList.toggle('seen', n <= seen);
        if(on){ cur = b; b.setAttribute('aria-current', 'true'); } else b.removeAttribute('aria-current');
        if(pos && pos.ep === n && pos.dur > 0 && pos.t >= 10 && rows){ var th = b.querySelector('.avx-eth'), bar = doc.createElement('i'); bar.className = 'avx-epp'; bar.style.width = Math.max(4, Math.min(100, Math.round(pos.t / pos.dur * 100))) + '%'; th.appendChild(bar); }
      });
      renderSrcs(box);
      renderCm(box);
      filterEps();
      if(cur && !cur.hidden && box.scrollHeight > box.clientHeight + 1){ var top = cur.offsetTop - list.offsetTop + (list.offsetTop - box.offsetTop), headH = list.offsetTop - box.offsetTop; if(top - headH < box.scrollTop || top > box.scrollTop + box.clientHeight - cur.offsetHeight - 8) box.scrollTop = Math.max(0, top - headH - 44); }
    }
    // Search by number or by words in the title; the Sub/Dub filter hides episodes known not to have that language.
    function filterEps(){
      var box = q('.avx-eps'); if(!box) return; var list = box.querySelector('.avx-epl'); if(!list) return;
      var qy = String(S.epq || '').trim().toLowerCase(), num = /^\d+$/.test(qy), f = S.epf || 'all', shown = 0, d = core.peek(S.a.aniId), eps = (d && d.eps) || {};
      [].forEach.call(list.children, function(b){
        var n = b.getAttribute('data-e'), ok = true;
        if(qy) ok = num ? n.indexOf(qy) === 0 : (b.getAttribute('aria-label') || '').toLowerCase().indexOf(qy) >= 0;
        if(ok && f !== 'all' && eps[n]) ok = !!eps[n][f];
        b.hidden = !ok; if(ok) shown++;
      });
      box.querySelector('.avx-epe').hidden = shown > 0 || !list.children.length;
    }
    // What the show is, beside the video on a wide desktop window: cover, title, the facts AniList publishes, and your own progress.
    function renderInfo(){
      var box = q('.avx-info'); if(!box) return; var a = S.a, m = meta().info, it = null; try{ it = E.find(a.id); }catch(e){}
      var seen = (it && it.ep) | 0, tot = epTotal(), sig = a.id + '|' + (m ? 1 : 0) + '|' + seen + '|' + tot;
      if(box.getAttribute('data-n') === sig) return; box.setAttribute('data-n', sig);
      var open = !!box.querySelector('.avx-id.open'), cover = /^https:\/\/[^"'<>\s\\]+$/.test(a.img || '') ? a.img : '';
      var ST = {FINISHED: 'Finished', RELEASING: 'Airing', NOT_YET_RELEASED: 'Not yet aired', CANCELLED: 'Cancelled', HIATUS: 'On hiatus'}, FM = {TV: 'TV', TV_SHORT: 'TV short', MOVIE: 'Film', SPECIAL: 'Special', OVA: 'OVA', ONA: 'ONA', MUSIC: 'Music'};
      var cap = function(x){ x = String(x || '').toLowerCase(); return x ? x.charAt(0).toUpperCase() + x.slice(1) : ''; };
      var facts = [tot ? tot + (tot === 1 ? ' episode' : ' episodes') : '', m && ST[m.status] || '', m && FM[m.format] || ''].filter(Boolean).join(' \u00b7 ');
      var rowsD = m ? [['Premiered', [cap(m.season), m.year || ''].filter(Boolean).join(' ')], ['Duration', m.duration ? m.duration + ' min' : ''], ['Score', m.score ? (m.score / 10).toFixed(1) + ' / 10' : ''], ['Genres', (m.genres || []).slice(0, 4).join(', ')], ['Studio', (m.studios || []).slice(0, 2).join(', ')]].filter(function(r){ return r[1]; }) : [];
      box.innerHTML = (cover ? '<img class="avx-icv" alt="" src="' + esc(cover) + '">' : '') +
        '<h2>' + esc(a.title) + '</h2>' +
        (m && m.alt && m.alt.toLowerCase() !== String(a.title).toLowerCase() ? '<p class="avx-ia">' + esc(m.alt) + '</p>' : '') +
        (facts ? '<p class="avx-if">' + esc(facts) + '</p>' : '') +
        (tot ? '<div class="avx-ip"><small>Your progress</small><b>' + Math.min(seen, tot) + ' of ' + tot + ' watched</b><span class="avx-ipb"><i style="width:' + Math.round(Math.min(seen, tot) / tot * 100) + '%"></i></span></div>' : '') +
        (m && m.desc ? '<p class="avx-id' + (open ? ' open' : '') + '" data-a="desc">' + esc(m.desc) + '</p>' : '') +
        (rowsD.length ? '<dl>' + rowsD.map(function(r){ return '<dt>' + r[0] + '</dt><dd>' + esc(r[1]) + '</dd>'; }).join('') + '</dl>' : '');
    }
    function keysCard(on){
      var k = q('.avx-keys'), b = q('[data-a="keys"]'); if(!k) return; if(on == null) on = !k.classList.contains('on');
      if(on){
        var r = [['T', 'Theater mode'], ['F', 'Fullscreen'], ['N', 'Next episode'], ['P', 'Previous episode'], ['/', 'Search episodes'], ['Esc', 'Close']];
        if(S.vid) r = [['Space', 'Play or pause'], ['\u2190 \u2192', 'Back or forward 10 seconds'], ['M', 'Mute']].concat(r);
        k.innerHTML = '<h3>Keyboard shortcuts</h3><dl>' + r.map(function(x){ return '<dt><kbd>' + x[0] + '</kbd></dt><dd>' + x[1] + '</dd>'; }).join('') + '</dl>';
      }
      k.classList.toggle('on', !!on); if(b){ b.classList.toggle('on', !!on); b.setAttribute('aria-expanded', on ? 'true' : 'false'); }
    }
    // Is this language there for this episode? The source's own list wins when it has one; otherwise the backend's.
    function hasLang(L, ep){
      var sh = core.srcHas(S.a.aniId, ep, L), b = core.lang(S.a.aniId, ep).has[L];
      return sh === null ? b : (sh || b);
    }
    function chrome(){
      if(!S) return;
      var d = core.peek(S.a.aniId), e = d && d.eps && d.eps[S.ep], l = core.lang(S.a.aniId, S.ep);
      var t = q('.avx-ttl'); t.innerHTML = esc(S.a.title) + '<small>Episode ' + S.ep + (e && e.t ? ' \u00b7 ' + esc(e.t) : '') + ' \u00b7 ' + (S.lang === 'dub' ? 'Dub' : 'Sub') + '</small>';
      ['sub', 'dub'].forEach(function(k){
        var b = q('[data-l="' + k + '"]'); b.classList.toggle('on', S.lang === k);
        var hk = hasLang(k, S.ep); b.classList.toggle('na', !hk && S.lang !== k); b.title = hk ? '' : (k === 'dub' ? 'Dub' : 'Sub') + ' is not available for this episode';
      });
      q('[data-a="prev"]').disabled = !stepEp(-1);
      q('[data-a="nextep"]').disabled = !stepEp(1);
      renderEps(); renderInfo();
      q('.avx-nowt').textContent = 'Episode ' + S.ep + (e && e.t ? ' \u00b7 ' + e.t : '');
      q('[data-a="auto"]').classList.toggle('on', core.autoplay());
      q('[data-a="auto"]').textContent = 'Autoplay ' + (core.autoplay() ? 'on' : 'off');
      if(S.src.lang && core.pref() !== S.lang && !S.noted){ S.noted = 1; note((core.pref() === 'dub' ? 'Dub' : 'Sub') + ' is not available for this episode \u2014 playing ' + (S.lang === 'dub' ? 'Dub' : 'Sub')); }
    }

    // Plain text a person can paste to someone helping: what was loaded and what the player reported. Nothing is sent anywhere.
    function details(){
      var d = S.diag || {}, ks = Object.keys(d), pos = null;
      try{ pos = JSON.parse(win.localStorage.getItem('avx_pos_v1') || '{}')[S.a.aniId] || null; }catch(e){}
      return ['WatchList player details',
        'source: ' + (S.src && S.src.by) + ' (' + (S.src && S.src.kind) + ')',
        'url: ' + (S.src && S.src.url),
        'episode: ' + S.ep + ' ' + S.lang + (epTotal() ? ' of ' + epTotal() : ''),
        'player messages: ' + (ks.length ? ks.map(function(k){ return k + ' x' + d[k]; }).join(', ') : 'none'),
        'progress reported: ' + (S.provLast ? 'yes' : 'no') + (S.provLast ? ' (last ' + Math.round(S.provLast.t) + 's of ' + Math.round(S.provLast.dur) + 's)' : ''),
        'saved position: ' + (pos ? pos.ep + ' @ ' + Math.round(pos.t) + 's' : 'none'),
        'screen: ' + win.innerWidth + 'x' + win.innerHeight + (win.matchMedia && win.matchMedia('(display-mode: standalone)').matches ? ' (home-screen app)' : ''),
        'browser: ' + (win.navigator && win.navigator.userAgent)].join('\n');
    }
    function copyText(t){
      try{ if(win.navigator.clipboard && win.navigator.clipboard.writeText){ win.navigator.clipboard.writeText(t).catch(function(){ legacyCopy(t); }); return; } }catch(e){}
      legacyCopy(t);
    }
    function legacyCopy(t){
      try{ var x = doc.createElement('textarea'); x.value = t; x.setAttribute('readonly', ''); x.style.cssText = 'position:fixed;top:0;left:0;opacity:0'; doc.body.appendChild(x); x.select(); doc.execCommand('copy'); x.remove(); }catch(e){}
    }
    // "Not available on this source" with a way out: the other language if it is here, and the user's own usual source.
    function whereName(){   // one named source: its name; several: all of them were tried
      var n = []; try{ n = core.sourceNames(); }catch(e){}
      return n.length > 1 ? 'the sources you turned on' : (n[0] || 'this source');
    }
    function showNA(L, ep){
      if(!S) return; busy(false); clearTimeout(S.timers.load);
      var name = 'your usual source'; try{ if(E.sourceName) name = E.sourceName(S.a) || name; }catch(e){}
      var lbl = {sub: 'Sub', dub: 'Dub'}, other = L === 'dub' ? 'sub' : 'dub', h = '';
      if(L && other !== S.lang && hasLang(other, ep)) h += '<button class="avx-b on" data-a="nalang" data-l2="' + other + '">Watch ' + lbl[other] + ' instead</button>';
      h += '<button class="avx-b" data-a="out">Open in ' + esc(name) + '</button><button class="avx-b" data-a="nano">Not now</button>';
      q('.avx-nab').innerHTML = h;
      q('.avx-errt').textContent = (L ? lbl[L] + ' isn\u2019t available' : 'This episode isn\u2019t available') + ' on ' + whereName() + ' for episode ' + ep + '.';
      S.root.classList.add('failed'); q('.avx-err').classList.add('na');
    }
    function hideNA(){ if(!S) return; var e = q('.avx-err'); e.classList.remove('na'); if(S.src) S.root.classList.remove('failed'); }
    function note(msg, ms){ var n = q('.avx-note'); if(!n) return; n.textContent = msg; n.style.display = 'block'; clearTimeout(S.timers.note); S.timers.note = setTimeout(function(){ if(n) n.style.display = 'none'; }, ms || 3500); }
    function busy(on){ if(S) S.root.classList.toggle('busy', !!on); }
    // A playback problem is reported by itself (source, show number, episode, language, what went wrong, browser
    // family), unless the user turned that off in Settings. Nothing that identifies a person is in it.
    function report(why, o){ try{ if(E.report && S && S.src && S.src.kind === 'embed') E.report({src: S.src.by, show: String(S.a.aniId), ep: S.ep, lang: S.lang, why: why, q: (o && o.q) || 0, to: (o && o.to) || ''}); }catch(e){} }
    function fail(msg){
      if(!S) return; busy(false); clearTimeout(S.timers.load);
      try{ S.vid && S.vid.pause(); }catch(e){}
      S.root.classList.add('failed'); S.root.classList.remove('idle'); q('.avx-errt').textContent = msg || 'This episode could not be played.';
    }

    function attach(src, startAt){
      var stage = q('.avx-stage'); stage.innerHTML = ''; S.root.classList.remove('failed'); q('.avx-err').classList.remove('na'); busy(true);
      if(S.hls){ try{ S.hls.destroy(); }catch(e){} S.hls = null; }
      S.src = src; S.prov = null; S.provLast = null; S.diag = null; S.advanced = false; S.qok = false; S.qset = false; S.hello = false; S.pinned = false; S.lang = src.lang; S.marked = false; S.subIdx = -1; S.noted = 0;
      clearTimeout(S.timers.load);
      S.timers.load = setTimeout(function(){ report('slow'); fail('This is taking too long to start. The source may be down.'); }, LOAD_MS);
      S.root.classList.toggle('emb', src.kind === 'embed');
      if(src.kind === 'embed'){
        // A provider's own player: its controls are the provider's, and we cannot see its position.
        var u = src.url; if(src.startParam && startAt > 0){ u += (u.indexOf('?') < 0 ? '?' : '&') + src.startParam + '=' + Math.floor(startAt); }
        var f = doc.createElement('iframe'); f.className = 'avx-prov'; f.src = u; S.prov = f; f.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture; encrypted-media; airplay; screen-wake-lock');   // what the provider's own embed hands its inner player; fewer would starve it f.setAttribute('allowfullscreen', '');
        if(src.sandbox !== false) f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-forms');   // a source whose documentation rules a sandbox out says so, and Settings tells the user
        if(src.crop == null) S.root.style.removeProperty('--avx-crop'); else S.root.style.setProperty('--avx-crop', src.crop + 'px');
          // referrer left at the browser default, as in the provider's documented snippet
        f.addEventListener('load', function(){ clearTimeout(S.timers.load); busy(false);
          if(src.hello === 'animepapa'){ S.hello = true; try{ f.contentWindow.postMessage({ns: 'animepapa.player', v: 1, type: 'command', id: 'wl-0', command: 'connect', args: {}}, new URL(src.url).origin); }catch(e){} }   // its documented first command; without it the player reports nothing
          if(src.resume === 'vidrift' && startAt > 0){ try{ f.contentWindow.postMessage({type: 'vidrift:resume', currentTime: Math.floor(startAt)}, new URL(src.url).origin); }catch(e){} }   // its documented way to resume
        });
        stage.appendChild(f); S.vid = null; q('.avx-tap').style.display = 'none';
        if(!src.startParam && !src.resume) note('Controls come from the video provider. Playback position is not saved for this source.', 6000);
        return;
      }
      q('.avx-tap').style.display = ''; S.root.classList.remove('full');
      var v = doc.createElement('video'); v.setAttribute('playsinline', ''); v.preload = 'auto'; v.crossOrigin = 'anonymous';
      stage.appendChild(v); S.vid = v;
      v.volume = Number((q('.avx-vol') || {}).value) || 1;
      (src.subtitles || []).forEach(function(t, i){
        var tr = doc.createElement('track'); tr.kind = 'subtitles'; tr.label = t.label; if(t.lang) tr.srclang = t.lang; tr.src = t.url; tr.mode = 'disabled'; v.appendChild(tr);
      });
      v.addEventListener('loadedmetadata', function(){
        clearTimeout(S.timers.load);
        if(startAt > 0 && startAt < v.duration - 5){ try{ v.currentTime = startAt; }catch(e){} }
        S.lastSave = Date.now();
        if(S.pending){ S.pending = 0; }
        var p = v.play(); if(p && p.catch) p.catch(function(){ busy(false); syncPP(); });   // autoplay blocked: wait for the tap
      });
      v.addEventListener('waiting', function(){ busy(true); });
      v.addEventListener('playing', function(){ busy(false); syncPP(); poke(); });
      v.addEventListener('canplay', function(){ busy(false); });
      v.addEventListener('pause', function(){ syncPP(); persist(); poke(); });
      v.addEventListener('play', syncPP);
      v.addEventListener('timeupdate', tick);
      v.addEventListener('durationchange', tick);
      v.addEventListener('ended', function(){ persist(); finish(); });
      v.addEventListener('error', function(){
        var c = v.error && v.error.code, m = {1: 'Playback was cancelled.', 2: 'A network problem stopped the video.', 3: 'The video could not be decoded.', 4: 'This source is not available or not supported by your browser.'};
        fail(m[c] || 'This episode could not be played.');
      });
      if(src.kind === 'hls'){
        var H = win.Hls;
        if(v.canPlayType('application/vnd.apple.mpegurl')) v.src = src.url;
        else if(H && H.isSupported()){
          S.hls = new H(); S.hls.loadSource(src.url); S.hls.attachMedia(v);
          S.hls.on(H.Events.ERROR, function(ev, data){ if(data && data.fatal) fail('The stream stopped working.'); });
        } else { fail('This browser cannot play this stream format.'); return; }
      } else v.src = src.url;
      syncPP();
    }

    function syncPP(){ if(!S || !S.vid) return; var b = q('[data-a="pp"]'); b.innerHTML = S.vid.paused ? I.play : I.pause; }
    function tick(){
      if(!S || !S.vid) return; var v = S.vid, d = v.duration || 0, t = v.currentTime || 0;
      if(d && !S.scrub){ q('.avx-tl').value = Math.round(t / d * 1000); }
      q('.avx-cur').textContent = fmt(t); q('.avx-dur').textContent = fmt(d);
      if(Date.now() - S.lastSave >= SAVE_MS && !v.paused) persist();
      if(!S.marked && d > 0 && t / d >= 0.9 && t >= Math.min(300, d * 0.5)){
        S.marked = true;
        try{ var it = E.find(S.a.id); if(it && S.ep > (it.ep || 0)) E.mark(S.a.id, S.ep); }catch(e){}
      }
    }
    // Progress from a provider's iframe (AniSrc documents PLAYER_EVENT postMessages). Accepted only from
    // that exact iframe window and the origin of the URL we loaded; every field is validated as a number.
    // AniSrc posts PLAYER_EVENT; Animepapa posts {ns:'animepapa.player'} events that carry its state; VidRift posts
    // vidrift:* messages. Each is read into the same small shape, or null when it is not a progress message.
    function readProv(m){
      if(!m || typeof m !== 'object') return null;
      if(m.type === 'PLAYER_EVENT' && m.data){ var d = m.data; return {t: Number(d.player_progress), dur: Number(d.player_duration), ep: Number(d.player_info && d.player_info.episode), st: d.player_status === 'completed' ? 'done' : d.player_status === 'paused' ? 'paused' : 'play'}; }
      if(m.ns === 'animepapa.player' && m.v === 1){
        var s = (m.data && (m.data.state || m.data)) || {};
        var r = {t: Number(s.currentTime), dur: Number(s.duration), ep: Number(s.episode), st: m.event === 'ended' ? 'done' : m.event === 'pause' ? 'paused' : 'play', hello: m.type === 'event' && m.event === 'loaded', bad: m.type === 'event' && m.event === 'error'};
        if(Array.isArray(s.qualities) && s.qualities.length){ r.q = 0; r.qb = 0; s.qualities.forEach(function(x){ var h = Number(x && x.height); if(h > r.q) r.q = h; if(h <= 1080 && h > r.qb) r.qb = h; }); r.qc = Number(s.quality && s.quality.height) || 0; }
        return r;
      }
      if(typeof m.type === 'string' && m.type.indexOf('vidrift:') === 0){
        var k = m.type.slice(8);
        if(k === 'wont-play' || k === 'unreleased') return {bad: true};
        if(k === 'progress' || k === 'paused' || k === 'ended') return {t: Number(m.currentTime), dur: Number(m.duration) || (S.provLast ? S.provLast.dur : 0), ep: 0, st: k === 'ended' ? 'done' : k === 'paused' ? 'paused' : 'play'};
      }
      return null;
    }
    // Progress from a provider's iframe. Accepted only from that exact iframe window and the origin of the URL we
    // loaded; every field is validated as a number.
    function onProv(e){
      try{
        if(!S || !S.prov || !S.src || e.source !== S.prov.contentWindow) return;
        var org = new URL(S.src.url).origin; if(e.origin !== org) return;
        var m = e.data;
        try{ var ty = String((m && m.ns === 'animepapa.player' ? (m.type + ':' + (m.event || '')) : (m && m.type)) || typeof m).slice(0, 32); S.diag = S.diag || {}; S.diag[ty] = (S.diag[ty] || 0) + 1; }catch(x){}
        var d = readProv(m); if(!d) return;
        if(d.hello && !S.hello){ S.hello = true; try{ S.prov.contentWindow.postMessage({ns: 'animepapa.player', v: 1, type: 'command', id: 'wl-1', command: 'connect', args: {}}, org); }catch(x){} }   // its documented first command; events follow
        if(d.bad){ switchProv('bad'); return; }
        // Ask for the best picture it has (up to 1080p), once per episode: left alone it can sit on a low one. Its documented setQuality command.
        if(d.qb > 0 && !S.qset && S.src.hello === 'animepapa'){ S.qset = true; if(d.qc !== d.qb){ try{ S.prov.contentWindow.postMessage({ns: 'animepapa.player', v: 1, type: 'command', id: 'wl-q', command: 'setQuality', args: {height: d.qb}}, org); }catch(x){} } }
        if(d.q > 0 && !S.qok){ S.qok = true; if(d.q < MIN_Q && !S.pinned){ switchProv('low', d.q); return; } }
        var t = d.t, dur = d.dur, ep = d.ep;
        if(ep && ep !== S.ep) return;
        if(!(dur > 0) || !(t >= 0) || t > dur + 1) return;
        S.provLast = {t: t, dur: dur};   // newest position, kept so closing or leaving the page can save it
        if(Date.now() - (S.lastSave || 0) >= SAVE_MS || d.st === 'paused' || d.st === 'done'){ core.savePos(S.a.aniId, S.ep, t, dur, S.lang); S.lastSave = Date.now(); }
        if(!S.marked && t / dur >= 0.9 && t >= Math.min(300, dur * 0.5)){
          S.marked = true;
          try{ var it = E.find(S.a.id); if(it && S.ep > (it.ep || 0)) E.mark(S.a.id, S.ep); }catch(x){}
        }
        if(d.st === 'done' && !S.advanced){ S.advanced = true; finish(); }
      }catch(x){}
    }
    // Move to the next source when this one cannot play the episode, or reports a picture under 720p.
    // The position carries over. With nowhere else to go, a low picture stays (and says so) and a failure shows the card.
    function switchProv(why, q){
      if(!S || !S.src || S.moving) return;
      var st = S, from = S.src, at = lastAt();
      S.skip = (S.skip || []).concat(from.by); S.moving = true;
      var tell = function(to){ var keep = S.src; S.src = from; report(why, {q: q, to: to}); S.src = keep; };
      core.resolveSource(S.a.aniId, S.ep, S.lang, S.skip).then(function(src){
        if(S !== st) return; S.moving = false; tell(src ? src.by : '');
        if(!src){
          if(why === 'low') note(from.name + ' has this episode at ' + q + 'p, and no other source you turned on has it.', 6000);
          else showNA(null, S.ep);
          return;
        }
        attach(src, at); chrome();
        note((why === 'low' ? 'Switched to ' + src.name + ': ' + from.name + ' only had ' + q + 'p.' : 'Switched to ' + src.name + ': ' + from.name + ' could not play this episode.') + atNote(src, at), 8000);
      }, function(){ if(S === st) S.moving = false; });
    }
    function persist(){
      if(S && S.prov && S.provLast){ core.savePos(S.a.aniId, S.ep, S.provLast.t, S.provLast.dur, S.lang); S.lastSave = Date.now(); return; }
      if(!S || !S.vid) return; var v = S.vid; if(!(v.duration > 0)) return;
      core.savePos(S.a.aniId, S.ep, v.currentTime, v.duration, S.lang); S.lastSave = Date.now();
    }
    function seekBy(sec){ if(!S || !S.vid) return; var v = S.vid; try{ v.currentTime = Math.max(0, Math.min((v.duration || 1e9) - 0.1, v.currentTime + sec)); }catch(e){} tick(); }
    function toggle(){ if(!S || !S.vid) return; var v = S.vid; if(v.paused){ var p = v.play(); if(p && p.catch) p.catch(function(){}); } else v.pause(); }
    function fullscreen(){
      var el = S && S.root; if(!el) return;
      if(S.root.classList.contains('emb')){
        // A provider's player: make it fill the screen. Real browser fullscreen where it exists (desktop, Android, iPad);
        // iPhone Safari only allows that for <video>, so the filled screen is the fullscreen there.
        var on = !S.root.classList.contains('full'); S.root.classList.toggle('full', on);
        try{
          if(on && el.requestFullscreen) el.requestFullscreen().then(function(){ try{ win.screen.orientation.lock('landscape').catch(function(){}); }catch(e){} }, function(){});
          else if(!on){ try{ win.screen.orientation.unlock(); }catch(e){} if(doc.fullscreenElement) doc.exitFullscreen(); }
        }catch(e){}
        return;
      }
      if(doc.fullscreenElement){ doc.exitFullscreen && doc.exitFullscreen(); }
      else if(el.requestFullscreen){ el.requestFullscreen().catch(function(){ note('Fullscreen is not available here.'); }); }
      else if(S.vid && S.vid.webkitEnterFullscreen){ S.vid.webkitEnterFullscreen(); }   // iPhone Safari
      else note('Fullscreen is not available here.');
    }
    function hint(side){ var h = q('.avx-hint.' + side); if(!h) return; h.classList.add('on'); clearTimeout(S.timers['h' + side]); S.timers['h' + side] = setTimeout(function(){ h.classList.remove('on'); }, 450); }

    // Controls show on any interaction and hide after a few seconds of nothing, while playing.
    function poke(){
      if(!S) return; S.root.classList.remove('idle'); clearTimeout(S.timers.idle);
      if(S.vid && !S.vid.paused && !S.root.classList.contains('failed')) S.timers.idle = setTimeout(function(){ if(S) S.root.classList.add('idle'); }, HIDE_MS);
    }

    function go(ep, lang, startAt){
      if(!S) return; persist();
      var a = S.a; S.ep = ep; S.skip = null; S.moving = false; S.root.classList.remove('failed'); q('.avx-err').classList.remove('na'); busy(true);
      core.resolveSource(a.aniId, ep, lang).then(function(src){
        if(!S) return;
        if(!src){ chrome(); report('none'); if(S.src && S.src.kind === 'embed' || core.srcHas(a.aniId, ep, lang) === false){ showNA(core.srcHas(a.aniId, ep, lang) === false ? lang : null, ep); return; } fail('No playable source is available for episode ' + ep + '.'); return; }
        attach(src, startAt || 0); chrome();
      }, function(){ fail('Could not look up this episode.'); });
    }
    function finish(){
      if(!S) return; var nx = stepEp(1);
      if(core.autoplay() && nx){ note('Next: episode ' + nx.ep + (nx.fellBack ? ' (' + (nx.lang === 'dub' ? 'Dub' : 'Sub') + ')' : ''), 2500); go(nx.ep, nx.lang, 0); }
      else { S.root.classList.remove('idle'); note(nx ? 'Episode finished.' : 'That was the last episode.', 5000); }
    }

    function menuSubs(){
      var m = q('.avx-menu'), subs = (S.src.subtitles || []); m.style.left = m.style.right = m.style.bottom = '';
      if(!subs.length){ note('This episode has no separate subtitle tracks. Subtitles may be part of the video.'); return; }
      if(m.classList.contains('on')){ m.classList.remove('on'); return; }
      m.innerHTML = '<button data-s="-1" class="' + (S.subIdx < 0 ? 'on' : '') + '">Off</button>' + subs.map(function(t, i){ return '<button data-s="' + i + '" class="' + (S.subIdx === i ? 'on' : '') + '">' + esc(t.label) + '</button>'; }).join('');
      m.classList.add('on');
    }

    function wire(){
      var r = S.root;
      r.addEventListener('click', function(e){
        var b = e.target.closest && e.target.closest('[data-a],[data-l],[data-s],[data-e],[data-p]');
        if(!(b && b.dataset.a === 'keys') && !(e.target.closest && e.target.closest('.avx-keys'))) keysCard(false);
        if(!b){ return; }
        poke();
        if(b.dataset.s != null){
          var i = Number(b.dataset.s); S.subIdx = i;
          var tr = S.vid ? S.vid.textTracks : []; for(var k = 0; k < tr.length; k++) tr[k].mode = (k === i ? 'showing' : 'disabled');
          q('.avx-menu').classList.remove('on'); return;
        }
        if(b.dataset.l){
          var L = b.dataset.l; if(L === S.lang) return;
          if(!hasLang(L, S.ep)){ showNA(L, S.ep); return; }
          core.setPref(L); go(S.ep, L, S.vid ? S.vid.currentTime : (S.provLast ? S.provLast.t : 0)); return;
        }
        if(b.dataset.a === 'cmgo'){ cmLoad(); var cg = q('.avx-cm'), bx = q('.avx-eps'); if(cg && bx){ if(bx.scrollHeight > bx.clientHeight + 1) bx.scrollTop = cg.offsetTop - bx.offsetTop; else { try{ cg.scrollIntoView({block: 'start'}); }catch(x){} } } return; }
        if(b.dataset.a === 'cmnow'){ var tn = nowT(), ti = q('.avx-cmt'); if(tn > 0){ S.cmT = fmt(tn); ti.value = S.cmT; } else { note('The player has not said where it is yet. Type the time, like 12:34.', 5000); ti.focus(); } return; }
        if(b.dataset.a === 'cmsp'){ S.cmSp = !S.cmSp; b.setAttribute('aria-pressed', S.cmSp ? 'true' : 'false'); return; }
        if(b.dataset.a === 'cmpic'){ var fi = q('.avx-cm input[type=file]'); if(fi) fi.click(); return; }
        if(b.dataset.a === 'cmunpic'){ S.cmImg = ''; renderCm(q('.avx-eps')); return; }
        if(b.dataset.a === 'cmat'){ jumpTo(Number(b.dataset.v)); return; }
        if(b.dataset.a === 'cmrev'){ (S.cmShown || (S.cmShown = {}))[b.dataset.v] = 1; b.parentNode.classList.remove('sp'); return; }
        if(b.dataset.a === 'cmsend'){ cmSend(); return; }
        if(b.dataset.a === 'cmdel'){ cmDel(b.dataset.v); return; }
        if(b.dataset.a === 'epf'){ S.epf = b.dataset.v; renderEps(); return; }
        if(b.dataset.a === 'epv'){ try{ win.localStorage.setItem('avx_epview', b.dataset.v); }catch(x){} renderEps(); return; }
        if(b.dataset.a === 'desc'){ b.classList.toggle('open'); return; }
        if(b.dataset.e){ var en = Number(b.dataset.e); if(en && en !== S.ep) go(en, S.lang, 0); return; }
        var a = b.dataset.a;
        if(a === 'close') close();
        else if(a === 'pp') toggle();
        else if(a === 'prev'){ var p = stepEp(-1); if(p) go(p.ep, p.lang, 0); }
        else if(a === 'nextep'){ var n = stepEp(1); if(n) go(n.ep, n.lang, 0); }
        else if(a === 'mute'){ if(S.vid){ S.vid.muted = !S.vid.muted; b.innerHTML = S.vid.muted ? I.mute : I.vol; } }
        else if(a === 'auto'){ core.setAutoplay(!core.autoplay()); chrome(); }
        else if(a === 'cc') menuSubs();
        else if(a === 'theater') theater();
        else if(a === 'keys') keysCard();
        else if(a === 'fs' || a === 'fsx') fullscreen();
        else if(a === 'tab'){ try{ win.open(S.src.url, '_blank', 'noopener'); }catch(e){} }
        else if(b.getAttribute('data-p')){ closeMenu(); pickProv(b.getAttribute('data-p')); }
        else if(a === 'srcm'){ menuSrcs(b); }
        else if(a === 'srcs'){ closeMenu(); try{ E.manage(function(){ if(S) chrome(); }); }catch(x){} }
        else if(a === 'reload'){ note('Reloading the player\u2026', 2000); go(S.ep, S.lang, S.provLast ? S.provLast.t : 0); }
        else if(a === 'diag'){ copyText(details()); note('Details copied. Paste them to whoever is helping you.', 3500); }
        else if(a === 'retry'){ go(S.ep, S.lang, S.vid ? S.vid.currentTime : 0); }
        else if(a === 'nano'){ hideNA(); }
        else if(a === 'nalang'){ var L2 = b.dataset.l2; hideNA(); core.setPref(L2); go(S.ep, L2, S.provLast ? S.provLast.t : (S.vid ? S.vid.currentTime : 0)); }
        else if(a === 'out'){ var A = S.a, EP = S.ep; close(); try{ E.fallback(A, EP); }catch(e){} }
      });
      // tap layer: single tap toggles the controls; double tap on the left/right third seeks 10 s; double tap in the middle toggles fullscreen
      q('.avx-tap').addEventListener('click', function(e){
        var rc = this.getBoundingClientRect(), x = (e.clientX - rc.left) / (rc.width || 1), z = x < 0.34 ? 'l' : (x > 0.66 ? 'r' : 'c'), now = Date.now();
        if(now - S.taps.t < 320 && S.taps.z === z){
          clearTimeout(S.timers.tap); S.taps.t = 0;
          if(z === 'l'){ seekBy(-10); hint('l'); } else if(z === 'r'){ seekBy(10); hint('r'); } else fullscreen();
          poke(); return;
        }
        S.taps = {t: now, z: z};
        clearTimeout(S.timers.tap);
        S.timers.tap = setTimeout(function(){
          if(!S) return;
          if(S.root.classList.contains('idle')) poke();
          else { toggle(); poke(); }
        }, 330);
      });
      q('.avx-eps').addEventListener('error', function(e){ var x = e.target; if(x && x.tagName === 'IMG'){ var th = x.parentNode; x.remove(); if(th) th.classList.add('gen'); } }, true);   // a still that fails to load falls back to the number
      r.addEventListener('mousemove', poke); r.addEventListener('touchstart', poke, {passive: true});
      var tl = q('.avx-tl');
      tl.addEventListener('input', function(){ S.scrub = true; var v = S.vid; if(v && v.duration) q('.avx-cur').textContent = fmt(tl.value / 1000 * v.duration); poke(); });
      tl.addEventListener('change', function(){ var v = S.vid; if(v && v.duration){ try{ v.currentTime = tl.value / 1000 * v.duration; }catch(e){} } S.scrub = false; tick(); });
      q('.avx-vol').addEventListener('input', function(){ if(S.vid){ S.vid.volume = Number(this.value); S.vid.muted = false; } });
      S.key = function(e){
        if(!S) return; var k = e.key, tg = e.target, typing = tg && tg.tagName === 'INPUT' && tg.type === 'search';
        if(tg && tg.tagName === 'INPUT' && tg.type === 'text'){ if(k === 'Escape') tg.blur(); return; }   // the time tag
        if(tg && tg.tagName === 'TEXTAREA'){ if(k === 'Escape'){ e.preventDefault(); tg.blur(); } else if(k === 'Enter' && !e.shiftKey && !e.isComposing){ e.preventDefault(); cmSend(); } return; }   // writing a comment: the shortcuts are letters too
        if(typing){ if(k === 'Escape'){ e.preventDefault(); if(tg.value){ tg.value = ''; S.epq = ''; filterEps(); } else tg.blur(); } return; }
        if(k === 'Escape' && q('.avx-keys').classList.contains('on')){ keysCard(false); return; }
        if(k === 'Escape' && q('.avx-menu').classList.contains('on')){ var mb = q('.avx-srcb'), viaSrc = mb && mb.getAttribute('aria-expanded') === 'true'; closeMenu(); if(viaSrc){ try{ mb.focus(); }catch(x){} } return; }   // an open menu closes first, not the player
        if(k === '/' || k === '?'){ var eq = q('.avx-eq'); if(k === '?') keysCard(); else if(eq && !eq.hidden && win.getComputedStyle(eq).display !== 'none'){ e.preventDefault(); eq.focus(); } return; }
        if(k === 'Escape' && S.root.classList.contains('full')){ fullscreen(); return; }
        if(k === 'Escape' && !doc.fullscreenElement){ close(); return; }
        if(k === ' ' || k === 'k'){ e.preventDefault(); toggle(); }
        else if(k === 'ArrowLeft'){ e.preventDefault(); seekBy(-10); hint('l'); }
        else if(k === 'ArrowRight'){ e.preventDefault(); seekBy(10); hint('r'); }
        else if(k === 'f'){ fullscreen(); }
        else if(k === 't'){ var tb = q('[data-a="theater"]'); if(tb && win.getComputedStyle(tb).display !== 'none') theater(); }
        else if(k === 'm'){ if(S.vid) S.vid.muted = !S.vid.muted; }
        else if(k === 'n'){ var n = stepEp(1); if(n) go(n.ep, n.lang, 0); }
        else if(k === 'p'){ var p = stepEp(-1); if(p) go(p.ep, p.lang, 0); }
        poke();
      };
      S.fsc = function(){ if(S && !doc.fullscreenElement && S.root.classList.contains('full') && S.fsNative){ S.root.classList.remove('full'); } S && (S.fsNative = !!doc.fullscreenElement); };
      doc.addEventListener('fullscreenchange', S.fsc);
      S.rsz = function(){ if(!S) return; clearTimeout(S.timers.rsz); S.timers.rsz = setTimeout(function(){ var bx = q('.avx-eps'); if(bx) renderSrcs(bx); }, 120); };   // turning the phone can change whether the list fits
      win.addEventListener('resize', S.rsz);
      doc.addEventListener('keydown', S.key); win.addEventListener('message', onProv);
      S.vis = function(){ if(doc.hidden) persist(); };
      doc.addEventListener('visibilitychange', S.vis);
      win.addEventListener('pagehide', S.vis);
    }

    function close(silent){
      if(!S || S.closed) return; S.closed = true;
      persist();
      Object.keys(S.timers).forEach(function(k){ clearTimeout(S.timers[k]); });
      try{ S.vid && S.vid.pause(); }catch(e){}
      if(S.hls){ try{ S.hls.destroy(); }catch(e){} }
      doc.removeEventListener('keydown', S.key); win.removeEventListener('message', onProv); doc.removeEventListener('fullscreenchange', S.fsc); win.removeEventListener('resize', S.rsz); doc.removeEventListener('visibilitychange', S.vis); win.removeEventListener('pagehide', S.vis);
      try{ if(doc.fullscreenElement) doc.exitFullscreen(); }catch(e){}
      S.root.remove(); var f = S.prevFocus; S = null;
      try{ if(!silent && f && f.focus) f.focus(); }catch(e){}
    }

    return {play: play, close: close, active: function(){ return !!S; }, _seekBy: seekBy, setReport: function(f){ E.report = f; }, setManage: function(f){ E.manage = f; }, setComments: function(o){ E.comments = o; }};
  }

  // Browser entry: run only on the public web build, and never in the native app.

  // ── AniSrc embed adapter (opt-in) ───────────────────────────────────────────
  // AniSrc documents a plain iframe embed (https://anisrc.ru/docs): /embed/anime/{anilistId}/{ep}[-dub].
  // This builds exactly that documented URL. Nothing is extracted, decrypted or proxied, and its
  // player and ads stay in a sandboxed iframe. Off unless the user sets localStorage avx_src=anisrc.
  // Playable episodes come from its published id lists (documented, CORS-enabled); if they can't
  // be read the embed is still offered and its own player reports a missing episode.
  // AniSrc's own palette (the --tb colour each theme= value sets in its player), so the player can follow
  // the user's WatchList theme: the nearest of these to the app's accent colour is used.
  var ANISRC_THEMES = {orange:[244,117,33], sakura:[255,95,162], ocean:[34,211,238], emerald:[52,211,153], sunset:[236,72,153], crimson:[239,68,68], gold:[250,204,21], mint:[163,230,53], royal:[168,85,247], mono:[228,228,231], neon:[6,182,212]};
  function parseColor(c){
    c = String(c || '').trim(); var m;
    if((m = /^#([0-9a-f]{6})$/i.exec(c))) return [parseInt(m[1].slice(0,2),16), parseInt(m[1].slice(2,4),16), parseInt(m[1].slice(4,6),16)];
    if((m = /^#([0-9a-f]{3})$/i.exec(c))) return [parseInt(m[1][0]+m[1][0],16), parseInt(m[1][1]+m[1][1],16), parseInt(m[1][2]+m[1][2],16)];
    if((m = /^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i.exec(c))) return [+m[1], +m[2], +m[3]];
    return null;
  }
  // Nearest AniSrc theme to an accent colour; '' when the colour can't be read (the player keeps its default).
  function themeForAccent(c){
    var rgb = parseColor(c); if(!rgb) return '';
    var best = '', bd = Infinity;
    Object.keys(ANISRC_THEMES).forEach(function(k){
      var t = ANISRC_THEMES[k], d = Math.pow(rgb[0]-t[0],2) + Math.pow(rgb[1]-t[1],2) + Math.pow(rgb[2]-t[2],2);
      if(d < bd){ bd = d; best = k; }
    });
    return best;
  }
  function anisrcSource(env){
    var BASE = 'https://anisrc.ru', lists = {}, loading = {};
    function load(name){
      if(lists[name]) return Promise.resolve(lists[name]);
      if(loading[name]) return loading[name];
      loading[name] = Promise.resolve().then(function(){
        var ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
        var t = setTimeout(function(){ if(ac) ac.abort(); }, 8000);
        return env.fetch(BASE + '/ids/' + name, {credentials: 'omit', signal: ac && ac.signal}).then(function(r){ clearTimeout(t); return r.ok ? r.text() : null; });
      }).then(function(txt){
        loading[name] = null;
        if(txt == null) return null;
        var set = {}; txt.split('\n').forEach(function(l){ l = l.trim(); if(/^\d+_\d+$/.test(l)) set[l] = 1; });
        return (lists[name] = set);
      }, function(){ loading[name] = null; return null; });
      return loading[name];
    }
    function has(aniId, ep, language){
      var set = lists[language === 'dub' ? 'eps_anilist_dub.txt' : 'eps_anilist.txt'];
      return set ? !!set[Number(aniId) + '_' + Number(ep)] : null;   // null until the list has loaded (or if it could not)
    }
    return {
      id: 'anisrc', name: 'AniSrc', authorized: true,
      ready: function(){ return Promise.all([load('eps_anilist.txt'), load('eps_anilist_dub.txt')]); },
      has: has,
      resolve: function(aniId, ep, lang){
        var id = Number(aniId), n = Number(ep);
        if(!(id > 0) || !(n >= 1) || n !== Math.floor(n)) return Promise.resolve(null);
        // Both lists decide: the wanted language if it is there, else the other one (the player says so), else unavailable.
        return Promise.all([load('eps_anilist.txt'), load('eps_anilist_dub.txt')]).then(function(){
          var want = lang === 'dub' ? 'dub' : 'sub', other = want === 'dub' ? 'sub' : 'dub', use = want;
          var w = has(id, n, want), o = has(id, n, other);
          if(w === false){ if(o === true) use = other; else return null; }   // published as not playable: say unavailable
          var th = ''; try{ th = themeForAccent(env.accent && env.accent()); }catch(e){}   // read at play time, so a theme change applies to the next episode
          return {kind: 'embed', lang: use, url: BASE + '/embed/anime/' + id + '/' + n + (use === 'dub' ? '-dub' : '') + '?autonext=0' + (th ? '&theme=' + th : ''), subtitles: [], startParam: 'startAt'};
        });
      }
    };
  }


  function hexOf(c){ var r = parseColor(c); return r ? r.map(function(n){ return ('0' + Math.max(0, Math.min(255, n)).toString(16)).slice(-2); }).join('') : ''; }
  function getJSON(env, url, ms){
    return Promise.resolve().then(function(){
      var ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var t = setTimeout(function(){ if(ac) ac.abort(); }, ms || 8000);
      return env.fetch(url, {credentials: 'omit', headers: {'Accept': 'application/json'}, signal: ac && ac.signal}).then(function(r){ clearTimeout(t); return r.ok ? r.json() : null; }, function(){ clearTimeout(t); return null; });
    }).catch(function(){ return null; });
  }

  // ── Animepapa embed adapter (opt-in) ────────────────────────────────────────
  // Animepapa documents an iframe embed (https://www.animepapa.cyou/developers): /embed/ani/{anilistId}/{ep}/{sub|dub},
  // and an open, CORS-enabled catalogue API that says which episodes exist in Sub and in Dub. Only those documented
  // pieces are used. Its player reports the picture heights it has, which is what lets the player move on under 720p.
  function animepapaSource(env){
    var BASE = 'https://www.animepapa.cyou', T = {}, L = {};
    function load(aniId){
      var id = Number(aniId); if(!(id > 0)) return Promise.resolve(null);
      if(T[id] !== undefined) return Promise.resolve(T[id]);
      if(L[id]) return L[id];
      L[id] = getJSON(env, BASE + '/api/v1/lookup?anilist=' + id).then(function(j){
        var d = j && j.data && j.data[0];
        if(!d) return null;                                   // could not ask: unknown
        if(!d.found || !d.title || !(+d.title.malId > 0)) return false;   // asked, and it is not in the catalogue
        return getJSON(env, BASE + '/api/v1/series/' + (+d.title.malId)).then(function(k){
          var list = k && k.data && k.data.episodeList; if(!Array.isArray(list)) return null;
          var eps = {}; list.forEach(function(e){ var n = Number(e && e.number); if(n >= 1) eps[n] = {sub: !!(e.available && e.available.sub), dub: !!(e.available && e.available.dub)}; });
          return {eps: eps};
        });
      }).then(function(v){ L[id] = null; if(v !== null) T[id] = v; return v; }, function(){ L[id] = null; return null; });
      return L[id];
    }
    function has(aniId, ep, language){
      var t = T[Number(aniId)]; if(t === undefined) return null; if(t === false) return false;
      var e = t.eps[Number(ep)]; return e ? !!e[language === 'dub' ? 'dub' : 'sub'] : false;
    }
    return {
      id: 'animepapa', name: 'Animepapa', authorized: true,
      ready: load, has: has,
      resolve: function(aniId, ep, lang){
        var id = Number(aniId), n = Number(ep);
        if(!(id > 0) || !(n >= 1) || n !== Math.floor(n)) return Promise.resolve(null);
        return load(id).then(function(t){
          if(!t) return null;   // not in its catalogue, or it could not be asked: leave it to the next source
          var want = lang === 'dub' ? 'dub' : 'sub', other = want === 'dub' ? 'sub' : 'dub', use = want;
          if(!has(id, n, want)){ if(has(id, n, other)) use = other; else return null; }
          var hx = ''; try{ hx = hexOf(env.accent && env.accent()); }catch(e){}
          return {kind: 'embed', lang: use, crop: 0, hello: 'animepapa', url: BASE + '/embed/ani/' + id + '/' + n + '/' + use + '?autonext=0' + (hx ? '&color=' + hx : ''), subtitles: [], startParam: 'start'};
        });
      }
    };
  }

  // ── VidRift embed adapter (opt-in) ──────────────────────────────────────────
  // VidRift documents an iframe embed (https://vidrift.net/docs): /embed/anilist/{anilistId}/{ep} for anime,
  // /embed/movie/{tmdbId} for films and /embed/tv/{tmdbId}/{season}/{episode} for TV. Its documentation says a
  // sandboxed frame cannot play, so this one source runs without a sandbox, and Settings says so before it is turned on.
  // WatchList keeps IMDb ids for films and TVmaze ids for TV; Wikidata (open, CORS-enabled) gives the matching TMDB id.
  function vidriftSource(env){
    var BASE = 'https://embed.vidrift.net', M = {}, TV = {};
    function tmdb(imdb, prop){
      var k = prop + imdb; if(M[k] !== undefined) return Promise.resolve(M[k]);
      if(!/^tt\d{5,10}$/.test(imdb)) return Promise.resolve(0);
      var qy = 'SELECT ?v WHERE { ?i wdt:P345 "' + imdb + '". ?i wdt:' + prop + ' ?v } LIMIT 1';
      return getJSON(env, 'https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(qy)).then(function(j){
        if(!j) return 0;
        var b = j.results && j.results.bindings && j.results.bindings[0], v = b && b.v && /^\d{1,9}$/.test(b.v.value) ? +b.v.value : 0;
        return (M[k] = v);
      });
    }
    function show(tvId){
      if(TV[tvId] !== undefined) return Promise.resolve(TV[tvId]);
      return getJSON(env, 'https://api.tvmaze.com/shows/' + tvId + '?embed=episodes').then(function(j){
        if(!j) return null;
        var im = String((j.externals && j.externals.imdb) || ''), eps = ((j._embedded && j._embedded.episodes) || []).filter(function(e){ return e && +e.season > 0 && +e.number > 0; });
        return (TV[tvId] = {imdb: im, eps: eps.map(function(e){ return [+e.season, +e.number]; })});
      });
    }
    function tail(lang){ var hx = ''; try{ hx = hexOf(env.accent && env.accent()); }catch(e){} return '?autonext=0' + (hx ? '&brandColor=' + hx : '') + (lang === 'dub' ? '&dub=1' : ''); }
    function out(path, lang){ return {kind: 'embed', lang: lang, crop: 0, sandbox: false, resume: 'vidrift', url: BASE + path + tail(lang), subtitles: []}; }
    return {
      id: 'vidrift', name: 'VidRift', authorized: true,
      has: function(){ return null; },   // it publishes no list of what it has
      resolve: function(key, ep, lang){
        var n = Number(ep), k = String(key), m;
        if(!(n >= 1) || n !== Math.floor(n)) return Promise.resolve(null);
        if((m = /^imdb:(tt\d{5,10})$/.exec(k))) return tmdb(m[1], 'P4947').then(function(id){ return id ? out('/embed/movie/' + id, 'sub') : null; });
        if((m = /^tvm:(\d{1,9})$/.exec(k))) return show(+m[1]).then(function(sh){
          var se = sh && sh.eps[n - 1]; if(!sh || !se) return null;
          return tmdb(sh.imdb, 'P4983').then(function(id){ return id ? out('/embed/tv/' + id + '/' + se[0] + '/' + se[1], 'sub') : null; });
        });
        var id = Number(key); if(!(id > 0)) return Promise.resolve(null);
        return Promise.resolve(out('/embed/anilist/' + id + '/' + n, lang === 'dub' ? 'dub' : 'sub'));
      }
    };
  }

  // What Settings shows for each source. Every line is something read in that provider's own documentation or seen
  // when its documented embed was loaded; nothing here is a promise about what a provider's catalogue holds.
  var SOURCES = [
    {id: 'anisrc', name: 'AniSrc', covers: 'Anime', make: anisrcSource,
      ups: ['Publishes which episodes it has in Sub and in Dub, so WatchList knows before you press play', 'Remembers where you stopped and marks episodes watched', 'Player colour follows your WatchList theme (nearest of its 11)'],
      downs: ['Anime only', 'Picture quality is set inside its player; it does not tell WatchList what it has', 'May show its own ads or a quick check before playing']},
    {id: 'animepapa', name: 'Animepapa', covers: 'Anime', make: animepapaSource,
      ups: ['Says per episode whether Sub and Dub exist', 'Reports picture quality, so WatchList moves on when the best is under 720p', 'Remembers where you stopped and marks episodes watched', 'Player uses your exact theme colour'],
      downs: ['Anime only', 'Its catalogue has gaps: a show AniSrc lists was missing when checked']},
    {id: 'vidrift', name: 'VidRift', covers: 'Anime \u00b7 Films \u00b7 TV', make: vidriftSource,
      ups: ['Plays films and TV shows as well as anime', 'Remembers where you stopped and marks episodes watched', 'Player uses your exact theme colour', 'Tries several servers by itself'],
      downs: ['Shows one ad (its documentation says so)', 'Relays video from other sites\u2019 servers, so what plays can change or stop', 'Cannot run in a locked-down frame, so its player is less contained than the others', 'Does not say in advance whether an episode or a dub exists', 'Films and TV need an id lookup that can miss']}
  ];

  function boot(){
    try{
      if(typeof V1_PUBLIC === 'undefined' || !V1_PUBLIC) return;
      if(typeof IS_NATIVE !== 'undefined' && IS_NATIVE) return;
      if(/WatchListNative/i.test((root.navigator && root.navigator.userAgent) || '')) return;
      var core = create({storage: root.localStorage, fetch: function(u,o){ return root.fetch(u,o); }});
      var P = makePlayer(core, {
        document: root.document, window: root,
        find: function(id){ return (typeof anime !== 'undefined') ? anime.find(function(x){ return x.id === id; }) : null; },
        mark: function(id, ep){ if(typeof autoMarkWatched === 'function') autoMarkWatched(id, ep); },   // the app's own progress + Undo
        fallback: function(a, ep){ if(typeof routeFree === 'function') routeFree(a, ep, true); },
        meta: (function(){   // {eps:{n:{img,title}}, info:{...}} from AniList, asked for once per show
          var C = {};
          function img(u){ return (typeof safeImg === 'function') ? safeImg(u || '') : ''; }
          function take(ent, M){
            var m = {}; ((M && M.streamingEpisodes) || []).forEach(function(e, i){
              if(!e || !e.title) return; var en = (String(e.title).match(/\d+/) || [])[0], n = en ? +en : i + 1; if(m[n]) return;
              m[n] = {img: img(e.thumbnail), title: String(e.title).replace(/^\s*(episode|ep\.?)\s*\d+\s*([-\u2013\u2014:.]\s*)?/i, '').trim()};
            });
            var info = null;
            if(M){
              var desc = String(M.description || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
              info = {desc: desc, score: +M.averageScore || 0, duration: +M.duration || 0, format: M.format || '', status: M.status || '', season: M.season || '', year: +M.seasonYear || 0,
                genres: (M.genres || []).map(String), studios: ((M.studios && M.studios.nodes) || []).map(function(x){ return String(x && x.name || ''); }).filter(Boolean),
                alt: String((M.title && M.title.romaji) || '')};
            }
            ent.v = {eps: m, info: info};
          }
          return function(a, done){
            var id = a && +a.aniId; if(!id) return null;
            if(C[id]) return C[id].v;
            var ent = C[id] = {v: null};
            try{
              root.fetch('https://graphql.anilist.co', {method: 'POST', headers: {'Content-Type': 'application/json', 'Accept': 'application/json'}, body: JSON.stringify({query: 'query($id:Int){Media(id:$id,type:ANIME){title{romaji} description(asHtml:false) averageScore duration format status season seasonYear genres studios(isMain:true){nodes{name}} streamingEpisodes{title thumbnail}}}', variables: {id: id}})})
                .then(function(r){ if(!r.ok) throw 0; return r.json(); })
                .then(function(j){ take(ent, j && j.data && j.data.Media); if(done) done(); })
                .catch(function(){ ent.v = {eps: {}, info: null}; });   // nothing extra this session; numbers and titles still show
            }catch(e){ ent.v = {eps: {}, info: null}; }
            return null;
          };
        })(),
        sourceName: function(a){   // what the app calls the place Watch opens for this show
          try{ var cur = (a && a.srcUrl && String(a.srcUrl).trim()) || ''; if(cur){ var hit = (typeof watchServices === 'function' ? watchServices() : []).filter(function(x){ return x.url === cur; })[0]; return hit ? hit.name : 'your pinned link'; } }catch(e){}
          return 'your usual source';
        }
      });
      // Third-party players are a choice the user makes in Settings (stored as avx_src, a comma list). Animepapa is on until they choose otherwise: it reports picture quality, so the player moves on when the best is under 720p.
      var DEFAULT_SRC = 'animepapa';
      function srcFetch(u,o){ return root.fetch(u,o); }
      function accent(){ try{ return root.getComputedStyle(root.document.documentElement).getPropertyValue('--a'); }catch(e){ return ''; } }
      function onIds(){ try{ var raw = root.localStorage.getItem('avx_src'); var v = String(raw === null ? DEFAULT_SRC : raw).split(','); return SOURCES.map(function(x){ return x.id; }).filter(function(id){ return v.indexOf(id) >= 0; }); }catch(e){ return []; } }
      function apply(ids){   // registered in the listed order, which is the order they are tried in
        SOURCES.forEach(function(x){ core.unregisterSource(x.id); });
        SOURCES.forEach(function(x){ if(ids.indexOf(x.id) >= 0) core.registerSource(x.make({fetch: srcFetch, accent: accent})); });
      }
      core.source = function(){ return onIds().join(','); };
      core.sources = function(){ var on = onIds(); return SOURCES.map(function(x){ return {id: x.id, name: x.name, covers: x.covers, ups: x.ups.slice(), downs: x.downs.slice(), on: on.indexOf(x.id) >= 0}; }); };
      core.setSourceOn = function(id, want){
        var on = onIds().filter(function(x){ return x !== id; }); if(want && SOURCES.some(function(x){ return x.id === id; })) on.push(id);
        on = SOURCES.map(function(x){ return x.id; }).filter(function(x){ return on.indexOf(x) >= 0; });
        try{ root.localStorage.setItem('avx_src', on.join(',')); }catch(e){}   // an empty string means the user turned every source off; only a key never written falls back to the default
        apply(onIds()); return core.source();
      };
      core.setSource = function(on){ return core.setSourceOn('anisrc', !!on); };
      core.sourceSummary = function(){ var n = core.sources().filter(function(x){ return x.on; }).map(function(x){ return x.name; }); return n.length ? 'On: ' + n.join(', ') : 'Off: Watch opens your usual source'; };
      // The list in Settings: every source with what is good and not so good about it, and a switch each.
      core.openSources = function(done){
        var doc = root.document, old = doc.getElementById('avx-srcs'); if(old) old.remove();
        if(!doc.getElementById('avx-srcs-css')){
          var st = doc.createElement('style'); st.id = 'avx-srcs-css';
          st.textContent = [
            '#avx-srcs{position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.55);display:flex;align-items:flex-end;justify-content:center;font:inherit}',
            '#avx-srcs .bx{background:var(--bg2,#141419);color:var(--t1,#f2f2f5);width:100%;max-width:560px;max-height:min(88vh,88dvh);overflow:auto;border-radius:18px 18px 0 0;padding:18px 16px calc(18px + env(safe-area-inset-bottom));box-sizing:border-box}',
            '@media(min-width:640px){#avx-srcs{align-items:center}#avx-srcs .bx{border-radius:18px}}',
            '#avx-srcs h2{margin:0;font-size:18px;flex:1}#avx-srcs .hd{display:flex;align-items:center;gap:10px;margin-bottom:8px}',
            '#avx-srcs .x{border:0;background:transparent;color:inherit;font-size:15px;padding:8px 10px;border-radius:10px;cursor:pointer}',
            '#avx-srcs p{margin:0 0 12px;color:var(--t2,#a9a9b6);font-size:13px;line-height:1.45}',
            '#avx-srcs .c{border:1px solid var(--b1,rgba(255,255,255,.1));border-radius:14px;padding:12px 14px;margin-top:10px}',
            '#avx-srcs .c.on{border-color:var(--a,#e03d55)}',
            '#avx-srcs .r{display:flex;align-items:center;gap:10px}#avx-srcs .n{flex:1;min-width:0}#avx-srcs .n b{font-size:15px;display:block}#avx-srcs .n small{color:var(--t3,#6d6d7b);font-size:12px}',
            '#avx-srcs .sw{flex:none;width:46px;height:28px;border-radius:14px;border:0;background:var(--b2,rgba(255,255,255,.18));position:relative;cursor:pointer;padding:0}',
            '#avx-srcs .sw:after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#fff;transition:transform .15s}',
            '#avx-srcs .sw[aria-checked=true]{background:var(--a,#e03d55)}#avx-srcs .sw[aria-checked=true]:after{transform:translateX(18px)}',
            '#avx-srcs .g{display:grid;grid-template-columns:1fr 1fr;gap:4px 14px;margin-top:10px}@media(max-width:460px){#avx-srcs .g{grid-template-columns:1fr}}',
            '#avx-srcs h3{margin:0 0 4px;font-size:12px;color:var(--t2,#a9a9b6);font-weight:600}',
            '#avx-srcs ul{margin:0;padding:0;list-style:none}#avx-srcs li{font-size:13px;line-height:1.4;color:var(--t2,#a9a9b6);padding:2px 0 2px 16px;position:relative}',
            '#avx-srcs li:before{position:absolute;left:0;font-weight:700}#avx-srcs .up li:before{content:"+";color:#3ecf8e}#avx-srcs .dn li:before{content:"\u2212";color:#f0a04b}'
          ].join('\n');
          doc.head.appendChild(st);
        }
        function eh(t){ return String(t).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
        var w = doc.createElement('div'); w.id = 'avx-srcs'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-label', 'Watch inside WatchList');
        function draw(){
          w.innerHTML = '<div class="bx"><div class="hd"><h2>Watch inside WatchList</h2><button class="x" data-x="1">Done</button></div>' +
            '<p>Turn on the players you want. These are third-party players: their video, ads and availability are their own, and WatchList cannot verify their content rights.</p>' +
            '<p>WatchList tries them from the top down. It moves to the next one when an episode or the Sub or Dub you asked for is missing, or when a player reports a picture under 720p. With none on, Watch opens your usual source.</p>' +
            core.sources().map(function(x){
              return '<div class="c' + (x.on ? ' on' : '') + '"><div class="r"><div class="n"><b>' + eh(x.name) + '</b><small>' + eh(x.covers) + '</small></div>' +
                '<button class="sw" role="switch" aria-checked="' + (x.on ? 'true' : 'false') + '" aria-label="' + eh(x.name) + '" data-id="' + eh(x.id) + '"></button></div>' +
                '<div class="g"><div class="up"><h3>Good</h3><ul>' + x.ups.map(function(t){ return '<li>' + eh(t) + '</li>'; }).join('') + '</ul></div>' +
                '<div class="dn"><h3>Not so good</h3><ul>' + x.downs.map(function(t){ return '<li>' + eh(t) + '</li>'; }).join('') + '</ul></div></div></div>';
            }).join('') + '</div>';
        }
        function shut(){ w.remove(); doc.removeEventListener('keydown', key, true); try{ if(typeof renderSettings === 'function') renderSettings(); }catch(e){} try{ if(typeof done === 'function') done(); }catch(e){} }
        function key(e){ if(e.key === 'Escape'){ e.stopPropagation(); shut(); } }
        w.addEventListener('click', function(e){
          var b = e.target.closest ? e.target.closest('[data-id],[data-x]') : null;
          if(e.target === w || (b && b.getAttribute('data-x'))){ shut(); return; }
          if(b){ var id = b.getAttribute('data-id'); core.setSourceOn(id, b.getAttribute('aria-checked') !== 'true'); draw(); var f = w.querySelector('[data-id="' + id + '"]'); if(f) f.focus(); }
        });
        doc.addEventListener('keydown', key, true);
        draw(); doc.body.appendChild(w); var first = w.querySelector('.sw'); if(first) first.focus();
        return true;
      };
      apply(onIds());
      // Playback problem reports: on unless the user turns them off (avx_report=0). Sent to WatchList's own sync
      // worker; a few per session at most, and the same problem only once.
      var sent = {}, nSent = 0;
      function uaFamily(){
        var u = String((root.navigator && root.navigator.userAgent) || ''), os = /iPhone|iPad|iPod/.test(u) ? 'iOS' : /Android/.test(u) ? 'Android' : /Mac OS X/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : /Linux/.test(u) ? 'Linux' : 'Other';
        var br = /Edg\//.test(u) ? 'Edge' : /Firefox\//.test(u) ? 'Firefox' : /Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : 'Other';
        return os + ' ' + br;
      }
      core.reports = function(){ try{ return root.localStorage.getItem('avx_report') !== '0'; }catch(e){ return true; } };
      core.toggleReports = function(){ try{ if(core.reports()) root.localStorage.setItem('avx_report', '0'); else root.localStorage.removeItem('avx_report'); }catch(e){} return core.reports(); };
      P.setReport(function(r){
        if(!core.reports() || typeof SYNC_URL !== 'string' || !/^https:\/\//.test(SYNC_URL)) return;
        var k = [r.src, r.show, r.ep, r.lang, r.why].join('|'); if(sent[k] || nSent >= 12) return; sent[k] = 1; nSent++;
        r.op = 'pf_send'; r.on = core.source(); r.ua = uaFamily(); r.v = (typeof APP_VERSION === 'string') ? APP_VERSION : '';
        try{ root.fetch(SYNC_URL, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(r), credentials: 'omit', keepalive: true}).catch(function(){}); }catch(e){}
      });
      P.setManage(function(done){ core.openSources(done); });
      // Comments between friends. WatchList's own friend code and friends list say who you are and whose comments
      // to ask for; the write key is made on this device and proves later comments and deletes are yours.
      (function(){
        var g = function(n){ try{ return typeof root[n] === 'function' ? root[n] : null; }catch(e){ return null; } };
        var url = function(){ return (typeof SYNC_URL === 'string' && /^https:\/\//.test(SYNC_URL)) ? SYNC_URL : ''; };
        var me = function(){ try{ var f = g('myFriendCode'); return f ? String(f() || '') : ''; }catch(e){ return ''; } };
        var pals = function(){ try{ var f = g('friendsList'); return (f ? f() : []).filter(function(x){ return x && /^[A-Za-z0-9]{10,64}$/.test(x.code || ''); }); }catch(e){ return []; } };
        var key = function(){ try{ var k = root.localStorage.getItem('avx_cmkey'); if(!/^[A-Za-z0-9]{20,64}$/.test(k || '')){ var a = new Uint8Array(24); root.crypto.getRandomValues(a); k = [].map.call(a, function(b){ return 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]; }).join(''); root.localStorage.setItem('avx_cmkey', k); } return k; }catch(e){ return ''; } };
        var post = function(b){ return root.fetch(url(), {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(b), credentials: 'omit'}).then(function(r){ return r.ok ? r.json() : null; }); };
        var sync = function(){ try{ var f = g('syncCode'); return f ? String(f() || '') : ''; }catch(e){ return ''; } };
        P.setComments({
          can: function(){ return !!(url() && me()); },
          me: me,
          friends: function(){ return pals().length; },
          name: function(m){ var f = pals().filter(function(x){ return x.code === m.code; })[0], lbl = g('friendLabel'); return f ? (lbl ? lbl(f) : (f.alias || f.name || '')) : ''; },
          // Only codes in your own friends list (and yours) are ever asked for, so a comment is shown to friends only.
          load: function(show){ var codes = [me()].concat(pals().map(function(x){ return x.code; })).slice(0, 40); return post({op: 'cm_list', show: show, codes: codes}).then(function(j){ if(!j || !Array.isArray(j.comments)) throw 0; return j.comments.filter(function(m){ return m && codes.indexOf(m.code) >= 0 && typeof m.text === 'string'; }); }); },
          send: function(show, ep, text, o){ var nm = ''; try{ var f = g('myFriendName'); nm = f ? String(f() || '') : ''; }catch(e){} return post({op: 'cm_send', code: me(), key: key(), sync: sync(), name: nm, show: show, ep: ep, text: text, t: (o && o.t) || 0, sp: (o && o.sp) ? 1 : 0, img: (o && o.img) || ''}).then(function(j){ return j && j.comment ? j.comment : null; }); },
          img: function(code, id){ return post({op: 'cm_img', code: code, id: id}).then(function(j){ return j && j.img ? j.img : ''; }); },
          del: function(show, id){ return post({op: 'cm_del', code: me(), key: key(), sync: sync(), show: show, id: id}).then(function(j){ return !!(j && j.ok); }); }
        });
      })();
      core.play = P.play; core.closePlayer = P.close; core.playerActive = P.active;
      root.AVX = core;
    }catch(e){}
  }

  if(typeof module !== 'undefined' && module.exports){ module.exports = {create: create, makePlayer: makePlayer, anisrcSource: anisrcSource, animepapaSource: animepapaSource, vidriftSource: vidriftSource, SOURCES: SOURCES, themeForAccent: themeForAccent}; }
  else boot();
})(typeof window !== 'undefined' ? window : globalThis);
