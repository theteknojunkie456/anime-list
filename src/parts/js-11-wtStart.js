// Finishing S1 and wanting S2 shouldn't mean going back to search and typing the
// name in. The franchise panel already knows exactly which season it is and has
// its id, artwork and episode count — but a row for something not on your list
// was inert: tickable, not openable. So tapping one now adds it and opens it, in
// the same gesture that already opens the seasons you do have. Nothing is typed
// and nothing is looked up twice.
//
// It goes on as Plan, not Watching: you haven't watched any of it yet, and the
// first episode you mark promotes it on its own.
// ─── THE WALKTHROUGH ────────────────────────────────────────────────────────
// Setting this app up used to be a phone call: open it in Safari, no not that
// browser, add it to your home screen, now send me a request, now turn on cloud
// backup, now save the key, now find Friends, now paste my code. Every one of
// those is a real control that already exists — the problem was never that they
// were missing, it was that nobody could find them in the right order.
//
// So this points at the real thing. Each step rings a live control, says what it
// is for in a sentence, and leaves it pressable. The two that matter — cloud
// backup and a friend — will not let you past until they are actually done,
// because those are the two people skip and then lose everything to.
const WT_STEPS=[
  {sel:'#searchIn',
   t:'This is everything you watch',
   b:'Anime and manga, what you finished, what you dropped, and where you left off. Search it from here.'},
  {sel:'#nav-add',
   t:'Add anything with +',
   b:'Type a name and it fills in the artwork, the episode count and how long the whole thing takes. You can paste a whole list in one go, too.'},
  {sel:'#nav-settings', open:()=>openSheet('backupSheet'),
   t:'Turn on cloud backup — do not skip this',
   b:'Your list lives on this device. Backup gives you a <b>key</b> that brings it back on any other one. Without it, clearing your browser loses the lot.',
   need:()=>{try{return !!syncCode();}catch(e){return false;}},
   needMsg:'Tap <b>Turn on backup</b> in the panel below. This step is the one thing you cannot skip.'},
  {sel:'#backupSheet .sheet-header', open:()=>openSheet('backupSheet'),
   t:'Save that key somewhere real',
   b:'Copy it into your Notes now. It is the only way back to your list, and nobody can recover it for you.'},
  // The tour taught the key and stopped there, which is how somebody ends up with
  // two devices each backing up alone: nothing ever told them the second device
  // has to be JOINED to the first, and the only visible route was typing twenty
  // characters into a button that said it would replace their list.
  {sel:'#pairAddBtn', open:()=>openSheet('backupSheet'),
   t:'Put your other devices on this list',
   b:'Press <b>Add a device</b> for eight characters, then type them into the same panel on your phone or laptop. The two lists are folded together \u2014 nothing is replaced, unless you turn on <b>Replace what is on this device</b> there, which drops that device\u2019s list and shows this one instead. A device you never join keeps backing up on its own, and nothing will tell you.'},
  {sel:'#hb-social', open:()=>openSheet('friendsSheet'),
   t:'Friends, and your own code',
   b:'Open <b>Your code &amp; adding friends</b>. Send someone your code, or paste theirs. Then you can recommend shows to each other and see what they thought.',
   need:()=>{try{return (friendsList()||[]).length>0||(friendsOut()||[]).length>0;}catch(e){return true;}},
   needMsg:'Add one friend, or send one request, and this step is done.'},
  {sel:'#nav-sources', open:()=>openSources(1),
   t:'Where you actually watch',
   b:'Pick the services you use and <b>Watch</b> opens straight to them. A friend can hand you their whole setup instead, if that is easier.'},
  {sel:'#notifyBell', open:()=>{try{openNotifySheet();}catch(e){}},
   t:'Know when an episode lands',
   b:'Only the shows you follow. On iPhone this needs the app on your Home Screen first.'},
  {sel:'#hb-look',
   t:'Make it yours',
   b:'Themes, density, artwork size. None of it changes your list; it is all just how it looks.'},
  {sel:'#nav-home',
   t:'That is the whole thing',
   b:'Everything you skipped is waiting in Settings, and you can run this again from there any time.'},
];
let _wtI=-1,_wtPoll=0,_wtOn=false;
function wtStart(){
  if(!WT_STEPS.length)return;
  // It is nearly always started FROM somewhere — Settings, or the last card of
  // the intro — and whatever that was is still sitting over the app. Step one
  // points at the search bar, so leaving a sheet open means ringing something
  // nobody can see and dimming a panel that is not part of the tour.
  try{closeAll();}catch(e){}
  _wtOn=true;
  const el=document.getElementById('wt'); if(el)el.classList.add('on');
  try{['resize','scroll'].forEach(t=>window.addEventListener(t,wtPlace,{passive:true}));}catch(e){}
  wtGo(0);
}
function wtEnd(skipped){
  _wtOn=false;
  clearInterval(_wtPoll);_wtPoll=0;
  const el=document.getElementById('wt'); if(el)el.classList.remove('on');
  try{['resize','scroll'].forEach(t=>window.removeEventListener(t,wtPlace));}catch(e){}
  try{localStorage.setItem('wt_done_'+LSKEY,skipped?'skipped':'1');}catch(e){}
  try{closeAll();}catch(e){}
  if(!skipped)toast('That is it. Everything else is in Settings');
}
function wtGo(i){
  if(i<0||i>=WT_STEPS.length){wtEnd(false);return;}
  _wtI=i;
  const st=WT_STEPS[i];
  // Some steps live inside a sheet, so the sheet has to be open before there is
  // anything to point at — and the ones that DON'T have to close whatever the
  // previous step opened, or going Back from a sheet step leaves that sheet
  // covering the control the earlier step is pointing at.
  try{ if(st.open)st.open(); else closeAll(); }catch(e){}
  const set=(id,v)=>{const e=document.getElementById(id); if(e)e.innerHTML=v;};
  set('wtStep','Step '+(i+1)+' of '+WT_STEPS.length);
  // The app measures progress everywhere else with a rule filled to how far
  // through you are — shelf heads, cards, the lot. The tour stated it as a
  // sentence and drew nothing, which is the one place the idea would be felt
  // rather than read: ten steps is long enough to wonder how much is left.
  try{const f=document.getElementById('wtFill');
    if(f)f.style.transform='scaleX('+((i+1)/WT_STEPS.length).toFixed(3)+')';}catch(e){}
  set('wtT',st.t);
  set('wtB',st.b);
  const back=document.getElementById('wtBack'); if(back)back.style.visibility=i?'':'hidden';
  const next=document.getElementById('wtNext'); if(next)next.textContent=(i===WT_STEPS.length-1)?'Done':'Next';
  // Give a sheet a beat to lay out before measuring what to ring.
  setTimeout(wtPlace,st.open?260:0);
  wtCheckNeed();
  clearInterval(_wtPoll);
  if(st.need)_wtPoll=setInterval(wtCheckNeed,600);   // it becomes done while they work, not when they press
}
function wtCheckNeed(){
  const st=WT_STEPS[_wtI]; if(!st)return;
  const box=document.getElementById('wtNeed'), next=document.getElementById('wtNext');
  let ok=true;
  try{ ok=st.need?!!st.need():true; }catch(e){ ok=true; }
  if(box){ box.hidden=!(st.need&&!ok); if(st.need&&!ok)box.innerHTML=st.needMsg||'Finish this step to carry on.'; }
  if(next)next.disabled=!!(st.need&&!ok);
}
function wtNext(){ wtGo(_wtI+1); }
function wtBack(){ wtGo(_wtI-1); }
// Ring the target and put the card where it does not cover it.
function wtPlace(){
  if(!_wtOn)return;
  const st=WT_STEPS[_wtI]; if(!st)return;
  const hole=document.getElementById('wtHole'), card=document.getElementById('wtCard');
  if(!hole||!card)return;
  let el=null; try{ el=typeof st.sel==='function'?st.sel():document.querySelector(st.sel); }catch(e){}
  const pad=8;
  if(!el||!el.getClientRects().length){
    // Nothing to point at — the step still reads, centred, rather than ringing
    // the top-left corner of the screen like something has gone wrong.
    hole.style.opacity='0';
    card.style.left=Math.round((innerWidth-card.offsetWidth)/2)+'px';
    card.style.top=Math.round((innerHeight-card.offsetHeight)/2)+'px';
    return;
  }
  hole.style.opacity='1';
  const r=el.getBoundingClientRect();
  hole.style.left=(r.left-pad)+'px';
  hole.style.top=(r.top-pad)+'px';
  hole.style.width=(r.width+pad*2)+'px';
  hole.style.height=(r.height+pad*2)+'px';
  const cw=card.offsetWidth||320, ch=card.offsetHeight||160, gap=14;
  let top,left;
  // A target that fills most of the screen — a whole sheet — has no "beside" to
  // sit in, and centring on it drops the card straight over the control being
  // pointed at. It goes to the bottom edge instead, where a sheet's own actions
  // are not.
  if(r.height>innerHeight*0.55){
    top=innerHeight-ch-14;
    left=(innerWidth-cw)/2;
  }else{
    top=r.bottom+gap;
    if(top+ch>innerHeight-10)top=r.top-gap-ch;      // no room below → go above
    if(top<10)top=Math.min(innerHeight-ch-10,Math.max(10,r.bottom+gap));
    left=r.left+r.width/2-cw/2;
  }
  left=Math.max(10,Math.min(innerWidth-cw-10,left));
  top=Math.max(10,Math.min(innerHeight-ch-10,top));
  // Those two clamps keep the card on screen, and can put it straight back on
  // top of the thing it is pointing at — which is what happens to a control near
  // the bottom of a tall sheet: no room below, not enough above, clamped back
  // over the ring. A step that hides its own target is worse than one placed
  // awkwardly, so if it still overlaps, take the bigger of the two free bands
  // and sit at that edge.
  const overlaps=(t)=>!(t+ch<=r.top-pad||t>=r.bottom+pad);
  if(overlaps(top)){
    const above=r.top-pad-10, below=innerHeight-(r.bottom+pad)-10;
    top=(above>=below)?Math.max(10,r.top-pad-ch-4):Math.min(innerHeight-ch-10,r.bottom+pad+4);
  }
  card.style.left=Math.round(left)+'px';
  card.style.top=Math.round(top)+'px';
}
// Where the pane starts: the top of the search bar, measured rather than assumed,
// so the logo above it stays crisp at every width and on every device.
function placeRetroPx(){
  try{
    const el=document.getElementById('searchIn')||document.querySelector('.topbar');
    if(!el)return;
    const r=el.getBoundingClientRect();
    if(r.height)document.documentElement.style.setProperty('--rpx-top',Math.max(0,Math.round(r.top-6))+'px');
  }catch(e){}
}
try{
  window.addEventListener('resize',placeRetroPx,{passive:true});
  window.addEventListener('orientationchange',placeRetroPx,{passive:true});
  setTimeout(placeRetroPx,300);
}catch(e){}
function wtSeen(){try{return !!localStorage.getItem('wt_done_'+LSKEY);}catch(e){return false;}}

