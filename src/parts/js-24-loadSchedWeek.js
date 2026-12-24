// NOBODY SHOULD WATCH A SPINNER FOR SOMETHING THE APP ALREADY KNOWS.
//
// His phone, 2026-12-07: "Loading schedule..." sitting there. The week was
// fetched before anything was drawn, and the fetch is four sequential requests
// with a 700ms pause wedged between them -- so the screen stayed empty for the
// round trips AND for two seconds of deliberate waiting, every single time it
// was opened, including for a week it had already looked up a minute earlier.
//
// Three things were wrong and all three are the same mistake: treating the feed
// as the only source of truth. The app already stores an airing time per show,
// last week's answer is still good, and the chunks have no reason to queue.
// So: draw what is known immediately, then refine it when the feed replies.
let _schedSeq=0;
async function loadSchedWeek(ws){
  const startSec=Math.floor(ws.getTime()/1000),endSec=startSec+7*86400;
  const seq=++_schedSeq;
  const paint=list=>{
    if(seq!==_schedSeq)return;            // they have moved on to another week
    renderSchedDays(ws,list.concat(schedReadEntries(startSec,endSec)).sort((x,y)=>x.airingAt-y.airingAt));
  };
  let eps=schedCache[startSec];
  if(!eps){
    // Last time's answer, then what the list itself knows. Either beats a spinner,
    // and in the common case -- the same week, opened again -- it IS the answer.
    const warm=schedCacheRead(startSec)||schedFallback(startSec,endSec);
    if(warm.length)paint(warm);
    try{eps=await fetchSchedEpisodes(startSec,endSec);}catch(e){eps=schedFallback(startSec,endSec);}
    schedCache[startSec]=eps; try{schedCacheWrite(startSec,eps);}catch(e){}
  }
  // Added after the cache, so a week already fetched still picks up chapters —
  // and it's local work off the feed, so there's no request to wait on.
  try{await readerCodes();}catch(e){}
  paint(eps);
}
// The cache survives the sheet being closed, and the app being closed. It keeps
// only the few fields the feed actually told us: the title, the cover and the
// lag are rebuilt from the list, so a renamed show or a new cover is never
// served stale out of here -- and a week costs a few hundred bytes rather than
// every cover URL twice, which matters in a store that has already been full.
const SCHED_CACHE_KEY='sched_weeks', SCHED_TTL=6*3600*1000;
function schedCacheAll(){try{const v=JSON.parse(localStorage.getItem(SCHED_CACHE_KEY)||'{}');return(v&&typeof v==='object')?v:{};}catch(e){return{};}}
function schedCacheRead(startSec){
  try{
    const rec=schedCacheAll()[String(startSec)];
    if(!rec||!Array.isArray(rec.e)||Date.now()-(+rec.at||0)>SCHED_TTL)return null;
    const byId=new Map(anime.map(a=>[a.id,a]));
    const out=[];
    rec.e.forEach(x=>{
      const a=byId.get(x.i);
      const rel=String(x.i||'').indexOf('rel:')===0;
      if(!a&&!rel)return;                    // the show was removed — so is its row
      out.push({id:x.i,title:a?a.title:(x.n||''),img:a?a.img:'',episode:x.e,airingAt:x.t,
        aniId:x.a,lag:a?subLagMins(itemHost(a)):0,delayed:x.d||0});
    });
    return out.length?out:null;
  }catch(e){return null;}
}
function schedCacheWrite(startSec,eps){
  const all=schedCacheAll();
  all[String(startSec)]={at:Date.now(),e:(eps||[]).map(x=>{
    const o={i:x.id,e:x.episode,t:x.airingAt,a:x.aniId};
    if(x.delayed)o.d=x.delayed;
    if(String(x.id||'').indexOf('rel:')===0)o.n=x.title;   // not on the list, so nothing to rebuild it from
    return o;})};
  // Four weeks is more than anybody pages through in a sitting.
  const keys=Object.keys(all).sort((a,b)=>(all[b].at||0)-(all[a].at||0));
  keys.slice(4).forEach(k=>{delete all[k];});
  try{localStorage.setItem(SCHED_CACHE_KEY,JSON.stringify(all));}catch(e){}
}
function schedFallback(startSec,endSec){
  const out=[];schedWatchItems().forEach(a=>{if(a.airAt&&a.airAt>=startSec&&a.airAt<endSec)out.push({id:a.id,title:a.title,img:a.img,episode:a.airEp||0,airingAt:a.airAt,aniId:a.aniId,lag:subLagMins(itemHost(a))});});
  return out.sort((x,y)=>x.airingAt-y.airingAt);
}
async function fetchSchedEpisodes(startSec,endSec){
  const watch=schedWatchItems();const byAni={};watch.forEach(a=>{if(a.aniId)byAni[a.aniId]=a;});
  const ids=Object.keys(byAni).map(Number);
  if(!ids.length)return schedFallback(startSec,endSec);
  const out=[],seen=new Set();
  // ALL THE CHUNKS AT ONCE. They were queued with 700ms of sleep between them,
  // which on a 154-title list is two seconds of doing nothing added to four round
  // trips -- for a request AniList is happy to answer four of in parallel, well
  // inside its 90-a-minute budget. The only thing the queue was buying was the
  // 429 retry, and a retry can simply be a retry.
  const chunks=[];
  for(let i=0;i<ids.length;i+=50)chunks.push(ids.slice(i,i+50));
  const ask=async chunk=>{
    const q='{Page(perPage:50){airingSchedules(mediaId_in:['+chunk.join(',')+'],airingAt_greater:'+(startSec-1)+',airingAt_lesser:'+endSec+',sort:TIME){mediaId episode airingAt}}}';
    for(let tries=0;tries<2;tries++){
      const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query:q})});
      if(r.status===429){await pause(1500);continue;}
      const j=await r.json();
      return (j&&j.data&&j.data.Page&&j.data.Page.airingSchedules)||[];
    }
    return [];
  };
  const settled=await Promise.all(chunks.map(c=>ask(c).catch(()=>[])));
  for(const arr of settled){
    {
      arr.forEach(s=>{const a=byAni[s.mediaId];if(!a)return;const k=s.mediaId+':'+s.episode;if(seen.has(k))return;seen.add(k);
        // The one thing this screen can be wrong about without anyone noticing:
        // it keeps showing a time that has quietly moved, and you find out by
        // turning up to nothing. We already hold the time last known for this
        // exact episode, so if the feed now says later, say so. Only later counts
        // \u2014 an episode pulled forward is not a delay. Ten minutes of slack
        // keeps feed jitter from crying wolf.
        const known=(+a.airEp===+s.episode)?(+a.airAt||0):0;
        const delayed=(known&&s.airingAt>known+600)?known:0;
        out.push({id:a.id,title:a.title,img:a.img,episode:s.episode,airingAt:s.airingAt,aniId:s.mediaId,lag:subLagMins(itemHost(a)),delayed});});
    }
  }
  watch.forEach(a=>{if(!a.airAt||a.airAt<startSec||a.airAt>=endSec)return;const k=(a.aniId||a.id)+':'+(a.airEp||0);if(seen.has(k))return;seen.add(k);out.push({id:a.id,title:a.title,img:a.img,episode:a.airEp||0,airingAt:a.airAt,aniId:a.aniId,lag:subLagMins(itemHost(a))});});
  return out.sort((x,y)=>x.airingAt-y.airingAt);
}
function renderSchedDays(ws,eps){
  const cont=document.getElementById('schedDays');if(!cont)return;
  if(!eps.length){cont.innerHTML='<div class="sched-empty-all"><div class="empty-icon">'+icon('calendar')+'</div><p>Nothing airing or releasing this week.<br>Add an airing show to <b>Watching</b>, or a running series to <b>Reading</b>, and it\'ll show up here.</p></div>';return;}
  const notifSet=notifyOn()?new Set(notifyAnimeIds()):null;
  const notifSetR=notifyOn()&&typeof notifyMangaIds==='function'?new Set(notifyMangaIds()):null;
  const todayKey=schedDayKey(new Date());
  let _nextDone=false;   // exactly one row in the week is the next to air
  let html='';
  for(let i=0;i<7;i++){
    const day=new Date(ws);day.setDate(day.getDate()+i);
    const dk=schedDayKey(day);
    const dEps=eps.filter(e=>schedDayKey(new Date(e.airingAt*1000))===dk);
    const cls='sched-day'+(dk===todayKey?' is-today':'')+(dk<todayKey?' is-past':'');
    const pill=dk===todayKey?'<span class="sched-today-pill">Today</span>':'';
    let rows='';
    if(dEps.length){
      dEps.forEach(e=>{
        const t=new Date(e.airingAt*1000).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
        const ch=((e.title||'?').charAt(0)||'?').replace(/[^A-Za-z0-9]/g,'')||'?';
        const thumb=e.img?'<img class="sched-thumb" decoding="async" src="'+escH(e.img)+'" alt="" loading="lazy" onerror="this.outerHTML=schPh(\''+ch+'\')">':schPh(ch);
        const nset=e.read?notifSetR:notifSet;
        const bell=nset&&e.aniId&&nset.has(e.aniId)?'<span class="sched-bell" title="Notifications on">'+icon('bell')+'</span>':'';
        var _isRel=e.id&&(''+e.id).indexOf('rel:')===0;var _click=_isRel?("addRelatedSched('"+e.aniId+"')"):("openDetail('"+e.id+"')");var _newt=_isRel?'<span class="sched-new">NEW</span>':'';
        var _cd='<span class="sched-cd" data-at="'+e.airingAt+'" data-lag="'+(e.lag||0)+'"'+(e.read?' data-day="1"':'')+'>'+schedCountdown(e.airingAt,!!e.read,e.lag)+'</span>';
        var _was=e.delayed?'<span class="sched-delay">Delayed</span>':'';
        var _sub=(e.read?('New chapter \u00b7 expected'):('Ep '+(e.episode||'?')+' \u00b7 '+t))+' \u00b7 '+_cd;
        var _next=(!_nextDone&&e.airingAt*1000>Date.now())?(_nextDone=true,' is-next'):'';
        var _nx=_next?'<span class="sched-next-tag">Airing next</span>':'';
        rows+='<div class="sched-row'+(e.read?' is-read':'')+_next+(e.delayed?' is-delayed':'')+'" role="button" tabindex="0" onclick="'+_click+'">'+thumb+'<div class="sched-row-main"><div class="sched-row-title">'+_was+schEsc(e.title)+_newt+bell+_nx+'</div><div class="sched-row-sub">'+_sub+'</div></div></div>';
      });
    }else rows='<div class="sched-empty-day">—</div>';
    html+='<div class="'+cls+'"><div class="sched-day-head"><span class="sched-day-name">'+day.toLocaleDateString([],{weekday:'long'})+'</span><span class="sched-day-date">'+schedFmt(day)+'</span>'+pill+'</div><div class="sched-day-body">'+rows+'</div></div>';
  }
  cont.innerHTML=html;
  schedTickStart();
}

