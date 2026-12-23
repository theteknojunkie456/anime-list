// Accept what people actually type: bare domains ("hianime.to"), with or without
// www, get an https:// prefix so the paste just works instead of being rejected.
function normSrc(v){
  v=(v||'').trim();
  if(!v||/^https?:\/\//i.test(v))return v;
  if(/^[\w-]+(\.[\w-]+)+(\/|\?|#|$)/.test(v))return 'https://'+v;   // looks like a domain/path
  return v;   // clearly not a URL — let the caller reject it
}
function saveReadSource(){
  const v=normSrc(document.getElementById('rsrcCustom').value);
  if(v && !/^https?:\/\//i.test(v)){toast('That doesn’t look like a website address');return;}
  setReadSource(v);
}
// SOURCES ON THE WEB BUILD.
// The full screen (presets, hidden lists, "ask me each time", in-app play) is the
// official app's. Here there is a default that reaches the episode for every show,
// and the one thing worth changing it for: a site you would rather use, taught by
// pasting one of its episode links.
function webSourceHTML(host){
  const cur=streamSource();
  const def=netSources()[0]||DEFAULT_SRC;
  const mine=!!(cur&&!isRetiredSrc(cur)&&cur!==def.url);
  return `
    <div class="dt-label">${icon('play')} When you tap Watch</div>
    <div class="src-choice${!mine?' on':''}">
      <button class="src-choice-top" onclick="setSource('')">
        <span class="src-mark"></span>
        <span class="src-choice-txt">
          <span class="src-name">${escH(def.name)}</span>
          <span class="src-sub">Opens the episode you tap, ${escH(handoffWord())}</span>
        </span>
      </button>
    </div>
    <div class="src-choice${mine?' on':''}">
      <button class="src-choice-top" onclick="openOwnSource()">
        <span class="src-mark"></span>
        <span class="src-choice-txt">
          <span class="src-name">Your own site</span>
          <span class="src-sub">${mine?escH(host(cur)):'Paste one episode link from it'}</span>
        </span>
      </button>
      <div class="src-choice-body src-own">
        <p class="ai-desc" style="margin:8px 0 12px;font-size:calc(13px*var(--tx,1))">Open the site, start any episode, and paste that page's address. WatchList works out how the site builds its links and every show follows.</p>
        <textarea class="ai-prompt-in urlin" rows="2" id="srcQuickIn" placeholder="paste an episode's address" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="url" oninput="quickSetup()"></textarea>
        <div id="srcQuickOut" class="src-quick-out" style="display:none"></div>
      </div>
    </div>
    ${linkPreviewHTML()}`;
}
function setSource(v){
  if(v&&!/^https?:\/\//i.test(String(v).trim())){toast('That doesn\u2019t look like a website address');return;}
  if(v&&streamSource()===v)v='';   // tap the selected chip again → deselect, back to default
  try{localStorage.removeItem('no_source');}catch{}   // choosing any source exits "no source" mode
  try{if(v)localStorage.setItem('stream_src',v);else localStorage.removeItem('stream_src');}catch{}
  renderSource();
  toast(v?'Source set':'Back to the free default');
}
// "No source" mode — user wants nothing auto-opened; Watch prompts them to set one.
function noSourceMode(){try{return localStorage.getItem('no_source')==='1';}catch{return false;}}
function setNoSource(){try{localStorage.setItem('no_source','1');localStorage.removeItem('stream_src');}catch{}renderSource();toast('No source yet. Watch will ask you to set one');}
function showNoSourcePrompt(){toast('Set a source first');try{openSources(1);}catch(e){}}
// Select one of the user's own custom services (by id) as the active source.
// Open the one route that actually plays in-app, and put the cursor where the
// work is. Scrolled into view because the fold sits below two other choices and
// a silent expansion off-screen reads as the button doing nothing.
function openOwnSource(){
  try{
    const i=document.getElementById('srcQuickIn');
    if(!i)return;
    // Reveal it first: it is hidden until this is the choice being made, and
    // focusing something that is display:none does nothing at all.
    const row=i.closest('.src-choice'); if(row)row.classList.add('show-own');
    try{row?row.scrollIntoView({block:'center',behavior:_scrollBehavior?_scrollBehavior():'smooth'}):i.scrollIntoView();}catch(e){}
    setTimeout(()=>{try{i.focus({preventScroll:true});}catch(e){}},240);
  }catch(e){}
}
function setSourceById(id){const s=customServices().find(x=>x.id===id);if(s&&s.url)setSource(s.url);}
// Tap-to-insert token builder for the custom source URL — drop a token at the cursor.
function insertSrcToken(tok){
  const el=document.getElementById('srcCustom');if(!el)return;
  const v=el.value||'',s=(el.selectionStart==null?v.length:el.selectionStart),e=(el.selectionEnd==null?v.length:el.selectionEnd);
  el.value=v.slice(0,s)+tok+v.slice(e);
  const p=s+tok.length;try{el.focus();el.setSelectionRange(p,p);}catch(_){}
}
function saveSource(){
  const v=normSrc(document.getElementById('srcCustom').value);
  if(v && !/^https?:\/\//i.test(v)){toast('That doesn’t look like a website address');return;}
  setSource(v);
}
// Time in the player is the one signal we have (we can't read the cross-origin
// frame). Long enough to have watched a ~24-min episode → assume watched and mark
// it automatically, with an Undo. Barely opened → they just peeked, leave it be.
// In between → the gentle "Mark watched?" prompt, since a short/skipped episode is
// plausible but not certain.
const AUTO_MARK_MS=15*60*1000;   // ~15 min → auto-mark (covers a full ep minus recap/outro)
const PEEK_MS=2*60*1000;         // under 2 min → don't bother them
function closePlayer(){
  try{stopYtSync();}catch(e){}
  clearPvSession();   // an intentional close — don't spring it back on next load
  partyInSession=false;hidePauseOverlay();try{renderPvHostBar();}catch{}
  const v=document.getElementById('playerView'); if(v)v.classList.remove('on');
  try{document.documentElement.classList.remove('watching');}catch(e){}
  try{flushPos();}catch(e){}
  flushRender();   // pay for everything the session deferred, once, now it's visible
  const f=document.getElementById('pvFrame'); if(f)f.src='about:blank';
  const id=pvReturnId, ep=pvWatchEp, elapsed=pvOpenTime?Date.now()-pvOpenTime:0;
  // Stayed a while and never needed the escape hatch → it framed fine.
  try{
    const it=anime.find(x=>x.id===id);
    const blocked=document.getElementById('pvBlocked');
    if(it&&elapsed>20000&&!(blocked&&blocked.classList.contains('on')))noteFrame(srcHost(effectiveSource(it)),true);
    // A full sitting is proof the episode was there. Opening a just-aired episode
    // and leaving inside two minutes is the opposite — not proof of anything on
    // its own, which is why it takes a repeated one to move the estimate.
    if(elapsed>=AUTO_MARK_MS||realPlaybackLive())noteSubLagSession(id,ep,true);
    else if(elapsed<PEEK_MS)noteSubLagSession(id,ep,false);
  }catch(e){}
  const from=_pvReadFrom;
  pvReturnId=null; pvWatchEp=null; pvOpenTime=0; _pvReadFrom=null;
  if(!id||!ep) return;
  const a=anime.find(x=>x.id===id);
  if(!a) return;
  if(kindOf(a)==='read'){ settleRead(a,ep,elapsed,from); return; }
  if(ep<=(a.ep||0)) return;                            // only if it advances
  // Time-based catch-up exists because nothing could see the video. If something
  // could, it has already banked what was actually watched — crediting extra
  // episodes on top of that would invent progress.
  if(realPlaybackLive()){ if(ep>(a.ep||0)&&_rp.d&&_rp.t/_rp.d>=RP_DONE)autoMarkWatched(id,ep); }
  else if(elapsed>=AUTO_MARK_MS) autoMarkWatched(id,pvReached(a,ep,elapsed));
  else if(elapsed>=PEEK_MS) markWatchedPrompt(id,ep,a.title);
  // < PEEK_MS: they barely opened it — say nothing
}
// Closing the reader. Anything the follow-along already banked stays banked —
// it is written as it happens so an iOS purge mid-read can't lose it — but the
// chapter they were still on when they closed has had no navigation to prove it,
// so time on it decides. One Undo then covers the whole sitting, from wherever
// they picked it up to wherever they left off.
function settleRead(a,ch,elapsed,from){
  const start=from?from.ep:(a.ep||0);
  if(ch>(a.ep||0)){
    if(elapsed>=PV_READ_MS) applyWatched(a.id,ch);
    else if(elapsed>=PV_READ_PEEK_MS){
      showMWBar(`Read <b>Ch ${ch}</b> of ${schEsc(a.title)}?`,'Mark read',()=>{
        applyWatched(a.id,ch);toast(`Saved up to Ch ${ch}`);
      });
      return;
    }
  }
  const now=a.ep||0;
  if(now<=start) return;                               // nothing moved — say nothing
  const span=now-start>1?`Ch ${start+1}\u2013${now}`:`Ch ${now}`;
  const finished=a.status==='finished'&&from&&from.status!=='finished';
  showMWBar(finished?`Finished — marked <b>${a.epTotal} chapters</b> read`:`Marked <b>${span}</b> read`,'Undo',()=>{
    const x=anime.find(y=>y.id===a.id);
    if(x){x.ep=start;x.status=(from&&from.status)||x.status;touch(x);save();render();if(detailId===x.id)renderDetail();}
    toast('Undone');
  });
}
// ─── PROGRESS FOR EXTERNAL WATCHES ──────────────────────────────────────────
// Opening in the browser used to mean losing progress tracking, because
// pvFrame's clock only ran while the frame was mounted. But time-AWAY from the
// app is the same signal as time-IN the frame — and a cleaner one: a framed tab
// left open all afternoon still counted as watching, whereas coming back is an
// unambiguous "I'm done". Same thresholds, same outcomes, no iframe required.
let extId=null, extEp=0, extLeaveTime=0, extSource='', extSearched=false;
// Auto-opening a remembered pick used to bypass armExternalWatch, so the one
// path people use most often tracked no progress at all. It also had no way to
// fail: a service that's geo-blocked (iQIYI outside its region shows "video is
// unavailable in your location") would reopen forever, because "they came
// straight back" was never treated as a signal.
// WHY YOU LANDED ON A LIST INSTEAD OF THE SHOW.
//
// He pressed Blue Box and got miruro's search page. That is correct -- nobody
// has told the app what miruro calls this show, and guessing a name is how you
// get a confident 404 -- but the app said only "Opening Miruro", so the screen
// he arrived on looked like the app missing. The difference between a fault and
// a step is knowing which one you are looking at, so it says which, and names
// the one thing that makes it go straight there next time.
function wentToSearch(a,url){
  try{ const r=siteRuleFor(url); return !!r&&fillSourceTokens(r,a,watchEpisode(a)||1)===url; }
  catch(e){ return false; }
}
function autoOpen(a,name,url,ep){
  extSource=name;
  // Only once it has gone, for the reason the official app does it: nothing is
  // away, and nothing is worth saying, about a press that opened nothing.
  if(!openExternal(url))return;
  const searched=wentToSearch(a,url);
  armExternalWatch(a,(ep>0)?ep:(watchEpisode(a)||1),searched);
  toast(searched
    ? `${srcLabel(name)} is open at its search — it has its own name for “${a.title}” and nothing has taught this one yet. Open the episode there, then paste that address into Sources and Watch comes straight here.`
    : `Opening ${srcLabel(name)} for “${a.title}”`, searched?9000:undefined);
}
// Bounced back in seconds from a source we chose for them? Don't silently
// unpick it — they may have just changed their mind. Offer the out instead.
function offerHideSource(name){
  showMWBar(`Couldn’t watch on <b>${schEsc(srcLabel(name))}</b>?`,'Hide it',()=>{
    if(!isHiddenSrc(name))toggleHiddenSrc(name);
    if(sitePref()===String(name).toLowerCase())setSitePref('');
  });
}
// THE MOMENT THE APP HANDS OVER.
//
// You press Watch and, from inside WatchList, nothing happens: no sound, no
// motion, no acknowledgement. A tab appears somewhere else a second later and
// that is the whole event. It is the deadest moment in the app, and it is the
// one people press most.
//
// So the app says goodbye properly — the cover rises, a light runs across it,
// the title and the service it is going to are named. It is decoration over a
// screen you are probably leaving, which is exactly why it has to be quick and
// must never be in the way: the hand-off has already happened by the time this
// is called. Blocking on it would be worse than not having it, because the tab
// has to open inside the gesture or the browser refuses it.
function launchFX(a,ep,where){
  try{
    if(matchMedia('(prefers-reduced-motion:reduce)').matches)return;
    const old=document.getElementById('launchFX');if(old)old.remove();
    const img=(typeof safeImg==='function'&&safeImg(a&&a.img))||'';
    const el=document.createElement('div');
    el.id='launchFX';el.className='lfx';el.setAttribute('aria-hidden','true');
    el.innerHTML='<div class="lfx-card">'
      +(img?'<div class="lfx-art" style="background-image:url('+img+')"></div>'
           :'<div class="lfx-art lfx-art-ph">'+escH(((a&&a.title||'?').trim()[0]||'?').toUpperCase())+'</div>')
      +'<div class="lfx-sweep"></div></div>'
      +'<div class="lfx-txt"><b>'+escH(a&&a.title||'')+'</b>'
      +'<span>'+escH((ep?('Episode '+ep+' '):'')+(where?('\u2192 '+where):''))+'</span></div>';
    document.body.appendChild(el);
    setTimeout(()=>{try{el.remove();}catch(e){}},1500);
  }catch(e){}
}
function armExternalWatch(a,ep,searched){
  if(!a||kindOf(a)!=='watch'||!ep)return;
  extId=a.id; extEp=ep; extLeaveTime=Date.now(); extSearched=!!searched;
  try{localStorage.setItem('ext_watch',JSON.stringify({id:extId,ep:extEp,t:extLeaveTime,s:extSource,q:extSearched?1:0}));}catch{}
}
// Survive a reload/eviction while they were away — mobile kills backgrounded tabs.
function restoreExternalWatch(){
  if(extId)return;
  try{const s=JSON.parse(localStorage.getItem('ext_watch')||'null');
    if(s&&s.id){extId=s.id;extEp=s.ep;extLeaveTime=s.t;extSource=s.s||'';extSearched=!!s.q;}}catch{}
}
function clearExternalWatch(){
  extId=null;extEp=0;extLeaveTime=0;extSource='';extSearched=false;
  try{localStorage.removeItem('ext_watch');}catch{}
}
function settleExternalWatch(){
  restoreExternalWatch();
  const id=extId, ep=extEp, src=extSource, searched=extSearched, elapsed=extLeaveTime?Date.now()-extLeaveTime:0;
  if(!id||!ep){clearExternalWatch();return;}
  clearExternalWatch();
  // Straight back from a source we picked for them → probably a dead end.
  const a=anime.find(x=>x.id===id);
  // SENT TO A SEARCH, AND BACK AGAIN.
  //
  // "i need the episode, not the search bruh". He is right, and for this site it
  // cannot be worked out: miruro gives every show an address of its own --
  // /watch/xwihANStirjP8A22XOxxXqqCddztkM7X/overlord?ep=1 -- and no amount of
  // reading the title produces that. What CAN produce it is the person who just
  // stood on it. They are one tap from the address the app needed, so the app
  // asks for it on the way back instead of sending them to the same search
  // tomorrow. After this, Watch opens the episode, and the site keeps his place
  // the way it does for the chapters he reads.
  if(searched&&a&&!String(a.srcUrl||'').trim()&&elapsed<AUTO_MARK_MS){offerPinPaste(id);return;}
  if(src&&elapsed<PEEK_MS){offerHideSource(src);return;}
  // A whole sitting away and nothing here to credit: either they had already seen
  // this one, or -- the case he described -- they went off to something else
  // through the site. Nothing can read that other page, so ask once, and make
  // saying yes a single paste rather than a form.
  if(!a||kindOf(a)!=='watch'||ep<=(a.ep||0)){ if(elapsed>=AUTO_MARK_MS)offerStrayWatch(src); return; }
  if(elapsed>=AUTO_MARK_MS)autoMarkWatched(id,pvReached(a,ep,elapsed));
  else if(elapsed>=PEEK_MS)markWatchedPrompt(id,ep,a.title);
  // under PEEK_MS: they bounced straight back — say nothing
}
// Settle when they return to the app, however they return. Coming back is also
// the moment to pay off anything a player session deferred, in case it was
// dismissed by a route that never reached closePlayer().
document.addEventListener('visibilitychange',()=>{if(!document.hidden){settleExternalWatch();try{flushRender();}catch(e){}}});
window.addEventListener('focus',()=>{settleExternalWatch();try{flushRender();}catch(e){}});
// Core: advance progress + save. Returns the previous state so it can be undone.
function applyWatched(id,ep){
  const a=anime.find(x=>x.id===id);if(!a)return null;
  const prev={ep:a.ep||0,status:a.status};
  // However the episode got marked — here, by hand, by the stepper — a resume
  // point for it or anything before it is now a lie.
  if(a.posEp&&a.posEp<=ep){delete a.pos;delete a.posOf;delete a.posEp;delete a.posAt;try{_posClear();}catch(e){}}
  a.ep=a.epTotal?Math.min(ep,a.epTotal):ep;
  if(a.epTotal&&a.ep===a.epTotal&&a.status!=='finished'){a.status='finished';a.finAt=Date.now();}
  else if(a.status==='plan')a.status='watching';
  touch(a);save();render();alPushItem(a);
  if(detailId===id)renderDetail();
  return prev;
}
// The snackbar, one element, two modes: a "Mark watched?" prompt, or an
// "auto-marked · Undo" confirmation.
let mwT;
function showMWBar(html,btnLabel,onGo,ms){
  const bar=document.getElementById('markWatched');if(!bar)return;
  bar.querySelector('.mw-txt').innerHTML=html;
  const go=bar.querySelector('.mw-go');go.textContent=btnLabel;go.onclick=()=>{onGo();hideMarkWatched();};
  bar.classList.add('on');
  // Seven seconds is right for "Undo", which you either want instantly or not at
  // all. A question that asks you to go and fetch a link needs longer than that.
  clearTimeout(mwT);mwT=setTimeout(hideMarkWatched,ms||7000);
}
function hideMarkWatched(){const bar=document.getElementById('markWatched');if(bar)bar.classList.remove('on');clearTimeout(mwT);}
function markWatchedPrompt(id,ep,title){
  showMWBar(`Watched <b>Ep ${ep}</b> of ${schEsc(title)}?`,'Mark watched',()=>{
    applyWatched(id,ep);toast(`Saved up to Ep ${ep}`);
  });
}
function autoMarkWatched(id,ep){
  const prev=applyWatched(id,ep);if(!prev)return;
  const a=anime.find(x=>x.id===id);const finished=a&&a.status==='finished'&&prev.status!=='finished';
  const span=ep-(prev.ep||0)>1?`Eps ${(prev.ep||0)+1}\u2013${ep}`:`Ep ${ep}`;
  showMWBar(finished?`Finished — marked <b>${a.epTotal} episodes</b> watched`:`Marked <b>${span}</b> watched`,'Undo',()=>{
    const x=anime.find(y=>y.id===id);if(x){x.ep=prev.ep;x.status=prev.status;touch(x);save();render();if(detailId===id)renderDetail();}
    toast('Undone');
  });
}
function svCountUp(el,to){if(!el)return;const dur=850,t0=performance.now();const step=now=>{const p=Math.min(1,(now-t0)/dur),e=1-Math.pow(1-p,3);el.textContent=Math.round(to*e).toLocaleString();if(p<1)requestAnimationFrame(step);};requestAnimationFrame(step);}
function svChips(list){return list.length?list.map(a=>'<span class="sv-chip">'+schEsc(a.title)+(a.rating?' '+fmtRate(a.rating):'')+'</span>').join(''):'<span class="sv-chip">None yet</span>';}
function svBar(id,label,color,val,max,drill){return '<div class="sv-bar" onclick="svDrill(\''+id+'\',this)"><div class="lbl">'+label+'</div><div class="track"><div class="fill" style="width:'+Math.round(val/Math.max(1,max)*100)+'%;background:'+color+'"></div></div><div class="n">'+val+'</div><span class="chev">'+icon('chevron-right')+'</span></div><div class="sv-drill" id="drill-'+id+'">'+drill+'</div>';}
function svDrill(id,el){const d=document.getElementById('drill-'+id);if(!d)return;el.classList.toggle('open',d.classList.toggle('on'));}
// Storage meter — shows how full the ~5MB on-device localStorage is (the real
// cap), so the image-offload to IndexedDB is visible rather than a mystery.
function _lsBytes(){let n=0;try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);n+=k.length+(localStorage.getItem(k)||'').length;}}catch(e){}return n*2;}
function _fmtMB(b){return (b/1048576).toFixed(b<1048576?2:1)+' MB';}
// A tracker has no business filling somebody's phone. The browser will happily
// hand over gigabytes; that is the browser being permissive, not permission. The
// app holds itself to a budget, and the budget is enforced at the only door
// storage really grows through — uploading your own artwork — rather than being
// a number printed under a bar.
// 400 MB is the default, not a verdict. Somebody who wants their own artwork on
// every card is not doing anything wrong, and the app should not be the one
// deciding they have had enough — it should only decide what happens by default.
// Per device on purpose: a phone and a desktop have nothing to say about each
// other's free space, so this never syncs.
const STORE_BUDGET_KEY='store_budget';
// Stops on the slider, smallest first. Fifty is the default because a list of
// titles is text and weighs almost nothing — the only thing that grows is
// artwork somebody chose to upload, and that should be a decision rather than a
// drift. Everything above it is there for the person who wants it.
const STORE_TIERS=[[50*1048576,'50 MB'],[100*1048576,'100 MB'],[250*1048576,'250 MB'],
                   [500*1048576,'500 MB'],[1073741824,'1 GB'],[2147483648,'2 GB'],[0,'No limit']];
const STORE_DEFAULT=50*1048576;
function storeBudget(){
  try{const raw=localStorage.getItem(STORE_BUDGET_KEY);
    if(raw==='0')return 0;                       // 0 means no limit, deliberately chosen
    const v=+raw;
    return STORE_TIERS.some(t=>t[0]===v)&&v>0?v:STORE_DEFAULT;
  }catch(e){return STORE_DEFAULT;}
}
function storeBudgetIdx(){
  const b=storeBudget(); const i=STORE_TIERS.findIndex(t=>t[0]===b);
  return i<0?0:i;
}
function setStoreBudget(v){
  try{localStorage.setItem(STORE_BUDGET_KEY,String(v));}catch(e){}
  try{renderStats();}catch(e){}
  try{renderSettings();}catch(e){}
}
// Dragging fires continuously, so this only repaints the label — nothing is
// announced until the finger comes off.
function storeSlide(i){
  const t=STORE_TIERS[Math.max(0,Math.min(STORE_TIERS.length-1,+i||0))];
  const lbl=document.getElementById('storeSlideVal'); if(lbl&&t)lbl.textContent=t[1];
}
function storeSlideDone(i){
  const t=STORE_TIERS[Math.max(0,Math.min(STORE_TIERS.length-1,+i||0))]; if(!t)return;
  setStoreBudget(t[0]);
  renderStorageUI();
  toast(t[0]===0?'WatchList can use as much as the browser allows':'WatchList will keep under '+t[1]);
}
function storageLine(){
  const b=storeBudget();
  return b?('Up to '+storeBudgetLabel()+' on this device'):'No limit on this device';
}
// ─── STREAMING SOURCE CONFIGURATION ─────────────────────────────────────────
const STREAM_SOURCES=[
  {id:'gogoanime',name:'GogoAnime',enabled:true,quality:'up to 1080p'},
  {id:'aniwatch',name:'AniWatch',enabled:true,quality:'up to 1080p'},
  {id:'9anime',name:'9Anime',enabled:false,quality:'up to 720p'}
];
const STREAM_CFG_KEY='wl_stream_cfg';
function loadStreamCfg(){
  try{
    const raw=localStorage.getItem(STREAM_CFG_KEY);
    if(raw){
      const cfg=JSON.parse(raw);
      // Merge saved config with default sources (in case new sources are added)
      for(const src of STREAM_SOURCES){
        const saved=cfg.find(c=>c.id===src.id);
        if(saved)src.enabled=saved.enabled;
      }
    }
  }catch(e){}
}
function saveStreamCfg(){
  try{
    localStorage.setItem(STREAM_CFG_KEY,JSON.stringify(
      STREAM_SOURCES.map(s=>({id:s.id,enabled:s.enabled}))
    ));
  }catch(e){}
}
function streamSourcesLine(){
  const enabled=STREAM_SOURCES.filter(s=>s.enabled).length;
  return enabled>0?`${enabled} source${enabled>1?'s':''} active · tap to manage`:'No sources active';
}
function openStreamConfig(){ renderStreamUI(); openSheet('streamSheet'); }
function renderStreamUI(){
  const box=document.getElementById('streamBox'); if(!box)return;
  loadStreamCfg();
  let html='<p class="ai-desc" style="margin:0 0 16px">Pick which sites WatchList uses to find streams. More sources mean better reliability, but some may be slower.</p>';
  for(const src of STREAM_SOURCES){
    html+=`<label class="stream-src-row">
      <input type="checkbox" ${src.enabled?'checked':''} onchange="toggleStreamSource('${src.id}',this.checked)">
      <span class="stream-src-name">${src.name}</span>
      <span class="stream-src-qual">${src.quality}</span>
    </label>`;
  }
  html+='<button class="ai-run-btn" style="margin-top:16px;width:100%" onclick="saveStreamCfg();closeAll();toast(\'Streaming sources saved\')">Done</button>';
  box.innerHTML=html;
}
function toggleStreamSource(id,enabled){
  const src=STREAM_SOURCES.find(s=>s.id===id);
  if(src)src.enabled=enabled;
}

function openStorageOptions(){ renderStorageUI(); openSheet('storageSheet'); }
function renderStorageUI(){
  const box=document.getElementById('storageBox'); if(!box)return;
  const i=storeBudgetIdx();
  box.innerHTML=
    '<div class="store-now"><span id="storeSlideVal" class="store-now-v">'+storeBudgetLabel()+'</span>'+
      '<span class="store-now-k" id="storeUsedNow">measuring\u2026</span></div>'+
    '<input class="store-range" type="range" min="0" max="'+(STORE_TIERS.length-1)+'" step="1" value="'+i+'" '+
      'aria-label="How much space WatchList may use" '+
      'oninput="storeSlide(this.value)" onchange="storeSlideDone(this.value)">'+
    '<div class="store-ends"><span>'+STORE_TIERS[0][1]+'</span><span>'+STORE_TIERS[STORE_TIERS.length-1][1]+'</span></div>';
  storeUsed().then(function(u){
    const el=document.getElementById('storeUsedNow'); if(!el)return;
    el.textContent=(u<0)?'in use: unknown':(_fmtMB(u)+' in use');
  });
}
function storeBudgetLabel(){
  const b=storeBudget();
  return (STORE_TIERS.find(t=>t[0]===b)||[])[1]||Math.round(b/1048576)+' MB';
}
// Resolves to bytes in use, or -1 when the browser will not say. -1 means "do not
// block": refusing an upload because we could not measure would be the app
// getting in the way over its own uncertainty.
// WHAT THIS BUDGET IS ACTUALLY FOR.
//
// estimate().usage is everything this origin stores, and that includes the
// service worker's cache of the app's own HTML, fonts and icons. Measuring that
// against a budget the person set for THEIR IMAGES means the app counts its own
// code against their allowance and then tells them they are out of room while the
// meter plainly shows they are not. Changing the cache name on every deploy — as
// it now does, so devices actually update — makes it worse, because each new
// build briefly doubles that figure.
//
// So: the app's own cache is not the user's data and is not counted. Chrome
// breaks the total down in usageDetails and the caches line is subtracted
// directly. Where no breakdown exists, what is left is measured instead of
// guessed: localStorage is countable exactly, and IndexedDB is reported on its
// own in that same breakdown when it is there at all.
async function storeUsed(){
  try{
    if(!navigator.storage||!navigator.storage.estimate)return -1;
    const est=await navigator.storage.estimate();
    const u=+(est&&est.usage);
    if(!isFinite(u))return -1;
    const d=est&&est.usageDetails;
    if(d){
      const cacheBytes=+d.caches||0;
      // caches is the service worker's copy of the app itself. Never the user's.
      const mine=u-cacheBytes;
      return mine>=0?mine:0;
    }
    // No breakdown (Safari). Count what can be counted rather than reporting a
    // number that is mostly the app measuring itself.
    const ls=(typeof _lsBytes==='function')?(_lsBytes()||0):0;
    return Math.min(u,Math.max(ls,0)+idbBytesGuess());
  }catch(e){return -1;}
}
// Images are the only large thing the app puts in IndexedDB, and it already knows
// how big each one was when it stored it. Falls back to zero rather than to a
// made-up number — an unknown is better reported as nothing than as fiction.
function idbBytesGuess(){
  try{const v=+localStorage.getItem('wl_img_bytes');return isFinite(v)&&v>0?v:0;}catch(e){return 0;}
}
// `incoming` is the size of what is about to be stored. Answers true if it fits.
async function storeRoomFor(incoming){
  const budget=storeBudget();
  if(!budget)return true;                       // they said no limit; that is the answer
  const used=await storeUsed();
  if(used<0)return true;
  if(used+(+incoming||0)<=budget)return true;
  toast('WatchList is using '+_fmtMB(used)+' of its '+storeBudgetLabel()+' — remove an image, or allow more in Stats');
  return false;
}
function storageBarHTML(){
  // "9.5 MB / ~5 MB" — a meter reading past its own maximum, because the maximum
  // was a guess. Five megabytes is the number everyone quotes for localStorage
  // and it is not a rule: browsers differ, and this one plainly allows more,
  // which is how the used figure sailed past the cap it was being drawn against.
  //
  // So it no longer claims a cap it cannot know. It reports what is actually
  // stored, and the browser's own quota fills in underneath when it will say —
  // navigator.storage.estimate() knows the real figure for this origin. Until it
  // answers there is a number and no bar, which is honest, rather than a bar
  // measured against fiction.
  const ls=_lsBytes();
  return '<div class="sv-store"><div class="sv-store-top"><span class="sv-store-lbl">'+icon('inbox')+' Device storage</span>'+
    '<span class="sv-store-val" id="svStoreVal">'+_fmtMB(ls)+' stored</span></div>'+
    '<div class="sv-store-track"><div class="sv-store-fill" id="svStoreFill" style="width:0%"></div></div>'+
    '<div class="sv-store-note" id="svStoreNote">Everything WatchList keeps on this device \u2014 your list, your settings, and any images you uploaded.</div>'+'</div>';
}
// Filled in once the browser answers. Kept separate so the panel paints straight
// away — a storage figure is never worth waiting on.
function storageBarFill(){
  try{
    if(!navigator.storage||!navigator.storage.estimate)return;
    navigator.storage.estimate().then(est=>{
      const used=+(est&&est.usage)||0;
      const val=document.getElementById('svStoreVal'), fill=document.getElementById('svStoreFill');
      if(!val||!fill)return;
      // Against the app's own budget, not the device's free space. The disk
      // figure is the browser's permissiveness and says nothing about whether a
      // tracker ought to be using that much.
      const budget=storeBudget();
      if(!budget){
        fill.style.width='0%'; fill.classList.remove('warn'); val.classList.remove('warn');
        val.textContent=_fmtMB(used)+' stored \u00b7 no limit';
        return;
      }
      const pct=Math.max(0,Math.min(100,Math.round(used/budget*100)));
      const near=pct>=80;
      // A percentage that rounds to zero still deserves a visible sliver.
      fill.style.width=(pct<1&&used>0?1:pct)+'%';
      fill.classList.toggle('warn',near);
      val.classList.toggle('warn',near);
      val.textContent=_fmtMB(used)+' of '+storeBudgetLabel();
    }).catch(()=>{});
  }catch(e){}
}
function _fmtGB(b){
  if(b>=1073741824)return (b/1073741824).toFixed(1)+' GB';
  return Math.round(b/1048576)+' MB';
}
function _fillStoreNote(){
  try{if(navigator.storage&&navigator.storage.estimate){navigator.storage.estimate().then(e=>{const extra=Math.max(0,(e&&e.usage||0)-_lsBytes());const el=document.getElementById('svStoreNote');if(el&&extra>102400)el.textContent='+ '+_fmtMB(extra)+' of images kept in extra storage (IndexedDB).';}).catch(()=>{});}}catch(e){}
}
// The stats screen is a portrait of somebody's library, so it is built out of
// their library: their posters behind the headline number, their four status
// colours in the ring, their ratings as an actual distribution. Three different
// questions used to be answered with three identical rows of bars, which is why
// none of them read as an answer.
function svMosaic(list){
  const pics=list.map(a=>a&&safeImg(a.img)).filter(Boolean).slice(0,14);
  if(pics.length<4)return '';   // a half-empty strip looks broken, not sparse
  return '<div class="sv-mosaic" aria-hidden="true">'+pics.map((u,i)=>
    '<i style="background-image:url('+u+');animation-delay:'+(i*45)+'ms"></i>').join('')+'</div>';
}
// One circle per slice, each offset by everything before it. Drawn with plain
// dash arithmetic rather than arc paths, which keeps it readable and keeps the
// animation to one property.
function svRing(parts,total){
  const R=52,C=2*Math.PI*R;let at=0;
  const arcs=parts.filter(p=>p.n>0).map(p=>{
    const len=C*(p.n/Math.max(1,total)),off=at;at+=len;
    return '<circle cx="66" cy="66" r="'+R+'" stroke="'+p.color+'" '+
      'stroke-dasharray="'+len.toFixed(2)+' '+(C-len).toFixed(2)+'" '+
      'stroke-dashoffset="'+(-off).toFixed(2)+'" data-seg="'+p.key+'"></circle>';
  }).join('');
  // RETRO GETS A GAUGE, NOT A PIE.
  //
  // This was left round on the grounds that a circle is not a missed corner, and
  // that still holds — notching it would be a costume. But a smooth anti-aliased
  // stroke sitting among milled panels and pixel readouts is the one piece that
  // never joined the theme. The HUD answer is not to square the circle, it is to
  // STEP it: a gauge reads in discrete segments, the way an in-game meter does.
  //
  // So the arcs are drawn exactly as before and a dashed ring in the page colour
  // is laid over the top to cut them into ticks. The period has to divide the
  // circumference a whole number of times or the pattern fails to close and
  // leaves a seam at twelve o'clock.
  const TICKS=44, period=C/TICKS;
  const teeth='<circle class="sv-ring-teeth" cx="66" cy="66" r="'+R+'" stroke="var(--bg)" '+
    'stroke-width="17" stroke-dasharray="'+(period*0.26).toFixed(3)+' '+(period*0.74).toFixed(3)+'"></circle>';
  return '<div class="sv-ring-box"><svg class="sv-ring" viewBox="0 0 132 132" aria-hidden="true">'+
    '<circle cx="66" cy="66" r="'+R+'" stroke="var(--bg4)" stroke-dasharray="'+C.toFixed(2)+' 0"></circle>'+
    arcs+teeth+'</svg><div class="sv-ring-mid"><div class="sv-ring-n" data-to="'+total+'">0</div>'+
    '<div class="sv-ring-l">Titles</div></div></div>';
}
// ─── "THAT'S MY WATCHLIST" ───────────────────────────────────────────────────
// His ask, 2026-12-06: it should "genuinely feel fun and like something that
// people look forward to using in their anime journey and feel proud of... go in
// public, confident about what they're watching, what they already saw, what
// they dropped".
//
// The stats page already holds the proof -- hours, finished, what is left. What
// it could not do was leave the app. So this draws the same facts as a picture
// somebody can actually post: their covers, their numbers, their years.
//
// It is drawn on a canvas rather than screenshotted so it is the right shape for
// a feed wherever it lands, and it is drawn from the live theme so it is THEIR
// app that shows up, not a template. Dropped is on it on purpose: a list that
// only shows wins is a brag, and a list that shows what you walked away from is
// a reading history. He asked for the second one.
const CARD_W=1080, CARD_H=1350;
function cardFonts(){
  const cs=getComputedStyle(document.body);
  return {disp:cs.getPropertyValue('--fd').trim()||cs.fontFamily, body:cs.fontFamily};
}
function cardInk(){
  const cs=getComputedStyle(document.documentElement);
  const g=(n,f)=>{const v=cs.getPropertyValue(n).trim();return v||f;};
  return {bg:g('--bg1','#0b0d14'),panel:g('--bg2','#141826'),line:g('--b1','#242a3d'),
          t1:g('--t1','#f2f4fb'),t2:g('--t2','#b9c0d6'),t3:g('--t3','#7d87a3'),
          a:g('--a','#7c83ff'),a2:g('--a2','#a6abff')};
}
// One cover, or an honest stand-in. A remote image that refuses cross-origin use
// would silently poison the whole canvas, so anything that does not load cleanly
// becomes a tile instead and the card still saves.
function cardImage(src){
  return new Promise(res=>{
    if(!src)return res(null);
    const im=new Image();
    if(!/^data:/i.test(src))im.crossOrigin='anonymous';
    im.onload=()=>res(im); im.onerror=()=>res(null);
    im.src=src;
    setTimeout(()=>res(null),4000);
  });
}
function roundRect(c,x,y,w,h,r){c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();}
async function drawShareCard(){
  const cv=document.createElement('canvas'); cv.width=CARD_W; cv.height=CARD_H;
  const c=cv.getContext('2d'); const K=cardInk(), F=cardFonts();
  c.fillStyle=K.bg; c.fillRect(0,0,CARD_W,CARD_H);
  // the app's own corner wash, at the app's own strength -- not a new gradient
  // invented for the card
  const wash=c.createRadialGradient(CARD_W*0.12,0,0,CARD_W*0.12,0,CARD_W*0.9);
  wash.addColorStop(0,K.a); wash.addColorStop(1,'transparent');
  c.globalAlpha=0.05; c.fillStyle=wash; c.fillRect(0,0,CARD_W,CARD_H); c.globalAlpha=1;

  const PAD=72;
  // Whose it is, when the app knows. "That's my watchlist" is the whole point of
  // the thing, and a card with nobody's name on it is a poster for the app.
  const who=(typeof myFriendName==='function'&&myFriendName()||'').trim();
  c.fillStyle=K.t3; c.font=`600 26px ${F.body}`; c.letterSpacing='3px';
  c.fillText((who?who.toUpperCase()+'\u2019S ':'')+'WATCHLIST', PAD, PAD+26);
  c.letterSpacing='0px';

  const T=libraryTotals(anime);
  const counts={watching:0,plan:0,finished:0,dropped:0};
  anime.forEach(a=>{if(counts[a.status]!==undefined)counts[a.status]++;});
  const lead=T.hrs||0;
  c.fillStyle=K.t1; c.font=`800 150px ${F.disp}`;
  c.fillText(String(lead.toLocaleString()), PAD, PAD+210);
  const lw=c.measureText(String(lead.toLocaleString())).width;
  c.fillStyle=K.a2; c.font=`700 46px ${F.disp}`;
  c.fillText('hours', PAD+lw+22, PAD+210);
  c.fillStyle=K.t2; c.font=`400 32px ${F.body}`;
  c.fillText(T.days>=1?`${T.days} days of my life, give or take`:'watched so far', PAD, PAD+268);

  // Their covers: what they finished and what they are on, newest first. Two rows
  // of four, because the card has a fixed height and three rows of this size ran
  // the grid off the bottom of it -- the footer printed straight over the artwork.
  // Eight large covers also read better than twelve small ones at the size a feed
  // actually shows this.
  const COLS=4, GAP=18, GW=(CARD_W-PAD*2-GAP*(COLS-1))/COLS, GH=GW*1.42, GY=PAD+330;
  const pics=anime.filter(a=>a.img&&(a.status==='finished'||a.status==='watching'))
    .sort((x,y)=>(y.upd||0)-(x.upd||0)).slice(0,COLS*2);
  const imgs=await Promise.all(pics.map(a=>cardImage(safeImgRaw(a.img))));
  // Only ever as many tiles as there are covers: a grid padded out with empty
  // panels looks like something failed to load.
  const rows=pics.length?Math.ceil(pics.length/COLS):0;
  for(let i=0;i<pics.length;i++){
    const x=PAD+(i%COLS)*(GW+GAP), y=GY+Math.floor(i/COLS)*(GH+GAP);
    c.save(); roundRect(c,x,y,GW,GH,16); c.clip();
    const im=imgs[i];
    if(im){ const s=Math.max(GW/im.width,GH/im.height), dw=im.width*s, dh=im.height*s;
      c.drawImage(im,x+(GW-dw)/2,y+(GH-dh)/2,dw,dh); }
    else{ c.fillStyle=K.panel; c.fillRect(x,y,GW,GH); }
    c.restore();
    c.strokeStyle=K.line; c.lineWidth=1.5; roundRect(c,x,y,GW,GH,16); c.stroke();
  }

  // the four numbers, including the one most people would leave off
  const SY=rows?GY+rows*(GH+GAP)+34:GY+40;
  c.strokeStyle=K.line; c.lineWidth=1.5;
  c.beginPath(); c.moveTo(PAD,SY-28); c.lineTo(CARD_W-PAD,SY-28); c.stroke();
  const cols=[['Watching',counts.watching],['Finished',counts.finished],
              ['Dropped',counts.dropped],['Episodes',T.eps||0]];
  const CW=(CARD_W-PAD*2)/cols.length;
  cols.forEach(([label,n],i)=>{
    const x=PAD+i*CW;
    c.fillStyle=K.t1; c.font=`800 62px ${F.disp}`;
    c.fillText(Number(n).toLocaleString(), x, SY+56);
    c.fillStyle=K.t3; c.font=`600 25px ${F.body}`; c.letterSpacing='1.5px';
    c.fillText(String(label).toUpperCase(), x, SY+96); c.letterSpacing='0px';
  });
  c.fillStyle=K.t3; c.font=`400 26px ${F.body}`;
  c.fillText('theteknojunkie456.github.io/anime-list', PAD, CARD_H-PAD+8);
  return cv;
}
// safeImg wraps its result for CSS url(); the canvas needs the address itself.
function safeImgRaw(u){const s=safeImg(u);return String(s||'').replace(/^['"]|['"]$/g,'');}
let _cardBlob=null;
async function openShareCard(){
  if(!anime.length){toast('Add something first. The card is your list.');return;}
  const sheet=document.getElementById('shareSheet'), box=document.getElementById('shareBody');
  if(!box)return;
  const _t=document.querySelector('#shareSheet .sheet-title');
  if(_t)_t.innerHTML=`<i data-ic="share-2"></i> My list`;
  try{hydrateIcons(document.getElementById('shareSheet'));}catch(e){}
  box.innerHTML=`<p class="ai-desc">A picture of where you’re up to, yours to post anywhere.</p><div class="share-wait">${icon('loader')} Drawing it…</div>`;
  try{document.body.classList.add('share-open');}catch(e){}
  openSheet('shareSheet');
  let cv=null;
  try{ cv=await drawShareCard(); }catch(e){ cv=null; }
  if(!cv){ box.innerHTML='<p class="ai-desc">Couldn’t draw the card on this device.</p>'; return; }
  _cardBlob=await new Promise(r=>{try{cv.toBlob(b=>r(b),'image/png');}catch(e){r(null);}});
  const url=_cardBlob?URL.createObjectURL(_cardBlob):null;
  if(!url){ box.innerHTML='<p class="ai-desc">Couldn’t draw the card on this device.</p>'; return; }
  const canShare=!!(navigator.canShare&&navigator.canShare({files:[new File([_cardBlob],'watchlist.png',{type:'image/png'})]}));
  box.innerHTML=`<img class="share-img" src="${url}" alt="A card showing my list: hours watched, covers, and how many I’m watching, finished and dropped">
    <div class="share-row">
      ${canShare?`<button class="share-go" onclick="shareCardOut()">${icon('share-2')} Share</button>`:''}
      <button class="share-alt" onclick="saveCardImage()">${icon('upload')} Save image</button>
    </div>`;
  try{hydrateIcons(box);}catch(e){}
}
async function shareCardOut(){
  if(!_cardBlob)return;
  try{ await navigator.share({files:[new File([_cardBlob],'watchlist.png',{type:'image/png'})],
    title:'My WatchList'}); }catch(e){}
}
function saveCardImage(){
  if(!_cardBlob)return;
  const u=URL.createObjectURL(_cardBlob), a=document.createElement('a');
  a.href=u; a.download='watchlist.png'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(u),4000);
  toast('Saved');
}
function renderStats(){
  const body=document.getElementById('statsViewBody');if(!body)return;
  const counts={watching:0,plan:0,finished:0,dropped:0};
  anime.forEach(a=>{if(counts[a.status]!==undefined)counts[a.status]++;});
  const rated=anime.filter(a=>a.rating>0);
  const avg=rated.length?(rated.reduce((s,a)=>s+a.rating,0)/rated.length).toFixed(1):'—';
  const T=libraryTotals(anime), eps=T.eps, hrs=T.hrs;
  const total=anime.length;

  // ── the face of it ────────────────────────────────────────────────────────
  // Hours leads because it is the number that means something out loud. The
  // reader's own covers sit behind it; a library with no artwork yet just gets
  // the gradient rather than a row of grey rectangles.
  const lead=hrs?{v:hrs,u:'hours',sub:(T.days>=1?T.days+' days of your life, give or take':'watched so far')}
                :{v:T.chaps,u:'chapters',sub:'read so far'};
  const face='<div class="sv-face">'+svMosaic(anime)+'<div class="sv-face-in">'+
    '<div><span class="sv-big" data-to="'+lead.v+'">0</span><span class="sv-big-u">'+lead.u+'</span></div>'+
    '<div class="sv-big-sub">'+escH(lead.sub)+'</div>'+
    '<div class="sv-mini">'+
      '<div><b data-to="'+eps+'">0</b><span>Episodes</span></div>'+
      (T.chaps&&hrs?'<div><b data-to="'+T.chaps+'">0</b><span>Chapters</span></div>':'')+
      '<div><b data-to="'+counts.finished+'">0</b><span>Finished</span></div>'+
      '<div><b data-to="'+anime.filter(a=>a.fav).length+'">0</b><span>Favourites</span></div>'+
      (rated.length?'<div><b>'+avg+'</b><span>Avg rating</span></div>':'')+
    '</div></div></div>';

  // ── status: parts of a whole ──────────────────────────────────────────────
  const order=['watching','plan','finished','dropped'];
  const parts=order.map(k=>({key:k,n:counts[k],color:(STATUS_META[k]||{}).color||'var(--a)',
                             label:(STATUS_META[k]||{}).label||k}));
  const keys=parts.map(p=>'<div class="sv-keyrow" onclick="svDrill(\'st-'+p.key+'\',this)">'+
      '<i style="background:'+p.color+'"></i><b>'+escH(p.label)+'</b>'+
      '<em>'+(total?Math.round(p.n/total*100):0)+'%</em><u>'+p.n+'</u>'+
      '<span class="chev">'+icon('chevron-right')+'</span></div>').join('');
  const statusSec=total?'<div class="sv-sec"><div class="sv-h">Where everything stands</div>'+
    '<div class="sv-ring-wrap">'+svRing(parts,total)+'<div class="sv-key">'+keys+'</div></div>'+
    parts.map(p=>'<div class="sv-drill" id="drill-st-'+p.key+'">'+svChips(anime.filter(a=>a.status===p.key))+'</div>').join('')+
    '</div>':'';

  // ── the finish line ─────────────────────────────────────────
  // "Where everything stands" above says what fraction of the list is in each
  // state. This says the one thing the page never said: how much is LEFT. The
  // face of the page is hours already spent; this is the other end of the same
  // sentence, and the reason the thing is called a list.
  const F=finishLine(anime);
  const _rest=[F.eps?F.eps.toLocaleString()+' episode'+(F.eps===1?'':'s'):'',
               F.chs?F.chs.toLocaleString()+' chapter'+(F.chs===1?'':'s'):''].filter(Boolean);
  // The bar carries how far. The line under it carries what is left, and
  // nothing else — "40 of 80 finished" is the ring directly below this one
  // saying the same thing twice on one screen.
  const finSec=F.total?'<div class="sv-sec"><div class="sv-h">How far through the list you are</div>'+
    '<div class="sv-fin"><div class="pbar"><div class="pfill" style="width:'+F.pct+'%"></div></div>'+
    '<b data-to="'+F.pct+'">0</b><span>%</span></div>'+
    '<div class="sv-fin-sub">'+(_rest.length
      ? _rest.join(' and ')+' to go'+(F.hrs?', about '+F.hrs.toLocaleString()+' hours':'')
      : 'Nothing left on it — the whole list is done.')+
    '</div></div>':'';

  // ── ratings: a distribution ───────────────────────────────────────────────
  const RBANDS=[[1,2],[3,4],[5,6],[7,8],[9,10]];
  const rd=RBANDS.map(([lo,hi])=>({
    r:lo+'\u2013'+hi,
    items:anime.filter(a=>{const v=+a.rating||0;return v>=lo&&v<=hi&&v>0;})
  }));
  const maxR=Math.max(1,...rd.map(x=>x.items.length));
  const hist=rated.length?'<div class="sv-hist ramp">'+rd.map((x,i)=>
      '<div class="sv-col'+(x.items.length?'':' dim')+'" style="--t:'+(i/(RBANDS.length-1)).toFixed(3)+'" onclick="svDrill(\'r-'+x.r+'\',this)">'+
        '<div class="barbox"><div class="cn" style="bottom:'+Math.round(x.items.length/maxR*100)+'%">'+x.items.length+'</div>'+
        '<div class="bar" data-h="'+Math.round(x.items.length/maxR*100)+'"></div></div>'+
        '<div class="cl">'+x.r+'</div></div>').join('')+'</div>'+
    rd.map(x=>'<div class="sv-drill" id="drill-r-'+x.r+'">'+svChips(x.items)+'</div>').join('')
    :'<p class="ai-desc">Rate a few titles and the shape of your taste shows up here.</p>';
  const ratingSec='<div class="sv-sec"><div class="sv-h">How you rate'+
    (rated.length?' \u2014 '+avg+' average across '+rated.length:'')+'</div>'+hist+'</div>';

  // ── genres: a ranking, weighted ───────────────────────────────────────────
  // Keyed by the lowercased name so two spellings are one genre; the label shown
  // is the first spelling actually seen, rather than a guess at title case.
  const gc={},gLabel={};
  anime.forEach(a=>genresOf(a).forEach(g=>{const k=g.toLowerCase();
    if(!(k in gLabel))gLabel[k]=g; gc[k]=(gc[k]||0)+1;}));
  const topG=Object.entries(gc).sort((a,b)=>b[1]-a[1]).slice(0,12)
    .map(([k,n])=>[gLabel[k]||k,n]);
  // Rank alone is not a reason to crown something. If the top two are level,
  // calling one of them your genre is the chart inventing a result — so the
  // emphasis only appears when there is a real gap to report.
  const gLead=topG.length>1&&topG[0][1]>topG[1][1];
  const gTier=(n,i)=>i===0&&gLead?'t1':(i<3&&n>topG[Math.min(3,topG.length-1)][1])?'t2':'';
  const cloud=topG.length?'<div class="sv-cloud">'+topG.map(([g,n],i)=>
      '<span class="sv-tag '+gTier(n,i)+'" onclick="svDrill(\'g-'+i+'\',this)">'+
        schEsc(g)+'<s>'+n+'</s></span>').join('')+'</div>'+
    topG.map(([g,n],i)=>'<div class="sv-drill" id="drill-g-'+i+'">'+
      svChips(anime.filter(a=>hasGenre(a,g)))+'</div>').join('')
    :'<p class="ai-desc">Run Autofill on a few titles and your genres show up here.</p>';
  const genreSec='<div class="sv-sec"><div class="sv-h">What you actually go for</div>'+cloud+'</div>';

  // ── finished over time ────────────────────────────────────────────────────
  // Only once there is something to draw. finAt is stamped from the moment a
  // title is marked done, so this fills in going forward rather than guessing
  // backwards from an edit timestamp that means something else.
  const fin=anime.filter(a=>+a.finAt>0).sort((a,b)=>a.finAt-b.finAt);
  let timeSec='';
  if(fin.length>=3){
    const months=[],now=new Date();
    for(let i=11;i>=0;i--){const d=new Date(now.getFullYear(),now.getMonth()-i,1);months.push({d,n:0});}
    fin.forEach(a=>{const d=new Date(+a.finAt);
      const m=months.find(x=>x.d.getFullYear()===d.getFullYear()&&x.d.getMonth()===d.getMonth());
      if(m)m.n++;});
    const maxM=Math.max(1,...months.map(m=>m.n));
    timeSec='<div class="sv-sec"><div class="sv-h">Finished, month by month</div><div class="sv-hist">'+
      months.map(m=>'<div class="sv-col'+(m.n?'':' dim')+'">'+
        '<div class="barbox"><div class="cn" style="bottom:'+Math.round(m.n/maxM*100)+'%">'+(m.n||'')+'</div>'+
        '<div class="bar" data-h="'+Math.round(m.n/maxM*100)+'"></div></div>'+
        '<div class="cl">'+'JFMAMJJASOND'[m.d.getMonth()]+'</div></div>').join('')+'</div></div>';
  }

  // ── top rated ─────────────────────────────────────────────────────────────
  const topRated=[...rated].sort((a,b)=>b.rating-a.rating).slice(0,8);
  const topSec=topRated.length?'<div class="sv-sec"><div class="sv-h">Your best of</div>'+
    '<div class="sv-drill on">'+topRated.map(a=>'<span class="sv-chip">'+schEsc(a.title)+' '+icon('star','fill')+a.rating+'</span>').join('')+'</div></div>':'';

  body.innerHTML=face+finSec+statusSec+ratingSec+genreSec+timeSec+topSec+
    '<details class="sv-fold"><summary>'+icon('inbox')+' Device storage<b>Check</b></summary>'+storageBarHTML()+'</details>';

  // Sections arrive in order rather than all at once, which is the difference
  // between a page that loads and a page that opens.
  body.querySelectorAll('.sv-face,.sv-sec').forEach((el,i)=>{el.style.animationDelay=(60+i*70)+'ms';});
  body.querySelectorAll('[data-to]').forEach(el=>svCountUp(el,+el.getAttribute('data-to')));
  // Height is set after a frame so the transition has something to run from.
  requestAnimationFrame(()=>{try{body.querySelectorAll('.sv-col .bar[data-h]').forEach(b=>{b.style.height=b.getAttribute('data-h')+'%';});}catch(e){}});
  try{_fillStoreNote();}catch(e){}
  try{storageBarFill();}catch(e){}   // real quota lands a moment after the panel does
}
function renderStatsSheet(){
  const counts={watching:0,plan:0,finished:0,dropped:0};
  anime.forEach(a=>counts[a.status]!==undefined&&counts[a.status]++);
  const rated=anime.filter(a=>a.rating>0);
  const avg=rated.length?(rated.reduce((s,a)=>s+a.rating,0)/rated.length).toFixed(1):'—';
  const _T=libraryTotals(anime), epsWatched=_T.eps, hrs=_T.hrs;
  const max=Math.max(1,...Object.values(counts));
  const bar=(st)=>`<div class="stat-bar-row"><div class="lbl">${STATUS_META[st].icon} ${st==='plan'?'Plan':STATUS_META[st].label}</div>
    <div class="pbar"><div class="pfill" style="width:${Math.round(counts[st]/max*100)}%;background:${STATUS_META[st].color}"></div></div>
    <div class="n">${counts[st]}</div></div>`;
  document.getElementById('statsBody').innerHTML=`
    <div class="stat-grid">
      <div class="stat-card"><div class="stat-val">${anime.length}</div><div class="stat-lbl">Total titles</div></div>
      <div class="stat-card"><div class="stat-val">${counts.finished}</div><div class="stat-lbl">Finished</div></div>
      <div class="stat-card"><div class="stat-val">${epsWatched}</div><div class="stat-lbl">Episodes watched</div></div>
      <div class="stat-card"><div class="stat-val">${hrs?approx(hrs):'—'}</div><div class="stat-lbl">Hours watched</div></div>
      ${_T.chaps?`<div class="stat-card"><div class="stat-val">${_T.chaps}</div><div class="stat-lbl">Chapters read</div></div>`:''}
      <div class="stat-card"><div class="stat-val">${avg}<span class="stat-of">/10</span></div><div class="stat-lbl">Avg rating (${rated.length} rated)</div></div>
      <div class="stat-card"><div class="stat-val">${anime.filter(a=>a.fav).length}</div><div class="stat-lbl">Favorites</div></div>
    </div>
    <div class="dt-label" style="margin-top:16px">Breakdown</div>
    ${bar('watching')}${bar('plan')}${bar('finished')}${bar('dropped')}`;
}

// ─── AI ─────────────────────────────────────────────────────────────────────
function setAITab(t){
  // Suggest and Rank stay in v1 -- they are what For You runs on. Only the chat
  // goes, so a public build asked for it lands on Suggest instead of a blank tab.
  if(typeof V1_PUBLIC!=='undefined'&&V1_PUBLIC&&t==='chat')t='rec';
  curAITab=t;
  ['rec','chat','rank'].forEach(x=>{
    document.getElementById(`at-${x}`).classList.toggle('on',x===t);
    document.getElementById(`ap-${x}`).classList.toggle('on',x===t);
  });
  if(t==='chat')renderChatThread(false);
}
// What the AI is actually told about you.
//
// This used to be titles and nothing else — no genres, no scores, no progress,
// and reading folded in with watching as if they were the same taste. Every AI
// feature in the app is built on it, so asking for a personal recommendation
// meant asking a model to infer taste from a list of names.
//
// It was also unbounded: a 200-title list is thousands of tokens, which on a
// free key is a slow request, a truncated one, or a refusal.
function _aiLine(a){
  const bits=[];
  if(a.rating)bits.push('rated '+a.rating+'/5');
  if(a.fav)bits.push('favourite');
  if(a.aniScore)bits.push('community '+Math.round(a.aniScore)+'%');
  const g=genresOf(a).slice(0,3).join('/');
  if(g)bits.push(g);
  // Progress only where it says something — "3/12" is useful, "0/12" isn't.
  if(a.ep>0&&a.epTotal)bits.push(a.ep+'/'+a.epTotal);
  else if(a.ep>0)bits.push('at '+a.ep);
  return a.title+(bits.length?' ['+bits.join(', ')+']':'');
}
function listSummary(opts){
  const kind=(opts&&opts.kind)||null;          // 'watch' | 'read' | null = both
  const CAP=(opts&&opts.cap)||55;
  const pick=(k,st)=>anime.filter(a=>kindOf(a)===k&&a.status===st);
  // Rated and favourite titles say the most about taste, so they survive the
  // cap first; the rest fill whatever room is left, newest first.
  const rank=arr=>arr.slice().sort((x,y)=>
      ((y.fav?2:0)+(y.rating||0))-((x.fav?2:0)+(x.rating||0)) || (y.upd||0)-(x.upd||0));
  const section=(label,arr)=>{
    if(!arr.length)return '';
    const shown=rank(arr).slice(0,CAP);
    const extra=arr.length-shown.length;
    return `${label} (${arr.length}): `+shown.map(_aiLine).join('; ')
      +(extra>0?` … and ${extra} more`:'')+'\n';
  };
  let out='';
  if(kind!=='read'){
    out+='WATCHING LIST\n';
    out+=section('Finished',pick('watch','finished'));
    out+=section('Currently watching',pick('watch','watching'));
    out+=section('Plan to watch',pick('watch','plan'));
    out+=section('Dropped',pick('watch','dropped'));
  }
  const anyRead=anime.some(a=>kindOf(a)==='read');
  if(kind!=='watch'&&anyRead){
    // Kept separate on purpose: what someone reads and what they watch are
    // different appetites, and merging them produced recommendations that
    // matched neither.
    out+='\nREADING LIST (manga / manhwa / webtoons — recommend these separately)\n';
    out+=section('Finished',pick('read','finished'));
    out+=section('Currently reading',pick('read','watching'));
    out+=section('Plan to read',pick('read','plan'));
    out+=section('Dropped',pick('read','dropped'));
  }
  return out.trim()||'The list is empty.';
}
const NO_KEY='NO_KEY';
function getKey(){try{return localStorage.getItem('anthropic_key')||'';}catch{return'';}}
// Recognised key shapes, so we can tell "you pasted something that isn't a key"
// from a genuine save. gsk_ Groq · sk-or- OpenRouter · AIza Google · sk-ant- Claude.
function keyProvider(k){
  if(!k)return'';
  if(k.startsWith('gsk_'))return'Groq';
  if(k.startsWith('sk-or-'))return'OpenRouter';
  if(k.startsWith('AIza'))return'Google';
  if(k.startsWith('sk-ant-'))return'Claude';
  return null;   // present but unrecognised
}
function saveKey(){
  // strip spaces/newlines a copy-paste often drags in — the #1 silent failure
  const v=document.getElementById('apiKeyIn').value.replace(/\s+/g,'');
  if(!v){                                   // empty save = remove
    try{localStorage.removeItem('anthropic_key');}catch{}
    toast('Key removed');
    renderModelPicker();updateKeyBtn();
    return;
  }
  const prov=keyProvider(v);
  // The shape check exists to stop junk being saved silently. It only means
  // anything when WE choose the destination — with your own endpoint set, the
  // thing on the other end decides what a valid key looks like.
  if(prov===null&&!aiBaseURL()){
    toast("That doesn't look like a key — it should start with gsk_, sk-or-, AIza or sk-ant-");
    return;
  }
  try{localStorage.setItem('anthropic_key',v);}catch{}
  toast((prov||'Endpoint')+' key saved');   // name the provider so they know it registered
  renderModelPicker();updateKeyBtn();       // <- updateKeyBtn was missing: button stayed "Add AI Key"
}
