// ─── UPDATES ────────────────────────────────────────────────────────────────
// The app's whole history, read live from the public repo. Nothing is stored in
// this file, so the log can never drift out of date — and 300+ entries cost the
// download nothing. 100 commits a page, oldest kept until you ask for more.
const UPD_REPO='theteknojunkie456/anime-list';
let _updPage=0,_updRows=[],_updEnd=false,_updLoading=false;
// What kind of change it was, read off how the commit describes itself. First
// match wins, so the specific patterns sit above the catch-alls.
const UPD_KINDS=[
  // Repo plumbing first. It used to fall through to the catch-all and get
  // announced as a Feature: "Delete index.html" and "Add .nojekyll to skip
  // Jekyll processing" both read as things the app had gained.
  [/^(ci|chore|aider)\b|nojekyll|readme|gitignore|workflow|deploy|pipeline|organi[sz]e repo|^add files via upload$|^(add|delete|rename|move) [\w./-]+$/i,'Build'],
  [/^(fix|hotfix)\b|un-?break|crash|blank screen|no longer|revert/i,'Fix'],
  [/\bios\b|iphone|testflight|app ?store|xcode|swift|native app|official app|broadcast ext/i,'iOS'],
  // "lock" on its own tagged a keyboard change as Security, because the subject
  // happened to end "none of it past the lock". A word that common needs its
  // noun attached before it means anything.
  [/security|harden|xss|escape|face ?id|touch ?id|lock screen|locked list|password|passkey|encrypt|admin gate/i,'Security'],
  [/party|watch ?together|turn\b|stun|webrtc|jitsi|voice|screen-?share/i,'Party'],
  [/perf|speed|lag|faster|storage|cache|hydrat/i,'Speed'],
  [/theme|polish|spacing|layout|brand|icon|glow|vignette|declutter|sheet|nav\b/i,'Polish'],
];
function updKind(msg){for(const[re,name]of UPD_KINDS)if(re.test(msg))return name;return 'Feature';}
// A commit that opts out of CI is a scheduled job, not a change anybody asked
// for — chapter-count refreshes run nightly and filled whole days of the feed
// with the same line. The marker was also being printed: rows read "Chapter
// counts: refresh [skip ci]", which is build notation in front of a reader who
// has never seen a build.
const UPD_SKIP=/\[(skip ci|ci skip)\]/i;
const UPD_COL={Fix:'#ff6b6b','iOS':'#8b7cff',Security:'#ffc857',Party:'#4ecdc4',Speed:'#5bc8af',Polish:'#b3a8ff',Build:'var(--t3)',Feature:'var(--a)'};
async function loadUpdates(){
  const box=document.getElementById('updList');
  if(!box||_updLoading||_updEnd&&_updRows.length)return;
  if(_updRows.length){renderUpdates();return;}                 // already loaded once
  _updLoading=true; box.innerHTML='<p class="ai-desc">Loading the history…</p>';
  try{ await updFetchPage(); }
  catch(e){ box.innerHTML='<p class="ai-desc">Couldn’t reach GitHub just now.</p>'; _updLoading=false; return; }
  _updLoading=false; renderUpdates();
}
async function updFetchPage(){
  const r=await fetch(`https://api.github.com/repos/${UPD_REPO}/commits?per_page=100&page=${_updPage+1}`,{headers:{Accept:'application/vnd.github+json'}});
  if(!r.ok)throw new Error('http '+r.status);
  const list=await r.json();
  if(!Array.isArray(list)||!list.length){_updEnd=true;return;}
  _updPage++;
  if(list.length<100)_updEnd=true;
  for(const c of list){
    const full=((c.commit||{}).message||'').trim();
    const title=full.split('\n')[0];
    if(/^Merge (pull request|branch)/i.test(title))continue;    // plumbing, not progress
    if(UPD_SKIP.test(full))continue;                            // a scheduled job, not a change
    // Tag off the subject line only. Reading the body mislabels things — a
    // commit that merely *mentions* iOS or the lock screen isn't iOS work.
    _updRows.push({t:title,d:((c.commit||{}).author||{}).date||'',k:updKind(title)});
  }
}
async function updMore(){
  if(_updLoading||_updEnd)return;
  const btn=document.getElementById('updMoreBtn');
  if(btn){btn.disabled=true;btn.textContent='Loading…';}
  _updLoading=true;
  try{ await updFetchPage(); }catch(e){}
  _updLoading=false; renderUpdates();
}
// Grouped by day, newest first — the shape you actually read a changelog in.
function renderUpdates(){
  const box=document.getElementById('updList');if(!box)return;
  const cnt=document.getElementById('updCount');
  if(cnt)cnt.textContent=_updRows.length+(_updEnd?'':'+');
  const days=[];
  for(const row of _updRows){
    const day=(row.d||'').slice(0,10);
    if(!days.length||days[days.length-1].day!==day)days.push({day,rows:[]});
    days[days.length-1].rows.push(row);
  }
  const fmt=d=>{try{return new Date(d+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});}catch{return d;}};
  box.innerHTML=days.map(g=>`<div class="upd-day">${escH(fmt(g.day))}<span class="upd-day-n">${g.rows.length}</span></div>`
      +g.rows.map(r=>`<div class="upd-row"><span class="upd-kind" style="color:${UPD_COL[r.k]||'var(--a)'};border-color:${UPD_COL[r.k]||'var(--a)'}33">${escH(r.k)}</span><span class="upd-txt">${escH(r.t)}</span></div>`).join('')
    ).join('')
    +(_updEnd?`<p class="ai-desc" style="text-align:center;margin:12px 0 2px">That’s day one — ${_updRows.length} changes in all.</p>`
             :`<button class="parse-btn" id="updMoreBtn" style="margin-top:12px" onclick="updMore()">Load older</button>`);
}
let _memT=null;
// Hand a member the setup they would otherwise have to be talked through.
//
// The admin already knows which sources this person should be on; the person
// opening a blank app does not. This sends the CURRENT device's source settings
// to theirs, to be applied the next time it checks in.
//
// It sends settings, never a list. There is no version of this that writes what
// somebody is watching.
function setupKeysFromHere(){
  const out={};
  const want=['wl_sources','wl_src_pref','wl_src_hidden','wl_my_services'];
  try{
    const st=store()||localStorage;
    want.forEach(k=>{const v=st.getItem(k);if(typeof v==='string')out[k]=v;});
  }catch(e){}
  return out;
}
async function provisionMember(deviceId,name,btn){
  const keys=setupKeysFromHere();
  const n=Object.keys(keys).length;
  if(!n){toast('This device has no sources set to copy');return;}
  askConfirm({
    title:'Set up '+(name||'this device')+'?',
    msg:'Sends the '+n+' source setting'+(n===1?'':'s')+' from THIS device to theirs. '+
        'It applies once, the next time their app checks in, and only if they have not already been set up. '+
        'Their list is never touched.',
    yes:'Send setup',
    onYes:async()=>{
      if(btn)btn.textContent='Sending\u2026';
      try{
        const r=await adminCall('/setup-set',{deviceId,keys});
        toast(r&&r.ok?('Setup sent \u2014 '+(r.staged||n)+' settings waiting'):'Could not send that');
      }catch(e){toast('Could not reach the network');}
      if(btn)btn.textContent='Set up';
      try{loadMembers();}catch(e){}
    }
  });
}
// One row open at a time. Opening a second closes the first, because two sets of
// Remove buttons on screen is the thing this was meant to stop.
function admRowToggle(id,ev){
  try{ev.stopPropagation();}catch(e){}
  const el=document.getElementById('amr-'+id);
  if(!el)return;
  const was=el.classList.contains('open');
  try{document.querySelectorAll('.adm-row.open').forEach(r=>r.classList.remove('open'));}catch(e){}
  if(!was)el.classList.add('open');
  try{tap('tick');}catch(e){}
}
async function loadMembers(){
  const box=document.getElementById('adminMembers');if(!box)return;
  clearTimeout(_memT);
  let r;try{r=await adminCall('/members');}catch{box.innerHTML='<p class="ai-desc">Couldn’t reach the network.</p>';return;}
  if(!r||!r.ok){box.innerHTML='<p class="ai-desc" style="color:var(--danger,#ff6b6b)">'+(r&&r.error==='unauthorized'?'Wrong admin token.':'Error loading members')+'</p>';if(r&&r.error==='unauthorized'){setAdminToken('');setTimeout(renderAdmin,900);}return;}
  // The badge sits under a heading that says Members and the roster below it is
  // headed Members too — but these are different numbers. `approved` counts
  // DEVICES, and so does the cap that rejects the next join, while the roster is
  // one row per person. So an admin read "Members 27/50" above "Members (21)" and
  // had no way to tell which one the cap was about. It is about devices: say so.
  const cnt=document.getElementById('adminCount');if(cnt)cnt.textContent=`${r.approved}/${r.cap} devices`;
  const cap=document.getElementById('capIn');if(cap&&!cap.value)cap.value=r.cap;
  const devs=r.devices||[];
  // ONE ROW PER PERSON, not per device. Rejoining deliberately leaves the old
  // row in place — deleting it is what used to sign people out, because a phone
  // and a laptop share one code and each would steal the record from the other.
  // That trade is right, and this is the bill for it: a roster of the same
  // handful of people several times over.
  //
  // The friend code is the identity that actually travels — it lives in the
  // synced settings, so every device one person signs into ends up carrying the
  // same one. Falling back to the name catches the older rows that predate it.
  // Same cloud key, same account — that is what the key is for, so it is the
  // first thing asked. The server sends a hash of it rather than the code
  // itself, because the code restores a whole library and this answer is going
  // to a browser. Friend code and then name are fallbacks for rows that predate
  // the hash; they backfill on each device's next daily check-in.
  const personKey=d=>{
    const ac=String(d.acct||'');
    if(/^[a-f0-9]{8,32}$/.test(ac))return 'a:'+ac;
    const fc=String(d.fcode||'');
    if(/^[A-Za-z0-9]{10,64}$/.test(fc))return 'f:'+fc;
    const nm=String(d.alias||d.name||'').trim().toLowerCase();
    return nm&&nm!=='(existing)'?'n:'+nm:'d:'+d.id;
  };
  const strongKey=d=>{const k=personKey(d);return k[0]==='a'||k[0]==='f'?k:'';};
  const dispName=d=>String(d.alias||d.name||'').trim().toLowerCase();
  const byPerson=list=>{
    const m=new Map();
    for(const d of list){const k=personKey(d);if(!m.has(k))m.set(k,[]);m.get(k).push(d);}
    // Rows old enough to carry no identity at all cannot be matched on anything
    // but their name, and leaving them stranded shows the same person twice —
    // which is the whole complaint. If a nameless-key group's name matches a
    // group that does have a real identity, it is that person's older device.
    const named=new Map();
    for(const [k,ds] of m) if(k[0]==='a'||k[0]==='f'){const n=dispName(ds[0]); if(n&&!named.has(n))named.set(n,k);}
    for(const [k,ds] of [...m]){
      if(k[0]==='a'||k[0]==='f')continue;
      const host=named.get(dispName(ds[0]));
      if(host&&m.has(host)){m.get(host).push(...ds);m.delete(k);}
    }
    return [...m.values()].map(ds=>{
      // The device seen most recently speaks for the person: its presence dot and
      // its name are the current ones.
      ds.sort((a,b)=>(b.lastSeen||0)-(a.lastSeen||0));
      const head=Object.assign({},ds[0]); head._all=ds; return head;
    });
  };
  const pending=byPerson(devs.filter(d=>d.status==='pending')),
        approved=byPerson(devs.filter(d=>d.status==='approved')),
        denied=byPerson(devs.filter(d=>d.status==='denied'));
  // SEVENTEEN ROWS, FOUR BUTTONS EACH, AND TWO OF THEM DESTRUCTIVE.
  //
  // Every action was on screen for every member at once, which made the roster a
  // wall of buttons rather than a list of people — and put "Remove all 3" at the
  // same weight as everything else, seventeen times over. A list you have to read
  // past to find anyone is not a list.
  //
  // The row is a person now: who they are, and one line of plain fact about them.
  // The actions are one tap away, on the row you actually meant. The dates said
  // "4h ago · 60d ago" with nothing to say which was which, so they say it.
  const row=(d,actions)=>`<div class="src-opt adm-row" id="amr-${escH(d.id)}">
    <div class="adm-head">
      <div class="adm-who" onclick="adminRenameDevice('${jsq(d.id)}','${jsq(memberLabel(d))}')">
        <div class="src-name">${presDot(d)}${escH(memberLabel(d)||'Unnamed · tap to name')}${d.alias&&realMemberName(d.name)&&d.alias!==d.name?` <span class="src-tag">${escH(d.name)}</span>`:''}</div>
        <div class="src-sub">${presText(d)}${d.joinedAt?' · joined '+when(d.joinedAt):''}${(d._all&&d._all.length>1)?` · ${d._all.length} devices`:''}${d.source?' · heard: '+escH(d.source):''}${d.invite?' · invite':''}</div>
      </div>
      <button class="adm-more" onclick="admRowToggle('${jsq(d.id)}',event)" aria-label="Actions for this member">${icon('settings')}</button>
    </div>
    <div class="adm-acts">${actions}</div></div>`;
  // A person is their devices. Removing one row of three leaves them on the
  // roster twice and looks like the button did nothing, so every action takes
  // the whole set.
  const ids=d=>(d._all||[d]).map(x=>x.id).join(',');
  // Somebody already on the roster, asking again from a wiped device, looks
  // identical to a stranger — which is exactly how it looked when Faiz's own key
  // was refused. If the account is already approved, say whose it is.
  const known=new Set();
  approved.forEach(p=>(p._all||[p]).forEach(d=>{const k=strongKey(d);if(k)known.add(k);}));
  const back=d=>{
    const hit=(d._all||[d]).map(strongKey).find(k=>k&&known.has(k));
    if(!hit)return '';
    const who=approved.find(p=>(p._all||[p]).some(x=>strongKey(x)===hit));
    return `<span class="src-tag">${escH(who?(memberLabel(who)||'a member'):'a member')} again</span>`;
  };
  const ap=d=>`<button class="src-chip on" onclick="adminDecideAll('${jsq(ids(d))}','approve')">Approve</button>`;
  const dn=d=>`<button class="src-chip" onclick="adminDecideAll('${jsq(ids(d))}','deny')">Deny</button>`;
  // Sends this device's source settings to theirs, to land the next time their
  // app checks in. Offered on anyone approved, because the common case is exactly
  // somebody who has just been let in and has not opened it yet.
  const setup=d=>`<button class="src-chip" onclick="provisionMember('${jsq(d.id)}','${jsq(memberLabel(d)||'')}',this)">${icon('settings')} Set up</button>`;
  const rm=d=>`<button class="src-chip fr-danger" onclick="adminForgetAll('${jsq(ids(d))}')">Remove${(d._all&&d._all.length>1)?' all '+d._all.length:''}</button>`;
  // The roster already knows who these people are, so being friends with one of
  // them should not mean reading a code out over Messages and talking them
  // through pasting it. Only offered when their app has actually reported a
  // friend code, and never for yourself or someone you already have.
  const fr=d=>{
    const code=String(d.fcode||'');
    if(!/^[A-Za-z0-9]{10,64}$/.test(code))return '';
    try{ if(code===myFriendCode())return ''; }catch(e){}
    try{ if(friendsList().some(f=>f.code===code))return `<span class="src-tag">friends</span>`; }catch(e){}
    try{ if(friendsOut().some(f=>f.code===code))return `<span class="src-tag">requested</span>`; }catch(e){}
    return `<button class="src-chip" onclick="adminAddFriend('${jsq(code)}','${jsq(memberLabel(d)||'')}',this)">${icon('plus')} Add friend</button>`;
  };
  // Every group is always shown, with its count — an empty section is
  // information too ("nobody is waiting on me"), and a section that only appears
  // when non-empty means you can't tell the difference between none and broken.
  const when=t=>{if(!t)return '';const d=Math.round((Date.now()-t)/86400000);return d<=0?'today':d===1?'yesterday':d+'d ago';};
  const group=(label,list,acts,dim)=>`<div class="ai-desc" style="margin:12px 0 6px${dim?';opacity:.7':''}"><b>${label} (${list.length})</b></div>`
    +(list.length?list.map(d=>row(d,acts(d))).join(''):`<p class="ai-desc" style="opacity:.55;margin:0 0 4px">None.</p>`);
  // Whoever has the app open right now goes to the top — that's the half of the
  // roster you can actually do anything with.
  approved.sort((a,b)=>(b.lastSeen||0)-(a.lastSeen||0));
  const onl=approved.filter(isOnline).length;
  box.innerHTML=
    `<div class="dt-label" style="margin-top:2px">${icon('users')} Everyone · ${pending.length+approved.length+denied.length}${devs.length!==(pending.length+approved.length+denied.length)?` · ${devs.length} devices`:''}${onl?` · ${onl} online`:''}</div>`
    +group('Waiting on you',pending,d=>back(d)+ap(d)+dn(d)+rm(d))
    +group('Members',approved,d=>fr(d)+setup(d)+dn(d)+rm(d))
    +group('Denied',denied,d=>ap(d)+rm(d),true);
  // Presence only means anything if it's current, so the open panel refreshes
  // itself — and stops the moment it isn't on screen.
  _memT=setTimeout(()=>{const b=document.getElementById('adminMembers');if(b&&b.isConnected&&b.offsetParent!==null)loadMembers();},45000);
}
// ─── Who's around ───────────────────────────────────────────────────────────
// Presence is "has the app open", nothing more: every device already polls for
// its status every two minutes, and the server stamps that. So a phone with
// WatchList closed reads offline even if the person is sitting right there —
// which is exactly what matters before arming anything at them.
const ONLINE_MS=12*60000;
function isOnline(d){return !!(d&&d.status==='approved'&&d.lastSeen&&(Date.now()-d.lastSeen)<ONLINE_MS);}
function presDot(d){
  if(!d||d.status!=='approved')return '';
  const on=isOnline(d);
  return `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:8px;vertical-align:middle;background:${on?'var(--fin)':'var(--t3)'};${on?'box-shadow:0 0 0 3px var(--finbg)':'opacity:.45'}"></span>`;
}
function presText(d){
  if(!d||d.status!=='approved')return d?d.status:'';
  if(isOnline(d))return 'Online now';
  return d.lastSeen?'Offline · last open '+relTime(d.lastSeen):'Offline';
}
// Name someone yourself. A device may never send a name — grandfathered ones
// don't have one to send — so waiting for one means a roster you can't read.
// Only approved members are listed: renaming the list of someone still waiting
// to be let in would be a strange first impression of the app.
async function loadRenameTargets(){
  const box=document.getElementById('messList'); if(!box)return;
  let r;try{r=await adminCall('/members');}catch{box.innerHTML='<p class="ai-desc">Couldn’t reach the network.</p>';return;}
  const devs=((r&&r.devices)||[]).filter(d=>d.status==='approved').sort((a,b)=>(b.lastSeen||0)-(a.lastSeen||0));
  if(!devs.length){box.innerHTML='<p class="ai-desc">No approved members yet.</p>';return;}
  box.innerHTML=devs.map(d=>{
    const plain=d.alias||d.name||'(unnamed)';
    const nm=presDot(d)+escH(plain);
    const ren=d.titles?`<span class="src-tag">renamed${d.titles.all?` → ${escH(d.titles.all)}`:''}</span>`:'';
    return `<div class="src-opt" style="display:flex;align-items:center;gap:8px">
      <div style="flex:1;min-width:0"><div class="src-name">${nm} ${ren}</div>
      <div class="src-sub">${isOnline(d)?'online':(d.lastSeen?'last open '+relTime(d.lastSeen):'not seen yet')}${d.titles?` · until ${new Date(d.titles.until).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}`:''}</div></div>
      ${d.titles?`<button class="src-chip on" onclick="titlesClear('${jsq(d.id)}')">Undo</button>`:''}
      <button class="src-chip" onclick="renameOpen('${jsq(d.id)}','${jsq(plain)}')">Rename</button>
    </div>`;
  }).join('');
}
async function loadFunTargets(){
  const box=document.getElementById('funList'); if(!box)return;
  let r;try{r=await adminCall('/members');}catch{box.innerHTML='<p class="ai-desc">Couldn’t reach the network.</p>';return;}
  const devs=((r&&r.devices)||[]).filter(d=>d.status==='approved').sort((a,b)=>(b.lastSeen||0)-(a.lastSeen||0));
  if(!devs.length){box.innerHTML='<p class="ai-desc">No approved members yet.</p>';return;}
  box.innerHTML=devs.map(d=>{
    const plain=d.alias||d.name||'(unnamed)';
    const f=d.fun;
    return `<div class="src-opt" style="display:flex;align-items:center;gap:8px">
      <div style="flex:1;min-width:0"><div class="src-name">${presDot(d)}${escH(plain)} ${f?`<span class="src-tag">${escH(f.title)} · ep ${f.ep}</span>`:''}</div>
      <div class="src-sub">${f?`until ${new Date(f.until).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})} · ${f.hits||0}/${f.maxHits} used`:presText(d)}</div></div>
      ${f?`<button class="src-chip on" onclick="funStop('${jsq(d.id)}')">Stop</button>`:''}
      <button class="src-chip" onclick="funOpen('${jsq(d.id)}','${jsq(plain)}')">Set</button>
    </div>`;
  }).join('');
}
function funOpen(id,name){
  const box=document.getElementById('funList'); if(!box)return;
  const old=document.getElementById('funArmBox'); if(old)old.remove();
  box.insertAdjacentHTML('afterbegin',`<div class="call-fallback" id="funArmBox">
    <span><b>${escH(name)}</b> — what should every press open?</span>
    <input class="ai-prompt-in" id="funTitle" placeholder="show title (e.g. Classroom of the Elite Season 2)" style="flex:1 0 100%">
    <input class="ai-prompt-in" id="funEp" inputmode="numeric" placeholder="episode" style="flex:1 0 100%">
    <div class="src-picks" style="flex:1 0 100%">
      <button class="src-chip on" onclick="funSend('${escH(id)}',60)">1 hour</button>
      <button class="src-chip on" onclick="funSend('${escH(id)}',720)">All day</button>
      <button class="src-chip" onclick="document.getElementById('funArmBox').remove()">Cancel</button>
    </div>
  </div>`);
}
async function funSend(id,minutes){
  const title=((document.getElementById('funTitle')||{}).value||'').trim();
  const ep=parseInt((document.getElementById('funEp')||{}).value,10)||1;
  if(!title){toast('Type the show title');return;}
  try{const r=await adminCall('/fun-set',{deviceId:id,title,ep,minutes,maxHits:10});if(r&&r.error){toast(r.error);return;}}
  catch{toast('Couldn’t set that');return;}
  toast(`Set — every press opens ${title} ep ${ep}`);
  loadFunTargets();
}
async function funStop(id){
  try{await adminCall('/fun-set',{deviceId:id,clear:true});}catch{toast('Couldn’t stop it');return;}
  toast('Stopped');loadFunTargets();
}
function renameOpen(id,name){
  // Their titles can be renamed one at a time, so the show picker comes from
  // YOUR list — the shows you can actually name.
  const pool=anime.filter(a=>a.aniId);
  const box=document.getElementById('messList'); if(!box)return;
  const old=document.getElementById('messArmBox'); if(old)old.remove();
  box.insertAdjacentHTML('afterbegin',`<div class="call-fallback" id="messArmBox">
    <span><b>${escH(name)}</b> — what should their list say?</span>
    <input class="ai-prompt-in" id="messRename" placeholder="new title" style="flex:1 0 100%">
    ${pool.length?`<select class="ai-prompt-in" id="messShow" style="flex:1 0 100%">
      ${pool.slice(0,120).map(a=>`<option value="${a.id}">${escH(a._rt||a.title)}</option>`).join('')}
    </select>`:''}
    <div class="src-picks" style="flex:1 0 100%">
      <button class="src-chip on" onclick="titlesSend('${escH(id)}','all')">Rename every title</button>
      ${pool.length?`<button class="src-chip on" onclick="titlesSend('${escH(id)}','one')">Just the picked show</button>`:''}
      <button class="src-chip" onclick="titlesClear('${escH(id)}')">Real names back</button>
      <button class="src-chip" onclick="document.getElementById('messArmBox').remove()">Cancel</button>
    </div>
  </div>`);
}
// Rename what one person's list says. Cosmetic on their end — their real titles
// are what stays saved and what their watch links use, so this breaks nothing
// and undoes cleanly.
async function titlesSend(id,scope){
  const name=((document.getElementById('messRename')||{}).value||'').trim();
  if(!name){toast('Type what their titles should say');return;}
  const body={deviceId:id,minutes:720};
  if(scope==='all')body.all=name;
  else{
    const sel=document.getElementById('messShow');
    const a=sel&&anime.find(x=>x.id===sel.value);
    if(!a||!a.aniId){toast('Pick a show first');return;}
    body.map={[String(a.aniId)]:name};
  }
  try{const r=await adminCall('/titles-set',body);if(r&&r.error){toast(r.error);return;}}
  catch{toast('Couldn’t rename');return;}
  toast(scope==='all'?`Everything on their list now says “${name}”`:`Renamed for them → “${name}”`);
  loadRenameTargets();
}
async function titlesClear(id){
  try{await adminCall('/titles-set',{deviceId:id,clear:true});}catch{toast('Couldn’t undo');return;}
  toast('Real names are back');
  loadRenameTargets();
}
// Removing a roster row is permanent and there is no undo on the server, so it
// asks first — and says what actually happens, since a removed device that still
// has the app will simply request access again.
let _forgetArmed=null;
// A person can hold several rows, and acting on one of them is what makes the
// button look broken: you remove somebody and they are still sitting there,
// twice. These take the whole set.
async function adminDecideAll(idCsv,action){
  const list=String(idCsv||'').split(',').filter(Boolean);
  if(!list.length)return;
  let bad='';
  for(const id of list){
    try{const r=await adminCall('/'+action,{deviceId:id});if(r&&r.error)bad=r.error;}catch{bad='Failed';}
  }
  if(bad)toast(bad);
  loadMembers();
}
let _forgetArmedSet='';
async function adminForgetAll(idCsv){
  const list=String(idCsv||'').split(',').filter(Boolean);
  if(!list.length)return;
  // Same two-tap confirmation as a single row — removing somebody with three
  // devices deletes three rows, so it is worth being sure.
  if(_forgetArmedSet!==idCsv){
    _forgetArmedSet=idCsv;
    toast(list.length>1?`Tap again to remove all ${list.length} devices`:'Tap Remove again to delete this row');
    setTimeout(()=>{if(_forgetArmedSet===idCsv)_forgetArmedSet='';},4000);
    return;
  }
  _forgetArmedSet='';
  let bad='';
  for(const id of list){
    try{const r=await adminCall('/forget',{deviceId:id});if(r&&r.error)bad=r.error;}catch{bad='Couldn\u2019t remove that';}
  }
  toast(bad||(list.length>1?`Removed ${list.length} devices`:'Removed from the roster'));
  loadMembers();
}
async function adminForget(id){
  if(_forgetArmed!==id){
    _forgetArmed=id;
    toast('Tap Remove again to delete this row');
    setTimeout(()=>{if(_forgetArmed===id)_forgetArmed=null;},4000);
    return;
  }
  _forgetArmed=null;
  try{const r=await adminCall('/forget',{deviceId:id});if(r&&r.error){toast(r.error);return;}}
  catch{toast('Couldn\u2019t remove that');return;}
  toast('Removed from the roster');
  loadMembers();
}
// "(existing)" was never a name. It is what the app filed grandfathered devices
// under before a name was required, and rendering it as though someone had typed
// it is why the roster has rows nobody can identify — it looked named, so nobody
// tapped it. Anything placeholder-shaped now reads as unnamed, which is both
// true and tappable.
const _NONAMES=['(existing)','(tap to name)','guest','unknown',''];
function realMemberName(n){
  const v=String(n||'').trim();
  return _NONAMES.indexOf(v.toLowerCase())>=0?'':v;
}
function memberLabel(d){return (d&&(String(d.alias||'').trim()||realMemberName(d.name)))||'';}
async function adminRenameDevice(id,current){
  const v=prompt('Name this person',current||'');
  if(v===null)return;
  try{const r=await adminCall('/rename',{deviceId:id,alias:v.trim()});if(r&&r.error){toast(r.error);return;}}
  catch{toast('Couldn’t save that name');return;}
  loadMembers();
}
async function adminDecide(id,action){
  try{const r=await adminCall('/'+action,{deviceId:id});if(r&&r.error)toast(r.error);}catch{toast('Failed');}
  loadMembers();
}
async function adminBroadcast(){
  const title=(document.getElementById('bcTitle')||{}).value||'WatchList';
  const body=(document.getElementById('bcBody')||{}).value||'';
  if(!body.trim()){toast('Write a message first');return;}
  try{const r=await adminCall('/broadcast',{title,body,tag:'wl-admin-'+Date.now()});
    toast(r&&r.ok?`Sent to ${r.sent}`:(r&&r.error||'Failed'));
    if(r&&r.ok){const t=document.getElementById('bcBody');if(t)t.value='';}
  }catch{toast('Failed to send');}
}
async function adminSetCap(){
  const v=parseInt((document.getElementById('capIn')||{}).value,10);
  if(!(v>0)){toast('Enter a number');return;}
  try{const r=await adminCall('/cap',{cap:v});toast(r&&r.ok?`Cap set to ${r.cap}`:(r&&r.error||'Failed'));loadMembers();}catch{toast('Failed');}
}
// Which platform the on-screen card targets: 'both' | 'web' (GitHub Pages) | 'ios' (native app).
let _msgTarget='both';
function pickMsgTarget(t,btn){_msgTarget=t;const seg=document.getElementById('msgTargetSeg');if(seg)seg.querySelectorAll('.msg-tgt').forEach(b=>b.classList.toggle('on',b===btn));}
async function adminSetMessage(){
  const title=(document.getElementById('msgTitle')||{}).value||'';
  const body=(document.getElementById('msgBody')||{}).value||'';
  const ctaLabel=(document.getElementById('msgCta')||{}).value||'';
  const ctaUrl=(document.getElementById('msgUrl')||{}).value||'';
  if(!title.trim()&&!body.trim()){toast('Add a title or message');return;}
  const where=_msgTarget==='web'?'the web app':_msgTarget==='ios'?'the iOS app':'everyone';
  try{const r=await adminCall('/message-set',{title,body,ctaLabel,ctaUrl,target:_msgTarget});toast(r&&r.ok?`Card is now live for ${where}`:(r&&r.error||'Failed'));}catch{toast('Failed');}
}
async function adminClearMessage(){
  const where=_msgTarget==='web'?'the web app':_msgTarget==='ios'?'the iOS app':'everyone';
  try{const r=await adminCall('/message-set',{clear:true,target:_msgTarget});toast(r&&r.ok?`Card removed from ${where}`:(r&&r.error||'Failed'));
    ['msgTitle','msgBody','msgCta','msgUrl'].forEach(id=>{const e=document.getElementById(id);if(e)e.value='';});
  }catch{toast('Failed');}
}
// ─── ADMIN: recommended sources editor ──────────────────────────────────────
// A local draft the admin edits, then pushes as the network-wide set. Loaded
// from the server so the panel opens showing what's currently live.
let _adminSrcDraft=[];
async function loadAdminSources(){
  try{const r=await adminCall('/sources');_adminSrcDraft=(r&&r.sources&&Array.isArray(r.sources.list))?r.sources.list.slice():[];}
  catch{_adminSrcDraft=[];}
  renderAdminSrcRows();
}
function renderAdminSrcRows(){
  const box=document.getElementById('adminSrcList');if(!box)return;
  if(!_adminSrcDraft.length){box.innerHTML='<p class="ai-desc" style="opacity:.7">No recommended sources yet — add one below.</p>';return;}
  const host=u=>{try{return new URL(String(u).replace(/\{[^}]+\}/g,'x')).hostname.replace(/^www\./,'');}catch{return String(u).slice(0,32);}};
  box.innerHTML=_adminSrcDraft.map((s,i)=>`<div class="src-opt" style="display:flex;align-items:center;gap:8px">
    <div style="flex:1;min-width:0"><div class="src-name">${escH(s.name)}</div><div class="src-sub">${escH(host(s.url))}</div></div>
    <button class="src-chip" onclick="adminSrcRemove(${i})">Remove</button></div>`).join('');
}
function asHintName(){
  const u=document.getElementById('asURL'),n=document.getElementById('asName');
  if(!u||!n||n.value.trim())return;
  n.value=serviceNameFromURL(u.value.trim())||'';
}
function adminSrcAddRow(){
  const n=document.getElementById('asName'),u=document.getElementById('asURL');
  if(!n||!u)return;
  const url=templatizeSearchURL(normSrc(u.value.trim()));
  const name=(n.value.trim())||serviceNameFromURL(url);
  if(!/^https?:\/\//i.test(url)){toast('That doesn’t look like a website address');return;}
  if(!name){toast('Give the service a name');return;}
  // HOW IT HAPPENED (2026-12-07). A bare home page went onto the list for
  // everyone, with nothing in it saying which show. Watch filled
  // in nothing, opened the front door, and every member searched by hand. The
  // panel is where that has to be caught -- a source nobody can reach a title
  // through is not a source, and the list reaches 50 people at once.
  if(!srcReachesTitle({name,url})){
    toast('That address only opens the site’s home page. Search the site for any show and paste that address instead.',5);
    return;
  }
  if(_adminSrcDraft.some(s=>s.name.toLowerCase()===name.toLowerCase())){toast(`${name} is already on the list`);return;}
  _adminSrcDraft.push({name,url});n.value='';u.value='';renderAdminSrcRows();
}
function adminSrcRemove(i){_adminSrcDraft.splice(i,1);renderAdminSrcRows();}
async function adminSrcPush(){
  if(!_adminSrcDraft.length){toast('Add at least one source, or Clear');return;}
  try{const r=await adminCall('/sources-set',{list:_adminSrcDraft});
    toast(r&&r.ok?`Pushed ${_adminSrcDraft.length} source${_adminSrcDraft.length>1?'s':''} to everyone`:(r&&r.error||'Failed'));
  }catch{toast('Failed');}
}
async function adminSrcClear(){
  try{const r=await adminCall('/sources-set',{clear:true});
    if(r&&r.ok){_adminSrcDraft=[];renderAdminSrcRows();toast('Cleared for everyone');}else toast((r&&r.error)||'Failed');
  }catch{toast('Failed');}
}
async function adminInvite(mode){
  const out=document.getElementById('adminInviteOut');
  try{const r=await adminCall('/invite',{mode});
    if(r&&r.ok){const link=location.origin+location.pathname+'?invite='+r.code;
      if(out){out.style.display='block';out.textContent=link;}
      try{await navigator.clipboard.writeText(link);toast(`${mode} link copied`);}catch{toast('Link ready. Tap to copy');}
    }else toast((r&&r.error)||'Failed');
  }catch{toast('Failed')}
}
let _pollT=null;
async function pollJoin(once){
  clearTimeout(_pollT);
  try{const j=await netCall('/status',{deviceId:wlDevice()});
    if(j.status==='approved'){setNetStatus('approved');hideJoinGate();safeReload();return;}
    if(j.status==='denied'){showJoinGate('denied');return;}
  }catch{}
  if(!once)_pollT=setTimeout(pollJoin,15000);   // keep checking while they wait
}
const VAPID_PUBLIC='BFd59SP6lLx5EVs5QQds2HiZJNg2MO9EG8NRtlIlQcfqlP4tUCL5f6B_L8ov2liY2FkBp04TyliTn9t2fmvK43c';
// Standard VAPID applicationServerKey decoder (URL-safe base64 → Uint8Array).
function urlBase64ToUint8Array(b64){
  try{
    const padding='='.repeat((4-b64.length%4)%4);
    const base64=(b64+padding).replace(/-/g,'+').replace(/_/g,'/');
    const raw=atob(base64);
    const out=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);
    return out;
  }catch{return new Uint8Array();}
}
function store(){try{localStorage.setItem('_t','1');localStorage.removeItem('_t');return localStorage;}catch{return null;}}
function parseEpTotal(s){const m=/(\d+)\s*(?:eps?|chapters?|ch\b|films?)/i.exec(s||'');return m?+m[1]:0;}
function deEnt(s){
  if(s==null)return s;
  let v=String(s);
  if(v.indexOf('&')<0)return v;
  const named={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',rsquo:'\u2019',lsquo:'\u2018',ldquo:'\u201c',rdquo:'\u201d',hellip:'\u2026',mdash:'\u2014',ndash:'\u2013'};
  for(let i=0;i<2;i++){
    const before=v;
    v=v.replace(/&#(\d+);/g,(m,d)=>{const n=+d;return (n>=32&&n<=1114111)?String.fromCodePoint(n):m;})
       .replace(/&#x([0-9a-fA-F]+);/g,(m,h)=>{const n=parseInt(h,16);return (n>=32&&n<=1114111)?String.fromCodePoint(n):m;})
       .replace(/&([a-zA-Z]+);/g,(m,n)=>Object.prototype.hasOwnProperty.call(named,n)?named[n]:m);
    if(v===before)break;
  }
  return v;
}
// Ratings moved from five to ten, and the first version of this was a one-shot
// guarded by a localStorage flag. That is wrong on a device that syncs: the flag
// says "done" for this BROWSER, while the list it applies to can be replaced at
// any moment by a copy pulled from the cloud, by an import, or by another device
// that never ran it. The flag stays set, the old five-point ratings come back,
// and the average reads 4.9 out of ten forever with nothing left to correct it.
//
// So the scale is a property of each RATING, not of the browser. An item carries
// r10 once its rating is known to be out of ten — set when somebody rates it, and
// set here when an old one is converted. Anything rated with no mark came from
// before the change, wherever it just arrived from, and is converted exactly once.
// A show marked "plan" with every episode watched is not a plan, and the detail
// sheet said so in two different voices at once: the facts read "Finished · ~11h
// watched" while the status row still highlighted Plan and the button offered to
// Continue Watching something there was none of.
//
// commitEp already handles this when you step to the last episode. The ways it
// gets missed are the ways a count arrives without stepping: an import, an
// AniList sync, or "All seen" in the seasons drawer. So it is settled here, where
// every list enters, rather than at each of those doors.
//
// Only from "plan". Finishing a rewatch leaves you on "watching" with a full
// count quite legitimately, and that is not a contradiction to fix.
function normalizeFinished(list){
  (list||[]).forEach(a=>{
    if(!a)return;
    const total=+a.epTotal||0, seen=+a.ep||0;
    if(total>0&&seen>=total&&a.status==='plan')a.status='finished';
  });
  return list;
}
function normalizeRatings(list){
  (list||[]).forEach(a=>{
    if(!a)return;
    const v=+a.rating||0;
    if(!v){delete a.r10from5;a.r10=1;return;}   // nothing to convert, nothing to ask about
    if(a.r10)return;                            // already out of ten
    if(v>5){a.r10=1;return;}                    // could only have been out of ten
    a.rating=Math.min(10,Math.round(v*2));a.r10=1;a.r10from5=1;
  });
  return list;
}
function migrate(list){
  // add `kind` to every item (existing items default to "watch"); airing cache fields start empty
  // banner/aniColor = AniList per-title art + dominant color; bgImage/bgAccent = user's own background + its extracted color
  // Defensive: drop non-object entries and guarantee id/title/status so one malformed
  // item (from a bad import, a truncated paste, a future format change) can't crash render.
  const mapped=(Array.isArray(list)?list:[]).filter(a=>a&&typeof a==='object').map(a=>({id:uid(),title:'',status:'plan',ep:0,rating:0,fav:false,upd:0,epTotal:parseEpTotal(a.eps),img:'',order:[],notes:'',genre:'',eps:'',time:'',kind:'watch',banner:'',imgXL:'',aniColor:'',bgImage:'',bgAccent:'',bannerTried:false,...a}));
  // Titles that arrived already HTML-escaped — "Shikimori&#39;s", "Kubo Won&#39;t"
  // — were escaped a SECOND time on the way into the page, so the entity itself
  // was what you read. Decoding here, at the data layer, fixes every surface at
  // once and permanently, rather than at each of the places a title is drawn.
  // Two passes, because some of these arrived double-encoded (&amp;#39;), and it
  // stays safe because every one of those surfaces still runs escH on the way out.
  // ids land raw inside onclick strings, and a backup file can carry anything
  mapped.forEach(a=>{a.id=safeId(a.id)||uid();});
  mapped.forEach(a=>{a.title=deEnt(a.title);a.genre=deEnt(a.genre);a.notes=deEnt(a.notes);});
  mapped.forEach(a=>{a.img=safeImg(a.img);a.banner=safeImg(a.banner);a.imgXL=safeImg(a.imgXL);a.bgImage=safeImg(a.bgImage);});
  return normalizeFinished(normalizeRatings(dedupeList(mapped).kept));   // no duplicates, no old rating scale, no "plan" that is actually finished
}
// Did the list we're holding come from a FAILURE rather than from the user?
//
// When storage is corrupt, load() falls back to DEFAULT_DATA — sample content.
// That list is not empty and the corrupt store can't be counted, so every
// "don't push a shrunken list" guard waves it through, and the sample data
// replaces a real cloud backup. The backup is the only way back from corrupt
// storage, so that single push would close the last door.
//
// A fresh install landing on the same defaults is fine and must still sync;
// only the corrupt path is untrusted.
let listUntrusted=false;
function load(){
  const s=store();
  const parseInto=raw=>{const p=JSON.parse(raw);if(isEnvelope(p)){appLocked=true;anime=[];return true;}anime=migrate(p);return true;};
  try{
    const d=s&&s.getItem(LSKEY);
    if(d){parseInto(d);return;}
    const bak=s&&s.getItem(LSKEY+'_bak');           // no primary → recover from last-known-good
    if(bak){parseInto(bak);return;}
    // The list lives in IndexedDB, which cannot be read synchronously. Stand in
    // with nothing, marked untrusted so it is never saved or pushed as if it were
    // the list, until restoreFromIDB() has put the real one in a moment later.
    if(listInIDB()){ anime=[]; if(encEnabled())appLocked=true; else listUntrusted=true; return; }
    anime=migrate(JSON.parse(JSON.stringify(DEFAULT_DATA)));
  }catch(e){
    // primary is corrupt: preserve the raw bytes, then try the backup before giving up —
    // and if nothing parses, don't let an auto-save wipe whatever's still there.
    try{const d=s&&s.getItem(LSKEY);if(d&&!s.getItem(LSKEY+'_corrupt'))s.setItem(LSKEY+'_corrupt',d);}catch{}
    try{const bak=s&&s.getItem(LSKEY+'_bak');if(bak){parseInto(bak);return;}}catch{}
    anime=migrate(JSON.parse(JSON.stringify(DEFAULT_DATA)));
    listUntrusted=true;      // sample data standing in for a real list — never publish it
    try{setTimeout(()=>toast('Couldn’t read your saved list. A copy was kept — restore from backup if this looks empty.'),800);}catch{}
  }
}
let saveWarned=false;let _writeChain=Promise.resolve();
// The list lived in exactly one place. `_bak` is a second copy, but it sits in
// localStorage next to the original, so everything that takes one takes both:
// "clear website data", the ~5MB cap (which _saveFailed exists because we hit),
// and Safari's eviction of a whole localStorage bucket. Cloud backup is the real
// answer and is opt-in, which means the default install has no redundancy at all.
//
// So: mirror every write into IndexedDB as well. Different store, far larger
// quota, and not cleared by the paths that clear localStorage alone. It is not a
// substitute for cloud backup — an origin evicted wholesale takes IDB too — but
// it covers the common half for free and asks nobody to decide anything.
//
// It goes in the existing `img` store under a reserved key rather than a store of
// its own: adding one would need an IDB version upgrade, and an upgrade blocks
// while any other tab holds the database open, which is a bad trade for a
// best-effort mirror.
const IDB_LIST_KEY='__list__';
let _mirrorPend=null,_mirrorAt=0,_mirrorT=0;
function mirrorList(val){
  _mirrorPend=val;
  const flush=()=>{
    _mirrorT=0;
    const v=_mirrorPend; if(v==null)return;
    _mirrorPend=null;_mirrorAt=Date.now();
    idbSet(IDB_LIST_KEY,v).catch(()=>{});
  };
  if(_mirrorT)return;
  const since=Date.now()-_mirrorAt;
  if(since>=8000)flush(); else _mirrorT=setTimeout(flush,8000-since);
}
// AND THE MIRROR IS NO LONGER WRITE-ONLY. Every write went into IndexedDB and
// nothing in the app ever read it back: load() is synchronous and cannot wait for
// a database, so the only recovery that existed was the localStorage spare -- the
// copy that is now dropped for a big list. This is the other half of that trade,
// and it was worth having anyway: the mirror survives the ~5MB cap and the paths
// that clear localStorage alone, which is exactly when you need a spare copy.
//
// It only ever steps in where there is nothing to lose: the list is the
// post-corruption placeholder, or it is empty and the mirror is not.
// THE LIST IS THERE, AND IT IS LOCKED. The copy in IndexedDB is a password-
// protected one and localStorage has none, so nothing at launch knew to ask for
// the password: the app came up unlocked-looking and empty, with every title
// sitting encrypted in the store (his phone, 2026-12-08: "list wiped again").
// Finding a locked list anywhere means the lock screen, never an empty list.
let _mirrorLockAsked=false;
function _lockFromMirror(){
  appLocked=true; listUntrusted=false; anime=[];
  try{localStorage.setItem(ENCFLAG,'1');}catch(e){}
  if(_mirrorLockAsked)return; _mirrorLockAsked=true;
  try{logProblem('storage','found the list locked in the on-device store','asked for the password');}catch(e){}
  try{ resumeSession().then(ok=>{if(!ok)showLock();}).catch(()=>{try{showLock();}catch(e){}}); }catch(e){ try{showLock();}catch(_){} }
}
async function recoverFromMirror(){
  try{
    if(listInIDB()){ await restoreFromIDB(); return false; }
    if(typeof appLocked!=='undefined'&&appLocked)return false;   // an ordinary load, not a recovery
    // THE CASE THIS USED TO MISS. A list loaded, so it stood down -- but when the
    // last write could not fit, the copy that loaded is the OLDER one and the
    // mirror is what the person actually did. It only ever steps in where it
    // cannot cost titles: the mirror has at least as many as what loaded.
    const newer=await _readMirrorDirty();
    if(!listUntrusted&&anime.length&&!newer)return false;
    const raw=await idbGet(IDB_LIST_KEY);
    if(!raw)return false;
    const p=JSON.parse(raw);
    if(isEnvelope(p)){ if(newer||listUntrusted||!anime.length)_lockFromMirror(); return false; }
    const got=migrate(p);
    if(!Array.isArray(got)||!got.length)return false;
    if(!listUntrusted&&got.length<anime.length)return false;
    if(!listUntrusted&&!newer&&got.length<=anime.length)return false;
    // Identical is the ordinary case after a failed write -- the mirror holds
    // what is already on screen. Taking it would be work and a toast for
    // nothing, so only a real difference is acted on.
    const same=(()=>{try{return JSON.stringify(got)===JSON.stringify(migrate(JSON.parse(JSON.stringify(realList()))));}catch(e){return false;}})();
    if(same)return false;
    const gained=got.length-anime.length, wasUntrusted=listUntrusted;
    anime=got; listUntrusted=false;
    try{save();}catch(e){}
    try{render();}catch(e){}
    try{hydrateImages();}catch(e){}
    if(gained>0||wasUntrusted)toast(`Recovered ${got.length} titles from this device\u2019s spare copy`);
    else toast('Picked up the last changes this device could not fit in storage',5);
    return true;
  }catch(e){return false;}
}
function flushMirror(){if(_mirrorPend!=null){const v=_mirrorPend;_mirrorPend=null;clearTimeout(_mirrorT);_mirrorT=0;idbSet(IDB_LIST_KEY,v).catch(()=>{});}}
// THE STORE WITH ROOM, UNUSED EXACTLY WHEN THERE IS NONE.
//
// mirrorList() is reached only through backupLocal(), and backupLocal() runs
// only after s.setItem(LSKEY, …) has already SUCCEEDED. So on the phone that is
// actually full -- his, 283 titles, "Storage full — your list isn't saving" --
// the IndexedDB mirror, which holds hundreds of megabytes and exists for
// exactly this, was never written at all. The list was in memory and nowhere
// else, and a reload would have taken whatever older copy localStorage still
// held, silently.
//
// So a write that cannot fit now goes to IndexedDB immediately, marks itself as
// the newer of the two, and the readers prefer it while that is true. The flag
// is cleared by the next write that does fit.
const IDB_DIRTY_KEY='__list_newer__';
let _mirrorDirty=null;                       // null = not read from IDB yet
function _setMirrorDirty(v){
  if(listInIDB())v=true;                           // the mirror is the list; there is nothing newer
  if(_mirrorDirty===v)return Promise.resolve();
  _mirrorDirty=v;
  return idbSet(IDB_DIRTY_KEY,v?'1':'').catch(()=>{});
}
async function _readMirrorDirty(){
  if(_mirrorDirty===null){ try{_mirrorDirty=!!(await idbGet(IDB_DIRTY_KEY));}catch(e){_mirrorDirty=false;} }
  return _mirrorDirty;
}
// WHICH WRITE IS THE LATEST. The ladder is asynchronous -- offload, re-try,
// drop, re-try -- so a write that failed can still be walking down it when a
// later write succeeds. Without a sequence number the loser finishes last and
// marks an OLDER list as the newer copy, which is worse than not mirroring at
// all. Each writeLocal() takes a number; a success records it; anything the
// ladder does afterwards checks that it is still the latest.
let _writeSeq=0,_okSeq=0;
async function mirrorNow(val,seq){
  if(seq!=null&&_okSeq>seq)return true;            // a later write already landed
  try{ await idbSet(IDB_LIST_KEY,val);
       if(seq!=null&&_okSeq>seq){ await _setMirrorDirty(false); return true; }
       await _setMirrorDirty(true); return true; }
  catch(e){ return false; }
}
// The envelope a locked app should decrypt: the mirrored one while it is newer
// than what localStorage holds, otherwise localStorage's. Every unlock path
// reads through this, so a password does not cost you the newer copy.
async function lockedEnvelope(){
  try{
    if(await _readMirrorDirty()){
      const raw=await idbGet(IDB_LIST_KEY);
      if(raw){ const p=JSON.parse(raw); if(isEnvelope(p))return p; }
    }
  }catch(e){}
  try{ const p=JSON.parse(store().getItem(LSKEY)); if(p)return p; }catch(e){}
  // nothing in localStorage at all: the mirrored copy is the only one there is
  try{ const raw=await idbGet(IDB_LIST_KEY); if(raw){ const p=JSON.parse(raw); if(isEnvelope(p))return p; } }catch(e){}
  return null;
}
// The list is saved -- in the larger store rather than the small one. Saying
// "your list isn't saving" here would be false, and it is the sentence he has
// been reading all week.
let _mirrorWarnAt=0;
function _savedToMirrorOnly(){
  try{logProblem('storage','localStorage full — the list went to the on-device mirror','quota');}catch(e){}
  saveWarned=false;
  const now=Date.now();
  if(now-_mirrorWarnAt<600000)return;
  _mirrorWarnAt=now;
  try{toast('Storage is full — your list is still saved on this device. Export a copy to be safe.',6);}catch(e){}
}
// THE LIST MOVES OUT. Called once the list is safely in IndexedDB and would not
// fit in localStorage. Leaving the old copy behind is what kept the small store
// full: every later write of a key, a setting or a source then failed without a
// word, and the next launch came up with none of them (his report, 2026-12-08:
// "every time i reopen it wipes everything i gotta paste my admin key and stuff
// and ban list back in"). So the stale copy goes and the list stays out.
function _adoptIDBHome(raw){
  try{
    const s=store()||localStorage;
    let pfk=false; try{const p=JSON.parse(raw);pfk=!!(p&&p.enc===1&&p.pfk);}catch(e){}
    try{s.removeItem(LSKEY);}catch(e){}
    try{s.removeItem(LSKEY+'_bak');}catch(e){}
    try{s.removeItem(LSKEY+'_corrupt');}catch(e){}
    try{s.setItem(LIST_HOME_KEY,'idb');}catch(e){}
    saveWarned=false;
    // No room even for the flag: the store is full of something that is not the
    // list. The mirror is still marked as the newer copy, so the next launch
    // takes it the old way; there is nothing to log into a store with no room.
    if(!listInIDB())return;
    try{if(pfk)s.setItem('wl_pfk','1');else s.removeItem('wl_pfk');}catch(e){}
    try{logProblem('storage','the list now lives in the larger on-device store, so settings have room','moved');}catch(e){}
    try{mirrorCreds();}catch(e){}
  }catch(e){}
}
// Write the list to its IndexedDB home. The only write there is in that mode.
function _writeIDBHome(raw,seq){
  return idbSet(IDB_LIST_KEY,raw).then(()=>{ if(seq!=null)_okSeq=Math.max(_okSeq,seq); saveWarned=false; return _setMirrorDirty(true); })
    .catch(e=>{ _saveFailed(e); });
}
// Last thing tried before anybody is told their list is not being saved.
async function _lastDitch(raw,seq){
  if(seq!=null&&_okSeq>seq)return true;            // a later write landed; nothing to warn about
  if(raw&&await mirrorNow(raw,seq)){ await _setMirrorDirty(true); _adoptIDBHome(raw); return true; }
  _saveFailed(new DOMException('quota','QuotaExceededError'));
  return false;
}
try{
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flushMirror();});
  window.addEventListener('pagehide',flushMirror);
}catch(e){}
// TWO COPIES OF A BIG LIST DO NOT FIT IN FIVE MEGABYTES.
//
// He has 283 titles and a phone that says "Storage full -- your list isn't
// saving" with the restore point already gone, the caches already dropped and
// the pictures already in IndexedDB. The remaining thing writing megabytes to
// localStorage is localStorage's own spare copy: every successful write stored
// the whole list twice, side by side, under one quota. A library only has to
// pass about half the cap for its own backup to be the reason it cannot be
// saved -- and the escalation could not fix that, because _trySave writes the
// spare again on the very next line.
//
// The mirror below already holds the same bytes in IndexedDB, which has hundreds
// of megabytes and is not the store that is full. So past a size where the
// second copy is a liability, the spare copy lives there alone and the one in
// localStorage is cleared. Under that size nothing changes: a small list keeps
// its belt and braces, because for a small list they cost nothing.
const LS_BAK_MAX=1200000;
function backupLocal(s,val){
  try{
    if(val&&val.length>LS_BAK_MAX){ try{s.removeItem(LSKEY+'_bak');}catch(e){} }
    else s.setItem(LSKEY+'_bak',val);
  }catch{}
  mirrorList(val);
  // This only ever runs after the primary write landed, so localStorage is
  // current again and the mirror is no longer the newer copy. Coming out of
  // that state the mirror is written at once rather than on the 8s debounce:
  // while it is stale AND no longer marked as newer it is a copy with more
  // titles than the real list, which is exactly the shape recoverFromMirror
  // treats as a list worth restoring.
  try{ if(_mirrorDirty){ flushMirror(); _setMirrorDirty(false); } }catch(e){}
}
// ── Big-image offload to IndexedDB ──────────────────────────────────────────
// localStorage is a hard ~5MB browser cap; base64 covers/backgrounds blow past
// it. When a save can't fit, we move those images into IndexedDB (hundreds of
// MB) and keep only a tiny key in localStorage. In-memory images are never
// touched, and the saved copy is blanked ONLY after the image is confirmed in
// IDB — so a failed offload falls back to today's behaviour and loses nothing.
let _mediaDB=null;
function mediaDB(){
  if(_mediaDB)return _mediaDB;
  _mediaDB=new Promise((res,rej)=>{try{const r=indexedDB.open('wl_media',1);r.onupgradeneeded=()=>{try{r.result.createObjectStore('img');}catch(e){}};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error||new Error('idb'));}catch(e){rej(e);}}).catch(e=>{_mediaDB=null;throw e;});
  return _mediaDB;
}
function idbSet(k,v){return mediaDB().then(db=>new Promise((res,rej)=>{const t=db.transaction('img','readwrite');t.objectStore('img').put(v,k);t.oncomplete=()=>res(1);t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('abort'));}));}
function idbGet(k){return mediaDB().then(db=>new Promise(res=>{const t=db.transaction('img','readonly');const q=t.objectStore('img').get(k);q.onsuccess=()=>res(q.result||'');q.onerror=()=>res('');})).catch(()=>'');}
const _IMG_FIELDS=[['bgImage','bgKey'],['img','imgKey']];
// THE OTHER THING THAT IS BIG, AND IT IS NOT A PICTURE.
//
// Measured on a library his size (283 titles): 283 KB of a 403 KB list was
// `epUrl` -- the service's own address for every single episode -- from twelve
// long-running shows. Boruto alone carries getting on for three hundred of them.
// It is the single biggest thing in the list, it is pure cache (AniList hands it
// back whenever it is asked), and it rides to the cloud on every push as well,
// which is half of why his backup sat at 9.4 MB.
//
// So it goes where the covers go. Same mechanism, same guarantees: written to
// IndexedDB first, blanked in the saved copy only once it is confirmed there,
// read back at boot into memory so every existing caller stays synchronous and
// unchanged. Small maps stay inline -- a twelve-episode show is not the problem
// and a round trip to fetch it back would be worse than the bytes.
const _BULK_FIELDS=[['epUrl','epUrlKey']];
const BULK_MIN=2000;
async function offloadBulk(){
  for(const a of anime){if(!a)continue;
    for(const pair of _BULK_FIELDS){const f=pair[0],kf=pair[1],v=a[f];
      if(v&&typeof v==='object'){
        let raw=''; try{raw=JSON.stringify(v);}catch(e){continue;}
        if(raw.length<BULK_MIN)continue;
        try{const key=safeId(a.id)+':'+f;await idbSet(key,raw);a[kf]=key;}catch(e){}
      }
    }
  }
}
async function offloadImages(){
  for(const a of anime){if(!a)continue;
    for(const pair of _IMG_FIELDS){const f=pair[0],kf=pair[1],v=a[f];
      if(typeof v==='string'&&v.slice(0,5)==='data:'){try{const key=safeId(a.id)+':'+f;await idbSet(key,v);a[kf]=key;}catch(e){}}
    }
  }
}
function _hasOffloaded(){return anime.some(a=>a&&(a.bgKey||a.imgKey||a.epUrlKey));}
// ── NOTHING EVER DELETED AN IMAGE ───────────────────────────────────────────
// Uploaded artwork goes into IndexedDB under "<item id>:<field>" and stays there.
// Deleting the title does not remove it; deleting a hundred titles does not
// remove a hundred images. There was no delete on this store at all, so storage
// only ever went up, which is exactly what it looked like from the outside.
//
// The rule is deliberately the strict one: an entry is removed only when it
// matches the shape we write AND no item in the list points at it. A key we do
// not recognise is left alone — being wrong here means deleting somebody's own
// artwork, so unknown shapes are somebody else's business, not ours.
function idbDel(k){return mediaDB().then(db=>new Promise((res,rej)=>{
  const t=db.transaction('img','readwrite');t.objectStore('img').delete(k);
  t.oncomplete=()=>res(true);t.onerror=()=>rej(t.error);}));}