// ─── FOR YOU (tailored recommendations — AniList recommendation graph) ───────
let fyCache={watch:null,read:null};
function fyPh(ch){return '<div class="fy-ph">'+ch+'</div>';}
// One answer to "do I already have this?", for anything offering you titles.
// Keyed by AniList id and by every name we know a thing under, because half the
// point is catching the copy that never got an id.
var _popHave=null;
function alreadyHave(){
  const keys=new Set();
  const add=a=>{
    if(!a)return;
    if(a.aniId)keys.add('ani:'+a.aniId);
    [a.title,...(Array.isArray(a.alt)?a.alt:[])].forEach(t=>{
      titleAliases(t).forEach(x=>{const n=normTitle(x); if(n)keys.add('t:'+n);});
    });
  };
  anime.forEach(add);
  try{archiveList().forEach(add);}catch(e){}
  return keys;
}
function haveThis(keys,media){
  if(!media)return false;
  if(media.id&&keys.has('ani:'+media.id))return true;
  const t=media.title||{};
  return [t.english,t.romaji,t.native,media.title&&typeof media.title==='string'?media.title:null]
    .filter(Boolean)
    .some(n=>{const k=normTitle(n);return k&&keys.has('t:'+k);});
}
function openForYou(){openSheet('forYouSheet');}
function refreshForYou(){fyCache[viewKind==='read'?'read':'watch']=null;renderForYou();}
function renderForYou(){
  const body=document.getElementById('forYouBody');if(!body)return;
  const kind=viewKind==='read'?'read':'watch',isRead=kind==='read';
  const intro='<div class="fy-intro">Tailored to what you '+(isRead?'read':'watch')+' — community picks that aren\'t on your list yet.</div>';
  if(fyCache[kind]){body.innerHTML=intro+fyGridHTML(fyCache[kind],kind);return;}
  body.innerHTML=intro+'<div class="fy-loading"><div class="fy-spin">'+icon('loader')+'</div><p>Finding '+(isRead?'series':'shows')+' you\'ll love…</p></div>';
  computeForYou(kind).then(recs=>{fyCache[kind]=recs;const sh=document.getElementById('forYouSheet');if(sh&&sh.classList.contains('on'))renderForYou();}).catch(()=>{fyCache[kind]=[];renderForYou();});
}
function fyGridHTML(recs,kind){
  const isRead=kind==='read';
  if(!recs||!recs.length)return '<div class="fy-empty"><div class="empty-icon">'+icon('compass')+'</div><p>No fresh picks yet. Add or finish a few '+(isRead?'series under <b>Reading</b>':'shows under <b>Watching</b>')+' and we\'ll tailor recommendations to your taste.</p></div>';
  return '<div class="fy-grid">'+recs.map(x=>{
    const r=x.rec,t=r.title.english||r.title.romaji||'?';
    const ch=((t.charAt(0)||'?').replace(/[^A-Za-z0-9]/g,''))||'?';
    const img=r.coverImage&&r.coverImage.large;
    const score=r.averageScore?'<div class="fy-score">'+icon('star')+Math.round(r.averageScore)+'</div>':'';
    const genres=(r.genres||[]).slice(0,2).join(' · ');
    const srcs=[...x.srcs];
    const because='Because you '+(isRead?'read ':'watched ')+schEsc(srcs[0]||'')+(srcs.length>1?' +'+(srcs.length-1)+' more':'');
    const cover=img?'<img class="fy-img" src="'+escH(img)+'" alt="" loading="lazy" onerror="this.outerHTML=fyPh(\''+ch+'\')">':fyPh(ch);
    return '<div class="fy-card"><div class="fy-wrap">'+cover+score+'</div><div class="fy-title">'+schEsc(t)+'</div>'+(genres?'<div class="fy-meta">'+schEsc(genres)+'</div>':'')+'<div class="fy-because">'+because+'</div><button class="fy-plan" onclick="fyPlan('+r.id+',this,\''+kind+'\')">'+icon('plus')+'Plan</button></div>';
  }).join('')+'</div>';
}
async function computeForYou(kind){
  const K=kind==='read'?'read':'watch',WANT=K==='read'?'MANGA':'ANIME';
  const W={finished:3,watching:2,plan:1};
  let sources=anime.filter(a=>kindOf(a)===K&&a.aniId&&W[a.status]);
  if(!sources.length){try{if(typeof fetchCovers==='function')await fetchCovers();}catch(e){}sources=anime.filter(a=>kindOf(a)===K&&a.aniId&&W[a.status]);}
  if(!sources.length)return [];
  const top=sources.map(a=>({aniId:a.aniId,title:a.title,w:W[a.status]})).sort((a,b)=>b.w-a.w).slice(0,24);
  // Everything you already have, by id AND by name. Ids alone missed the rows
  // that never linked to a database entry — the ones the fix bar counts — so the
  // compass cheerfully suggested shows already sitting in your list under a
  // slightly different spelling. Archived titles count too: you set those aside
  // deliberately, and being offered them back is the opposite of help.
  const onList=alreadyHave();
  const agg={};
  for(let i=0;i<top.length;i+=8){
    const batch=top.slice(i,i+8);
    const q='{'+batch.map((s,j)=>'m'+j+':Media(id:'+s.aniId+'){recommendations(sort:RATING_DESC,perPage:8){nodes{rating mediaRecommendation{id type isAdult title{romaji english} coverImage{large} genres averageScore}}}}').join(' ')+'}';
    try{
      const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query:q})});
      if(r.status===429){await pause(1500);i-=8;continue;}
      const j=await r.json(),data=(j&&j.data)||{};
      batch.forEach((s,idx)=>{
        const md=data['m'+idx];if(!md||!md.recommendations)return;
        (md.recommendations.nodes||[]).forEach(n=>{
          const rec=n.mediaRecommendation;if(!rec||!rec.id)return;
          if(haveThis(onList,rec))return;
          if(rec.type&&rec.type!==WANT)return;               // a manga's anime adaptation is not a reading pick
          if(isAdultMedia(rec))return;                      // never recommend adult titles
          if(!rec.coverImage||!rec.coverImage.large)return;
          if(!agg[rec.id])agg[rec.id]={score:0,srcs:new Set(),rec};
          agg[rec.id].score+=s.w*(n.rating>0?n.rating:1);
          agg[rec.id].srcs.add(s.title);
        });
      });
    }catch(e){}
    if(i+8<top.length)await pause(650);
  }
  const arr=Object.values(agg);
  arr.forEach(x=>{if(x.srcs.size>=2)x.score*=1.2;});
  arr.sort((a,b)=>b.score-a.score);
  return arr.slice(0,20);
}
function fyPlan(aniId,btn,kind){
  kind=kind==='read'?'read':'watch';
  const x=(fyCache[kind]||[]).find(o=>o.rec.id===aniId);if(!x)return;
  const r=x.rec;
  anime.unshift({id:uid(),title:r.title.english||r.title.romaji,status:'plan',kind:kind,aniId:r.id,img:(r.coverImage&&r.coverImage.large)||'',eps:'',epTotal:0,time:'',genre:(r.genres||[]).join(', '),order:[],notes:'',rating:0,fav:false,upd:Date.now()});
  dedupeAnime();save();render();setTimeout(fetchCovers,300);
  if(typeof toast==='function')toast('Added to Plan');
  fyCache[kind]=(fyCache[kind]||[]).filter(o=>o.rec.id!==aniId);
  const card=btn&&btn.closest?btn.closest('.fy-card'):null;
  if(card){card.classList.add('leaving');setTimeout(()=>{card.parentNode&&card.remove();},300);}
}

