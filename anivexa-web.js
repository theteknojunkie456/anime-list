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
  var KEY_POS = 'avx_pos_v1';       // resume positions, kept apart from the list (never synced into it)
  var TIMEOUT_MS = 4000;              // /episodes can be slower than a cached AniList hit
  var TTL_OK = 6 * 3600 * 1000;       // a good answer is reused for six hours
  var TTL_FAIL = 10 * 60 * 1000;      // a failure is remembered briefly, so we do not hammer
  var MAX_ENTRIES = 120;
  var BREAKER_FAILS = 3;              // consecutive failures before pausing all requests
  var BREAKER_PAUSE = 5 * 60 * 1000;

  function create(env){
    var store = env.storage, fetchFn = env.fetch, now = env.now || Date.now;
    var inflight = {}, fails = 0, pausedUntil = 0, TIMEOUT = env.timeoutMs || TIMEOUT_MS;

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
      var id = validId(aniId); ep = Number(ep); t = Number(t); dur = Number(dur);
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
      var r = readPos()[validId(aniId)]; if(!r) return null;
      if(r.dur - r.t < 30){ var nx = step(aniId, r.ep, 1); return nx ? {ep: nx.ep, t: 0, lang: nx.lang} : {ep: r.ep, t: 0, lang: r.lang}; }
      return {ep: r.ep, t: r.t < 10 ? 0 : r.t, lang: r.lang};
    }

    // ── Playback sources ──────────────────────────────────────────────────────
    // Which adapters may supply video is decided here, not by whatever a backend
    // returns. An adapter must declare itself authorized and implement
    // resolve(aniId, ep, lang) -> Promise<{kind:'hls'|'mp4'|'embed', url, subtitles?}|null>.
    // None are registered: Anivexa's own stream/embed fields are never read, and no
    // adapter here decrypts or bypasses anything.
    var adapters = [];
    function registerSource(a){
      if(!a || a.authorized !== true || typeof a.resolve !== 'function' || !a.id) return false;
      if(adapters.some(function(x){ return x.id === a.id; })) return false;
      adapters.push(a); return true;
    }
    function resolveSource(aniId, ep, language){
      var l = lang(aniId, ep).use || language;
      var i = 0;
      function next(){
        if(i >= adapters.length) return Promise.resolve(null);   // nothing authorized: the caller falls back
        var a = adapters[i++];
        return Promise.resolve().then(function(){ return a.resolve(aniId, ep, l); }).then(function(r){
          var ok = r && /^(hls|mp4|embed)$/.test(r.kind) && typeof r.url === 'string' && /^https:\/\//i.test(r.url);
          return ok ? {kind: r.kind, url: r.url, subtitles: r.subtitles || [], by: a.id, lang: l} : next();
        }, next);
      }
      return next();
    }

    return {pref: pref, setPref: setPref, lang: lang, langs: langs, step: step, savePos: savePos, resumeAt: resumeAt, registerSource: registerSource, resolveSource: resolveSource,
            enabled: enabled, base: base, peek: peek, resolve: resolve, prime: prime, pending: pending,
            _parseEpisodes: parseEpisodes, _parseMap: parseMap};
  }

  // Browser entry: run only on the public web build, and never in the native app.
  function boot(){
    try{
      if(typeof V1_PUBLIC === 'undefined' || !V1_PUBLIC) return;
      if(typeof IS_NATIVE !== 'undefined' && IS_NATIVE) return;
      if(/WatchListNative/i.test((root.navigator && root.navigator.userAgent) || '')) return;
      root.AVX = create({storage: root.localStorage, fetch: function(u,o){ return root.fetch(u,o); }});
    }catch(e){}
  }

  if(typeof module !== 'undefined' && module.exports){ module.exports = {create: create}; }
  else boot();
})(typeof window !== 'undefined' ? window : globalThis);
