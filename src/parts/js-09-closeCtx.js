// close() is a promise too, and rejects if the context is already closed — which
// is exactly what a second close attempt does. Swallow it in the place that can
// actually see it rather than in a sync catch that never will.
function closeCtx(ctx){
  try{
    if(!ctx||ctx.state==='closed')return Promise.resolve();
    const p=ctx.close();
    return (p&&p.catch)?p.catch(()=>{}):Promise.resolve();
  }catch(e){return Promise.resolve();}
}
async function checkUpdateNow(btn){
  const was=btn?btn.querySelector('.set-p'):null;
  if(was)was.textContent='Checking\u2026';
  let v='';
  try{v=await _liveVer();}catch(e){}
  if(!v){ if(was)was.textContent='Could not reach the server'; return; }
  // _bootVer is what this page loaded with. A difference means the server is
  // serving something else, whatever the automatic path has or has not noticed.
  if(_bootVer&&v!==_bootVer){
    if(was)was.textContent='Newer build found \u2014 reloading';
    try{tap('tap');}catch(e){}
    _updateReady=true;
    // location.reload() is allowed to come straight back out of the HTTP cache,
    // which inside a web view is exactly where the stale copy is. Navigating to a
    // URL the cache has never seen cannot be answered from it, so this is the one
    // reload that is guaranteed to reach the server.
    setTimeout(()=>{
      try{
        const u=location.pathname+'?_fresh='+Date.now()+location.hash;
        location.replace(u);
      }catch(e){ try{location.reload();}catch(_){} }
    },450);
    return;
  }
  if(!_bootVer)_bootVer=v;
  if(was)was.textContent='This is the latest build';
  try{tap('tick');}catch(e){}
}
function toggleBootSfx(){
  setBootSfx(!bootSfxOn());
  try{tap('tick');}catch(e){}
  toast(bootSfxOn()?'Startup sound on':'Startup sound off');
  try{renderSettings();}catch(e){}
}
// The boot film owns the screen for its first few seconds. Anything that wants
// the screen too — the lock gate, and especially the system Face ID sheet it
// raises — has to wait its turn, or iOS slams a passkey dialog over the top of
// the animation and the lock card ghosts through the fade. Two moments matter:
// the HANDOFF (the film starts dissolving — reveal what's underneath, so the
// dissolve lands on the lock instead of on the bare app) and DONE (the overlay
// is gone — only now is it fair to raise a system sheet).
let _bootLive=false,_bootQ=[],_bootDoneQ=[];
function _bootFlush(q){const a=q.splice(0,q.length);a.forEach(f=>{try{f();}catch(e){}});}
function afterBoot(fn){if(!_bootLive){try{fn();}catch(e){}return;}_bootQ.push(fn);}
function afterBootDone(fn){if(!_bootLive){try{fn();}catch(e){}return;}_bootDoneQ.push(fn);}
function bootSequence(){
  try{
    if(sessionStorage.getItem('wl_booted')==='1')return;   // once per launch, not per render
    sessionStorage.setItem('wl_booted','1');
  }catch(e){}
  try{
    const el=document.createElement('div');
    el.className='wlc';
    el.setAttribute('aria-hidden','true');
    // Order matters only for stacking: the flare sits behind the wordmark.
    el.innerHTML='<div class="wlc-spark"></div>'
      +'<div class="wlc-sweep"></div>'
      +'<div class="wlc-bloom"></div>'
      +'<div class="wlc-ring"></div>'
      +'<div class="wlc-mark"><b>Watch</b><i>list</i><u>.</u></div>'
      +'<div class="wlc-who" id="wlcWho"></div>';
    document.body.appendChild(el);
    // The name only if we already know it — "Welcome back" to somebody the app
    // has never met reads as a machine guessing.
    try{
      const n=(typeof knownName==='function'&&knownName())||'';
      const who=document.getElementById('wlcWho');
      if(who)who.textContent=n?('Welcome back, '+n):'';
    }catch(e){}
    try{const _bs=bootSound(); if(_bs&&_bs.catch)_bs.catch(()=>{});}catch(e){}
    _bootLive=true;
    const kill=()=>{try{el.remove();}catch(e){}_bootLive=false;_bootFlush(_bootQ);_bootFlush(_bootDoneQ);};
    el.addEventListener('pointerdown',kill,{once:true});
    // The sequence runs to about 4.8s and the fade-out is the last 0.75s of it.
    // A kill timer shorter than the animation does not shorten the animation, it
    // amputates it — the first version cut at 2.7s, which would now remove the
    // overlay while the wordmark was still arriving.
    // Reduced motion runs a much shorter film (fade out at 1.5s), so both beats
    // move with it — otherwise the lock would sit hidden behind a screen that
    // has already gone blank.
    let _rm=false;try{_rm=matchMedia('(prefers-reduced-motion:reduce)').matches;}catch(e){}
    setTimeout(()=>_bootFlush(_bootQ),_rm?1450:4000);   // handoff: the dissolve begins
    setTimeout(kill,_rm?2000:5000);
  }catch(e){}
}
function applyRailFold(){
  try{document.documentElement.classList.toggle('rail-folded',railFolded());}catch(e){}
}
function toggleRail(){
  try{localStorage.setItem(RAIL_FOLD,railFolded()?'0':'1');}catch(e){}
  applyRailFold();
  try{tap('tick');}catch(e){}
}
function goHome(){document.getElementById('searchIn').value='';filterStatus='all';render();document.getElementById('pageEl').scrollTo({top:0,behavior:_scrollBehavior()});}