// 2.4s is right for "Saved" and far too short for a sentence that tells you
// where a setting is. Anything that asks the reader to DO something gets longer.
// ONE PLACE THAT TAPS BACK.
//
// There were already two scattered navigator.vibrate calls with a hardcoded 12,
// which is both the wrong number for most of what it was used for and invisible
// on iOS, where vibrate() does not exist at all. The official app CAN do real
// haptics through the bridge it already uses for Face ID, so this asks for one
// and lets the shell decide what it feels like.
//
// Three weights, deliberately few. A tick for passing something, a tap for
// changing something, a thud for finishing something. Anything more and the
// phone is buzzing at you for scrolling, which is the thing nobody wants.
const HAPTIC={tick:6,tap:11,done:[14,30,16]};
function tap(kind){
  try{
    if(typeof IS_NATIVE!=='undefined'&&IS_NATIVE){
      window.webkit.messageHandlers.wl.postMessage({type:'haptic',kind:String(kind||'tap')});
      return;
    }
    if(navigator.vibrate)navigator.vibrate(HAPTIC[kind]||HAPTIC.tap);
  }catch(e){}
}
function toast(msg,ms,undo){
  const el=document.getElementById('toast');
  el.textContent=msg;
  // An action, when the thing just done is worth taking back. textContent above
  // still does the escaping; this only appends a button after it.
  if(typeof undo==='function'){
    const b=document.createElement('button');
    b.className='toast-undo'; b.type='button'; b.textContent='Undo';
    b.onclick=()=>{ try{undo();}catch(e){} el.classList.remove('on'); clearTimeout(toastT); };
    el.appendChild(b);
  }
  // A link, for the one case where the only thing left IS a link: the browser
  // refused to open a tab, and printing an address nobody can tap would be a
  // worse answer than none. Built as an element, like the Undo button, so the
  // escaping above still stands.
  else if(undo&&typeof undo==='object'&&/^https?:\/\//i.test(String(undo.href||''))){
    const a=document.createElement('a');
    a.className='toast-link'; a.href=String(undo.href);
    a.target='_blank'; a.rel='noopener noreferrer';
    a.textContent=String(undo.label||'Open');
    el.appendChild(a);
  }
  el.classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>el.classList.remove('on'),ms||2200);}

// ─── SERVICE WORKER + SEAMLESS AUTO-UPDATE ───────────────────────────────────
try{
  if('serviceWorker'in navigator&&!location.href.includes('claude.ai')){
    const hadController=!!navigator.serviceWorker.controller;
    let reloading=false;
    navigator.serviceWorker.addEventListener('controllerchange',()=>{
      // a new version took over — reload once so the fresh app shows immediately.
      // guard against the very first install (no prior controller) and reload loops.
      if(reloading||!hadController)return;
      reloading=true;
      safeReload();          // waits if they're mid-episode, mid-party or typing
    });
    navigator.serviceWorker.register('./sw.js').then(reg=>{
      reg.update().catch(()=>{});
      // re-check for a new version whenever the app is brought back to the foreground
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)reg.update().catch(()=>{});});
    }).catch(()=>{});
  }
}catch(e){}