// ─── ALL SEASONS, FROM ANYWHERE ─────────────────────────────────────────────
// The franchise list lived only at the bottom of one card, which is no use when
// what you want to know is "have I seen season 1 yet" while looking at season 2.
// Hold any card and it comes to you: every season, OVA and film of that show,
// each carrying what you did with it, and tapping one takes you straight there —
// adding it first if it isn't on your list.
let _sdList=[],_sdFor='',_sdTitle='';
function openSeasonsDrawer(id){
  const a=anime.find(x=>x.id===id); if(!a){toast('That one is gone');return;}
  try{closeBulkMenu();}catch(e){}
  _sdFor=id; _sdTitle=a.title||''; _sdList=[];
  const d=document.getElementById('seasonDrawer'); if(!d)return;
  d.classList.add('on');
  // Walking relations from an id we are not sure about produces a confident list
  // of the wrong show's seasons. Better to say the link is the problem.
  if(a.idWeak){
    const box=document.getElementById('sdBody');
    const t=document.getElementById('sdTitle'); if(t)t.textContent=a.title||'All seasons';
    if(box)box.innerHTML=`<p class="ai-desc">The seasons here would be another show\u2019s \u2014 this title isn\u2019t matched yet. Fix the match from its page and this will fill in.</p>`;
    return;
  }
  renderSeasonsDrawer(true);
  fetchFranchise(a,partial=>{
    // AniList answers first; show it while the second source is still walking.
    if(_sdFor!==id)return;
    const shown=partial.filter(x=>SEASON_FMT.has(x.format)||EXTRA_FMT.has(x.format))
      .sort((x,y)=>(x.year||9999)-(y.year||9999)||(x.month||0)-(y.month||0));
    if(shown.length){_sdList=shown;renderSeasonsDrawer(false);}
  }).then(list=>{
    if(_sdFor!==id)return;                       // opened something else meanwhile
    _sdList=Array.isArray(list)?list:[];
    renderSeasonsDrawer(false);
  }).catch(()=>{ if(_sdFor===id){_sdList=[];renderSeasonsDrawer(false);} });
}
function closeSeasonsDrawer(){
  const d=document.getElementById('seasonDrawer'); if(d)d.classList.remove('on');
  _sdFor='';_sdList=[];
}
function renderSeasonsDrawer(loading){
  const box=document.getElementById('sdBody'); if(!box)return;
  const t=document.getElementById('sdTitle');
  if(t)t.textContent=_sdTitle||'All seasons';
  if(loading){box.innerHTML=`<p class="ai-desc">${icon('loader')} Looking up every season, film and special\u2026</p>`;return;}
  if(!_sdList.length){
    box.innerHTML=`<p class="ai-desc">Nothing else found for this one. Either it stands alone, or it never matched a database. Fix titles will sort that out.</p>`;
    return;
  }
  const rows=_sdList.map((sn,i)=>{
    const mine=franchiseMine(sn);
    const cur=mine&&mine.id===_sdFor;
    const kind=fmtLabel(sn);
    let cls='none',label='Not on your list';
    if(mine){
      const st=STATUS_META[mine.status];
      cls=mine.status; label=(st?st.label:mine.status)+(mine.epTotal?` \u00b7 ${mine.ep||0}/${mine.epTotal}`:'');
    } else if(sn.status==='NOT_YET_RELEASED'){ cls='soon'; label='Not out yet'; }
    const img=sn.img||(mine&&mine.img)||'';
    return `<button class="sd-row${cur?' cur':''}" onclick="sdOpen(${i})">
      ${img?`<img class="sd-art" src="${escH(img)}" alt="" loading="lazy">`
           :`<span class="sd-art ph">${escH((String(sn.title||'?').trim()[0]||'?').toUpperCase())}</span>`}
      <span class="sd-main">
        <span class="sd-t">${schEsc(sn.title||'?')}</span>
        <span class="sd-meta">${kind?`<span class="sd-kind">${escH(kind)}</span>`:''}<span class="sd-st ${cls}">${schEsc(label)}</span>${sn.year?`<span class="sd-yr">${sn.year}</span>`:''}</span>
      </span>
      ${cur?'<span class="sd-here">Here</span>':icon('chevron-right')}
    </button>`;
  }).join('');
  box.innerHTML=`<p class="ai-desc" style="margin-bottom:8px">In order. What you've done with each is on the row. Tap one to go to it.</p>${rows}`;
  try{hydrateIcons(box);}catch(e){}
}
function sdOpen(i){
  const sn=_sdList[i]; if(!sn)return;
  const mine=franchiseMine(sn);
  if(mine){closeSeasonsDrawer();closeAll();openDetail(mine.id);return;}
  const it=seasonToItem(sn,'plan');
  anime.unshift(it);
  try{save();render();}catch(e){}
  try{setTimeout(fetchCovers,300);}catch(e){}
  closeSeasonsDrawer();closeAll();openDetail(it.id);
  toast('Added '+(it.title.length>34?it.title.slice(0,34)+'\u2026':it.title));
}
function openSeason(idx){
  const s=(curFranchise||[])[idx];if(!s)return;
  const mine=franchiseMine(s);
  if(mine){openDetail(mine.id);return;}
  const it=seasonToItem(s,'plan');
  anime.unshift(it);
  try{save();render();}catch(e){}
  try{setTimeout(fetchCovers,300);}catch(e){}
  openDetail(it.id);
  toast('Added '+(it.title.length>34?it.title.slice(0,34)+'\u2026':it.title));
}
function toggleSeasonSeen(idx){
  const s=(curFranchise||[])[idx];if(!s)return;
  const mine=franchiseMine(s);
  if(mine){
    if(mine.status==='finished'){mine.status='plan';mine.ep=0;}
    else{mine.status='finished';mine.finAt=mine.finAt||Date.now();if(mine.epTotal)mine.ep=mine.epTotal;}
    touch(mine);alPushItem&&alPushItem(mine);
  }else anime.unshift(seasonToItem(s,'finished'));
  save();renderDetail();render();
  setTimeout(fetchCovers,300);
}
function markFranchiseSeen(){
  const seasons=(curFranchise||[]).filter(s=>!isExtra(s));if(!seasons.length)return;
  seasons.forEach(s=>{
    const mine=franchiseMine(s);
    if(mine){if(mine.status!=='finished'){mine.status='finished';mine.finAt=Date.now();if(mine.epTotal)mine.ep=mine.epTotal;touch(mine);alPushItem&&alPushItem(mine);}}
    else anime.unshift(seasonToItem(s,'finished'));
  });
  save();renderDetail();render();
  toast(`Marked ${seasons.length} season${seasons.length!==1?'s':''} as watched`);
  setTimeout(fetchCovers,300);
}
function setDetailStatus(s){
  const a=anime.find(x=>x.id===detailId);if(!a)return;
  const was=a.status;
  {
    const id=a.id, wasEp=a.ep, wasFin=a.finAt;
    if(was!==s)pushUndo('status change',
      ()=>{ const x=anime.find(y=>y.id===id);if(!x)return;
            x.status=was;x.ep=wasEp;
            if(wasFin===undefined)delete x.finAt;else x.finAt=wasFin;
            touch(x); },
      ()=>{ const x=anime.find(y=>y.id===id);if(!x)return;
            x.status=s;
            if(s==='finished'){if(x.epTotal)x.ep=x.epTotal;x.finAt=Date.now();}else delete x.finAt;
            touch(x); });
  }
  a.status=s;
  // The occasion, and only when it IS one: finishing something you had not
  // finished. Pressing Done on something already done is not an achievement, and
  // celebrating it would make the celebration meaningless the second time anybody
  // saw it. `was` is already computed here for exactly this kind of question.
  try{tap(s==='finished'&&was!=='finished'?'done':'tap');}catch(e){}
  // The moment itself, recorded. Stats used to have no sense of time at all,
  // because the only date on an item is `upd` — which is overwritten by any edit
  // and so says nothing about when anything was finished. This fills in from
  // here forward rather than guessing backwards from the wrong field.
  if(s==='finished'&&was!=='finished'){a.finAt=Date.now();try{finishStamp();}catch(e){}}
  if(s!=='finished')delete a.finAt;   // un-finishing it un-finishes the date too
  if(s==='finished'&&a.epTotal)a.ep=a.epTotal;
  touch(a);save();renderDetail();render();alPushItem(a);
  if(s==='finished'&&was!=='finished')offerNextSeason(a);
}
// One Piece is on episode 1175. Asking for one tap per episode is not a counter,
// it is a punishment — so holding either button runs it.
//
// Two speeds and one commit. While your finger is down only the number on screen
// changes; the save, the re-render, the AniList push and the "finished!" toast
// all happen ONCE when you let go. Doing that work per tick is what made an
// earlier version of this stutter and fire a toast forty times.
let _epHold=null,_epCapToldFor='';
// How far the counter is allowed to go. A show still airing has a total that has
// not happened yet: The Ogre's Bride says 12 episodes, but episode 8 airs on
// Saturday — so seven exist and the counter should stop at seven. `airEp` is the
// NEXT episode to air, which makes the one before it the last one out.
//
// Anything not currently airing keeps its total, and a show with no airing data
// is left unbounded rather than wrongly pinned — guessing low would stop somebody
// logging episodes they have genuinely watched.
function epCeiling(a){
  const total=(a&&a.epTotal)||0;
  let aired=-1;                       // -1 = we have no idea, which is not the same as none
  try{
    const air=airingInfo(a);
    // `out:true` means that episode has just landed, so it counts; otherwise the
    // next one is still ahead and the last one out is the one before it.
    if(air&&air.ep>0)aired=air.out?air.ep:air.ep-1;
  }catch(e){}
  // Episode 1 airs on Thursday: nothing exists yet, so the counter is pinned at
  // zero rather than letting you claim twelve episodes of a show that has not
  // started. This is the case `aired > 0` used to fall through — it read "no
  // information" and handed back the full total, which is the opposite answer.
  if(aired>=0)return total?Math.min(total,aired):aired;
  return total||999999;               // genuinely unknown → don't pin it
}
// Airing data exists and says nothing has come out yet.
function notOutYet(a){ try{ return epCeiling(a)===0 && !!(a&&a.epTotal); }catch(e){ return false; } }
function epStepOnce(a,d){
  const max=epCeiling(a);
  const next=Math.max(0,Math.min(max,(a.ep||0)+d));
  if(next===(a.ep||0)){                             // at an end — nothing to do
    // Stopping short of the total needs a reason, or it reads as a broken button.
    if(d>0&&a.epTotal&&(a.ep||0)<a.epTotal&&_epCapToldFor!==a.id){
      _epCapToldFor=a.id;
      try{const air=airingInfo(a);
        toast(air&&air.when?`Ep ${(a.ep||0)+1} airs ${air.when}`:'That\u2019s everything out so far',3200);}catch(e){}
    }
    return false;
  }
  a.ep=next;
  const el=document.querySelector('.prog-num');
  if(el){
    el.innerHTML=`${a.ep||0}${a.epTotal?` <span>/ ${a.epTotal}</span>`:''}`;
    // The most frequent action in the app was a silent text swap. A short nudge
    // in the direction you pressed says the tap landed — retriggered rather than
    // queued, so holding the button runs the counter instead of stacking 40
    // animations on top of each other.
    try{
      el.classList.remove('tick-up','tick-dn');
      void el.offsetWidth;
      el.classList.add(d>0?'tick-up':'tick-dn');
    }catch(e){}
  }
  // The waterline on the poster follows along instead of jumping when you let go.
  // It already carries a height transition, so this only has to set the number.
  try{
    const lvl=document.querySelector('.dt-level');
    if(lvl&&a.epTotal){
      const pw=Math.max(0,Math.min(1,(a.ep||0)/a.epTotal));
      lvl.style.height=(pw*100).toFixed(1)+'%';
      lvl.classList.toggle('full',pw>=1);
    }
  }catch(e){}
  return true;
}
function epHoldStart(d,ev){
  try{ev&&ev.preventDefault&&ev.preventDefault();}catch(e){}
  const a=anime.find(x=>x.id===detailId); if(!a)return;
  if(_epHold)clearTimeout(_epHold.t);
  _epHold={d,t:0,n:0,from:(a.ep||0)}; _epCapToldFor='';
  epStepOnce(a,d);                                   // a tap is still exactly one episode
  // The run only begins if the finger is still down after a beat, so a normal
  // tap never accelerates into a second one.
  _epHold.t=setTimeout(function run(){
    const cur=anime.find(x=>x.id===detailId);
    if(!cur||!_epHold)return;
    if(!epStepOnce(cur,_epHold.d))return;            // hit 0 or the total: stop
    _epHold.n++;
    const n=_epHold.n;
    _epHold.t=setTimeout(run, n<8?110 : n<20?60 : n<50?34 : 20);
  },430);
}
function epHoldEnd(){
  if(!_epHold)return;
  clearTimeout(_epHold.t);
  const from=_epHold.from; _epHold=null;
  const a=anime.find(x=>x.id===detailId); if(!a)return;
  if((a.ep||0)===from)return;                        // never moved: nothing to write
  commitEp(a);
}
function commitEp(a){
  let _justFinished=false;
  if(a.epTotal&&a.ep===a.epTotal&&a.status!=='finished'){a.status='finished';a.finAt=Date.now();toast('Marked as finished!');_justFinished=true;}
  else if(a.ep>0&&a.status==='plan'){a.status='watching';}
  touch(a);save();renderDetail();render();alPushItem(a);
  // Finishing something is the payoff of the whole app and nothing happened. One
  // sweep of light up the poster, in the direction the waterline has been rising
  // the whole time you were watching — the metaphor the card already uses, played
  // once. Nothing bursts, nothing turns gold.
  if(_justFinished)try{
    const w=document.querySelector('.dt-cover-wrap');
    if(w){
      w.classList.remove('just-done'); void w.offsetWidth; w.classList.add('just-done');
      setTimeout(()=>{try{w.classList.remove('just-done');}catch(e){}},1100);
    }
  }catch(e){}
  if(_justFinished)offerNextSeason(a);
}
try{['pointerup','pointercancel'].forEach(t=>window.addEventListener(t,epHoldEnd,{passive:true}));}catch(e){}
// Kept for every other caller, and for anyone driving the app by keyboard.
function bumpEp(d){
  // The most-repeated gesture in the app, so it is the one worth feeling.
  try{tap('tick');const el=document.querySelector('.dt-count-n,.dt-epnum');if(el){el.classList.remove('ep-bumped');void el.offsetWidth;el.classList.add('ep-bumped');}}catch(e){}
  const a=anime.find(x=>x.id===detailId);if(!a)return;
  // Before the step, not after: commitEp() runs on an item already changed.
  const id=a.id, wasEp=a.ep, wasStatus=a.status, wasFin=a.finAt;
  if(!epStepOnce(a,d))return;
  const nowEp=a.ep;
  pushUndo('episode change',
    ()=>{ const x=anime.find(y=>y.id===id);if(!x)return;
          x.ep=wasEp;x.status=wasStatus;
          if(wasFin===undefined)delete x.finAt;else x.finAt=wasFin;
          touch(x); },
    ()=>{ const x=anime.find(y=>y.id===id);if(!x)return; x.ep=nowEp; touch(x); });
  commitEp(a);
}
// The five-star value it came from, so the note can name it rather than saying
// "some old rating".
// 8, not 8.0 — and 8.5 when it is one. A trailing zero on a rating reads as
// precision nobody claimed.
function fmtRate(v){const n=snapRate(v);return Number.isInteger(n)?String(n):n.toFixed(1);}
// One tenth, clamped — and a whole number wins from within a tenth either side,
// so the round values a person actually reaches for are the easy ones to hit.
function snapRate(v){
  let n=Math.max(0,Math.min(10,Math.round((+v||0)*10)/10));
  const near=Math.round(n);
  if(Math.abs(n-near)<=0.1)n=near;
  return n;
}
// Dragging only repaints the number; the value is written when the finger lifts.
function rateSlide(v){
  const el=document.getElementById('rateVal');if(!el)return;
  const on=+v>0;
  el.textContent=on?fmtRate(v):'\u2014';
  el.classList.toggle('none',!on);
}
function starWas(a){const v=Math.round((a&&a.rating||0)/2);return v?('\u2605'+v):'a star rating';}
function setRating(n){
  const a=anime.find(x=>x.id===detailId);if(!a)return;
  // Clamped and snapped exactly like the control, so a value arriving from
  // anywhere else cannot sit between two stops the slider cannot return to.
  const _wasR=a.rating||0;
  a.rating=snapRate(n);
  // The whole numbers are detents, so they should feel like it — that is the
  // entire reason for making them detents rather than just rounding.
  if(a.rating!==_wasR)tap(Number.isInteger(a.rating)?'tap':'tick');
  a.r10=1;                                // out of ten, by definition
  delete a.r10from5;                      // they have said what it is; stop asking
  touch(a);save();renderDetail();render();alPushItem(a);
}
function toggleFav(){
  const a=anime.find(x=>x.id===detailId);if(!a)return;
  a.fav=!a.fav;touch(a);save();renderDetail();render();
}

