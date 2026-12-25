// TWO SCREENS, ONE FACT, AND THEY DISAGREED. Home draws its warning from this
// counter and nothing redrew Home when a backup recovered, so "Cloud backup
// isn't going through" was on his screen at 7:18 while Settings, drawn a minute
// earlier, said "backed up just now". A warning that outlives the problem is
// how a working app reads as broken.
function notePushOK(){
  if(!pushState().n)return;
  setPushState({n:0,at:0,why:''});
  try{renderHome();}catch(e){}
}
function notePushFail(why){
  const prev=pushState();
  const next={n:(prev.n||0)+1,at:Date.now(),why:String(why||'').slice(0,140)};
  setPushState(next);
  // One failure is a tunnel or a flaky minute. Three in a row is a fact worth
  // recording where they can copy it, and worth saying out loud in Settings.
  if(next.n===3||(next.n>3&&next.n%10===0)){try{logProblem('backup','cloud backup has failed '+next.n+' times in a row',next.why);}catch(e){}}
}
function backupFailing(){return pushState().n>=3;}
// What the settings row actually knows, rather than what it hopes.
function backupStatusLine(){
  if(!syncCode())return backupDeclined()?'Off — this list exists only on this device':'Off — not backing up yet';
  const st=pushState();
  if(st.n>=3)return 'On, but the last '+st.n+' backups failed — tap to check';
  const at=syncAt();
  if(!at)return 'On — nothing has reached the cloud yet';
  return 'On — backed up '+relTime(at);
}
// ─── MERGING THREE DEVICES ──────────────────────────────────────────────────
// Sync used to be last-writer-wins over the WHOLE list: the newer copy replaced
// the local one outright. With one device that is fine. With a phone, an iPad
// and a desktop all in use it quietly loses work — mark an episode on the phone,
// mark a different one on the desktop, and whichever syncs second overwrites the
// other. Neither safety guard catches it, because both lists are the same length.
//
// Every item already carries `upd`, a millisecond stamp set on every edit, so
// the merge is per item: union by id, newest edit wins for anything in both.
//
// Deletion is the hard half. A plain union resurrects anything you deleted, so
// a delete has to leave something behind: a tombstone, id → when. A tombstone
// beats any edit older than itself and loses to any edit newer, which is what
// makes "delete on the phone, then re-add on the desktop" behave the way you'd
// expect. They ride to the cloud inside the extras bundle, and are pruned after
// 90 days so the map cannot grow forever.
const TOMB_KEY='wl_tombs';
const TOMB_TTL=90*24*3600*1000;
function tombs(){
  try{const v=JSON.parse(localStorage.getItem(TOMB_KEY)||'{}');return (v&&typeof v==='object')?v:{};}catch(e){return{};}
}
function setTombs(m){
  const cut=Date.now()-TOMB_TTL, out={};
  for(const k in m){if(+m[k]>cut)out[k]=+m[k];}
  try{localStorage.setItem(TOMB_KEY,JSON.stringify(out));}catch(e){}
  return out;
}
function tombstone(id){
  if(!id)return;
  const m=tombs(); m[String(id)]=Date.now(); setTombs(m);
}
// Remote tombstones merge rather than replace: the union of two devices'
// deletions is what both of them meant.
function mergeTombs(remoteRaw){
  let remote={};
  try{remote=(typeof remoteRaw==='string')?JSON.parse(remoteRaw):(remoteRaw||{});}catch(e){remote={};}
  const m=tombs();
  for(const k in remote){const t=+remote[k]||0;if(t>(+m[k]||0))m[k]=t;}
  return setTombs(m);
}
function _upd(a){return (a&&+a.upd)||0;}
function mergeLists(local,remote){
  const by=new Map();
  (local||[]).forEach(a=>{if(a&&a.id)by.set(String(a.id),a);});
  (remote||[]).forEach(r=>{
    if(!r||!r.id)return;
    const id=String(r.id), l=by.get(id);
    if(!l){by.set(id,r);return;}
    by.set(id,_upd(r)>_upd(l)?r:l);
  });
  const t=tombs(), out=[];
  by.forEach((a,id)=>{
    const d=+t[id]||0;
    if(d&&_upd(a)<=d)return;      // deleted after the last edit we know about
    out.push(a);
  });
  return out;
}
// How many titles the shared copy says it holds, from the last pull that
// answered. Plaintext beside the ciphertext, because a device cannot decrypt
// another device's copy to count it and must still be able to tell whether it
// is about to make the backup smaller. Recorded here rather than at the call
// sites: every pull in the app goes through this one function, and a guard that
// depends on being remembered at four call sites is a guard with three holes.
let _cloudN=0;
async function syncPull(){
  const code=syncCode();if(!code||!SYNC_URL)return null;
  const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'pull',code})});
  let j; try{ j=await r.json(); }catch(e){ throw new Error('the cloud answered '+r.status+' with something unreadable'); }
  try{_cloudN=+(j&&j.n)||0;}catch(e){}
  return j;
}
// Two machines cannot be one machine. A device restored from another device's
// full copy used to wake up holding that device's identity, and from then on
// every part of sync that tells devices apart — the roster, the per-device
// snapshots behind the picker, the once-per-device adopt guard — saw one
// machine where there were two. The restore no longer carries the identity, but
// that does nothing for the devices already paired up wrongly, which cannot be
// repaired by hand: wlDevice() only mints
// when the key is ABSENT, so re-joining, re-pairing and restoring all keep the
// id the device already has.
//
// The roster is what gives it away. Every push stamps the row with the pushing
// device's own name, so a row carrying MY id under somebody ELSE'S name means
// that somebody is pushing as me. The names are derived from the platform and
// never change on their own, so a mismatch is the clash and not a rename.
//
// The cure is to stop being them. A device id is a label on a backup, not a
// claim on the list — the list belongs to the code — so taking a fresh one
// costs nothing and loses nothing. It runs before the pull, because the pull is
// the step that would otherwise hand this device the other one's list again.
async function healDeviceClash(){
  try{
    const code=syncCode(); if(!code)return false;
    try{if(localStorage.getItem('wl_id_healed'))return false;}catch(e){}
    const mine=wlDevice(), label=deviceLabel(); if(!label)return false;
    // Nothing here may hold up syncing. This is a check on a label, and the
    // thing behind it is the user's list — so if the roster does not answer
    // promptly the repair waits for another open and the pull goes ahead now.
    // Written as a race because an unreachable worker does not fail, it simply
    // never answers, and an await on that is a device that silently stops
    // syncing for good: the exact shape of outage this app has shipped before.
    const r=await Promise.race([
      syncDevices(code).catch(()=>null),
      new Promise(res=>setTimeout(()=>res(null),4000)),
    ]);
    if(!r||!r.ok||!Array.isArray(r.devices))return false;
    const row=r.devices.find(d=>d&&d.id===mine);
    if(!row||!row.name||row.name===label)return false;
    // Once, ever. The test is a good signal and not a proof: deviceLabel() reads
    // IS_NATIVE, and anything that makes this device describe itself differently
    // for one open would otherwise have it mint a new id on every open and bury
    // the picker in rows for one machine. A clash is a thing that happened TO a
    // device once, so the cure is allowed to fire once; if it ever misfires the
    // cost is one spare row, not a device that churns.

    // Writing a key schedules a push, and a push from in here lands BEFORE the
    // pull that syncOnOpen is about to do — with whatever this device happens to
    // be holding, which during a join is a list that is not yet an envelope.
    // That is how this first went out: an identity repair quietly publishing
    // plaintext over an encrypted copy. The identity is this device's own note
    // to itself and nothing else needs telling, so it is written with the push
    // suppressed and the ordinary sync that follows carries it.
    withoutPush(()=>{
      try{localStorage.setItem('wl_id_healed','1');}catch(e){}
      try{localStorage.setItem(NET_KEY,'d'+Math.random().toString(36).slice(2)+Date.now().toString(36));}catch(e){}
    });
    try{mirrorCreds();}catch(e){}
    // Said out loud, because the symptom was the app undoing the user's work and
    // nobody could have guessed why from the inside.
    toast('This device was sharing an ID with another one — it has its own now');
    return true;
  }catch(e){ return false; }
}
async function syncOnOpen(){
  if(!syncCode()||appLocked)return;
  try{
    // Deliberately NOT awaited. Syncing is the user's list; this is a check on a
    // label, and the first must never wait on the second — an await here on a
    // worker that does not answer is a device that silently stops syncing for
    // good. If it does find a clash it re-runs this, so the pull that matters
    // happens again under the new identity a moment later. It can only fire
    // once per device, so that second run cannot start a third.
    try{healDeviceClash().then(did=>{if(did){try{syncOnOpen();}catch(e){}}});}catch(e){}
    const res=await syncPull();
    // A code whose cloud copy is empty is not a backup, however healthy it looks
    // in Settings. That happens after a mint that never got a successful push,
    // or if the stored copy is lost at the far end. Push now rather than wait for
    // the next edit, which might be after the device is gone.
    if(res&&!res.data&&realList().length&&!listUntrusted){syncPush();return;}
    // A fresh decision about which device is right has to be seen even when this
    // device already holds the newest write — otherwise the device that pushed
    // last is the one that never hears it was overruled, which is the device
    // that most needs to.
    const _newer=!!(res&&res.updatedAt>syncAt());
    // A DEVICE THAT IS BEHIND HAS TO CATCH ITSELF UP.
    //
    // This gate was the clock alone, and the clock only answers "has anything
    // happened since I last looked". A device can be perfectly current by that
    // question and still be holding two thirds of the list — which is how one
    // sat on 210 titles while the backup held 288. The push side now refuses to
    // publish from that state, and refusing is the right thing, but on its own
    // it just protects the backup and leaves the device quietly wrong for as
    // long as nobody looks.
    //
    // The count on the shared copy makes the other question askable without a
    // key: it holds more than this device does, so take it, whatever the
    // timestamps say. That is what makes it one list rather than two that
    // usually agree.
    const _short=!!(res&&(+res.n||0)>=10&&realList().length<(+res.n)*0.85);
    if(res&&res.data&&(_newer||_short||(+(res.adopt)||0)>lastAdopt())){
      const {inner,extra}=unwrapSync(res.data);
      if(extra)applyExtra(extra);              // themes + friends are plaintext — apply even if the list stays locked
      let arr=null;
      if(inner&&inner.v===2){
        if(!cryptoKey){offerCloudUnlock(inner,res);return;}   // ask for the password rather than give up in silence
        try{arr=JSON.parse(await decList(inner,cryptoKey));}
        catch{
          // The key this device holds does not open the copy in the cloud: the
          // password was changed on another device, or this key was re-minted.
          // Returning silently meant the device never synced again and never
          // said why — the panel went on reporting a healthy backup while the
          // two lists drifted apart for good, which is the same silence as the
          // case above wearing a different hat. The envelope carries current
          // wraps, so the current password recovers it. Local stays untouched
          // until somebody answers.
          try{logProblem('sync','cloud copy would not open with this device\u2019s key','asked for the password');}catch(e){}
          offerCloudUnlock(inner,res);
          return;
        }
        envWraps={pw:inner.pw||(envWraps&&envWraps.pw),rec:inner.rec||(envWraps&&envWraps.rec),pfk:inner.pfk||(envWraps&&envWraps.pfk)};
      }else if(Array.isArray(inner)){arr=inner;}
      // Somebody pressed "use this device's list everywhere" on another device.
      // Take it whole rather than merging, exactly once, and keep a restore point
      // first because this is the one path that can remove titles this device
      // holds and the cloud does not.
      // Record first, blob second. The in-blob copy only survives until somebody
      // else pushes, which is exactly the case this has to keep working.
      const _ad=+(res&&res.adopt)||+(inner&&inner.adopt)||+(res.data&&res.data.adopt)||0;
      // Adopting deliberately bypasses the collapse guard — a smaller list is the
      // POINT when somebody has chosen which device is right. Empty is different:
      // no one has ever meant "make every device empty", and the push side already
      // refuses it, so this is the second lock on the same door.
      if(arr&&arr.length&&_ad&&_ad>lastAdopt()){
        try{preSyncBackup();}catch(e){}
        setLastAdopt(_ad);
        anime=migrate(arr);
        try{writeLocal();}catch(e){}
        setSyncAt(res.updatedAt||Date.now());
        try{render();}catch(e){}
        toast('Took the list from your other device \u2014 '+arr.length+' titles');
        return;
      }
      if(arr){
        if(!_newer&&!_short)return;   // only here for the adopt check, and there wasn't one
        // Data-safety guard: never let auto-sync silently replace a non-empty local
        // list with an empty cloud copy. A fresh or half-initialized device can push
        // [] (before its real list loads) and win on timestamp — that would wipe a
        // full list here. If the cloud is empty but we still hold data, local is the
        // real copy: push it back up instead of destroying it. (Manual syncRestore
        // already refuses empty; this brings auto-sync in line.)
        if(!arr.length && anime.length){syncPush();return;}
        // Empty was covered; a COLLAPSE was not. The bug this app just fixed
        // published a 1-item list, not an empty one — that sails past the check
        // above and wins on timestamp, wiping a full list on every other device.
        // A 90% drop is far more likely to be another device in a bad state than
        // a deliberate mass deletion, and local is recoverable while the wipe is
        // not: push local back up instead. A genuine clear-out still applies
        // through Restore, which asks first.
        if(anime.length>=10 && arr.length < anime.length*0.4){
          try{logProblem('sync','refused a collapsed cloud copy',arr.length+' vs '+anime.length);}catch(e){}
          toast(`Backup looked wrong (${arr.length} vs ${anime.length}). Kept this device's list`);
          syncPush();
          return;
        }
        // Merge, never replace. `arr` is the other device's view, not the truth.
        const before=anime.length;
        anime=migrate(mergeLists(anime,arr));
        // A high-water mark, not a copy of the far end's clock: catching up can
        // merge a copy that is OLDER than this device's mark, and writing its
        // stamp would walk the mark backwards and re-merge the same copy on
        // every open.
        writeLocal();setSyncAt(Math.max(syncAt(),+res.updatedAt||0));render();renderSyncUI();
        toast(anime.length>before?`Synced. ${anime.length-before} added from your other device`:'Synced');
        // The merged list is newer than either side, so the cloud needs it too —
        // otherwise the device that pushed last keeps overwriting this one.
        schedulePush();
        // A real list has arrived, so whatever was standing in for it is gone
        // and publishing is safe again. Without this, one corrupt read would
        // leave the device permanently unable to back up.
        listUntrusted=false;
        // The list just changed underneath the startup update — that one fired
        // on a timer at 1600ms, and on iOS, where local storage gets evicted,
        // it fires against a list that hasn't been restored yet. Re-send now
        // that the real list is here, or the server keeps whatever near-empty
        // snapshot it was handed and every alert quietly stops.
        try{notifyUpdate();}catch(e){}
        return;}
    }
    syncPush(); // local is current or newer — make sure the cloud has it
  }catch{}
}
function syncEnableNew(){
  setSyncCode(genCode());setSyncAt(0);setBackupDeclined(false);
  syncPush().then(()=>{renderSyncUI();toast('Cloud backup is on');});
  renderSyncUI();
}
// Backup is on unless you turn it off. A list that exists on one device is one
// cleared browser away from gone, and asking people to opt into not losing their
// data means the ones who never found the setting are exactly the ones who lose
// it. Turning it off is remembered, so this never overrides that choice.
const BACKUP_OFF='backupoff_'+LSKEY;
const CODE_SEEN='codeseen_'+LSKEY;
function backupDeclined(){try{return localStorage.getItem(BACKUP_OFF)==='1';}catch{return false;}}
function setBackupDeclined(v){try{v?localStorage.setItem(BACKUP_OFF,'1'):localStorage.removeItem(BACKUP_OFF);}catch{}}
function codeSeen(){try{return localStorage.getItem(CODE_SEEN)==='1';}catch{return true;}}
function markCodeSeen(){try{localStorage.setItem(CODE_SEEN,'1');}catch{}try{render();}catch(e){}}
function ensureBackup(){
  if(!SYNC_URL||syncCode()||backupDeclined())return;
  if(appLocked||listUntrusted)return;       // never mint a code around a list we can't vouch for
  if(!anime.length)return;                  // nothing to back up yet
  setSyncCode(genCode());setSyncAt(0);
  // Minted here, not entered. Backup on by default is right — nobody should be
  // unprotected because they never found a setting — but doing it SILENTLY is
  // how one person ends up as two accounts: a phone with its own key, a laptop
  // with another, each backing up half a life and neither saying so.
  try{localStorage.setItem(KEY_SELF,'1');}catch(e){}
  schedulePush();
}
const KEY_SELF='key_self_'+LSKEY;
function keySelfMade(){try{return localStorage.getItem(KEY_SELF)==='1';}catch(e){return false;}}
function clearKeySelf(){try{localStorage.removeItem(KEY_SELF);}catch(e){}}
// BRING A LIST IN WITHOUT LOSING THIS ONE.
//
// "Use code" replaces, and it has to: adopting a code means this device backs
// up there from now on, and two lists cannot both be the backup. But that is a
// poor answer to the question people actually have, which is "my phone and my
// laptop each made their own code and I want one list".
//
// Export/Import nearly does it and quietly costs you things: doImport carries
// title, status, episode and rating, and blanks notes and favourites. This
// keeps them, because it merges the entries rather than re-adding them.
//
// READING A LIST THAT HAS A PASSWORD ON IT.
//
// Both paths below used to refuse with advice that cannot be taken: "unlock it
// on its own device and back it up again first". A protected list is ALWAYS
// stored as ciphertext — backing it up again produces another envelope — so
// that sentence asked for something the app can never produce. The effect was
// that two devices could not be put together at all if either had a password,
// and the message blamed the user for not doing an impossible thing.
//
// The envelope carries the master key wrapped by the password AND by the
// recovery key; restoring onto a new device already unwraps it exactly this way
// (see the restore-by-code path). So ask here too, decrypt, and merge on the
// plaintext — nothing merges ciphertext.
function askListPassword(env,opts,onList){
  opts=opts||{};
  (async()=>{
    // Already holding the right key — the usual case for a device that has been
    // on this list before. Nothing to ask.
    if(cryptoKey){
      try{ onList(migrate(JSON.parse(await decList(env,cryptoKey))),{pw:env.pw,rec:env.rec,pfk:env.pfk},cryptoKey); return; }catch(e){}
    }
    // A password typed wrong must not end the conversation. The lock screen has
    // always let you try again; this prompt spent its one chance on a typo and
    // left the device exactly where it started \u2014 showing nothing, with nothing
    // to tap and no way back to the question short of restarting the app. That
    // is the bug this whole prompt exists to fix, reached by a different door.
    //
    // Bounded, because the thing answering may not be a person: a caller whose
    // onYes keeps returning the same wrong secret would otherwise spin forever.
    let tries=0;
    const ask=note=>askConfirm({
      title:'That list has a password',
      msg:(note||'')+(opts.msg||'')+' Enter its password \u2014 or its recovery key \u2014 to read it.',
      yes:opts.yes||'Unlock and merge',
      input:{password:true,placeholder:'password or recovery key'},
      onYes:async(secret)=>{
        secret=String(secret||'').trim();
        // Nothing typed is "not now", not a wrong answer, so it is not a try.
        if(!secret){toast('Nothing entered \u2014 nothing changed');return;}
        toast('Unlocking\u2026');
        // One field, because from here the password and the recovery key are the
        // same thing: whichever of the two unwraps the master key.
        for(const pair of [[env.pw,x=>x],[env.rec,normRecovery]]){
          const wrap=pair[0],norm=pair[1];
          if(!wrap)continue;
          try{
            const k=await unwrapMaster(wrap,norm(secret));
            onList(migrate(JSON.parse(await decList(env,k))),{pw:env.pw,rec:env.rec,pfk:env.pfk},k);
            return;
          }catch(e){}
        }
        if(++tries>=3){toast('That password didn\u2019t work \u2014 nothing changed');return;}
        ask('That didn\u2019t work. ');
      },
    });
    ask('');
  })();
}
// Taking on the protection that came with the list. This has to happen BEFORE
// writeLocal(), or the merged list is written to this device in plain text under
// a key whose owner set a password — a downgrade nobody asked for and nothing
// would report.
function adoptProtection(wraps,key){
  if(!wraps||!key)return;
  cryptoKey=key;envWraps=wraps;appLocked=false;
  try{nativeWidget();}catch(e){}       // unlocked — the widget may show the list again
  try{localStorage.setItem(ENCFLAG,'1');}catch(e){}
  try{rememberSessionKey();}catch(e){}
  try{renderLockUI();}catch(e){}
}
// A DEVICE ON THE RIGHT KEY THAT CANNOT READ WHAT IS UNDER IT.
//
// This used to be a bare `return`. A device that had joined a protected list
// but did not hold its password pulled the backup, recognised the envelope,
// could not open it, and said nothing — on every open, for ever. On a device
// that had just joined and so had no list of its own, that is a WatchList
// showing zero titles with no error, no prompt and nothing to tap: the list is
// right there on the key it is already pointed at, and the app's own answer was
// silence.
//
// Typing the code by hand has always handled this properly — it stores the
// envelope and shows the lock screen. The automatic pull is the same situation
// arriving a different way, so it asks the same question.
//
// Once a session, because this runs on every open and a password box that
// reappears every time you open an app is its own kind of broken. Not while the
// lock screen is up either: that is already asking, for the same password.
let _askedCloudPw=false;
function offerCloudUnlock(env,res){
  if(_askedCloudPw||appLocked)return;
  _askedCloudPw=true;
  askListPassword(env,{
    msg:'Your list is in the backup this device is signed in to, protected by a password.',
    yes:'Unlock and use it',
  },(list,wraps,key)=>{
    if(!Array.isArray(list)||!list.length){toast('That backup is empty \u2014 nothing changed');return;}
    // Before writeLocal(), or the list lands on this device in plain text under
    // a key whose owner set a password.
    adoptProtection(wraps,key);
    // Merge, never replace — the rule everywhere else on this path. This device
    // having nothing is the common case, and then a merge IS the whole list.
    const before=anime.length;
    anime=migrate(mergeLists(anime,list));
    try{writeLocal();}catch(e){}
    setSyncAt((res&&res.updatedAt)||Date.now());
    try{render();}catch(e){}
    try{renderSyncUI();}catch(e){}
    toast(before?'Unlocked \u2014 '+(anime.length-before)+' added':'Unlocked \u2014 '+anime.length+' titles');
  });
}
// It cannot merge by id. mergeLists() matches on a.id, and two devices that
// minted their own codes generated their own uid() for the same show — every
// shared title would arrive as a stranger and double. dedupeList matches the
// way the rest of the app matches (AniList id, then normalised title) and folds
// the two copies field by field: the further episode, the stronger status, both
// sets of notes, either favourite. Local goes in FIRST so the kept copy is this
// device's and the other one fills the gaps.
//
// This device keeps its own code. Nothing about where it backs up changes.
async function mergeFromCode(){
  if(appLocked){toast('Unlock the list first');return;}
  const el=document.getElementById('syncCodeIn');
  const raw=((el&&el.value)||'').replace(/[^A-Za-z0-9]/g,'').toUpperCase();
  if(!/^[A-Z0-9]{10,64}$/.test(raw)){toast('That code looks off. Check it');return;}
  if(raw===syncCode()){toast('That is this device\u2019s own code');return;}
  toast('Reading that list\u2026');
  let res=null;
  try{
    const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({op:'pull',code:raw})});
    res=await r.json();
  }catch(e){res=null;}
  if(!res){toast('Could not reach the cloud just now');return;}
  const {inner}=unwrapSync(res.data);
  if(inner&&isEnvelope(inner)){
    // This path keeps THIS device's key and this device's protection, so say
    // what that means before the password is typed: the titles arrive here and
    // are stored the way this device stores things. Pairing is the other path,
    // and it does adopt the password.
    askListPassword(inner,{
      msg:cryptoKey
        ? 'Its titles will be merged into this list and stay protected here.'
        : 'Its titles will be merged into this list, which has no password on it \u2014 so on this device they will not be protected by one.',
      yes:'Unlock and merge',
    },list=>mergeFinish(list));
    return;
  }
  if(!Array.isArray(inner)||!inner.length){toast('Nothing is stored under that code');return;}
  mergeFinish(inner);
}
function mergeFinish(inner){
  // A restore point before anything is touched, in the same slot a push uses,
  // so the recovery is the one that already exists rather than a new one.
  // Through preSyncBackup, which writes the list in the SAME lean shape the list
  // itself is saved in. Writing JSON.stringify(anime) here instead put the
  // hydrated list in localStorage -- every uploaded cover pulled back out of
  // IndexedDB as base64 and written straight into the five-megabyte budget the
  // offload exists to protect. A sync wrote one of these; so did a restore.
  try{preSyncBackup();}catch(e){}
  const before=anime.length;
  const r=dedupeList(anime.concat(migrate(inner)));
  anime=r.kept;
  const added=anime.length-before, folded=Math.max(0,inner.length-added);
  writeLocal();
  try{render();}catch(e){}
  try{renderSyncUI();}catch(e){}
  try{schedulePush();}catch(e){}
  toast(added?`Added ${added} \u00b7 ${folded} already here, merged`
             :`Nothing new \u2014 all ${folded} were already here`);
  try{setTimeout(fetchCovers,500);}catch(e){}
}
// ─── PAIRING: ADD A DEVICE TO THIS KEY ──────────────────────────────────────
//
// Everything above this line assumes you can get a 20-character key from one
// device to another. In practice nobody does: you do not read twenty characters
// off a laptop into a phone, and the button that accepted them REPLACED the
// list, so the one person who tried had to gamble their library on typing it
// right. Both devices then kept the key they minted for themselves and backed
// up alone, forever, with nothing on screen saying so.
//
// A pairing code is a short-lived bearer of the real key: eight characters,
// ten minutes, one device. And joining through it MERGES — which is the half
// that matters, because "this will replace your list" is why the door nobody
// walked through was built that way in the first place.
let _pairTick=0,_pairCode='';
function pairBox(){return document.getElementById('pairBox');}
function pairStop(){ if(_pairTick){clearInterval(_pairTick);_pairTick=0;} }
async function pairOffer(btn){
  const code=syncCode();
  if(!code){toast('Turn on cloud backup first');return;}
  if(appLocked){toast('Unlock the list first');return;}
  const box=pairBox(); if(!box)return;
  if(btn)btn.disabled=true;
  box.innerHTML='<p class="ai-desc" style="margin:8px 0 0">Asking the cloud for a code…</p>';
  let r=null;
  try{
    const res=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({op:'pair_new',code,dev:wlDevice()})});
    r=await res.json();
  }catch(e){r=null;}
  if(btn)btn.disabled=false;
  if(!r||!r.ok){
    box.innerHTML='<p class="ai-desc" style="margin:8px 0 0">'+
      (r&&r.error==='that key has no backup yet'
        // "Give it a moment and try again" was advice that could not work. A
        // push is only scheduled when the LIST changes, so a device whose first
        // one failed waits for an edit rather than a moment — and after three
        // failures the backoff can hold the next attempt for an hour. Name the
        // button that actually does it.
        ? 'Nothing is saved in the cloud yet, so there is nothing for your other device to join. Tap <b>Back up now</b> above, then try again.'
        : 'Could not reach the cloud just now.')+'</p>';
    return;
  }
  _pairCode=r.pair;
  const until=+r.expiresAt||0;
  const paint=()=>{
    const left=Math.max(0,Math.round((until-Date.now())/1000));
    const el=document.getElementById('pairLeft');
    if(left<=0){ pairStop();
      if(pairBox())pairBox().innerHTML='<p class="ai-desc" style="margin:8px 0 0">That code has expired. Ask for another.</p>';
      _pairCode=''; return; }
    if(el)el.textContent=Math.floor(left/60)+':'+String(left%60).padStart(2,'0');
  };
  // Four and four. The same grouping the long key uses, for the same reason:
  // a person reading it aloud or across a room needs somewhere to pause.
  const pretty=r.pair.slice(0,4)+' '+r.pair.slice(4);
  box.innerHTML=`<div class="synccode" style="margin-top:8px">${pretty}</div>
    <p class="ai-desc" style="margin-top:8px">On your other device: open <b>Cloud</b>, tap <b>Add this device</b>, and type that code. It works once, and expires in <b id="pairLeft" style="color:var(--t1)">10:00</b>.</p>
    <button class="imp-all" style="width:100%;margin-top:8px" onclick="pairWithdraw()">Cancel it</button>`;
  paint(); pairStop(); _pairTick=setInterval(paint,1000);
}
async function pairWithdraw(){
  const pair=_pairCode,code=syncCode();
  pairStop(); _pairCode='';
  const box=pairBox(); if(box)box.innerHTML='';
  if(!pair)return;
  // Fire-and-forget: the code dies on its own clock regardless, so a failed
  // cancel is not worth a message.
  try{fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({op:'pair_cancel',pair,code})});}catch(e){}
}
// The other end. This is the one that merges.
async function pairJoin(){
  if(appLocked){toast('Unlock the list first');return;}
  const el=document.getElementById('pairCodeIn');
  // Read before the first await. The panel re-renders while this runs, and a
  // choice read afterwards is read off a checkbox that no longer exists.
  const rep=!!((document.getElementById('pairReplace')||{}).checked);
  const typed=((el&&el.value)||'').replace(/[^A-Za-z0-9]/g,'').toUpperCase();
  if(!/^[A-Z0-9]{8}$/.test(typed)){toast('That code is eight characters');return;}
  toast('Joining…');
  let r=null;
  try{
    const res=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({op:'pair_claim',pair:typed,dev:wlDevice(),devName:(typeof deviceLabel==='function'?deviceLabel():'')})});
    r=await res.json();
  }catch(e){r=null;}
  if(!r||!r.ok){
    toast(r&&r.error==='used'?'That code has already been used by another device'
        :r&&r.error==='expired'?'That code has expired — ask for a new one'
        :r&&r.error==='no such code'?'No code like that. Check it and try again'
        :'Could not reach the cloud just now');
    return;
  }
  const code=String(r.code||'');
  if(!/^[A-Z0-9]{10,64}$/.test(code)){toast('The cloud sent back something odd. Nothing changed');return;}
  await joinListByCode(code,rep);
}
// The same whether the code arrived by eight characters or by passkey.
async function joinListByCode(code,rep){
  if(code===syncCode()){toast('Already on that key');renderSyncUI();return;}
  // Read the key we are joining BEFORE adopting it, so a locked or unreadable
  // list is refused while this device still has its own.
  let remote=null;
  try{
    const res=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({op:'pull',code})});
    remote=await res.json();
  }catch(e){remote=null;}
  if(!remote){toast('Could not read that list. Nothing changed');return;}
  const {inner}=unwrapSync(remote.data);
  if(inner&&isEnvelope(inner)){
    // The two devices are becoming one list, so this device takes on the
    // password with it. Adopting the key without the wraps would leave it
    // pushing plain text to a key whose owner set a password.
    askListPassword(inner,{
      msg:'The two devices are about to share one list, so this device will be protected by the same password.',
      yes:'Unlock and join',
    },(list,wraps,key)=>pairFinish(code,list,wraps,key,rep));
    return;
  }
  // Anything else that is not a list is not a list. Without this the join falls
  // through a shape it cannot merge, merges nothing, and adopts the key anyway
  // — leaving this device pointed at a backup it cannot read, having just
  // given up its own. An EMPTY key is fine and different: both devices end up on
  // it and this one publishes what it has.
  if(inner&&!Array.isArray(inner)){toast('Could not read that list. Nothing changed');return;}
  pairFinish(code,Array.isArray(inner)?inner:[],null,null,rep);
}
// The half that changes this device: merge, take on any protection that came
// with the list, and only then adopt the key. The ordering is the whole point
// — everything before setSyncCode() can fail without costing anyone their key.
function pairFinish(code,inner,wraps,key,replace){
  // Replace is the one way through this join that drops titles, so the thing
  // being joined has to be worth having: an empty backup landing on a full
  // device is never what anybody meant, and the far end keeps no history to
  // undo it. Merging needs no such guard — it can only ever add.
  if(replace&&!(Array.isArray(inner)&&inner.length)){
    toast('That backup is empty \u2014 left this device alone');return;
  }
  // A restore point first, every time, in the slot the push path already uses --
  // and through the same function, so it is the lean list rather than the one
  // with every uploaded cover inlined as base64. (See mergeFinish.)
  try{preSyncBackup();}catch(e){}
  const before=anime.length;
  if(replace){
    // Taking the other list whole, which is what somebody means when the device
    // in their hand is the wrong one. Nothing of this device's is pushed, so the
    // list being joined is not disturbed by being joined.
    anime=migrate(inner);
  }else if(Array.isArray(inner)&&inner.length){
    // Local FIRST, so the surviving copy is this device's and the other fills
    // the gaps — the same ordering mergeFromCode uses, and for the same reason.
    const r2=dedupeList(anime.concat(migrate(inner)));
    anime=r2.kept;
  }
  const added=anime.length-before;
  // Before writeLocal(), so what lands on disk is already encrypted if the list
  // we just joined is protected.
  adoptProtection(wraps,key);
  // Only now does this device change where it backs up. Everything above could
  // fail without costing anyone their key.
  setSyncCode(code); setSyncAt(0); setBackupDeclined(false);
  try{clearKeySelf();}catch(e){}           // it is no longer a key this device invented
  writeLocal();
  try{render();}catch(e){}
  try{renderSyncUI();}catch(e){}
  try{schedulePush();}catch(e){}
  const box=pairBox(); if(box)box.innerHTML='';
  toast(replace?`Joined · this device now shows the other one’s ${anime.length} titles`
       :added?`Joined · ${added} added from your other device`
       :'Joined — both devices now back up together');
  try{setTimeout(fetchCovers,500);}catch(e){}
}
async function syncRestore(){
  // Strip ANY separator, not just spaces. Codes get written down, pasted out of
  // messages, and read aloud — hyphens and dots come back with them, and a
  // hyphen used to fail the check below before the code was ever tried.
  const typed=(document.getElementById('syncCodeIn').value||'').trim();
  // Pasted the whole setup key in here? Take the list code out of it, and keep
  // the admin token while we're at it — this device clearly belongs to you.
  const _setup=parseSetupKey(typed);
  if(_setup){
    if(_setup.admin){try{setAdminToken(_setup.admin);bindAdminKey();}catch(e){}}
    if(!_setup.sync){toast('That key has no list code in it');return;}
    document.getElementById('syncCodeIn').value=_setup.sync;
  }
  const raw=(document.getElementById('syncCodeIn').value||'').replace(/[^A-Za-z0-9]/g,'').toUpperCase();
  // A recovery key is 24 characters and a sync code is 20, both from the same
  // alphabet, and the app shows them in near-identical blocks of four. Pasting
  // one into the other is the obvious mistake, and "that code looks off" sends
  // you hunting for a typo in a perfectly good key. Name it instead.
  if(raw.length===24&&/^[A-Z2-9]+$/.test(raw)){
    toast('That\u2019s your password recovery key, not your sync code');
    const e=document.getElementById('frErr')||null;
    try{const box=document.getElementById('syncBox');
      if(box&&!box.querySelector('.sync-mixup')){
        const p=document.createElement('p');p.className='ai-desc sync-mixup';p.style.marginTop='8px';
        p.innerHTML='That key unlocks your <b>password</b>. Your <b>sync code</b> is the 20-character one on this panel, on a device that already has your list.';
        box.appendChild(p);
      }}catch(_){}
    return;
  }
  // Nothing pasted is not the same as pasted wrong. "That code looks off" sends
  // you looking for a typo in a code you never entered — which is what it did to
  // the first person to tap this with an empty box, most likely after a paste
  // that silently did not take.
  if(!raw){toast('Paste your code first, then tap Use code');return;}
  if(!/^[A-Z0-9]{10,64}$/.test(raw)){toast('That code looks off. Check it');return;}
  const proceed=async()=>{
    // The code used to be adopted BEFORE the pull was tried, and the failure path
    // only cleared it on a thrown error. So typing a code with nothing behind it
    // — a typo, an old code, the wrong one of the two — silently replaced the
    // working code on this device with a dead one, and the only clue was a
    // cheerful "Code linked". Remember what we had, and put it back unless the
    // new one actually proves itself.
    const prevCode=syncCode(), prevAt=syncAt();
    const restorePrev=()=>{try{setSyncCode(prevCode||'');setSyncAt(prevAt||0);renderSyncUI();render();}catch(e){}};
    try{
      setSyncCode(raw);setBackupDeclined(false);markCodeSeen();
      const res=await syncPull();
      const {inner,extra}=unwrapSync(res&&res.data);
      if(extra)applyExtra(extra);   // bring over themes + friends right away
      if(inner&&isEnvelope(inner)){ // encrypted backup — store it and ask for the password to unlock
        try{store().setItem(LSKEY,JSON.stringify(inner));localStorage.setItem(ENCFLAG,'1');}catch{}
        setSyncAt(res.updatedAt||Date.now());
        cryptoKey=null;envWraps=null;
        renderSyncUI();renderLockUI();showLock();
        toast('Enter this list’s password to unlock');
      }else if(inner&&Array.isArray(inner)&&inner.length){
        anime=migrate(inner);clearKeySelf();writeLocal();setSyncAt(res.updatedAt||Date.now());render();renderSyncUI();toast('Restored from cloud');
      }else if(!prevCode){
        // Nothing is stored under that code. Adopting it is still fine — this
        // device backs up here from now on — but SAY so. "Code linked. This
        // device backs up here now" reads as success to the one person most
        // likely to be here: someone who pasted their code expecting their list
        // back. They then sit looking at an empty screen believing it restored,
        // instead of going to the device that still has the list. That happened.
        setSyncAt(0);syncPush();renderSyncUI();
        toast(realList().length
          ? 'Code linked. This device backs up here now'
          : 'Nothing is backed up under that code. If your list is on another device, open the app there — it will back itself up',
          realList().length?3000:7000);
      }else{ // there IS a working code here and the new one holds nothing — don't trade down
        restorePrev();
        toast('Nothing is stored under that code. Kept the one you had');
      }
    }catch{restorePrev();toast('Couldn’t reach the cloud. Try again');}
  };
  if(anime.length)askConfirm({danger:true,title:'Restore from backup?',msg:"This replaces this device's list with the backup for that code.",yes:'Replace',onYes:proceed});
  else proceed();
}
function leftKey(){try{const k=localStorage.getItem('wl_left_key')||'';return (k&&k!==syncCode())?k:'';}catch(e){return '';}}
function clearLeftKey(){try{localStorage.removeItem('wl_left_key');}catch(e){}}
// Erasing a copy this device walked away from. Same shape as syncForget(),
// including the part that matters most: the key it left may still be the key
// ANOTHER device backs up under \u2014 one phone joining the Mac does not speak
// for the other phone that stayed. So it asks that key who is on it, by name,
// before this is pressable.
async function forgetLeftKey(){
  const k=leftKey();
  if(!k){toast('There is no older copy to erase');return;}
  if(appLocked){toast('Unlock the list first');return;}
  const GENERIC='This device used to back up under a different key, and the copy stored under it is still in the cloud. '+
    'Erasing it deletes that older copy for good. It is not the backup this device uses now, and nothing on this device changes.';
  const doErase=async()=>{
    let r=null;
    try{
      const res=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({op:'forget',code:k})});
      r=await res.json();
    }catch(e){r=null;}
    if(!r||!r.ok){toast('Could not reach the cloud. Nothing was erased');return;}
    // Only once the far end is gone does the note about it go.
    clearLeftKey();
    renderSyncUI();
    toast(r.existed?'Erased the copy this device left behind':'That older copy was already gone');
  };
  askConfirm({danger:true,title:'Erase the older copy?',msg:GENERIC,yes:'Erase it',onYes:doErase});
  const yb=holdConfirm();
  const others=await othersOnKey(k);
  if(!confirmStillMine(doErase))return;
  if(others&&others.length){
    const one=others.length===1;
    reword('That key is still in use by '+others.length+' device'+(one?'':'s'),
      nameDevices(others)+' '+(one?'still backs':'still back')+' up under the key this device left, and erasing it '+
      'erases what '+(one?'that device restores':'those devices restore')+' from. '+
      'This device does not use that key any more, so leaving it alone costs this device nothing.');
  }else if(others){
    reword('Erase the older copy?',
      GENERIC+' No device is backing up under it any more.');
  }
  releaseConfirm(yb);
}
function syncOff(){setSyncCode('');setBackupDeclined(true);renderSyncUI();try{render();}catch(e){}toast('Backup off. Your list stays on this device');}
// ERASE THE COPY IN THE CLOUD, not just this device's knowledge of it.
//
// "Turn off" drops the key here and leaves the blob — the list, the settings,
// the friends — sitting under a key nothing in the world can now reach. That is
// the right behaviour for "stop backing up" and the wrong meaning for "delete",
// and until now there was no way to mean the second one.
//
// Order matters twice over. The erase goes FIRST, because clearing the key here
// would throw away the only thing that can reach the copy. And the scheduled
// push is cancelled BEFORE the erase, or the debounce fires a moment later and
// writes the whole list straight back under the key just deleted.
// WHO ELSE IS ON THIS KEY.
//
// Three buttons in this app can cost somebody a list: erase the stored copy,
// use this list everywhere, and take that device's list. All three used to
// describe the danger in the abstract — "any OTHER device", "every other
// device", "anything held only somewhere else" — and an abstract warning is
// the kind of true sentence people read past. The app knows the answer:
// syncDevices() says who has published under this key and how much each last
// sent. A machine called Mac with 286 titles beside it is not read past.
//
// It answers within two and a half seconds and never throws. A read must never
// be the thing standing between somebody and a button.
// Three answers, not two: a list of machines, an empty list meaning nobody is
// there, and NULL meaning the cloud did not say. Collapsing the last two into
// [] is how "no other device has backed up under this key, so there is nothing
// else to overwrite" ends up printed after a lookup that simply failed \u2014 a
// reassurance invented from a timeout, on the most destructive button here.
async function othersOnKey(code){
  try{
    const res=await Promise.race([syncDevices(code),new Promise(r=>setTimeout(()=>r(null),2500))]);
    if(!res||!Array.isArray(res.devices))return null;   // no answer is not an answer
    const me=String(wlDevice()||'');
    return res.devices.filter(d=>d&&d.id!==me);
  }catch(e){return null;}
}
// Names for a sentence, not a list: three at most, then a count. The title
// number is what makes it land, so it goes in wherever the cloud knows one.
function nameDevices(list){
  list=list||[];
  return list.slice(0,3).map(d=>String((d&&d.name)||'A device')+(d&&d.n?' ('+d.n+' titles)':'')).join(', ')
    +(list.length>3?(' and '+(list.length-3)+' more'):'');
}
// A destructive button must not be pressable while the app is still working out
// what it destroys, and a dialog whose text changes under a reader is worse
// than one that waits. So: open at once, hold the answer, then say more.
function holdConfirm(){
  const yb=document.getElementById('confirmYesBtn');
  if(yb){yb.dataset.was=yb.textContent;yb.disabled=true;yb.textContent='Checking\u2026';}
  return yb;
}
function releaseConfirm(yb){
  if(!yb)return;
  yb.disabled=false;
  if(yb.dataset.was){yb.textContent=yb.dataset.was;delete yb.dataset.was;}
}
// The dialog may have been answered or dismissed while we were asking, and the
// next one along is not ours to rewrite.
function confirmStillMine(cb){
  const box=document.getElementById('confirmBox');
  return !!(box&&box.classList.contains('on')&&_confirmCb===cb);
}
function reword(title,msg){
  const ct=document.getElementById('confirmTitle');if(ct&&title)ct.textContent=title;
  const cm=document.getElementById('confirmMsg');if(cm&&msg)cm.textContent=msg;
}
// WHOSE COPY IS THIS, REALLY.
//
// "Any OTHER device still using this code keeps its own copy" is true, and it
// is exactly the kind of true sentence people read past. The dangerous reading
// of this button is the natural one — "erase the backup belonging to the
// device I am holding" — and after Add a device that reading is wrong: there
// is one copy under the key and the other machine restores from it. Somebody
// tidying up a phone can erase what their computer depends on.
//
// The app does not have to pose the question. syncDevices() knows who has
// published under this key, and a named machine with a title count beside it is
// not something you read past. So the confirm opens at once, with the erase
// held until the answer arrives — a destructive button should not be
// pressable while the app is still working out what it destroys.
async function syncForget(){
  const code=syncCode();
  if(!code){toast('There is no backup on this device');return;}
  if(appLocked){toast('Unlock the list first');return;}
  const GENERIC="The copy stored in the cloud under this code — list, settings and friends — is deleted for good. This device keeps the titles it has; it just stops backing them up. Any OTHER device still using this code keeps its own copy until it next backs up.";
  const doErase=async()=>{
    try{pkSyncForget();}catch(e){}
    try{clearTimeout(pushT);}catch(e){}
    _pushPending=false;_pushSince=0;_pushAgain=false;
    let r=null;
    try{
      const res=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({op:'forget',code})});
      r=await res.json();
    }catch(e){r=null;}
    if(!r||!r.ok){toast('Could not reach the cloud. Nothing was erased');return;}
    // Only now is it safe to forget the key locally.
    setSyncCode('');setSyncAt(0);setBackupDeclined(true);
    try{clearKeySelf();}catch(e){}
    renderSyncUI();try{render();}catch(e){}
    toast(r.existed?'Erased. This device still has your titles'
                   :'There was nothing stored under that code');
  };
  askConfirm({danger:true,title:'Erase this backup?',msg:GENERIC,yes:'Erase it',onYes:doErase});
  const yb=holdConfirm();
  const others=await othersOnKey();
  if(!confirmStillMine(doErase))return;
  if(others&&others.length){
    const one=others.length===1;
    reword('Erase the copy '+(others.length+1)+' devices share?',
      'This copy is not just this device\u2019s. '+nameDevices(others)+' '+(one?'backs':'back')+
      ' up here too, and erasing it erases what '+(one?'that device restores':'those devices restore')+
      ' from. Every device keeps the titles it is holding right now; nothing in the cloud survives. '+
      'To stop only THIS device backing up, use Turn off instead.');
  }
  releaseConfirm(yb);
}
// The first backup, on purpose, when the automatic one has not managed it.
//
// Two invisible things can leave a device backing up to nothing. schedulePush()
// only fires when the list CHANGES, so a device whose first push failed is not
// waiting for a moment to pass — it is waiting for an edit it may never make.
// And once three pushes have failed the backoff holds the next attempt for up to
// an hour. Neither is visible, and neither is something you can usefully wait
// out, so this clears both and sends now.
//
// It is deliberately NOT forcePushList(): that one stamps `adopt`, which tells
// every other device to take this copy whole and can discard their work, which
// is why it asks first. This writes the key's own blob and nothing else — the
// ordinary push, early — so there is nothing to confirm.
async function backupNow(btn){
  if(typeof appLocked!=='undefined'&&appLocked){toast('Unlock the list first');return;}
  if(typeof listUntrusted!=='undefined'&&listUntrusted){toast('This list could not be read properly \u2014 not safe to send');return;}
  if(!syncCode()){toast('Turn on cloud backup first');return;}
  const label=btn?btn.innerHTML:'';
  if(btn){btn.disabled=true;btn.textContent='Sending\u2026';}
  setLastPushFP('');                  // defeat the "nothing changed" skip
  setPushState({n:0,at:0,why:''});    // and any backoff still in effect
  try{await syncPush();}catch(e){}
  const st=pushState();
  toast(st.n?('Could not send \u2014 '+(st.why||'try again')):'Backed up \u2014 the cloud has this device\u2019s list');
  if(btn){btn.disabled=false;btn.innerHTML=label;}
  try{renderSyncUI();}catch(e){}
}
function copySetupKey(){
  const k=makeSetupKey();
  if(!k){toast('This device has no admin token');return;}
  const done=()=>toast('Setup key copied \u2014 keep it to yourself');
  if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(k).then(done).catch(()=>{try{prompt('Copy this:',k);}catch(e){}});
  else{try{prompt('Copy this:',k);}catch(e){}}
}
// A CODE KEEPS ITS SHAPE WHILE YOU TYPE IT.
//
// These fields took anything and tidied up only on submit. You typed twenty
// characters with no way to see which one you were on, and a code pasted in
// lower case or with its spacing still in looked wrong right up until it was
// accepted — so the field disagreed with the one printed two inches above it.
// Nothing about what the field ACCEPTS changes here: submit already stripped
// and upper-cased. This only lets you see it happen.
//
// The caret is the whole difficulty. Rewriting .value puts it at the end, which
// makes fixing the third character impossible. So count the characters that
// MATTER before the caret, reformat, and put the caret back after that many of
// them — typing in the middle, backspacing and pasting all land where you
// expect.
function formatCodeInput(el,max,group){
  if(!el)return;
  const raw=String(el.value||'');
  const kept=t=>t.replace(/[^A-Za-z0-9]/g,'');
  const sel=(el.selectionStart==null)?raw.length:el.selectionStart;
  const before=kept(raw.slice(0,sel)).length;
  const clean=kept(raw).toUpperCase().slice(0,max);
  const out=group?clean.replace(new RegExp('(.{'+group+'})(?=.)','g'),'$1 '):clean;
  if(out===raw)return;
  el.value=out;
  let i=0,n=0;
  while(i<out.length&&n<before){ if(/[A-Z0-9]/.test(out[i]))n++; i++; }
  try{el.setSelectionRange(i,i);}catch(e){}
}
function copySyncCode(){const c=syncCode();if(!c)return;markCodeSeen();const done=()=>toast('Code copied');if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(c).then(done).catch(()=>fallbackCopy(c,done));else fallbackCopy(c,done);}
function renderSyncUI(){
  const box=document.getElementById('syncBox');if(!box)return;
  const code=syncCode();
  const used=syncPayloadSize(),pct=Math.min(100,Math.round(used/SYNC_CAP*100));
  // THE METER MEASURES THIS DEVICE, NOT THE CLOUD. `syncPayloadSize()` is the
  // size of what WOULD be sent, and it was labelled "Backed up" — a claim about
  // the cloud that nothing had checked. A device whose first push never landed
  // read "Cloud backup · ON · Backed up: 3.20 MB" while the key behind it held
  // nothing at all. The only thing that ever contradicted it was Add a device
  // refusing with "this device has not finished its first backup yet": true,
  // unactionable, and sitting four lines under the sentence saying otherwise.
  //
  // Settings has always read `syncAt()` and the failure counter for this
  // (backupStatusLine). This panel now reads the same two, says "ready to send"
  // until something actually lands, and leaves the bar empty while it hasn't.
  const _st=pushState(), _at=syncAt(), _landed=!!_at;
  // LOCKED IS ITS OWN STATE, and it has to be said before any number is.
  // While the list is locked `anime` is an empty placeholder standing in for
  // the ciphertext, so the panel measured the placeholder: a phone that had
  // just joined read "nothing has reached the cloud yet · 166 KB ready to
  // send" and the diagnosis said "Titles here 0" — which is what losing a
  // library looks like. Nothing was lost; it was locked. (syncPush() already
  // refuses to push while locked, so the backup was never at risk — only the
  // person reading this panel was.)
  const _locked=(typeof appLocked!=='undefined'&&appLocked);
  const _fill=(_landed&&!_locked)?Math.max(0,Math.min(1,used/SYNC_CAP)):0;
  const _head=_locked  ? 'Cloud backup · your list is locked'
            : !_landed ? 'Cloud backup · nothing saved yet'
            : _st.n>=3 ? `Cloud backup · the last ${_st.n} saves failed`
            : 'Cloud backup · on';
  const _foot=_locked
      ? 'Unlock your list to back it up. Your titles are safe — this device just cannot read them yet.'
      : !_landed
      ? `<b style="color:var(--t1)">${fmtBytes(used)}</b> ready to save. Nothing is in the cloud yet.`
      : _st.n>=3
      ? `Your cloud copy is from ${relTime(_at)}.${_st.why?' Last error: '+escH(_st.why)+'.':''}`
      : isDesk()
      ? `<b style="color:var(--t1)">${fmtBytesExact(used)}</b> of ${fmtBytesExact(SYNC_CAP)} · ${(used/SYNC_CAP*100).toFixed(1)}% · last saved ${fmtStamp(_at)}`
      : `<b style="color:var(--t1)">${fmtBytes(used)}</b> of ${fmtBytes(SYNC_CAP)} saved · ${pct}%. Last saved ${relTime(_at)}.`;
  // Shown only when the automatic save has not managed it, because that is the
  // only time pressing it does anything the app would not already have done.
  // Never while locked: it would refuse, and offering it says the opposite.
  const _needsPush=!_locked&&(!_landed||_st.n>=3);
  const meter=`<div style="height:7px;border-radius:99px;background:var(--bg4);overflow:hidden;margin:8px 0 2px"><div style="height:100%;width:100%;transform:scaleX(${_fill.toFixed(3)});transform-origin:left;background:var(--a);border-radius:99px;transition:transform .3s"></div></div><p class="ai-desc" style="margin:4px 0 0">${_foot}</p>${isDesk()?techLine():''}`+
    (_needsPush?`<button class="parse-btn" id="backupNowBtn" style="margin:8px 0 0;width:100%" onclick="backupNow(this)">${icon('upload')} Back up now</button>`:'')
    +(_locked?`<button class="parse-btn" style="margin:8px 0 0;width:100%" onclick="showLock()">${icon('lock')} Unlock your list</button>`:'');
  if(code){
    const pretty=code.replace(/(.{4})/g,'$1 ').trim();
    // This panel used to explain how to *use* the code but never said to keep it.
    // A code you didn't save is a backup you don't have — which is exactly how a
    // list gets lost. Say it first, and say it plainly.
    box.innerHTML=`<div class="dt-label">${icon('cloud')} ${_head}</div>${meter}

      <!-- THE JOB, FIRST AND IN ITS OWN GROUND.
           This panel used to open with two paragraphs about a twenty-character
           code and put the device controls 724px down, under three identical
           fold rows. Everything in it was the same width, the same radius and
           the same weight, stacked — which is what made it read as harsh: there
           was no shape to the page, so nothing could be more important than
           anything else. The one thing people come here to do now sits at the
           top, inside its own panel, and is the only accented thing. -->
      <div class="sync-primary">
        <div class="sync-primary-h">${icon('refresh')} Your other devices</div>
        <p class="ai-desc" style="margin:6px 0 0">Your devices share a list only when they use the <b>same key</b>. A device that already had titles when you turned backup on made its own key, so it backs up on its own.</p>
        <button class="parse-btn" id="pairAddBtn" style="margin:12px 0 0;width:100%" onclick="pairOffer(this)">${icon('upload')} Add a device</button>
        <div id="pairBox"></div>
        <p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin:8px 0 0">You get eight characters. Type them into your other device. The two lists are folded together.</p>
        <div class="sync-join">
          <textarea class="ai-prompt-in urlin" rows="1" id="pairCodeIn" placeholder="eight-character code" autocomplete="off" autocapitalize="characters" spellcheck="false" oninput="formatCodeInput(this,8,4)" onkeydown="if(event.key==='Enter'){event.preventDefault();pairJoin();}"></textarea>
          <button class="ai-run-btn" onclick="pairJoin()">Add this device</button>
        </div>
        <label class="ct-dk" style="margin:8px 0 0;font-size:calc(12px*var(--tx,1))">Replace what is on this device
          <span class="ct-tgl"><input type="checkbox" id="pairReplace"><span class="ct-tgl-track"></span></span></label>
        <p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin:2px 0 0">On, this device drops its own list and shows the other one instead. A restore point is kept here either way.</p>
        <button class="sync-quiet" onclick="loadDeviceList(document.getElementById('devPickBox'))">Who is on this key?</button>
      </div>

      <!-- The key is a thing you keep, not a thing you read. It had a centred
           block of its own and two paragraphs; it gets one line and a button. -->
      <div class="dt-label" style="margin-top:16px">${icon('lock')} This device's key</div>
      <div class="sync-keyrow">
        <code class="synccode">${pretty}</code>
        <button class="imp-all" onclick="copySyncCode()">${icon('clipboard')} Copy</button>
      </div>
      <p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin-top:8px">Save this somewhere safe. It is the only way back to your list and it cannot be recovered for you. Anyone with it can read your list and settings. This is not your <b>recovery key</b>.</p>
      ${pkSyncPossible()?`<div class="dt-label" style="margin-top:16px">${icon('lock')} Sign in without the key</div>
      <p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin-top:4px">${pkSyncMine()?'Passkey sign-in is set up. On another device, tap <b>Sign in with passkey</b>.':'Set this up once on the device that has your list. Your other devices then sign in with Face ID, a fingerprint or the screen lock.'}</p>
      <button class="parse-btn" id="pkSetBtn" style="margin:8px 0 0;width:100%" onclick="pkSyncSetUp()">${pkSyncMine()?'Set up again':'Set up passkey sign-in'}</button>
      <button class="imp-all" id="pkInBtn" style="width:100%;margin-top:8px" onclick="pkSignIn()">Sign in with passkey</button>`:''}
      ${adminToken()?`<button class="sync-quiet" onclick="copySetupKey()">Copy setup key — both keys in one line, for your own devices. <b style="color:#ff6b6b">Never share it</b></button>`:''}

      <!-- Everything below is a rescue, not a routine. One place, not four. -->
      <details class="dt-fold" style="margin-top:16px">
        <summary>${icon('refresh')} If something is out of step<span class="dt-fold-x">Open</span></summary>

        <div class="dt-label" style="margin-top:12px">Which device's list is right?</div>
        <p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin-top:4px">Your devices normally merge on their own. If one has drifted, pick the list that is right and the others take it. Anything kept only somewhere else is lost. A restore point stays on this device.</p>
        <div id="devPickBox"><button class="imp-all" style="width:100%;margin-top:8px" onclick="loadDeviceList(this)">Show my devices</button></div>

        <div class="dt-label" style="margin-top:16px">Why is this device different?</div>
        <p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin-top:4px">Compares this device with the cloud. Changes nothing.</p>
        <button class="imp-all" style="width:100%;margin-top:8px" onclick="showSyncDiagnosis(this)">Check both sides</button>
        <div id="syncDiagBox" style="margin-top:8px"></div>

        <div class="dt-label" style="margin-top:16px">Bring another list here</div>
        <p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin-top:4px">This replaces what is on this device with the list saved under that code.${
          (typeof keySelfMade==='function'&&keySelfMade()&&realList().length)
          ?' <b>This device has '+realList().length+' of its own.</b> If those are worth keeping, use <b>Merge it in</b> — that keeps both.'
          :''}</p>
        <div class="sync-join" style="margin-top:8px">
          <textarea class="ai-prompt-in urlin" rows="1" id="syncCodeIn" placeholder="paste a 20-character code" autocomplete="off" autocapitalize="characters" spellcheck="false" oninput="formatCodeInput(this,20,4)" onkeydown="if(event.key==='Enter'){event.preventDefault();syncRestore();}"></textarea>
          <button class="ai-run-btn" onclick="syncRestore()">Use code</button>
        </div>
        <button class="imp-all" style="margin-top:8px;width:100%" onclick="mergeFromCode()">${icon('layers')} Merge it in instead</button>
        <p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin-top:6px"><b>Use code</b> replaces this list. <b>Merge it in</b> keeps both.</p>

        <div class="dt-label" style="margin-top:16px">Stop, or erase</div>
        <p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin-top:4px"><b>Turn off</b> stops this device backing up and leaves your cloud copy alone. <b>Erase</b> deletes that copy for good. Your titles stay on this device either way.</p>
        <div class="sync-2up" style="margin-top:8px">
          <button class="imp-all" onclick="syncOff()">Turn off</button>
          <button class="imp-all" onclick="syncForget()">Erase the stored copy</button>
        </div>
        ${leftKey()?`<p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin-top:12px">This device backed up under a different key before it joined this one, and that older copy is still stored.</p>
        <button class="imp-all" style="width:100%;margin-top:6px" onclick="forgetLeftKey()">Erase the copy this device left behind</button>`:''}
      </details>`;
  }else{
    box.innerHTML=`<div class="dt-label">${icon('cloud')} Cloud backup · OFF</div>${meter}
      <p class="ai-desc">Keeps your list safe if you lose this device, and keeps your devices in step. Only someone with your secret code can open it.</p>
      ${pkSyncPossible()?`<button class="parse-btn" id="pkInBtn" style="margin:0 0 8px" onclick="pkSignIn()">Sign in with passkey</button>`:''}
      <button class="parse-btn" style="margin-top:0" onclick="syncEnableNew()">Turn on cloud backup</button>
      <div style="display:flex;gap:8px;margin-top:8px;">
        <textarea class="ai-prompt-in urlin" rows="2" id="syncCodeIn" placeholder="…or paste a code to restore" autocomplete="off" autocapitalize="characters" spellcheck="false" oninput="formatCodeInput(this,20,4)" onkeydown="if(event.key==='Enter'){event.preventDefault();syncRestore();}"></textarea>
        <button class="ai-run-btn" onclick="syncRestore()">Use code</button>
      </div>
      <p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin-top:8px">Already using WatchList on another device? Open <b>Cloud</b> there, press <b>Add a device</b>, and type the eight characters it gives you — this device joins that backup.</p>
      <div style="display:flex;gap:8px;margin-top:6px;">
        <textarea class="ai-prompt-in urlin" rows="1" id="pairCodeIn" placeholder="eight-character code" autocomplete="off" autocapitalize="characters" spellcheck="false" oninput="formatCodeInput(this,8,4)" onkeydown="if(event.key==='Enter'){event.preventDefault();pairJoin();}"></textarea>
        <button class="ai-run-btn" onclick="pairJoin()">Add this device</button>
      </div>
      <label class="ct-dk" style="margin:8px 0 0;font-size:calc(12px*var(--tx,1))">Replace what is on this device
        <span class="ct-tgl"><input type="checkbox" id="pairReplace"><span class="ct-tgl-track"></span></span></label>
      <p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin-top:2px">Off, the two lists are folded together. On, this device drops its own list and shows the other one instead. A restore point is kept here either way.</p>
      <div id="pairBox"></div>
      ${leftKey()?`<p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin-top:12px">This device backed up under a different key before, and that older copy is still stored.</p>
      <button class="imp-all" style="width:100%;margin-top:6px" onclick="forgetLeftKey()">Erase the copy this device left behind</button>`:''}`;
  }
  try{renderKeychain();}catch(e){}
}