function idbKeys(){return mediaDB().then(db=>new Promise(res=>{
  const t=db.transaction('img','readonly');const q=t.objectStore('img').getAllKeys();
  q.onsuccess=()=>res(Array.isArray(q.result)?q.result:[]);q.onerror=()=>res([]);}));}
let _sweepAt=0;
async function sweepImages(force){
  try{
    if(!force&&Date.now()-_sweepAt<6*3600*1000)return 0;   // a housekeeping job, not a loop
    _sweepAt=Date.now();
    if(typeof appLocked!=='undefined'&&appLocked)return 0;         // the list is a placeholder; it points at nothing
    if(typeof listUntrusted!=='undefined'&&listUntrusted)return 0; // and post-corruption defaults point at nothing either
    const keys=await idbKeys();
    if(!keys.length)return 0;
    // Every key any item actually references, taken from the item rather than
    // rebuilt from a pattern — the reference is the truth.
    const live=new Set([IDB_LIST_KEY,IDB_CRED_KEY]);
    anime.forEach(a=>{ if(!a)return;
      _IMG_FIELDS.forEach(pair=>{ const k=a[pair[1]]; if(k)live.add(String(k)); });
      _BULK_FIELDS.forEach(pair=>{ const k=a[pair[1]]; if(k)live.add(String(k)); }); });
    const mine=/^[A-Za-z0-9._:-]+:(img|bgImage|epUrl)$/;
    let gone=0;
    for(const k of keys){
      const key=String(k);
      if(live.has(key))continue;
      if(!mine.test(key))continue;                                  // not ours to delete
      try{await idbDel(key);gone++;}catch(e){}
    }
    return gone;
  }catch(e){return 0;}
}
// While an admin has titles renamed on this device the fake names live on
// a.title and the real one on a._rt. Everything that leaves the app — local
// storage, the encrypted envelope, the cloud push — goes through here, so a
// cosmetic joke can never corrupt the actual list.
let _titleFake=false;   // declared up here: realList() can run before the rename block is reached
// Genres, read the same way everywhere. Ten call sites each did their own
// split/trim/filter and none of them deduplicated, so a title that picked up
// "Action" from an import and again from autofill drew the chip twice on the
// detail screen and, worse, counted twice in the stats ranking — one show
// outweighing another purely because its genres had been written down twice.
// Case-insensitive, first spelling wins.
// Does this title carry that genre, whatever case either was written in. The
// counterpart to genresOf: deduping inside one title but then grouping ACROSS
// titles by exact string just moves the split one level up, which is what it
// did — "Action" and "action" sat in the stats as two separate genres, each
// with its own count and its own row.
function hasGenre(a,g){
  const k=String(g||'').toLowerCase();
  return genresOf(a).some(x=>x.toLowerCase()===k);
}
function genresOf(a){
  const out=[],seen=new Set();
  String((a&&a.genre)||'').split(',').forEach(g=>{
    const t=g.trim(); if(!t)return;
    const k=t.toLowerCase(); if(seen.has(k))return;
    seen.add(k); out.push(t);
  });
  return out;
}
function realList(){
  if(!_titleFake)return anime;
  return anime.map(a=>{if(!a||!a._rt)return a;const c={...a};c.title=a._rt;delete c._rt;return c;});
}
function _persistList(){
  if(!_hasOffloaded())return realList();   // no offload yet → identical to before (zero change for normal users)
  return realList().map(a=>{const c={...a};
    for(const pair of _IMG_FIELDS){const f=pair[0],kf=pair[1];if(a[kf]&&typeof c[f]==='string'&&c[f].slice(0,5)==='data:')c[f]='';}
    for(const pair of _BULK_FIELDS){const f=pair[0],kf=pair[1];if(a[kf]&&c[f]&&typeof c[f]==='object')delete c[f];}
    return c;});
}
