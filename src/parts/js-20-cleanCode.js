// Codes get pasted out of chats, links and screenshots. Take the code out of
// whatever came with it rather than rejecting the paste.
function cleanCode(raw){const m=String(raw||'').match(/[A-Za-z0-9]{10,64}/);return m?m[0]:String(raw||'').replace(/[^A-Za-z0-9]/g,'');}
// One friend, one row, one tap. Rename / remove / recommend / invite used to be
// scattered across the sheet and the row; they all live here now, opened by the
// person they apply to.
let frOpenCode=null, frArmedRemove=null, frRenaming=null, frUndo=null, _frArmT=null, _frUndoT=null;
function toggleFriendRow(code){frOpenCode=(frOpenCode===code)?null:code;frArmedRemove=null;frRenaming=null;renderFriends();
  if(frOpenCode){const r=document.querySelector(`.fr-row[data-code="${CSS.escape(code)}"] .fr-open`);if(r)r.focus();}}
function friendRow(f){
  const on=!!frOnline[f.code], open=frOpenCode===f.code, armed=frArmedRemove===f.code, renaming=frRenaming===f.code;
  return `<div class="fr-row has-open${open?' open':''}" data-code="${escH(f.code)}" style="flex-wrap:wrap">
    <button class="fr-open" aria-expanded="${open?'true':'false'}" onclick="toggleFriendRow('${escH(f.code)}')">
      <span class="fr-dot${on?' live':''}${frPresenceKnown?'':' unknown'}" data-dot style="background:${friendColor(f.code)}"></span>
      <span class="fr-info"><span class="fr-name">${escH(friendLabel(f))}</span><span class="fr-code" data-sub>${friendSub(f,on)}</span></span>
      <span class="fr-chev">${icon('chevron-right')}</span>
    </button>
    ${open?`<div class="src-picks" style="flex:1 0 100%;margin-top:2px">
      ${renaming?`<input class="ai-prompt-in" id="frRenameIn" style="flex:1 0 100%" maxlength="40" placeholder="Call them…" value="${escH(f.alias||f.name||'')}" onkeydown="if(event.key==='Enter'){event.preventDefault();commitRename('${escH(f.code)}');}if(event.key==='Escape'){event.preventDefault();frRenaming=null;renderFriends();}">
      <button class="src-chip on" onclick="commitRename('${escH(f.code)}')">${icon('check')} Save name</button>
      <button class="src-chip" onclick="frRenaming=null;renderFriends()">Cancel</button>`
      :`<button class="src-chip" onclick="recommendTo('${escH(f.code)}')">${icon('send')} Recommend</button>
      ${partyCode?`<button class="src-chip" onclick="partyInviteFriend('${escH(f.code)}')">${icon('users')} Invite to party</button>`:''}
      <button class="src-chip" onclick="startRename('${escH(f.code)}')">${icon('edit')} Rename</button>
      <button class="src-chip fr-danger${armed?' armed':''}" onclick="armRemoveFriend('${escH(f.code)}')">${icon('x')} ${armed?'Tap again to remove':'Remove'}</button>`}
      <div class="fr-code" style="flex:1 0 100%;margin-top:2px">${escH(f.code)}${f.alias&&f.name&&f.alias!==f.name?' · they call themselves '+escH(f.name):''}</div>
    </div>`:''}
  </div>`;
}
// Their state in one line: whether they're around, and enough to tell them apart
// when they never named themselves.
function friendSub(f,on){
  const fromThem=recsIn.filter(e=>e&&e.from&&e.from.code===f.code).reduce((n,e)=>n+((e.items||[]).length),0);
  const sentThem=recsSent().filter(e=>e&&e.code===f.code).length;
  const bits=[!frPresenceKnown?'Checking…':(on?'<span style="color:var(--fin)">Online now</span>':'Offline')];
  if(!f.alias&&!f.name)bits.push(shortCode(f.code));
  if(fromThem)bits.push(`${fromThem} rec${fromThem===1?'':'s'} from them`);
  if(sentThem)bits.push(`${sentThem} sent`);
  return bits.join(' · ');
}
// Renaming happens in the row, not in a browser prompt box — same place as
// everything else you can do to that person, and cancellable.
function startRename(code){frRenaming=code;frArmedRemove=null;renderFriends();
  const i=document.getElementById('frRenameIn');if(i){i.focus();i.select();}}
