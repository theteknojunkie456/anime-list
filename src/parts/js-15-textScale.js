// Text size. Every font size in the stylesheet is multiplied by --tx, so this one number moves the
// whole app together. It starts at 1 and never goes past 2, which is where layouts are still sound.
const TEXT_SCALES=[[1,'Default'],[1.25,'Large'],[1.5,'Larger'],[2,'Largest']];
function textScale(){try{const v=+localStorage.getItem('wl_text_scale');return v>1&&v<=2?v:1;}catch(e){return 1;}}
function textScaleLine(){const s=textScale();const t=TEXT_SCALES.find(x=>x[0]===s)||TEXT_SCALES[0];return t[1]+' · '+Math.round(s*100)+'% — tap to change';}
function cycleTextScale(){
  const i=TEXT_SCALES.findIndex(x=>x[0]===textScale());
  const next=TEXT_SCALES[(i+1)%TEXT_SCALES.length];
  try{if(next[0]===1)localStorage.removeItem('wl_text_scale');else localStorage.setItem('wl_text_scale',String(next[0]));}catch(e){}
  if(next[0]===1)document.documentElement.style.removeProperty('--tx');else document.documentElement.style.setProperty('--tx',next[0]);
  try{renderSettings();}catch(e){}
  toast('Text size: '+next[1]);
}
function renderSettings(){
  const el=document.getElementById('settingsBody');if(!el)return;
  const backedUp=!!syncCode();
  const rows=[
    {grp:'Getting your bearings'},
    {ic:'compass',  h:'Show me around',      p:wtSeen()?'Run the walkthrough again':'A guided walkthrough of the real app', go:'wtStart()'},
    {ic:'bulb',     h:'How WatchList works', p:'The written version, if you prefer reading', go:'openTutorial()'},
    ...(function(){try{if(window.AVX&&AVX.openSources){return[{grp:'Watching'},{ic:'play',h:'Watch inside WatchList',p:escH(AVX.sourceSummary()),go:'AVX.openSources()'}];}return[];}catch(e){return[];}})(),
    {grp:'Privacy and alerts'},
    ...(function(){try{if(window.AVX&&AVX.toggleReports){return[{ic:'bell',h:'Playback problem reports',p:AVX.reports()?'On \u2014 when an in-app player fails, the source, show number and episode are sent. Nothing about you.':'Off',go:'AVX.toggleReports();renderSettings()'}];}return[];}catch(e){return[];}})(),
    {ic:'lock',     h:'Password',            p:encEnabled()?'On — your list is encrypted':'Off', go:"openSheet('securitySheet')"},
    {ic:'bell',     h:'Notifications',       p:notifyOn()?'On — you\'ll be told when an episode airs':'Off', go:'openNotifySheet()'},
    {grp:'Accounts you connect'},
    {ic:'refresh',  h:'AniList sync',        p:alConnected()?'On — '+alUser()+' · progress syncs both ways':'Off — connect to sync progress everywhere', go:"openSheet('anilistSheet')"},
    {ic:'sparkles', h:'AI & chat key',       p:getKey()?'On — '+(keyProvider(getKey())||'key')+' connected':(aiBorrowed()?'On — using the key you were lent':'Off — add a free key to unlock chat'), go:"openAIChat()"},
    {ic:'film',     h:'Jellyfin',            p:jfLine(), go:'openJellyfin()'},
    {grp:'How it looks'},
    {ic:'palette',  h:'Look',                p:'Themes and colours, over your list', go:"startPaint()"},
    {ic:'layers',   h:'Home screen',          p:homeLayoutLine(), go:"openHomeLayout()"},
    {ic:'textsize', h:'Text size',            p:textScaleLine(), go:"cycleTextScale()"},
    {grp:'Your list'},
    {ic:'calendar', h:'When did I watch it?', p:diaryLine(), go:'openDiary()'},
    {ic:'clipboard',h:'Import / Export',     p:'Paste a list in, or copy yours out', go:"openSheet('importSheet')"},
    {ic:'inbox',    h:'Storage',              p:storageLine(), go:"openStorageOptions()"},
    {ic:'check',    h:'Does this phone keep its data?', p:wipeLine(), go:'copyWipeInfo()'},
  ];
  // Only once there is something in it — an empty Archive is a row that explains
  // a feature nobody has used yet, on a screen that is already long.
  if(archiveList().length)rows.push({ic:'layers',h:'Archive',p:archiveList().length+' set aside \u00b7 bring back or delete',go:'openArchive()'});
  // Admin row appears only on the device where your admin token is stored — so it
  // shows for you and no one else. ?admin=1 is the one-time way to set it up.
  if(adminToken())rows.push({ic:'users',h:'Admin',p:'Approve members, invites, broadcast, cards',go:'openAdmin()'});
  // Only when there's something to report — a permanently visible "problems"
  // row makes a working app look broken.
  //
  // And only on the owner's device. "Something went wrong · 3 problems recorded
  // — tap to copy the details" is a developer's tool wearing a warning colour:
  // nobody else can read a stack trace, act on it, or send it anywhere, so all
  // it does is tell them their app is broken and offer them nothing. Everyone
  // still RECORDS problems; it's the alarming, unusable row that's owner-only.
  const probs=adminToken()?recentProblems():[];
  if(probs.length){
    // "3 problems recorded" told you a number and nothing else. What is worth
    // knowing is whether it is still happening: when it last did, and on this
    // build — because anything from an older one has already been dropped.
    const last=probs[probs.length-1];
    const mins=Math.round((Date.now()-(last.t||0))/60000);
    const when=mins<2?'just now':mins<60?`${mins} min ago`:mins<1440?`${Math.round(mins/60)}h ago`:`${Math.round(mins/1440)}d ago`;
    rows.push({ic:'clipboard',h:'Something went wrong',
      p:`${probs.length} on this build · last ${when} — tap to copy`,
      go:'copyProblems()',warn:true});
  }
  // WHICH BUILD IS THIS, AND IS IT THE LATEST.
  //
  // The app updates itself — ETag poll, focus, online, pageshow — and all of that
  // is invisible, which is fine until a device falls behind. Then there is no way
  // to tell whether you are on the new build, the old one, or something in
  // between, and the only move left is reloading and hoping.
  //
  // So the version is stated, and there is a button that asks the server directly
  // and reloads if the answer differs. Nothing here replaces the automatic path;
  // it just makes it answerable.
  rows.push({ic:'refresh',h:'Version '+((typeof RELEASE!=='undefined'&&RELEASE&&RELEASE.v)||'?'),
    p:'Tap to check for a newer build',
    go:'checkUpdateNow(this)'});
    // The opening makes a noise, so there has to be somewhere to stop it making a
  // noise. A sound you cannot switch off is not a feature of the app, it is
  // something the app does to you.
  rows.push({ic:'volume',h:'Startup sound',
    p:bootSfxOn()?'On — plays once when the app opens':'Off',
    go:'toggleBootSfx()'});
  // Fourteen identical rows is a wall, and a wall is read by nobody — every row
  // the same weight means no row is findable. They go in named groups, under
  // the same hairline label the rest of the app uses for a section, so Settings
  // is four short lists instead of one long one.
  // TWO OF THEM ARE NOT ROWS.
  //
  // Sources and Cloud backup are the only two settings that change what the app
  // DOES rather than how it looks, and both were a row in the middle of
  // thirteen, where "where does Watch send me" and "am I going to lose this"
  // carried exactly the weight of "Import / Export". They come out of the list
  // and sit at the top as a pair — which also means the first thing in Settings
  // is not another row, so the page has a shape before the lists begin. Their
  // rows are REMOVED rather than duplicated: two doors to one place inside one
  // screen is how a settings page starts lying about where things live.
  const hero=`<div class="set-hero">
    <button class="set-tile${(!backedUp||backupFailing())?' warn':''}" onclick="openSheet('backupSheet')">
      <div class="set-tile-ic">${icon('cloud')}</div>
      <div class="set-tile-h">Cloud backup</div>
      <div class="set-tile-p">${escH(backupStatusLine())}</div>
    </button>
    <button class="set-tile" onclick="openSources(0)">
      <div class="set-tile-ic">${icon('play')}</div>
      <div class="set-tile-h">Sources</div>
      <div class="set-tile-p">Where Watch and Read open</div>
    </button>
    <button class="set-tile wide" onclick="closeAll();setTimeout(openFeedback,240)">
      <span class="set-tile-ic">${icon('message')}</span>
      <span class="set-tile-w"><span class="set-tile-h">Send feedback</span>
      <span class="set-tile-p">Say what is confusing or missing</span></span>
    </button>
  </div>`;
  el.innerHTML=hero+rows.map(r=>
    r.grp?`<div class="dt-label set-grp">${escH(r.grp)}</div>`:
    `<button class="set-row${r.warn?' warn':''}" onclick="${r.go}">
      <div class="set-ico">${icon(r.ic)}</div>
      <div class="set-txt"><div class="set-h">${r.h}</div><div class="set-p${r.warn?' warn':''}">${r.p}</div></div>
      <span class="set-chev">${icon('chevron-right')}</span>
    </button>`).join('');
}