// ─── AUTO-UPDATE ────────────────────────────────────────────────────────────
// The service worker reloads only when IT changes, but most updates are HTML-only.
// So we also watch the deployed file's version tag (ETag): when it changes a new
// build is live → reload to pick it up. Never yanks you out of a video or mid-type;
// it waits for a calm moment (next refocus / when you're idle).
let _bootVer=null,_updateReady=false,_updSnap=null;
// The fallback here used to fetch the WHOLE app to read one header. index.html is
// ~900KB and this runs every 30 seconds while the app is open, so on any network
// that strips the ETag from a HEAD — a proxy, a captive portal, some mobile
// carriers — it quietly became ~2MB a minute of someone's data to answer "is
// there a new version".
//
// A Range request asks for one byte instead. It carries the same validators, and
// a server that ignores Range sends 200 with the body — so the fallback is tried
// once, and if the response wasn't a 206 the whole approach is abandoned for the
// session rather than repeated forever.
let _verMode='head';        // 'head' → 'range' → 'off'
// 'off' USED TO BE FOREVER, AND THAT IS WHY A PHONE FELL BEHIND.
//
// One Range request that did not come back 206 disabled version checking for the
// whole session. The reasoning was sound — do not re-download a 900KB bundle to
// learn there is no new version — but the conclusion was too strong, because that
// request goes through the service worker, which is network-first. A single
// flaky moment on mobile serves it from Cache Storage as a 200, the check reads
// that as "this server ignores Range", and the app stops looking for updates
// until it is force-quit. Which is exactly what it looked like from the outside:
// a device that quietly stayed on an old build for no reason anyone could see.
//
// So giving up is temporary now. It backs off for ten minutes rather than for
// good, and coming back online clears it immediately — a network that just
// changed is the single best moment to try again.
let _verOffUntil=0;
function _verGiveUp(){ _verMode='off'; _verOffUntil=Date.now()+600000; }
function _verRevive(){ if(_verMode==='off'&&Date.now()>=_verOffUntil){_verMode='head';_verOffUntil=0;} }
try{window.addEventListener('online',()=>{_verMode='head';_verOffUntil=0;});}catch(e){}
async function _liveVer(){
  _verRevive();
  if(_verMode==='off')return '';
  const u='./?_ck='+Date.now();
  const readV=r=>r.headers.get('etag')||r.headers.get('last-modified')||'';
  try{
    let v=readV(await fetch(u,{method:'HEAD',cache:'no-store'}));
    if(v)return v;
    if(_verMode==='head')_verMode='range';
    if(_verMode==='range'){
      const r=await fetch(u,{cache:'no-store',headers:{Range:'bytes=0-0'}});
      v=readV(r);
      if(r.status!==206){_verGiveUp();return '';}     // Range ignored, or the worker answered from cache — stand down, briefly
      if(v)return v;
      _verGiveUp();
    }
    return '';
  }catch(e){return '';}
}
// A silent reload mid-episode reads as the app randomly locking itself, because
// a locked list gates the app on every boot. The guard knew about the in-app
// player but not the other three ways you can be watching — the YouTube overlay,
// a watch party's screen share, or a site opened in the browser that you're
// about to come back from.
function _updBusy(){
  const on=id=>{const e=document.getElementById(id);return !!(e&&e.classList.contains('on'));};
  if(on('playerView')||on('shareView')||on('ytView'))return true;
  try{if(watchingNow())return true;}catch(e){}                         // any player at all, the in-app one included
  if(document.getElementById('ytOverlay'))return true;                 // licensed YouTube playback
  if(typeof extId!=='undefined'&&extId)return true;                    // away watching, will return
  // In a party, a reload doesn't just interrupt one person — it drops them from
  // the room and the call while everyone else waits. Never update mid-party.
  try{if(typeof partyActive==='function'&&partyActive())return true;}catch(e){}
  try{if(_jitsiApi||nativeCallOn())return true;}catch(e){}             // in the voice/video call
  const el=document.activeElement; if(el&&/^(INPUT|TEXTAREA)$/.test(el.tagName)&&(el.value||'').length)return true;   // mid-typing
  return false;
}
// Snapshot where you are (tab, filter, sort, scroll) so the post-reload app can put
// you right back — the update should feel like nothing happened, not a jump to top.
// ─── WHAT'S NEW ─────────────────────────────────────────────────────────────
// The app updates itself silently (checkUpdate → _applyUpdate → reload), which
// is good for staying current and bad for knowing anything changed. This tells
// people what they got, in plain language.
//
// EDIT THIS on every user-visible change: bump `v` and write `notes` the way
// you'd explain it to a friend — what they can now do, not what the code does.
// No version numbers or jargon in the notes; the date IS the version.
// What's new, on first open after an update. Kept SHORT on purpose: a note was
// being prepended here with every change and never taken away, so this had grown
// to 33 cards — a changelog wearing the clothes of an announcement. Nobody taps
// Next thirty-two times, so the effect of adding the thirty-third note was to
// bury the first. Highlights only, newest release, six or seven at most; the
// full history lives in git where it belongs.
const RELEASE={
  v:'2026-12-13.121',
  title:'Letterboxd, dates and Jellyfin',
  push:'Your Letterboxd films come over in one go, every title says when you watched it, and Watch can open your Jellyfin server.',
  notes:[
    'Your <b>Letterboxd</b> films come over in one go: Settings, Import / Export, choose the export. Ratings, dates, reviews and the watchlist come with them.',
    'Every title says <b>when you watched it</b>: the day you finished, or how long since you last picked it up. Settings has the whole list under <b>When did I watch it?</b>',
    'Run your own <b>Jellyfin</b> server? Connect it in Settings and Watch on a title opens it there.',
    '<b>Read</b> is back on the web version. It opens the link you pinned for the series.',
    'Your <b>keys and settings stay saved</b>. When a list grew past what the small on-device store holds, everything else quietly stopped saving: the admin key, your sources, your settings, all gone on the next launch. The list now moves to the larger store when it has to, and the small one is kept for the things that have nowhere else to go.',
    '<b>Watch opens the episode you tap</b>. Tapping an older episode of a show you have finished no longer opens the last one.'
  ],
};
// The rows animate in once, on the first paint of a session. render() runs on
// every tap, and re-animating the whole list each time was a lot of compositing
// for something you only enjoy the first time.
try{
  document.body.classList.add('first-paint');
  setTimeout(()=>{try{document.body.classList.remove('first-paint');}catch(e){}},1200);
}catch(e){}
const SEEN_REL='seen_release';
// True if this browser has ever held a list — even one locked behind a password
// (the stored blob exists before it's decrypted). Lets "what's new" reach a
// returning user on first rollout without mistaking them for a new install.
function hasStoredList(){try{return !!localStorage.getItem(LSKEY)||localStorage.getItem(ENCFLAG)==='1'||listInIDB();}catch{return false;}}
function seenRelease(){try{return localStorage.getItem(SEEN_REL)||'';}catch{return '';}}
function markReleaseSeen(){try{localStorage.setItem(SEEN_REL,RELEASE.v);}catch{}}
// Only for people who were already here. A brand-new install gets the tutorial
// instead — "what's new" is meaningless when everything is new.
function maybeShowWhatsNew(){
  const seen=seenRelease();
  if(seen===RELEASE.v)return;                   // already told them
  if(appLocked)return;                          // wait until they're actually in
  // Distinguish a brand-new install from an existing user meeting this system for
  // the first time. A returning user already has a list (or a stored one behind a
  // lock); a fresh install has neither. Without this, the FIRST rollout would
  // silently mark-seen and notify nobody — the one update that most needs telling.
  const returning=!!seen || (Array.isArray(anime)&&anime.length>0) || hasStoredList();
  markReleaseSeen();
  if(!returning)return;                          // genuinely new → the tutorial covers it
  const box=document.getElementById('newsBody');
  if(!box)return;
  const notes=RELEASE.notes||[];
  // One change per card, swiped left to right. `markReleaseSeen()` above already
  // wrote this version, so however they leave — swipe, Done, or Close — this
  // release never opens again.
  box.innerHTML=`<p class="ai-desc" style="margin-bottom:12px;color:var(--t1);font-size:calc(15px*var(--tx,1));font-weight:800">${escH(RELEASE.title)}</p>`
    +`<div class="wn-pager" id="wnPager">`
    +notes.map((n,i)=>`<div class="wn-card"><div class="wn-n">${i+1} of ${notes.length}</div><div class="wn-txt">${n}</div></div>`).join('')
    +`</div><div class="wn-dots" id="wnDots">`
    +notes.map((_,i)=>`<div class="wn-dot${i?'':' on'}"></div>`).join('')
    +`</div><button class="parse-btn" id="wnBtn" onclick="wnNext()">${notes.length>1?'Next':'Done'}</button>`;
  const pg=document.getElementById('wnPager');
  if(pg)pg.addEventListener('scroll',()=>{clearTimeout(_wnT);_wnT=setTimeout(_wnSync,60);},{passive:true});
  openSheet('newsSheet');
}
// Which card is centred right now, from the scroll position.
let _wnT=0;
function _wnIdx(){
  const pg=document.getElementById('wnPager');
  if(!pg||!pg.children.length)return 0;
  const step=pg.children[0].offsetWidth+12;      // card + gap
  return Math.max(0,Math.min(pg.children.length-1,Math.round(pg.scrollLeft/step)));
}
// Keep the dots and the button label honest whether they swiped or tapped Next.
function _wnSync(){
  const pg=document.getElementById('wnPager'),dots=document.getElementById('wnDots'),btn=document.getElementById('wnBtn');
  if(!pg||!dots)return;
  const i=_wnIdx(),last=pg.children.length-1;
  [...dots.children].forEach((d,n)=>d.classList.toggle('on',n===i));
  if(btn)btn.textContent=(i>=last)?'Done':'Next';
}
function wnNext(){
  const pg=document.getElementById('wnPager');
  if(!pg){closeAll();return;}
  const i=_wnIdx(),last=pg.children.length-1;
  if(i>=last){closeAll();return;}               // seen it all — gone for good
  // Direct assignment, not a smooth scrollTo: inside this sheet, an animated
  // scroll fights `scroll-snap-type:x mandatory` and springs back to card 1.
  // Snapping already lands the card cleanly, so the jump reads fine.
  pg.scrollLeft=pg.children[i+1].offsetLeft-pg.offsetLeft;
  _wnSync();
}
function _snapUpd(){
  try{const pg=document.getElementById('pageEl');
    sessionStorage.setItem('justUpdated',JSON.stringify({k:viewKind,f:filterStatus,s:sortMode,y:pg?Math.round(pg.scrollTop):0}));
  }catch(e){}
}
// Read that snapshot on boot and restore tab/filter/sort BEFORE the first render
// (scroll is restored after, once the list has height). Silent if there's none.
function _restoreUpd(){
  try{const j=sessionStorage.getItem('justUpdated'); if(!j)return;
    sessionStorage.removeItem('justUpdated');
    const s=(j==='1')?{}:(JSON.parse(j)||{}); _updSnap=s;   // '1' = legacy flag, no position
    if(s.k==='watch'||s.k==='read'||s.k==='screen')viewKind=s.k;
    if(s.f)filterStatus=s.f;
    if(s.s)sortMode=s.s;
  }catch(e){_updSnap=null;}
}
// NOTHING interrupts someone who is watching.
//
// A new service worker takes over the instant it installs (sw.js calls
// skipWaiting + clients.claim), and the controllerchange handler reloaded on
// the spot — so every deploy threw anyone mid-episode back to the source site
// at zero seconds, with the whole episode to sit through again. _updBusy()
// already described exactly when that's unacceptable; the reload path just
// never asked.
//
// Every reload now goes through here. If the moment is bad it waits for a
// better one rather than cancelling — the update still lands, just not on top
// of someone's episode.
// Is someone watching right now? Used to stand every background job down.
//
// iOS reclaims memory from a backgrounded PWA, and when it does the page
// reloads and the episode starts over — which is the one failure the app can
// influence but not command. Every joule spent animating a carousel nobody can
// see, behind a full-screen player, is a joule pushing toward that eviction.
function watchingNow(){
  try{ if(window.AVX&&AVX.playerActive())return true; }catch(e){}   // web build only: the in-app player is a player too. Without this, every deploy reloaded the page mid-episode and the background jobs kept running behind it.
  try{const e=document.getElementById('playerView');return !!(e&&e.classList.contains('on'));}
  catch(e){return false;}
}
let _pendingReload=false;
function safeReload(){
  if(_pendingReload)return;
  _pendingReload=true;
  const go=()=>{
    let busy=false; try{busy=_updBusy();}catch(e){}
    if(busy){setTimeout(go,4000);return;}     // still watching — ask again shortly
    try{_snapUpd();}catch(e){}
    location.reload();
  };
  go();
}
function _applyUpdate(){
  if(!_updateReady||_updBusy())return;
  safeReload();
}
async function checkUpdate(){
  const v=await _liveVer(); if(!v)return;
  if(!_bootVer){_bootVer=v;return;}                 // first run → remember the running version
  if(v!==_bootVer){_updateReady=true;_applyUpdate();}
}
try{
  setTimeout(checkUpdate,3000);                                                         // learn the running version shortly after boot
  setInterval(()=>{if(watchingNow())return;checkUpdate();},30000);                      // then poll every 30s, never mid-episode
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkUpdate();});// on refocus
  window.addEventListener('focus',()=>{checkUpdate();});                                 // re-poll (not just apply a pending one)
  window.addEventListener('online',()=>{checkUpdate();});                               // the moment the network is back
  // iOS standalone PWAs (and Safari's back/forward cache) resume the page via
  // `pageshow` — a signal the events above routinely miss, which is why a patch
  // could sit unseen until a manual reload. Re-check the instant the page is
  // shown again, and nudge the service worker to look for a new build too.
  window.addEventListener('pageshow',()=>{
    try{if(navigator.serviceWorker&&navigator.serviceWorker.getRegistration)navigator.serviceWorker.getRegistration().then(r=>{if(r)r.update().catch(()=>{});}).catch(()=>{});}catch(_){}
    checkUpdate();
  });
}catch(e){}

