// A friend's display name: your own nickname (alias) wins, then the name they
// gave themselves, then a neutral fallback. The alias is local-only and never
// touched by name-sync (refreshFriendName only updates their self-name), so a
// name you set sticks — even if they later rename themselves, and even if they
// never named themselves at all (the "a friend" case).
function friendLabel(f){return ((f&&(f.alias||f.name))||'').trim()||'Friend';}
function friendDisplay(code,fallback){const f=friendsList().find(x=>x.code===code);return ((f&&(f.alias||f.name))||fallback||'').trim()||'A friend';}
// Build a new friend record, carrying any name you typed when you added them
// (kept on the outgoing request) forward as your local alias, so it survives
// the accept instead of being replaced by their self-name.
function newFriendObj(code,name,at){code=safeCode(code);const o={code,name:name||'Friend',nameAt:at||0};const p=friendsOut().find(f=>f.code===code);if(p&&p.name&&p.name.trim())o.alias=p.name.trim().slice(0,40);return o;}
// Pull my mailbox: auto-add anyone who ACCEPTED my request; surface incoming requests.
// ─── HEAL ONE-SIDED FRIENDSHIPS ─────────────────────────────────────────────
// While the app couldn't receive, friendships completed on one side only: they have
// you, you don't have them, or the reverse. Rather than making anyone re-add
// anybody, each friend you hold gets told once that you hold them — an 'accept',
// which is the same message a normal acceptance sends, so their app adds you
// through the path it already trusts.
//
// Once per friend, tracked locally. That matters: firing repeatedly would re-add
// you to the list of anyone who later removes you, which is a different feature
// and not one anybody asked for.
const FR_ANNOUNCED='fr_announced';
function frAnnounced(){try{const v=JSON.parse(localStorage.getItem(FR_ANNOUNCED)||'[]');return Array.isArray(v)?v:[];}catch{return[];}}
async function healFriendships(){
  const me=myFriendCode(); if(!me)return;
  const done=frAnnounced(), mine=friendsList();
  const todo=mine.filter(f=>f&&f.code&&!done.includes(f.code));
  if(!todo.length)return;
  const from={code:me,name:myFriendName()||'A friend'};
  for(const f of todo){
    try{
      await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({op:'fr_accept',to:f.code,from})});
      done.push(f.code);
    }catch(e){}
  }
  try{localStorage.setItem(FR_ANNOUNCED,JSON.stringify(done.slice(-300)));}catch(e){}
}
setTimeout(()=>{try{healFriendships();}catch(e){}},4200);
// An 'accept' from someone I never asked would add them without me doing anything,
// and anyone can send one. It becomes a normal request, so one tap still heals a
// one-sided friendship.
function unaskedAccept(m,friends){
  const c=m.from.code;
  if(m.type==='accept'&&!friends.some(f=>f.code===c)&&!friendsOut().some(f=>f.code===c))m.type='request';
}
async function pullFriendReqs(){
  // Was disabled on the official app while the Friends UI stayed visible, so the
  // app could send a request and never receive the acceptance — the friendship
  // existed on one side only. Receiving has to work wherever sending does.
  const code=myFriendCode(); if(!code) return;
  try{
    const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'fr_pull',code})});
    if(!r.ok)return;
    const msgs=(await r.json()).reqs; if(!Array.isArray(msgs))return;
    const handled=frHandled(); let friends=friendsList(); let changed=false; const incoming=[];
    for(const m of msgs){
      if(!m||!m.from||!m.from.code)continue;
      m.from.code=safeCode(m.from.code); m.id=safeId(m.id); if(!m.from.code)continue;
      refreshFriendName(m.from.code,m.from.name,m.at);   // keep friend names current (newest wins)
      if(handled.includes(m.id))continue;
      unaskedAccept(m,friends);
      if(m.type==='accept'){
        if(!friends.some(f=>f.code===m.from.code)){friends.push(newFriendObj(m.from.code,m.from.name,m.at));changed=true;}
        saveFriendsOut(friendsOut().filter(f=>f.code!==m.from.code));
        addFrHandled(m.id);
      }else if(m.type==='request'){
        if(friends.some(f=>f.code===m.from.code)){addFrHandled(m.id);continue;}
        incoming.push(m);
      }
    }
    if(changed)saveFriends(friends);
    friendReqs=incoming;
    if(document.getElementById('friendsSheet').classList.contains('on'))renderFriends();
  }catch(e){}
}
async function acceptReq(id){
  const req=friendReqs.find(r=>r.id===id); if(!req)return;
  const c=req.from.code, n=req.from.name;
  let friends=friendsList();
  if(!friends.some(f=>f.code===c)){friends.push(newFriendObj(c,n,req.at));saveFriends(friends);}
  addFrHandled(id); friendReqs=friendReqs.filter(r=>r.id!==id); renderFriends();
  try{const from={code:myFriendCode(),name:myFriendName()||'A friend'};await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'fr_accept',to:c,from})});}catch(e){}
  toast("Friend added. You're connected");
}
function denyReq(id){addFrHandled(id);friendReqs=friendReqs.filter(r=>r.id!==id);renderFriends();}
// Keep a stored friend's name current. Every message carries the sender's name AND
// a timestamp; only a NEWER message may change the name — so old friend-requests/
// recommendations (frozen at the old name) can't revert it. Fixes the stale a→b name.
function refreshFriendName(code,name,at){
  if(!code||!name)return;
  at=at||0;
  const fr=friendsList(),f=fr.find(x=>x.code===code); if(!f)return;
  if(at>=(f.nameAt||0)&&f.name!==name){f.name=name;f.nameAt=at;saveFriends(fr);if(document.getElementById('friendsSheet').classList.contains('on'))renderFriends();}
}
// Merge a pushed recommendation instantly (no KV wait), with a toast so they know.
function mergeRec(env){
  if(!env)return;
  refreshFriendName(env.from&&env.from.code,env.from&&env.from.name,env.at);
  if(!env.id||recsIn.some(e=>e.id===env.id))return;
  recsIn.push(env);
  try{localStorage.setItem('recs_in',JSON.stringify(recsIn));}catch{}
  const ls=document.getElementById('lockScreen'), unlocked=!ls||getComputedStyle(ls).display==='none';
  if(unlocked){try{render();}catch(e){}
    const n=(env.items||[]).length,who=(env.from&&env.from.name)||'A friend';
    try{toast(`${who} recommended you ${n} ${n===1?'show':'shows'}`);}catch(e){}}
}
// Merge a pushed friend request / accept instantly.
function mergeFriendMsg(m){
  if(!m||!m.from||!m.from.code)return;
  m.from.code=safeCode(m.from.code); m.id=safeId(m.id); if(!m.from.code)return;
  refreshFriendName(m.from.code,m.from.name,m.at);
  if(frHandled().includes(m.id))return;
  let friends=friendsList();
  unaskedAccept(m,friends);
  if(m.type==='accept'){
    if(!friends.some(f=>f.code===m.from.code)){friends.push(newFriendObj(m.from.code,m.from.name,m.at));saveFriends(friends);}
    saveFriendsOut(friendsOut().filter(f=>f.code!==m.from.code));
    addFrHandled(m.id);
    try{toast(`${friendDisplay(m.from.code,m.from.name)} accepted your friend request`);}catch(e){}
  }else if(m.type==='request'){
    if(friends.some(f=>f.code===m.from.code)){addFrHandled(m.id);return;}
    if(!friendReqs.some(r=>r.id===m.id))friendReqs.push(m);
    try{toast(`${m.from.name} sent you a friend request`);}catch(e){}
  }
  if(document.getElementById('friendsSheet').classList.contains('on'))renderFriends();
}
// Live channel: a WebSocket to our friend code so requests + recs arrive instantly.
// On a ping we pull the fresh data; auto-reconnects; a keepalive stops idle drops.
let friendWS=null, friendWSRetry=0;
async function partyInviteFriend(code){
  if(!partyCode){toast('Start or join a party first');return;}
  const from={code:myFriendCode(),name:myFriendName()||'A friend'};
  try{await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'party_invite',to:code,from,party:partyCode})});toast('Invite sent');}
  catch(e){toast('Could not send invite');}
}
function onPartyInvite(data){
  const code=String(data.party||'');if(!code)return;
  const name=(data.from&&data.from.name)||'A friend';
  askConfirm({title:'Watch party invite',msg:name+' invited you to their watch party — join now?',yes:'Join',onYes:()=>{
    /* web can join + view parties now */
    try{closeAll();}catch(e){}
    partyJoin(code);openSheet('partySheet');
  }});
}
// ─── Who's around ───────────────────────────────────────────────────────────
// A friend is "online" when their app is open, because that is when their live
// channel exists. Nothing is stored and nothing expires — we just ask.
let frOnline={}, frWasOnline={}, frPresenceKnown=false, frPresenceAt=0, _frPresT=null;
async function pullFriendPresence(){
  const codes=friendsList().map(f=>f&&f.code).filter(Boolean);
  if(!codes.length){frOnline={};return;}
  try{
    const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'presence',codes})});
    const j=r.ok?await r.json():null;
    if(j&&j.online){frOnline=j.online;frPresenceAt=Date.now();try{paintPresence();}catch(e){}}
    else throw new Error('no presence');
  }catch(e){
    // A probe that didn't come back is not evidence that everyone is still
    // where they were. Fall back to "Checking…" rather than keep showing a
    // reading we can no longer stand behind.
    frPresenceKnown=false;
    try{document.querySelectorAll('#friendsBody .fr-row[data-code]').forEach(r=>{
      const f=friendsList().find(x=>x.code===r.getAttribute('data-code'));
      const d=r.querySelector('[data-dot]'),sub=r.querySelector('[data-sub]');
      if(d){d.classList.add('unknown');d.classList.remove('live');}
      if(sub&&f)sub.innerHTML=friendSub(f,false);
    });}catch(_){}
  }
}
// A presence tick must never re-render the sheet. It used to, and a full
// innerHTML rewrite every 25 seconds deleted whatever you were typing into
// "Their friend code" — a 16-character code you had just pasted, gone, with
// the caret. So the tick patches the dots and sublines it owns and touches
// nothing else. Re-sorting is left to the next real render for the same
// reason: the list must not move under your finger.
function paintPresence(){
  const box=document.getElementById('friendsBody'); if(!box)return;
  const list=box.querySelector('.fr-list'); if(!list)return;
  const fr=friendsList(), was=frWasOnline;
  frPresenceKnown=true;
  const rows=[...list.querySelectorAll('.fr-row[data-code]')];
  rows.forEach(row=>{
    const code=row.getAttribute('data-code'), f=fr.find(x=>x&&x.code===code); if(!f)return;
    const on=!!frOnline[code];
    const dot=row.querySelector('[data-dot]'); if(dot){dot.classList.toggle('live',on);dot.classList.remove('unknown');}
    const sub=row.querySelector('[data-sub]'); if(sub)sub.innerHTML=friendSub(f,on);
  });
  // Reordering moves whole rows; it can't disturb the add-friend inputs, which
  // live in the details fold further down. So the online-first order the sheet
  // promises actually happens, instead of waiting for the next full render.
  const order=fr.slice().sort(frOrder).map(f=>f.code);
  order.forEach(code=>{const row=rows.find(r=>r.getAttribute('data-code')===code);if(row)list.appendChild(row);});
  const lab=document.getElementById('frCountLabel');
  const onCount=fr.filter(f=>frOnline[f.code]).length;
  if(lab)lab.innerHTML=`${icon('users')} Friends · ${fr.length}${onCount?` · <span style="color:var(--fin)">${onCount} online</span>`:''}`;
  // Somebody arriving is worth saying out loud — a colour change is invisible
  // to anyone using a screen reader.
  const arrived=fr.filter(f=>frOnline[f.code]&&!was[f.code]).map(friendLabel);
  frWasOnline={...frOnline};
  const live=document.getElementById('frLive');
  if(live&&arrived.length)live.textContent=arrived.length===1?`${arrived[0]} is online`:`${arrived.join(', ')} are online`;
}
// Only while the sheet is actually open — presence you can't see isn't worth a
// request every half minute.
// A sheet that keeps focus behind it isn't a sheet, it's a picture of one: Tab
// walks into the page underneath, a screen reader is never told the context
// changed, and the page can be scrolled and operated through the overlay. Every
// sheet gets this now, not just Friends.
let _shInert=[], _shReturn=null, _shId=null;
function sheetFocusGuard(id,on){
  const sh=id&&document.getElementById(id);
  if(on){
    if(!sh||_shInert.length)return;
    _shId=id;
    // On a wide screen the detail sheet is a PANEL BESIDE the list, not a
    // takeover: the CSS already suppresses its backdrop so you can keep clicking
    // titles. Marking the page inert anyway made that promise false — the list
    // was visible, unblocked, and completely dead until you pressed Back.
    const sidePanel=(id==='detailSheet'&&twoPaneOK());
    sh.setAttribute('role',sidePanel?'complementary':'dialog');
    if(sidePanel)sh.removeAttribute('aria-modal');else sh.setAttribute('aria-modal','true');
    const t=sh.querySelector('.sheet-title');
    if(t&&!sh.getAttribute('aria-label'))sh.setAttribute('aria-label',(t.textContent||'').trim()||'Dialog');
    _shReturn=document.activeElement;
    // Only the page itself goes inert — #app and the bottom nav. Everything else
    // at body level is another overlay (the player, the wheel, the tutorial, the
    // lock screens), and some of those open on top of a sheet without closing it
    // first. Inerting those would leave a live view that can't be touched.
    _shInert=sidePanel?[]:[document.getElementById('app'),document.querySelector('.nav')].filter(el=>el&&!el.hasAttribute('inert'));
    _shInert.forEach(el=>el.setAttribute('inert',''));
    // Focus the one control every sheet has. A sheet that focuses something of
    // its own does it after this runs, so it still wins.
    if(!sidePanel){const first=sh.querySelector('.sheet-cancel'); if(first)try{first.focus();}catch(e){}}
  }else{
    if(!_shInert.length)return;
    _shInert.forEach(el=>el.removeAttribute('inert'));_shInert=[];
    const prev=_shId&&document.getElementById(_shId);
    if(prev)prev.removeAttribute('aria-modal');
    _shId=null;
    if(_shReturn&&_shReturn.isConnected&&_shReturn.offsetParent!==null)try{_shReturn.focus();}catch(e){}
    _shReturn=null;
  }
}
// Kept as the old name so the friends sheet's own calls still resolve.
function frFocusGuard(on){sheetFocusGuard(on?'friendsSheet':_shId,on);}
// Escape unwinds the row one layer at a time — armed remove, then rename, then
// the open row itself — before anything else gets to close the whole sheet.
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  const sh=document.getElementById('friendsSheet'); if(!sh||!sh.classList.contains('on'))return;
  if(frArmedRemove){frArmedRemove=null;renderFriends();e.stopPropagation();return;}
  if(frRenaming){frRenaming=null;renderFriends();e.stopPropagation();return;}
  if(frOpenCode){const c=frOpenCode;frOpenCode=null;renderFriends();e.stopPropagation();
    const b=document.querySelector(`.fr-row[data-code="${CSS.escape(c)}"] .fr-open`);if(b)b.focus();}
},true);
function friendPresenceWatch(on){
  clearTimeout(_frPresT);
  if(!on)return;
  // A reading from ten minutes ago isn't presence. Show "Checking…" rather than
  // a stale "Online now" until this session's own probe lands.
  if(Date.now()-frPresenceAt>60000)frPresenceKnown=false;
  pullFriendPresence();
  const tick=()=>{
    const sh=document.getElementById('friendsSheet');
    if(!sh||!sh.classList.contains('on'))return;
    pullFriendPresence();
    _frPresT=setTimeout(tick,25000);
  };
  _frPresT=setTimeout(tick,25000);
}
function connectFriendWS(){
  // And the live channel, which is what makes any of it arrive without a reload.
  const code=myFriendCode(); if(!code)return;
  if(friendWS&&(friendWS.readyState===0||friendWS.readyState===1))return;   // connecting/open already
  try{
    const url=SYNC_URL.replace(/^http/,'ws')+'/friend?code='+encodeURIComponent(code);
    const ws=new WebSocket(url); friendWS=ws;
    ws.onopen=()=>{friendWSRetry=0;pullRecs(1);pullFriendReqs();};   // catch up on anything missed while offline
    ws.onmessage=(e)=>{
      let d=null; try{d=JSON.parse(e.data);}catch(err){}
      if(d&&d.kind==='rec'){ if(d.data)mergeRec(d.data); setTimeout(pullRecs,3000); }        // instant merge + reconcile once KV is consistent
      else if(d&&d.kind==='fr'){ if(d.data)mergeFriendMsg(d.data); setTimeout(pullFriendReqs,3000); }
      else if(d&&d.kind==='pass'){ setTimeout(()=>{pullRecs(1).then(()=>{try{renderFriends();}catch(e){}});},3000); }   // their answer, waiting in your sent list
      else if(d&&d.kind==='party_invite'){ if(d.data)onPartyInvite(d.data); }
      else { pullRecs(); pullFriendReqs(); }   // plain-ping fallback
    };
    ws.onclose=()=>{if(friendWS===ws)friendWS=null;friendWSRetry=Math.min(friendWSRetry+1,6);setTimeout(connectFriendWS,700*friendWSRetry);};
    ws.onerror=()=>{try{ws.close();}catch(e){}};
  }catch(e){friendWSRetry=Math.min(friendWSRetry+1,6);setTimeout(connectFriendWS,700*friendWSRetry);}
}