// ─── SHEETS ────────────────────────────────────────────────────────────────
// Sources sits in the tab bar AND in Settings, so Back has two right answers.
// Hard-wiring it to Settings meant tapping Sources from the bar dropped you
// into a panel you were never in — a back button that walks you forward.
let _srcFromNav=false;
function openSources(fromNav){_srcFromNav=!!fromNav;openSheet('sourceSheet');}
function sourceBack(){ if(_srcFromNav){_srcFromNav=false;closeAll();} else openSheet('settingsSheet'); }
// A sheet that has slid out of view is still in the page, and Tab and VoiceOver walk straight into
// it: 117 controls sat between the header and the first poster. Closed sheets are made inert once the
// slide-out has finished, and any sheet that gains `on` is live again the moment it does.
(function(){
  try{
    const sheets=document.querySelectorAll('.sheet');
    const park=sh=>{if(!sh.classList.contains('on'))sh.inert=true;};
    sheets.forEach(sh=>{sh.inert=true;});
    const mo=new MutationObserver(ms=>ms.forEach(m=>{
      const sh=m.target;clearTimeout(sh._park);
      if(sh.classList.contains('on'))sh.inert=false;
      else sh._park=setTimeout(()=>park(sh),500);
    }));
    sheets.forEach(sh=>mo.observe(sh,{attributes:true,attributeFilter:['class']}));
  }catch(e){}
})();
function openSheet(id){
  // Watch parties live only in the official app. On the public web build there's
  // no way in — the entry buttons are hidden (body.no-party) and this is the backstop.
  /* party sheet works on web now — browser can join + watch a broadcast */
  // The v1 backstop: these three are the front doors of features the public
  // build does not ship, so they do not open however they were reached.
  // The public build CAN open the source sheets now. It could not, which made the
  // "Add a site" button on an empty Watch sheet lead nowhere -- and adding your own
  // site is the whole of watching since the built-in list went. Parties stay shut:
  // that is the official app's, and that part of the split has not changed.
  closeAll();
  // AFTER closeAll, never before: closeAll clears the two-pane state, so setting
  // it in openDetail() meant openSheet immediately undid it. The class belongs
  // where the sheet is actually shown.
  try{document.documentElement.classList.toggle('two-pane',id==='detailSheet'&&twoPaneOK());}catch(e){}
  document.getElementById('overlay').classList.add('on');
  document.getElementById(id).classList.add('on');
  try{document.getElementById(id).inert=false;}catch(e){}
  try{sheetFocusGuard(id,true);}catch(e){}
  if(id==='statsSheet')renderStatsSheet();
  if(id==='settingsSheet')renderSettings();
  if(id==='backupSheet')renderSyncUI();
  if(id==='securitySheet')renderLockUI();
  if(id==='forYouSheet')renderForYou();
  if(id==='aiSheet'){renderModelPicker();updateKeyBtn();}
  if(id==='sourceSheet')renderSource();
  if(id==='importSheet'){const e=document.getElementById('aiCleanBtn');if(e)e.style.display=getKey()?'':'none';}
  if(id==='anilistSheet')renderAniList();
  if(id==='partySheet')renderParty();
  if(id==='watchSheet')renderWatch();
  if(id==='friendsSheet'){renderFriends();friendPresenceWatch(true);}
  if(id==='recPickSheet')renderRecPick();
  if(id==='recSendSheet')renderRecSend();
  // A sheet builds its own markup, so its pictures never passed through render()
  // and were never handed to the pixel pass — which is why a title's banner and
  // cover stayed sharp while every cover behind them was pixels.
  try{refreshPixels();}catch(e){}
  try{updatePartyPill();}catch{}
}
function closeAll(){
  try{setTimeout(refreshOnbTasks,60);}catch(e){}
  try{document.documentElement.classList.remove('two-pane');}catch(e){}
  try{sheetFocusGuard(null,false);}catch(e){}
  try{if(schedTickT){clearInterval(schedTickT);schedTickT=null;}}catch(e){}
  document.querySelectorAll('.sheet').forEach(s=>s.classList.remove('on'));
  try{document.body.classList.remove('share-open');}catch(e){}
  document.getElementById('overlay').classList.remove('on');
  try{updatePartyPill();}catch{}
}