// ─── KEYBOARD ───────────────────────────────────────────────────────────────
// ── DESKTOP KEYBOARD LAYER ──────────────────────────────────────────────────
// Power-user nav for a real keyboard: / search · a add · h/l/←/→ move card ·
// j/k/↑/↓ move a row · Enter open · Esc close · ? help. Completely inert on touch
// (no physical keyboard) and whenever you're typing, locked, or a sheet/overlay
// owns the screen — so phone/portrait use is untouched.
let _kbIdx=-1;
function _kbTyping(){const el=document.activeElement;if(!el)return false;const t=(el.tagName||'').toLowerCase();return t==='input'||t==='textarea'||t==='select'||el.isContentEditable;}
function _kbBlocked(){
  if(typeof appLocked!=='undefined'&&appLocked)return true;
  return !!document.querySelector('.sheet.on,.onb.on,.lockscreen.on,#playerView.on,#shareView.on');
}
function _kbCards(){return Array.prototype.slice.call(document.querySelectorAll('#pageEl .pcard'));}
function _kbCols(cards){if(cards.length<2)return 1;const top=cards[0].offsetTop;let n=0;for(let i=0;i<cards.length;i++){if(cards[i].offsetTop===top)n++;else break;}return n||1;}
function _kbFocus(i){
  const cards=_kbCards();if(!cards.length){_kbIdx=-1;return;}
  _kbIdx=Math.max(0,Math.min(i,cards.length-1));
  cards.forEach((c,j)=>c.classList.toggle('kbfocus',j===_kbIdx));
  try{cards[_kbIdx].scrollIntoView({block:'nearest',behavior:_scrollBehavior()});}catch(e){}
}
function _kbClear(){document.querySelectorAll('.pcard.kbfocus').forEach(c=>c.classList.remove('kbfocus'));_kbIdx=-1;}
function _kbCardId(){const ids=_cardIds();return (_kbIdx>=0&&ids[_kbIdx])?ids[_kbIdx]:null;}
function _detailOpen(){try{return !!detailId&&!!document.querySelector('#detailSheet.on');}catch(e){return false;}}
// The card-grid version of toggleFav(), which only knows about the open title.
function kbFav(id){
  const a=anime.find(x=>x.id===id);if(!a)return;
  const was=!!a.fav;
  pushUndo(was?'unfavourited':'favourited',
    ()=>{const x=anime.find(y=>y.id===id);if(!x)return;if(was)x.fav=true;else delete x.fav;touch(x);},
    ()=>{const x=anime.find(y=>y.id===id);if(!x)return;if(was)delete x.fav;else x.fav=true;touch(x);});
  if(was)delete a.fav;else a.fav=true;
  touch(a);save();
  try{render();}catch(e){}
  toast(was?'Removed from favourites':'Added to favourites');
}
// Holding shift while moving extends the selection instead of replacing it —
// the same contract as a file list or a spreadsheet, which is where the reflex
// comes from. The card you started on is the anchor; everything between it and
// where you are now is selected, so backing up unselects rather than piling on.
function _kbSelectTo(i){
  const ids=_cardIds();if(!ids.length)return;
  if(_bulkAnchor<0)_bulkAnchor=_kbIdx<0?i:_kbIdx;
  const [a,b]=_bulkAnchor<i?[_bulkAnchor,i]:[i,_bulkAnchor];
  bulkSel=new Set();
  for(let j=a;j<=b;j++)if(ids[j])bulkSel.add(ids[j]);
  render();
  // render() rebuilds the grid, so the focus ring has to be put back on.
  setTimeout(()=>_kbFocus(i),0);
}
function _kbMove(d,extend){
  const cards=_kbCards();if(!cards.length)return;
  const i=Math.max(0,Math.min((_kbIdx<0?0:_kbIdx)+d,cards.length-1));
  if(extend)return _kbSelectTo(i);
  _kbFocus(i);
}
function _kbMoveRow(dir,extend){
  const cards=_kbCards();if(!cards.length)return;
  const i=Math.max(0,Math.min((_kbIdx<0?0:_kbIdx)+dir*_kbCols(cards),cards.length-1));
  if(extend)return _kbSelectTo(i);
  _kbFocus(i);
}
// Grouped the way you use them, because a flat list of eighteen rows is a
// reference card nobody reads twice. A blank label starts a group.
const KB_HELP=[
  ['','Finding things'],
  ['/','Search'],
  ['⌘ K','Search'],
  ['1 … 5','All, Watching, Plan, Finished, Dropped'],
  ['a','Add a title'],
  ['s','Stats'],
  ['c','Cloud backup'],
  ['⌘ ,','Settings'],
  ['?','This help'],
  ['Esc','Clear selection / close'],
  ['','Moving around'],
  ['h l ← →','Move between cards'],
  ['j k ↑ ↓','Move a whole row'],
  ['⇧ + ←→↑↓','Select a run of cards'],
  ['Space','Add one card to the selection'],
  ['⌘ A','Select everything on screen'],
  ['⌘ ⇧ A','Clear the selection'],
  ['Enter','Open, or act on the selection'],
  ['Right-click','Act on a card'],
  ['','Changing things'],
  ['e','Edit the focused card'],
  ['f','Favourite the focused card'],
  ['⌘ ⌫','Remove the focused card, or the selection'],
  ['⌘ Z','Undo'],
  ['⌘ ⇧ Z','Redo'],
  ['⌘ Y','Redo'],
  ['','With a title open'],
  ['.','Next episode'],
  [',','Previous episode'],
  ['w p d x','Watching, Plan, Done, Dropped'],
  ['f','Favourite'],
  ['e','Edit'],
  ['⌫','Remove'],
];
function toggleKbHelp(){
  let el=document.getElementById('kbHelp');
  if(!el){
    el=document.createElement('div');el.id='kbHelp';el.className='kbhelp';el.onclick=ev=>{if(ev.target===el)closeKbHelp();};
    el.innerHTML='<div class="kbhelp-card"><div class="kbhelp-h">Keyboard shortcuts</div>'+
      KB_HELP.map(r=>r[0]===''
        ? '<div class="kbhelp-grp">'+schEsc(r[1])+'</div>'
        : '<div class="kbhelp-row"><span>'+schEsc(r[1])+'</span><span class="keys">'+r[0].split(' ').map(k=>'<span class="kbkey">'+schEsc(k)+'</span>').join('')+'</span></div>').join('')+'</div>';
    document.body.appendChild(el);
  }
  el.classList.toggle('on');
}
function closeKbHelp(){const el=document.getElementById('kbHelp');if(el)el.classList.remove('on');}
// Anything given role="button" has to behave like one from the keyboard and from VoiceOver's
// double-tap, which arrives as a click already. Enter and Space press it. Native controls, fields
// and anything that handles its own keys are left alone.
document.addEventListener('keydown',e=>{
  if(e.key!=='Enter'&&e.key!==' ')return;
  const el=e.target;
  if(!el||el.getAttribute('role')!=='button'||/^(BUTTON|A|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(el.tagName))return;
  if(el.hasAttribute('onkeydown')||e.defaultPrevented)return;
  e.preventDefault();el.click();
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    if(bulkOn()){bulkClear();return;}      // clear the selection before closing anything else
    closeKbHelp();closeAll();closeConfirm();closeYT();if(_kbTyping()&&document.activeElement.blur)document.activeElement.blur();_kbClear();return;}
  // THE FEW COMBOS THE APP CLAIMS. Everything after this line bails on
  // ⌘/Ctrl so the browser keeps the rest (⌘L, ⌘T, ⌘R…). They live here, in
  // the same handler as the rest, so they share its typing and blocked guards
  // instead of growing a second set that drifts from them.
  if((e.metaKey||e.ctrlKey)&&!e.altKey){
    // NOTHING while the list is locked. `anime` is an empty placeholder then,
    // so an undo would operate on nothing, and ⌘K or ⌘, would hand somebody
    // the app around the lock screen. _kbBlocked() covers this for the plain
    // keys below; these run above it and need saying separately.
    if(typeof appLocked!=='undefined'&&appLocked)return;
    const k=String(e.key||'').toLowerCase();
    // Inside a field ⌘Z is the browser's own undo of your typing, which is the
    // one you want there.
    if(k==='z'&&!_kbTyping()){e.preventDefault();if(e.shiftKey)redoLast();else undoLast();return;}
    // ⌘Y is redo everywhere outside the Mac, and plenty of people reach for it
    // on one anyway. Two keys for the same thing costs nothing.
    if(k==='y'&&!_kbTyping()){e.preventDefault();redoLast();return;}
    if(k==='k'&&!e.shiftKey&&!_kbTyping()){e.preventDefault();
      const s2=document.getElementById('searchIn');if(s2){_kbClear();s2.focus();try{s2.select();}catch(_){}}return;}
    // ⌘/ is the shortcut card in most things that have one.
    if(e.key==='/'&&!_kbTyping()){e.preventDefault();if(!_kbBlocked())toggleKbHelp();return;}
    // ⌘, is Settings on a Mac and harmless anywhere else.
    if(e.key===','&&!_kbTyping()){e.preventDefault();try{openSheet('settingsSheet');}catch(_){}return;}
    if(k==='a'&&!_kbTyping()&&!_kbBlocked()){e.preventDefault();if(e.shiftKey)bulkClear();else bulkAll();return;}
    // ⌘⌫ is "delete what is selected" in every file list there has ever
    // been. It still asks first — the shortcut saves a reach, not a decision.
    if((e.key==='Backspace'||e.key==='Delete')&&!_kbTyping()&&!_kbBlocked()){
      if(bulkOn()){e.preventDefault();openBulkMenu();return;}
      const ids=_cardIds();
      if(_kbIdx>=0&&ids[_kbIdx]){e.preventDefault();confirmDelete(ids[_kbIdx]);return;}
    }
    return;
  }
  if(e.altKey)return;
  // WITH A TITLE OPEN. These run before the blocked check on purpose: "a sheet
  // is open" is the state they exist for, not a reason to ignore them.
  if(typeof appLocked!=='undefined'&&appLocked)return;
  if(!_kbTyping()&&_detailOpen()){
    if(e.key==='.'||e.key==='>'){e.preventDefault();bumpEp(1);return;}
    if(e.key===','||e.key==='<'){e.preventDefault();bumpEp(-1);return;}
    if(e.key==='f'||e.key==='F'){e.preventDefault();toggleFav();return;}
    if(e.key==='e'||e.key==='E'){e.preventDefault();try{editItem(detailId);}catch(_){}return;}
    // The four statuses, by their first letter — w, p, d for done, x for
    // dropped. All four are undoable, which is what makes them safe to put one
    // keypress away.
    const st={w:'watching',p:'plan',d:'finished',x:'dropped'}[String(e.key).toLowerCase()];
    if(st){e.preventDefault();try{setDetailStatus(st);}catch(_){}return;}
    if(e.key==='Backspace'||e.key==='Delete'){e.preventDefault();try{confirmDelete(detailId);}catch(_){}return;}
  }
  if(e.key==='/'&&!_kbTyping()){e.preventDefault();
    // In an open party, "/" jumps to the chat so you can talk; otherwise it focuses search.
    const partyOpen=(()=>{try{return document.getElementById('partySheet').classList.contains('on');}catch(_){return false;}})();
    const chat=partyOpen&&document.getElementById('ptMsg');
    if(chat){chat.focus();return;}
    const s=document.getElementById('searchIn');if(s){_kbClear();s.focus();try{s.select();}catch(_){}}return;}
  if((e.key==='?'||(e.key==='/'&&e.shiftKey))&&!_kbTyping()){e.preventDefault();if(!_kbBlocked())toggleKbHelp();return;}
  if(_kbTyping()||_kbBlocked())return;
  switch(e.key){
    case 'a':e.preventDefault();try{openSheet_add();}catch(_){}break;
    case 'e':{const id=_kbCardId();if(id){e.preventDefault();try{editItem(id);}catch(_){}}break;}
    case 's':case 'S':e.preventDefault();try{openStats();}catch(_){}break;
    case 'c':case 'C':e.preventDefault();try{openSheet('backupSheet');}catch(_){}break;
    // The filter row, by position, the way it reads left to right.
    case '1':case '2':case '3':case '4':case '5':{
      e.preventDefault();
      const f=['all','watching','plan','finished','dropped'][+e.key-1];
      if(f)try{setFilter(f);}catch(_){}
      break;}
    case 'f':case 'F':{const id=_kbCardId();if(id){e.preventDefault();kbFav(id);}break;}
    case 'ArrowRight':case 'l':e.preventDefault();_kbMove(1,e.shiftKey);break;
    case 'ArrowLeft':case 'h':e.preventDefault();_kbMove(-1,e.shiftKey);break;
    case 'ArrowDown':case 'j':e.preventDefault();_kbMoveRow(1,e.shiftKey);break;
    case 'ArrowUp':case 'k':e.preventDefault();_kbMoveRow(-1,e.shiftKey);break;
    // Space toggles the focused card, so a selection can be built out of ones
    // that aren't next to each other — shift gives you a run, space gives you
    // a handful.
    case ' ':{const ids=_cardIds();if(_kbIdx>=0&&ids[_kbIdx]){e.preventDefault();bulkToggle(ids[_kbIdx],false);setTimeout(()=>_kbFocus(_kbIdx),0);}break;}
    case 'Enter':{
      // With a selection running, Enter is about the selection, not the card
      // the ring happens to be on — otherwise it would open a sheet over the
      // work in progress.
      if(bulkOn()){e.preventDefault();openBulkMenu();break;}
      const cards=_kbCards();if(_kbIdx>=0&&cards[_kbIdx]){e.preventDefault();cards[_kbIdx].click();}break;}
  }
});

