// ─── CLOUD SYNC (Cloudflare Worker + KV) ────────────────────────────────────
// Hand the identity to the native side, which keeps it in the Keychain — the
// one place on iOS that is not thrown away when a home-screen app's localStorage
// is evicted. That eviction is why a device that has been a member for weeks
// comes back as a stranger and has to ask to join again.
//
// Nothing here on the web build, which has no equivalent: a browser that clears
// site data has cleared everything there is.
function saveIdentityNative(opts){
  try{
    if(typeof IS_NATIVE==='undefined'||!IS_NATIVE)return;
    const msg={type:'saveid'};
    if(opts&&opts.clear)msg.clear=true;
    else{ msg.sync=syncCode()||''; msg.device=(localStorage.getItem(NET_KEY)||''); if(!msg.sync&&!msg.device)return; }
    window.webkit.messageHandlers.wl.postMessage(msg);
  }catch(e){}
}
function syncCode(){try{return localStorage.getItem('sync_'+LSKEY)||'';}catch{return'';}}
// A DEVICE THAT MOVES LEAVES A COPY BEHIND.
//
// Joining another key, restoring from one, or opening a setup kit all swap the
// key this device backs up under. The copy stored under the OLD key does not go
// anywhere \u2014 it sits in the cloud, holding a snapshot of the library, now
// reachable only by a key this device has just stopped storing. Nothing in the
// app could ever mention it again.
//
// Remembering it here rather than in each of those four places is deliberate:
// this is the one function all of them go through. Nothing is erased on its own
// \u2014 the panel offers it, and the offer is the whole point, because the
// alternative is a copy nobody can reach and nobody knows about.
function setSyncCode(c){
  if(c)setTimeout(()=>{try{pkSyncRefresh();}catch(e){}},1500);
  try{
    const prev=localStorage.getItem('sync_'+LSKEY)||'';
    // Only a MOVE leaves something behind. Turning backup off keeps the key's
    // copy deliberately, and erasing it has already deleted the thing.
    if(c&&prev&&prev!==c)localStorage.setItem('wl_left_key',prev);
    // Moving back to the key it left: there is nothing behind it any more.
    if(c&&c===(localStorage.getItem('wl_left_key')||''))localStorage.removeItem('wl_left_key');
  }catch(e){}
  try{if(c)localStorage.setItem('sync_'+LSKEY,c);else localStorage.removeItem('sync_'+LSKEY);}catch{}
  try{if(c)mirrorCreds();else idbSet(IDB_CRED_KEY,'').catch(()=>{});}catch(e){}
  // Clearing the code is a decision, not an accident — the Keychain copy has to
  // go with it or the next launch quietly puts it back.
  try{saveIdentityNative(c?null:{clear:true});}catch(e){}}