let recsIn=[];
// Passes on things YOU sent: {from:{code,name},title,aniId,at}. Cached like the
// recs themselves so the sent list reads the same offline.
let recsPassed=[],recsEcho=[];
// Parties your friends have going. Cached like recommendations so the rail is
// there on the first paint rather than popping in a second later.
let partiesIn=[];
function loadPartiesCache(){try{const a=JSON.parse(localStorage.getItem('parties_in')||'[]');partiesIn=Array.isArray(a)?a:[];}catch{partiesIn=[];}}
function loadRecsCache(){
  try{const a=JSON.parse(localStorage.getItem('recs_in')||'[]');recsIn=Array.isArray(a)?a:[];}catch{recsIn=[];}
  try{const p=JSON.parse(localStorage.getItem('recs_passed')||'[]');recsPassed=Array.isArray(p)?p:[];}catch{recsPassed=[];}
  try{const e=JSON.parse(localStorage.getItem('recs_echo')||'[]');recsEcho=Array.isArray(e)?e:[];}catch{recsEcho=[];}
  loadPartiesCache();
}
// Switching back to the app fires visibilitychange, and that used to re-pull
// every time — which was merely wasteful when a pull was one read, and stopped
// being merely wasteful once the party rail made it one read PER FRIEND. Fifty
// people with fifty friends each, flicking between apps all day, would spend the
// entire 100,000-read allowance on answers that had not changed since the last
// one a few seconds earlier.
//
// A live socket already delivers anything urgent the moment it happens, so the
// pull is a catch-up, not the delivery mechanism. Forced pulls — reconnecting,
// or opening the friends sheet on purpose — always run.
let _lastPullAt=0;
const PULL_MIN=45000;
async function pullRecs(force){
  const now=Date.now();
  if(!force&&now-_lastPullAt<PULL_MIN)return;
  _lastPullAt=now;
  // Same gate, same consequence: recommendations sent to the app went nowhere.
  const code=myFriendCode(); if(!code) return;
  try{
    const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'rec_pull',code,sync:syncCode(),friends:friendsList().map(f=>f&&f.code).filter(Boolean).slice(0,60)})});
    if(!r.ok)return;
    const j=await r.json();
    recsIn=Array.isArray(j.recs)?j.recs:[];
    recsIn.forEach(e=>refreshFriendName(e.from&&e.from.code,e.from&&e.from.name,e.at));   // keep friend names current
    recsPassed=Array.isArray(j.passes)?j.passes:[];
    recsEcho=Array.isArray(j.echoes)?j.echoes:[];
    // Your own party comes back to you if you told yourself, and a rail asking
    // you to join the room you are already in would be nonsense.
    const mine=safeCode(myFriendCode()||'');
    partiesIn=(Array.isArray(j.parties)?j.parties:[]).filter(pp=>pp&&pp.from&&safeCode(pp.from.code||'')!==mine);
    partiesIn.forEach(pp=>refreshFriendName(pp.from&&pp.from.code,pp.from&&pp.from.name,pp.at));
    try{localStorage.setItem('parties_in',JSON.stringify(partiesIn));}catch{}
    try{localStorage.setItem('recs_in',JSON.stringify(recsIn));}catch{}
    try{localStorage.setItem('recs_passed',JSON.stringify(recsPassed));}catch{}
    try{localStorage.setItem('recs_echo',JSON.stringify(recsEcho));}catch{}
    const ls=document.getElementById('lockScreen');
    if(!ls||getComputedStyle(ls).display==='none'){try{render();}catch(e){}}
  }catch(e){}
}
// aniId (or title) -> {item, senders:[{name,code,note,at}]}
function recByAni(){
  const m={};
  recsIn.forEach(env=>{(env.items||[]).forEach(it=>{
    const k=it.aniId?('a'+it.aniId):('t'+String(it.title||'').toLowerCase());
    if(!m[k])m[k]={item:it,senders:[]};
    const code=safeCode((env.from&&env.from.code)||''), name=(env.from&&env.from.name)||'A friend', note=it.note||'', at=env.at||0;
    // one entry per friend even if they recommended it more than once; keep their
    // most recent name, and their most recent NON-empty note.
    const ex=m[k].senders.find(s=>s.code===code);
    if(ex){ if(at>=ex.at){ex.at=at;ex.name=name;} if(note&&at>=(ex.noteAt||0)){ex.note=note;ex.noteAt=at;} }
    else m[k].senders.push({name,code,note,at,noteAt:note?at:0});
  });});
  return m;
}
// A party nobody can find is a feature that does not exist. This is the row
// that makes one findable: it sits above everything on home, and it is not one
// of the re-orderable sections on purpose — a shelf can wait until you scroll
// to it, something happening right now cannot.
function partyRailHTML(){
  if(!partiesIn.length)return '';
  // Three hours is the server's cut-off too. Checked again here because the
  // cached copy can outlive the pull that fetched it (offline, backgrounded).
  const live=partiesIn.filter(p=>Date.now()-(p.at||0)<3*3600*1000).slice(0,3);
  if(!live.length)return '';
  return `<div class="ptrail">`+live.map(p=>{
    const nm=escH(friendDisplay(safeCode((p.from&&p.from.code)||''),(p.from&&p.from.name)||''));
    const what=p.title?`is watching <b>${escH(p.title)}</b>`:'started a party';
    const src=safeImg(p.img||'');
    const art=src?`<img class="ptrail-art" src="${escH(src)}" alt="" loading="lazy">`:'';
    const room=safeId(p.room);
    const here=partyActive()&&partyCode===room;
    return `<div class="ptrail-row">${art}
      <div class="ptrail-txt"><span class="ptrail-live">${icon('users')} Live</span>
        <div class="ptrail-who">${nm} ${what}</div></div>
      <button class="ptrail-go${here?' on':''}" onclick="joinPartyFrom('${safeId(room)}')"${here?' disabled':''}>${here?'Joined':'Join'}</button>
    </div>`;
  }).join('')+`</div>`;
}
// Joining from the rail is one tap when we already know your name, and the
// party sheet when we do not — partyJoin refuses without one, and a button that
// silently does nothing is how people decide a feature is broken.
function joinPartyFrom(room){
  if(partyActive()&&partyCode===room){closeAll();openSheet('partySheet');return;}
  if(!partyName()){closeAll();openSheet('partySheet');toast('Put your name in, then join');return;}
  if(partyActive())partyEnd();
  partyJoin(room);
  closeAll();openSheet('partySheet');
}
function friendRecRowHTML(){
  const map=recByAni();
  const mineAni=new Set(anime.map(a=>a.aniId).filter(Boolean));
  const mineTitle=new Set(anime.map(a=>normTitle(a.title)).filter(Boolean));
  // once a rec is on your list it leaves this row — matched by AniList id OR title,
  // so title-only recs (no id) also drop out after you add them.
  const inList=it=>(it.aniId&&mineAni.has(it.aniId))||mineTitle.has(normTitle(it.title));
  const keys=Object.keys(map).filter(k=>{const it=map[k].item;const kind=it.kind==='read'?'read':'watch';return kind===viewKind && !inList(it) && !recIsGone(k,it);});
  if(!keys.length)return '';
  keys.sort((x,y)=>Math.max(0,...map[y].senders.map(s=>s.at))-Math.max(0,...map[x].senders.map(s=>s.at)));
  return `<div class="row-sec"><div class="row-head" style="--rc:var(--a2)"><div class="row-title">Friends recommend</div><div class="row-count">${keys.length}</div></div><div class="row-scroll">${keys.map(k=>recCard(k,map[k])).join('')}</div></div>`;
}
// Turning one down is an answer too. Dismissals are keyed the same way the recs
// are, and they sync with everything else, so a shrug on the phone is a shrug on
// the desktop.
const RECX_KEY='recs_dismissed';
function recDismissed(){try{const v=JSON.parse(localStorage.getItem(RECX_KEY)||'{}');return (v&&typeof v==='object')?v:{};}catch(e){return{};}}
// Hidden under EITHER identity counts as hidden: a recommendation is keyed
// 'a'+aniId when it has an id and 't'+title when it does not, so a show turned
// down once must not reappear because a different friend sent it without an id.
//
// This lived inline inside the home-screen row and nowhere else, which is
// exactly how the "To you" list ended up showing rows it had already been told
// to hide — pressing "Not for me" wrote the dismissal, said so in a toast, and
// then rendered the row again. One list knowing a rule is one list; a function
// is every list.
function recIsGone(k,it){
  const gone=recDismissed();
  return !!(gone[k]
    ||(it&&it.aniId&&gone['a'+it.aniId])
    ||(it&&it.title&&gone['t'+String(it.title).toLowerCase()]));
}
// The X sits on the card, which makes it easy to catch by accident — and since
// dismissing now tells the sender you passed, a mis-tap sends a false signal to
// a person. So the signal is DELAYED: the card hides at once, and the friend is
// only told if the dismissal is still standing a few seconds later. Undo inside
// that window and nothing was ever sent.
let _recUndo=null;
function dismissRec(k,ev){
  try{ev.stopPropagation();ev.preventDefault();}catch(e){}
  const key=decodeURIComponent(String(k||'')); if(!key)return;
  const rec=recByAni()[key];
  // A recommendation is keyed 'a'+aniId when it has an id and 't'+title when it
  // does not, so the SAME show arriving both ways produces two different keys —
  // and turning down one left the other free to come back wearing the other hat.
  // "Never again" has to mean never, so both identities are written down.
  const m=recDismissed(); const now=Date.now();
  m[key]=now;
  try{
    const it=rec&&rec.item;
    if(it){
      if(it.aniId)m['a'+it.aniId]=now;
      const t=normTitle(it.title||''); if(t)m['t'+String(it.title||'').toLowerCase()]=now;
    }
  }catch(e){}
  try{localStorage.setItem(RECX_KEY,JSON.stringify(m));}catch(e){}
  try{render();}catch(e){}
  const who=rec?recSenderLabel(rec):'';
  if(_recUndo){clearTimeout(_recUndo.t);_recUndo=null;}
  const t=setTimeout(()=>{ _recUndo=null; try{tellPassed(rec);}catch(e){} },5000);
  _recUndo={key,t};
  toast(who?`Hidden. ${who} will see you passed`:'Hidden',5000,()=>{
    if(_recUndo){clearTimeout(_recUndo.t);_recUndo=null;}
    const mm=recDismissed(); delete mm[key];
    try{localStorage.setItem(RECX_KEY,JSON.stringify(mm));}catch(e){}
    try{render();}catch(e){}
    toast('Back. Nothing was sent');
  });
}
// Somebody took the trouble to send it, so they get the answer \u2014 but quietly, in
// their own sent list, never as a notification. Fire-and-forget: hiding it is a
// local act and must not wait on, or fail with, the network.
function recSenderLabel(rec){
  const senders=((rec||{}).senders||[]).filter(s=>s&&s.code);
  if(!senders.length)return '';
  const first=friendDisplay(senders[0].code,senders[0].name);
  return senders.length>1?`${first} +${senders.length-1}`:first;
}
function tellPassed(rec){
  if(!rec)return '';
  const it=rec.item||{},from={code:myFriendCode(),name:myFriendName()||'A friend'};
  if(!from.code)return '';
  const senders=(rec.senders||[]).filter(s=>s&&s.code);
  senders.forEach(s=>{
    try{fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({op:'rec_pass',to:s.code,from,title:it.title||'',aniId:it.aniId||0})}).catch(()=>{});}catch(e){}
  });
  if(!senders.length)return '';
  const first=friendDisplay(senders[0].code,senders[0].name);
  return senders.length>1?`${first} +${senders.length-1}`:first;
}
function recCard(k,rec){
  const it=rec.item,s0=rec.senders[0],col=friendColor(s0.code);
  // This cover arrives from ANOTHER PERSON, and safeImg's own comment names
  // friend recommendations as the reason it exists — but this call site, the
  // actual recommendation card, was the one that skipped it and interpolated the
  // raw value. The party now-playing and queue thumbnails next door both use it.
  const u=safeImg(it.img);
  // The letter is always drawn, and the cover sits on top of it and fades in.
  // Before this a card with a cover still in flight was a flat var(--bg4)
  // rectangle with a coloured outline and a dismiss button floating in it, which
  // does not read as "loading", it reads as broken — which is exactly how it was
  // reported. A cover that never arrives now settles back to the letter instead
  // of leaving the hole behind.
  const ph=`<div class="pcard-ph rec-ph">${escH(((it.title||'?').trim()[0]||'?').toUpperCase())}</div>`;
  const img=u?`${ph}<img class="pcard-img rec-img" decoding="async" src="${escH(u)}" loading="lazy" alt="" onload="this.classList.add('on')" onerror="this.remove()">`:ph;
  const more=rec.senders.length>1?` +${rec.senders.length-1}`:'';
  return `<div class="pcard rec-card" style="--fc:${col}" role="button" tabindex="0" aria-label="${escH('Recommended to you: '+it.title)}" onclick="openRecsToMe('in')">
    <div class="pcard-wrap rec-wrap">${img}<span class="rec-flag" style="background:${col}">${icon('users')}</span>
      <button class="rec-x" onclick="dismissRec('${encodeURIComponent(k)}',event)" aria-label="Pass on this recommendation — the friend who sent it is told" title="Not for me — they'll see you passed">${icon('x')}</button></div>
    <div class="pcard-title">${escH(it.title)}</div>
    <div class="rec-by" style="color:${col}">${escH(friendDisplay(s0.code,s0.name))}${more}</div>
  </div>`;
}
function recNoteRows(rec){
  return rec.senders.map(s=>{const col=friendColor(s.code);return `<div class="rec-badge" style="--fc:${col}"><div class="rec-badge-who">${icon('users')} ${escH(friendDisplay(s.code,s.name))} recommends this</div>${s.note?`<div class="rec-badge-note">“${escH(s.note)}”</div>`:''}</div>`;}).join('');
}
// Everyone who suggested this, from both directions: the incoming mailbox (still
// undecided) and the record kept on the item (added at some point, possibly long
// ago). The mailbox empties; the item's copy does not, which is the whole reason
// a show a friend told you about stopped saying so the moment you added it.
function recSendersFor(a){
  const out=[];
  const add=x=>{ if(!x||!x.code)return; const ex=out.find(o=>o.code===x.code);
    if(ex){ if(x.note&&!ex.note)ex.note=x.note; if(x.name)ex.name=x.name; }
    else out.push({code:x.code,name:x.name||'A friend',note:x.note||''}); };
  try{
    const m=recByAni();
    const rec=(a.aniId&&m['a'+a.aniId])||m['t'+String(a.title||'').toLowerCase()];
    (rec&&rec.senders||[]).forEach(add);
  }catch(e){}
  (Array.isArray(a.recFrom)?a.recFrom:[]).forEach(add);
  return out;
}
// ─── RECOMMENDED TO YOU ─────────────────────────────────────────────────────
// The incoming mailbox is a queue: it shows what you have not dealt with yet,
// and everything you HAVE dealt with leaves it. So the moment you added a show a
// friend told you about, the fact that they told you about it was gone from
// every screen. This is the other thing — the record. Everything anyone has ever
// recommended you, whether it is still undecided, sitting in Plan, half-watched
// or finished years ago, with their note, your reply, and what they were told.
let _rtmDirty=false;
// `peek` = counting only. The counts are wanted on every repaint of the sort row
// and every open of the hub, and the backfill below writes to the list — work
// that belongs to actually LOOKING at the record, not to putting a number on a
// menu item.
function recsToMeRows(peek){
  const rows=[];
  // On your list, with a remembered sender.
  anime.forEach(a=>{
    if(!Array.isArray(a.recFrom)||!a.recFrom.length)return;
    rows.push({kind:'mine',id:a.id,item:a,title:a.title,img:a.img,senders:a.recFrom,
      at:Math.max(...a.recFrom.map(f=>f.at||0),0),status:a.status,ep:a.ep||0,epTotal:a.epTotal||0,
      replies:Array.isArray(a.recSaidNotes)?a.recSaidNotes:[],told:a.recSaid||{}});
  });
  // The mailbox, which is where the HISTORY actually lives. Skipping entries
  // whose show is already on the list was wrong twice over: those are exactly
  // the recommendations you acted on, and they are the only record of anything
  // recommended before senders started being kept on items. A mailbox entry for
  // a show you own gets folded into that show's row rather than dropped.
  try{
    const m=recByAni();
    Object.keys(m).forEach(k=>{
      const rec=m[k], it=rec.item||{};
      const mine=anime.find(a=>(it.aniId&&a.aniId===it.aniId)||normTitle(a.title)===normTitle(it.title));
      if(mine){
        // Backfill: write the senders onto the item so this survives the mailbox
        // rotating out from under us (the server keeps the last 200).
        if(!peek){
          const had=JSON.stringify(mine.recFrom||[]);
          rememberRecFrom(mine,rec.senders);
          if(JSON.stringify(mine.recFrom||[])!==had)_rtmDirty=true;
        }
        const row=rows.find(r=>r.id===mine.id);
        if(row){ row.senders=mine.recFrom||row.senders; row.at=Math.max(row.at||0,...(rec.senders||[]).map(x=>x.at||0)); }
        else rows.push({kind:'mine',id:mine.id,item:mine,title:mine.title,img:mine.img,senders:mine.recFrom||rec.senders||[],
          at:Math.max(...(rec.senders||[]).map(x=>x.at||0),0),status:mine.status,ep:mine.ep||0,epTotal:mine.epTotal||0,
          replies:Array.isArray(mine.recSaidNotes)?mine.recSaidNotes:[],told:mine.recSaid||{},key:k});
        return;
      }
      // Turned down is turned down. Without this the row survived its own
      // dismissal, and the count beside "Waiting on you" counted it too.
      if(recIsGone(k,it))return;
      rows.push({kind:'new',key:k,item:it,title:it.title,img:it.img,senders:rec.senders||[],
        at:Math.max(...(rec.senders||[]).map(x=>x.at||0),0),status:'',replies:[],told:{}});
    });
  }catch(e){}
  // Persist anything the backfill learned, once, outside the loop.
  if(_rtmDirty&&!peek){_rtmDirty=false;try{save();}catch(e){}}
  rows.sort((x,y)=>(y.at||0)-(x.at||0));
  return rows;
}
// Add / turn down / answer, all from the row. These reuse the existing flows
// rather than reimplementing them: the same add, the same pass that tells the
// sender, the same note that reaches everyone who suggested it.
function rtmAdd(k){
  recDetailKey=decodeURIComponent(String(k||''));
  const rec=recByAni()[recDetailKey]; if(!rec){toast('That recommendation is gone');return;}
  addRecToList(false);
  setTimeout(()=>{try{renderRecsToMe();}catch(e){}},260);
}
function rtmPass(k){
  const key=decodeURIComponent(String(k||''));
  const rec=recByAni()[key]; if(!rec)return;
  try{dismissRec(encodeURIComponent(key),{stopPropagation(){},preventDefault(){}});}catch(e){}
  setTimeout(()=>{try{renderRecsToMe();}catch(e){}},60);
}
function rtmReply(id,close){
  const box=document.getElementById('rtmR'+id); if(!box)return;
  box.hidden=close?true:!box.hidden;
  if(!box.hidden){const t=box.querySelector('textarea'); if(t)try{t.focus({preventScroll:true});}catch(e){}}
}
function rtmReplySend(id){
  const a=anime.find(x=>x.id===id); if(!a)return;
  const box=document.getElementById('rtmR'+id); const t=box&&box.querySelector('textarea');
  const v=t?t.value.trim():'';
  if(!v){toast('Write something first');return;}
  if(!myFriendCode()){toast('Turn on cloud backup first \u2014 that\u2019s what your friends know you by');return;}
  tellRec(a,'note',v);
  a.recSaidNotes=(Array.isArray(a.recSaidNotes)?a.recSaidNotes:[]).concat([{note:v,at:Date.now()}]).slice(-20);
  touch(a);save();
  renderRecsToMe();
  toast('Sent');
}
let rtmTab='in';
function setRtmTab(t){ rtmTab=t; renderRecsToMe(); }
// No sheet any more. "Open From Friends" means "put the list INTO From Friends",
// wherever it's asked from — the Social hub, a rec card, the Friends screen. It
// used to open a panel on top of the list, which is a second place to look for
// something that is already a way of looking at your list.
function openRecsToMe(t){
  if(t)rtmTab=t;
  try{closeAll();}catch(e){}
  setFilter('rec');
}
// Anything that changes a recommendation repaints the list — but only when the
// list is the thing showing them.
function renderRecsToMe(){ if(filterStatus==='rec'){try{renderHome();}catch(e){}} }
// What is actually WAITING on you. The badge used to carry the lifetime total,
// so it read "19" forever and never went down — a count that only ever grows is
// decoration, not a notification.
function recsWaiting(){ try{return recsToMeRows(1).filter(r=>r.kind==='new').length;}catch(e){return 0;} }