// ─── ADD / EDIT ─────────────────────────────────────────────────────────────
let pendingImg='',pendingBg='',pendingBgAccent='',pendingAni=null;
function setCoverPreview(url){
  pendingImg=url||'';
  const img=document.getElementById('coverImg'),rm=document.getElementById('coverRemoveBtn');
  if(pendingImg){img.src=pendingImg;img.style.display='block';rm.style.display='inline-flex';}
  else{img.style.display='none';rm.style.display='none';}
}
function clearCover(){setCoverPreview('');}
// ── CUSTOM PER-TITLE BACKGROUND PHOTO ──
function setBgPreview(url){
  const img=document.getElementById('bgImgPreview'),rm=document.getElementById('bgRemoveBtn');
  if(!img||!rm)return;
  if(url){img.src=url;img.style.display='block';rm.style.display='inline-flex';}
  else{img.style.display='none';rm.style.display='none';}
}
function clearBg(){pendingBg='';pendingBgAccent='';setBgPreview('');}
// Nobody uploading a picture knows that a cover is displayed at 104x148 and a
// backdrop at roughly 16:9 — and they shouldn't have to. Left alone, the app
// stored whatever shape arrived and let object-fit crop it at display time, so a
// square photo lost its top and bottom on the card, a different amount of it on
// the wide rail, and a different amount again behind the detail sheet. Same
// picture, three crops, none of them chosen.
//
// So crop ONCE, here, to the shape it will actually be shown in: centre the
// source in the target ratio, take the largest rectangle that fits, and store
// that. Whatever anyone picks then looks deliberate everywhere it appears.
function cropToRatio(img,tw,th){
  const c=document.createElement('canvas');
  c.width=tw;c.height=th;
  const want=tw/th, have=img.width/img.height;
  // The dimension that overflows is the one we take less of.
  let sw=img.width, sh=img.height, sx=0, sy=0;
  if(have>want){sw=Math.round(img.height*want);sx=Math.round((img.width-sw)/2);}
  else{sh=Math.round(img.width/want);sy=Math.round((img.height-sh)/2);}
  const g=c.getContext('2d');
  g.imageSmoothingQuality='high';
  g.drawImage(img,sx,sy,sw,sh,0,0,tw,th);
  return c;
}
function bgFileChosen(inp){
  const f=inp.files&&inp.files[0];inp.value='';
  if(!f)return;
  // Checked before the work, not after: compressing a photo and then refusing to
  // keep it wastes the wait and tells you nothing you could have acted on.
  storeRoomFor(f.size).then(ok=>{ if(ok)bgFileChosen_go(f); });
}
function bgFileChosen_go(f){
  const img=new Image();
  img.onload=()=>{
    try{
      // compress+resize: max ~1280px long edge, JPEG q0.8 → data URL (raw photos would blow past localStorage / the 20MB sync cap)
      // NOT cropped to a ratio, deliberately. Measured, a backdrop is shown at
      // 1.47 on a phone billboard, 1.78 on the continue card, 2.60 on the phone
      // detail banner and 7.89 on a desktop one. There is no single crop that
      // serves that spread: cutting to 16:9 would throw away exactly the height
      // the wide surfaces then have to stretch for, leaving a sliver. Keep the
      // whole picture, cap the size, and let each surface take what it needs.
      const sc=Math.min(1600/img.width,1600/img.height,1);
      const c=document.createElement('canvas');
      c.width=Math.max(1,Math.round(img.width*sc));c.height=Math.max(1,Math.round(img.height*sc));
      const g=c.getContext('2d');g.imageSmoothingQuality='high';
      g.drawImage(img,0,0,c.width,c.height);
      URL.revokeObjectURL(img.src);
      const url=c.toDataURL('image/jpeg',0.8);
      if(Math.round(url.length*0.75)>2600000)toast('That photo is too large to back up. Try a smaller one.');
      // Telling someone the requirement is only half of it; the other half is
      // saying whether what they picked met it. A 700px-wide photo is fine on a
      // phone and visibly soft across a 1184px desktop banner, and there is no
      // way for them to know that from looking at it on the phone.
      else if(img.width<1200)toast(`Added. At ${img.width}px it will look soft on a big screen`);
      else if(img.width<img.height)toast('Added. Tall photos get cropped hard in the wide views');
      pendingBg=url;setBgPreview(url);
      dominantColor(url,hex=>{pendingBgAccent=hex||'';}); // derive accent from the uploaded image
      toast('Background added');
    }catch{toast('Could not process that image');}
  };
  img.onerror=()=>{URL.revokeObjectURL(img.src);toast('Could not read that image');};
  img.src=URL.createObjectURL(f);
}
function coverFileChosen(inp){
  const f=inp.files&&inp.files[0];inp.value='';
  if(!f)return;
  // Checked before the work, not after: compressing a photo and then refusing to
  // keep it wastes the wait and tells you nothing you could have acted on.
  storeRoomFor(f.size).then(ok=>{ if(ok)coverFileChosen_go(f); });
}
function coverFileChosen_go(f){
  const img=new Image();
  img.onload=()=>{
    // 2:3, and this one IS safe to bake in: measured, a poster is 0.703 on the
    // grid and 0.703 on a rail, on a phone and on a desktop alike. One shape
    // everywhere means cropping once here is strictly better than three
    // different object-fit crops later.
    const c=cropToRatio(img,480,680);
    URL.revokeObjectURL(img.src);
    setCoverPreview(c.toDataURL('image/jpeg',0.82));
    // The crop is silent by design, so the toast is the only place it can be
    // mentioned — and a source that was smaller than the target is the one case
    // where the result will actually look worse than the file they picked.
    if(img.width<480||img.height<680)toast(`Cover added. It may look soft: ${img.width}\u00d7${img.height}, under 480\u00d7680`);
    else toast('Cover added');
  };
  img.onerror=()=>{URL.revokeObjectURL(img.src);toast('Could not read that image');};
  img.src=URL.createObjectURL(f);
}
// Lands a stamp in the middle of the screen, once, and takes itself away.
// Nothing listens for it and nothing has to clean up after it.
function finishStamp(){
  try{
    if(window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches)return;
    const el=document.createElement('div');
    el.className='fin-stamp go';
    el.textContent='Done';
    document.body.appendChild(el);
    setTimeout(()=>{try{el.remove();}catch(e){}},1000);
  }catch(e){}
}
function setStatus(s){
  // This is the ADD FORM's status picker: it sets what a new entry will be, and
  // changes nothing on the list. Worth a press, not an occasion — the occasion
  // lives in setDetailStatus, which is the one that actually finishes a show.
  try{tap('tick');}catch(e){}
  curStatus=s;
  Object.keys(STATUS_META).forEach(x=>{
    const b=document.getElementById(`sp-${x}`);
    if(b)b.className=`spick${x===s?` on-${x}`:''}`;
  });
}
let curLive=false, pendingLive=null;   // the form is adding a film or live-action series; what the database said about it
function setKind(k){
  if(k==='screen')k='watch';   // retired: there is no Movies & TV choice
  curKind=(k==='read')?'read':'watch';
  curLive=(k==='screen');
  const w=document.getElementById('kf-watch'),r=document.getElementById('kf-read'),sc=document.getElementById('kf-screen');
  if(w)w.className=`kbtn${curKind==='watch'&&!curLive?' on':''}`;
  if(r)r.className=`kbtn${curKind==='read'?' on':''}`;
  if(sc)sc.className=`kbtn${curLive?' on':''}`;
  formKindLabels();
}
function formKindLabels(){
  const read=curKind==='read';
  const set=(id,txt)=>{const e=document.getElementById(id);if(e)e.textContent=txt;};
  set('lblEps',read?'Chapters':'Episodes');
  set('lblEp',read?'Read (ch #)':'Watched (ep #)');
  set('lblOrder',read?'Read Order (one step per line)':'Watch Order (one step per line)');
  set('kindHint',read?'Manhwa, webtoon, manga & light novels.':(curLive?'Movies and TV shows that are not anime.':'Anime series and films.'));
  const fEps=document.getElementById('fEps');if(fEps)fEps.placeholder=read?'e.g. 120 chapters':'e.g. 24 eps';
  const fEp=document.getElementById('fEp');if(fEp)fEp.placeholder='0';
  const fT=document.getElementById('fTitle');if(fT)fT.placeholder=curLive?'e.g. Severance':(read?'e.g. Solo Leveling':'e.g. Attack on Titan');
  const fOrder=document.getElementById('fOrder');if(fOrder)fOrder.placeholder=read?'Vol 1 — ch 1–10\nVol 2 — ch 11–20':'TV: Season 1 — 12 eps\nOVA: Side story — after S1\nTV: Season 2 — 12 eps';
  const btn=document.getElementById('autofillBtn');
  if(btn&&!btn.classList.contains('loading'))btn.innerHTML=curLive?'<span>'+icon('sparkles')+'</span> Autofill — poster, episodes, genre &amp; year':read?'<span>'+icon('sparkles')+'</span> Autofill — cover, chapters, genre &amp; status':'<span>'+icon('sparkles')+'</span> Autofill — cover, episodes, genre &amp; watch order';
}
// Carry the words across. openSheet_add clears the form and focuses the title
// field on a timer, so this lands just after and hands the same query straight
// to the database lookup — one tap from "no matches" to a filled-in card.
function addFromSearch(q,ep){
  openSheet_add();
  setTimeout(()=>{
    const t=document.getElementById('fTitle'); if(!t)return;
    t.value=String(q||'').trim();
    // Arriving from a link means we already know where they got to. Filling it in
    // is the difference between "add this" and "add this, and type the number in
    // again" -- and the autofill below only ever touches the episode COUNT.
    if(ep>0){ const e=document.getElementById('fEp'); if(e)e.value=String(ep); try{setStatus('watching');}catch(err){} }
    if(t.value)try{aiAutofill();}catch(e){}
  },380);
}
function openSheet_add(){
  editingId=null;pendingAni=null;pendingLive=null;
  try{const f=document.getElementById('addFastRow');if(f)f.style.display='';}catch(e){}
  document.getElementById('addSheetTitle').textContent='Add to list';
  document.getElementById('submitBtn').textContent='Add to list';
  ['fTitle','fEps','fEp','fTime','fGenre','fOrder','fNotes'].forEach(i=>document.getElementById(i).value='');
  setCoverPreview('');
  clearBg();
  setStatus('plan');
  setKind(viewKind); // default to whichever list (Watch/Read) is being viewed
  openSheet('addSheet');
  setTimeout(()=>{const t=document.getElementById('fTitle');if(t)try{t.focus({preventScroll:true});}catch{t.focus();}},360);
}
function editItem(id){
  const a=anime.find(x=>x.id===id);if(!a)return;
  editingId=id;
  try{const f=document.getElementById('addFastRow');if(f)f.style.display='none';}catch(e){}
  closeAll();
  document.getElementById('addSheetTitle').textContent='Edit entry';
  document.getElementById('submitBtn').textContent='Save changes';
  document.getElementById('fTitle').value=a.title;
  document.getElementById('fEps').value=a.eps||'';
  document.getElementById('fEp').value=a.ep||'';
  document.getElementById('fTime').value=a.time||'';
  document.getElementById('fGenre').value=a.genre||'';
  document.getElementById('fOrder').value=a.order?a.order.join('\n'):'';
  document.getElementById('fNotes').value=a.notes||'';
  setCoverPreview(a.img||'');
  pendingBg=a.bgImage||'';pendingBgAccent=a.bgAccent||'';setBgPreview(pendingBg);
  setStatus(a.status);
  pendingLive=null;
  setKind(secOf(a));
  setTimeout(()=>openSheet('addSheet'),60);
}
// Loose match: "Attack on Titan" / "attack on titan" / "Attack on Titan!" are the
// same show to a person, so they should be to us. Watch and Read lists are separate
// namespaces — the manga and the anime of the same name are legitimately both yours.
function normTitle(t){return (t||'').toLowerCase().replace(/[^a-z0-9]/g,'');}
function findDuplicate(title,kind,exceptId){
  const n=normTitle(title);if(!n)return null;
  return anime.find(a=>a.id!==exceptId&&kindOf(a)===kind&&normTitle(a.title)===n)||null;
}
// Does this typed title match a hentai/adult work on AniList? Searches the real top
// matches (NOT pre-filtered) and judges each with isAdultMedia — so it blocks on the
// isAdult flag OR a Hentai genre — then confirms the name matches so we don't
// false-positive a SFW namesake.
async function isAdultTitle(title,kind){
  try{
    const q=`query($s:String,$t:MediaType){Page(perPage:6){media(search:$s,type:$t,sort:SEARCH_MATCH){isAdult genres title{romaji english}}}}`;
    const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query:q,variables:{s:title,t:kind==='read'?'MANGA':'ANIME'}})});
    if(!r.ok)return false;
    const j=await r.json(),media=(j&&j.data&&j.data.Page&&j.data.Page.media)||[],nt=normTitle(title);
    return media.some(m=>isAdultMedia(m)&&[m.title.romaji,m.title.english].filter(Boolean).map(normTitle).some(x=>x&&(x===nt||x.includes(nt)||nt.includes(x))));
  }catch{return false;}
}
async function submitForm(){
  const title=document.getElementById('fTitle').value.trim();
  if(!title){toast('Enter a title first');return;}
  const dupe=findDuplicate(title,curKind,editingId);
  if(dupe){
    toast(`Already in your ${curKind==='read'?'reading':'watch'} list — opening it`);
    closeAll();setTimeout(()=>openDetail(dupe.id),260);
    return;
  }
  // Adult/hentai gate — hard block BEFORE the title is ever inserted, so it never
  // appears in the list. Only free-typed titles need it (autofill already excludes
  // adult). Worth the one AniList round-trip: correctness beats a few ms here.
  if(!editingId && !(pendingAni&&pendingAni.aniId) && await isAdultTitle(title,curKind)){
    toast('That title can’t be added. WatchList doesn’t allow adult content');return;
  }
  const orderRaw=document.getElementById('fOrder').value.trim();
  const epsStr=document.getElementById('fEps').value.trim();
  const epTotal=parseEpTotal(epsStr);
  let ep=Math.max(0,parseInt(document.getElementById('fEp').value)||0);
  if(epTotal&&ep>epTotal)ep=epTotal;
  const prev=editingId?anime.find(a=>a.id===editingId):null;
  const kindChanged=!!prev&&kindOf(prev)!==curKind;
  const live=curKind==='watch'&&(curLive||!!pendingLive);
  const data={title,status:curStatus,kind:curKind,
    eps:epsStr,epTotal,
    ep,
    time:document.getElementById('fTime').value.trim(),
    genre:document.getElementById('fGenre').value.trim(),
    order:orderRaw?orderRaw.split('\n').map(l=>l.trim()).filter(Boolean):[],
    notes:document.getElementById('fNotes').value.trim(),
    img:pendingImg,
    imgTried:!pendingImg&&!!editingId,
    ...(pendingAni?{aniId:pendingAni.aniId,aniColor:pendingAni.aniColor,banner:pendingAni.banner,bannerTried:!!pendingAni.banner,detTried:true}:{}),
    bgImage:pendingBg,
    bgAccent:pendingBg?(pendingBgAccent||(prev&&prev.bgAccent)||''):'',
    live:live?1:0,
    ...(live?{noLink:1}:{}),
    ...(live&&pendingLive?pendingLive:{}),
    upd:Date.now()};
  if(curKind==='read'){data.airAt=0;data.airEp=0;data.airChk=0;} // reading items never carry airing data
  if(kindChanged){data.imgTried=!!pendingImg;data.detTried=false;} // switched Watch⇄Read — re-fetch cover/details from the right AniList type
  if(editingId){
    const i=anime.findIndex(a=>a.id===editingId);
    if(i!==-1){
      // A different title is a fresh reason to look it up, so "keep as is" lapses.
      const renamed=prev&&data.title&&prev.title!==data.title;
      anime[i]={...anime[i],...data};
      if(renamed)delete anime[i].noLink;
      // A NAME YOU GIVE A SHOW IS A LABEL. Once a show is matched to the database,
      // renaming it changes what the list says and nothing else: the name Watch
      // builds its address from stays the one it had, kept here the first time.
      if(renamed&&prev.aniId&&!anime[i].srcTitle)anime[i].srcTitle=prev.title;
      if(anime[i].srcTitle&&anime[i].srcTitle===anime[i].title)delete anime[i].srcTitle;   // renamed back
    }
    toast('Saved!');
  }else{
    anime.unshift({id:uid(),rating:0,fav:false,...data});
    toast('Added!');
  }
  dedupeAnime();save();closeAll();render();
  setTimeout(fetchCovers,500);
}