function commitRename(code){
  const i=document.getElementById('frRenameIn'); if(!i)return;
  const fr=friendsList(),f=fr.find(x=>x.code===code); if(!f)return;
  const v=i.value.trim().slice(0,40);
  if(v)f.alias=v; else delete f.alias;         // clearing it resets to their own name
  saveFriends(fr);
  frRenaming=null;renderFriends();
  toast(v?`Now called ${v}`:'Back to their own name');
}
function renameFriendPrompt(code){startRename(code);}   // old entry point, same behaviour
// Removing a friend can only be undone by both of you adding each other again,
// so it takes two taps AND leaves an undo behind. Both disarm themselves.
function armRemoveFriend(code){
  clearTimeout(_frArmT);
  if(frArmedRemove===code){frArmedRemove=null;removeFriendUndoable(code);return;}
  frArmedRemove=code;renderFriends();
  _frArmT=setTimeout(()=>{if(frArmedRemove===code){frArmedRemove=null;renderFriends();}},4000);
}
function removeFriendUndoable(code){
  const f=friendsList().find(x=>x.code===code); if(!f)return;
  frUndo={f,at:Date.now()};
  if(frOpenCode===code)frOpenCode=null;
  saveFriends(friendsList().filter(x=>x.code!==code));
  renderFriends();
  clearTimeout(_frUndoT);
  _frUndoT=setTimeout(()=>{frUndo=null;renderFriends();},12000);
}
function undoRemoveFriend(){
  if(!frUndo)return;
  const l=friendsList();
  if(!l.some(x=>x.code===frUndo.f.code)){l.push(frUndo.f);saveFriends(l);}
  frUndo=null;clearTimeout(_frUndoT);renderFriends();
  toast('Put back');
}
function undoHTML(){
  if(!frUndo)return '';
  return `<div class="fr-undo"><span class="fr-undo-t">Removed <b>${escH(friendLabel(frUndo.f))}</b>.</span>
    <button class="src-chip on" onclick="undoRemoveFriend()">${icon('rotate-ccw')||icon('check')} Undo</button></div>`;
}
// Straight from their row into the picker, with them already chosen — the old
// path made you pick shows, then hunt for the person you started from.
function recommendTo(code){
  recPickShows=new Set();recItemNotes={};recToFriends=new Set([code]);
  renderRecPick();openSheet('recPickSheet');
}
function copyFriendCode(){const c=myFriendCode();try{navigator.clipboard.writeText(c);toast('Code copied');}catch{toast(c);}}
async function doAddFriend(){
  const ci=document.getElementById('frAddCode'), ni=document.getElementById('frAddName');
  const code=cleanCode((ci||{}).value||''), name=(ni||{}).value||'';
  const e=document.getElementById('frErr');
  if(!code){if(e)e.textContent='Paste their friend code first.';if(ci)ci.focus();return;}
  if(e)e.textContent='Sending…';
  const err=await sendFriendRequest(code,name);
  // The code they typed stays put on failure — it is the one thing here that is
  // painful to retype, and half the failures are worth a second try.
  if(err){if(e)e.textContent=err;if(ci)ci.focus();return;}
  if(ci)ci.value='';if(ni)ni.value='';
  renderFriends();toast('Request sent. They have to accept it');
}
let recPickShows=new Set(),recToFriends=new Set(),recItemNotes={},recSel=null;
// Straight from the card: the show is already chosen, so this opens on the step
// that still needs you — the note and who it goes to. stopPropagation, or the
// card underneath opens the title at the same time.
function recThis(id,ev){
  try{ev.stopPropagation();ev.preventDefault();}catch(e){}
  const a=anime.find(x=>x.id===id); if(!a)return;
  recPickShows=new Set([id]);recToFriends=new Set();recItemNotes={};
  try{proceedRecommend();}catch(e){try{startRecommend();}catch(_){}}
}
// The selection bar could only move things between the four statuses, while a
// right-click on one card offered stars and favourite as well. Same objects, two
// different sets of powers depending on how you reached them. These are the two
// the bar was missing; the rest live behind "More", which opens the very menu a
// right-click gives you rather than a second copy of it.
function bulkRecommend(){
  const ids=[...(bulkSel||[])];
  if(!ids.length)return;
  recPickShows=new Set(ids);recToFriends=new Set();recItemNotes={};
  try{proceedRecommend();}catch(e){try{startRecommend();}catch(_){}}
}
function bulkMore(ev){
  try{ev&&ev.stopPropagation&&ev.stopPropagation();}catch(e){}
  const r=(ev&&ev.currentTarget&&ev.currentTarget.getBoundingClientRect)?ev.currentTarget.getBoundingClientRect():null;
  openBulkMenu(r?r.left:innerWidth/2, r?r.top:innerHeight/2, null);
}
function startRecommend(){recPickShows=new Set();recToFriends=new Set();recItemNotes={};renderRecPick();openSheet('recPickSheet');}
// Who's picked shows up in the picker too, so a pre-chosen friend is never a surprise.
function toggleRecPick(id){if(recPickShows.has(id))recPickShows.delete(id);else recPickShows.add(id);renderRecPick();}
function renderRecPick(){
  const box=document.getElementById('recPickBody');if(!box)return;
  const items=anime.filter(a=>a.title).slice().sort((a,b)=>(b.upd||0)-(a.upd||0));
  const rows=items.map(a=>{const on=recPickShows.has(a.id);return `<button class="pt-pick${on?' on':''}" onclick="toggleRecPick('${a.id}')">
    ${a.img?`<img src="${escH(a.img)}" alt="">`:`<div class="ph">${escH(((a.title||'?')[0]||'?').toUpperCase())}</div>`}
    <div class="pt-pick-info"><div class="pt-pick-t">${escH(a.title)}</div><div class="pt-pick-s">${escH(genresOf(a)[0]||(kindOf(a)==='read'?'Manga':'Anime'))}</div></div>
    <span class="pt-pick-check">${on?icon('check'):''}</span></button>`;}).join('');
  const preset=[...(recToFriends||[])].map(c=>friendDisplay(c)).filter(Boolean);
  box.innerHTML=(preset.length?`<p class="ai-desc" style="margin:2px 0 8px">Going to <b>${escH(preset.join(', '))}</b>.</p>`:'')
    +`<button class="src-opt" onclick="pickFromList()"><div class="src-name">${icon('home')} Pick right on your list</div><div class="src-sub">Browse your rows and tap shows to pick. Easiest way to find things</div></button>
    <div class="dt-label" style="margin-top:12px">Or quick-pick here</div>
    <div class="pt-picks">${rows||'<p class="ai-desc">Your list is empty.</p>'}</div>
    <button class="dt-watch rec-next rec-cta" onclick="proceedRecommend()">${icon('chevron-right')} Next — notes & friends (${recPickShows.size})</button>`;
}
// "Pick right on your list" — leave the sheets, tap posters in the home rows.
function pickFromList(){recSel=new Set(recPickShows);closeAll();render();document.body.classList.add('recsel');updateRecSelBar();toast('Tap shows to recommend, then Done');}
// ─── BULK SELECT (pointer devices) ──────────────────────────────────────────
// Moving fifteen shows out of Plan meant fifteen round trips through the detail
// sheet. On a desktop the gesture for "these ones" already exists in everyone's
// hands — click, shift-click — and it costs nothing to honour it: shift picks
// the range between the last card you touched and this one, in the order they
// are on screen, which is the order you are reading them in.
let bulkSel=null,_bulkAnchor=-1;
function bulkOn(){return !!(bulkSel&&bulkSel.size);}
function _cardIds(){
  // Prefer the rendered ORDER over the rendered MARKUP: with the grid filling in
  // as you scroll, a shift-click range that read only the DOM would stop at
  // whatever happened to be drawn.
  if(_gridAll&&_gridAll.length)return _gridAll.map(a=>a.id);
  return Array.prototype.slice.call(document.querySelectorAll('#pageEl .pcard')).map(c=>{
    const m=/pcTap\('([^']+)'/.exec(c.getAttribute('onclick')||'');return m?m[1]:'';});}
// Selection is a class on a card and a bar at the foot of the list. Going
// through render() for it meant rebuilding every card's markup on every tap,
// which is what made picking several feel like wading.
function syncBulkUI(){
  const ids=bulkSel||new Set();
  const pg=document.getElementById('pageEl'); if(!pg)return;
  pg.querySelectorAll('.pcard').forEach(c=>{
    const m=/pcTap\('([^']+)'/.exec(c.getAttribute('onclick')||'');
    if(m)c.classList.toggle('bulk',ids.has(m[1]));
  });
  const cur=pg.querySelector('.bulk-bar'), html=bulkBarHTML();
  if(!html){if(cur)cur.remove();return;}
  if(cur)cur.outerHTML=html; else pg.insertAdjacentHTML('beforeend',html);
  try{hydrateIcons(pg);}catch(e){}
}
function bulkToggle(id,range){
  const ids=_cardIds(), i=ids.indexOf(id);
  if(!bulkSel)bulkSel=new Set();
  if(range&&_bulkAnchor>=0&&i>=0){
    const [a,b]=_bulkAnchor<i?[_bulkAnchor,i]:[i,_bulkAnchor];
    for(let j=a;j<=b;j++)if(ids[j])bulkSel.add(ids[j]);
  }else{
    if(bulkSel.has(id))bulkSel.delete(id);else bulkSel.add(id);
    _bulkAnchor=i;
  }
  if(!bulkSel.size){bulkSel=null;_bulkAnchor=-1;}
  syncBulkUI();
}
function bulkClear(){bulkSel=null;_bulkAnchor=-1;syncBulkUI();}
// Everything the page is currently SHOWING, not everything you own — a filter
// or a search is a statement about what you are working on, and ⌘A inside a
// filtered view meaning "all 285 titles" would be a nasty surprise one keypress
// away from the bulk menu.
function bulkAll(){
  const ids=_cardIds();
  if(!ids.length){toast('Nothing to select');return;}
  bulkSel=new Set(ids);_bulkAnchor=0;syncBulkUI();
  toast(ids.length+' selected');
}
// A phone has no shift-click, so picking several had no entry point at all —
// long-press deliberately acts on the one thing you held. This is that entry
// point: it starts the selection with that card, and from there a plain tap
// adds and removes, which is what the desktop selection already does.
function startSelect(id){
  closeBulkMenu();
  bulkSel=new Set([id]);_bulkAnchor=_cardIds().indexOf(id);
  syncBulkUI();
  toast('Tap any others to add them',2600);
}
function bulkSetStatus(st){
  const ids=menuTargets().length?menuTargets():(bulkOn()?[...bulkSel]:[]);
  if(!ids.length)return;
  let n=0;
  ids.forEach(id=>{const a=anime.find(x=>x.id===id);if(a&&a.status!==st){a.status=st;touch(a);n++;}});
  const _lbl=statusLabel(st,viewKind==='read');
  _menuDone(n,ids.length===1?`Moved to ${_lbl}`:`${n} moved to ${_lbl}`);
}
// One menu, two ways in: right-click on a desktop, long-press on a phone. Both
// are the gesture people already use for "do something to this", and neither
// needs a mode to be entered first. If a selection is running it acts on all of
// it; if not, it acts on the card you touched.
// The two gestures do different jobs and must not bleed into each other:
//   shift / space  — build a selection of several
//   right-click, two-finger tap, long-press — act on ONE, right now
// So the menu carries its own target. Opened on a card that is part of a running
// selection it acts on all of them; opened on anything else it acts on that card
// alone and does NOT drag it into a selection — otherwise editing one show would
// leave you in a mode you never asked to enter.
let _bulkMenuOn=false,_menuIds=null;
function menuTargets(){return _menuIds&&_menuIds.length?_menuIds:(bulkOn()?[...bulkSel]:[]);}
function openBulkMenu(x,y,singleId){
  closeBulkMenu();
  _menuIds=singleId?[singleId]:(bulkOn()?[...bulkSel]:null);
  if(!menuTargets().length)return;
  const n=menuTargets().length;
  const one=n===1?anime.find(a=>a.id===menuTargets()[0]):null;
  const el=document.createElement('div');
  el.id='bulkMenu';el.className='bulk-menu';
  el.innerHTML=`<div class="bulk-menu-h">${one?schEsc(one.title).slice(0,42):n+' selected'}</div>`
    +Object.keys(STATUS_META).map(st=>`<button class="bulk-mi" onclick="bulkSetStatus('${st}')">${STATUS_META[st].icon}<span>Move to ${statusLabel(st,viewKind==='read')}</span></button>`).join('')
    +`<div class="bulk-menu-d"></div>`
    // Both were offered every time, so a show you had never favourited still
    // said "Remove favourite" underneath "Favourite". A menu should describe the
    // thing it was opened on: one entry when every target agrees, and both only
    // when a mixed selection genuinely needs the choice.
    +(()=>{
      const items=menuTargets().map(id=>anime.find(a=>a.id===id)).filter(Boolean);
      const favd=items.filter(a=>a.fav).length;
      const add=`<button class="bulk-mi" onclick="bulkFav(true)">${icon('heart')}<span>Favourite</span></button>`;
      const rm=`<button class="bulk-mi" onclick="bulkFav(false)">${icon('heart','fill')}<span>Remove favourite</span></button>`;
      if(!items.length)return add;
      if(favd===0)return add;                 // none are — only one of these makes sense
      if(favd===items.length)return rm;       // all are
      return add+rm;                          // mixed selection: both, deliberately
    })()
    +`<button class="bulk-mi" onclick="bulkRecommend()">${icon('send')}<span>Recommend\u2026</span></button>`
    +(one&&kindOf(one)==='watch'?`<button class="bulk-mi" onclick="openSeasonsDrawer('${one.id}')">${icon('layers')}<span>View all seasons\u2026</span></button>`:'')
    +(one?`<div class="bulk-menu-d"></div><button class="bulk-mi" onclick="startSelect('${one.id}')">${icon('check')}<span>Select more\u2026</span></button>`:'')
    +`<div class="bulk-menu-d"></div>`
    +`<div class="bulk-rate">${[2,4,6,8,10].map(r=>`<button class="bulk-star" onclick="bulkRate(${r})" aria-label="Rate ${r} out of 10">${r}</button>`).join('')}</div>`
  document.body.appendChild(el);
  // Placed where you clicked, then pulled back inside the window — a menu that
  // opens half off-screen is worse than one that opens somewhere predictable.
  const r=el.getBoundingClientRect();
  const px=Math.min(Math.max(8,(x||innerWidth/2)-r.width/2),innerWidth-r.width-8);
  const py=Math.min(Math.max(8,(y||innerHeight/2)),innerHeight-r.height-8);
  el.style.left=px+'px';el.style.top=py+'px';
  _bulkMenuOn=true;
  setTimeout(()=>document.addEventListener('pointerdown',_bulkMenuAway,{once:true}),0);
}
function _bulkMenuAway(ev){const m=document.getElementById('bulkMenu');if(m&&m.contains(ev.target)){document.addEventListener('pointerdown',_bulkMenuAway,{once:true});return;}closeBulkMenu();}
function closeBulkMenu(){const m=document.getElementById('bulkMenu');if(m)m.remove();_bulkMenuOn=false;_menuIds=null;}
// After acting, only clear a selection if the menu was acting ON one. Editing a
// single show should leave whatever you had picked exactly as it was.
function _menuDone(n,msg){
  const wasSelection=!_menuIds||_menuIds.length!==1||bulkOn()&&bulkSel.size===_menuIds.length;
  closeBulkMenu();
  if(wasSelection){bulkSel=null;_bulkAnchor=-1;}
  try{save();}catch(e){}render();
  toast(n?msg:'Already there');
}
function bulkFav(on){
  const ids=menuTargets();if(!ids.length)return;let n=0;
  ids.forEach(id=>{const a=anime.find(x=>x.id===id);if(a&&!!a.fav!==on){a.fav=on;touch(a);n++;}});
  _menuDone(n,`${n} ${on?'favourited':'unfavourited'}`);
}
function bulkRate(r){
  // This wrote 1-5 straight onto a scale that runs to ten, so rating a selection
  // "5" from here meant five OUT OF TEN while the same five stars in the old UI
  // had meant full marks. Snapped and marked like every other path that sets a
  // rating, so a bulk rating and a hand-set one mean the same thing.
  const v=snapRate(r);
  const ids=menuTargets();if(!ids.length)return;let n=0;
  ids.forEach(id=>{const a=anime.find(x=>x.id===id);if(a&&a.rating!==v){a.rating=v;a.r10=1;delete a.r10from5;touch(a);n++;}});
  _menuDone(n,`${n} rated ${fmtRate(v)}/10`);
}
// Long-press is the phone's right-click. It starts a selection with the card you
// held and opens the same menu, so nothing about the feature is desktop-only.
let _lpT=0,_lpX=0,_lpY=0,_lpFired=false;
function pcHoldStart(id,ev){
  try{
    const t=ev.touches&&ev.touches[0];if(!t)return;
    _lpX=t.clientX;_lpY=t.clientY;
    clearTimeout(_lpT);
    _lpT=setTimeout(()=>{
      try{if(navigator.vibrate)navigator.vibrate(12);}catch(e){}
      openBulkMenu(_lpX,_lpY,(bulkSel&&bulkSel.has(id))?null:id);
      _lpFired=true;
    },480);
  }catch(e){}
}
function pcHoldMove(ev){
  const t=ev.touches&&ev.touches[0];if(!t)return;
  if(Math.abs(t.clientX-_lpX)>10||Math.abs(t.clientY-_lpY)>10)clearTimeout(_lpT);   // it's a scroll
}
function pcHoldEnd(){clearTimeout(_lpT);}
function pcHoldConsumed(){if(_lpFired){_lpFired=false;return true;}return false;}
function bulkBarHTML(){
  if(!bulkOn())return '';
  return `<div class="bulk-bar">
    <span class="bulk-n">${bulkSel.size} selected</span>
    ${Object.keys(STATUS_META).map(st=>`<button class="bulk-b" onclick="bulkSetStatus('${st}')">${STATUS_META[st].icon} ${statusLabel(st,viewKind==='read')}</button>`).join('')}
    <button class="bulk-b" onclick="bulkFav(true)">${icon('heart')} Favourite</button>
    <button class="bulk-b" onclick="bulkRecommend()">${icon('send')} Recommend</button>
    <button class="bulk-b" onclick="bulkMore(event)">${icon('sort')} More</button>
    <button class="bulk-x" onclick="bulkClear()" aria-label="Clear selection">${icon('x')}</button>
  </div>`;
}
function pcMenu(id,ev){
  try{ev.preventDefault();}catch(e){}
  // Part of what you already picked → act on all of it. Otherwise → just this
  // one, and no selection is started.
  openBulkMenu(ev.clientX,ev.clientY,(bulkSel&&bulkSel.has(id))?null:id);
  return false;
}
function pcTap(id,ev){
  if(pcHoldConsumed())return;                 // the long-press already handled this
  if(recSel){if(recSel.has(id))recSel.delete(id);else recSel.add(id);const el=ev&&ev.currentTarget;if(el)el.classList.toggle('sel',recSel.has(id));updateRecSelBar();return;}
  // Shift or meta starts a selection; once one is running, a plain click keeps
  // adding to it rather than opening a sheet over the top of what you're doing.
  if(ev&&(ev.shiftKey||ev.metaKey||ev.ctrlKey)){ev.preventDefault();bulkToggle(id,ev.shiftKey);return;}
  if(bulkOn()){bulkToggle(id,false);return;}
  openDetail(id);
}
function updateRecSelBar(){const el=document.getElementById('recSelCount');if(el&&recSel)el.textContent=recSel.size+(recSel.size===1?' show':' shows');}
function cancelRecSel(){recSel=null;document.body.classList.remove('recsel');render();}
function doneRecSel(){if(!recSel||!recSel.size){toast('Tap a few shows first');return;}recPickShows=new Set(recSel);recSel=null;document.body.classList.remove('recsel');render();if(!recToFriends)recToFriends=new Set();renderRecSend();openSheet('recSendSheet');}
function proceedRecommend(){if(!recPickShows.size){toast('Pick at least one show');return;}if(!recToFriends)recToFriends=new Set();renderRecSend();openSheet('recSendSheet');}
function toggleRecFriend(code){if(recToFriends.has(code))recToFriends.delete(code);else recToFriends.add(code);renderRecSend();}
function setItemNote(id,v){recItemNotes[id]=v;}
function removeRecShow(id){recPickShows.delete(id);delete recItemNotes[id];renderRecSend();}
function renderRecSend(){
  const box=document.getElementById('recSendBody');if(!box)return;
  const shows=[...recPickShows].map(id=>anime.find(a=>a.id===id)).filter(Boolean);
  if(!shows.length){box.innerHTML='<p class="ai-desc">No shows selected.</p>';return;}
  const fr=friendsList();
  const noteRows=shows.map(a=>`<div class="rc-note">
    ${a.img?`<img class="rc-note-img" src="${escH(a.img)}" alt="" onerror="artFallback(this,${JSON.stringify(String(a.title||'?')).replace(/"/g,'&quot;')},'rc-note-ph')">`:`<div class="rc-note-ph">${escH(((a.title||'?')[0]||'?').toUpperCase())}</div>`}
    <div class="rc-note-main"><div class="rc-note-t">${escH(a.title)}</div>
    <input class="ai-prompt-in rc-note-in" placeholder="Note for this one (optional)" maxlength="300" value="${escH(recItemNotes[a.id]||'')}" oninput="setItemNote('${a.id}',this.value)"></div>
    <button class="rc-note-x" onclick="removeRecShow('${a.id}')" aria-label="Remove this show">${icon('x')}</button>
  </div>`).join('');
  const friendHTML=fr.length?fr.map(f=>{const on=recToFriends.has(f.code),live=!!frOnline[f.code];return `<button class="rs-pick${on?' on':''}" onclick="toggleRecFriend('${escH(f.code)}')"><span class="fr-dot" style="background:${live?'var(--fin)':friendColor(f.code)};${live?'box-shadow:0 0 0 3px var(--finbg)':''}"></span><span class="rs-name">${escH(friendLabel(f))}${live?' <span style="color:var(--fin);font-size:calc(12px*var(--tx,1))">online</span>':''}</span><span class="pt-pick-check">${on?icon('check'):''}</span></button>`;}).join(''):`<p class="ai-desc">No accepted friends yet. <b onclick="openSheet('friendsSheet')" style="color:var(--a);cursor:pointer">add a friend</b> first (they have to accept).</p>`;
  box.innerHTML=`<div class="dt-label">${icon('edit')} A note for each show</div>
    <p class="ai-desc">Personalise each one. A romance and a dark thriller can carry different notes.</p>
    <div class="rc-notes">${noteRows}</div>
    <div class="dt-label" style="margin-top:16px">${icon('users')} Send to</div>
    <div class="rs-list">${friendHTML}</div>
    <button class="dt-watch rec-cta" onclick="sendRecommend()"${(recToFriends.size&&fr.length)?'':' disabled'}>${icon('send')} Send${recToFriends.size?' to '+recToFriends.size:''}</button>`;
}
// ─── UNSEND A RECOMMENDATION ────────────────────────────────────────────────
// A recommendation is a message left in someone's mailbox, so a mis-send should
// be retractable — but only if we recorded sending it, which nothing did before.
const RECS_SENT='recs_sent';
function recsSent(){try{const a=JSON.parse(localStorage.getItem(RECS_SENT)||'[]');return Array.isArray(a)?a:[];}catch{return[];}}
function noteRecSent(code,id,items){
  try{
    const l=recsSent();
    // `titles` is what every older entry has and what the take-back copy reads;
    // `items` is the same list with the cover and the id, so a sent row can show
    // a poster instead of a letter. Both, because dropping `titles` would blank
    // every entry logged before today.
    l.unshift({code,id,at:Date.now(),titles:(items||[]).map(i=>i.title).filter(Boolean).slice(0,12),
      items:(items||[]).filter(i=>i&&i.title).slice(0,12).map(i=>({title:i.title,aniId:i.aniId||0,img:i.img||'',note:String(i.note||'')}))});
    localStorage.setItem(RECS_SENT,JSON.stringify(l.slice(0,60)));
  }catch(e){}
}
async function unsendRec(id,code){
  const from={code:myFriendCode(),name:myFriendName()||'A friend'};
  try{
    const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'rec_unsend',to:code,from,id})});
    const j=r.ok?await r.json():{};
    if(!j.ok)throw new Error('failed');
  }catch(e){toast('Couldn\u2019t reach the network. Try again');return;}
  try{localStorage.setItem(RECS_SENT,JSON.stringify(recsSent().filter(x=>!(x.id===id&&x.code===code))));}catch(e){}
  // The sent list moved into From Friends; repainting only Friends left the row
  // you just took back sitting there as though nothing had happened.
  try{renderRecsToMe();}catch(e){}
  try{renderFriends();}catch(e){}
  toast('Taken back');
}
// Everything you have ever recommended, not just what the local log remembers.
// The log only starts from when it was added, but the server files every envelope
// under the sender's code — so a sweep across the people you can still reach
// retracts the lot, including sends from long before any of this existed.
//
// The reach is bounded by knowing where to look: a recipient's code comes from the
// friends list, so anyone since removed cannot be swept. Said plainly in the UI
// rather than implying it got everything.
async function unsendEverything(){
  const codes=new Set();
  friendsList().forEach(f=>{if(f&&f.code)codes.add(f.code);});
  recsSent().forEach(e=>{if(e&&e.code)codes.add(e.code);});
  if(!codes.size){toast('Nobody to take anything back from');return;}
  const from={code:myFriendCode(),name:myFriendName()||'A friend'};
  let removed=0,failed=0;
  await Promise.all([...codes].map(async code=>{
    try{
      const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({op:'rec_unsend',to:code,from})});   // no id → every envelope of mine
      const j=r.ok?await r.json():{};
      if(j&&j.ok)removed+=(j.removed||0); else failed++;
    }catch(e){failed++;}
  }));
  try{localStorage.removeItem(RECS_SENT);}catch(e){}
  renderFriends();
  toast(removed?`Took back ${removed} recommendation${removed===1?'':'s'}`:(failed?'Couldn’t reach the network':'Nothing left to take back'));
}
function confirmUnsendEverything(){
  const n=friendsList().length;
  if(!confirm(`Take back every recommendation you have ever sent?\n\nThis sweeps all ${n} friend${n===1?'':'s'} and removes everything filed under your code — including sends from before WatchList kept a list of them.\n\nIt cannot reach anyone you have since removed as a friend, and anything already read has been read.`))return;
  unsendEverything();
}
// What they made of it. Only ever names shows THIS entry actually carried, so a
// pass on one thing can't read as a pass on everything you sent that friend.
function passedTitles(e){
  if(!e||!e.code||!Array.isArray(recsPassed)||!recsPassed.length)return '';
  const sent=(e.titles||[]).map(t=>String(t||'').toLowerCase()).filter(Boolean);
  if(!sent.length)return '';
  const hit=[];
  recsPassed.forEach(p=>{
    if(!p||!p.from||p.from.code!==e.code)return;
    const t=String(p.title||'').toLowerCase();
    if(t&&sent.includes(t)&&!hit.includes(p.title))hit.push(p.title);
  });
  if(!hit.length)return '';
  return hit.length===1?`passed on ${hit[0]}`:`passed on ${hit.length} of them`;
}
// What became of the things you sent, for one friend's entry in the sent list.
// A pass is already reported next door; this is the other half — the half worth
// sending something for.
const _echoWord={added:'added it',started:'started it',finished:'finished it',dropped:'dropped it'};
function echoBits(e){
  if(!e||!e.code||!Array.isArray(recsEcho)||!recsEcho.length)return '';
  const sent=(e.titles||[]).map(t=>String(t||'').toLowerCase());
  const mine=recsEcho.filter(x=>x&&x.from&&x.from.code===e.code&&sent.includes(String(x.title||'').toLowerCase()));
  if(!mine.length)return '';
  // Furthest along wins: "finished it" says everything "added it" did.
  const rank={added:1,started:2,dropped:3,finished:4};
  const best={};
  mine.filter(x=>x.kind!=='note').forEach(x=>{
    const t=String(x.title||'');
    if(!best[t]||rank[x.kind]>rank[best[t].kind])best[t]=x;
  });
  const stages=Object.keys(best).map(t=>`${escH(t)} \u2014 ${_echoWord[best[t].kind]||best[t].kind}`);
  const notes=mine.filter(x=>x.kind==='note'&&x.note)
    .slice(-3)
    .map(x=>`<div class="rec-echo-note">\u201c${escH(x.note)}\u201d</div>`).join('');
  return (stages.length?`<div class="rec-echo">${stages.join(' \u00b7 ')}</div>`:'')+notes;
}
function sentRecsHTML(){
  const l=recsSent();
  const sweep=(friendsList().length||l.length)
    ? `<button class="chat-clear" style="margin-top:8px" onclick="confirmUnsendEverything()">${icon('trash')} Take back everything I've ever sent</button>`
    : '';
  if(!l.length)return sweep?`<div class="dt-label" style="margin-top:16px">${icon('send')} You recommended</div>
    <p class="ai-desc">Nothing here yet. Anything you send from now on shows up here, and you can take it back.</p>${sweep}`:'';
  return `<div class="dt-label" style="margin-top:16px">${icon('send')} You recommended</div>
    <p class="ai-desc">Sent something by mistake? Take it back, and it disappears from their app the next time they open it.</p>
    ${l.slice(0,12).map(e=>{
      const who=friendDisplay(e.code,'A friend');
      const when=(()=>{const d=Math.round((Date.now()-(e.at||0))/86400000);return d<=0?'today':d===1?'yesterday':d+' days ago';})();
      const passed=passedTitles(e);
      return `<div class="src-opt" style="display:flex;align-items:center;gap:8px">
        <div style="flex:1;min-width:0">
          <div class="src-name">${escH(e.titles&&e.titles.length?e.titles.join(', '):'A recommendation')}</div>
          <div class="src-sub">to ${escH(who)} · ${escH(when)}${passed?` · <span class="rec-passed">${escH(passed)}</span>`:''}</div>
          ${echoBits(e)}
        </div>
        <button class="src-chip" onclick="unsendRec('${escH(e.id)}','${escH(e.code)}')">Take back</button>
      </div>`;}).join('')}${sweep}`;
}
async function sendRecommend(){
  const fr=friendsList();
  if(!recToFriends.size||!recPickShows.size||!fr.length){toast('Pick shows and a friend');return;}
  const items=[...recPickShows].map(id=>anime.find(a=>a.id===id)).filter(Boolean).map(a=>({aniId:a.aniId||0,title:a.title,img:a.img||'',genre:a.genre||'',kind:kindOf(a)==='read'?'read':'watch',note:String(recItemNotes[a.id]||'').trim()}));
  if(!items.length){toast('Nothing to send');return;}
  const from={code:myFriendCode(),name:myFriendName()||'A friend'};
  // fire all sends at once — a 5-friend send is as fast as a 1-friend send
  const results=await Promise.all([...recToFriends].map(async code=>{
    try{const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'rec_send',to:code,from,items})});const j=r.ok?await r.json():{};
      if(j&&j.ok)noteRecSent(code,j.id||'',items);
      return !!(j&&j.ok);}catch(e){return false;}
  }));
  const ok=results.filter(Boolean).length,fail=results.length-ok;
  closeAll();
  toast(ok?`Sent to ${ok} friend${ok>1?'s':''}${fail?` (${fail} failed)`:''}`:'Send failed — try again');
}
// Open a URL outside the app — these sites refuse framing. In the native shell we
// hand it to iOS (opens Safari); on the web it opens a new tab.
function openExternal(url){
  url=String(url==null?'':url).trim();
  // Only ever hand off real web links. Anything else — javascript:, data:, blob:,
  // custom schemes — could run in-page or exfiltrate, so it never leaves here.
  // Returns whether the hand-off actually happened. It used to return nothing,
  // so a caller could only assume it worked -- and the screen then celebrated a
  // trip that never started: the launch card naming the site it was going to,
  // over a toast saying the link could not be opened.
  if(!/^https?:\/\//i.test(url)){toast('That link can’t be opened');return false;}
  if(typeof IS_NATIVE!=='undefined'&&IS_NATIVE){try{window.webkit.messageHandlers.wl.postMessage({type:'openurl',url});return true;}catch(e){}}
  // NOTHING HERE IS ALLOWED TO TAKE THE APP AWAY.
  //
  // The old line ended `catch(e){location.href=url}` — so the one case it was
  // written for, the hand-off failing, navigated WatchList itself to the
  // streaming site. You did not get a tab, you lost the app: your place in the
  // list, the sheet you had open, the lot, with the back button as the only way
  // home. A hand-off that cannot open a tab must leave you exactly where you
  // were standing.
  //
  // An anchor click is also the more reliable opener of the two. The browser
  // treats it as a navigation you asked for, so it survives pop-up blocking that
  // window.open does not — and openInSafari below already records why that
  // matters: window.open does nothing at all from a home-screen app, which is
  // how this is used on a phone.
  let opened=false;
  try{
    const a=document.createElement('a');
    a.href=url;a.target='_blank';a.rel='noopener noreferrer';
    a.style.display='none';
    document.body.appendChild(a);a.click();a.remove();
    opened=true;
  }catch(e){}
  // Only reached if the anchor could not even be clicked. window.open returns
  // null when it is blocked rather than throwing, which is why the old catch
  // never ran and a blocked hand-off looked like the button doing nothing.
  if(!opened){try{opened=!!window.open(url,'_blank','noopener');}catch(e){opened=false;}}
  if(!opened){
    // Detectable failure, so say so and hand over something tappable instead of
    // failing silently. The link is the only thing that can still work here.
    toast('Your browser blocked that tab',9000,{href:url,label:'Open it'});
    return false;
  }
  // Where the browser allows it, stay on WatchList. Chrome and Safari will take
  // the focus anyway; this costs nothing and keeps you here in the ones that do
  // not insist.
  try{window.focus();}catch(e){}
  return true;
}
// This used to be a second, weaker copy of fillSourceTokens that understood
// three tokens out of eighteen. A template using {slug_}, {anilistid}, {ep2} or
// any title variant came out of the in-app player correctly and out of THIS path
// broken — same show, same template, different address — and this is the path
// that hands a URL to the browser. It also derived the slug from the title
// instead of using the one learned from the site itself, so the site's own
// spelling was thrown away at exactly the moment it mattered.
function launchURL(a,epOverride){
  // a._rt = the real title when an admin has renamed what they see. Links must
  // follow the real one or the show simply doesn't open.
  const real=a._rt||a.title;
  const src=streamSource()||(freeDefault()||{}).url||'';
  if(!src)return '';
  const ep=(epOverride>0?epOverride:watchEpisode(a))||1;
  if(!SRC_TOKEN_RE.test(src))return src;
  const built=fillSourceTokens(src,Object.assign({},a,{title:real}),ep);
  return srcURLBroken(built)?findUrl(a):built;
}
function sourceName(){
  const s=streamSource(); if(!s)return (freeDefault()||{}).name||'your own site';
  const p=WATCH_PRESETS.find(x=>x.url===s); if(p)return p.name;
  try{return new URL(s.replace(/\{[^}]+\}/g,'x')).hostname.replace(/^www\./,'');}catch{return 'the site';}
}
// ─── SOURCES: two setups, not one with a footnote ───────────────────────────
// Reading had a single input tucked at the bottom of the watch fold, so manga
// felt like an afterthought and the teach-by-paste flow — the good part — was
// anime-only. The sheet now has two halves with the same tools in each.
function srcTab(){try{return localStorage.getItem('src_tab')==='read'?'read':'watch';}catch{return'watch';}}
function setSrcTab(t){try{localStorage.setItem('src_tab',t==='read'?'read':'watch');}catch{}renderSource();}
function readSourceHTML(rcustom){
  const host=u=>{try{return new URL(String(u).replace(/\{[^}]+\}/g,'x')).hostname.replace(/^www\./,'');}catch{return String(u).slice(0,32);}};
  // Same fix as the anime tab: a newcomer met the paste-your-own-reader form
  // before anything said Read already works, which reads as required setup.
  // There is no built-in reader any more, so this stops claiming there is
  // "nothing to set up" — there is exactly one thing, said once, with the box to
  // do it in directly below rather than folded away under a different name.
  return `
    <div class="src-now">
      <div class="src-now-t">${icon('book')} ${rcustom
        ? `Tap <b>Read</b> on any series and it'll open ${escH(host(rcustom))}.`
        : `Tap <b>Read</b> and WatchList will ask which reader to use.`}</div>
      <div class="src-now-s">Manga, manhwa, manhua, webtoons and light novels all use this. Kept separate from anime: changing one never touches the other.</div>
    </div>

    <div class="dt-label">${icon('book')} Where Read opens</div>
    ${rcustom?`<div class="src-opt on">
      <div class="src-name">${escH(host(rcustom))} <span class="src-tag">Yours</span></div>
      <div class="src-sub">${escH(String(rcustom).slice(0,72))}</div>
    </div>`:`<p class="ai-desc" style="margin:0 0 4px">Nothing set yet. Open the reader you already use, go to any chapter, and paste that address below \u2014 that one link is the whole setup.</p>`}

    ${isAdminDevice()?`<details class="src-fold" data-fold="mualerts" style="margin-top:16px" ontoggle="if(this.open)loadMuList()">
      <summary>${icon('bell')} Chapter alerts \u2014 what each series matched</summary>
      <p class="ai-desc">Alerts come from MangaUpdates, matched to your series by title. A title they spell differently can match the wrong entry or nothing at all \u2014 this is where to correct it.</p>
      <div id="muList"><p class="ai-desc">Open to load\u2026</p></div>
    </details>`:''}

    <details class="src-fold" data-fold="readown" style="margin-top:16px">
      <summary>${icon('edit')} Use a reader of your own</summary>
      <p class="ai-desc" style="margin:8px 0 12px;font-size:calc(13px*var(--tx,1))">Open your reader, go to <b>any</b> chapter of <b>any</b> series, and paste that page's address. That one link is the whole setup — WatchList works out the pattern and uses it for everything you read.</p>
      <textarea class="ai-prompt-in urlin" rows="2" id="rsrcQuickIn" placeholder="paste that chapter's address" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="url" oninput="readQuickSetup()" onkeydown="if(event.key==='Enter')event.preventDefault();"></textarea>
      <div id="rsrcQuickOut" class="src-quick-out" style="display:none"></div>
      ${rcustom?`<button class="src-quick-share" onclick="setReadSource('')" style="margin-top:8px">${icon('x')} Clear it<span>${escH(host(rcustom))} is set right now</span></button>`:''}
    </details>

    <details class="src-fold" data-fold="readmore" style="margin-top:16px">
      <summary>${icon('settings')} Write the address out yourself</summary>
      <p class="ai-desc">Only if the paste box didn't suit.</p>
      <textarea class="ai-prompt-in urlin" rows="2" id="rsrcCustom" placeholder="https://reader.com/manga/{slug}/chapter-{ch}" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="url" onkeydown="if(event.key==='Enter')event.preventDefault();">${rcustom?escH(String(rcustom)):''}</textarea>
      <button class="parse-btn" onclick="saveReadSource()">Use this site instead</button>
      <div class="src-toks" style="margin-top:8px">
        ${['{query}','{slug}','{ch}','{titleRomaji}','{titleEnglish}'].map(t=>`<button type="button" class="src-tok" onclick="insertReadToken('${t}')">${t}</button>`).join('')}
      </div>
      <p class="ai-desc" style="margin-top:8px;font-size:calc(12px*var(--tx,1))"><code>{slug}</code> is the series name as that site writes it, <code>{ch}</code> the chapter number. Leave <code>{ch}</code> out and Read opens the series page.</p>
    </details>`;
}
// The same teach-by-paste the anime side uses — one chapter's address is enough
// to work out the pattern for every series.
function readQuickSetup(){
  const inp=document.getElementById('rsrcQuickIn'),out=document.getElementById('rsrcQuickOut');
  if(!inp||!out)return;
  const raw=(inp.value||'').trim();
  // Was `raw.length<12`, a guard against reacting to half-typed text that also
  // refused netflix.com (11 characters), hulu.com and max.com — the shortest and
  // likeliest things anyone would paste. Length was never the question: a dot with
  // something after it is what makes an address, so that is what it asks for.
  if(raw.length<4||!/[a-z0-9-]\.[a-z]{2,}/i.test(raw)){out.style.display='none';return;}
  const url=normSrc(raw);
  let tpl=templatizeSearchURL(url).replace(/\{ep\}/g,'{ch}');
  // Readers are mostly SERIES pages — /comics/<name>, /manga/<name>, /series/<name>
  // — with no chapter in the address at all, so the episode-shaped templatiser
  // finds nothing to hold on to. The last path segment IS the series name here,
  // so take it. Many readers append a fixed token to every slug (some end
  // them all with the same short hex); that stays in the template, or every other
  // series would resolve to a 404.
  if(!/\{(query|slug|ch)\}/.test(tpl)){
    try{
      const u=new URL(url), segs=u.pathname.split('/').filter(Boolean);
      // The whole segment is the slug, code and all. Some readers append
      // a per-series code — verified: -059be resolves for one series and 404s on
      // the next — so keeping it in the template poisons every other series. The
      // per-series name is learned instead, which is what {slug} is for.
      const nameSeg=i=>{segs[i]='{slug}';};
      if(segs.length){
        // A chapter in the address must become {ch}, not {slug} — otherwise every
        // series resolves to the one chapter number that happened to be pasted.
        const CH=/^(chapter|chap|ch|c|episode|ep|e)[-_]?(\d+(?:[.-]\d+)?)$/i;
        const last=segs.length-1;
        if(CH.test(segs[last])){
          segs[last]=segs[last].replace(/\d+(?:[.-]\d+)?$/,'{ch}');
          if(last-1>=0)nameSeg(last-1);
        } else if(/^\d+(?:\.\d+)?$/.test(segs[last])&&last-1>=0){
          segs[last]='{ch}'; nameSeg(last-1);      // .../series-name/235
        } else nameSeg(last);
        tpl=u.origin+'/'+segs.join('/')+(u.pathname.endsWith('/')?'/':'')+u.search;
      }
    }catch(e){}
  }
  out.style.display='block';
  if(!/\{(query|slug|ch)\}/.test(tpl)){
    out.innerHTML=`<div class="src-quick-bad">${icon('search')} I can't tell which series that address points at.<br>Copy a <b>single chapter's</b> page — its address usually has the series name in it.</div>`;
    out.dataset.tpl='';return;
  }
  let site='your site';try{site=new URL(url).hostname.replace(/^www\./,'');}catch(e){}
  out.dataset.tpl=tpl;
  const deep=/\{(ch|ch2|ch3|chapter)\}/i.test(tpl);
  out.innerHTML=`<div class="src-quick-ok">${icon('check')} Got it. <b>${escH(site)}</b><br>
    <span style="font-family:ui-monospace,Menlo,monospace;font-size:calc(12px*var(--tx,1));word-break:break-all;opacity:.8">${escH(tpl)}</span></div>
    ${deep?'':`<p class="ai-desc" style="margin:8px 0 0;font-size:calc(12px*var(--tx,1))">That address points at the <b>series</b>, so Read will open its chapter list. Paste <b>a chapter's</b> address instead and every chapter becomes one tap.</p>`}
    <button class="parse-btn" style="margin-top:8px" onclick="readQuickUse()">Use this for everything I read</button>`;
}
function readQuickUse(){
  const out=document.getElementById('rsrcQuickOut'); if(!out||!out.dataset.tpl)return;
  setReadSource(out.dataset.tpl);
  const i=document.getElementById('rsrcQuickIn'); if(i)i.value='';
}
// ─── CHAPTER ALERTS: fix a wrong match ──────────────────────────────────────
// The alert pipeline finds each series on MangaUpdates by name. Names differ
// between databases, so some series match the wrong entry and some match none —
// and either way the symptom is silence. This makes the match visible and
// correctable instead of leaving you to wonder why nothing arrives.
const flatT=t=>String(t||'').toLowerCase().replace(/[^a-z0-9]/g,'');
async function loadMuList(){
  const box=document.getElementById('muList'); if(!box)return;
  box.innerHTML='<p class="ai-desc">Checking\u2026</p>';
  let r;try{r=await adminCall('/mu-list');}catch{box.innerHTML='<p class="ai-desc">Couldn\u2019t reach the network.</p>';return;}
  if(!r||!r.ok){box.innerHTML='<p class="ai-desc">'+escH((r&&r.error)||'Error')+'</p>';return;}
  const list=r.series||[];
  if(!list.length){box.innerHTML='<p class="ai-desc">No manga is being tracked yet \u2014 add some with Reading or Plan status and turn notifications on.</p>';return;}
  box.innerHTML=list.map(x=>{
    // Show what it actually landed on. A manhwa that matched a five-chapter
    // "Manga" is the tell that the name collided with something unrelated.
    let state;
    if(x.matched)state=`${x.muTitle||('MU '+x.muId)}${x.muType?' \u00b7 '+x.muType:''}${x.chapter?' \u00b7 latest ch '+x.chapter:''}`;
    else if(x.unresolved)state='no match on MangaUpdates \u2014 common for Webtoon Originals';
    else state='not looked up yet';
    const odd=x.matched&&x.muTitle&&x.title&&flatT(x.muTitle)!==flatT(x.title)&&!flatT(x.muTitle).includes(flatT(x.title))&&!flatT(x.title).includes(flatT(x.muTitle));
    return `<div class="src-opt" style="display:block">
      <div class="src-name">${escH(x.title||('AniList '+x.aniId))}${x.country&&x.country!=='JP'?` <span class="src-tag">${escH(x.country)}</span>`:''}</div>
      <div class="src-sub"${odd?' style="color:#ff9b9b"':''}>${odd?'\u26a0 ':''}${escH(state)}</div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <input class="ai-prompt-in" id="mu_${x.aniId}" placeholder="MangaUpdates id, or the name they use" autocomplete="off" spellcheck="false">
        <button class="src-chip on" onclick="muPin(${x.aniId})">Pin</button>
        ${x.matched||x.unresolved?`<button class="src-chip" onclick="muPin(${x.aniId},1)">Clear</button>`:''}
      </div>
    </div>`;
  }).join('');
}
async function muPin(aniId,clear){
  const el=document.getElementById('mu_'+aniId);
  const value=clear?'':String((el&&el.value)||'').trim();
  if(!clear&&!value){toast('Paste an id, or the name they use');return;}
  let r;try{r=await adminCall('/mu-pin',{aniId,value,clear:clear?1:0});}catch{toast('Couldn\u2019t reach the network');return;}
  if(!r||!r.ok){toast((r&&r.error)||'Didn\u2019t work');return;}
  toast(r.note||'Saved');
  loadMuList();
}
function insertReadToken(t){
  const el=document.getElementById('rsrcCustom'); if(!el)return;
  const a=el.selectionStart||el.value.length,b=el.selectionEnd||a;
  el.value=el.value.slice(0,a)+t+el.value.slice(b);
  el.focus();el.setSelectionRange(a+t.length,a+t.length);
}
// WHAT WILL WATCH ACTUALLY OPEN?
//
// Every part of this was knowable and none of it was shown. A source with no
// episode in it can only ever open a homepage; a template built around an id
// the app cannot derive sends every show to whichever one taught it; an
// address published by the service beats both. The person pressing Watch found
// out which of those they had by pressing Watch and looking at where they
// landed — and if it was wrong, nothing said why, or which of the three
// different problems it was.
//
// So: name a real show from the list, resolve the address exactly as Watch
// will, and show it. Being able to read the thing before you tap it is most of
// what "control over links" means.
let _lnkIdx=0;
function linkSampleTitles(){
  try{
    const all=(anime||[]).filter(a=>a&&kindOf(a)==='watch'&&a.aniId);
    const rank=a=>a.status==='watching'?0:(a.status==='plan'?1:2);
    return all.sort((x,y)=>rank(x)-rank(y)).slice(0,12);
  }catch(e){return [];}
}
function cycleLinkSample(){ _lnkIdx++; try{renderSource();}catch(e){} }
function testLinkSample(){
  const t=linkSampleTitles(); if(!t.length)return;
  const a=t[_lnkIdx%t.length];
  let u=''; try{u=(streamURL(a,watchEpisode(a)||1)||{}).url||'';}catch(e){}
  if(!u){toast('No address to open yet');return;}
  try{openExternal(u);}catch(e){}
}
function linkPreviewHTML(){
  const titles=linkSampleTitles();
  if(!titles.length)return '';
  const a=titles[_lnkIdx%titles.length];
  const ep=(typeof watchEpisode==='function'&&watchEpisode(a))||1;
  const src=effectiveSource(a)||'';
  let url=''; try{url=(streamURL(a,ep)||{}).url||'';}catch(e){}
  // streamURL only knows a source of your own. On a device that has none it
  // returns nothing, and this panel then said "no source is set for this show"
  // directly beneath a choice reading "Goes to Miruro, in a new tab" -- two
  // lines of the same screen contradicting each other, and the panel was the
  // one that was wrong. Watch opens findUrl(), so findUrl() is what a preview
  // of Watch has to show.
  if(!url){ try{url=findUrl(a)||'';}catch(e){} }
  let off=null; try{off=officialWatch(a,ep);}catch(e){}
  const pinned=!!(a.srcUrl&&String(a.srcUrl).trim());
  // Four genuinely different situations, told apart rather than blurred into
  // "it opens something".
  let what,tone;
  if(!url){ what='Nothing to open — no source is set for this show'; tone='bad'; }
  else if(wentToSearch(a,url)){ what='The site\u2019s search for this show. It has its own name for it, and nothing has taught this one yet'; tone='ok'; }
  else if(off&&off.url===url&&off.exact){ what='The exact episode, as published by the service'; tone='good'; }
  else if(off&&off.url===url){ what='This show\u2019s own page. No episode address is published for it'; tone='ok'; }
  else if(SRC_TOKEN_RE.test(src)){ what='Built from your template'; tone='ok'; }
  // No source of your own: Watch opened the built-in default, whose address carries the episode.
  // This fell through to the red warning below, which is about a source YOU typed in.
  else if(!src&&url&&(()=>{try{return url.indexOf(new URL(DEFAULT_SRC.url.replace(/\{[^}]*\}/g,'x')).hostname)>=0;}catch(e){return false;}})()){ what='The default source, built for this episode'; tone='ok'; }
  else { what='Your source has no episode in it, so Watch can only open the site itself'; tone='bad'; }
  const col=tone==='good'?'var(--fin)':(tone==='bad'?'#ff6b6b':'var(--wat)');
  return `
    <div class="dt-label" style="margin-top:16px">${icon('external')} What Watch will open</div>
    <div class="src-opt" style="display:block">
      <div class="src-name">${escH(a.title||'A show')} · episode ${ep}${pinned?' <span class="src-tag">pinned link</span>':''}</div>
      <div class="src-sub" style="color:${col};margin-top:4px">${what}</div>
      <div class="lnk-url">${escH(url||'—')}</div>
      <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
        ${titles.length>1?`<button class="src-chip" onclick="cycleLinkSample()">Another show</button>`:''}
        ${url?`<button class="src-chip" onclick="testLinkSample()">Open it</button>`:''}
      </div>
      ${tone==='bad'&&src?`<p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin-top:8px">Paste one episode address into the box above and the rest follow — these sites put the episode in the address, so teaching it one show teaches it every episode of that show.</p>`:''}
    </div>`;
}
// Putting one back is a tap; putting thirty back should not be thirty taps.
// It clears the list in one write rather than calling toggleHiddenSrc in a
// loop — that function toasts and re-renders on every call, so looping it would
// fire thirty toasts and rebuild the sheet thirty times to do one thing.
function unhideAllSrc(){
  let n=0;
  try{
    n=(hiddenSrc()||[]).length;
    if(!n)return;
    localStorage.setItem(HIDE_KEY,'[]');
    toast(n===1?'Brought it back':`Brought all ${n} back`);
  }catch(e){}
  try{renderSource();}catch(e){}
}
// The manage list is the same list whichever state the screen is in, so it is
// written once and called from both. It used to live inline in one branch,
// which is why the other branch could not have it.
function manageFoldHTML(O,host,custom){
  return `
    <details class="src-fold" data-fold="settings"${O('settings')} style="margin-top:16px">
      <summary>${icon('settings')} Manage the list of sites</summary>

      <div class="dt-label" style="margin-top:12px">Your sources</div>
      <label class="ct-dk">Only the sites I added<span class="ct-tgl"><input type="checkbox" id="onlyMineTgl" ${onlyMine()?'checked':''} onchange="setOnlyMine(this.checked)"><span class="ct-tgl-track"></span></span></label>
      <p class="ai-desc" style="margin-top:8px">Tap a name to rename it, or Hide the ones you never want to see.</p>
      <!-- Hidden sources used to keep a full-width row each, with their own
           button saying "Unhide" — so hiding most of the list left
           twenty-eight identical rows saying the same word, which is longer and
           louder than the list you were trying to shorten. A thing you have put
           away should take less room than a thing you use, not the same. The
           ones you use stay as rows; the ones you hid become chips you tap to
           bring back. -->
      ${allKnownSources().filter(s=>!isHiddenSrc(s.name)).map(s=>{const q=escH(s.name).replace(/'/g,"\\'");
        return `<div class="src-opt" style="display:flex;align-items:center;gap:8px" onclick="renameSrcPrompt('${jsq(q)}')">
          <div style="flex:1;min-width:0"><div class="src-name">${escH(srcLabel(s.name))}</div><div class="src-sub">${escH(host(s.url||''))}</div></div>
          <button class="src-chip" onclick="event.stopPropagation();toggleHiddenSrc('${jsq(q)}')">Hide</button>
        </div>`;}).join('')}
      ${(()=>{const hid=allKnownSources().filter(s=>isHiddenSrc(s.name));
        if(!hid.length)return '';
        return `<div class="dt-label" style="margin-top:16px">Hidden · ${hid.length}</div>
        <p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin-top:4px">Tap one to bring it back.</p>
        <div class="src-picks" style="margin-top:8px">${hid.map(s=>{const q=escH(s.name).replace(/'/g,"\\'");
          return `<button class="src-chip" onclick="toggleHiddenSrc('${jsq(q)}')">${escH(srcLabel(s.name))}</button>`;}).join('')}</div>
        ${hid.length>1?`<button class="sync-quiet" onclick="unhideAllSrc()">Bring all ${hid.length} back</button>`:''}`;})()}

      <div class="dt-label" style="margin-top:20px">Add one yourself</div>
      <p class="ai-desc">Only if the paste box above didn't suit — a service you subscribe to, or an address you want to write out.</p>
      ${onlyMine()?'':`<div class="src-picks">${REGIONAL_SERVICES
        .filter(s=>!customServices().some(c=>c.name.toLowerCase()===s.name.toLowerCase()))
        .map(s=>`<button class="src-chip" onclick="addRegional('${jsq(s.name)}')">${escH(s.name)} <span style="opacity:.55">${escH(s.region)}</span></button>`).join('')}</div>`}
      <textarea class="ai-prompt-in urlin" rows="2" id="srcCustom" placeholder="https://site.com/watch/{slug}/ep-{ep}" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="url" style="margin-top:8px" oninput="csHintName()" onkeydown="if(event.key==='Enter')event.preventDefault();">${custom&&!WATCH_PRESETS.some(p=>p.url===custom)&&!customServices().some(s=>s.url===custom)?escH(custom):''}</textarea>
      <input class="ai-prompt-in" id="csName" placeholder="name (auto-filled)" value="" autocomplete="off" spellcheck="false" style="margin-top:8px">
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="parse-btn" style="flex:1" onclick="addCustomServiceFromForm()">Save and use it</button>
        <button class="parse-btn" style="flex:0 0 auto;width:auto;padding:0 16px" onclick="testSource()">${icon('search')} Test</button>
      </div>
      <div id="srcTest" style="display:none;margin-top:8px;padding:8px 12px;border-radius:10px;background:var(--bg2);color:var(--t2);font:calc(12px*var(--tx,1))/1.45 ui-monospace,Menlo,monospace;word-break:break-all;white-space:pre-wrap"></div>
      <div class="src-toks" style="margin-top:8px">
        ${['{query}','{slug}','{ep}','{ep2}','{ep3}','{titleRomaji}','{titleEnglish}'].map(t=>`<button type="button" class="src-tok" onclick="insertSrcToken('${t}')">${t}</button>`).join('')}
      </div>
      <div class="src-picks" style="margin-top:8px">
        <button class="src-chip${!slugPref()?' on':''}" onclick="setSlugPref('')">Auto spelling</button>
        <button class="src-chip${slugPref()==='romaji'?' on':''}" onclick="setSlugPref('romaji')">Romaji</button>
        <button class="src-chip${slugPref()==='english'?' on':''}" onclick="setSlugPref('english')">English</button>
      </div>
      <p class="ai-desc" id="srcExNote" style="margin-top:8px;font-size:calc(12px*var(--tx,1))">${srcExNoteHTML()}</p>
      ${frameBlockedHTML()}
      ${looseFramesHTML()}
      ${subLagHTML()}

      ${IS_NATIVE?`
      <div class="dt-label" style="margin-top:20px">${icon('film')} Services you pay for</div>
      <p class="ai-desc">Tick what you subscribe to and Watch offers "Open in …" for each.</p>
      <div class="src-picks">${PAID_SERVICES.map(s=>`<button class="src-chip${myServices().includes(s.id)?' on':''}" onclick="toggleService('${s.id}')">${s.name}</button>`).join('')}</div>`:''}

    </details>`;
}
// ── WHEN WATCH HAS NOWHERE TO GO ─────────────────────────────────────────────
//
// seedHiddenDefaults() hides every built-in on first run — a deliberate clean
// slate, so the app never pushes anyone at a service. The screen did not know
// that, and still led with "Open a site" selected, its sub-line reading "Pick
// one below first", and nothing below it to pick: freeDefault() returns null
// once everything is hidden, so the preview underneath said "Nothing to open"
// in red. A fresh device met a setting that was already wrong and offered no
// way to make it right.
//
// Two states were being told apart by nobody: the seed hid these, or the person
// did. A site someone hid should stay hidden. A site hidden only because the app
// starts empty is a suggestion the app is entitled to make, and ONLY while there
// is nothing set at all — the moment anything is chosen, the ordinary rules
// apply again and a hidden site is hidden.
//
// The paste box leads, because it is the one route that plays inside WatchList
// and the one the rest of this screen is built around: give it any episode
// address and it works out how that site builds links, so every other episode
// follows. The services underneath hand off to the browser.
function sourceSetupHTML(){
  return `
    <div class="dt-label">${icon('play')} Watch has nowhere to go yet</div>
    <p class="ai-desc" style="margin:4px 0 12px">Nothing is set up for you, on purpose — the app does not send you
      anywhere you did not choose. Paste where you watch and Watch goes there.</p>

    <div class="src-choice src-setup on">
      <div class="src-choice-body" style="padding-top:12px">
        <p class="ai-desc" style="margin:0 0 8px;font-size:calc(13px*var(--tx,1))">Best is <b>one episode's address</b>, copied from the site
          while it is playing — WatchList reads how that site builds its links, and every other show follows the same shape.
          A bare site like <b>netflix.com</b> works too; it just opens the site rather than the episode.</p>
        <textarea class="ai-prompt-in urlin" rows="2" id="srcQuickIn" placeholder="paste an episode's address, or just the site"
          autocomplete="off" autocapitalize="off" spellcheck="false" oninput="quickSetup()"></textarea>
        <div id="srcQuickOut" class="src-quick-out" style="display:none"></div>
      </div>
    </div>
  `;
}
function renderSource(){
  const box=document.getElementById('sourceBody'); if(!box) return;
  // Hiding/renaming rebuilds this whole sheet, which would snap open folds shut
  // and jump the scroll to the top — so you couldn't hide several in a row.
  // Snapshot which folds are open and where we're scrolled, and restore after.
  const openFolds={};box.querySelectorAll('details[data-fold]').forEach(d=>{openFolds[d.dataset.fold]=d.open;});
  const scroller=box.closest('.sheet')||box, prevScroll=scroller?scroller.scrollTop:0;
  const O=k=>openFolds[k]?' open':'';
  const custom=streamSource(), rcustom=readSource();
  const host=u=>{try{return new URL(u.replace(/\{[^}]+\}/g,'x')).hostname;}catch{return u.slice(0,32);}};
  // Yours first. The built-in list is fixed and findable; the sites you added are
  // the ones you actually reach for, and they were sitting after eight presets.
  const chips=customServices().filter(s=>!isHiddenSrc(s.name)).map(s=>`<button class="src-chip yours${custom===s.url?' on':''}" onclick="setSourceById('${s.id}')">${escH(s.name)}</button>`).join('')
    +WATCH_PRESETS.filter(p=>!isHiddenSrc(p.name)).map(p=>`<button class="src-chip${custom===p.url?' on':''}" onclick="setSource('${jsq(p.url)}')">${escH(p.name)}</button>`).join('')
    +netSources().filter(x=>!isHiddenSrc(x.name)).slice(0,1).map(x=>`<button class="src-chip${!custom?' on':''}" onclick="setSource('')">${escH(x.name)}</button>`).join('');
  const myCount=customServices().length, hiddenCount=hiddenSrc().length;
  const tab=srcTab();
  const tabs=`<div class="src-tabs">
      <button class="src-tab${tab==='watch'?' on':''}" onclick="setSrcTab('watch')">${icon('play')} Anime</button>
      <button class="src-tab${tab==='read'?' on':''}" onclick="setSrcTab('read')">${icon('book')} Reading</button>
    </div>`;
  if(tab==='read'){box.innerHTML=tabs+readSourceHTML(rcustom);try{if(scroller)scroller.scrollTop=prevScroll;}catch{}return;}
  // The web build has one question and two answers: Anistream, or a site of your own.
  if(V1_PUBLIC){box.innerHTML=tabs+webSourceHTML(host);try{if(scroller)scroller.scrollTop=prevScroll;}catch{}try{restoreSrcDraft();}catch(e){}return;}
  // A newcomer used to meet the ADVANCED path first: a big "paste your site's
  // address" card, before anything said that Watch already works. That reads as
  // a setup screen you have to get through, when in fact there is nothing to do.
  // So: say what tapping Watch does right now, then offer the choices, and keep
  // the custom-site flow folded away for people who actually want it.
  // This line and the one under it used to disagree with each other: the banner
  // said Watch had "nowhere to go yet" while the sentence directly beneath it
  // said "that already works — nothing to set up". Both were generated, neither
  // knew what the other had decided, and a reader had to work out which was
  // lying. One decision now, stated once, with the caption following from it.
  // The shipped default counts as the answer here too. Watch already opens it when nothing is
  // chosen, so this screen has to name it, or it shows a setup form for a setting that works.
  const _free=freeDefault()||netSources().filter(x=>!isHiddenSrc(x.name))[0]||null;
  // A site the PERSON supplied, as opposed to one of the built-ins. This is the
  // distinction the whole screen turns on and it was never drawn: picking a
  // built-in wrote its URL into the same setting as a custom one, so the panel
  // could not tell you which of the two situations you were in — and they behave
  // completely differently when you press Watch.
  const _mine=!!custom&&!WATCH_PRESETS.some(x=>x.url===custom)&&srcPlayable(custom);
  // Nothing chosen AND nothing to fall back on: the state the seed creates on a
  // fresh device. Lead with setting one up rather than with a selected choice
  // that cannot do anything. Everything below — the modes, the manage list — is
  // about a source that exists, so it waits until one does.
  if(!custom&&!_free&&!noSourceMode()){
    box.innerHTML=tabs+sourceSetupHTML()+manageFoldHTML(O,host,custom);
    try{if(scroller)scroller.scrollTop=prevScroll;}catch{}
    try{restoreSrcDraft();}catch(e){}
    return;
  }
  box.innerHTML=tabs+`
    <!-- ONE SETTING, SHOWN AS ONE SETTING.
         There was a banner saying what Watch does, a card directly beneath
         saying it again, and between the two choices a row of site chips with
         nothing to say which choice they belonged to — three elements describing
         one setting, and no filled control anywhere to show which answer was
         currently true. The mark is the point: a list of options with nothing
         filled in is a list of suggestions. -->
    <div class="dt-label">${icon('play')} When you tap Watch</div>

    <div class="src-choice${!_mine&&!noSourceMode()?' on':''}">
      <button class="src-choice-top" onclick="setSource('')">
        <span class="src-mark"></span>
        <span class="src-choice-txt">
          <span class="src-name">Open a site</span>
          <!-- IT NAMED THE WRONG SITE. effectiveSource() is a.srcUrl then
               streamSource(): a source you chose WINS over the fallback. This
               line asked the fallback first, so with https://anineko.to set and
               Miruro sitting in the list behind it, it read "Goes to Miruro" --
               while Watch opened anineko.to, which the preview two cards below
               correctly said it would. Same order as the code that opens it. -->
          <span class="src-sub">${custom||_free
            ? ('Goes to '+escH(custom?host(custom):_free.name)+', '+handoffWord())
            : 'Pick one below first'}</span>
        </span>
      </button>
      ${chips?`<div class="src-picks src-choice-body">${chips}</div>`:''}
    </div>

    <!-- THE ANSWER TO "WHY DOES NOTHING OPEN IN WATCHLIST".
         It always opened a tab, and the screen never said why: the big services
         send a header that forbids any other page from displaying them, which is
         the browser refusing, not something this app can code around. The one
         route that does play in-app is a site you supply yourself — and that was
         buried in a fold called "Use a site of your own", under a headline
         telling you there was nothing to set up. It is a choice now, beside the
         other choices, saying what it gets you. -->
    <div class="src-choice${_mine?' on':''}">
      <button class="src-choice-top" onclick="openOwnSource()">
        <span class="src-mark"></span>
        <span class="src-choice-txt">
          <span class="src-name">Play inside WatchList</span>
          <span class="src-sub">${_mine
            ? (()=>{const h=host(custom);
                // Do not promise framing. Whether a site will play in here is the
                // site's decision, discovered the first time it is tried: the big
                // services send a header forbidding it. Say what is known, and say
                // "if it allows it" while that is still an open question -- pasting
                // netflix.com used to get back "plays in the app", which it never will.
                try{ if(typeof frameRefuses==='function'&&frameRefuses(h))
                  return escH(h)+' — opens in your browser; it refused to play in here'; }catch(e){}
                return escH(h)+' — plays in here if the site allows it';})()
            : 'Needs a site of your own. Paste one episode link and it works out the rest.'}</span>
        </span>
      </button>
      <!-- The setup lives INSIDE the choice it belongs to. It used to be a
           separate fold below, headed "Use a site of your own": the same job
           reachable two ways, one of them presented as a choice and one as a
           drawer, with nothing to say they were the same thing. One control
           now, and the thing it asks for sits directly under it. -->
      <div class="src-choice-body src-own">
          <p class="ai-desc" style="margin:8px 0 12px;font-size:calc(13px*var(--tx,1))">Open your site, start <b>any</b> episode of <b>any</b> show, and paste that page's address. That one link is the whole setup — WatchList works out the pattern and uses it for every show.</p>
          <textarea class="ai-prompt-in urlin" rows="2" id="srcQuickIn" placeholder="paste that episode's address" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="url" oninput="quickSetup()" onkeydown="if(event.key==='Enter')event.preventDefault();"></textarea>
          <div id="srcQuickOut" class="src-quick-out" style="display:none"></div>
          <button class="src-quick-share" id="shareMineBtn" onclick="shareMine()">${icon('send')} Share mine<span>${custom?escH(host(custom)):'anyone can use your setup'}</span></button>
      </div>
    </div>

    <button class="src-choice src-choice-solo${noSourceMode()?' on':''}" onclick="setNoSource()">
      <span class="src-mark"></span>
      <span class="src-choice-txt">
        <span class="src-name">Ask me each time</span>
        <span class="src-sub">Watch brings you here to choose, every time</span>
      </span>
    </button>


    ${linkPreviewHTML()}

    ${manageFoldHTML(O,host,custom)}
`;
  // Put the fold you were using back where it was — same scroll, still open.
  try{if(scroller)scroller.scrollTop=prevScroll;}catch{}
  try{restoreSrcDraft();}catch(e){}
}
function setReadSource(v){
  if(v&&!/^https?:\/\//i.test(String(v).trim())){toast('That doesn\u2019t look like a website address');return;}
  try{if(v)localStorage.setItem('read_src',v);else localStorage.removeItem('read_src');}catch{}
  renderSource();
  toast(v?'Reading source set':'Reader cleared \u2014 Read will ask next time');
}