let _reconciling=false;   // guards the pull-before-push against re-entering itself
function syncAt(){try{return +localStorage.getItem('syncat_'+LSKEY)||0;}catch{return 0;}}
function setSyncAt(t){try{localStorage.setItem('syncat_'+LSKEY,String(t||0));}catch{}}
// One sync code should carry your WHOLE setup, not just the titles. `extra` is a flat
// snapshot of app state — appearance, friends, friend recs, source prefs, onboarding,
// everything — so a second device (the iOS app or another browser) comes up identical.
// The denylist is what must stay on THIS device: the sync code + its clock, AniList
// auth, your AI key, the encryption flag, the raw list (already synced as `list`), and
// per-device party identity. Anything new syncs automatically. Raw strings in and out —
// values are already JSON in localStorage, so there's nothing to reparse.
function syncSkip(k){
  if(!k)return true;
  if(k===LSKEY||k===ENCFLAG||k==='anthropic_key'||k==='_t'||k==='wl_gate_test')return true;
  // The last-known-good copy of the list. LSKEY itself is skipped because the
  // list travels in `list`, not in the settings bundle — and this is the same
  // bytes again. Left in, every push carried the whole library TWICE, and every
  // save re-armed the push debounce below.
  if(k===LSKEY+'_bak')return true;
  if(k==='party_uid'||k==='party_active')return true; // party_name (your display name) DOES sync
  // PER-DEVICE FACTS. collectExtra() uploads every key this function does not
  // refuse, and applyExtra() writes them all onto every other device — so a key
  // that answers a question ABOUT THIS DEVICE was being answered for it by
  // whichever device pushed last. Two of these cost him his list, repeatedly:
  //
  //   wl_adopt_seen  — "the newest decision I have already applied". A stale
  //     device pushing an older value overwrote the Mac's, and the Mac then met
  //     an adopt stamp it had already honoured, found it NEWER than what it now
  //     believed it had seen, and took that old list whole. Again on the next
  //     push. That is the whole list reverting, on a loop, from a guard that was
  //     designed to fire exactly once per device.
  //
  //   wl_device — this device's identity. With it shared, two devices claim one
  //     id: the roster shows one row for both, "this one" points at the wrong
  //     machine, and the title count beside it belongs to the other device.
  //
  // The rest are the same mistake with smaller blast radii: an approval gate is
  // per device or it is not a gate, an admin token is a credential and belongs
  // on the machine it was typed into, and wl_prepush_backup is this device's
  // restore point — a SECOND full copy of the list, which was riding inside the
  // settings bundle of every push and overwriting each device's own safety net.
  //   wl_left_key — the key THIS device stopped using. Shared, every device
  //     would offer to erase a copy another machine walked away from, or worse,
  //     one it is still using. Same family as the restore point: a note about
  //     one device's history, which means something only on that device.
  if(k==='wl_left_key'||
     k==='wl_adopt_seen'||k==='wl_prepush_backup'||k==='wl_device'||
     k==='wl_admin_token'||k==='wl_admin_ck'||k==='wl_net_status'||k==='wl_invite'||
     k==='wl_errs'||k==='wl_img_bytes'||k==='wl_booted'||
     k==='wl_rail_folded'||k==='wl_seekok'||k==='wl_pos')return true;
  // Caches of things the server already holds. These are rewritten on EVERY
  // pull, and because a setItem schedules a push, each pull was costing a KV
  // write even when not one byte had actually changed — on a plan that allows a
  // thousand writes a day, shared with every real edit. Nothing is lost by
  // leaving them out: each one is re-fetched by the pull that fills it.
  // Facts about a trip THIS device made, or what is half-typed on THIS screen.
  //
  // ext_watch is the one with teeth. It records "I left for a site to watch ep N
  // at time T", and settleExternalWatch() can turn that into autoMarkWatched() —
  // a WRITE to the list. Shared, it lands on a device that never left, carrying
  // the other device's departure clock, so the elapsed time is always past the
  // fifteen-minute threshold and the episode is marked watched on a machine
  // where nobody watched it. Same family as the adopt marker: a per-device note
  // that quietly edits the library once it travels.
  //
  // The other two are smaller: src_draft is a custom source nobody has saved
  // yet, src_tab is which tab a sheet was left on. Neither is anyone else's
  // business, and both schedule a push on every keystroke-sized change.
  if(k==='ext_watch'||k==='src_draft'||k==='src_tab')return true;
  if(k==='recs_in'||k==='recs_passed'||k==='recs_echo'||k==='parties_in')return true;
  if(k==='rel_scan_at'||k==='upcoming_related'||k==='wl_ai_borrowed')return true;
  // How much room this device is willing to give is a fact about THIS device.
  if(k==='store_budget')return true;
  if(k===KEY_SELF)return true;              // "this device invented its own key" is about this device
  // ai_model_* is which model you chose, not a credential, so it travels with
  // the rest of your settings. The KEY itself (anthropic_key) stays on the
  // device, as do the AniList tokens: a credential in cloud storage is a
  // credential leaked, whatever the storage promises.
  return k.indexOf('sync_')===0||k.indexOf('syncat_')===0||k.indexOf('al_')===0;
}
function collectExtra(){
  const out={};
  try{const s=store();if(!s)return out;
    for(let i=0;i<s.length;i++){const k=s.key(i);if(syncSkip(k))continue;const v=s.getItem(k);if(typeof v==='string')out[k]=v;}
  }catch(e){}
  return out;
}
function applyExtra(x){
  if(!x||typeof x!=='object')return;
  // Tombstones are the one key that must not be overwritten: a device that has
  // deleted nothing would erase every deletion the others recorded.
  try{if(x[TOMB_KEY])mergeTombs(x[TOMB_KEY]);}catch(e){}
  // Writing the cloud's settings would otherwise schedule a push of the settings
  // we just received, from every device, forever.
  withoutPush(()=>{
    try{for(const k in x){if(syncSkip(k)||k===TOMB_KEY)continue;if(typeof x[k]==='string'){try{localStorage.setItem(k,x[k]);}catch(e){}}}}catch(e){}
    _applyExtraRepaint();
  });
}
// Repainting re-persists some of what it applies (applyTheme writes the theme
// back), so it has to sit inside the same guard as the writes above.
function _applyExtraRepaint(){
  // repaint everything the synced state drives
  try{const at=localStorage.getItem('animetheme');if(at&&typeof applyTheme==='function')applyTheme(at);}catch(e){}
  // applyGlow / applyArtMode / applyUiStyle were called here behind typeof
  // guards and none of the three exists, so a glow, art or UI-style setting
  // arriving from another device was written to storage and never painted. The
  // guard is why it never threw and so was never noticed. applyAmbient is the
  // real one; the other two have no implementation to call.
  try{applyAmbient();}catch(e){}
  try{if(typeof applyAccent==='function')applyAccent();}catch(e){}
  try{if(typeof applyDensity==='function')applyDensity();}catch(e){}
  try{if(typeof applyTint==='function')applyTint();}catch(e){}
  try{if(typeof applyStatusColors==='function')applyStatusColors();}catch(e){}
  try{if(typeof applyAmbient==='function')applyAmbient();}catch(e){}
  try{if(typeof renderThemeGrid==='function')renderThemeGrid();}catch(e){}
  try{if(typeof renderFriends==='function')renderFriends();}catch(e){}
  try{if(typeof render==='function')render();}catch(e){}
}
// A pulled blob is either the new {v:3,list,extra} wrapper, or (older backups) the bare
// list array / v2 encrypted envelope. Peel the wrapper; leave the older shapes untouched.
function unwrapSync(data){
  if(data&&typeof data==='object'&&data.v===3)return {inner:data.list,extra:data.extra};
  return {inner:data,extra:null};
}
function fmtBytes(n){return n<1024?n+' B':n<1048576?(n/1024).toFixed(0)+' KB':(n/1048576).toFixed(2)+' MB';}
// A DESKTOP IS NOT A WIDE PHONE. Width alone says yes to a phone in landscape,
// which this app deliberately gives the rail to — so the rail predicate is the
// wrong one to borrow. A fine pointer plus room is what actually distinguishes
// the machine someone works at: there is a keyboard, the window is big enough
// to spend lines on, and exact values are worth more there than tidy ones.
//
// Rounded and relative wording stays on the phone, where "1h ago" is the right
// answer at a glance and a byte count is noise. On a desktop the same line is
// hiding the number you came to read.
function isDesk(){try{return matchMedia('(min-width:1000px) and (pointer:fine)').matches;}catch(e){return false;}}
const _grp=n=>String(Math.round(n||0)).replace(/\B(?=(\d{3})+(?!\d))/g,',');
function fmtBytesExact(n){return _grp(n)+' B ('+fmtBytes(n)+')';}
// Local time, seconds included, no "ago". Relative time cannot answer "did this
// happen before or after the thing I just did", which is the question anybody
// reading this panel on a desktop is actually asking.
function fmtStamp(ms){ if(!ms)return 'never';
  try{const d=new Date(+ms);const p=x=>String(x).padStart(2,'0');
    return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds());
  }catch(e){return String(ms);}}