// ─── BACKUP NUDGE ───────────────────────────────────────────────────────────
// A list with no sync code dies with the device — clearing site data or deleting
// the Home Screen app wipes it, with nothing to restore from. Once someone has
// enough titles to care about, say so once; then never nag again.
const NUDGE_FLAG='backup_nudge_'+LSKEY;
function nudgeOff(){try{return localStorage.getItem(NUDGE_FLAG)==='1';}catch{return true;}}
function dismissNudge(){try{localStorage.setItem(NUDGE_FLAG,'1');}catch{}renderHome();}
function shouldNudge(){return anime.length>=5&&!syncCode()&&backupDeclined()&&!nudgeOff();}
function nudgeHTML(){
  // A backup that is failing is the one thing here worth interrupting for, and
  // the useful answer is not "we'll retry" — it's a copy of the list they can
  // hold right now, which Export gives them without any network at all.
  if(backupFailing()&&anime.length)
    return`<div class="nudge">${icon('cloud')}
      <div class="nudge-t">Cloud backup isn't going through${(()=>{const w=String(pushState().why||'').trim();return w?' ('+escH(w)+')':'';})()}. Copy your list out so you have it either way.</div>
      <button class="nudge-go" onclick="openSheet('importSheet')">Export</button>
    </div>`;
  // Backing up automatically is only half of it. The code is what restores the
  // list on a new device, and a code nobody has ever seen restores nothing — so
  // say it once, plainly, until they've actually looked at it.
  if(syncCode()&&!codeSeen()&&anime.length){
    // Someone with friends has been using WatchList somewhere before, so a key
    // this device invented for itself probably is not their only one — and two
    // keys is two backups, each holding half of what they own. Same banner, the
    // sentence that actually applies.
    // This used to require friendsList().length>0 before it would warn, which
    // tied "your devices are on different keys" to "you have added a friend" —
    // two unrelated facts, and somebody with no friends added never learned
    // that this device had invented a key of its own.
    //
    // But warning everyone whose key was minted is wrong too: that is every
    // new single-device user, and "use your other one instead" is nonsense to
    // someone who has no other one. Nothing on the device can tell the two
    // apart, so the banner stops guessing and says both things at once —
    // neither of which is false either way.
    const split=keySelfMade();
    return`<div class="nudge">${icon('cloud')}
      <div class="nudge-t"><b>Save your cloud code</b><span>${split
        ?'Other devices that made their own need this one pasted in.'
        :'It restores your list on a new device.'}</span></div>
      <button class="nudge-go" onclick="openSheet('backupSheet');markCodeSeen()">Show code</button>
    </div>`;
  }
  if(!shouldNudge())return'';
  return`<div class="nudge">${icon('cloud')}
    <div class="nudge-t">Backup is off, so this list only exists on this device.</div>
    <button class="nudge-go" onclick="openSheet('backupSheet')">Turn it on</button>
    <button class="nudge-x" onclick="dismissNudge()" aria-label="Dismiss">${icon('x')}</button>
  </div>`;
}
// "You're N episodes behind" — for a show you're watching, how many episodes you
// could watch right now but haven't. For an airing show that's aired-minus-seen
// (airEp is the NEXT episode to air, so 1..airEp-1 exist); for one that has finished
// airing it's total-minus-seen — a show you're mid-binge on is just as much "where
// you left off" as one with a new episode waiting, and leaving it out meant the
// banner went quiet the moment a season ended. Airing shows (genuinely fresh
// episodes) still rank first; the back-catalog binges fill in behind them.
function behindItems(){
  return anime.filter(a=>kindOf(a)==='watch'&&a.status==='watching'&&a.aniId)
    .map(a=>{ const avail=a.airEp?(a.airEp-1):(a.epTotal||0); return {a, behind:avail-(a.ep||0)}; })
    .filter(x=>x.behind>=1)
    .sort((x,y)=>{ const ax=x.a.airEp?1:0, ay=y.a.airEp?1:0; if(ax!==ay)return ay-ax; return y.behind-x.behind; });
}
// The "Pick up where you left off" banner lived here, with its dismissal, its
// expand-the-rest list, and the _resumeGone key that was supposed to remember
// being dismissed. It is gone, for two reasons.
//
// It never stayed dismissed. _resumeGone was an in-memory `let` holding
// "showId:episodesBehind", so it reset on every open, and inside one session it
// stopped matching the moment the number moved — watching a single episode
// brought the card straight back, because 12 behind is not 13 behind. "Dismiss"
// meant "hide until anything at all happens", which is why it felt relentless.
//
// And it was a second way to say what Continue Watching says one row lower, in
// the place where progress should be. behindItems() stays: resumeItems() uses it
// to rank the rail, which is the surface that survived.