// ─── SUMMON THE AI — two-finger hold anywhere ───────────────────────────────
// The AI moved off the nav bar (Sources took its place), so it's reached by a
// gesture instead: hold TWO fingers for ~600ms and the screen edges glow, then
// the AI opens. Two fingers on purpose — one-finger holds collide with scrolling,
// text selection, and poster long-press; two fingers almost never happen by
// accident. Moving apart (a pinch/zoom) or lifting cancels it.
// One way in, wherever you are: the two-finger hold on touch, this everywhere
// else. Both land on the chat tab rather than whichever tab was last open —
// asking for the chat and getting the recommendations panel is the same as not
// finding it.
function openAIChat(){
  try{openSheet('aiSheet');setAITab('chat');}catch(e){}
}
const AI_HOLD_MS=600;
let _aiTimer=null,_aiArmed=false,_aiStartSpread=0;
function _spread(t){const a=t[0],b=t[1];return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);}
function _aiGlow(cls){const g=document.getElementById('aiGlow');if(!g)return;g.className='ai-glow'+(cls?' '+cls:'');}
function _aiCancel(){clearTimeout(_aiTimer);_aiTimer=null;_aiArmed=false;_aiGlow('');}
function _anySheetOpen(){return !!document.querySelector('.sheet.on')||document.getElementById('playerView')?.classList.contains('on')||document.getElementById('ytView')?.classList.contains('on');}
document.addEventListener('touchstart',e=>{
  if(e.touches.length!==2||_anySheetOpen()||appLocked)return;   // exactly two fingers, not mid-sheet, unlocked
  _aiArmed=true;_aiStartSpread=_spread(e.touches);
  _aiGlow('arming');
  clearTimeout(_aiTimer);
  _aiTimer=setTimeout(()=>{
    _aiArmed=false;_aiGlow('fire');
    try{navigator.vibrate&&navigator.vibrate(12);}catch{}
    setTimeout(()=>{_aiGlow('');openSheet('aiSheet');setAITab('chat');},380);
  },AI_HOLD_MS);
},{passive:true});
document.addEventListener('touchmove',e=>{
  if(!_aiArmed)return;
  // A real hold stays put; a pinch-to-zoom pulls the fingers apart — let that be zoom, not summon.
  if(e.touches.length!==2||Math.abs(_spread(e.touches)-_aiStartSpread)>40)_aiCancel();
},{passive:true});
document.addEventListener('touchend',()=>{if(_aiArmed)_aiCancel();},{passive:true});
document.addEventListener('touchcancel',_aiCancel,{passive:true});

// ─── TALK TO IT — voice dictation into the chat box ─────────────────────────
// "Chat or talk." The mic uses the browser's own speech recognition to dictate
// into the chat input; it only appears where that's supported (Safari/Chrome),
// so unsupported browsers just see the text box. Tap once to listen, again to
// stop. It fills the field — the user still sends — so a misheard word is
// fixable before it goes.
const _SR=window.SpeechRecognition||window.webkitSpeechRecognition;
let _rec=null,_recOn=false,_micWatch=null;
// Retire the mic and reset state — used when voice turns out not to work here, so
// a broken environment stops offering a button that hangs.
function _micRetire(msg){
  _recOn=false;clearTimeout(_micWatch);
  try{_rec&&(_rec.abort?_rec.abort():_rec.stop());}catch{}
  _rec=null;
  const m=document.getElementById('chatMic');
  if(m){m.classList.remove('on');m.style.display='none';}
  if(msg)try{toast(msg);}catch{}
}
function toggleDictation(){
  if(!_SR)return;
  const mic=document.getElementById('chatMic');
  // Already listening → stop. Always recoverable with a second tap.
  if(_recOn){try{_rec&&_rec.stop();}catch{}clearTimeout(_micWatch);_recOn=false;if(mic)mic.classList.remove('on');return;}
  // Voice capture requires a secure context (https or the installed app). Over
  // plain http (e.g. a LAN test server) the mic is blocked and start() hangs —
  // which looked like a freeze. Don't even try; say why.
  if(!window.isSecureContext){try{toast('Voice needs the installed app or https');}catch{}return;}
  const inp=document.getElementById('chatPrompt');
  try{
    _rec=new _SR();_rec.lang='en-US';_rec.interimResults=true;_rec.continuous=false;
    const base=inp?inp.value:'';
    let started=false;
    _rec.onstart=()=>{started=true;_recOn=true;clearTimeout(_micWatch);if(mic)mic.classList.add('on');};
    _rec.onerror=(ev)=>{clearTimeout(_micWatch);_recOn=false;if(mic)mic.classList.remove('on');
      if(ev&&(ev.error==='not-allowed'||ev.error==='service-not-allowed'))try{toast('Allow microphone access to talk');}catch{}};
    _rec.onend=()=>{clearTimeout(_micWatch);_recOn=false;if(mic)mic.classList.remove('on');};
    _rec.onresult=e=>{let s='';for(let i=0;i<e.results.length;i++)s+=e.results[i][0].transcript;
      if(inp)inp.value=(base?base+' ':'')+s;};
    _rec.start();
    // Watchdog: iOS Safari exposes the API but frequently never fires onstart —
    // the button would sit "listening" forever. If nothing started shortly,
    // treat voice as unavailable here and retire the mic instead of hanging.
    _micWatch=setTimeout(()=>{if(!started)_micRetire('Voice isn’t available on this browser');},1500);
  }catch(e){_micRetire('Voice isn’t available on this browser');}
}
// Reveal the mic only where speech can ACTUALLY run: API present AND a secure
// context. Over the LAN-http test server this stays hidden, so no dead button.
try{if(_SR&&window.isSecureContext){const m=document.getElementById('chatMic');if(m)m.style.display='';}}catch{}