// The facts a desktop line can afford and a phone cannot. Monospace, because
// these are values to compare between two machines, not prose to read.
function techLine(){
  const bits=[];
  try{bits.push('device '+String(wlDevice()).slice(0,8));}catch(e){}
  try{bits.push('titles '+realList().length);}catch(e){}
  try{bits.push('deleted '+Object.keys(tombs()).length);}catch(e){}
  try{const st=pushState();bits.push('failed saves '+((st&&st.n)||0));}catch(e){}
  try{bits.push('v '+((typeof RELEASE!=='undefined'&&RELEASE&&RELEASE.v)||'?'));}catch(e){}
  return '<p class="ai-desc" style="margin:6px 0 0;font:calc(11px*var(--tx,1))/1.5 ui-monospace,Menlo,monospace;color:var(--t3)">'+bits.join('  \u00b7  ')+'</p>';
}
const SENT_BYTES='sync_sent_bytes';
// The size the LAST PUSH actually sent, when there has been one. Without it, an
// encrypted list reports about half its true weight, because the plaintext is
// what is to hand and the ciphertext is what travels.
function lastSentBytes(){try{const v=+localStorage.getItem(SENT_BYTES);return v>0?v:0;}catch(e){return 0;}}
function syncPayloadSize(){const sent=lastSentBytes();if(sent)return sent;try{return new Blob([JSON.stringify({v:3,list:anime,extra:collectExtra()})]).size;}catch(e){try{return JSON.stringify(anime).length;}catch(_){return 0;}}}
function genCode(){let s='';const c='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';for(let i=0;i<20;i++)s+=c[crypto.getRandomValues(new Uint32Array(1))[0]%c.length];return s;}
let pushT;
// ─── EVERY SETTING REACHES THE CLOUD ────────────────────────────────────────
// save() pushes the list. Nothing pushed when only a SETTING changed, so a
// theme, an accent, a saved look, a hidden source or a home-screen order reached
// the cloud only if some unrelated list edit happened to push afterwards. Pick a
// theme on the desktop and the phone never heard about it.
//
// Patching each setter would have worked and then rotted: there are dozens, the
// next one added would not know to call it, and I missed several on the first
// attempt at exactly that. So it hangs off the one thing they all do — writing
// to storage. Any write to a key that syncs schedules a push, which means
// settings that do not exist yet are covered too.
//
// syncSkip already knows which keys are private to a device (the list itself,
// sync bookkeeping, API keys), and schedulePush debounces to 2.5s, so a slider
// being dragged sends once.
let _mutePush=false;
function pushSettings(){ if(!_mutePush){try{schedulePush();}catch(e){}} }
// Applying the cloud's own settings must not push them straight back.
function withoutPush(fn){ _mutePush=true; try{fn();} finally{_mutePush=false;} }
try{
  const _rawSet=localStorage.setItem.bind(localStorage);
  localStorage.setItem=function(k,v){
    _rawSet(k,v);
    try{ if(typeof syncSkip==='function' && !syncSkip(k)) pushSettings(); }catch(e){}
  };
}catch(e){}
// A push is a KV write, and KV bills per write regardless of size — so the only
// thing that reduces cost is not writing. Two guards do that:
//
// Waiting longer. 2.5s was short enough that ticking through a few episodes, or
// changing a couple of settings, spent a write on each. Ten seconds collapses a
// burst of edits into one write, and the tab-hidden flush below means the delay
// never costs anyone their backup.
const PUSH_WAIT=10000;
// A debounce alone is not enough, and this is the trap: every re-arm pushes the
// deadline out, so anything that writes to storage more often than the wait
// starves the push completely and the backup silently never runs. A background
// save ticking once a second does exactly that — and would have done it to the
// old 2.5s wait just as surely, which is the sort of thing you only see when you
// count. So the deadline is a ceiling, not a suggestion: once a change has been
// waiting PUSH_MAX, the next scheduling attempt fires instead of deferring.
const PUSH_MAX=45000;
let _pushPending=false,_pushSince=0;
// Whether a push is in the air, and whether anything asked for another while it
// was. See the guard in the push itself for why both are needed.
let _pushInFlight=false,_pushAgain=false;
function schedulePush(){
  if(!syncCode()||!SYNC_URL)return;
  const now=Date.now();
  if(!_pushPending){_pushPending=true;_pushSince=now;}
  if(now-_pushSince>=PUSH_MAX){flushPush();return;}
  clearTimeout(pushT);pushT=setTimeout(()=>{_pushPending=false;_pushSince=0;syncPush();},PUSH_WAIT);
}
// Leaving the app is the one moment the wait is not free, so it ends there:
// backgrounding a PWA can suspend timers indefinitely, and a pending push that
// never fires is a backup silently a day behind. pagehide covers the iOS case
// where visibilitychange alone is unreliable.
function flushPush(){
  if(!_pushPending)return;
  _pushPending=false;_pushSince=0;clearTimeout(pushT);
  try{syncPush();}catch(e){}
}
try{
  addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flushPush();});
  addEventListener('pagehide',flushPush);
  // Back in front: send what was pending, and retry a backup that failed, rather
  // than waiting for the next edit to try again.
  addEventListener('visibilitychange',()=>{
    if(document.visibilityState!=='visible')return;
    try{ if(syncCode()&&(_pushPending||pushState().n))setTimeout(()=>{try{_pushPending=false;_pushSince=0;syncPush();}catch(e){}},1500); }catch(e){}
  });
}catch(e){}
// What the cloud already holds, as a cheap fingerprint of the PLAINTEXT — not of
// the payload we send. An encrypted envelope carries a fresh random IV every
// time, so hashing the ciphertext would differ on every call and this guard
// would never once fire for exactly the people who most rely on the backup.
// Bookkeeping the enrichers stamp on an item to remember they already tried:
// imgTried, detTried, bannerTried, idTried, scoreTried, adultChk — and airChk,
// which is a TIMESTAMP refreshed every time the airing data is re-checked.
//
// They belong in the payload, so another device does not repeat the lookups.
// They do not belong in the FINGERPRINT. Hashed, they meant that merely
// checking something counted as a change: an enrichment pass with no new
// information still moved the hash and armed a push, so the app spent a KV
// write to report that it had looked. On a plan whose thousand daily writes
// are already gone, that is the difference between syncing when your list
// changes and syncing because a timer fired.
// Three more of exactly these were stamped on items and NOT listed here, found
// 2026-11-24: xlTried (no larger cover exists), seqTried (stamped "either way,
// or this retries forever", so a failed sequel lookup counted as a change) and
// epTried (asked once per title). The six above were the examples; the class is
// every stamp an enricher leaves to remember it already looked. A list of
// examples does not stay complete on its own, so scripts/fp-ignore-test.mjs
// now requires every *Tried/*Chk field in the file to appear here.
const PUSH_FP_IGNORE=['imgTried','detTried','bannerTried','idTried','scoreTried','adultChk','airChk','svcTried','xlTried','seqTried','epTried'];
function fpList(){
  return realList().map(a=>{
    let copy=null;
    for(const k of PUSH_FP_IGNORE){
      if(a&&a[k]!==undefined){ if(!copy)copy=Object.assign({},a); delete copy[k]; }
    }
    return copy||a;
  });
}
function pushFingerprint(code){
  let str;
  try{str=code+'|'+JSON.stringify(fpList())+'|'+JSON.stringify(collectExtra());}catch(e){return '';}
  let h=5381;
  for(let i=0;i<str.length;i++)h=((h<<5)+h+str.charCodeAt(i))|0;
  return str.length+':'+(h>>>0).toString(36);
}
// How many items are actually PERSISTED on this device? Encrypted storage isn't
// an array, so it answers -1 for "can't tell" rather than 0 — the difference
// between "genuinely empty" and "unreadable from here" decides whether a push
// is safe, and conflating them is how a backup gets destroyed.
function storedCount(){
  try{
    if(listInIDB())return (typeof listUntrusted!=='undefined'&&listUntrusted)?-1:realList().length;
    const raw=(store()||localStorage).getItem(LSKEY);
    if(!raw)return 0;
    const v=JSON.parse(raw);
    return Array.isArray(v)?v.length:-1;
  }catch(e){return -1;}
}
// "Use this device's list everywhere." Every other path here is a merge: two
// devices meet and the newest edit to each title wins, which is right almost
// always and is why there is no button for this by default.
//
// Almost always is not always. When one device has been getting it wrong — an old
// build that replaces the whole list instead of merging, a copy that drifted —
// the person looking at the right list wants to end the argument, and no amount
// of merging does that. So this says: this one, now, everywhere.
//
// It is the only deliberately destructive button in the app, so it behaves like
// one. It writes a restore point first, it refuses outright on the lists it must
// never overwrite anything with, and it says plainly what it is about to replace.
function preSyncBackup(){
  try{
    const raw=JSON.stringify(_persistList());
    localStorage.setItem('wl_prepush_backup',JSON.stringify({at:Date.now(),n:realList().length,list:raw}));
    return true;
  }catch(e){return false;}   // out of space is not a reason to block the push
}
async function forcePushList(){
  if(typeof appLocked!=='undefined'&&appLocked){toast('Unlock the list first');return;}
  if(typeof listUntrusted!=='undefined'&&listUntrusted){toast('This list could not be read properly \u2014 not safe to send');return;}
  if(!syncCode()){toast('Turn on cloud backup first');return;}
  const n=realList().length;
  // The guard that exists for a reason: an empty list replacing a full one is
  // never what anybody meant, and KV keeps no history to undo it.
  if(!n){toast('Nothing on this device to send');return;}
  const doPush=async()=>{
    preSyncBackup();
    try{
      _adoptStamp=Date.now();     // tell every other device to take this one whole
      setLastAdopt(_adoptStamp);  // including us, so we never adopt our own push back
      setLastPushFP('');          // defeat the "nothing changed" skip
      setPushState({n:0,at:0,why:''});   // and any backoff still in effect
      await syncPush();
      const st=pushState();
      toast(st&&st.n?('Could not send \u2014 '+(st.why||'try again')):('Sent \u2014 '+n+' titles are now the cloud copy'));
    }catch(e){toast('Could not send right now');}
    try{renderSyncUI();}catch(e){}   // the cloud panel, not the app-wide render scheduler
  };
  askConfirm({danger:true,title:'Use this list everywhere?',
    msg:n+' titles from this device will replace the cloud copy, and every other '+
        'device will take this version next time it opens. Anything that exists '+
        'only on another device is lost. A restore point is kept on this device.',
    yes:'Replace',onYes:doPush});
  const yb=holdConfirm();
  const others=await othersOnKey();
  if(!confirmStillMine(doPush))return;
  // Both answers are worth having. Named machines say what is at stake; an
  // empty answer says the opposite, and somebody hesitating over this button
  // deserves to hear that nothing else is listening.
  if(others&&others.length){
    const one=others.length===1;
    reword('Replace the list on '+others.length+' other device'+(one?'':'s')+'?',
      n+' titles from this device become the cloud copy. '+nameDevices(others)+' '+
      (one?'takes':'take')+' this version next time '+(one?'it opens':'they open')+', and whatever '+
      (one?'it has':'they have')+' that this device does not is lost. A restore point is kept on this device.');
  }else if(others){
    reword('Use this list everywhere?',
      n+' titles from this device become the cloud copy. No other device has backed up '+
      'under this key, so there is nothing else to overwrite. A restore point is kept on this device.');
  }
  // others === null: the cloud did not answer, so the wording that assumes
  // nothing is the only honest one, and it is already on screen.
  releaseConfirm(yb);
}
// ─── WHICH DEVICE IS RIGHT ──────────────────────────────────────────────────
// "Use this device's list everywhere" only ever worked from the device you
// wanted to win. If the Mac is right and you are holding the phone, that is the
// wrong device to be holding, and the honest answer was "go find the Mac".
//
// Every device already publishes its own copy, so the cloud can keep the last
// one from each. Then the question is answerable from anywhere: read the Mac's
// copy on the phone, take it whole, and publish it as the decision. From that
// point the two are the same list and ordinary two-way merging resumes.
async function syncDevices(code){
  code=code||syncCode();if(!code||!SYNC_URL)return null;
  const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'devices',code})});
  return await r.json();
}
// The rows carry the device ID only, and the ID is the one field the worker
// validates. Names come from the cache instead of through an attribute, so a
// device calling itself  x" onclick="  is a label, not a hole.
let _devCache=[];
function _devRow(d,me){
  const mine=d.id===me;
  const when=d.at?relTime(d.at):'never';
  let n=d.n?(d.n+' title'+(d.n===1?'':'s')):'unknown size';
  // d.n is what this device last SENT, which is not always what it is holding
  // now: a second instance on the same phone, a cleared storage, or a copy it
  // cannot decrypt all leave the two apart. Printing the server's number next
  // to the words "this one" then tells somebody they have 210 titles on a
  // screen showing none — and the button underneath refuses with "nothing on
  // this device to send", which reads like the app breaking rather than the app
  // protecting the 210. Say both numbers when they disagree.
  if(mine){
    let have=null; try{have=realList().length;}catch(e){}
    if(have!==null&&d.n!=null&&have!==d.n)
      n=have+' title'+(have===1?'':'s')+' here \u00b7 '+d.n+' backed up';
  }
  return `<div class="dev-row${mine?' me':''}">
    <div class="dev-id">
      <b>${escH(d.name||'A device')}${mine?' <span class="dev-me">this one</span>':''}</b>
      <span>${escH(n)} \u00b7 last backed up ${escH(when)}</span>
    </div>
    <button class="dev-pick" onclick="${mine?'forcePushList()':"adoptFromDevice('"+escH(d.id)+"')"}">Use this one</button>
  </div>`;
}
async function loadDeviceList(btn){
  const box=document.getElementById('devPickBox');if(!box)return;
  if(btn){btn.disabled=true;btn.textContent='Reading\u2026';}
  try{
    const res=await syncDevices();
    const list=(res&&res.devices)||[];
    const me=String(wlDevice()||'');
    if(!list.length){box.innerHTML='<p class="ai-desc">No device has backed up yet under this code.</p>';return;}
    // A device that has never published can still be chosen — it is this one.
    const rows=list.some(d=>d.id===me)?list:[{id:me,name:deviceLabel(),at:0,n:realList().length},...list];
    _devCache=rows;
    // A picker for choosing BETWEEN devices, showing one device, with nothing
    // said about the absence. The whole feature looks broken at exactly the
    // moment somebody opens it to fix a drifting device — and the reason is
    // mundane and fixable: the other device has not backed up since this was
    // added, so the cloud has never heard of it. Say that, and say what to do.
    const others=rows.filter(d=>d.id!==me).length;
    const note=others
      ? 'Only the five most recent devices are kept. Choosing one replaces every other device\u2019s list with it, once \u2014 after that they merge normally again.'
      : (keySelfMade()
        // Telling someone to "open the app on the other device and wait" is
        // false comfort when this device invented its own code: the other one
        // is backing up under a code of its own and will never appear here,
        // however long they wait. The honest version names the cause and the
        // one move that fixes it.
        ? 'Nothing else has backed up under this code \u2014 and it never will on its own, because this device made this code up rather than being given one. Your other devices will each have made their own. Pick whichever has the fullest list, copy ITS code, and paste that into every other device under \u201cBring another list here\u201d. They all join one backup from then on.'
        // "It will show up within a minute" is false in the one case somebody is
        // most likely to be standing in: a device that joined with "Replace what
        // is on this device" deliberately sends nothing, so it will never appear
        // here however long you wait — not until something on it changes. Waiting
        // for a device that is never coming is worse than being told to go and
        // touch it.
        : 'No other device has backed up here yet. A device appears once it saves something of its own — so if you joined one with “Replace what is on this device”, it sends nothing until you change something there.');
    box.innerHTML='<div class="dev-list">'+rows.map(d=>_devRow(d,me)).join('')+'</div>'
      +'<p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin-top:8px">'+note+'</p>';
  }catch(e){box.innerHTML='<p class="ai-desc">Could not reach the cloud just now.</p>';}
  finally{if(btn){btn.disabled=false;btn.textContent='Show my devices';}}
}
async function adoptFromDevice(id){
  if(appLocked){toast('Unlock the list first');return;}
  if(!syncCode()){toast('Turn on cloud backup first');return;}
  const d0=_devCache.find(x=>x.id===id)||{};
  const label=d0.name||'that device',n=+d0.n||0;
  // What this device is holding is the number the person is actually deciding
  // about, and it was the one number missing: the old wording said what arrives
  // and called what leaves "anything held only somewhere else". No lookup for
  // this one \u2014 the list is right here.
  let here=0; try{here=realList().length;}catch(e){}
  askConfirm({
    danger:true,
    title:'Make '+(label||'that device')+' the main list?',
    msg:(n?n+' titles from ':'The list from ')+(label||'that device')+' becomes the list on every device, including this one. '+
        (here?('The '+here+' title'+(here===1?'':'s')+' on this device '+(here===1?'is':'are')+' replaced, and anything held only here is lost. '):
              'Anything held only somewhere else is lost. ')+
        'A restore point is kept on this device.',
    yes:'Use it',
    onYes:async()=>{
      try{
        const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'pull_dev',code:syncCode(),dev:id})});
        const d=await r.json();
        if(!d||!d.ok||!d.data){toast('That device\u2019s copy could not be read');return;}
        const {inner,extra}=unwrapSync(d.data);
        let arr=null;
        if(inner&&inner.v===2){
          if(!cryptoKey){toast('Unlock the list first');return;}
          try{arr=JSON.parse(await decList(inner,cryptoKey));}catch(e){toast('That copy is locked with a different password');return;}
        }else if(Array.isArray(inner)){arr=inner;}
        // Empty is never what anybody meant, and there is no undo at the far end.
        if(!arr||!arr.length){toast('That device\u2019s copy is empty \u2014 left things alone');return;}
        preSyncBackup();
        if(extra)applyExtra(extra);
        anime=migrate(arr);
        writeLocal();
        // Publish it as the decision, so every other device takes it too.
        _adoptStamp=Date.now();setLastAdopt(_adoptStamp);
        setLastPushFP('');setPushState({n:0,at:0,why:''});
        await syncPush();
        try{render();}catch(e){}
        const st=pushState();
        toast(st&&st.n?('Took '+arr.length+' titles, but could not publish it yet'):('Every device now uses '+(label||'that device')+' \u2014 '+arr.length+' titles'));
      }catch(e){toast('Could not do that right now');}
      try{renderSyncUI();}catch(e){}
    }
  });
}
// WHY IS THIS DEVICE DIFFERENT FROM THAT ONE.
//
// Two devices disagreeing about a list is the hardest thing in this app to
// reason about from the outside, and guessing at it from the code has already
// been wrong once. Every number that decides a merge is knowable, so this shows
// them: what this device holds, what the cloud holds, when each last wrote, and
// the newest edit stamp on either side. Read it on both devices and the
// disagreement stops being a mystery and becomes a comparison.
//
// It reads. It never writes, never pushes, never pulls into the list — asking a
// diagnostic question must not change the thing being diagnosed.
async function syncDiagnose(){
  const out={
    build:(typeof RELEASE!=='undefined'&&RELEASE&&RELEASE.v)||'?',
    // RELEASE.v is the release NOTES version — it moves when there is something
    // to tell somebody, which is rarely, and it gates the What's-new sheet. It
    // sat at 2026-10-03.56 through nineteen shipped changes, so this row — whose
    // entire job is answering "is this device current?" — reported the same
    // string on a device fifteen days behind as on one updated a minute ago.
    //
    // The service worker's cache name is stamped from the content of index.html
    // on every commit, so it changes when the app changes and never otherwise.
    // Reading it back from caches.keys() reports what this device is ACTUALLY
    // running, which is the only honest answer to the question, and comparing it
    // between two devices says instantly whether one is stale.
    running:await runningBuild(),
    device:(typeof wlDevice==='function'?String(wlDevice()).slice(0,8):'?'),
    localCount:0,localNewest:0,localOldest:0,
    cloudCount:null,cloudUpdatedAt:0,cloudNewest:0,
    lastSyncAt:syncAt(),tombs:0,pushFails:0,
  };
  try{
    const mine=realList();
    out.localCount=mine.length;
    mine.forEach(a=>{const u=_upd(a);if(u>out.localNewest)out.localNewest=u;
      if(!out.localOldest||(u&&u<out.localOldest))out.localOldest=u;});
  }catch(e){}
  try{out.tombs=Object.keys(tombs()).length;}catch(e){}
  try{out.pushFails=(pushState()||{}).n||0;}catch(e){}
  try{
    const res=await syncPull();
    if(res&&res.data){
      out.cloudUpdatedAt=+res.updatedAt||0;
      const {inner}=unwrapSync(res.data);
      let arr=null;
      // An encrypted cloud copy is the normal case for anyone who set a password,
      // and the first version of this just failed to parse the ciphertext and
      // reported "locked" with a newest-edit of "never". "Never" and "I could not
      // read it" are completely different answers, and the second one was being
      // shown as the first — which is exactly the kind of confident wrong number
      // this whole screen exists to stop.
      //
      // The app already holds the key whenever the list is unlocked, so use it.
      // If it genuinely cannot be read, say THAT.
      if(inner&&inner.v===2){
        if(cryptoKey){
          try{arr=JSON.parse(await decList(inner,cryptoKey));}
          catch(e){out.cloudCount='could not decrypt';out.cloudUnknown=true;}
        }else{out.cloudCount='locked \u2014 unlock to compare';out.cloudUnknown=true;}
      }else if(Array.isArray(inner)){arr=inner;}
      else{try{arr=JSON.parse(inner);}catch(e){}}
      if(Array.isArray(arr)){
        out.cloudCount=arr.length;
        out.cloudUnknown=false;
        arr.forEach(a=>{const u=_upd(a);if(u>out.cloudNewest)out.cloudNewest=u;});
      }else if(out.cloudCount===null){out.cloudCount='unreadable';out.cloudUnknown=true;}
    }else out.cloudCount=0;
  }catch(e){out.cloudCount='unreachable';}
  return out;
}
// What this device is actually serving, read from the installed worker rather
// than from a constant in the file. '(not installed)' is a real answer too: no
// worker means every load comes off the network.
async function runningBuild(){
  try{
    if(!('caches' in window))return '(no cache api)';
    const keys=await caches.keys();
    // The BUILD STAMP only — ten hex characters of a hash of index.html. The
    // filter used to be /^animelist-/ and take the last after a sort, which also
    // matched 'animelist-fonts-v1', the font cache. "fonts-v1" sorts after any
    // hex string, so the row whose entire job is answering "is this device
    // current?" reported the same frozen constant on every device that had ever
    // loaded a font — which is all of them. It was wrong on his phone for as
    // long as the row has existed, and wrong in a way that looks like an answer.
    const mine=keys.filter(k=>/^animelist-[0-9a-f]{6,}$/.test(k)).sort();
    if(!mine.length)return '(not installed)';
    return mine[mine.length-1].replace(/^animelist-/,'');
  }catch(e){return '(unreadable)';}
}
function fmtWhen(ms){
  if(!ms)return 'never';
  // On a desktop this panel exists to be compared against another machine's,
  // so it gets the sortable form with seconds. "Nov 3 1:15 AM" cannot tell you
  // which of two saves came first.
  if(isDesk())return fmtStamp(ms);
  const d=new Date(+ms);
  return d.toLocaleDateString([],{day:'numeric',month:'short'})+' '+d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
}
async function showSyncDiagnosis(btn){
  const box=document.getElementById('syncDiagBox');
  if(box)box.innerHTML='<p class="ai-desc">Checking\u2026</p>';
  const d=await syncDiagnose();
  // The comparison that matters is stated outright rather than left to be worked
  // out from six numbers: whose copy is newer, and by how much.
  // LOCKED FIRST. A locked device reports zero titles because `anime` is an
  // empty placeholder standing in for the ciphertext, and "Titles here 0" is
  // what losing a library looks like. Say what is actually true before any
  // number gets a chance to frighten anybody.
  const locked=(typeof appLocked!=='undefined'&&appLocked);
  let verdict;
  if(locked)verdict='Your list is locked on this device. Unlock it to compare \u2014 your titles are safe.';
  else if(d.cloudCount==='unreachable')verdict='Could not reach the cloud. This device is on its own copy.';
  else if(d.cloudCount===0)verdict='Nothing is saved in the cloud yet.';
  // "cannot be compared" is a report about the panel's own difficulty. What the
  // person needs is the way out: the cloud copy has a password and this device
  // has not been given it. With nothing stored here either, that is the whole
  // situation — say so, and say which button fixes it.
  else if(d.cloudUnknown)verdict=d.localCount?'The cloud copy has a password this device has not been given.'
                                             :'Your list is in the cloud with a password on it. Enter it below to bring it down.';
  else if(d.localNewest>d.cloudNewest)verdict='This device has the newer changes.';
  else if(d.cloudNewest>d.localNewest)verdict='The cloud has newer changes than this device.';
  else verdict='Both sides match.';
  // A panel whose whole job is to say whether something is wrong painted every
  // answer in the accent — so "both sides agree", which means there is nothing
  // to do, arrived in the same alarm colour as "the cloud could not be reached".
  // It read as an error. The colour now follows the verdict.
  // --drp is the muted grey a dropped title wears, not a warning: using it for
  // "the cloud could not be reached" painted the most serious line on the panel
  // the quietest colour on it. The palette has no danger token, so the literal
  // the rest of the app already falls back to is used directly.
  const tone = locked                                        ? 'var(--wat)'
             : d.cloudCount==='unreachable'||d.cloudCount===0 ? '#ff6b6b'
             : d.cloudUnknown                                 ? 'var(--wat)'
             : d.localNewest!==d.cloudNewest                  ? 'var(--wat)'
             : 'var(--fin)';
  const calm = tone==='var(--fin)';
  const row=(k,v)=>'<div style="display:flex;justify-content:space-between;gap:12px;padding:4px 0"><span class="ai-desc" style="margin:0">'+k+'</span><b style="font-family:var(--fd);font-size:calc(12px*var(--tx,1))">'+v+'</b></div>';
  if(box)box.innerHTML='<p class="ai-desc" style="margin-bottom:6px"><b style="color:'+tone+'">'+escH(verdict)+'</b>'
    +(calm?'<br><span style="font-size:calc(12px*var(--tx,1))">Nothing to fix here.</span>':'')+'</p>'
    +row('App version here',escH(String(d.running||'?')))
    +row("What's new version",d.build)
    +row('Device id',d.device)
    // "0" and "never" are both wrong while locked: the titles exist, this
    // device just cannot read them yet.
    +row('Titles on this device',locked?'locked':d.localCount)
    +row('Titles in the cloud',d.cloudCount)
    +row('Last change here',locked?'locked':fmtWhen(d.localNewest))
    +row('Last change in the cloud',d.cloudUnknown?'cannot read':fmtWhen(d.cloudNewest))
    +row('Cloud last saved',fmtWhen(d.cloudUpdatedAt))
    +row('This device last synced',fmtWhen(d.lastSyncAt))
    +row('Deleted titles remembered',d.tombs)
    +row('Failed saves',d.pushFails);
}
let _adoptStamp=0;   // set only by forcePushList, consumed by the next push
// A device honours any given adopt stamp once. Without this the same cloud copy
// would replace the local list on every open, forever, and editing anything on
// this device would feel like the app fighting you.
function lastAdopt(){try{return +localStorage.getItem('wl_adopt_seen')||0;}catch(e){return 0;}}
function setLastAdopt(t){try{localStorage.setItem('wl_adopt_seen',String(t||0));}catch(e){}}
// The dot after the wordmark beats while this is in flight. A status light that
// only moves when something is actually happening is worth having; one that is
// always moving is just decoration, and you stop seeing it by the second day.
function syncingOn(){try{document.documentElement.classList.add('syncing');}catch(e){}}
function syncingOff(){try{document.documentElement.classList.remove('syncing');}catch(e){}}
async function syncPush(){
  const code=syncCode();if(!code||!SYNC_URL)return;
  syncingOn();
  try{return await _syncPushInner(code);}finally{syncingOff();}
}
async function _syncPushInner(code){
  // This REPLACES the cloud copy, which is the recovery path for everything
  // else — so it must never run against a list that merely looks empty.
  //
  // Locked: `anime` is a placeholder standing in for the ciphertext. Pushing it
  // would overwrite a good backup with nothing, and the person doing it would
  // be someone who set a password — i.e. protecting that data.
  if(typeof appLocked!=='undefined'&&appLocked)return;
  if(typeof listUntrusted!=='undefined'&&listUntrusted)return;   // defaults after corrupt storage
  {
    const have=realList().length, stored=storedCount();
    // Empty in memory while the device still holds items = not loaded yet.
    if(!have&&stored!==0)return;
    // A 90% collapse is the same story as the notify list: not a deletion.
    if(stored>=10&&have<stored*0.4)return;
    // A device with NOTHING — freshly installed, or storage wiped by clearing
    // cookies — is the one case those two can't see: `stored` is 0 as well, so
    // pushing [] looks perfectly legitimate. It isn't. On 18 Aug a cleared
    // desktop profile adopted a code and overwrote a full list with an empty
    // one, and KV keeps no history to undo that. A code that already holds a
    // list belongs to a device that HAD one; replacing it with nothing is never
    // what the person meant. Ask the far end before writing over it, and if the
    // answer can't be had, don't write at all — declining to back up is a
    // recoverable mistake, and this is not.
    if(!have){
      let far=-1;
      try{
        const res=await syncPull();
        const {inner}=unwrapSync(res&&res.data);
        // Encrypted (v2) counts as "has something": we can't read it here, and
        // an unreadable backup is still somebody's backup.
        far = Array.isArray(inner) ? inner.length : (inner&&inner.v===2 ? 1 : 0);
      }catch(e){ return; }
      if(far!==0){
        try{ if(typeof toast==='function')toast('Not backing up an empty list over the one already saved. Restore first'); }catch(e){}
        return;
      }
    }
  }
  // Nothing changed since the last confirmed push? Then the write would store
  // bytes the cloud already has. This is what pulls used to cost: a pull
  // rewrites its caches, a cache write schedules a push, and the push spent a
  // write re-saving an identical list.
  //
  // Deliberately keyed on a push the server CONFIRMED. If the last attempt
  // failed the fingerprint is cleared, so a retry is never mistaken for a
  // no-op — the failure mode of this guard has to be an extra write, never a
  // backup that quietly stops.
  // RECONCILE BEFORE REPLACING.
  //
  // Everything above guards against publishing a list that is EMPTY or has
  // COLLAPSED. Nothing guarded against publishing one that is simply OLD, and a
  // stale list trips none of those checks: it is the right size and full of real
  // titles, it is just missing whatever happened elsewhere since this device
  // last looked. A push replaces the cloud copy outright, so one device opening
  // with a day-old list and saving anything at all republishes that day-old list
  // over everyone's newer one. Every other device then merges the old copy back
  // in and the whole list walks backwards — which is exactly what it did.
  //
  // Per-title newest-wins cannot save you here, because it only runs on the
  // devices that PULL. The device doing the overwriting never consulted it.
  //
  // So: look first. If the cloud carries writes this device has never merged,
  // do not replace it. Hand over to the pull path, which merges properly and
  // schedules a push of the merged result — that copy contains the newest of
  // both sides, which is what "the newest version wins" has to mean. And if the
  // merge cannot run (list locked, cloud unreadable), this device simply does
  // not publish. Declining to back up is recoverable; overwriting good data is
  // not.
  // An adopt push is the one case that is MEANT to replace: somebody pressed
  // "use this one" and said so twice. Reconciling first would publish the merge
  // instead of the list they chose, which is the button not doing what it says.
  if(!_reconciling&&!_adoptStamp){
    let far=null,asked=false;
    let _pullErr='';
    try{ far=await syncPull(); asked=true; }catch(e){ far=null; _pullErr=String((e&&e.message)||e||'').slice(0,60); }
    // A LOOK THAT FAILED IS NOT PERMISSION TO REPLACE.
    //
    // This used to fall straight through to the write when the pull threw. On a
    // phone a pull that throws is a Tuesday — one dropped request — and the
    // consequence was the whole guard below being skipped silently, so a device
    // holding a day-old list published it over everyone's newer one having
    // never looked. Not knowing what is up there is the strongest reason not to
    // overwrite it, not the weakest. It counts as a push failure, so the
    // existing backoff retries it rather than the device going quiet for good.
    if(!asked){
      // LEAVING THE APP IS NOT A FAILED BACKUP. The push that runs as the app is
      // put away starts with this read, and iOS cuts a request off the moment the
      // app is in the background. Each time the app was closed with something
      // pending that counted as a failure, and three of those raised "the last 3
      // backups failed" over a backup that was simply interrupted. It is kept as
      // pending instead and sent when the app is next in front.
      if(document.hidden){ _pushPending=true; if(!_pushSince)_pushSince=Date.now(); return; }
      try{logProblem('sync','did not publish \u2014 could not read the cloud copy first',_pullErr+(navigator.onLine===false?' \u00b7 offline':''));}catch(e){}
      // Say what is actually wrong, because the banner shows this text. A request that
      // never arrives, or a 200 that is not the worker's JSON, is the network (a content
      // filter, a VPN, a Wi-Fi sign-in page), not the backup and not the list.
      notePushFail(/unreadable/.test(_pullErr)?'something on this network answers in place of the cloud'
        :/Load failed|Failed to fetch|NetworkError|network connection|timed out/i.test(_pullErr)?'this network is not letting the cloud through'
        :'could not read the cloud copy first');
      return;
    }
    if(far&&far.data){
      const theirs=+far.n||0, mine=realList().length;
      const newer=(+far.updatedAt||0)>syncAt();
      // SIZE, NOT ONLY TIME.
      //
      // Timestamps answer "has something happened since I last looked", and a
      // device that believes it is current never asks anything else. It can be
      // current and still be missing a quarter of the list — a merge that
      // stopped half way, a copy it could not open, a day it spent offline —
      // and nothing compared the two counts, so 210 titles replaced 288 and the
      // only sign was the 78 that were gone. Below ~85% of the shared copy,
      // reconcile whatever the clock says. The one deliberate way to shrink the
      // shared list is the adopt push above, which never reaches this.
      const shrinking=theirs>=10&&mine<theirs*0.85;
      if(newer||shrinking){
        _reconciling=true;
        try{ await syncOnOpen(); }
        catch(e){}
        finally{ _reconciling=false; }
        // syncOnOpen schedules its own push once it has merged. If it could not
        // merge, syncAt is unchanged and we must not publish over the newer copy.
        if((+far.updatedAt||0)>syncAt()){
          try{logProblem('sync','declined to publish over a newer cloud copy',String(far.updatedAt));}catch(e){}
          return;
        }
      }
    }
  }
  // THE SIZE CHECK BELONGS NEXT TO THE WRITE, not inside the block above.
  //
  // syncOnOpen ends with a syncPush() of its own — "local is current or newer,
  // make sure the cloud has it" — and that nested call runs with _reconciling
  // set, which skips the whole block above. So the one path that reached the
  // write while this device was behind was the one path the check did not
  // cover, which is how a guard can be present, correct, and still lose 78
  // titles. Here it is unavoidable: every publish passes this line.
  //
  // _adoptStamp is the deliberate exception and the only one. Somebody pressed
  // "use this one" and confirmed it, which is the single way the shared list is
  // allowed to get smaller.
  if(!_adoptStamp&&_cloudN>=10&&realList().length<_cloudN*0.85){
    try{logProblem('sync','declined to shrink the cloud copy',realList().length+' vs '+_cloudN);}catch(e){}
    notePushFail('this device is missing titles the backup has');
    return;
  }
  const fp=pushFingerprint(code);
  if(fp&&fp===lastPushFP()&&!pushState().n)return;
  // ONE PUSH AT A TIME.
  //
  // The "nothing changed" guard above compares against a fingerprint that is
  // only written once the response comes back, so a second push fired while
  // the first is still in the air sees the OLD fingerprint, decides the content
  // is new, and writes the same bytes again. Nothing in here stopped two from
  // overlapping — there was no in-flight flag at all — and on a plan whose
  // thousand daily writes are already spent, a duplicate is not free.
  //
  // Coalesce rather than drop: if something asks for a push while one is
  // running, remember that and schedule one after it lands. Returning silently
  // would be the other bug, where a real edit made mid-flight never ships.
  if(_pushInFlight){_pushAgain=true;return;}
  // Sixteen hundred and ninety consecutive failures, one every three seconds,
  // all of them "Failed to fetch". Retrying instantly forever does not fix a
  // network that is down; it just spends the battery and hammers the worker
  // while it is down. After a few honest attempts the gap grows — a minute, two,
  // four — to an hour, and any real change to the list still goes at the next
  // scheduled push because the wait is on FAILURE, not on the data.
  {
    const st=pushState();
    if(st.n>=3){
      const wait=Math.min(3600000,60000*Math.pow(2,Math.min(6,st.n-3)));
      if(Date.now()-(st.at||0)<wait)return;
    }
  }
  // Claimed HERE, immediately before the try that releases it, and not one line
  // earlier. Set above the backoff check, a single backed-off push returned
  // with the flag still raised and every later push bailed on it forever — a
  // flag whose release lives in a finally has to be taken inside the try it
  // belongs to, or an early return between the two is a permanent outage.
  _pushInFlight=true;
  try{
    // CACHE DOES NOT BELONG IN A BACKUP. The per-episode address map is the
    // biggest thing in the list -- 283 KB of 403 KB on a library his size -- and
    // AniList hands it back for the asking, so every byte of it in the cloud
    // record is a byte his actual artwork cannot have. His backup sat at 9.4 MB
    // against a 20 MB cap with this riding along inside it. It comes out of what
    // is sent, always, lean or not: the covers are the thing worth protecting
    // here, because they are the only part a device can genuinely lose.
    const _enc=!!(cryptoKey&&envWraps);
    // DECIDE FIRST, ENCRYPT ONCE. This used to encrypt the whole hydrated list,
    // measure the ciphertext, and -- on a record his size -- throw all 20 MB of
    // it away and encrypt again. Two AES passes over twenty megabytes on a
    // phone, every push, to send two kilobytes. The size question can be asked
    // of the plaintext: base64 of AES-GCM runs about 1.37x, so the budget is
    // scaled rather than the work repeated.
    const _room=SYNC_CAP*0.92-new Blob([JSON.stringify(collectExtra())]).size-512;
    const _fitsPlain=v=>{try{return new Blob([JSON.stringify(v)]).size*(_enc?1.4:1)<_room;}catch(e){return true;}};
    let _chosen=forBackup(realList());
    // THE BACKUP MATTERS MORE THAN THE ARTWORK. Uploaded covers ride inside the
    // list as base64, and his record is 19.26 MB against the worker's 20 MB cap --
    // one more cover and every push fails with 413, which is a backup that stops
    // without anybody deciding it should. The list itself is a couple of hundred
    // kilobytes; the rest is pictures that also live in IndexedDB on the device
    // that made them.
    //
    // So when the whole thing will not fit, the pictures are what gives way: the
    // list goes up lean and keeps being backed up. Said out loud, once, because a
    // backup quietly holding less than you think is the thing this app is most
    // careful about everywhere else.
    let _wentLean=false;
    if(!_fitsPlain(_chosen)){
      const _lean=forBackup(_persistList());
      if(_fitsPlain(_lean)){ _chosen=_lean; _wentLean=true; }
    }
    let list=_chosen;
    if(_enc){try{list=await buildEnvelope(_chosen);}catch(e){list=_chosen;}}
    // The scaled budget is an estimate, so the real bytes get the last word --
    // and only here, where falling back costs one more pass instead of one
    // every time.
    {
      const fits=v=>{try{return new Blob([JSON.stringify({v:3,list:v,extra:collectExtra()})]).size<SYNC_CAP*0.92;}catch(e){return true;}};
      if(!fits(list)&&!_wentLean){
        let lean=forBackup(_persistList());
        if(_enc){try{lean=await buildEnvelope(lean);}catch(e){lean=null;}}
        if(lean&&fits(lean)){ list=lean; _wentLean=true; }
      }
    }
    if(_wentLean){
      try{if(localStorage.getItem('sync_lean_said')!=='1'){localStorage.setItem('sync_lean_said','1');
        toast('Your backup is nearly full, so covers are staying on this device \u2014 the list is still backed up',5);}}catch(e){}
    }
    // v3 wrapper: the (maybe-encrypted) list + a plaintext extra bundle (themes + friends).
    const payload={v:3,list,extra:collectExtra()};
    // "Use this device's list everywhere" replaced the CLOUD, and every other
    // device then merged with it — so their extras flowed straight back and the
    // thing you pressed did not mean what it said. One flag fixes that: a stamp
    // saying THIS copy is to be adopted whole, not merged into. It rides one push
    // only, is honoured once per device, and is never set by ordinary syncing.
    if(_adoptStamp){payload.adopt=_adoptStamp;payload.adoptBy=String(wlDevice()||'');}
    // The same stamp also rides OUTSIDE the blob, because the blob is what the
    // next push replaces. `adoptSeen` is this device's claim to be caught up;
    // the worker refuses a publish from a device that is behind the current
    // decision, which is what stopped the overruled copy creeping back.
    // `dev`/`devName`/`n` are what the "which device is right?" picker reads.
    // WHAT COUNTS AGAINST THE CAP IS WHAT GOES UP. With a password set, the list
    // travels as a base64 envelope -- AES-GCM then base64 -- which is about twice
    // the plaintext the panel was measuring. His phone read "9.40 MB of 19.07 MB
    // saved, 49%" while the record actually sitting in the cloud was 19.26 MB
    // against a 20 MB hard cap: 96%, one cover away from every push failing with
    // 413. Measured here, where the real bytes exist, and remembered for the panel.
    try{localStorage.setItem(SENT_BYTES,String(new Blob([JSON.stringify(payload)]).size));}catch(e){}
    const body={op:'push',code,data:payload,
      adopt:_adoptStamp||0,adoptBy:_adoptStamp?String(wlDevice()||''):'',
      adoptSeen:lastAdopt(),dev:String(wlDevice()||''),devName:deviceLabel(),n:realList().length};
    _adoptStamp=0;
    const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const d=await r.json();
    if(d&&d.ok){setSyncAt(d.updatedAt);notePushOK();setLastPushFP(fp);}
    else if(d&&d.error==='stale-adopt'){
      // Not a failure and not worth a backoff: another device was chosen while
      // this one was offline. Take that copy now; the push happens after.
      setLastPushFP('');notePushOK();
      try{await syncOnOpen();}catch(e){}
    }
    else if(r.status===413||(d&&d.error==='too big')){
      // The one failure a person can act on, so it says what to do instead of a
      // status code. Uploaded covers travel inside the list; everything else in a
      // library this size is text and weighs almost nothing.
      setLastPushFP('');notePushFail('too big for the backup');
      toast('Your backup is too big to send \u2014 remove an uploaded cover or two',4);
    }
    else {setLastPushFP('');notePushFail((d&&(d.error||d.ignored))||('HTTP '+r.status));}
  }catch(e){setLastPushFP('');notePushFail((e&&e.message)||'no connection');}
  finally{
    _pushInFlight=false;
    if(_pushAgain){_pushAgain=false;try{schedulePush();}catch(e){}}
  }
}
// A name a person can pick out of a list. The device ID is random by design, so
// this is the only thing that makes "the Mac" findable from the phone.
function deviceLabel(){
  try{
    if(typeof IS_NATIVE!=='undefined'&&IS_NATIVE)return 'iPhone app';
    const ua=navigator.userAgent||'',plat=navigator.platform||'',mt=navigator.maxTouchPoints||0;
    if(/iPhone|iPod/.test(ua))return 'iPhone';
    if(/iPad/.test(ua)||(plat==='MacIntel'&&mt>1))return 'iPad';
    if(/Android/.test(ua))return 'Android';
    if(/Mac/i.test(plat)||/Macintosh/.test(ua))return 'Mac';
    if(/Win/i.test(plat)||/Windows/.test(ua))return 'Windows PC';
    if(/Linux/i.test(plat))return 'Linux';
    return 'Device';
  }catch(e){return 'Device';}
}
// Every push failure used to be swallowed by an empty catch. That was survivable
// while backup was opt-in and advisory. It is not now that it is the default
// safety net: a backup that has quietly failed for a week is worse than no
// backup, because the settings row keeps saying "restorable on any device" and
// nobody goes looking until the device is gone and the answer matters.
// Kept under a sync_ key on purpose: syncSkip() already ignores that prefix, so
// recording the fingerprint cannot itself schedule the push it just suppressed.
const PUSH_FP='sync_pushfp_'+LSKEY;
function lastPushFP(){try{return localStorage.getItem(PUSH_FP)||'';}catch{return '';}}
function setLastPushFP(v){try{if(v)localStorage.setItem(PUSH_FP,v);else localStorage.removeItem(PUSH_FP);}catch{}}
const PUSH_FAIL='pushfail_'+LSKEY;
function pushState(){try{return JSON.parse(localStorage.getItem(PUSH_FAIL)||'null')||{n:0,at:0,why:''};}catch{return{n:0,at:0,why:''};}}
function setPushState(v){try{localStorage.setItem(PUSH_FAIL,JSON.stringify(v));}catch{}}