// ─── DELETE ─────────────────────────────────────────────────────────────────
let _confirmCb=null;
// The app's own styled confirm modal — a callback-based drop-in for native confirm(),
// so dialogs match the app and don't misbehave inside the iOS WKWebView.
function askConfirm(opts){
  opts=opts||{};
  const box=document.getElementById('confirmBox');if(!box)return;
  const t=document.getElementById('confirmTitle');if(t)t.textContent=opts.title||'Are you sure?';
  document.getElementById('confirmMsg').textContent=opts.msg||'';
  const yb=document.getElementById('confirmYesBtn');
  // Every confirm in the app shares this one button, so it opens from whatever
  // state the last one left it in. holdConfirm() can disable it, and a dialog
  // dismissed while still held would leave it disabled for good \u2014 one
  // cancelled erase on a slow network, and every confirm after it, for anything
  // at all, has a dead Yes. Opening a dialog states the button completely.
  if(yb){yb.textContent=opts.yes||'Confirm';yb.className='cbtn '+(opts.danger?'del':'go');
         yb.disabled=false;delete yb.dataset.was;}
  const ib=document.getElementById('confirmIn');
  if(ib){
    if(opts.input){
      ib.style.display='';ib.type=opts.input.password?'password':'text';
      ib.placeholder=opts.input.placeholder||'';ib.value='';
      ib.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();confirmYes();}};
      setTimeout(()=>{try{ib.focus();}catch(e){}},80);
    }else{ib.style.display='none';ib.onkeydown=null;ib.value='';}
  }
  deleteId=null;
  _confirmCb=typeof opts.onYes==='function'?opts.onYes:null;
  box.classList.add('on');
}
function confirmYes(){
  const cb=_confirmCb;_confirmCb=null;
  // Read it BEFORE the box is hidden and cleared, or every password arrives empty.
  const ib=document.getElementById('confirmIn');
  const val=(ib&&ib.style.display!=='none')?ib.value:undefined;
  const box=document.getElementById('confirmBox');if(box)box.classList.remove('on');
  if(ib){ib.value='';ib.style.display='none';ib.onkeydown=null;}
  if(deleteId){doDelete();return;}   // legacy delete path
  if(cb)cb(val);
}
function confirmDelete(id){
  const a=anime.find(x=>x.id===id);if(!a)return;
  deleteId=id;_confirmCb=null;
  const t=document.getElementById('confirmTitle');if(t)t.textContent='Remove from list?';
  const yb=document.getElementById('confirmYesBtn');if(yb){yb.textContent='Remove';yb.className='cbtn del';}
  document.getElementById('confirmMsg').textContent=`"${a.title}" will be removed from your list.`;
  document.getElementById('confirmBox').classList.add('on');
}
function closeConfirm(){deleteId=null;_confirmCb=null;document.getElementById('confirmBox').classList.remove('on');}
// ── UNDO, ON A KEYBOARD (⌘Z / Ctrl+Z) ──────────────────────────────────────
//
// For the three changes people actually regret: removing a title, moving an
// episode, and changing a status.
//
// It does NOT snapshot the list. A library here runs to several megabytes, and
// a stack of twenty copies is sixty megabytes of memory bought for an undo that
// is almost only ever used on the last thing done. Each entry keeps the few
// fields it needs to put back, so the whole stack costs a few hundred bytes.
//
// Keyboard devices only, deliberately: there is no ⌘Z on a phone, so on a
// phone this would be a feature that exists in the release notes and nowhere a
// thumb can reach. The actions still work there; only the shortcut is absent.
const UNDO_MAX=25;
let _undo=[],_redo=[];
// Recorded on every device, not only ones with a keyboard. It costs a few
// hundred bytes, and the first version gated it on a hover/pointer media query
// — which an iPad with a keyboard attached does not reliably answer, so the
// undo was missing on exactly the device that had something to press it with.
function pushUndo(label,undo,redo){
  _undo.push({label,undo,redo:redo||null});
  if(_undo.length>UNDO_MAX)_undo.shift();
  _redo=[];                     // a new action ends the redo line
}
function _applyStep(e,dir){
  const fn=(dir==='undo')?e.undo:e.redo;
  if(typeof fn!=='function'){toast('That one cannot be redone');return false;}
  try{fn();}catch(err){toast('Could not '+dir+' that');return false;}
  save();
  try{render();}catch(err){}
  try{if(detailId)renderDetail();}catch(err){}
  return true;
}
function undoLast(){
  const e=_undo.pop();
  if(!e){toast('Nothing to undo');return;}
  // Put it back if it would not apply, or the stack quietly loses a step every
  // time something fails.
  if(!_applyStep(e,'undo')){_undo.push(e);return;}
  if(e.redo)_redo.push(e);
  toast('Undone: '+e.label);
}
function redoLast(){
  const e=_redo.pop();
  if(!e){toast('Nothing to redo');return;}
  if(!_applyStep(e,'redo')){_redo.push(e);return;}
  _undo.push(e);
  toast('Redone: '+e.label);
}
function doDelete(){
  if(!deleteId)return;
  // Captured before the tombstone, because putting the title back means taking
  // the tombstone off too — otherwise the next sync deletes it again and the
  // undo looks like it worked for about ten seconds.
  const gone=anime.find(a=>a.id===deleteId);
  const hadTomb=!!tombs()[String(deleteId)];
  if(gone)pushUndo('removed '+(gone.title||'a title'),
    ()=>{ if(!anime.some(a=>a.id===gone.id))anime=anime.concat([gone]);
          if(!hadTomb){const m=tombs();delete m[String(gone.id)];setTombs(m);} },
    ()=>{ tombstone(gone.id); anime=anime.filter(a=>a.id!==gone.id); });
  tombstone(deleteId);          // or the next sync resurrects it from another device
  anime=anime.filter(a=>a.id!==deleteId);
  try{setTimeout(()=>sweepImages(true),1200);}catch(e){}   // their artwork goes with them
  if(detailId===deleteId){detailId=null;closeAll();}
  save();closeConfirm();render();toast('Removed');
}