// ─── INIT ───────────────────────────────────────────────────────────────────
try{hydrateIcons();}catch{}
try{bootSequence();}catch(e){}
load();try{_hadItemsAtLoad=anime.length>0;}catch{}try{applyRailFold();}catch(e){}try{migrateRatings10();}catch(e){}try{restorePos();}catch(e){}
// Before anything asks this device who it is: put the keys back if localStorage
// lost them, then ask to be exempt from the sweep that lost them. Both are async
// and neither blocks the first paint — a device that still HAS its keys does no
// work here at all, because restoreCreds only fills blanks.
try{askPersist();}catch(e){}
try{setTimeout(()=>{try{repairBanners();}catch(e){}},900);}catch(e){}
try{setTimeout(()=>{restoreCreds().then(()=>{try{if(typeof syncOnOpen==='function')syncOnOpen();}catch(e){}});},0);}catch{}try{setTimeout(()=>{try{fetchSequels();}catch(e){}},6000);}catch{}try{setTimeout(restoreFromIDB,0);}catch{}try{setTimeout(wipeCheck,2500);}catch{}try{setTimeout(()=>{try{ensureBackup();}catch(e){}},1200);}catch{}try{purgeAdult();}catch{}try{if(!appLocked&&dedupeAnime())writeLocal();}catch{}
try{if(!appLocked&&adoptOfficialCase())writeLocal();}catch{}
loadTheme();try{seedHiddenDefaults();}catch{}try{_restoreUpd();}catch{}render();try{nativeScheduleNotifs();}catch{}try{nativeWidget();}catch{}try{hydrateImages();}catch{}
// After the list is up — and after the tutorial has had its chance to claim a
// new install — tell returning users what changed in the update they just got.
try{setTimeout(maybeShowWhatsNew,900);}catch{}
// Invite-only network (no-op unless NETWORK_GATE is on). Capture any invite from
// the link first, then run the gate — it overlays the app for unapproved devices.
try{captureGateTest();captureInvite();captureKit();}catch{}
(async()=>{try{await networkGate();}catch{}})();
// A kit is offered AFTER the gate, never before: the gate is what decides
// whether this device may talk to the network at all, and claiming is a thing
// you do on a network. It also waits a beat so the welcome lands on a drawn
// app rather than over a half-painted one.
try{if(pendingKit())setTimeout(()=>{try{kitWelcome();}catch(e){}},1200);}catch{}
// Admin on-screen card: fetch on load and when the app regains focus.
// If the list came up empty or standing on post-corruption defaults, the mirror
// may still have it. Late enough not to race the normal boot, early enough that
// nobody has started retyping anything.
try{ if(listInIDB())restoreFromIDB(); }catch(e){}      // the list's home: read it now, not after a pause
// IndexedDB on a phone is not always ready the instant the app is: a read that
// fails or never answers at launch would leave an empty list on screen with the
// real one sitting untouched in the store. So it is asked again, and if it still
// has not come the app says that, not "you have no shows".
try{ if(listInIDB()){
  [600,2000,5000,10000].forEach(ms=>setTimeout(()=>{try{ if(listInIDB()&&listUntrusted&&!appLocked)restoreFromIDB(); }catch(e){}},ms));
  setTimeout(()=>{try{ if(listInIDB()&&listUntrusted&&!appLocked){
    logProblem('storage','the list did not load from the on-device store','still waiting after 12s');
    toast('Your list is still loading from this phone\u2019s storage. Close the app fully and open it again if it does not appear.',8);
  } }catch(e){}},12000);
} }catch(e){}
try{setTimeout(()=>{try{recoverFromMirror();}catch(e){}},1200);}catch(e){}
// The stuck state this fixes: the newest list is in IndexedDB only, and the old
// copy is still filling localStorage. A save walks the ladder and, if the list
// still will not fit, moves it out. No need to wait for the person to edit something.
try{setTimeout(()=>{try{
  _readMirrorDirty().then(d=>{ try{ if(d&&!listInIDB()&&!appLocked&&!listUntrusted&&realList().length)writeLocal(); }catch(e){} });
}catch(e){}},2600);}catch(e){}
// A spare copy written before the list outgrew it sits there until the next save
// happens to clear it -- which is a megabyte of the quota held by something the
// app has already decided not to keep. Hand it back on the way in instead.
try{setTimeout(()=>{try{
  const s=store(); if(!s)return;
  if(s.getItem(LSKEY+'_bak')==null)return;
  if(typeof appLocked!=='undefined'&&appLocked)return;
  if(JSON.stringify(_persistList()).length>LS_BAK_MAX){flushMirror();_dropSpareCopy(s);}
}catch(e){}},1600);}catch(e){}
try{setTimeout(fetchAdminCard,1400);window.addEventListener('focus',()=>{try{fetchAdminCard();}catch{}});}catch{}
try{setTimeout(fetchAdminSources,1600);window.addEventListener('focus',()=>{try{fetchAdminSources();}catch{}});}catch{}
// Admin nav button appears only where your token is stored (your device only).
try{injectAdminNav();}catch{}
try{bindAdminKey();}catch{}
// Hold the logo to paint. Admin used to live on this gesture, which meant the
// most discoverable press in the app did nothing at all for everybody except me;
// it moves to a double tap on a device that already holds the token, and the
// hold becomes the way anyone changes their colours while looking at their list.
try{(function(){
  const t=document.querySelector('.hdr-title'); if(!t)return;
  let timer=null,sx=0,sy=0;
  const pt=e=>e.touches&&e.touches[0]?e.touches[0]:e;
  const start=e=>{const p=pt(e);sx=p.clientX;sy=p.clientY;clearTimeout(timer);
    timer=setTimeout(()=>{try{startPaint();}catch(e){}},520);};
  // Only cancel on a REAL drag (>12px) — a still finger always jitters a little,
  // and cancelling on any move was killing the hold instantly.
  const move=e=>{const p=pt(e);if(Math.abs(p.clientX-sx)>12||Math.abs(p.clientY-sy)>12)clearTimeout(timer);};
  const cancel=()=>clearTimeout(timer);
  t.addEventListener('pointerdown',start);t.addEventListener('pointermove',move);t.addEventListener('pointerup',cancel);t.addEventListener('pointercancel',cancel);t.addEventListener('pointerleave',cancel);
  t.addEventListener('touchstart',start,{passive:true});t.addEventListener('touchmove',move,{passive:true});t.addEventListener('touchend',cancel);t.addEventListener('touchcancel',cancel);
})();}catch{}
// DRAG THE SHEET DOWN TO CLOSE IT.
//
// Every sheet already draws the grip -- 40x5px at the top, the universal "flick
// me away" -- and nothing was listening to it. The affordance promised a gesture
// the app did not have, so the only way out was to find the Close button.
//
// Two phases, and keeping them apart is the whole job. While the finger is
// down the sheet is the finger: the transition comes off and the transform is
// written straight onto the element, so it tracks 1:1 instead of trailing.
// When the finger lifts, the sheet's own CSS transition finishes the motion,
// starting from wherever the finger left it -- a transition retargets from the
// current value, which is why closing is just "remove .on and let go" with no
// timer to go stale. (The first version parked an inline transform off-screen
// and closed on a timeout: tap the sheet open again inside that window and it
// opened invisible, then the timer closed it.)
//
// It goes on the grip alone, not the whole sheet: the sheet is its own scroll
// container, and a drag surface that swallowed vertical movement would take
// scrolling with it. The grip owns every axis (touch-action:none); everything
// below it scrolls as it always did.
try{(function(){
  const EASE='cubic-bezier(.2,1,.28,1)';
  let sh=null,y0=0,base=0,shown=0,vy=0,lastY=0,lastT=0,h=1,gen=0;
  const ov=()=>document.getElementById('overlay');
  // Where the sheet IS, not where it was told to go. Catching a sheet that is
  // snapping back has to carry on from the pixel on screen or it jumps at the
  // moment of being grabbed, which is the one moment somebody is looking at it.
  const liveY=el=>{ try{ const t=getComputedStyle(el).transform;
      if(!t||t==='none')return 0; return new DOMMatrixReadOnly(t).m42; }catch(e){ return 0; } };
  // Apple's projection -- where would this come to rest if it kept decelerating
  // -- but with the "snappier" constant (0.99), not the scroll view's 0.998.
  // At 0.998 a slow 0.08 px/ms drift projects 41px, enough to dismiss a
  // deliberate, hesitant drag on a short sheet; at 0.99 it projects 8px and a
  // real flick (1.3 px/ms) still projects well past the threshold. v is px/ms.
  const project=v=>v*0.99/(1-0.99);
  // Past the top there is nothing to show, so it resists more the further it is
  // pulled rather than stopping dead against a wall.
  const band=(over,dim,c=0.55)=>(over*dim*c)/(dim+c*Math.abs(over));
  const onDown=e=>{
    const grip=e.target.closest&&e.target.closest('.sheet-handle'); if(!grip)return;
    const el=grip.closest('.sheet'); if(!el||!el.classList.contains('on'))return;
    gen++;                                   // any release animation still running is now stale
    sh=el; base=liveY(el); shown=base;
    y0=lastY=e.clientY; lastT=performance.now(); vy=0;
    h=el.getBoundingClientRect().height||1;
    el.classList.add('dragging'); el.style.transition='';
    const o=ov(); if(o)o.style.transition='';
    try{grip.setPointerCapture(e.pointerId);}catch(err){}
  };
  const onMove=e=>{
    if(!sh)return;
    const raw=base+(e.clientY-y0);
    shown=raw<0?band(raw,h):raw;
    sh.style.transform='translateY('+shown+'px)';
    // The backdrop is not a second animation that can drift out of step with
    // this one; it is this one, read off the same number.
    const o=ov(); if(o)o.style.opacity=String(Math.max(0,1-Math.max(0,shown)/h));
    const now=performance.now(), dt=now-lastT;
    if(dt>0){ vy=(e.clientY-lastY)/dt; lastY=e.clientY; lastT=now; }   // px per ms
  };
  const onUp=()=>{
    if(!sh)return;
    const el=sh; sh=null; const mine=++gen;
    el.classList.remove('dragging');
    const o=ov();
    // Where it was GOING, not where the finger stopped -- or simply fast. The
    // projection alone misses a quick drag on a tall sheet (120px at 1 px/ms
    // projects to 219px against a 220px threshold), and a drag that fast is a
    // flick whatever the sheet's height.
    const go=(shown+project(vy))>h*0.38||vy>0.6;
    // It leaves at the speed it was moving, so there is no seam between the drag
    // and the animation; a fixed duration makes every flick land the same.
    const dist=Math.abs((go?h:0)-shown);
    const ms=Math.max(140,Math.min(380,Math.abs(vy)>0.05?dist/Math.abs(vy):340));
    const tr='transform '+Math.round(ms)+'ms '+EASE;
    el.style.transition=tr;
    if(o)o.style.transition='opacity '+Math.round(ms)+'ms '+EASE;
    const clean=()=>{ if(gen!==mine)return;     // grabbed again, or reopened: not ours to undo
      el.style.transition=''; el.style.transform='';
      if(o){o.style.transition='';o.style.opacity='';} };
    if(go){
      // The inline transform is dropped in the same frame .on is, so the class's
      // closed position takes over and the transition carries it there from the
      // finger's last position.
      el.style.transform=''; if(o)o.style.opacity='';
      try{closeAll();}catch(err){}
      setTimeout(clean,ms+30);
    }else{
      el.style.transform='translateY(0px)'; if(o)o.style.opacity='1';
      setTimeout(clean,ms+30);
    }
  };
  document.addEventListener('pointerdown',onDown,{passive:true});
  document.addEventListener('pointermove',onMove,{passive:true});
  document.addEventListener('pointerup',onUp,{passive:true});
  document.addEventListener('pointercancel',onUp,{passive:true});
})();}catch{}
// ?admin=1 still works as an alternate first-time unlock (harmless without token).
try{if(new URL(location.href).searchParams.get('admin')==='1'){const u=new URL(location.href);u.searchParams.delete('admin');history.replaceState(null,'',u.pathname+u.search+u.hash);setTimeout(openAdmin,300);}}catch{}
// A shared invite link ?party=CODE — in the app auto-join it; in a browser bridge into the app.
try{(function(){var code=(new URL(location.href).searchParams.get('party')||'').trim().toUpperCase();
  if(!/^[A-Z0-9]{5,8}$/.test(code))return;
  var u=new URL(location.href);u.searchParams.delete('party');history.replaceState(null,'',u.pathname+u.search+u.hash);
  if(typeof IS_NATIVE!=='undefined'&&IS_NATIVE){setTimeout(function(){try{window.wlJoinParty(code);}catch(e){}},600);}
  else{setTimeout(function(){try{window.wlJoinParty(code);}catch(e){}},600);}
})();}catch(e){}
try{alCatchRedirect().then(()=>{if(!appLocked)alBootSync();}).catch(()=>{});}catch{}   // returning from AniList OAuth
if(appLocked){
  // A forced reload (rotation, memory pressure) shouldn't feel like being locked
  // out — resume silently if this app session already unlocked once.
  resumeSession().then(ok=>{if(!ok)showLock();}).catch(()=>showLock());
}
else try{restorePlayer();}catch{}   // came back mid-stream after an iOS reload → reopen it
try{maybeShowTutorial();}catch{}
try{document.getElementById('pageEl').addEventListener('scroll',onPageScroll,{passive:true});}catch{}
try{document.getElementById('detailSheet').addEventListener('scroll',onDetailScroll,{passive:true});}catch{}
try{renderNotifyBell();}catch{}
// Swipe a sheet DOWN to dismiss it — applies to every bottom sheet and the full-screen
// detail. Only engages from the top of the sheet's scroll and for a clearly-downward
// drag, so scrolling the sheet's own content still works.
try{(function(){
  var sh=null,y0=0,x0=0,scroll0=0,engaged=false,dy=0;
  function topSheet(el){while(el&&el!==document.body){if(el.classList&&el.classList.contains('sheet')&&el.classList.contains('on'))return el;el=el.parentNode;}return null;}
  document.addEventListener('touchstart',function(e){
    if(!e.touches||e.touches.length!==1){sh=null;return;}
    var s=topSheet(e.target);if(!s){sh=null;return;}
    sh=s;y0=e.touches[0].clientY;x0=e.touches[0].clientX;scroll0=s.scrollTop||0;engaged=false;dy=0;
  },{passive:true});
  document.addEventListener('touchmove',function(e){
    if(!sh||!e.touches||e.touches.length!==1)return;
    dy=e.touches[0].clientY-y0;var dx=e.touches[0].clientX-x0;
    if(!engaged){
      if(dy>8&&dy>Math.abs(dx)*1.3&&scroll0<=0){engaged=true;sh.style.transition='none';}
      else if(Math.abs(dx)>10||dy<-4||scroll0>0){sh=null;return;}
      else return;
    }
    if(dy<0)dy=0;
    e.preventDefault();
    sh.style.transform='translateY('+dy+'px)';
  },{passive:false});
  function end(){
    if(!sh)return;var s=sh,moved=engaged,d=dy;sh=null;engaged=false;
    if(!moved)return;
    s.style.transition='transform .3s cubic-bezier(.2,1,.28,1)';
    if(d>90){
      s.style.transform='translateY(102%)';
      // Run the sheet's OWN dismiss action so swipe matches its Back/Cancel/Close button:
      // nested sheets return to their parent, top-level sheets close entirely.
      setTimeout(function(){
        s.style.transition='';s.style.transform='';
        var btn=s.querySelector('.sheet-cancel,.dt-back');
        if(btn){btn.click();}else{try{closeAll();}catch(e){}}
      },260);
    }else{
      s.style.transform='';
      setTimeout(function(){s.style.transition='';},300);
    }
  }
  document.addEventListener('touchend',end,{passive:true});
  document.addEventListener('touchcancel',end,{passive:true});
})();}catch(e){}
try{document.getElementById('apiKeyIn').value=getKey();}catch{}
// rejoin a live party after a reload — official app only; the public web build has no parties
// Coming back from a lock / backgrounded app: if we're still in a party but the socket
// dropped while away, reconnect — don't sit there silently dead.
document.addEventListener('visibilitychange',function(){if(!document.hidden&&partyCode&&(!partyWS||partyWS.readyState>1)){partyReconn=0;try{partyConnect(partyCode,false);}catch(e){}}});
// The party was the only live connection with no recovery when the network came
// back — updates, friends and sync all had one. Its own retry gives up after six
// tries across about seventeen seconds, which a lift, a tunnel or a wifi-to-
// cellular handoff outlasts easily; after that the party was dead until the
// person left and rejoined, even though the phone was back online. Resetting the
// counter matters as much as reconnecting: without it the retries are already
// spent and the reconnect gets one attempt.
try{window.addEventListener('online',function(){
  if(!partyCode)return;
  if(partyWS&&partyWS.readyState<=1)return;      // already connecting or connected
  partyReconn=0;
  try{partyConnect(partyCode,false);}catch(e){}
});}catch(e){}
try{const pc=localStorage.getItem('party_active');if(pc&&partyName())setTimeout(()=>partyJoin(pc),400);}catch{}
try{if(_updSnap){const pg=document.getElementById('pageEl'),y=_updSnap.y||0;if(y&&pg)requestAnimationFrame(()=>requestAnimationFrame(()=>{try{pg.scrollTop=y;}catch(e){}}));setTimeout(()=>toast('Updated to the latest version'),700);_updSnap=null;}}catch{}
// Friends recommendations (public web build): show cached instantly, then refresh.
try{loadRecsCache();}catch(e){}
{
  setTimeout(()=>{pullRecs(1);pullFriendReqs();connectFriendWS();},1100);
  // keepalive so Cloudflare doesn't drop the idle socket
  setInterval(()=>{try{if(friendWS&&friendWS.readyState===1)friendWS.send('p');}catch(e){}},25000);
  try{document.addEventListener('visibilitychange',()=>{if(!document.hidden){connectFriendWS();pullRecs();pullFriendReqs();}});}catch(e){}
  try{window.addEventListener('online',()=>{connectFriendWS();pullRecs(1);pullFriendReqs();pullSrcPacks();});}catch(e){}
}
setTimeout(fetchCovers,1200);
setTimeout(syncOnOpen,300);
setTimeout(()=>{try{pullSrcPacks();}catch(e){}},2400);   // a shared setup waiting for you
// If notifications are on, re-sync the tracked show list with the worker on load (fire-and-forget).
setTimeout(()=>{try{notifyUpdate();}catch{}},1600);   // repairs a subscription tracking nothing