// nSeas>1 → this card stands in for a whole series (multiple seasons collapsed
// into one tile, Netflix-style); show a seasons pill and the series' base title.
// The only flat grid in the app, and on "Finished" or a broad search it is the
// whole list at once — a hundred and eighty cards built, laid out and painted
// before anything appears. It paints a couple of screenfuls and appends the rest
// as you approach them, which is the difference between a filter switch that
// stutters and one that doesn't. `_gridAll` keeps the full order so selection
// and keyboard navigation still know about cards that aren't drawn yet.
const GRID_CHUNK=48;
let _gridAll=[],_gridShown=0,_gridIO=null;
function gridHTML(list){
  _gridAll=list||[];
  _gridShown=Math.min(GRID_CHUNK,_gridAll.length);
  const rest=_gridAll.length>_gridShown?'<div id="gridMore" aria-hidden="true"></div>':'';
  // Same rule as a status rail: under Watching every card is watching, and the
  // chip that set the filter is still on screen saying so.
  const gTag=(filterStatus&&filterStatus!=='all')?` data-onestatus="${escH(filterStatus)}"`:'';
  return `<div class="grid" id="gridEl"${gTag}>${_gridAll.slice(0,_gridShown).map(a=>posterCard(a)).join('')}</div>${rest}`;
}
// The images for a handful of cards, patched into those cards. No list-wide
// scan, and no render() — rewriting the entire grid to show one late thumbnail
// is how a scroll becomes a stutter.
async function hydrateNewCards(items){
  if(!items||!items.length)return;
  const jobs=[];
  for(const a of items){
    if(!a)continue;
    for(const pair of _IMG_FIELDS){
      const f=pair[0],kf=pair[1];
      if(a[kf]&&!a[f])jobs.push(idbGet(a[kf]).then(d=>{if(d)a[f]=d;}));
    }
  }
  if(!jobs.length)return;                       // nothing offloaded → nothing to do
  try{await Promise.all(jobs);}catch(e){}
  // Patch the pictures straight into the cards that were just drawn.
  // Not scoped to #gridEl: that element only exists in the grid view, and on the
  // home screen these same cards live in the row rails — so scoping to it meant
  // the function returned early and the picture never appeared, on the screen
  // people actually look at.
  const g=document;
  items.forEach(a=>{
    if(!a||!a.img)return;
    try{
      // A card with no picture renders a LETTER PLACEHOLDER, not an <img> — so
      // there is no src to patch, which is why setting one silently did nothing.
      // Redrawing the single card covers both cases and is still one card rather
      // than the whole grid.
      const el=g.querySelector('[data-gid="'+String(a.id).replace(/"/g,'')+'"]');
      if(el)el.outerHTML=posterCard(a);
    }catch(e){}
  });
}
function armGridMore(){
  try{if(_gridIO){_gridIO.disconnect();_gridIO=null;}}catch(e){}
  const sentinel=document.getElementById('gridMore'); if(!sentinel)return;
  const root=document.getElementById('pageEl');
  const fill=()=>{
    const g=document.getElementById('gridEl'); if(!g)return;
    const next=_gridAll.slice(_gridShown,_gridShown+GRID_CHUNK);
    if(next.length){
      g.insertAdjacentHTML('beforeend',next.map(a=>posterCard(a)).join(''));
      _gridShown+=next.length;
      // hydrateImages() walks the WHOLE list, waits on IndexedDB for every
      // offloaded picture, and then calls render() — a full rebuild of the grid.
      // Running that each time another forty-eight cards are appended is what
      // made scrolling stall: measured at a 601ms frame, with twenty of
      // forty-one frames dropped. Appending cards does not change which images
      // are offloaded, so the whole-list pass has no business here. Only the
      // cards just added can be missing a picture, and only those are fetched.
      try{hydrateNewCards(next);}catch(e){}
      try{syncBulkUI&&syncBulkUI();}catch(e){}      // a card drawn late still shows it is selected
    }
    if(_gridShown>=_gridAll.length){
      try{_gridIO&&_gridIO.disconnect();}catch(e){} _gridIO=null;
      try{sentinel.remove();}catch(e){}
    }
  };
  try{
    _gridIO=new IntersectionObserver(es=>{ if(es.some(e=>e.isIntersecting))fill(); },
      {root:root||null,rootMargin:'900px 0px'});
    _gridIO.observe(sentinel);
  }catch(e){ while(_gridShown<_gridAll.length)fill(); }   // no observer: just draw it all
}
// WHY THIS ONE CAME BACK.
// Notes were already searched, but a note is the one thing you cannot see on a
// card — so searching your own words returned a poster and no explanation, and
// you had to open it to find out whether it was the right one. If the note is
// what matched, the note is what gets shown, with your words marked in it.
let _searchQ='';
function noteHitHTML(a){
  const q=_searchQ;
  if(!q||!a||!a.notes)return '';
  const note=String(a.notes);
  const low=note.toLowerCase();
  const words=q.split(/\s+/).filter(w=>w.length>1);
  // Either the phrase as typed, or every word of it somewhere in the note — the
  // same two ways the search itself counts a match.
  const whole=low.indexOf(q);
  const marks=whole>=0?[q]:(words.length&&words.every(w=>low.includes(w))?words:null);
  if(!marks)return '';
  // A window around the first hit, so a long note shows the part you searched for
  // rather than its first line.
  const at=whole>=0?whole:low.indexOf(marks[0]);
  let start=Math.max(0,at-40), end=Math.min(note.length,at+110);
  let snip=note.slice(start,end);
  if(start>0)snip='\u2026'+snip;
  if(end<note.length)snip=snip+'\u2026';
  // Escape FIRST, then mark, so the marking cannot be smuggled in through a note.
  let html=schEsc(snip);
  marks.forEach(m=>{
    const esc=schEsc(m).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    if(esc)html=html.replace(new RegExp(esc,'ig'),x=>`<mark>${x}</mark>`);
  });
  return `<div class="pcard-note">${icon('edit')}<span>${html}</span></div>`;
}
function posterCard(a,nSeas){
  const multi=nSeas>1;
  const title=multi?seasonBase(a.title):a.title;
  const img=a.img
    ?`<img class="pcard-img" decoding="async" src="${escH(pxSrc(a.img))}" loading="lazy" alt="" onerror="artFallback(this,${JSON.stringify(String(title||a.title||'?')).replace(/"/g,'&quot;')},'pcard-ph')">`
    :`<div class="pcard-ph">${((title||'?').trim()[0]||'?').toUpperCase().replace(/['"<&]/g,'?')}</div>`;
  const p=prog(a);
  const bar=(a.status==='watching'&&a.epTotal)?`<div class="pbar"><div class="pfill" style="width:${Math.round(p*100)}%"></div></div>`:'';
  const air=airingInfo(a);
  const airHTML=air?`<div class="pcard-air">${icon('calendar')} ${air.when}</div>`:'';
  const seas=multi?`<span class="pcard-seas">${icon('layers')}${nSeas}</span>`:'';
  const twMins=kindOf(a)==='watch'?totalWatchMins(a):0;
  // On its own row, in accent, with an icon, this wrapped to two lines and shouted
  // louder than the title — on every card in a scrolling list. It's a clause on
  // the line that already exists instead: no new row, no colour, no wrap.
  const _nx=nextUpOf(a);
  // The bar under the cover is two pixels now, which is right for an ornament
  // and useless as a reading. The figures say it instead — first on the line,
  // tabular, so a column of cards lines up on the slash.
  // Within reach, the card counts DOWN. "19/24" and "5 left" are the same two
  // numbers, but only one of them is a reason to open it tonight. Out of reach
  // it stays a fraction, because "47 left" is not encouragement.
  const _left=finishable(a)&&leftOf(a)<=FINISH_REACH?leftOf(a):0;
  const frac=(a.status==='watching'&&a.epTotal)
    ?(_left?`<b class="pc-left">${_left} left</b>`:`<b class="pc-ep">${a.ep||0}/${a.epTotal}</b>`)
    :'';
  // The two figures on this line imply each other, so they have to agree. Once
  // the card says "1 left", the hours beside it can no longer be the whole
  // series — "1 left · ~10h" reads as a ten-hour episode. It is the time left.
  const _leftMins=_left?_left*(+a.dur||24):0;
  const durBits=[frac,(_left?(_leftMins?fmtWatch(_leftMins):''):(twMins?fmtWatch(twMins):'')),_nx?(_nx.soon?'S2 soon':'S2 out'):''].filter(Boolean);
  const durLine=durBits.length?`<div class="pcard-sub">${durBits.join(' \u00b7 ')}</div>`:'';
  const noteLine=noteHitHTML(a);
  // data-gid so a late-arriving image can be patched into THIS card without
  // rebuilding the grid around it.
  return`<div class="pcard${recSel&&recSel.has(a.id)?' sel':''}${bulkSel&&bulkSel.has(a.id)?' bulk':''}" data-gid="${escH(a.id)}" role="button" tabindex="0" onclick="pcTap('${a.id}',event)"
    oncontextmenu="pcMenu('${a.id}',event)" ontouchstart="pcHoldStart('${a.id}',event)" ontouchmove="pcHoldMove(event)" ontouchend="pcHoldEnd()" ontouchcancel="pcHoldEnd()">
    <div class="pcard-wrap" data-ph="${((title||'?').trim()[0]||'?').toUpperCase().replace(/['"<&]/g,'?')}">
      ${img}
      <span class="pcard-badge b-${a.status}">${statusTag(a)}</span>
      ${(()=>{
        // Netflix, Crunchyroll and miruro all answer "what should I put on" before
        // you ask, and they answer it the same way: the tile says what is WAITING,
        // not just what it is. This grid could tell you everything about a show
        // except the one thing that decides whether you open it tonight. The app
        // already computes it for the resume card — it never reached the cards.
        if(kindOf(a)!=='watch'||a.status!=='watching'||!a.airEp)return '';
        const n=(a.airEp-1)-(a.ep||0);
        return n>=1?`<span class="pcard-new">${n} new</span>`:'';
      })()}
      ${a.fav?'<span class="pcard-fav">'+icon('heart','fill')+'</span>':''}
      ${a.status==='watching'?`<button class="pcard-bump" onclick="cardBump('${a.id}',event)" aria-label="Mark the next ${kindOf(a)==='read'?'chapter':'episode'} of ${escH(a.title)}" title="Watched the next one">+1</button>`:''}
      ${seas}
    </div>
    ${bar}
    <div class="pcard-title">${schEsc(title)}</div>
    ${noteLine}
    ${durLine}
    ${airHTML}
  </div>`;
}
// Collapse seasons of one series into a single representative card. Input is
// already sorted; we keep the first season encountered and drop its siblings,
// then render that one card standing in for the whole series (with a count).
// Returns [{a, n}] — the representative item and how many seasons it covers.
// Seasons used to be folded into one card that stood in for the whole series,
// with a pill saying how many. Which seasons got folded depended entirely on how
// the studio named them: seasonBase() strips "Season 2", "Part 2" and trailing
// roman numerals, so "Solo Leveling" and "Solo Leveling Season 2" became one
// card — while "Naruto" and "Naruto: Shippuden" stayed two, because Shippuden is
// a word and not a number. Same relationship, opposite treatment, for a reason
// nobody looking at the list could possibly infer.
//
// So nothing is folded. Each season is its own card, which is also what makes the
// grid honest: the count under a row is the number of things you have, and a
// card is a thing you can be watching episode 7 of. Where they belong TOGETHER is
// on the card you opened — the Seasons panel in the detail sheet, and "View all
// seasons" from a long press, both of which show the whole franchise including
// entries that are not on your list at all.
//
// Kept as a function returning {a,n} so its four call sites and posterCard's
// second argument stay as they are.
function collapseSeries(items){
  return (items||[]).map(a=>({a,n:1}));
}
let bbItems=[],bbIdx=0,bbTimer=0,bbP=1;   // bbP = physical slide index (clones at 0 and N+1)
// "airs Wed 4:00 PM" makes you do the arithmetic. A countdown doesn't, which is
// why every site that shows one puts it where your eye already is — on the
// artwork, not in the text block underneath.
// "6d 11h" — coarse far out, precise as it gets close, which is the only
// resolution anyone wants from a countdown.
function untilStr(ms){
  const mins=Math.floor(ms/60000), h=Math.floor(mins/60), d=Math.floor(h/24);
  return d>0?`${d}d ${h%24}h`:h>0?`${h}h ${mins%60}m`:`${Math.max(1,mins)}m`;
}
// The same wait, said at the precision it deserves. A week away wants days and
// hours; the last hour is the one worth watching tick, so it gets minutes and
// seconds. Nothing in between pretends to a precision nobody asked for.
function cdLong(ms){
  if(ms<=0)return '';
  const s=Math.floor(ms/1000), m=Math.floor(s/60), h=Math.floor(m/60), d=Math.floor(h/24);
  if(d>0)return d+'d '+(h%24)+'h '+(m%60)+'m';
  if(h>0)return h+'h '+(m%60)+'m';
  return m+'m '+String(s%60).padStart(2,'0')+'s';
}
// A countdown that is a live element rather than a baked string. It carries the
// instant it is counting to, so the ticker can refresh it without re-rendering
// the sheet around it — repainting a whole detail view once a second is how a
// nice touch turns into the lag you already complained about.
function cdSpan(targetMs){
  const at=+targetMs||0;
  return '<span class="cd" data-at="'+at+'">'+cdLong(at-Date.now())+'</span>';
}
// ONE timer for every countdown on screen, not one each. It idles when nothing is
// counting, when the tab is hidden, and when you are watching something; it only
// ticks every second if something is inside the final hour, and once a minute
// otherwise. Writing textContent on a handful of spans is cheap; the thing that
// would not be cheap is the render it deliberately avoids.
let _cdT=null;
function cdTick(){
  const els=document.querySelectorAll('.cd[data-at]');
  if(!els.length||document.hidden){cdStop();return;}
  let soon=false, live=0;
  const now=Date.now();
  els.forEach(el=>{
    const at=+el.getAttribute('data-at')||0;
    const left=at-now;
    if(left<=0){el.textContent='';return;}
    live++; if(left<3600000)soon=true;
    const t=cdLong(left);
    if(el.textContent!==t)el.textContent=t;
  });
  if(!live){cdStop();return;}
  const want=soon?1000:60000;
  if(_cdT&&_cdT.every!==want){cdStop();}
  if(!_cdT){const h=setInterval(cdTick,want);_cdT={h,every:want};}
}
function cdStop(){if(_cdT){clearInterval(_cdT.h);_cdT=null;}}
try{document.addEventListener('visibilitychange',()=>{document.hidden?cdStop():cdTick();});}catch(e){}
function bbCountdown(a){
  if(kindOf(a)!=='watch'||!a.airAt)return '';
  const ms=a.airAt*1000-Date.now();
  if(ms<=0){
    if(!airedToday(a))return '';
    const lag=subLagMs(a), left=a.airAt*1000+lag-Date.now();
    return airStage(a.airAt,lag)==='sub'
      ?`<div class="bb-cd">${icon('clock')} Ep ${a.airEp||''} aired · subs ~${untilStr(left)}</div>`
      :`<div class="bb-cd is-out">${icon('play')} Ep ${a.airEp||''} out now</div>`;
  }
  return `<div class="bb-cd">${icon('clock')} Ep ${a.airEp||''} \u00b7 ${cdSpan(a.airAt*1000)}</div>`;
}
// The same fact at the foot of the episode list, where you look when you've just
// finished one and want to know whether there's another coming. Carries the real
// date as well as the countdown — "6d 11h" tells you how long, "Mon 17 Aug"
// tells you when, and they answer different questions.
function epNextHTML(a){
  if(!a||kindOf(a)!=='watch'||!a.airAt)return '';
  const ms=a.airAt*1000-Date.now();
  const d=new Date(a.airAt*1000);
  const stamp=d.toLocaleDateString([],{weekday:'short',day:'numeric',month:'short'})
    +', '+d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
  if(ms<=0){
    if(!airedToday(a))return '';
    const lag=subLagMs(a);
    if(airStage(a.airAt,lag)==='sub'){
      const left=a.airAt*1000+lag-Date.now(), h=itemHost(a);
      const when=`~${untilStr(left)}`;
      // Name the source once it's earned its own number \u2014 "expect it on X" is a
      // different, checkable claim from a generic "subs are coming".
      const line=(h&&subLagLearned(h))?`expect it on ${schEsc(h)} in ${when}`:`subs expected in ${when}`;
      return `<div class="dt-ep-next">${icon('clock')} <b>Episode ${a.airEp||''}</b> aired \u00b7 ${line}</div>`;
    }
    return `<div class="dt-ep-next is-out">${icon('play')} <b>Episode ${a.airEp||''}</b> is out \u00b7 <span>${schEsc(stamp)}</span></div>`;
  }
  return `<div class="dt-ep-next">${icon('clock')} <b>Episode ${a.airEp||''}</b> in ${cdSpan(a.airAt*1000)} \u00b7 <span>${schEsc(stamp)}</span></div>`;
}
function bbSlideHTML(a){
  // ONE <picture>, TWO CROPS. The hero is a 4:5 key visual on a portrait phone
  // and a wide banner everywhere else, and those two shapes want two different
  // pictures. <source media> is how the browser is told that: it fetches only
  // the one that matches, and swaps on rotation. Rendering both and hiding one
  // would have cost every slide a second image download — seven of them in the
  // carousel — which is the memory pressure the bb-live rule above exists to
  // keep off this phone.
  const art=titleBg(a),kv=safeImg(keyVisual(a));
  const wide=art||kv,tall=kv||art;
  let bg=`<div class="hero-bg" style="background:linear-gradient(135deg,var(--bg4),var(--bg2))"></div>`;
  if(wide){
    const alt=(tall&&tall!==wide)?`<source media="(orientation:portrait) and (max-width:759px)" srcset="${escH(tall)}">`:'';
    bg+=`<picture class="hero-art">${alt}<img class="hero-bg-img" decoding="async" src="${escH(wide)}" loading="lazy" alt="" onerror="this.remove()"></picture>`;
  }
  const av=accentVars(a),p=prog(a),air=airingInfo(a);
  const hLeft=finishable(a)&&leftOf(a)<=FINISH_REACH?leftOf(a):0;
  const cd=bbCountdown(a);
  const airHTML=cd?'':(air?`<div class="hero-air">${icon('calendar')} Ep ${air.ep} · airs ${air.when}</div>`:'');
  const kicker=a.status==='watching'?(kindOf(a)==='read'?'Continue reading':'Continue watching'):(a.fav?'One of your favorites':'In your spotlight');
  return`<div class="bb-slide"${av?` style="${av}"`:''} role="button" tabindex="0" aria-label="${schEsc('Open '+a.title)}" onclick="openDetail('${a.id}')">
    ${bg}<div class="hero-grade"></div><div class="hero-shade"></div><div class="hero-grain"></div>
    ${cd}
    <div class="hero-body">
      <div class="hero-kicker">${kicker}</div>
      <div class="hero-title">${schEsc(a.title)}</div>
      ${jpLine(a)}
      <div class="hero-meta">${schEsc([a.studio,a.year||'',genresOf(a)[0]].filter(Boolean).join(' · '))}</div>
      ${a.epTotal?`<div class="hero-prog"><div class="pbar"><div class="pfill" style="width:${Math.round(p*100)}%"></div></div><span${hLeft?' class="is-left"':''}>${hLeft?hLeft+' left':`${a.ep||0} / ${a.epTotal}`}</span></div>`:''}
      ${airHTML}
      <div class="hero-cta">${icon('play')} &nbsp;Open</div>
    </div>
  </div>`;
}
// The native name, when there is one and it is not just the name again. Shows
// for anything AniList knows; silent for a title added by hand that was never
// matched, which is the honest answer rather than a blank line held open.
function jpLine(a){
  try{
    const jp=a&&a.titleNa?String(a.titleNa).trim():'';
    if(!jp)return '';
    const shown=String((a&&a.title)||'').trim();
    if(!shown||jp===shown)return '';
    return `<div class="title-jp" lang="ja">${schEsc(jp)}</div>`;
  }catch(e){ return ''; }
}
// Infinite carousel: clone the last slide before the first and the first after
// the last, so advancing off either end lands on a clone, then snaps invisibly
// to the real twin — swiping forward past the end never sweeps back to slide 1.
function billboardHTML(items){
  const loop=items.length>1;
  const real=items.map(a=>bbSlideHTML(a)).join('');
  const head=loop?bbSlideHTML(items[items.length-1]):'';   // clone of last, at the front
  const tail=loop?bbSlideHTML(items[0]):'';                // clone of first, at the back
  // Dots stop being countable past about five. A number is exact at any length,
  // so it shows up only once the dots have lost the argument.
  const count=items.length>5?`<div class="bb-count" id="bbCount">1<span>/${items.length}</span></div>`:'';
  const dots=loop?`<div class="bb-dots">${items.map((a,i)=>`<div class="bb-dot${i===0?' on':''}" role="button" tabindex="0" aria-label="Show spotlight ${i+1} of ${items.length}" onclick="event.stopPropagation();bbGo(${i+1})"></div>`).join('')}</div>`:'';
  return`<div class="billboard" id="billboard"><div class="bb-track">${head}${real}${tail}</div>${count}${items.length>5?'':dots}</div>`;
}
function bbReal(){const N=bbItems.length;return N?((bbP-1)%N+N)%N:0;}   // physical → logical index
function bbSetup(items){
  clearInterval(bbTimer);bbTimer=0;
  bbItems=(items||[]).map(a=>({id:a.id,amb:titleAccent(a)}));
  bbP=1;bbIdx=0;
  const bb=document.getElementById('billboard');
  if(bb&&bbItems.length<=1){const one=bb.querySelector('.bb-slide');if(one)one.classList.add('bb-live');}
  if(bb&&bbItems.length>1){
    const track=bb.querySelector('.bb-track');
    const jump=()=>{const w=bb.offsetWidth||0;track.style.transition='none';track.style.transform='translateX('+(-bbP*w)+'px)';void track.offsetWidth;track.style.transition='';};
    jump();                                   // start on the first real slide, no animation
    bbLive(bb);                               // and only that one animates
    track.addEventListener('transitionend',bbSnap);
    let sx=0,sy=0,w=1,dragging=false,swiped=false;
    bb.addEventListener('touchstart',e=>{sx=e.touches[0].clientX;sy=e.touches[0].clientY;w=bb.offsetWidth||1;dragging=false;swiped=false;},{passive:true});
    bb.addEventListener('touchmove',e=>{
      const dx=e.touches[0].clientX-sx,dy=e.touches[0].clientY-sy;
      if(!dragging){if(Math.abs(dx)>8&&Math.abs(dx)>Math.abs(dy)){dragging=true;track.classList.add('dragging');}else return;}
      track.style.transform='translateX('+(-bbP*w+dx)+'px)';   // no rubber-band — the track loops
    },{passive:true});
    bb.addEventListener('touchend',e=>{
      if(!dragging)return;
      const dx=e.changedTouches[0].clientX-sx;
      if(Math.abs(dx)>w*0.18){swiped=true;bbGo(bbP+(dx<0?1:-1));}else bbGo(bbP); // commit or spring back
      dragging=false;
    },{passive:true});
    bb.addEventListener('click',e=>{if(swiped){e.stopPropagation();e.preventDefault();swiped=false;}},true); // a swipe shouldn't open the title
    bbGo(bbP);
    // Content that moves by itself should stop when asked: with reduced motion on, the spotlight
    // stays where it is and changes only when the person swipes or taps a dot.
    let _still=false;try{_still=matchMedia('(prefers-reduced-motion:reduce)').matches;}catch(e){}
    if(!_still)bbTimer=setInterval(()=>{if(watchingNow())return;bbGo(bbP+1);},6000);
  }
}
// Exactly one slide carries .bb-live at a time. Everything off-screen stops
// animating and gives its GPU layer back — seven live layers was the difference
// between a smooth billboard and a page the OS decides to kill.
function bbLive(bb){
  bb=bb||document.getElementById('billboard'); if(!bb)return;
  const slides=bb.querySelectorAll('.bb-slide');
  slides.forEach((el,i)=>el.classList.toggle('bb-live',i===bbP));
}
function bbGo(p){
  const bb=document.getElementById('billboard');if(!bb||bbItems.length<2)return;
  const track=bb.querySelector('.bb-track'),w=bb.offsetWidth||0;
  bbP=p;
  if(track){track.classList.remove('dragging');track.style.transform='translateX('+(-bbP*w)+'px)';}
  bbIdx=bbReal();
  bb.querySelectorAll('.bb-dot').forEach((d,j)=>d.classList.toggle('on',j===bbIdx));
  const cnt=document.getElementById('bbCount');
  if(cnt)cnt.innerHTML=(bbIdx+1)+'<span>/'+bbItems.length+'</span>';
  bbLive(bb);
  const pg=document.getElementById('pageEl');
  if(pg&&pg.scrollTop<60){heroAmb=bbItems[bbIdx].amb;setAmbient(heroAmb);}
  if(bbTimer){clearInterval(bbTimer);bbTimer=setInterval(()=>bbGo(bbP+1),6000);} // full dwell after a manual jump
}
// After a move settles on a clone (physical 0 or N+1), snap to its real twin with
// no animation — the pixels are identical, so the loop is invisible.
function bbSnap(){
  const bb=document.getElementById('billboard');if(!bb||bbItems.length<2)return;
  const N=bbItems.length,track=bb.querySelector('.bb-track'),w=bb.offsetWidth||0;
  let np=bbP; if(bbP>=N+1)np=1; else if(bbP<=0)np=N; else return;
  bbP=np;
  track.style.transition='none';track.style.transform='translateX('+(-bbP*w)+'px)';void track.offsetWidth;track.style.transition='';
  bbLive(bb);
}
// The search box fires on every keystroke; rebuilding the whole list DOM each time
// makes typing feel sticky on a big list. Coalesce to one render ~110ms after the
// last key — imperceptible, but it stops the per-character thrash.
let _searchT=0;
function onSearchInput(){clearTimeout(_searchT);_searchT=setTimeout(renderHome,110);}
// Airing this week: tracked watching/plan titles whose next episode drops in the
// next 7 days, soonest first. Self-hides when nothing qualifies — no clutter.
function airingThisWeek(){
  const now=Date.now(),wk=now+7*86400000;
  // From the start of today, not from this instant: an episode that aired three
  // hours ago is the most interesting thing on the rail, and it used to drop off
  // it the moment it became available.
  const day=new Date();day.setHours(0,0,0,0);
  const from=day.getTime();
  return anime.filter(a=>kindOf(a)==='watch'&&(a.status==='watching'||a.status==='plan')&&a.airAt&&a.airAt*1000>from&&a.airAt*1000<=wk)
    .sort((x,y)=>x.airAt-y.airAt);
}
function airingRailHTML(items){
  if(!items||!items.length)return '';
  // Chronological, so a cap trims the far end of the week rather than the middle.
  items=items.slice(0,RAIL_CAP*2);
  const card=a=>{
    const inf=airingInfo(a),art=titleBg(a)||a.img;
    const ch=((a.title||'?').trim()[0]||'?').toUpperCase().replace(/['"<&]/g,'?');
    const bg=art?`<img class="rz-img" decoding="async" src="${escH(art)}" loading="lazy" alt="" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'rz-ph',textContent:'${ch}'}))">`:`<div class="rz-ph">${ch}</div>`;
    const when=inf?(inf.ep?`Ep ${inf.ep} · ${inf.when}`:inf.when):'';
    return `<button class="rz-card" onclick="openDetail('${a.id}')">
      ${bg}<div class="rz-scrim"></div>
      <div class="rz-meta"><div class="rz-title">${schEsc(a.title)}</div>${when?`<div class="rz-sub">${schEsc(when)}</div>`:''}</div>
    </button>`;
  };
  return `<div class="rz-sec"><div class="rz-head">${icon('calendar')} Airing this week</div>
    <div class="rz-scroll">${items.map(card).join('')}</div></div>`;
}
// ─── WHAT THE HOME SCREEN SHOWS ─────────────────────────────────────────────
// Order and visibility live in one list. Anything not named here still renders
// (the status rows, which are the list itself), so a bad or half-written
// preference can never hide someone's library.
const HOME_SECTIONS=[
  ['spotlight','Spotlight','The big rotating hero at the top'],
  ['resume','Up next','Pick up where you left off'],
  ['nearly','Nearly done','Titles you could cross off tonight'],
  ['airing','Airing this week','What lands in the next 7 days'],
  ['quickpick','Not sure what to watch?','A short list when you can\u2019t decide'],
  ['friendrecs','From friends','Shows people sent you'],
  ['favorites','Favourites','Your starred row'],
  ['genres','Browse by genre','Rows built from your own genres'],
];
const HOME_KEY='home_layout';
function homeLayout(){
  try{const v=JSON.parse(localStorage.getItem(HOME_KEY)||'null');if(v&&typeof v==='object')return v;}catch(e){}
  return {order:HOME_SECTIONS.map(s=>s[0]),off:[]};
}
function saveHomeLayout(v){try{localStorage.setItem(HOME_KEY,JSON.stringify(v));}catch(e){}}
function homeOrder(){
  const known=HOME_SECTIONS.map(s=>s[0]);
  const saved=(homeLayout().order||[]).filter(k=>known.indexOf(k)>=0);
  // Anything added to the app after someone saved a layout appends rather than
  // vanishing — a new section must never be invisible because of an old setting.
  return saved.concat(known.filter(k=>saved.indexOf(k)<0));
}
function homeOn(key){return (homeLayout().off||[]).indexOf(key)<0;}
function toggleHomeSection(key){
  const l=homeLayout(), off=new Set(l.off||[]);
  off.has(key)?off.delete(key):off.add(key);
  l.off=[...off]; l.order=homeOrder(); saveHomeLayout(l);
  renderHomeLayoutUI(); try{render();}catch(e){}
}
function moveHomeSection(key,dir){
  const order=homeOrder(), i=order.indexOf(key), j=i+dir;
  if(i<0||j<0||j>=order.length)return;
  order.splice(j,0,order.splice(i,1)[0]);
  const l=homeLayout(); l.order=order; saveHomeLayout(l);
  renderHomeLayoutUI(); try{render();}catch(e){}
}
function resetHomeLayout(){saveHomeLayout({order:HOME_SECTIONS.map(s=>s[0]),off:[]});renderHomeLayoutUI();try{render();}catch(e){}toast('Home reset');}
function openHomeLayout(){renderHomeLayoutUI();openSheet('homeLayoutSheet');}
function homeLayoutLine(){
  const off=(homeLayout().off||[]).length;
  return off?`${HOME_SECTIONS.length-off} of ${HOME_SECTIONS.length} sections shown`:'All sections, default order';
}
function renderHomeLayoutUI(){
  const box=document.getElementById('homeLayoutBox'); if(!box)return;
  const order=homeOrder();
  box.innerHTML=order.map((key,i)=>{
    const meta=HOME_SECTIONS.find(s=>s[0]===key)||[key,key,''];
    const on=homeOn(key);
    return `<div class="hl-row${on?'':' off'}">
      <div class="hl-move">
        <button class="hl-arrow" onclick="moveHomeSection('${key}',-1)" ${i===0?'disabled':''} aria-label="Move up">${icon('chevron-up')}</button>
        <button class="hl-arrow" onclick="moveHomeSection('${key}',1)" ${i===order.length-1?'disabled':''} aria-label="Move down">${icon('chevron-down')}</button>
      </div>
      <div class="hl-txt"><div class="hl-h">${schEsc(meta[1])}</div><div class="hl-p">${schEsc(meta[2])}</div></div>
      <button class="hl-sw${on?' on':''}" onclick="toggleHomeSection('${key}')" aria-label="${on?'Hide':'Show'} ${schEsc(meta[1])}"><span></span></button>
    </div>`;
  }).join('')+`<button class="hl-reset" onclick="resetHomeLayout()">Reset to default</button>`;
}
// An empty list on a device with no sync code is, more often than not, someone
// who cleared their cookies or moved browsers — their list is safe in the cloud
// and all they need is the code. The empty state offered Import alone, which
// sends that person off to rebuild by hand a list they never actually lost.
// Shown only when there is no code here: if backup is already on, there is
// nothing to restore.
function emptyRestoreHTML(){
  try{ if(typeof syncCode==='function'&&syncCode())return ''; }catch(e){}
  return `<button class="empty-alt" onclick="openSheet('backupSheet')">${icon('cloud')} Restore from backup</button>`;
}
// What is on screen, as one string. When it changes the page is showing a
// DIFFERENT set of titles and earns an entrance; when it doesn't, you are
// operating a card that is already there and the page should hold still.
let _viewSig='';
function markContentChange(){
  const sig=[filterStatus,viewKind,sortMode,rtmTab].join('|');   // not the search text: every keystroke would replay it
  if(sig===_viewSig)return;
  _viewSig=sig;
  const b=document.body;
  b.classList.remove('content-in');
  void b.offsetWidth;                       // restart the animation, don't queue it
  b.classList.add('content-in');
  clearTimeout(_viewSigT);
  _viewSigT=setTimeout(()=>{try{b.classList.remove('content-in');}catch(e){}},b.classList.contains('first-paint')?900:260);
}
let _viewSigT=0;
// Numbers the shelves in document order. Deliberately not a CSS counter: see
// the note beside .row-title::before. Cheap — it touches one style property per
// shelf, on a list that is already being rebuilt.
function numberShelves(){
  try{
    const p=document.getElementById('pageEl'); if(!p)return;
    let i=0;
    p.querySelectorAll('.row-sec,.rz-sec').forEach(sec=>{
      sec.style.setProperty('--shelf-n','"'+String(++i).padStart(2,'0')+'"');
    });
  }catch(e){}
}
// Drives --pz, the one number the hero parallax reads: how far the page has
// scrolled, as a fraction of the billboard's own height, clamped to [-1,1].
// One rAF-coalesced listener for the whole page, attached once — renderHome
// runs on every filter change and a listener per render is a leak that shows up
// as the page getting heavier the longer it is open.
let _pzOn=false;
function heroParallax(){
  try{
    const p=document.getElementById('pageEl'); if(!p||_pzOn)return;
    _pzOn=true;
    let raf=0;
    const set=()=>{
      raf=0;
      const bb=document.querySelector('.billboard'); if(!bb)return;
      const h=bb.offsetHeight||1;
      const v=Math.max(-1,Math.min(1,(p.scrollTop||0)/h));
      bb.style.setProperty('--pz',v.toFixed(4));
    };
    p.addEventListener('scroll',()=>{if(!raf)raf=requestAnimationFrame(set);},{passive:true});
    set();
  }catch(e){}
}
function renderHome(){
  const el=document.getElementById('pageEl');
  _searchQ='';                       // only a live search marks up notes
  try{markContentChange();}catch(e){}
  clearInterval(bbTimer);bbTimer=0;   // stop any rotation; the main path re-arms it
  const q=query();
  const isRead=viewKind==='read';
  const pool=anime.filter(a=>secOf(a)===viewKind);
  // From Friends is NOT a subset of your list — it is the record of everything
  // anyone has ever sent you, most of which may not be on your list at all. So
  // it renders its own rows straight into the page, the same as any other
  // filter does: pick it in the dropdown and the list becomes that. It used to
  // open a sheet on top of the list, which is a different place to look for
  // something that is already a way of looking at your list.
  if(filterStatus==='rec'){ el.innerHTML=recsInlineHTML(q); try{hydrateIcons(el);}catch(e){} return; }
  if(q||filterStatus!=='all'){
    let list=pool;
    if(filterStatus!=='all')list=list.filter(a=>
      filterStatus==='fav'?!!a.fav
      :filterStatus==='rec'?(Array.isArray(a.recFrom)&&a.recFrom.length>0)
      :a.status===filterStatus);
    // Sort normally FIRST, then order by relevance. Array.sort is stable, so two
    // titles that match equally well keep the order the list is meant to be in
    // rather than whatever order they happened to be stored in.
    list=sorted(list);
    // "finished romance" is two different questions: one about status, one about
    // the title. The status words become conditions and only what is left is
    // searched, so the sentence works instead of matching nothing.
    const _pq=parseQuery(q);
    _searchQ=_pq.text||'';
    if(_pq.terms.length)list=list.filter(a=>_pq.terms.every(fn=>{try{return fn(a);}catch(e){return false;}}));
    if(_pq.text){
      list=list.map(a=>[a,searchScore(a,_pq.text)]).filter(x=>x[1]>0).sort((x,y)=>y[1]-x[1]).map(x=>x[0]);
    }
    const hits=list;
    // `hits.map(posterCard)` handed Array.map's SECOND argument — the index — to
    // posterCard's `nSeas`. So every card from index 2 onward rendered as a
    // collapsed multi-season series: its season suffix stripped off the title,
    // and a seasons pill showing the array index as a count. Every filtered view
    // and every search result in the app. One-argument call.
    if(hits.length){el.innerHTML=gridHTML(hits)+bulkBarHTML();armGridMore();return;}
    const stLbl=filterStatus==='fav'?'Favorites':filterStatus==='rec'?'From friends':filterStatus==='watching'?(isRead?'Reading':'Watching'):(STATUS_META[filterStatus]?STATUS_META[filterStatus].label:filterStatus);
    // A filter word is not a title. Typing `restar` and being told there are no
    // matches, above a button offering to ADD a show called "restar", is the app
    // failing to recognise its own vocabulary out loud — the word did its job,
    // filtered the list, and found nothing, which is an answer worth saying
    // plainly. Only when the whole query is filter words: mix in real text and it
    // is a search again.
    const termOnly=!!q&&!_pq.text&&_pq.terms.length>0;
    const msg=termOnly
      ?`Nothing in your ${isRead?'reading':'watch'} list is ${TERM_SAYS[_pq.words&&_pq.words[0]]||'that'}`
      :q
      ?`No matches for “${schEsc(q)}”${filterStatus!=='all'?` in ${stLbl}`:` in your ${isRead?'reading':'watch'} list`}`
      :`Nothing in ${stLbl} yet`;
    // Searching for something you don't have yet is the app's clearest statement
    // of intent, and the answer used to be a dead end: it told you it wasn't
    // there and left you to open +, type the same words again, then search
    // again. The words are right here.
    const typed=(()=>{try{return document.getElementById('searchIn').value.trim();}catch(e){return q;}})()||q;
    const addBtn=(q&&!termOnly)?`<button class="hero-cta" onclick="addFromSearch(${JSON.stringify(typed).replace(/"/g,'&quot;')})">${icon('plus')} Add “${schEsc(typed)}”</button>`:'';
    // The commonest reason a search finds nothing: it is in your OTHER list.
    // Saying "no matches" while the thing sits one tab away is just wrong.
    let otherBtn='';
    if(q){
      try{
        const k=viewKind==='read'?'watch':'read';
        let others=anime.filter(a=>kindOf(a)===k);
        if(_pq.terms.length)others=others.filter(a=>_pq.terms.every(fn=>{try{return fn(a);}catch(e){return false;}}));
        const n=_pq.text?others.filter(a=>searchScore(a,_pq.text)>0).length:others.length;
        if(n)otherBtn=`<button class="empty-alt" onclick="setKind('${k}')">${icon('refresh')} ${n} match${n>1?'es':''} in your ${k==='read'?'reading':'watch'} list</button>`;
      }catch(e){}
    }
    el.innerHTML=`<div class="empty"><div class="empty-icon">${q?icon('search'):filterStatus==='fav'?icon('heart'):filterStatus==='rec'?icon('users'):(STATUS_META[filterStatus]?STATUS_META[filterStatus].icon:(isRead?icon('book'):icon('inbox')))}</div><p>${msg}</p>${addBtn}${otherBtn}</div>`;
    return;
  }
  if(!pool.length){
    const beg=beginnerShelfActive(isRead);
    const emptyBox=isRead
      ?`<div class="empty"><div class="empty-icon">${icon('book')}</div><p>Your reading list is empty.<br>Add a manhwa, webtoon, manga or light novel — tap ＋ and choose Read.</p><button class="hero-cta" onclick="openSheet_add()">＋ Add something to read</button>${emptyRestoreHTML()}</div>`
      // A brand-new person and a returning one with an empty list want opposite
      // things from this box. The newcomer is about to be handed the shelf below,
      // so the box should welcome them and get out of the way; telling them to
      // import a list they have not written yet is a chore as a first impression.
      :(beg
        ?`<div class="empty empty-welcome"><div class="empty-icon">${icon('play')}</div>
            <p><b>Welcome.</b><br>Everything you’ve watched, are watching, and still mean to — in one place that stays yours.</p>
            <button class="empty-alt" onclick="openSheet('importSheet')">${icon('clipboard')} I already keep a list — import it</button>${emptyRestoreHTML()}</div>`
        :`<div class="empty"><div class="empty-icon">${icon('inbox')}</div><p>Your list is empty.<br>Add a title or import your whole list from Notes in one paste.</p><button class="hero-cta" onclick="openSheet('importSheet')">${icon('clipboard')} Import a list</button>${emptyRestoreHTML()}</div>`);
    // Someone with an empty list is exactly who should see this: they have no
    // shelves for it to sit above, and a friend already watching something is a
    // better reason to stay than an empty box telling them to import.
    el.innerHTML=partyRailHTML()+emptyBox+(beg?beginnerShelfHTML():'');
    numberShelves();
    if(beg)loadPopularShelf();
    return;
  }
  // Sort the whole pool ONCE. Every section below is a subset of it under the
  // same sort, and Array.filter preserves order — so filtering this pre-sorted
  // list yields the same order a per-section sorted() would, at ~1/10th the work
  // (one O(n log n) instead of one per section: spotlight ×4, rows ×4, favs, genres).
  const S=sorted(pool);
  const watching=S.filter(a=>a.status==='watching');
  const nudge=nudgeHTML();
  // There used to be a "Pick up where you left off" card above everything, and a
  // carve-out here so the billboard would skip whatever the card had taken. Both
  // are gone. The card said what Continue Watching already says, one row lower,
  // and to say it the billboard had to give up the show you are most behind on —
  // so your own progress was pulled out of the picture to make a tip about it.
  // Continue Watching is the top of home now, which is where progress belongs.
  const seen=new Set(),spot=[];const addSpot=a=>{if(a&&!seen.has(a.id)){seen.add(a.id);spot.push(a);}};
  S.filter(a=>a.status==='watching'&&titleBg(a)).forEach(addSpot);
  S.filter(a=>a.fav&&titleBg(a)).forEach(addSpot);
  watching.forEach(addSpot);
  S.filter(a=>titleBg(a)).forEach(addSpot);
  const spotlight=spot.slice(0,5),spotSet=new Set(spotlight.map(a=>a.id));
  heroAmb=spotlight[0]?titleAccent(spotlight[0]):'';setAmbient(heroAmb);
  // Continue-watching rail: the ONE watching surface on home — every watching
  // title, minus anything already up in the billboard so nothing appears twice.
  // The ones within reach of the end are lifted OUT of Up next into their own
  // shelf rather than added to home a second time — a title appears once on this
  // screen (ARCHITECTURE.md). Switched off, the lift does not happen and they
  // stay in Up next, because a section you hid should cost you a shelf, not the
  // titles that were on it.
  const nearSet=homeOn('nearly')?nearlyDone(S.filter(a=>!spotSet.has(a.id))):[];
  const nearIds=new Set(nearSet.map(a=>a.id));
  const railItems=resumeItems(pool,isRead).filter(a=>!spotSet.has(a.id)&&!nearIds.has(a.id)).slice(0,RAIL_CAP);
  // one banner at most: backup warning (critical) wins; otherwise the behind nudge
  // nudgeHTML() decides for itself which of its three banners applies, and its
  // LAST branch is the one that calls shouldNudge(). Gating the call on
  // shouldNudge() therefore hid the other two, because both need a sync code and
  // shouldNudge() requires there to be none — so "cloud backup isn't going
  // through" could not appear no matter how many pushes failed. That warning was
  // the only thing standing between a silently broken backup and someone finding
  // out when their device is gone, and it had never once been shown. Ask the
  // function, then fall back.
  // ...and at most one thing above the first shelf. Anything about the backup
  // comes first, because it goes away once dealt with; the fix bar, which stays
  // for as long as a title is unlinked, waits behind it.
  const topBanner=nudge;
  _nudgeUp=!!nudge; try{renderFixBar();}catch(e){}
  // A brand-new user who's started adding still sees the beginner shelf (up top) so
  // they can keep stacking titles — it rides above their small list until dismissed.
  const beg=beginnerShelfActive(isRead);
  // The home screen was a fixed sequence, which is fine until you never use one
  // of the bands and scroll past it every single day. Each is a named section
  // now, ordered and switched by preference — the app still decides whether a
  // section has anything to say, you decide whether you want to be told.
  const SECT={
    spotlight:()=>spotlight.length?billboardHTML(spotlight):'',
    resume:()=>resumeRailHTML(railItems,isRead),
    nearly:()=>nearlyRowHTML(nearSet),
    airing:()=>isRead?'':airingRailHTML(airingThisWeek()),
    quickpick:()=>quickPickStripHTML(pool,isRead),
    friendrecs:()=>friendRecRowHTML(),
  };
  let html=partyRailHTML()+topBanner+(beg?beginnerShelfHTML():'');
  for(const key of homeOrder())if(homeOn(key)&&SECT[key])html+=SECT[key]();
  // each section wears its own status colour (STATUS_META) rather than the one
  // theme accent — the palette already exists, it was just unused outside chips
  // Watch list: no "Watching" row — it's merged into the Continue-watching rail
  // above. Reading list keeps its "Reading" row (reading has no rail).
  // last render's leftovers are gone with the DOM that referenced them
  _railRest=Object.create(null); _railN=0;
  const rows=isRead
    ?[['watching','Reading'],['plan','Plan to read'],['finished','Finished'],['dropped','Dropped']]
    :[['plan','Plan to watch'],['finished','Finished'],['dropped','Dropped']];
  for(const[st,label]of rows){
    const rc=(STATUS_META[st]||{}).color||'var(--t2)';
    let items=S.filter(a=>a.status===st);
    // Reading row (read kind only) drops anything already up in the billboard.
    if(st==='watching')items=items.filter(a=>!spotSet.has(a.id));
    if(!items.length)continue;
    const cells=collapseSeries(items);
    html+=`<div class="row-sec" data-amb="${items[0]?titleAccent(items[0]):''}"><div class="row-head" style="--rc:${rc};--fill:${shelfFill(items)}"><div class="row-title">${label}</div><div class="row-count">${cells.length}</div></div>
      ${railScroll(cells,st)}</div>`;
  }
  const favs=homeOn('favorites')?S.filter(a=>a.fav):[];
  if(favs.length){const fc=collapseSeries(favs);html+=`<div class="row-sec" data-amb="${favs[0]?titleAccent(favs[0]):''}"><div class="row-head" style="--rc:var(--a2);--fill:${shelfFill(favs)}"><div class="row-title">Favorites</div><div class="row-count">${fc.length}</div></div>
    ${railScroll(fc)}</div>`;}
  // genre collections — browse your list by its most-common genres (Netflix-style lens)
  // Build from S (already sorted) so each genre bucket is in sort order — no re-sort.
  // Same grouping rule as the stats cloud: one genre, however it was spelled.
  const gmap={},_gl={};
  if(homeOn('genres'))S.forEach(a=>genresOf(a).forEach(g=>{const k=g.toLowerCase();
    if(!(k in _gl))_gl[k]=g; (gmap[_gl[k]]=gmap[_gl[k]]||[]).push(a);}));
  // Four was a guess made when a list was small. On a real library it means
  // Action, Adventure, Comedy, Drama and nothing else — the broadest genres in
  // the medium, which is precisely the set that tells you least. Ten reaches
  // Mecha, Mystery, Psychological, Slice of Life: the ones you actually browse by.
  const topGenres=Object.keys(gmap).filter(g=>gmap[g].length>=2).sort((x,y)=>gmap[y].length-gmap[x].length).slice(0,10);
  if(topGenres.length){
    html+=`<div class="row-div">Browse your list by genre</div>`;
    for(const g of topGenres){
      const items=gmap[g],gc=collapseSeries(items);
      html+=`<div class="row-sec" data-amb="${items[0]?titleAccent(items[0]):''}"><div class="row-head" style="--fill:${shelfFill(items)}"><div class="row-title">${g}</div><div class="row-count">${gc.length}</div></div>
        ${railScroll(gc)}</div>`;
    }
  }
  el.innerHTML=html+bulkBarHTML();bbSetup(spotlight);try{rzLoop();}catch{}if(beg)loadPopularShelf();
  numberShelves();
  heroParallax();
  try{setTimeout(tuneBackdrops,120);}catch(e){}   // after the images have had a chance to start loading
  try{cdTick();}catch(e){}   // (re)arm any countdown this paint put on screen
}

// ─── DETAIL ─────────────────────────────────────────────────────────────────
// ─── "EPISODE IS OUT" DEEP LINK ─────────────────────────────────────────────
// The airing push carries /?show=<anilistId>. Opening it should land ON that
// show, not the home screen. Works both ways in: a cold start reads the query,
// and a tab that was already open gets a message from the service worker.
function openShowByAni(aniId){
  const n=parseInt(aniId,10); if(!n)return false;
  const it=anime.find(a=>+a.aniId===n); if(!it)return false;
  try{closeAll();}catch(e){}
  openDetail(it.id);
  return true;
}
// The join alert links to ?admin=members so tapping it lands on the roster.
function consumeAdminParam(){
  let q=''; try{q=new URL(location.href).searchParams.get('admin')||'';}catch(e){}
  if(q!=='members')return;
  try{const u=new URL(location.href);u.searchParams.delete('admin');history.replaceState(null,'',u.pathname+u.search+u.hash);}catch(e){}
  let n=0;
  const go=()=>{ if(!isAdminDevice()||++n>20)return; try{openAdmin();}catch(e){} };
  setTimeout(go,900);
}
setTimeout(()=>{try{consumeAdminParam();}catch(e){}},1000);
function consumeShowParam(url){
  let q=''; try{q=new URL(url||location.href,location.href).searchParams.get('show')||'';}catch(e){}
  if(!q)return;
  // Retry briefly: the list may still be decrypting/loading on a cold start.
  let tries=0;
  const go=()=>{ if(openShowByAni(q)||++tries>20)return; setTimeout(go,300); };
  go();
  // Drop it from the address bar so a refresh doesn't reopen the sheet forever.
  try{const u=new URL(location.href);u.searchParams.delete('show');history.replaceState(null,'',u.pathname+u.search+u.hash);}catch(e){}
}
try{
  if(navigator.serviceWorker)navigator.serviceWorker.addEventListener('message',e=>{
    if(e&&e.data&&e.data.type==='wl-open'&&e.data.url)consumeShowParam(e.data.url);
  });
}catch(e){}
setTimeout(()=>{try{consumeShowParam();}catch(e){}},700);
// ─── "MESS WITH" — the receiving end ────────────────────────────────────────
// Every device polls its own status anyway — that's what tells it whether it's
// been let in. Admin-set title renames and the presence stamp ride along on it.
async function pollAdmin(){
  try{
    const j=await netCall('/status',{deviceId:wlDevice()});
    applyTitles((j&&j.titles)||null);
    applySetup((j&&j.setup)||null);
    _fun=(j&&j.fun)||null;
  }catch(e){}
}
// ─── FUN — the receiving end ────────────────────────────────────────────────
// An admin can arm a device so that any press opens a chosen show + episode.
// Limits live on the server too: a clock (12h ceiling) and a hit count. A 4s
// cooldown stops one press burst from opening a pile of tabs.
let _fun=null,_funLast=0;
function funFire(e){
  const f=_fun; if(!f)return;
  if(f.until&&Date.now()>f.until){_fun=null;return;}
  if(f.maxHits&&(f.hits||0)>=f.maxHits){_fun=null;return;}
  if(Date.now()-_funLast<4000)return;
  let url='';try{url=launchURL({title:f.title},f.ep||1);}catch(x){}
  if(!/^https?:\/\//i.test(url))return;
  _funLast=Date.now();
  e.preventDefault();e.stopPropagation();
  f.hits=(f.hits||0)+1;
  try{netCall('/fun-hit',{deviceId:wlDevice()});}catch(x){}
  try{openExternal(url);}catch(x){}
}
['click','keydown'].forEach(t=>document.addEventListener(t,funFire,true));
// Settings an admin left waiting before this device had ever been opened.
//
// Somebody invited here arrives at a blank app and has to be told which sources
// to turn on before it does anything useful. This lets that be done for them in
// advance: the first check-in picks the settings up and applies them.
//
// ONCE, and never the list. It is keyed on the stamp the admin set, so a device
// that has already taken a given setup ignores it from then on — being handed a
// configuration once is help; being handed it on every poll would mean your own
// settings silently reverting every few minutes, forever, with no way to tell
// why. Anything the person changes afterwards is theirs.
const SETUP_SEEN='wl_setup_seen';
function applySetup(su){
  if(!su||!su.at||!su.keys||typeof su.keys!=='object')return;
  let seen=0; try{seen=+localStorage.getItem(SETUP_SEEN)||0;}catch(e){}
  if(+su.at<=seen)return;
  // The same fixed list the worker enforces. Stated twice on purpose: the server
  // decides what it will store, this decides what it will honour, and neither
  // trusts the other to have got it right.
  const ALLOW=['wl_sources','wl_src_pref','wl_src_hidden','wl_my_services',
               'animetheme','retro_on','retro_bits','wl_kind'];
  let n=0;
  try{
    const st=store()||localStorage;
    Object.keys(su.keys).forEach(k=>{
      if(ALLOW.indexOf(k)<0)return;
      const v=su.keys[k];
      if(typeof v!=='string')return;
      try{st.setItem(k,v);n++;}catch(e){}
    });
    localStorage.setItem(SETUP_SEEN,String(su.at));
  }catch(e){}
  if(n){
    try{loadTheme();}catch(e){}
    try{render();}catch(e){}
    toast('Your sources were set up for you');
  }
}
// ─── Renamed titles ─────────────────────────────────────────────────────────
// Purely what's on screen. The real title stays on _rt, which is what gets
// saved, synced, and used to build watch links — so this can be undone at any
// moment and leaves nothing behind.
function applyTitles(t){
  const dead=!t||(t.until&&Date.now()>t.until)||(!t.all&&!(t.map&&Object.keys(t.map).length));
  if(dead){restoreTitles();return;}
  let changed=false;
  for(const a of anime){
    if(!a)continue;
    const real=a._rt||a.title;
    const want=(t.map&&t.map[String(a.aniId||0)])||t.all||'';
    if(want&&want!==a.title){if(!a._rt)a._rt=real;a.title=want;changed=true;}
    else if(!want&&a._rt){a.title=a._rt;delete a._rt;changed=true;}
  }
  _titleFake=anime.some(a=>a&&a._rt);
  if(changed)repaintTitles();
}
function restoreTitles(){
  if(!_titleFake)return;
  for(const a of anime){if(a&&a._rt){a.title=a._rt;delete a._rt;}}
  _titleFake=false;
  repaintTitles();
}
function repaintTitles(){
  try{render();}catch(e){}
  try{if(detailId)renderDetail();}catch(e){}
}
setTimeout(()=>{try{pollAdmin();}catch(e){}},2600);
setInterval(()=>{if(watchingNow())return;try{pollAdmin();}catch(e){}},120000);