// ─── IMPORT / EXPORT ────────────────────────────────────────────────────────
function matchStatus(w){
  w=(w||'').toLowerCase();
  if(/watch|current|ongoing|wip/.test(w))return'watching';
  if(/finish|done|complet|watched/.test(w))return'finished';
  if(/drop|quit|abandon/.test(w))return'dropped';
  return'plan';
}
// A list that got URL-encoded somewhere in a copy/paste round-trip (spaces as
// %20, the "|" separator as %7C, newlines as %0A) is still your list — decode it
// so it imports cleanly instead of coming in as one garbled line.
function maybeDecodeList(t){
  if(!/%(20|7C|0A|3A|27|21|2C)/i.test(t))return t;   // looks percent-encoded
  try{const d=decodeURIComponent(t.replace(/\+/g,' '));return d.includes('|')||d.includes('\n')?d:t;}catch{return t;}
}
function parseImport(){
  const raw=maybeDecodeList(document.getElementById('importPaste').value.trim());
  if(!raw){toast('Paste something first');return;}
  // Scraped catalogue rows (JSON) go through the adapter — same box, no extra UI.
  const scraped=parseScrapedPaste(raw);
  if(scraped){importScraped(scraped);closeAll();return;}
  importItems=parseMessyList(raw);
  renderPreview();
  document.getElementById('importActions').style.display=importItems.length?'flex':'none';
}