// A date, not "3 days ago". You are looking back through a record; the whole
// point is when things happened.
function rtmDay(t){
  if(!t||!isFinite(t))return '';
  const d=new Date(t), now=new Date();
  const s1=d.toLocaleDateString(undefined,{day:'numeric',month:'short'});
  return d.getFullYear()===now.getFullYear()?s1:s1+' '+d.getFullYear();
}
// Where it stands, as its own pill in its status's colour.
function rtmState(r){
  if(r.kind==='new')return {t:'Waiting on you',c:'wait'};
  if(r.status==='finished')return {t:kindOf(r.item)==='read'?'Read':'Finished',c:'finished'};
  if(r.status==='dropped')return {t:'Dropped',c:'dropped'};
  if(r.status==='watching')return {t:(kindOf(r.item)==='read'?'Reading':'Watching')+(r.epTotal?` ${r.ep}/${r.epTotal}`:r.ep?` ${r.ep}`:''),c:'watching'};
  return {t:kindOf(r.item)==='read'?'To read':'Planned',c:''};
}
function rtmArt(title,img){
  return img?`<img class="rtm-art" src="${escH(img)}" alt="" loading="lazy">`
            :`<div class="rtm-art ph">${escH((String(title||'?').trim()[0]||'?').toUpperCase())}</div>`;
}
// One row, one recommendation: art, title, where it stands, the dates, every
// voice on it, and everything it can need done to it.
function rtmRowHTML(r){
  const col=friendColor((r.senders[0]||{}).code);
  const st=rtmState(r);
  const first=Math.min(...r.senders.map(sd=>sd.at||Infinity).concat([Infinity]));
  const facts=[];
  if(isFinite(first)&&first)facts.push('recommended '+rtmDay(first));
  ['added','started','dropped','finished'].forEach(k=>{
    const t=(r.told||{})[k];
    if(t&&isFinite(t)&&t>1e11)facts.push(_echoWord[k].replace(' it','')+' '+rtmDay(t));
  });
  const mins=r.item&&kindOf(r.item)==='watch'?totalWatchMins(r.item):0;
  if(mins)facts.push(fmtWatch(mins));
  const people=r.senders.map(sd=>`<div class="rtm-line">
      <span class="rtm-name" style="color:${friendColor(sd.code)}">${escH(friendDisplay(sd.code,sd.name))}</span>${sd.note?`<span class="rtm-quote">“${escH(sd.note)}”</span>`:'<span class="rtm-quote plain">recommended this</span>'}
    </div>`).join('');
  const mine=(r.replies||[]).map(x=>`<div class="rtm-line"><span class="rtm-name you">You</span><span class="rtm-quote">“${escH(x.note)}”</span></div>`).join('');
  const acts=r.kind==='new'
    ? `<button class="src-chip go" onclick="rtmAdd('${encodeURIComponent(r.key||'')}')">${icon('plus')} Add to my list</button>
       <button class="src-chip" onclick="rtmPass('${encodeURIComponent(r.key||'')}')">${icon('x')} Not for me</button>`
    : `<button class="src-chip" onclick="openDetail('${r.id}')">${icon('external')} Open</button>`
      +`<button class="src-chip" onclick="rtmReply('${r.id}')">${icon('message')} Reply</button>`;
  return `<div class="rtm-row" style="--fc:${col}">
    ${rtmArt(r.title,r.img)}
    <div class="rtm-main">
      <div class="rtm-head">
        <div class="rtm-title">${escH(r.title||'?')}</div>
        <span class="rtm-state ${st.c}">${escH(st.t)}</span>
      </div>
      ${facts.length?`<div class="rtm-facts">${facts.map(escH).join(' · ')}</div>`:''}
      ${people}${mine}
      <div class="rtm-acts">${acts}</div>
      ${r.id?`<div class="rtm-replybox" id="rtmR${escH(r.id)}" hidden>
        <textarea class="ai-prompt-in" rows="2" placeholder="man this was great"></textarea>
        <div style="display:flex;gap:8px;margin-top:6px">
          <button class="parse-btn" style="flex:1" onclick="rtmReplySend('${r.id}')">Send</button>
          <button class="parse-btn" style="flex:0 0 auto;width:auto;padding-left:12px;padding-right:12px" onclick="rtmReply('${r.id}',1)">Cancel</button>
        </div>
      </div>`:''}
    </div>
  </div>`;
}
// What you sent, ONE ROW PER TITLE. It used to be one row per envelope, so a
// send of seven shows was seven titles comma-joined into a single grey line with
// one button beside it — unreadable, and it never said what became of any of
// them. Taking back is still per envelope, because that is what the server
// files, so a row from a multi-title send says so on the button.
// The note you wrote when you sent something travelled inside the envelope and
// was never written to the local log, so every send before that was fixed shows
// their reply and not the thing you said. It is not lost — it is sitting in the
// envelope in their mailbox, and rec_peek hands a sender their own envelope back
// (see the worker: the envelope's own from.code is the gate).
//
// One pass, oldest gap first, a few at a time so opening the tab never fires
// thirty requests. An envelope they have dealt with is `gone`, and that entry is
// marked so it is never asked for twice.
let _peekBusy=false;
async function backfillSentNotes(){
  if(_peekBusy||!SYNC_URL)return; 
  const me=myFriendCode(); if(!me)return;
  const l=recsSent();
  const need=l.filter(e=>e&&e.id&&e.code&&!e.peeked&&
    !(Array.isArray(e.items)&&e.items.some(i=>i&&i.note))).slice(0,6);
  if(!need.length)return;
  _peekBusy=true;
  let changed=false;
  for(const e of need){
    try{
      const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({op:'rec_peek',to:e.code,from:{code:me},id:e.id})});
      if(!r.ok)continue;
      const j=await r.json();
      if(!j||!j.ok)continue;
      e.peeked=1; changed=true;                       // asked; never ask again
      if(j.gone||!Array.isArray(j.items))continue;
      // Merge onto what the log already has, matching by title, so a cover or an
      // id the local entry knows about is not thrown away by the answer.
      const byTitle={};
      (Array.isArray(e.items)?e.items:[]).forEach(i=>{ if(i&&i.title)byTitle[normTitle(i.title)]=i; });
      e.items=j.items.map(it=>{
        const had=byTitle[normTitle(it.title)]||{};
        return {title:it.title||had.title||'',aniId:it.aniId||had.aniId||0,
                img:it.img||had.img||'',note:it.note||had.note||''};
      });
      if(!e.titles||!e.titles.length)e.titles=e.items.map(i=>i.title).filter(Boolean);
    }catch(err){ break; }                              // offline: try again next time
  }
  _peekBusy=false;
  if(changed){
    try{localStorage.setItem(RECS_SENT,JSON.stringify(l));}catch(e){}
    try{renderRecsToMe();}catch(e){}
  }
}
function rtmSentRowsHTML(q){
  const l=recsSent();
  if(!l.length)return '';
  const rows=[];
  l.forEach(e=>{
    if(!e)return;
    const items=Array.isArray(e.items)&&e.items.length?e.items:(e.titles||[]).map(t=>({title:t}));
    items.forEach(it=>{
      if(!it||!it.title)return;
      // Art and runtime the log never kept: you recommended it, so it is usually
      // a title you have, and your own copy carries both.
      const own=anime.find(a=>(it.aniId&&a.aniId===it.aniId)||normTitle(a.title)===normTitle(it.title))||null;
      rows.push({title:it.title,aniId:it.aniId||(own&&own.aniId)||0,img:it.img||(own&&own.img)||'',
        note:String(it.note||''),own,code:e.code,id:e.id,at:e.at||0,n:items.length});
    });
  });
  const rank={added:1,started:2,dropped:3,finished:4};
  const cap=x=>String(x||'').charAt(0).toUpperCase()+String(x||'').slice(1);
  const out=rows.filter(r=>!q||searchHit(r.title,q)).sort((x,y)=>(y.at||0)-(x.at||0)).map(r=>{
    const col=friendColor(r.code), who=friendDisplay(r.code,'A friend');
    const id=r.own?r.own.id:'';        // a uid() this app minted; hoisted so it reads as one
    const lower=String(r.title).toLowerCase();
    // Match on the id when both sides have one; fall back to the title otherwise.
    const same=x=>x&&x.from&&x.from.code===r.code&&((r.aniId&&x.aniId)?x.aniId===r.aniId:String(x.title||'').toLowerCase()===lower);
    const news=(Array.isArray(recsEcho)?recsEcho:[]).filter(same);
    const passed=(Array.isArray(recsPassed)?recsPassed:[]).find(same);
    // Furthest along wins for the pill: "finished it" says everything "added it" did.
    let best=null;
    news.filter(x=>x.kind!=='note').forEach(x=>{ if(!best||(rank[x.kind]||0)>(rank[best.kind]||0))best=x; });
    const st=best?{t:cap(_echoWord[best.kind]?_echoWord[best.kind].replace(' it',''):best.kind),
                   c:best.kind==='finished'?'finished':best.kind==='dropped'?'dropped':'watching'}
             :passed?{t:'Passed',c:'dropped'}:{t:'No word yet',c:''};
    // THE SAME DEETS THE OTHER TAB SHOWS, from the other side: when you sent it,
    // every stage they took it through and when, whether they turned it down,
    // and what it costs to watch. Not just "to Yasso · 14 days ago".
    const facts=['sent '+rtmDay(r.at)];
    const stage={};
    news.filter(x=>x.kind!=='note').forEach(x=>{ if(!stage[x.kind]||x.at<stage[x.kind])stage[x.kind]=x.at; });
    ['added','started','dropped','finished'].forEach(k=>{
      if(stage[k])facts.push('they '+_echoWord[k].replace(' it','')+' it '+rtmDay(stage[k]));
    });
    if(passed)facts.push('passed '+rtmDay(passed.at));
    const mins=r.own&&kindOf(r.own)==='watch'?totalWatchMins(r.own):0;
    if(mins)facts.push(fmtWatch(mins));
    if(r.n>1)facts.push('one of '+r.n+' in that send');
    // Their words back, oldest first, so a thread reads like one.
    const notes=news.filter(x=>x.kind==='note'&&x.note).sort((a,b)=>(a.at||0)-(b.at||0)).slice(-5)
      .map(x=>`<div class="rtm-line"><span class="rtm-name" style="color:${col}">${escH(who)}</span><span class="rtm-quote">“${escH(x.note)}”</span></div>`).join('');
    // What YOU said when you sent it comes first — it is the first thing anyone
    // said about this show, and it was the one voice this tab never showed.
    // Sends logged before the note was kept simply have nothing to show.
    const yours=r.note?`<div class="rtm-line"><span class="rtm-name you">You</span><span class="rtm-quote">“${escH(r.note)}”</span></div>`:'';
    const back=notes||`<div class="rtm-line"><span class="rtm-name" style="color:${col}">${escH(who)}</span><span class="rtm-quote plain">${best?'hasn’t said anything about it':passed?'turned this one down':'hasn’t opened it yet'}</span></div>`;
    const said=yours+back;
    return `<div class="rtm-row" style="--fc:${col}">
      ${rtmArt(r.title,r.img)}
      <div class="rtm-main">
        <div class="rtm-head">
          <div class="rtm-title">${escH(r.title)}</div>
          <span class="rtm-state ${st.c}">${escH(st.t)}</span>
        </div>
        <div class="rtm-facts">${facts.map(escH).join(' · ')}</div>
        ${said}
        <div class="rtm-acts">
          ${id?`<button class="src-chip" onclick="openDetail('${id}')">${icon('external')} Open</button>`:''}
          <button class="src-chip" onclick="unsendRec('${escH(r.id)}','${escH(r.code)}')">${icon('x')} ${r.n>1?`Take back all ${r.n}`:'Take back'}</button>
        </div>
      </div>
    </div>`;
  }).join('');
  return out;
}
function searchHit(title,q){ return !q||String(title||'').toLowerCase().includes(String(q).toLowerCase()); }
// The whole of From Friends, as page content.
function recsInlineHTML(q){ return '<div class="rtm-wrap">'+recsInlineBody(q)+'</div>'; }
function recsInlineBody(q){
  const waiting=recsWaiting(), sentN=recsSent().length;
  const tabs=`<div class="rtm-tabs">
    <button class="rtm-tab${rtmTab==='in'?' on':''}" onclick="setRtmTab('in')">${icon('inbox')} To you<span class="rtm-tab-n">${waiting?waiting:''}</span></button>
    <button class="rtm-tab${rtmTab==='out'?' on':''}" onclick="setRtmTab('out')">${icon('send')} You sent<span class="rtm-tab-n quiet">${sentN?sentN:''}</span></button>
  </div>`;
  if(rtmTab==='out'){
    try{setTimeout(backfillSentNotes,120);}catch(e){}
    const body=rtmSentRowsHTML(q);
    const sweep=(friendsList().length||sentN)
      ? `<button class="chat-clear" style="margin-top:12px" onclick="confirmUnsendEverything()">${icon('trash')} Take back everything I've ever sent</button>` : '';
    return tabs
      +`<button class="hero-cta" style="margin:2px 0 6px" onclick="closeAll();setTimeout(startRecommend,240)">${icon('send')} Recommend something</button>`
      +(body?`<p class="ai-desc">Sent something by mistake? Take it back and it disappears from their app the next time they open it.</p><div class="rtm-list ${escH(density())}">${body}</div>`
            :`<p class="ai-desc">${q?'Nothing you sent matches that.':'You haven’t sent anything yet. Anything you send shows up here with what became of it.'}</p>`)
      +sweep;
  }
  const all=recsToMeRows();
  // The other pile's kind, and the word for it. Two literals, never anyone's
  // typing — but hoisted rather than interpolated inline, because a ternary
  // inside a quoted onclick is exactly the shape smoke.mjs is right to flag.
  const k=viewKind==='read'?'watch':'read', otherWord=viewKind==='read'?'watch':'reading';
  // The kind switch still means something here: a manhwa someone sent you belongs
  // to the reading list. Nothing is hidden silently — the other pile is counted.
  const mine=all.filter(r=>secOf(r.item||{})===viewKind);
  const other=all.length-mine.length;
  const rows=mine.filter(r=>!q||searchHit(r.title,q));
  if(!rows.length){
    return tabs+`<div class="empty"><div class="empty-icon">${icon('users')}</div><p>${q?'Nothing from your friends matches that.':'Nothing yet. When a friend recommends you something it lands here — and it stays, after you add it and after you finish it, with everything either of you said about it.'}</p>${other?`<button class="empty-alt" onclick="setKind('${k}')">${icon('refresh')} ${other} waiting in your ${otherWord} list</button>`:''}</div>`;
  }
  const wait=rows.filter(r=>r.kind==='new'), kept=rows.filter(r=>r.kind!=='new');
  const group=(ic,label,n)=>`<div class="rtm-group">${icon(ic)} ${escH(label)} · ${n}</div>`;
  let out=tabs;
  if(wait.length)out+=group('inbox','Waiting on you',wait.length)+`<div class="rtm-list ${escH(density())}">${wait.map(rtmRowHTML).join('')}</div>`;
  if(kept.length)out+=group('check','Already on your list',kept.length)+`<div class="rtm-list ${escH(density())}">${kept.map(rtmRowHTML).join('')}</div>`;
  if(other)out+=`<button class="empty-alt" style="margin-top:12px" onclick="setKind('${k}')">${icon('refresh')} ${other} more in your ${otherWord} list</button>`;
  return out;
}
function friendRecBadge(a){
  if(IS_NATIVE||!a)return '';
  const senders=recSendersFor(a);
  if(!senders.length)return '';
  // Context, not a control. Who told you about this and what they said belongs
  // on the card; answering happens where every other recommendation action now
  // happens, so there is one reply path instead of two.
  return `<div class="rec-badges">${recNoteRows({senders})}</div>`;
}
let recDetailKey='';
// The sheet this opened is gone: looking at a recommendation, adding it and
// turning it down all happen on its row in From Friends now. recDetailKey
// survives because it is still how addRecToList knows which one you mean.
function addRecToList(watchAfter){
  const rec=recByAni()[recDetailKey];if(!rec)return;
  const it=rec.item,nt=normTitle(it.title);
  let existing=it.aniId?anime.find(a=>a.aniId===it.aniId):null;
  if(!existing)existing=anime.find(a=>normTitle(a.title)===nt);   // also catch title-only recs
  let id;
  if(existing){id=existing.id;}
  else{
    id=uid();
    // Notes is the owner's own field. Stamping "Yasso: it's soooo tuff" into it
    // put someone else's words in the one place meant for yours, and you then had
    // to delete them by hand on every show a friend sent. Their comment already
    // has a home: the recommendation badge on the card, which stacks one row per
    // sender, so five people recommending the same show read as five voices
    // instead of five lines glued into your note.
    // add it like any freshly-added show: top of the list, marked recent, then enriched
    anime.unshift({id,title:safeText(it.title),status:'plan',kind:it.kind==='read'?'read':'watch',aniId:it.aniId||0,img:safeImg(it.img),eps:'',epTotal:0,time:'',genre:safeText(it.genre),order:[],notes:'',rating:0,fav:false,upd:Date.now()});
    dedupeAnime();save();setTimeout(fetchCovers,300);   // pull episode counts / banner / airing
  }
  // Who sent it, kept ON the item. The badge used to read from the incoming
  // mailbox, which is a delivery queue: once a recommendation was added to the
  // list it aged out and every trace of who suggested it went with it. Kept here
  // it survives the mailbox, survives a restore, and is what the progress news
  // below is addressed to.
  const got=anime.find(a=>a.id===id);
  if(got){
    rememberRecFrom(got,rec.senders);
    save();
    tellRec(got,'added');
  }
  render();closeAll();
  const item=anime.find(a=>a.id===id);
  if(watchAfter&&item&&kindOf(item)==='watch'){watchAnime(id);}
  else{toast(existing?'Already on your list':'Added to your list');openDetail(id);}
}
// One record per friend, their most recent note kept, capped so a popular show
// can't grow an unbounded guest list.
function rememberRecFrom(a,senders){
  if(!a||!Array.isArray(senders))return;
  const out=Array.isArray(a.recFrom)?a.recFrom.slice():[];
  senders.filter(x=>x&&x.code).forEach(sd=>{
    const ex=out.find(x=>x.code===sd.code);
    if(ex){ if(sd.name)ex.name=sd.name; if(sd.note)ex.note=sd.note; ex.at=Math.max(ex.at||0,sd.at||0); }
    else out.push({code:sd.code,name:sd.name||'A friend',note:sd.note||'',at:sd.at||Date.now()});
  });
  if(out.length)a.recFrom=out.slice(0,12);
}
// Tell whoever suggested it what became of it. Same manners as a pass: it waits
// in their sent list, it is never a push, and a failure is silent — news about a
// show is not worth an error message in front of someone watching one.
function tellRec(a,kind,note){
  try{
    if(!a||!Array.isArray(a.recFrom)||!a.recFrom.length)return;
    const from={code:myFriendCode(),name:myFriendName()||'A friend'};
    if(!from.code)return;
    if(kind!=='note'){
      // Each stage is announced once per show, from this device's point of view;
      // the server dedupes across devices as well.
      const said=a.recSaid||{};
      if(said[kind])return;
      said[kind]=Date.now(); a.recSaid=said;
    }
    a.recFrom.filter(f=>f&&f.code).forEach(f=>{
      try{fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({op:'rec_echo',to:f.code,from,title:a.title||'',aniId:a.aniId||0,kind,note:note||''})}).catch(()=>{});}catch(e){}
    });
  }catch(e){}
}
function openFriends(){renderFriends();openSheet('friendsSheet');pullRecs(1);pullFriendReqs();}
function openHub(){
  openSheet('hubSheet');
  // Counts, so the doors say how much is behind them.
  try{
    const f=friendsList().length, on=friendsList().filter(x=>isFriendOnline&&isFriendOnline(x.code)).length;
    const fs=document.getElementById('hubFriendsSub');
    if(fs&&f)fs.textContent=on?`${f} friend${f>1?'s':''} · ${on} on now`:`${f} friend${f>1?'s':''}`;
    const n=recsWaiting(), rn=document.getElementById('hubRecN');
    if(rn)rn.textContent=n?' · '+n+' waiting':'';
  }catch(e){}
  try{hydrateIcons();}catch(e){}
}
function renderFriends(){
  const box=document.getElementById('friendsBody');if(!box)return;
  const code=myFriendCode(),name=myFriendName(),fr=friendsList(),out=friendsOut(),reqs=friendReqs;
  const reqHTML=reqs.length?`<div class="dt-label" style="margin-top:16px">${icon('inbox')} Friend requests · ${reqs.length}</div>`+reqs.map(r=>`<div class="fr-row"><span class="fr-dot" style="background:${friendColor(r.from.code)}"></span><div class="fr-info"><div class="fr-name">${escH(r.from.name)}</div><div class="fr-code">wants to be friends</div></div><button class="fr-accept" onclick="acceptReq('${escH(r.id)}')">${icon('check')} Accept</button><button class="fr-x" onclick="denyReq('${escH(r.id)}')" aria-label="Deny ${escH(r.from.name)}">${icon('x')}</button></div>`).join(''):'';
  const outHTML=out.length?`<div class="dt-label" style="margin-top:16px">Pending · ${out.length}</div>`+out.map(f=>`<div class="fr-row"><span class="fr-dot" style="background:${friendColor(f.code)};opacity:.4"></span><div class="fr-info"><div class="fr-name">${escH(f.name||shortCode(f.code))}</div><div class="fr-code">request sent — waiting for them to accept</div></div><button class="fr-x" onclick="cancelOutgoing('${escH(f.code)}')" aria-label="Cancel request">${icon('x')}</button></div>`).join(''):'';
  // Whoever is in the app right now comes first — they're who you'd actually
  // send something to, or start a party with.
  const sorted=fr.slice().sort(frOrder);
  const onCount=fr.filter(f=>frOnline[f.code]).length;
  const flist=fr.length?sorted.map(f=>friendRow(f)).join(''):'<p class="ai-desc">No friends yet. Open <b>Your code &amp; adding friends</b> below to share your code or send a request.</p>';
  box.innerHTML=`
    <div id="frLive" class="sr-only" aria-live="polite" role="status"></div>
    ${reqHTML}
    <div class="dt-label" id="frCountLabel">${icon('users')} Friends · ${fr.length}${onCount?` · <span style="color:var(--fin)">${onCount} online</span>`:''}</div>
    ${fr.length?`<p class="fr-hint">A green ring means that friend has WatchList open right now. Tap anyone for what you can do with them.</p>`:''}
    ${undoHTML()}
    <div class="fr-list">${flist}</div>
    ${outHTML}
    ${fr.length?`<button class="parse-btn" onclick="startRecommend()">${icon('send')} Recommend to several friends at once</button>`:''}
    <details class="src-fold" ${fr.length?'':'open'}>
      <summary>${icon('plus')} Your code &amp; adding friends</summary>
      <div class="dt-label">${icon('star')} Your name <span class="fr-saved" id="frSaved">Saved</span></div>
      <input class="ai-prompt-in" id="frName" placeholder="What friends see" value="${escH(name)}" maxlength="40" oninput="setMyFriendName(this.value);flashSaved()">
      <div class="dt-label" style="margin-top:16px">${icon('users')} Your friend code</div>
      <p class="ai-desc">Share this so friends can send you a request. It's the only thing they need.</p>
      <div class="pt-code"><div class="pt-code-val">${escH(code)}</div><button class="pt-code-cta" onclick="copyFriendCode()" aria-label="Copy your friend code">${icon('copy')}</button></div>
      <div class="dt-label" style="margin-top:16px">${icon('plus')} Add a friend</div>
      <input class="ai-prompt-in" id="frAddCode" placeholder="Their friend code" autocapitalize="off" autocomplete="off" spellcheck="false" oninput="checkAddCode()" onkeydown="if(event.key==='Enter'){event.preventDefault();doAddFriend();}">
      <input class="ai-prompt-in" id="frAddName" placeholder="Name them (optional)" maxlength="40" style="margin-top:8px" onkeydown="if(event.key==='Enter'){event.preventDefault();doAddFriend();}">
      <button class="parse-btn" onclick="doAddFriend()">Send friend request</button>
      <div class="fr-err" id="frErr"></div>
    </details>
    ${(()=>{const n=recsWaiting(),m=recsSent().length;return `<button class="src-opt" style="margin-top:16px;width:100%;text-align:left" onclick="openRecsToMe('in')">
      <div class="src-name">${icon('users')} From friends${n?` · ${n} waiting`:''}</div>
      <div class="src-sub">Everything they've sent you and everything you've sent${m?` · ${m} sent`:''} \u2014 add, turn down, reply, take back</div>
    </button>`;})()}`;
}
// Online first, then by name. One comparator, so the first paint and every
// presence repaint agree on the order.
function frOrder(a,b){return (frOnline[b.code]?1:0)-(frOnline[a.code]?1:0)||friendLabel(a).localeCompare(friendLabel(b));}
// Enough of a code to tell two unnamed friends apart without opening either.
function shortCode(c){return '…'+String(c||'').slice(-4);}
function flashSaved(){const e=document.getElementById('frSaved');if(!e)return;e.classList.add('on');clearTimeout(flashSaved._t);flashSaved._t=setTimeout(()=>e.classList.remove('on'),1400);}
// Say what is wrong with a pasted code while they can still fix it, rather than
// after they press send.
function checkAddCode(){
  const i=document.getElementById('frAddCode'),e=document.getElementById('frErr'); if(!i||!e)return;
  const v=cleanCode(i.value);
  if(!v){e.textContent='';return;}
  if(v===myFriendCode())e.textContent='That one is yours.';
  else if(friendsList().some(f=>f.code===v))e.textContent=`Already friends with ${friendDisplay(v,'them')}.`;
  else if(v.length<10)e.textContent='A friend code is at least 10 characters.';
  else e.textContent='';
}