// ─── STATS ──────────────────────────────────────────────────────────────────
function parseHrs(s){const m=/([\d.]+)/.exec(s||'');return m?+m[1]:0;}
// ─── PICK ONE FOR ME ────────────────────────────────────────────────────────
// This used to be a spinning reel. The spin was the problem: it dressed a
// decision up as a slot machine, and a slot machine has no opinion — it landed
// on whatever, from Plan only, and asked you to accept it. Now it picks on
// reasons it can state out loud, and states them. Same job, no theatre.
let pkMood='any', pkCurrent=null, pkSeen=[];
function pkPool(){const sec=viewKind==='screen'?'screen':'watch';return anime.filter(a=>secOf(a)===sec);}
function pkHours(a){const m=(a.epTotal||0)*(a.dur||24);return m?(m>=90?Math.round(m/60)+'h':m+' min'):'';}
// Candidates for the chosen mood. "Anything" deliberately includes what you're
// already watching — the old version only ever offered Plan, which is why it
// kept suggesting things you'd never picked up while ignoring the show you were
// four episodes into.
function pkCandidates(mood){
  // A show with every episode watched is not something to watch tonight, whatever
  // its status still says. It was being offered as "24 of 24 in — 0 left" with a
  // Start button under it.
  const pool=pkPool().filter(a=>!(a.epTotal&&(a.ep||0)>=a.epTotal)), watching=pool.filter(a=>a.status==='watching'), plan=pool.filter(a=>a.status==='plan');
  if(mood==='short')return [...watching,...plan].filter(a=>a.epTotal&&a.epTotal<=26);
  if(mood==='almost')return watching.filter(a=>a.epTotal&&(a.ep||0)>0&&(a.ep||0)<a.epTotal&&prog(a)>=50);
  if(mood==='new')return plan;
  return [...watching,...plan];
}
// Score on what the item knows about itself. AniList's community score carries
// the most weight of any single factor — a 45%-rated show shouldn't be offered
// ahead of an 85% one just because it's shorter — but length and whether you've
// already started something still matter, because the pick has to be one you'd
// realistically watch tonight.
function pkScore(a){
  let sc=0;
  const eps=a.epTotal||0;
  if(a.aniScore)sc+=(a.aniScore-65)/12;   // 65% ≈ neutral; 85% ≈ +1.7, 45% ≈ -1.7
  // "Short is easier to finish" is true of people in general. Once there's
  // enough history to say what's true of THIS person, that measurement leads and
  // the generic length rule is halved rather than dropped, so a thin profile
  // can't swing the whole ranking on its own.
  const fit=tasteFit(a);
  if(fit)sc+=fit*1.4;
  const lenW=fit?0.5:1;
  if(eps&&eps<=13)sc+=1.1*lenW; else if(eps&&eps<=26)sc+=0.7*lenW; else if(eps&&eps<=60)sc+=0.15*lenW; else if(eps)sc-=0.5*lenW;
  if(a.status==='watching'&&(a.ep||0)>0)sc+=0.9;               // finish what you started
  if(prog(a)>=60)sc+=0.5;
  if(a.fav)sc+=0.6;
  if(a.rating)sc+=a.rating*0.06;                                // your own rating, out of ten now, so half the old weight per point
  const days=(Date.now()-(a.upd||0))/86400000;
  if(days<14)sc+=0.35; else if(days>240)sc-=0.3;                // recent intent beats something parked for a year
  return sc;
}
function pkWhy(a){
  const eps=a.epTotal||0, hrs=pkHours(a);
  // A reason drawn from their own record beats a generic one.
  const t=tasteProfile();
  if(t.confident&&eps){
    const r=(t.byLength||{})[_lenBucket(eps)];
    if(typeof r==='number'&&r>=70&&a.status!=='watching')
      return `You finish ${r}% of ${_lenBucket(eps)} shows you start — this is ${eps} episodes.`;
    const gl=genresOf(a);
    const hit=(t.loves||[]).find(g=>gl.includes(g));
    if(hit&&a.status!=='watching')return `${hit} is the thing you actually stick with.`;
  }
  if(a.status==='watching'&&(a.ep||0)>0&&eps)return `You're ${a.ep} of ${eps} in — ${eps-(a.ep||0)} left.`;
  if(a.aniScore>=80&&eps&&eps<=26)return `Rated ${(a.aniScore/10).toFixed(1)} on AniList, and only ${eps} episodes.`;
  if(a.aniScore>=82)return `One of the best-rated things on your list — ${(a.aniScore/10).toFixed(1)} on AniList.`;
  if(eps&&eps<=13)return `Only ${eps} episodes${hrs?`, about ${hrs}`:''}. Easy to actually finish.`;
  if(eps&&eps<=26)return `${eps} episodes${hrs?`, about ${hrs}`:''}.`;
  if(a.fav)return 'One you starred.';
  if(eps)return `${eps} episodes${hrs?`, about ${hrs}`:''}.`;
  return 'Been sitting in your list.';
}
// Take the best few and choose among them, so "Show another" gives you variety
// without falling off a cliff into whatever's left.
function pkChoose(){
  const cands=pkCandidates(pkMood);
  if(!cands.length)return null;
  const ranked=cands.slice().sort((a,b)=>pkScore(b)-pkScore(a));
  const fresh=ranked.filter(a=>!pkSeen.includes(a.id));
  const from=(fresh.length?fresh:ranked).slice(0,Math.min(5,Math.max(1,Math.ceil(ranked.length/3))));
  const pick=from[Math.floor(Math.random()*from.length)];
  pkSeen.push(pick.id); if(pkSeen.length>8)pkSeen.shift();
  return pick;
}
function decideForMe(mood){
  if(mood)pkMood=mood; else {pkMood='any';pkSeen=[];}
  document.getElementById('wheelView').classList.add('on');
  renderPick();
}
// The reel is gone but the moment it was for isn't: a decision feels better when
// something happens. So the pick riffles through the real candidates and slows
// onto the winner — the theatre is in the reveal, not in how the choice is made.
let _pkSpin=0;
function pkReveal(a,cands){
  const run=++_pkSpin;                                   // any older reveal stops here
  if(cands.length<3)return Promise.resolve();
  const reduce=(()=>{try{return matchMedia('(prefers-reduced-motion:reduce)').matches;}catch(e){return false;}})();
  if(reduce)return Promise.resolve();
  const others=cands.filter(x=>x.id!==a.id);
  const live=()=>document.getElementById('pkCard');
  const c0=live(); if(!c0)return Promise.resolve();
  c0.classList.add('spinning');
  return new Promise(done=>{
    // Nine frames, each a little slower than the last — the deceleration is what
    // reads as "landing" rather than "stopped".
    const gaps=[60,60,70,80,95,115,140,175,215];
    let i=0;
    const start=Date.now();
    const stop=()=>{const c=live();if(c)c.classList.remove('spinning');done();};
    const step=()=>{
      const c=live();
      if(run!==_pkSpin||!c){done();return;}               // superseded, or the sheet closed
      // A wall clock, not just a frame count: a backgrounded tab has its timers
      // throttled to as little as one a minute, and a card that sits mid-riffle
      // until you come back is worse than one that simply landed while you were
      // away. Never triggers on a device that's actually awake.
      if(i>=gaps.length||Date.now()-start>1400){stop();return;}
      const pick=others[Math.floor(Math.random()*others.length)]||a;
      const cover=c.querySelector('.pk-cover'), name=c.querySelector('.pk-name');
      if(cover&&cover.tagName==='IMG'&&pick.img)cover.src=safeImg(pick.img);
      if(name)name.textContent=pick.title;
      setTimeout(step,gaps[i++]);
    };
    step();
  });
}
async function renderPick(){
  const moods=[['any','Anything'],['short','Short'],['almost','Almost done'],['new','Not started']];
  const mb=document.getElementById('pkMoods');
  if(mb)mb.innerHTML=moods.map(([k,l])=>`<button class="pk-mood${pkMood===k?' on':''}" onclick="decideForMe('${k}')">${escH(l)}</button>`).join('');
  const card=document.getElementById('pkCard'), btns=document.getElementById('wheelBtns'), t=document.getElementById('wheelTitle');
  const a=pkChoose(); pkCurrent=a;
  if(!a){
    if(t)t.textContent='Nothing fits';
    _pkSpin++;                       // cancel any reveal in flight
    card.className='pk-empty';
    card.innerHTML='Nothing on your list matches that. Try <b>Anything</b>, or add a show first.';
    if(btns)btns.innerHTML=`<button class="pk-btn" onclick="closeWheel()">Close</button>`;
    return;
  }
  if(t)t.textContent='Deciding…';
  // Paint the winner's own card first so the riffle has something to riffle,
  // then let it settle and reveal the reason.
  const cands=pkCandidates(pkMood);
  paintPickCard(a,true);
  await pkReveal(a,cands);
  if(t)t.textContent='Watch this';
  paintPickCard(a,false);
  const landed=document.getElementById('pkCard');
  if(landed){landed.classList.remove('landed');void landed.offsetWidth;landed.classList.add('landed');}
  btns.innerHTML=`<button class="pk-btn prim" onclick="wheelAccept('${a.id}')">Start it</button>
    <button class="pk-btn" onclick="renderPick()">Show another</button>
    <button class="pk-btn" onclick="closeWheel()">Close</button>`;
}
// Writes into #pkCard rather than replacing it. Swapping the node out was what
// stranded the reveal: the frames held references to an element that was no
// longer in the document, so the class that says "still spinning" never came
// off the card you were actually looking at.
function paintPickCard(a,quiet){
  const eps=a.epTotal?`${a.epTotal} episodes`:'', hrs=pkHours(a);
  const score=a.aniScore?`★ ${(a.aniScore/10).toFixed(1)}`:'';
  const el=document.getElementById('pkCard'); if(!el)return;
  el.className='pk-card'+(el.classList.contains('spinning')?' spinning':'');
  el.innerHTML=`
    ${a.img?`<img class="pk-cover" decoding="async" src="${escH(safeImg(a.img))}" alt="" onerror="artFallback(this,${JSON.stringify(String(a.title||'?')).replace(/"/g,'&quot;')},'pk-cover pk-ph');coverBroke('${jsq(a.id)}')">`:`<div class="pk-cover pk-ph">${escH((String(a.title||'?').trim()[0]||'?').toUpperCase())}</div>`}
    <div class="pk-body">
      <div class="pk-name">${escH(a.title)}</div>
      <div class="pk-meta">${escH([score,eps,hrs].filter(Boolean).join(' · '))}</div>
      <div class="pk-why">${quiet?'&nbsp;':escH(pkWhy(a))}</div>
    </div>`;
}
function wheelAccept(id){
  const a=anime.find(x=>x.id===id); if(!a){closeWheel();return;}
  if(a.status!=='watching'){a.status='watching';touch(a);save();render();}
  closeWheel();
  openDetail(a.id);
}
function closeWheel(){
  const v=document.getElementById('wheelView'); if(v)v.classList.remove('on');
  _pkSpin++;                                             // stop a reveal that's still running
  const c=document.getElementById('pkCard'); if(c)c.classList.remove('spinning','landed');
  pkCurrent=null;
}
function openStats(){renderStats();const v=document.getElementById('statsView');if(v)v.classList.add('on');}
function closeStats(){const v=document.getElementById('statsView');if(v)v.classList.remove('on');}

// ─── IN-APP PLAYER (streaming site embed) ───────────────────────────────────
// No built-in streaming source. The app never ships a default player: Watch opens
// services externally (launchURL / Open-in-service). The in-frame player runs
// ONLY for a user-provided custom embeddable source that carries {ep}/{slug}.
// A SITE THAT STOPPED ANSWERING IS NOT A SETTING, IT IS A DEAD END.
//
// anineko.to stopped resolving on 2026-12-07: a plain request hangs until it
// times out, it never refuses. On a phone that is not an error, it is nothing —
// Watch hands the address to the in-app browser and you sit looking at a black
// sheet with a Done button in the corner, with no word anywhere of which site is
// being waited on. The address was saved back when the site was there, so the
// app lets it go and falls back to whatever is current, rather than keeping a
// setting that can only ever fail.
//
// This list is not a blocklist and must never become one: the only thing that
// belongs in it is a site confirmed gone.
// Miruro addresses a show by an id of its own, so all it could ever open was a search or
// a 404. Retired on every build; a saved Miruro address is ignored like any dead site.
const RETIRED_SRC=[/(^|\.)anineko\.[a-z]+$/i,/(^|\.)miruro\.[a-z]+$/i];
function isRetiredSrc(u){try{return RETIRED_SRC.some(r=>r.test(new URL(String(u)).hostname));}catch(e){return false;}}
function streamSource(){
  try{
    const v=localStorage.getItem('stream_src')||'';
    if(v&&isRetiredSrc(v)){try{localStorage.removeItem('stream_src');}catch(e){}return '';}
    return v;
  }catch{return'';}
}
// Slugify a title for a custom source's {slug} token: lowercase, punctuation dropped,
// runs of non-alphanumerics collapsed to a single hyphen.
function streamSlug(title){
  return (title||'').toLowerCase().replace(/["'’]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
}
// A per-title pinned link (a.srcUrl) overrides the global source for THAT show — you
// set the exact URL once and Watch goes straight there. Falls back to the global
// custom source, then (empty) to the default free route. No scraping: you
// supply the mapping, the app just remembers it.
function effectiveSource(a){
  const pin=(a&&a.srcUrl&&String(a.srcUrl).trim())||'';
  // A pin at a retired site is the same dead end, one show at a time.
  if(pin&&!isRetiredSrc(pin))return pin;
  return streamSource();
}
// Personalized list of streaming services offered as a per-title "Watch on" choice:
// the paid services you picked as yours first (official app only), then the free
// presets, then any custom services you added. Web build uses the free ones only.
function watchServices(){
  var out=[];
  // A hidden source must not appear ANYWHERE — including this per-title picker, which
  // previously ignored the hidden list and leaked them back in.
  if(typeof IS_NATIVE!=='undefined'&&IS_NATIVE){
    var mine=myServices();
    PAID_SERVICES.forEach(function(x){if(mine.indexOf(x.id)>=0&&!isHiddenSrc(x.name))out.push({name:x.name,url:x.url});});
    PAID_SERVICES.forEach(function(x){if(mine.indexOf(x.id)<0&&!isHiddenSrc(x.name))out.push({name:x.name,url:x.url});});
  }
  WATCH_PRESETS.forEach(function(x){if(!isHiddenSrc(x.name))out.push({name:x.name,url:x.url});});
  customServices().forEach(function(x){if(!isHiddenSrc(x.name))out.push({name:x.name,url:x.url});});
  return out;
}
// Friendly per-title picker — tap a service and Watch opens there for THIS show only.
// Sets a.srcUrl under the hood (same override the raw-link pin uses).
function titleWatchPickerHTML(a){
  var cur=(a&&a.srcUrl&&String(a.srcUrl).trim())||'';
  var svcs=watchServices();
  var known=svcs.some(function(x){return x.url===cur;});
  var chips=svcs.map(function(x){return '<button class="src-chip'+(cur===x.url?' on':'')+'" data-u="'+escH(x.url)+'" onclick="setTitleService(\''+a.id+'\',this.dataset.u)">'+escH(x.name)+'</button>';}).join('');
  // Eleven chips and an advanced form used to sit open on every visit, between
  // the watch button and the episode counter. It's a setting you touch once per
  // show, so it states itself in one line and opens when you want it.
  var curName='Your usual source';
  if(cur){var hit=svcs.filter(function(x){return x.url===cur;})[0];curName=hit?hit.name:'A link you pinned';}
  return '<details class="dt-fold">'
    +'<summary>'+icon('play')+' Opens on <b>'+escH(curName)+'</b><span class="dt-fold-x">Change</span></summary>'
    +'<p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin-top:2px">Just for this show. Leave it on <b>Default</b> to follow your usual source.</p>'
    +'<div class="src-picks">'
    +'<button class="src-chip'+(!cur?' on':'')+'" onclick="setTitleService(\''+a.id+'\',\'\')">Default</button>'
    +chips
    +((cur&&!known)?'<button class="src-chip on" onclick="togglePin()">Custom link \u2713</button>':'')
    +'</div>';
}
function setTitleService(id,url){
  var a=anime.find(function(x){return x.id===id;});if(!a)return;
  url=(url||'').trim();
  if(url&&!/^https?:\/\//i.test(url)){toast('That doesn\u2019t look like a website address');return;}
  if(url&&(a.srcUrl||'')===url)url='';   // tap the selected service again → back to default
  if(url){a.srcUrl=url;}else{delete a.srcUrl;}
  touch(a);save();renderDetail();
  toast(url?'Watch opens here now':'Using your default source');
}
// Which title spelling feeds {slug}: 'romaji' | 'english' | '' (the main title).
// Some sites index by romaji, some by English — this lifts the direct-hit rate.
function slugPref(){try{return localStorage.getItem('slug_src')||'';}catch{return'';}}
function setSlugPref(v){try{v?localStorage.setItem('slug_src',v):localStorage.removeItem('slug_src');}catch{}try{renderSource();}catch(e){}}
// What Watch calls a show when it builds an address: never the label somebody typed over it.
function linkTitle(a){return (a&&(a.srcTitle||a.title))||'';}
function slugTitle(a){const p=slugPref();if(p==='romaji'&&a&&a.titleRo)return a.titleRo;if(p==='english'&&a&&a.titleEn)return a.titleEn;return linkTitle(a);}
// ── Per-title pinned link (detail sheet) ──
function togglePin(){const el=document.getElementById('dtPin');if(el)el.style.display=(el.style.display==='none'||!el.style.display)?'block':'none';}
function savePin(id){
  const a=anime.find(x=>x.id===id);if(!a)return;
  const v=((document.getElementById('dtPinIn')||{}).value||'').trim();
  if(!pinURL(a,v)){toast('That doesn\u2019t look like a website address');return;}
  renderDetail();
  if(!a.srcUrl){toast('Link cleared');return;}
  toast(/\{ep\}/i.test(a.srcUrl)?'Pinned \u2014 every episode follows from it':'Pinned for this show');
}
// The same pin without the form around it, so the offer on the way back from a
// site can do it in one tap. Returns false only for something that is not a web
// address; an empty string clears the pin, as the form's Clear button does.
function pinURL(a,v){
  v=String(v==null?'':v).trim();
  if(v&&!/^https?:\/\//i.test(v))return false;
  // PASTE EPISODE 1, GET EVERY EPISODE.
  //
  // What people paste is an address they are standing on, and it names one
  // episode: .../overlord?ep=1. That was stored exactly as typed, and streamURL
  // has a branch for an address with no tokens in it — "open it as-is". So
  // pressing episode 2, or 5, or 40, opened episode 1 every time, and the only
  // hint was a sentence further down the panel asking for {ep} to be typed by
  // hand.
  //
  // The app already knows how to read an address: it is the same recogniser the
  // one-paste setup uses. Run the pin through it, so ?ep=1 becomes ?ep={ep} and
  // the episode follows. A link that already carries tokens is returned
  // untouched, so somebody who did write {ep} themselves is not second-guessed.
  if(v){
    const tpl=templatizeSearchURL(v,a);
    if(tpl&&tpl!==v&&SRC_TOKEN_RE.test(tpl)){
      // Whatever stood where {slug} now is, is what this SITE calls this show —
      // learned from a page that demonstrably loaded, which beats anything
      // derived from a title.
      try{const sl=slugFromURL(v,tpl); if(sl){a.srcSlug=sl; setLearnedSlug(a,sl,tpl);}}catch(e){}
      v=tpl;
    }
  }
  if(v)a.srcUrl=v; else delete a.srcUrl;
  touch(a);save();
  return true;
}
function clearPin(id){const a=anime.find(x=>x.id===id);if(!a)return;delete a.srcUrl;touch(a);save();renderDetail();toast('Link cleared');}
function testPin(id){
  const a=anime.find(x=>x.id===id);if(!a)return;
  const v=((document.getElementById('dtPinIn')||{}).value||'').trim();
  const out=document.getElementById('dtPinOut');if(!out)return;
  if(!v){out.style.display='block';out.textContent='Enter a link first.';return;}
  const ep=watchEpisode(a)||1;
  out.style.display='block';out.textContent=SRC_TOKEN_RE.test(v)?fillSourceTokens(v,a,ep):v;
}
let pvReturnId=null, pvWatchEp=null, pvOpenTime=0, pvCanNav=false;
// Which episode to open: the next one they haven't finished (ep watched + 1),
// clamped to what exists. /ep-N streams straight into the player; an N beyond the
// season 404s, so never exceed epTotal, and fall back to the info page when the
// count is unknown.
function watchEpisode(a){
  const total=a.epTotal||0;
  if(!total) return null;                 // unknown length → info page, let them pick
  const next=Math.min(Math.max((a.ep||0)+1,1), total);
  return next;
}
// Tokens a custom-source template can use:
//   {title}/{query}  the search text        {slug}            url-safe title
//   {ep}/{episode}   next unwatched episode  {anilistId}/{malId}  the ids
//   {titleEnglish}/{titleRomaji}/{titleNative}  AniList title variants (fall back to
//     the main title until fetchCovers fills them in)
// Search sites are less fragile than deep title URLs (slugs/domains churn), so a
// {query}/{title} search template is the recommended shape.
// {ch} is the reading side's {ep} — the Sources paste flow writes it, so it has
// to be a token the builder knows, or a reading template is never recognised as
// one and the raw "{ch}" ends up in the address.
const SRC_TOKEN_RE=/\{(title|query|queryplus|slug|slug_|ep|ep2|ep3|episode|ch|ch2|ch3|chapter|titleenglish|titleromaji|titlenative|anilistid|malid)\}/i;
const SRC_SEARCH_RE=/\{(title|query|slug|titleenglish|titleromaji|titlenative|anilistid|malid)\}/i; // any non-episode token
function fillSourceTokens(template,a,ep){
  const t=linkTitle(a), enc=encodeURIComponent;
  const raw={ep:(ep||1),episode:(ep||1),ep2:String(ep||1).padStart(2,'0'),ep3:String(ep||1).padStart(3,'0'),
    ch:(ep||1),chapter:(ep||1),ch2:String(ep||1).padStart(2,'0'),ch3:String(ep||1).padStart(3,'0'),queryplus:streamSlug(slugTitle(a)).replace(/-/g,'+'),anilistid:a.aniId||'',malid:a.malId||''};  // verbatim ({ep2}=01, {ep3}=001, {queryplus}=attack+on+titan)
  // a.srcSlug is what the SITE calls this show, learned from a working link the
  // user set (see pvSetFromURL). It beats anything we can derive, because the
  // site's own spelling is the only one that's authoritative — "Initial D" is
  // "initial-d-first-stage" on one site and "initial_d" on the next.
  let _slug=(a&&a.srcSlug&&String(a.srcSlug).trim())||learnedSlugFor(a)||'';
  if(!_slug){
    // Before falling back to a title-derived guess, ask the feed what this site
    // actually calls it — that's the whole point of resolving it once.
    try{const h=srcHost(template);if(h)_slug=feedSlug(a,h)||'';}catch(e){}
  }
  if(!_slug){
    // Last resort: derive one. Match how this site spells the shows it has
    // already been taught, rather than always hyphen-plus-whatever-title-we-hold.
    let st=null; try{st=siteSlugStyle(srcHost(template));}catch(e){}
    const pick=(st&&st.which&&a[st.which])||slugTitle(a);
    _slug=streamSlug(pick);
    if(st&&st.sep==='_')_slug=_slug.replace(/-/g,'_');
  }
  const txt={title:t,query:t,slug:_slug,slug_:_slug.replace(/-/g,'_'),titleenglish:a.titleEn||t,titleromaji:a.titleRo||t,titlenative:a.titleNa||t}; // url-encoded ({slug_}=attack_on_titan)
  return String(template||'').replace(/\{(\w+)\}/g,(m,k)=>{
    const key=k.toLowerCase();
    if(key in raw)return String(raw[key]);
    // A slug learned from a real page can span path segments, and encoding its
    // separator turns /watch/id/name into /watch/id%2Fname — a 404 built out of
    // an address that worked. Encode each segment, keep the separators.
    if(key==='slug'||key==='slug_')return String(txt[key]).split('/').map(enc).join('/');
    if(key in txt)return enc(txt[key]);
    return m;   // unknown token → leave it untouched (don't silently blank it)
  });
}
// Build the in-frame URL for a custom source. With no token we open it as-is and let
// them navigate/search. No custom source → empty (default Watch opens those sites
// externally, never frames).
// WHERE THIS SHOW ACTUALLY IS.
//
// AniList carries externalLinks (this show's own page on each service) and
// streamingEpisodes (per-episode URLs the services publish themselves). Both
// are exact. Both beat anything derived from the title, because a search
// template can only ever guess and a slug guess is wrong the moment a site
// spells it differently.
function rememberOfficialLinks(a,d){
  if(!a||!d)return false;
  let changed=false;
  const svc={};
  ((d.externalLinks)||[]).forEach(function(l){
    if(!(l&&l.url))return;
    if(l.type&&l.type!=='STREAMING')return;
    let h=''; try{h=new URL(l.url).hostname.replace(/^www\./,'');}catch(e){return;}
    // AniList still carries http:// for some of these. Handing a plain-http
    // address to a service that only answers on https is a redirect at best and
    // a blocked load at worst, and it costs nothing to ask for the right one.
    if(h&&!svc[h])svc[h]=String(l.url).replace(/^http:\/\//i,'https://');
  });
  if(Object.keys(svc).length&&JSON.stringify(svc)!==JSON.stringify(a.svc||{})){a.svc=svc;changed=true;}
  const eu={};
  ((d.streamingEpisodes)||[]).forEach(function(e){
    if(!(e&&e.url&&e.title))return;
    // "Episode 12 - The Night Sky" / "Ep. 12" / "E12"
    const m=/(?:episode|ep\.?|e)\s*(\d{1,4})\b/i.exec(String(e.title));
    if(m)eu[+m[1]]=String(e.url).replace(/^http:\/\//i,'https://');
  });
  if(Object.keys(eu).length&&JSON.stringify(eu)!==JSON.stringify(a.epUrl||{})){a.epUrl=eu;changed=true;}
  return changed;
}
// The best address we can give for this title at this episode, or '' if we only
// have guesses. `exact` says whether it addresses the EPISODE or just the show,
// which decides whether coming back should offer to mark it watched.
function officialWatch(a,ep){
  if(!a)return null;
  // THE SOURCE THAT IS SET IS THE SOURCE.
  //
  // This used to fall back to "any official page we happen to know", which in
  // practice meant Crunchyroll, because that is who publishes most of these
  // links. So a person who had deliberately chosen where to watch pressed Watch
  // and was sent somewhere else entirely. A better address is only better if it
  // is the same service they picked; anywhere else is not an improvement, it is
  // the app overruling a setting. Same rule for the per-episode URLs, which are
  // nearly all Crunchyroll's: worth using when that IS the source, and never
  // otherwise.
  let want=''; try{want=String(srcHost(effectiveSource(a))||'').replace(/^www\./,'');}catch(e){}
  if(!want)return null;
  const here=u=>{try{return String(new URL(u).hostname||'').replace(/^www\./,'').toLowerCase()===want.toLowerCase();}catch(e){return false;}};
  const eu=a.epUrl&&a.epUrl[ep];
  if(eu&&here(eu))return {url:eu,exact:true};
  if(a.svc&&a.svc[want])return {url:a.svc[want],exact:false};
  return null;
}
function streamURL(a,epOverride){
  const ep=(epOverride>0?epOverride:watchEpisode(a)), src=effectiveSource(a);
  // A link the user pinned for this show is still the last word — they set it
  // deliberately. Below that, an address the service published beats one this
  // app assembled out of the title.
  if(!(a&&a.srcUrl&&String(a.srcUrl).trim())){
    const off=officialWatch(a,ep);
    if(off&&off.url)return {url:off.url, ep:off.exact?ep:null};
  }
  if(!src) return {url:'', ep};
  if(SRC_TOKEN_RE.test(src)){
    const u=fillSourceTokens(src,a,ep);
    // A hole in the path means we're addressing an episode we can't actually
    // name. Landing on the site's search for the right show beats landing on a
    // 404 for the wrong URL, and it's one tap from there.
    if(srcURLBroken(u))return {url:findUrl(a), ep:null};
    return {url:u, ep};
  }
  // A BARE ADDRESS IS STILL A SITE WE MAY KNOW. customServiceURL() learned this
  // and streamURL() -- the path the Watch button and the preview actually use
  // for the global source -- did not: it returned a tokenless source untouched,
  // so setting `miruro.tv` as your source opened miruro's front page and left
  // you to search by hand. If this app knows how the site spells a search, that
  // is where Watch goes; if it does not, the front page is the honest answer
  // and the preview says so in red.
  const rule=siteRuleFor(src);
  if(rule)return {url:fillSourceTokens(rule,a,ep), ep:null};
  return {url:src, ep:null}; // a site nobody has taught it: open it as-is
}
// The site's search for this exact title — the recovery when a deep-link 404s.
// An address is only worth opening if every token actually resolved. Two ways it
// silently doesn't: an id we never fetched fills in as empty and leaves a hole in
// the path (/watch//one-piece), and a token the builder doesn't know is left
// alone on purpose, braces and all. Both are a guaranteed 404, and both used to
// be handed to the browser as though they were a real link. One check, and the
// caller falls back to the site's own search instead of a dead page.
function srcURLBroken(u){
  if(!u)return true;
  if(/\{[a-z0-9_]+\}/i.test(u))return true;
  try{return /\/\//.test(new URL(u).pathname);}catch(e){return true;}
}
function findUrl(a){
  const src=effectiveSource(a);
  // NO SITE OF YOUR OWN IS NOT NOWHERE TO GO.
  //
  // This returned 'about:blank', and every caller treats what it returns as an
  // address. On the official app that went straight to the bridge, which can
  // only open http(s), so pressing Start Watching produced "That link can't be
  // opened" on a screen whose own button read "Episode 1 -> Miruro" — the label
  // asked the free route, this asked only your own source, and they disagreed.
  // The free route is what the button names, so it is what this returns, and
  // when there is genuinely nothing it returns nothing, which every caller
  // already handles.
  if(!src){ const d=freeDefault(); return d?customServiceURL(d,a):''; }
  // Episode 1 was hardcoded here, so the recovery from a bad deep link on a show
  // you're 214 episodes into opened episode 1 of it. If the template addresses an
  // episode at all, it should address the one you're actually on.
  if(SRC_SEARCH_RE.test(src)){
    const u=fillSourceTokens(src,a,watchEpisode(a)||1);
    if(!srcURLBroken(u))return u;
  }
  try{return new URL(src.replace(/\{[^}]+\}/g,'x')).origin;}catch{return src;}   // {ep}-only/plain → the site's homepage, so its own search is at hand
}
// Preview what the current source template resolves to — so you can see (and fix) a
// bad URL before ever hitting a 404. Samples a real watching title if you have one.
function testSource(){
  const raw=(document.getElementById('srcCustom')||{}).value||'';
  const v=raw.trim()||streamSource();
  const out=document.getElementById('srcTest'); if(!out)return;
  if(!v){out.style.display='block';out.textContent='Enter a site or template first.';return;}
  const sample=anime.find(a=>kindOf(a)==='watch'&&a.status==='watching'&&a.aniId)
    ||anime.find(a=>kindOf(a)==='watch'&&a.aniId)
    ||{title:'Cowboy Bebop',titleEn:'Cowboy Bebop',titleRo:'Cowboy Bebop',titleNa:'カウボーイビバップ',aniId:1,malId:1,epTotal:26,ep:0};
  const built=SRC_TOKEN_RE.test(v)?fillSourceTokens(v,sample,watchEpisode(sample)||1):v;
  out.style.display='block';out.textContent=`For “${sample.title}”:\n${built}`;
}
// Open whatever's playing in the browser — the escape hatch when a source won't frame.
function pvOpenExternal(){
  const a=anime.find(x=>x.id===pvReturnId); if(!a){toast('Nothing to open');return;}
  const u=(streamURL(a).url)||findUrl(a);
  // Leaving for the browser mid-episode still counts as watching it — the other
  // hand-off paths arm this, and this one didn't, so progress silently stalled
  // for exactly the sources that can only be watched out there.
  try{armExternalWatch(a,(typeof pvWatchEp!=='undefined'&&pvWatchEp)||watchEpisode(a)||1);}catch(e){}
  // Reaching for the browser while the blank panel is up is the clearest signal
  // there is that this host won't frame — clearer than any timer.
  const blocked=document.getElementById('pvBlocked');
  if(blocked&&blocked.classList.contains('on'))noteFrame(srcHost(effectiveSource(a)||u),false);
  if(u&&u!=='about:blank')openExternal(u);
}
// Episode-grid tap: open the episode on your source AND move your progress to it —
// advance-only, so tapping an earlier one to rewatch never rewinds your place.
function watchEpAt(id,ep){
  const a=anime.find(x=>x.id===id); if(!a) return;
  const blocked=noSourceMode()&&!(a.srcUrl&&String(a.srcUrl).trim());   // can't actually watch → leave progress alone
  if(!blocked&&ep>0){
    const pos=Math.max(0,ep-1);                                          // so tapped ep N reads as your next/current
    if(pos>(a.ep||0)){a.ep=a.epTotal?Math.min(pos,a.epTotal):pos;if(a.status==='plan')a.status='watching';touch(a);save();}
  }
  watchAnime(id,ep);
}
// THE EPISODE, NOT JUST THE SHOW.
//
// streamingEpisodes carries the service's own URL for each episode, and for an
// ordinary show it is complete — Attack on Titan 25 of 25, Demon Slayer 26 of
// 26. It cannot ride along with the library-wide links pass, because it returns
// an object per episode and one long-running show would drag a four-figure list
// into a query covering fifty titles. But for ONE show, at the moment somebody
// has actually decided to watch it, it is a single cheap request.
//
// So the first Watch on a show buys its episode list once, and every Watch
// after that is already answered. Very long shows are partial at the far end —
// AniList holds 69 of One Piece's thousand-plus — and those fall back to the
// show's own page, which is still the show rather than a search for its name.
async function ensureEpisodeLinks(a,ep){
  if(!a||!a.aniId)return;
  if(a.epUrl&&a.epUrl[ep])return;        // this one is already known
  if(a.epTried)return;                   // asked once; the answer does not change per press
  try{
    const q='query($id:Int){Media(id:$id,type:ANIME){id externalLinks{site url type} streamingEpisodes{title site url}}}';
    // NOTHING HERE IS ALLOWED TO HOLD UP THE TAP.
    //
    // This runs between pressing Watch and anything happening, so a request that
    // hangs is a Watch button that does nothing — on a bad connection, or behind
    // a captive portal, the press would simply be swallowed. A better address is
    // worth a moment; it is not worth the action. Two and a half seconds, then
    // open with what we already know.
    // Aborting is asked for, but not relied on: abort only helps if whatever is
    // answering honours the signal, and a request that never settles at all is
    // exactly the case this guards. So the wait is a race — after 2.5s we carry
    // on regardless of what the other side is doing.
    const ctl=(typeof AbortController!=='undefined')?new AbortController():null;
    let bail;
    const timeout=new Promise(res=>{bail=setTimeout(()=>{try{ctl&&ctl.abort();}catch(e){}res(null);},2500);});
    let r;
    try{
      r=await Promise.race([
        fetch('https://graphql.anilist.co',{method:'POST',
          headers:{'Content-Type':'application/json','Accept':'application/json'},
          body:JSON.stringify({query:q,variables:{id:+a.aniId}}),
          signal:ctl?ctl.signal:undefined}),
        timeout]);
    }finally{clearTimeout(bail);}
    if(!r||!r.ok)return;                 // down, slow or rate-limited: unstamped, so the next press retries
    const d=await r.json();
    if(d&&d.errors)return;
    const m=d&&d.data&&d.data.Media;
    // Stamped only on an answer. A show AniList lists no episodes for is a real
    // answer and must not be re-asked on every press; a failed request is not.
    a.epTried=1;
    let ch=true; try{ rememberOfficialLinks(a,m); }catch(e){ ch=false; }
    if(ch)save();
  }catch(e){}
}
// Where a hand-off actually lands, said accurately, because the two builds do
// genuinely different things and the copy described only the worse one.
//
// A site behind a bot check, or one sending X-Frame-Options, cannot be an
// IFRAME — that is the site's position and no amount of trying changes it. But
// neither restriction touches a TOP-LEVEL load, and that is what the official
// app does: openExternal hands the address to the native bridge, which opens a
// full-screen web view inside WatchList, carrying the same cookies and sign-ins
// as the main view. Nothing leaves. Telling somebody it "won't play inside the
// app" while it plays inside the app is how a working feature reads as broken.
//
// On the web there is no equivalent and there cannot be: a page cannot host a
// site that refuses to be framed, so a tab is the browser's answer, not ours.
function handoffWord(){
  return (typeof IS_NATIVE!=='undefined'&&IS_NATIVE)?'in a tab inside WatchList':'in a new tab';
}
function framesHere(){ return !(typeof IS_NATIVE!=='undefined'&&IS_NATIVE); }
async function watchAnime(id,epArg){
  const a=anime.find(x=>x.id===id); if(!a) return;
  // A TITLE YOU TYPED IS STILL A TITLE. This refused anything without an AniList
  // id, and the message blamed the wrong thing: "Watch is for anime only", said
  // about an anime. Type a name into Add, tap Add to List without running the
  // database lookup, and the entry you get back cannot be watched at all --
  // Watch does nothing and tells you it is the wrong kind of thing.
  //
  // The id was never what Watch needs. Every route below works from the title:
  // the default source searches for it, a custom source fills {title}/{slug}
  // with it, a learned template addresses it. The id buys the OFFICIAL links
  // and the airing schedule, and whereToWatch() already returns nothing without
  // one instead of failing. So the gate is the kind, which is the thing the
  // message was actually about.
  if(kindOf(a)!=='watch'){toast('Watch is for anime only');return;}
  if(!a.title||!String(a.title).trim()){toast('This entry has no title to look up');return;}
  // v1 public has no player and no sources to set, so everything below this is a
  // dead end here -- it would ask for a source and then refuse to open the sheet
  // that sets one. Watch means "where can I watch this": the official links.
  if(typeof V1_PUBLIC!=='undefined'&&V1_PUBLIC){ try{ routeFree(a,epArg); }catch(e){} return; }
  if((noSourceMode()||!effectiveSource(a)&&!freeDefault())&&!(a.srcUrl&&String(a.srcUrl).trim())){showNoSourcePrompt();return;}   // no source chosen (and no per-title pin) → prompt
  const reqEp=(epArg>0?epArg:0);   // a specific episode (from the episode list) or 0 = "next up"
  // One request, the first time this show is watched, so the address below can
  // name the episode instead of the series.
  try{ await ensureEpisodeLinks(a,(reqEp||watchEpisode(a)||1)); }catch(e){}
  // Source resolution: a per-title pinned link (a.srcUrl) wins; else the global
  // custom source; else the default route. A pin/custom source with {ep} plays
  // in-frame; a bare preset opens in the browser.
  const src=effectiveSource(a);
  // Same rule, the path that matters most: below here the web build may load the
  // source inside pvFrame and inject a resume script into that page. The native
  // build opens it in Safari instead and tracks progress by time away, exactly as
  // every other external hand-off already does.
  if(typeof IS_NATIVE!=='undefined'&&IS_NATIVE){
    const u=findUrl(a);
    if(!u){showNoSourcePrompt();return;}
    const _ep=(reqEp>0?reqEp:watchEpisode(a)||1);
    // Only once it has gone. Arming marks you as away and counts the episode on
    // your return; the card names where you went. Neither is true of a press
    // that opened nothing.
    if(!openExternal(u))return;
    try{armExternalWatch(a,_ep,wentToSearch(a,u));}catch(e){}
    try{tap('tap');launchFX(a,_ep,sourceName());}catch(e){}
    return;
  }
  // Auto-routing now runs on BOTH builds. It used to be official-app only,
  // which left web users with a single hardcoded free-search default — no way to
  // reach their own services, and no inline player. Nothing here is native-only:
  // it's official links, the user's own services, and a licensed YouTube embed.
  if(!src){ await routeFree(a,epArg); return; }
  // ONE RULE, both paths: if the source is embeddable it plays inline; otherwise
  // it opens in the browser and we track progress by time-away. Previously a
  // custom source always framed and a preset always opened, so the same "watch"
  // behaved differently depending on which settings field had been filled in —
  // and a custom source that blocked framing (TVING, Prime, Wavve…) just showed
  // a black rectangle with no way back to the show.
  const ep0=reqEp||watchEpisode(a);
  // Stay in WatchList wherever the web allows it. A site that sends
  // X-Frame-Options / frame-ancestors genuinely cannot be rendered inside another
  // page — that's the browser refusing, not something we can code around — so the
  // player watches for a frame that never paints and offers the browser then.
  // Only the built-in presets (which we know refuse framing) go straight out.
  // "Own" has to mean a site the PERSON supplied, not merely a source being set.
  // Selecting one of the built-in services wrote its URL into the same setting,
  // which flipped this true — so the app then tried to frame Peacock or Plex,
  // sites the comment directly below already says refuse framing. The result was
  // a blank rectangle, an eight-second wait, and then the browser anyway. A
  // preset is a preset whether or not it happens to be the active one.
  const _preset=u=>{const t=String(u||'').trim();
    return !!t&&(WATCH_PRESETS.some(x=>x.url===t)||(typeof PAID_SERVICES!=='undefined'&&PAID_SERVICES.some(x=>x.url===t)));};
  const _own=!!String(src||'').trim()&&!_preset(src)&&srcPlayable(src);
  // Your own source still gets the player — that's where the sandbox is. But if
  // THIS host has already proved twice that it refuses to be framed, opening it
  // there only buys you a blank rectangle and an eight-second wait, so it goes
  // straight out. One session that works clears the record and it frames again.
  // Measured headers beat the local ledger: the ledger only ever recorded
  // guesses, and the one client-side test available was proved unreliable
  // (a blocked frame is indistinguishable from a loaded one). 'unknown' is not
  // a refusal — those get framed like anything else.
  const _vh=srcHost(src);
  const _refuses=(_own&&framesVerdict(_vh)==='blocked'||challengeHost(_vh))&&!embedTarget(streamURL(a,ep0).url||src);
  if(_refuses){
    armExternalWatch(a,ep0||1);
    openExternal(streamURL(a,ep0).url||launchURL(a,ep0));
    try{tap('tap');launchFX(a,ep0,sourceName());}catch(e){}
    // Name the reason. "Won't play inside the app" reads as the app failing at
    // something it should manage; a bot check that refuses to run in a frame is
    // a decision the site made, and knowing that is the difference between a
    // fault you keep retrying and a fact you stop fighting.
    // This is an explanation, not a status blip — it has to outlast a glance, so
    // it holds ~8s instead of the default ~2s a "saved" toast gets.
    toast(challengeHost(_vh)
      ? `${sourceName()} runs a bot check that can't work in an embedded frame — opening it ${handoffWord()}`
      : `${sourceName()} refuses to be embedded — opening it ${handoffWord()}`, 8000);
    return;
  }
  if(!_own&&!embedTarget(streamURL(a,ep0).url||src)){
    const _u=launchURL(a,ep0);
    armExternalWatch(a,ep0||1,wentToSearch(a,_u));
    openExternal(_u);
    try{tap('tap');launchFX(a,ep0,sourceName());}catch(e){}
    toast(`Opening ${sourceName()} for “${a.title}”`);
    return;
  }
  // EMBEDDABLE source → immersive in-app player (WatchList chrome, in-frame search)
  pvReturnId=id;
  const ep=ep0;
  pvWatchEp=ep;   // the episode we opened, so we can save progress on the way out
  pvOpenTime=Date.now();   // how long they stay is our only signal that they watched
  document.getElementById('pvTitle').innerHTML=escH(a.title)+(ep?` <span class="pv-ep">Ep ${ep}</span>`:'');
  const ext=document.getElementById('pvExt');
  // The deep-link 404s when our slug ≠ the site's (romaji, a variant, season markers)
  // and we can't detect that across the frame — so this loads the site's SEARCH for
  // the exact title IN-FRAME: one tap to the right result, no typing, no leaving.
  ext.onclick=()=>{const f=document.getElementById('pvFrame');const _u=findUrl(a);applyFrameSandbox(f,_u);f.src=_u;pvCanNav=false;renderPvNav(null);};
  const f=document.getElementById('pvFrame');
  document.getElementById('playerView').classList.add('on');
  try{document.documentElement.classList.add('watching');}catch(e){}
  // Hand the resume point to the shell BEFORE the frame loads, so the script it
  // injects into the site carries the position and can seek the moment the
  // player has metadata. Nothing here touches the site: the app can't reach a
  // cross-origin player, only the shell that owns the web view can.
  pvSetResume((a.pos&&a.posEp===ep&&canResumeHere(a))?a.pos:0);
  // binge controls light up only when the source can address a specific episode
  pvCanNav=!!ep&&/\{ep(isode)?\}/i.test(src);
  renderPvNav(a);
  // Only custom {ep} sources reach here (default Watch opened the site externally
  // above), so this is always the user's own embeddable player URL.
  f.src=streamURL(a,ep).url;
  _pvSpell=0; pvOfferFix();
  pvWatchBlocked(f);
  savePvSession(id,ep,'watch');   // survive an iOS background/reload mid-stream
}
// A frame the site refused to render looks exactly like one that's still loading,
// and cross-origin rules mean we can't inspect it to tell them apart. So: hide the
// escape hatch, and reveal it only if nothing has painted after a fair wait.
// Sites disagree about what a show is called: AniList's romaji, its English
// title, and the site's own slug are often three different strings. Rather than
// guess once and dead-end on a 404, this cycles the title variants through the
// same template — one tap per attempt, no typing, no leaving the player.
let _pvSpell=0;
function pvTrySpelling(){
  const a=anime.find(x=>x.id===pvReturnId); if(!a){toast('Nothing open');return;}
  const variants=[['auto',a.title],['romaji',a.titleRo],['english',a.titleEn],['native',a.titleNa]]
    .filter(v=>v[1]&&String(v[1]).trim());
  if(variants.length<2){pvSearchHere();return;}      // nothing else to try
  _pvSpell=(_pvSpell+1)%variants.length;
  const [label,title]=variants[_pvSpell];
  // Swap the title this ONE lookup uses, build the URL, then put it back.
  const real=a.title; a.title=title;
  let url=''; try{url=streamURL(a,pvWatchEp||1).url;}finally{a.title=real;}
  if(!url){pvSearchHere();return;}
  (function(){const _f=document.getElementById('pvFrame');applyFrameSandbox(_f,url);_f.src=url;})();
  toast(`Trying “${title}”`);
}
// ─── "THIS IS THE RIGHT PAGE" ───────────────────────────────────────────────
// When the deep link misses, the fix is one fact we can't obtain ourselves: what
// the SITE calls this show. A cross-origin frame won't tell us its address — the
// browser forbids it — so the user hands it over once, and it sticks forever.
//
// Two things get learned from that one paste:
//   • the show's slug on this site  → every future episode of it resolves
//   • the URL's shape, if it differs → the template itself is corrected
function pvSetPrompt(){
  const a=anime.find(x=>x.id===pvReturnId); if(!a){toast('Nothing open');return;}
  const box=document.getElementById('pvSet'); if(!box)return;
  document.getElementById('pvWrong').classList.remove('on');
  document.getElementById('pvSetTitle').textContent=`Where is “${a.title}” on this site?`;
  const inp=document.getElementById('pvSetIn'); if(inp)inp.value='';
  const nm=document.getElementById('pvSetName'); if(nm)nm.value='';
  box.classList.add('on');
  // Focus the name field — that's the short path now; the address box is the fallback.
  try{(nm||inp).focus();}catch(e){}
}
// The frame is cross-origin, so WatchList can never read what page you navigated
// to inside it — that's a browser boundary, not a missing feature. But you can
// SEE the name on screen, and the name is the only part we actually need: it
// becomes the slug every future episode link is built from. So type what the
// site calls it and skip the address entirely.
function pvSetFromName(){
  const a=anime.find(x=>x.id===pvReturnId); if(!a){toast('Nothing open');return;}
  const isRead=kindOf(a)==='read';
  const raw=((document.getElementById('pvSetName')||{}).value||'').trim();
  if(!raw){toast('Type the name as this site spells it');return;}
  // Accept a slug, a title, or a whole URL pasted in the wrong box.
  let name=raw;
  try{if(/^https?:\/\//i.test(raw)){const segs=new URL(raw).pathname.split('/').filter(Boolean);name=segs[segs.length-1]||raw;}}catch(e){}
  const slug=streamSlug(name.replace(/[_-]?(ep|episode)[-_]?\d+$/i,''));
  if(!slug){toast('Couldn\u2019t make a name out of that');return;}
  const tpl=(isRead?effectiveReadSource(a):effectiveSource(a))||'';
  a.srcSlug=slug;
  setLearnedSlug(a,slug,tpl);
  try{save();}catch(e){}
  const box=document.getElementById('pvSet'); if(box)box.classList.remove('on');
  toast(`Got it \u2014 \u201c${a.title}\u201d is \u201c${slug}\u201d here`);
  const fixed=isRead?readURL(a,pvWatchEp||0):streamURL(a,pvWatchEp||1).url;
  if(fixed){const _f=document.getElementById('pvFrame');applyFrameSandbox(_f,fixed);_f.src=fixed;}
}
