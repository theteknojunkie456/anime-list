// Lazy: this only does anything when images were offloaded (i.e. storage hit
// capacity). Otherwise there are no keys and it's an instant no-op. When there
// ARE offloaded images, we don't block startup — the app renders immediately
// (offloaded art momentarily blank), then we pull the images from IndexedDB in
// PARALLEL in the background and repaint once, so a big library never janks the
// open. A title's own image is also resolved on demand when its detail opens.
async function hydrateImages(){
  const jobs=[];
  for(const a of anime){if(!a)continue;
    for(const pair of _IMG_FIELDS){const f=pair[0],kf=pair[1];
      if(a[kf]&&!a[f])jobs.push(idbGet(a[kf]).then(d=>{if(d)a[f]=d;}));
    }
    // Same pass, so an offloaded episode map is back in memory by the time
    // anything asks for it and every caller of a.epUrl stays as it was.
    for(const pair of _BULK_FIELDS){const f=pair[0],kf=pair[1];
      if(a[kf]&&!a[f])jobs.push(idbGet(a[kf]).then(d=>{if(d){try{a[f]=JSON.parse(d);}catch(e){}}}));
    }
  }
  if(!jobs.length)return;                       // nothing offloaded → no work at all
  try{await Promise.all(jobs);}catch(e){}
  try{render();}catch(e){}try{if(typeof detailId!=='undefined'&&detailId)renderDetail();}catch(e){}
  // Artwork you picked yourself lives in IndexedDB and is not in `anime` until
  // this finishes. The widget is fed at boot, which is BEFORE this finishes, so
  // without a second feed here a self-chosen cover never reached the Home
  // Screen — it waited for the next thing you happened to change.
  try{nativeWidget();}catch(e){}
}
// Resolve one title's offloaded images immediately (used when its detail opens,
// so the sheet always has its art even before the background pass reaches it).
async function hydrateOne(a){
  if(!a)return;let changed=false;
  for(const pair of _IMG_FIELDS){const f=pair[0],kf=pair[1];if(a[kf]&&!a[f]){const d=await idbGet(a[kf]);if(d){a[f]=d;changed=true;}}}
  for(const pair of _BULK_FIELDS){const f=pair[0],kf=pair[1];if(a[kf]&&!a[f]){const d=await idbGet(a[kf]);
    if(d){try{a[f]=JSON.parse(d);changed=true;}catch(e){}}}}
  if(changed){try{if(typeof detailId!=='undefined'&&detailId===a.id)renderDetail();}catch(e){}}
}
// Only a genuine quota error means "full". Everything else — a crypto failure,
// a serialisation problem, Safari refusing to write in a private window — used to
// be reported as "Storage full", which sent people deleting titles to fix a
// problem that had nothing to do with space. Name the right thing instead.
function isQuotaErr(e){
  if(!e)return false;
  const n=String(e.name||''), c=Number(e.code);
  return n==='QuotaExceededError'||n==='NS_ERROR_DOM_QUOTA_REACHED'||c===22||c===1014;
}
// A save that keeps failing is silent data loss: every edit still shows on
// screen, so the app looks fine, and the next reload throws all of it away.
// Warning once per session was how that stayed quiet — someone could carry on
// editing for an hour believing it was saved.
let _saveWarnAt=0, _saveFails=0;
// ── WHAT IS ACTUALLY USING THE SPACE ────────────────────────────────────────
// "Storage full" names a problem and no cause, on a device with no console to go
// looking with. Everything needed to answer it is right here, so the warning now
// leads somewhere that answers it -- and that can act on it.
function _fmtBytes(n){return n>=1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.round(n/1024))+' KB';}
function storageReport(){
  const s=store()||localStorage;
  const rows=[]; let total=0;
  try{ for(let i=0;i<s.length;i++){ const k=s.key(i); if(k==null)continue;
    const v=s.getItem(k)||''; const n=k.length+v.length; total+=n; rows.push({k,n}); } }catch(e){}
  rows.sort((a,b)=>b.n-a.n);
  // MEASURE WHAT IS STORED, NOT WHAT IS IN MEMORY. realList() is the hydrated
  // list: every offloaded cover has been pulled back out of IndexedDB and is
  // sitting in the object as base64. Measuring that reported one title as 12.1 MB
  // inside a 4.0 MB store -- a number that cannot be true, about a field that was
  // not the culprit. _persistList() is the shape that actually goes into the
  // quota, so it is the only honest thing to weigh.
  let heavy=[],fields=[];
  try{
    const kept=_persistList()||[];
    heavy=kept.map(a=>{
      let worst='',wn=0;
      for(const f in a){ const n=JSON.stringify(a[f]===undefined?'':a[f]).length; if(n>wn){wn=n;worst=f;} }
      return {title:a.title||'(untitled)',n:JSON.stringify(a).length,worst,wn};
    }).sort((x,y)=>y.n-x.n).slice(0,5);
    // Where the megabytes actually go. One fat title is a curiosity; the same
    // field costing a few kilobytes on all 294 of them is the bill.
    const by={};
    kept.forEach(a=>{ for(const f in a){ by[f]=(by[f]||0)+JSON.stringify(a[f]===undefined?'':a[f]).length; } });
    fields=Object.keys(by).map(f=>({f,n:by[f]})).sort((x,y)=>y.n-x.n).slice(0,6);
  }catch(e){}
  return {total,rows:rows.slice(0,8),heavy,fields,titles:(realList()||[]).length};
}
function openStorageReport(){
  const box=document.getElementById('shareBody'); if(!box)return;
  const r=storageReport();
  const row=(name,n)=>`<div class="st-row"><span>${escH(name)}</span><b>${_fmtBytes(n)}</b></div>`;
  box.innerHTML=`<p class="ai-desc">This device gives the app about 5 MB for the list itself. Pictures live elsewhere and are not part of this.</p>
    <div class="st-tot">${_fmtBytes(r.total)} <span>used by ${r.titles} titles and everything else</span></div>
    <div class="dt-label" style="margin-top:12px">Biggest things stored</div>
    ${r.rows.map(x=>row(x.k===LSKEY?'Your list':(x.k===LSKEY+'_bak'?'Spare copy of your list':x.k),x.n)).join('')}
    ${r.fields.length?`<div class="dt-label" style="margin-top:12px">Where the list’s own size goes</div>`
      +r.fields.map(f=>row(f.f+' — across all ${0}'.replace('${0}',r.titles)+' titles',f.n)).join(''):''}
    ${r.heavy.length?`<div class="dt-label" style="margin-top:12px">Heaviest titles</div>`
      +r.heavy.map(h=>row(h.title+' — mostly '+h.worst,h.n)).join(''):''}
    <button class="wt-paste-go log-save" onclick="freeUpSpace()">${icon('refresh')} Free up what can be freed</button>
    <p class="ai-desc" style="margin-top:12px">If it keeps filling, turn on cloud backup — that is the copy a full phone can’t lose.</p>`;
  try{document.body.classList.add('share-open');}catch(e){}
  openSheet('shareSheet');
  const t=document.querySelector('#shareSheet .sheet-title');
  if(t)t.innerHTML=`<i data-ic="cloud"></i> Storage`;
  try{hydrateIcons(document.getElementById('shareSheet'));}catch(e){}
}
async function freeUpSpace(){
  const s=store()||localStorage;
  let freed=0; const before=storageReport().total;
  try{ await offloadImages(); }catch(e){}
  try{ _dropRestorePoint(s); }catch(e){}
  try{ _dropDisposable(); }catch(e){}
  try{ const raw=JSON.stringify(_persistList()); if(raw.length>LS_BAK_MAX)_dropSpareCopy(s); }catch(e){}
  try{ await sweepImages(true); }catch(e){}
  try{ writeLocal(); }catch(e){}
  freed=Math.max(0,before-storageReport().total);
  toast(freed?`Freed ${_fmtBytes(freed)}`:'Nothing left to free — the list itself is the size it is');
  openStorageReport();
}
function _saveFailed(e){
  _saveFails++;
  try{logProblem('save',(e&&(e.name||e.message))||'save failed',isQuotaErr(e)?'quota':'');}catch(_){}
  try{console.error('[WatchList] save failed',e);}catch(_){}
  // Re-warn periodically rather than once ever — not on every keystroke, but
  // often enough that "nothing is being saved" cannot go unnoticed.
  const now=Date.now();
  if(now-_saveWarnAt<60000)return;
  _saveWarnAt=now; saveWarned=true;
  if(isQuotaErr(e)){
    // Once it has failed repeatedly the honest advice isn't "free a little
    // space" — it's get the list somewhere it can't be lost.
    // Short enough to READ. The long one clipped mid-sentence on his phone --
    // "Storage full — remove an uploaded cover to free ..." -- which is advice
    // nobody can act on, about covers that live in IndexedDB and are not what
    // fills localStorage anyway.
    // A warning you cannot act on is just bad news. This one leads to the page
    // that says which thing is big and offers to clear what can be cleared.
    showMWBar(_saveFails>=3?'Still full — <b>export your list now</b>'
                          :'Storage full — your list isn’t saving',
              'What’s using it',()=>openStorageReport(),12000);
  }else{
    // Name the failure in the message itself. "Something went wrong" is
    // unreportable — on a phone there's no console to open, so the one person
    // who can diagnose it never learns what it was.
    const why=(e&&(e.name||e.constructor&&e.constructor.name))||'unknown';
    toast(_saveFails>=3?`Still can’t save (${String(why).slice(0,20)}) — export your list now`
                       :`Couldn’t save (${String(why).slice(0,24)}) — it’s still on screen, try again`);
  }
}
function writeLocal(){
  try{mirrorCreds();}catch(e){}
  const s=store();if(!s)return;
  const seq=++_writeSeq;
  if(appLocked)return;      // locked: `anime` is an empty placeholder — never persist it over the ciphertext
  // The Home Screen widget hangs off THIS, not off save(), because save() is
  // only the path where you changed something. A cloud sync merging in another
  // device's list, a restore from backup, the IndexedDB mirror stepping in at
  // boot — all of them replace the list and call writeLocal() without ever
  // going through save(), and the widget would have kept drawing the old list
  // until you happened to tick an episode. One place means "the list on this
  // device changed", and this is it. The call is debounced and de-duplicated,
  // so the extra ones cost nothing.
  try{nativeWidget();}catch(e){}
  // Episode alerts have exactly the same hole, and it bites on exactly the same
  // day: 286 titles arrive from the computer, every one of them with an airing
  // time, and not one of them had an alarm against it until the app was next
  // launched. Rescheduling is debounced and de-duplicated too, so hanging it
  // here rather than on seven separate arrival paths costs nothing per tick.
  try{nativeScheduleNotifs();}catch(e){}
  // And the third of the same kind: the list of ids the push server polls was
  // only ever refreshed from save() and from one of the several arrival paths,
  // so a browser that had just taken on another device's library left the
  // server watching the handful of shows it knew about before.
  try{scheduleNotifyUpdate();}catch(e){}
  // A PASSWORD MUST NOT COST YOU THE SAVE.
  //
  // This branch had two faults and between them they undid every size fix in the
  // file for anybody who had set a password. It serialised realList() -- the
  // HYDRATED list, with every offloaded cover inlined as base64 and every
  // per-episode address map along with it -- and then, when that would not fit,
  // it went straight to the warning. No offload, no dropping the dead restore
  // point, no dropping the spare copy: the whole escalation ladder existed only
  // on the plaintext path below. Ciphertext is base64 on top of that, about a
  // third larger again, so the one branch that could least afford the weight was
  // the only one carrying all of it.
  //
  // Now it writes the same lean shape the plaintext path does and sheds the same
  // things in the same order. Each attempt re-encrypts, because what is being
  // written is smaller after every step. The trade is the one already made
  // below: an offloaded cover is not inside the ciphertext, it is in IndexedDB on
  // this device and in the cloud record -- and a backup you cannot write is not
  // protecting anything.
  if(cryptoKey&&envWraps){                       // password set → persist ciphertext only
    _writeChain=_writeChain.then(async()=>{
      let lastEnv='';
      const once=async()=>{
        try{
          const snap=JSON.stringify(_persistList());
          const {iv,ct}=await encList(snap,cryptoKey);
          const env=JSON.stringify({v:2,enc:1,iv,ct,pw:envWraps.pw,rec:envWraps.rec,pfk:envWraps.pfk});
          lastEnv=env;                               // what the mirror would take if this will not fit
          if(listInIDB()){ await _writeIDBHome(env,seq); try{if(envWraps.pfk)s.setItem('wl_pfk','1');else s.removeItem('wl_pfk');}catch(e){} return 'ok'; }
          s.setItem(LSKEY,env);_okSeq=seq;backupLocal(s,env);saveWarned=false;return 'ok';
        }catch(e){ if(!isQuotaErr(e)){_saveFailed(e);return 'fatal';} return 'full'; }
      };
      let r=await once(); if(r!=='full')return;
      try{await offloadImages();}catch(e){} try{await offloadBulk();}catch(e){}
      r=await once(); if(r!=='full')return;
      if(_dropRestorePoint(s)){ r=await once(); if(r!=='full')return; }
      if(_dropDisposable()){ r=await once(); if(r==='ok'){toast('Storage was full \u2014 cleared some cached data');return;} if(r==='fatal')return; }
      if(_dropSpareCopy(s)){ r=await once(); if(r==='ok'){toast('Storage was full \u2014 your list is saved, its spare copy was dropped');return;} if(r==='fatal')return; }
      await _lastDitch(lastEnv,seq);
    });
    return _writeChain;
  }
  if(listInIDB()){
    // An untrusted stand-in is not the list; writing it would replace the real one.
    if(listUntrusted)return;
    const raw=_leanRaw(); if(!raw)return;
    _writeChain=_writeChain.then(()=>_writeIDBHome(raw,seq));
    return _writeChain;
  }
  try{const raw=JSON.stringify(_persistList());s.setItem(LSKEY,raw);_okSeq=seq;backupLocal(s,raw);saveWarned=false;}
  catch(e){
    // Only worth offloading images when space is actually the problem.
    if(!isQuotaErr(e)){_saveFailed(e);return;}
    // Offloading images is the first move and it is often the whole answer. When
    // it is not — the pictures are already in IndexedDB and localStorage is full
    // of something else — the app used to give up and warn, which leaves the
    // list unsaved. Forty-two of those in one day is somebody's data not being
    // written while the app says it is fine.
    //
    // So it escalates, and it spends the cheapest thing first. Caches the app can
    // rebuild from the network go before the copy of the list, and the spare copy
    // of the list goes before the list itself fails to save. A backup you cannot
    // write is not protecting anything.
    offloadImages().then(()=>offloadBulk()).then(()=>{
      if(_trySave(s,seq))return;
      if(_dropRestorePoint(s)&&_trySave(s,seq))return;   // silent: nothing could have read it anyway
      if(_dropDisposable()&&_trySave(s,seq)){toast('Storage was full \u2014 cleared some cached data');return;}
      if(_dropSpareCopy(s)&&_trySave(s,seq)){toast('Storage was full \u2014 your list is saved, its spare copy was dropped');return;}
      _lastDitch(_leanRaw(),seq);
    }).catch(()=>{_lastDitch(_leanRaw(),seq);});
  }
}
function _leanRaw(){ try{return JSON.stringify(_persistList());}catch(e){return '';} }
// A SETTING MUST NEVER FAIL TO SAVE BECAUSE THE LIST IS BIG.
// Every key in the app is written with setItem inside a try that swallows the
// error, which is right for one write and wrong for a full store: the admin key,
// the sources and the ban list all "saved" and none of them were there on the
// next launch. One guard here instead of four hundred call sites. When a write
// that is not the list hits the quota, the things nobody chose are dropped and it
// is tried again; if that is not enough the list moves to IndexedDB, and the
// write is made once it has.
(function(){
  try{
    const _set=Storage.prototype.setItem, _get=Storage.prototype.getItem; let busy=false;
    Storage.prototype.setItem=function(k,v){
      try{ return _set.call(this,k,v); }
      catch(e){
        let mine=false; try{mine=(this===window.localStorage);}catch(_){}
        if(busy||!mine||!isQuotaErr(e)||k===LSKEY||k===LSKEY+'_bak'||k===LSKEY+'_corrupt'||k==='wl_prepush_backup')throw e;
        busy=true;
        try{
          const steps=[()=>_dropRestorePoint(this),()=>_dropDisposable(),()=>_dropSpareCopy(this)];
          for(const f of steps){ let did=false; try{did=f();}catch(_){} if(!did)continue; try{ return _set.call(this,k,v); }catch(_){} }
          // Still no room: the list is what is in the way. Move it, then make the write.
          try{
            // Only when the list is actually in here: moving a list that is not in
            // this store frees nothing, and trying again on every refused write
            // would never end.
            const here=(()=>{try{return _get.call(this,LSKEY)!=null||_get.call(this,LSKEY+'_bak')!=null;}catch(_){return false;}})();
            if(here&&!listInIDB()&&!(typeof appLocked!=='undefined'&&appLocked)&&!(typeof listUntrusted!=='undefined'&&listUntrusted)&&!(typeof cryptoKey!=='undefined'&&cryptoKey)){
              const raw=_leanRaw();
              if(raw&&raw.length>2){
                idbSet(IDB_LIST_KEY,raw).then(()=>_setMirrorDirty(true)).then(()=>{
                  _adoptIDBHome(raw);
                  try{_set.call(localStorage,k,v);}catch(_){ try{logProblem('storage','a setting could not be saved: storage is full',String(k).slice(0,40));}catch(__){} }
                }).catch(()=>{});
              }
            }
          }catch(_){}
          throw e;
        }finally{ busy=false; }
      }
    };
  }catch(e){}
})();
// One attempt at writing the list. Returns whether it landed.
function _trySave(s,seq){
  try{const raw=JSON.stringify(_persistList());s.setItem(LSKEY,raw);if(seq!=null)_okSeq=seq;backupLocal(s,raw);saveWarned=false;return true;}
  catch(e){return false;}
}
// Everything here is re-fetched by the thing that fills it, so losing it costs a
// round trip and nothing else. Deliberately does NOT include settings, friends,
// tombstones or anything a person chose — only what the app can rebuild alone.
const _DISPOSABLE=['recs_in','recs_passed','recs_echo','parties_in','upcoming_related','rel_scan_at'];
function _dropDisposable(){
  let freed=false;
  try{
    const s=store()||localStorage;
    _DISPOSABLE.forEach(k=>{ try{ if(s.getItem(k)!=null){s.removeItem(k);freed=true;} }catch(e){} });
  }catch(e){}
  return freed;
}
// THE FIRST THING TO GO, because it is the only thing here that nothing reads.
// wl_prepush_backup is written before a merge, a pull and a push, and there is
// no code anywhere in the app that restores from it -- no button, no boot path,
// nothing. On a phone there is no console to dig it out with either. So it is a
// restore point in name only, and it must never be the reason the actual list
// cannot be written.
function _dropRestorePoint(s){
  try{ if(s.getItem('wl_prepush_backup')!=null){s.removeItem('wl_prepush_backup');return true;} }catch(e){}
  return false;
}
// The last thing to go before the list itself: its spare copy. It exists to
// recover a corrupt primary, which is worth having right up until keeping it is
// the reason the primary cannot be written.
function _dropSpareCopy(s){
  try{ if(s.getItem(LSKEY+'_bak')!=null){s.removeItem(LSKEY+'_bak');return true;} }catch(e){}
  return false;
}
function save(){
  _popHave=null;   // the "do I have this?" index is rebuilt on next use
  // "No duplicates in any way" is a property of the list, not of the ten call
  // sites that currently remember to ask for it — and any new path that adds a
  // title is one more chance to forget. Every mutation lands here, so here is
  // the only place the guarantee can actually hold.
  //
  // Skipped while the list is a locked placeholder or post-corruption defaults:
  // `anime` is not the real list then, and collapsing it would be destructive.
  try{
    const unsafe=(typeof appLocked!=='undefined'&&appLocked)||(typeof listUntrusted!=='undefined'&&listUntrusted);
    if(!unsafe)dedupeAnime();
  }catch(e){}
  writeLocal();try{ensureBackup();}catch(e){}schedulePush();
  // AND KEEP THE PICTURES OUT OF THE FIVE MEGABYTES, always -- not only after a
  // save has already failed. Offloading used to be emergency repair: a cover sat
  // inlined in localStorage until the day the store filled, and only then moved to
  // IndexedDB. A library with a few uploaded covers therefore lived permanently at
  // the edge of the quota, and he kept getting "Storage full" even after the dead
  // restore point was cleared out from under it.
  //
  // So any cover that is still a data: URI goes to IndexedDB on the next idle beat
  // and the list is written lean behind it. It is idempotent -- offloadImages only
  // touches fields that are still data: -- and it never blocks the save it follows.
  // The episode maps ride along on the same beat, for the same reason: measured on
  // a library his size they were 283 KB of a 403 KB list, which is more than every
  // cover, title and note in it put together. Waiting for a full store to move them
  // is waiting for the failure this exists to prevent.
  const _bigInline=a=>_BULK_FIELDS.some(f=>{const v=a[f[0]];
    if(!v||typeof v!=='object'||a[f[1]])return false;
    try{return JSON.stringify(v).length>=BULK_MIN;}catch(e){return false;}});
  try{ if(!_offloadQueued && anime.some(a=>a&&(_IMG_FIELDS.some(f=>typeof a[f[0]]==='string'&&a[f[0]].slice(0,5)==='data:')||_bigInline(a)))){
    _offloadQueued=true;
    const go=()=>{ offloadImages().then(()=>offloadBulk()).then(()=>{ _offloadQueued=false; try{writeLocal();}catch(e){} }).catch(()=>{_offloadQueued=false;}); };
    // (called through window: `(window.requestIdleCallback||setTimeout)(go,1)` hands
    //  the function over with no receiver, which throws Illegal invocation, and the
    //  catch below then swallowed it -- the offload simply never ran.)
    if(window.requestIdleCallback)window.requestIdleCallback(go,{timeout:1500}); else setTimeout(go,1);
  } }catch(e){ _offloadQueued=false; }
}
let _offloadQueued=false;
// The other half of the mirror. localStorage is read synchronously at boot and
// IndexedDB can't be, so this runs just after and only steps in when the local
// read produced nothing real — an empty list or one that wouldn't parse. It can
// never overwrite a list that loaded fine.
//
// Deletions are safe: every write is mirrored, including the one that empties the
// list, so the mirror is empty too and there is nothing to resurrect. That is why
// the non-empty check below is the whole guard it needs.
// ─── KEEPING PEOPLE SIGNED IN ───────────────────────────────────────────────
// "It signed me out and I had to put my cloud key in again." Nobody was signing
// anybody out: Safari's storage policy deletes a site's script-writable storage
// after seven days without a visit, and everything that identifies this device —
// the sync code, the friend code, the device id, the admin token — lived in
// localStorage and nowhere else. Come back after a fortnight and the app is a
// stranger holding an empty list, asking for a code you wrote down once.
//
// Two halves, because either alone is not enough:
//   1. ASK FOR PERSISTENT STORAGE. A granted origin is exempt from the sweep.
//      Browsers grant it on engagement signals — installed to the Home Screen,
//      bookmarked, used repeatedly — so this asks early and asks again after a
//      real interaction rather than accepting the first "no".
//   2. MIRROR THE KEYS. IndexedDB is swept by the same policy, so the mirror is
//      not a defence against eviction — it is a defence against the FIRST half
//      failing on its own, which is the common case: localStorage cleared by a
//      "clear cookies" tap while IndexedDB survived, a private-window session, a
//      quota purge that took the smaller store. The list already had this mirror.
//      Its keys did not, which is why the list came back and the identity didn't.
// The real key names, taken from their declarations rather than guessed:
// NET_KEY 'wl_device' is the device the owner approved, ADMIN_TK the admin token,
// NET_INVITE the invite it joined with, and the friend pair is how everyone else
// knows this person. Lose any one and the app asks you to prove yourself again.
const CRED_KEYS=['friend_code','friend_name','party_name','wl_device','wl_admin_token','wl_admin_ck','wl_invite','wl_net_status'];
const IDB_CRED_KEY='__creds__';
function credKeys(){ return CRED_KEYS.concat(['sync_'+LSKEY,'syncat_'+LSKEY]); }
function mirrorCreds(){
  try{
    const out={};
    credKeys().forEach(k=>{ try{const v=localStorage.getItem(k); if(v)out[k]=v;}catch(e){} });
    if(!Object.keys(out).length)return;
    idbSet(IDB_CRED_KEY,JSON.stringify({at:Date.now(),v:out})).catch(()=>{});
  }catch(e){}
}
// Only ever fills BLANKS. A key that is present locally always wins — the mirror
// is older by definition, and restoring over a code somebody just typed in is how
// you take a working device and point it at the wrong list.
async function restoreCreds(){
  try{
    let raw=''; try{raw=await idbGet(IDB_CRED_KEY);}catch(e){return;}
    if(!raw)return;
    let box=null; try{box=JSON.parse(raw);}catch(e){return;}
    const v=box&&box.v; if(!v||typeof v!=='object')return;
    let put=0;
    Object.keys(v).forEach(k=>{
      try{
        const cur=localStorage.getItem(k);
        const mintedHere=(typeof _mintedNow!=='undefined')&&_mintedNow.has(k);
        if(v[k]&&(!cur||(mintedHere&&cur!==v[k]))){localStorage.setItem(k,v[k]);put++;}
      }catch(e){}
    });
    if(put){
      try{logProblem('storage','put this device’s keys back from the on-device mirror',put+' key(s)');}catch(e){}
      try{renderSyncUI();}catch(e){}
    }
  }catch(e){}
}
// Asked once at boot and again after the first real interaction: browsers weigh
// engagement, and a request made before anybody has touched anything is the one
// most likely to be turned down.
let _persistTried=0;
async function askPersist(){
  try{
    if(_persistTried>1||!navigator.storage||!navigator.storage.persist)return;
    _persistTried++;
    if(navigator.storage.persisted&&await navigator.storage.persisted())return;
    await navigator.storage.persist();
  }catch(e){}
}
try{
  ['pointerdown','keydown'].forEach(t=>document.addEventListener(t,function once(){
    try{document.removeEventListener(t,once);}catch(e){}
    askPersist();
  },{once:true,passive:true}));
}catch(e){}

// A banner with no stamp predates the check and cannot be vouched for; a banner
// whose stamp disagrees with the title's id is provably the wrong show's. Both
// are dropped and re-fetched from this title's own id — which is the only way to
// get the right one back, since the wrong art is indistinguishable from the right
// art once it is sitting in the record.
function repairBanners(){
  let n=0;
  try{
    anime.forEach(a=>{
      if(!a||!a.banner)return;
      const unverifiable=!a.bannerFor;
      const mismatched=a.bannerFor&&a.aniId&&a.bannerFor!==a.aniId;
      if(!unverifiable&&!mismatched)return;
      delete a.banner; delete a.bannerFor; delete a.bannerTried;   // fetchCovers will fill it again
      n++;
    });
    if(n){writeLocal();try{render();}catch(e){}}
  }catch(e){}
  return n;
}
async function restoreFromIDB(){
  try{
    if(appLocked)return;                       // ciphertext path looks after itself
    if(!listUntrusted&&anime.length)return;    // a real list loaded — leave it alone
    const home=listInIDB();
    let raw='';
    try{raw=await idbGet(IDB_LIST_KEY);}catch(e){return;}
    if(!raw){
      // The flag says the list is in IndexedDB and IndexedDB has nothing: the
      // browser cleared it. Stop pointing there, so the app works and says so.
      if(home&&listUntrusted){ try{localStorage.removeItem(LIST_HOME_KEY);}catch(e){} listUntrusted=false; try{render();}catch(e){} }
      return;
    }
    let arr=null;
    try{const parsed=JSON.parse(raw);if(isEnvelope(parsed)){ if(listUntrusted||!anime.length)_lockFromMirror(); return; }arr=migrate(parsed);}catch(e){return;}
    if(!Array.isArray(arr))return;
    if(!arr.length){ if(home&&listUntrusted){listUntrusted=false;try{render();}catch(e){}} return; }   // an emptied list is still a list
    if(!listUntrusted&&anime.length)return;    // re-check: load may have finished late
    anime=arr;
    listUntrusted=false;
    try{_hadItemsAtLoad=true;}catch(e){}
    if(home){                                   // this is where it lives: an ordinary load, not a rescue
      try{render();}catch(e){}
      try{hydrateImages();}catch(e){}
      try{nativeWidget();}catch(e){}
      return;
    }
    try{writeLocal();}catch(e){}               // put it back where it belongs
    try{render();}catch(e){}
    try{hydrateImages();}catch(e){}
    try{logProblem('storage','restored the list from the on-device mirror',arr.length+' titles');}catch(e){}
    toast(`Restored ${arr.length} titles from this device's backup copy`);
  }catch(e){}
}

// ─── WHEN THE PHONE FORGETS EVERYTHING ──────────────────────────────────────
// A Home Screen app that opens with nothing in it is the browser handing over a
// fresh origin: the list, the code and every setting gone at once. Nothing on the
// page can prevent that, and nothing saved on the page can survive it, so this
// does the two things that can be done. It says so on the launch it happens and
// records the facts that tell the causes apart (is it a Home Screen app, did the
// browser agree to keep the data, how often), and it offers the two ways back
// that live outside the page: the code the person holds, and the one iCloud
// Keychain holds for them.
const BOOT_DIAG_KEY='wl_boot_diag';
function standaloneNow(){try{return !!(navigator.standalone||(window.matchMedia&&matchMedia('(display-mode: standalone)').matches));}catch(e){return false;}}
function bootDiag(){try{return JSON.parse(localStorage.getItem(BOOT_DIAG_KEY)||'null');}catch(e){return null;}}
async function wipeCheck(){
  try{
    // Both restores fill blanks only and are safe to run again; waiting on them
    // here means the verdict below is about what is really left, not about a timer.
    try{await restoreCreds();}catch(e){}
    try{await restoreFromIDB();}catch(e){}
    let persisted=null,usage=null,quota=null;
    try{if(navigator.storage&&navigator.storage.persisted)persisted=await navigator.storage.persisted();}catch(e){}
    try{if(navigator.storage&&navigator.storage.estimate){const e=await navigator.storage.estimate();usage=e.usage;quota=e.quota;}}catch(e){}
    let prev=bootDiag();
    let kept=null;
    try{const r=await idbGet(BOOT_DIAG_KEY);if(r)kept=JSON.parse(r);}catch(e){}
    const base=prev||kept||{};
    const empty=_BOOT.empty===true;
    const d={n:(base.n||0)+1,at:Date.now(),standalone:standaloneNow(),persisted,usage,quota,
      emptyN:base.emptyN||0,emptyAt:base.emptyAt||0,emptyKind:base.emptyKind||'',outcome:base.outcome||''};
    if(empty){
      d.emptyN++;d.emptyAt=Date.now();
      // localStorage gone but the second store still knew us: only part of it was cleared.
      d.emptyKind=(!prev&&kept)?'the main store only; the second store survived':'both stores';
      d.outcome=(typeof anime!=='undefined'&&realList().length)?'list put back from this phone’s own copy'
        :(syncCode()?'code put back; list coming from the cloud':'nothing left to restore from');
    }
    try{localStorage.setItem(BOOT_DIAG_KEY,JSON.stringify(d));}catch(e){}
    try{await idbSet(BOOT_DIAG_KEY,JSON.stringify(d));}catch(e){}
    if(empty&&!syncCode()&&!(typeof realList==='function'&&realList().length)&&standaloneNow()){
      showMWBar('Nothing is saved on this phone. Had a list before? Bring it back with your code.','Restore',()=>{try{openSheet('backupSheet');renderSyncUI();}catch(e){}},30000);
    }
    try{if(document.getElementById('settingsBody'))renderSettings();}catch(e){}
  }catch(e){}
}
function wipeLine(){
  const d=bootDiag();
  const where=standaloneNow()?'Home Screen app':'browser tab';
  if(!d)return where+' · checking';
  const keeps=d.persisted===true?'the browser keeps this data':(d.persisted===false?'the browser may clear this data':'keeping is unknown here');
  const ago=d.emptyAt?relTime(d.emptyAt):'';
  return where+' · '+keeps+(listInIDB()?' · list in the large store':'')+' · '+(d.emptyN?('opened empty '+d.emptyN+(d.emptyN===1?' time':' times')+', last '+ago):'never opened empty');
}
async function copyWipeInfo(){
  const d=bootDiag()||{};
  let idbN=-2,idbDirty=null; try{const r=await Promise.race([idbGet(IDB_LIST_KEY),new Promise(res=>setTimeout(()=>res('__slow__'),3000))]); if(r==='__slow__')idbN=-3; else if(!r)idbN=0; else{const p=JSON.parse(r);idbN=Array.isArray(p)?p.length:-1;}}catch(e){idbN=-4;}
  try{idbDirty=!!(await Promise.race([idbGet(IDB_DIRTY_KEY),new Promise(res=>setTimeout(()=>res(null),1500))]));}catch(e){}
  let big=[],total=0;
  try{ for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);const n=(localStorage.getItem(k)||'').length;total+=n;big.push([k,n]);}
       big.sort((a,b)=>b[1]-a[1]); big=big.slice(0,8).map(x=>x[0]+':'+Math.round(x[1]/1024)+'k'); }catch(e){}
  const txt=JSON.stringify(Object.assign({v:RELEASE.v,ua:navigator.userAgent,standalone:standaloneNow(),listHome:listInIDB()?'idb':'local',memN:(()=>{try{return realList().length;}catch(e){return -1;}})(),untrusted:!!listUntrusted,locked:!!appLocked,idbN,idbDirty,code:!!syncCode(),log:(()=>{try{return allProblems().slice(-6).map(x=>(x.k||'')+':'+(x.m||'').slice(0,70));}catch(e){return [];}})(),lsKB:Math.round(total/1024),lsTop:big},d));
  try{navigator.clipboard.writeText(txt).then(()=>toast('Copied. Paste it to whoever is fixing this'),()=>toast(wipeLine()));}catch(e){toast(wipeLine());}
}
// iCloud Keychain is the one store a wiped origin cannot take. A form the browser
// recognises as a login (a username and a password field) lets it offer to save
// the sync code, and to fill it back after a wipe. The field only ever holds the
// person's own sync code.
function renderKeychain(){
  const host=document.getElementById('syncBox');if(!host||!host.parentNode)return;
  let kc=document.getElementById('kcBox');
  if(!kc){kc=document.createElement('div');kc.id='kcBox';host.parentNode.insertBefore(kc,host.nextSibling);}
  const code=syncCode();
  kc.innerHTML=code
    ? `<form class="kc-form" target="kcSink" action="about:blank" method="post" onsubmit="toast('Offered to iCloud Keychain');return true;">
         <input type="text" name="username" value="WatchList sync code" autocomplete="username" readonly tabindex="-1" aria-hidden="true" style="position:absolute;opacity:0;height:1px;width:1px;pointer-events:none">
         <input type="password" name="password" value="${escH(code)}" autocomplete="current-password" readonly tabindex="-1" aria-hidden="true" style="position:absolute;opacity:0;height:1px;width:1px;pointer-events:none">
         <p class="ai-desc" style="margin-top:12px">Phone keeps forgetting? Let iCloud Keychain hold your code, so one tap brings it back.</p>
         <button class="imp-all" style="width:100%;margin-top:6px" type="submit">Save my code to Keychain</button>
       </form><iframe name="kcSink" title="" style="display:none"></iframe>`
    : `<form class="kc-form" onsubmit="return kcFill(event)">
         <input type="text" name="username" value="WatchList sync code" autocomplete="username" readonly tabindex="-1" aria-hidden="true" style="position:absolute;opacity:0;height:1px;width:1px;pointer-events:none">
         <p class="ai-desc" style="margin-top:12px">Saved your code in iCloud Keychain? Tap the field and choose it.</p>
         <input type="password" id="kcCode" name="password" autocomplete="current-password" placeholder="Code from Keychain" class="ai-prompt-in" style="width:100%">
         <button class="imp-all" style="width:100%;margin-top:6px" type="submit">Restore with this code</button>
       </form>`;
}
function kcFill(ev){
  try{ev.preventDefault();}catch(e){}
  const v=(document.getElementById('kcCode')||{}).value||'';
  const t=document.getElementById('syncCodeIn');
  if(!v.trim()){toast('Choose the saved code first');return false;}
  if(t){t.value=v;try{syncRestore();}catch(e){}}
  return false;
}
// ─── PASSWORD LOCK — AES-GCM encryption of the whole list (local + cloud) ────
const ENCFLAG='enc_'+LSKEY;
let cryptoKey=null, envWraps=null, appLocked=false;  // cryptoKey = the master key (unwrapped); envWraps = {pw,rec} wrapped copies
function encEnabled(){try{return localStorage.getItem(ENCFLAG)==='1';}catch{return false;}}
// Spreading the array into fromCharCode passes one argument PER BYTE, so a large
// enough list blows the engine's argument limit and throws RangeError. With a
// password set, every save then failed — silently at first, and later reported as
// "storage full", which sent people deleting titles to fix an encoder bug. Chunked.
const _b64=b=>{
  const u=new Uint8Array(b), CH=0x8000;
  let out='';
  for(let i=0;i<u.length;i+=CH)out+=String.fromCharCode.apply(null,u.subarray(i,i+CH));
  return btoa(out);
};
const _unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
function isEnvelope(x){return !!(x&&typeof x==='object'&&x.enc===1&&x.ct&&x.iv);}
async function deriveKey(secret,salt){               // PBKDF2 → a wrapping key (from a password OR a recovery key)
  const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:150000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
// ── master-key model: the list is encrypted with a random master key; that master key
//    is wrapped separately by the password AND by the recovery key. Either one unwraps it. ──
async function wrapMaster(master,secret){
  const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
  const wk=await deriveKey(secret,salt);
  const raw=await crypto.subtle.exportKey('raw',master);
  const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},wk,raw);
  return {salt:_b64(salt),iv:_b64(iv),ct:_b64(ct)};
}
async function unwrapMaster(wrap,secret){            // throws if the secret is wrong
  const wk=await deriveKey(secret,_unb64(wrap.salt));
  const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:_unb64(wrap.iv)},wk,_unb64(wrap.ct));
  return crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},true,['encrypt','decrypt']);
}
async function encList(jsonStr,master){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},master,new TextEncoder().encode(jsonStr));
  return {iv:_b64(iv),ct:_b64(ct)};
}
async function decList(env,master){                  // throws if master is wrong
  const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:_unb64(env.iv)},master,_unb64(env.ct));
  return new TextDecoder().decode(pt);
}
async function decryptData(env,key){                 // v1 legacy: list was encrypted directly with a password-derived key
  const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:_unb64(env.iv)},key,_unb64(env.ct));
  return new TextDecoder().decode(pt);
}
// Takes the list to seal, so the push can seal a LEAN one when the full list no
// longer fits in the backup. No argument means the whole list, as before.
// What never travels: rebuildable cache. Keyed by name so the next thing that
// turns out to be cache is one line, not another pass over this logic.
const BACKUP_DROP=['epUrl','epUrlKey'];
function forBackup(list){
  return (list||[]).map(a=>{ if(!a||typeof a!=='object')return a;
    const c={...a}; BACKUP_DROP.forEach(k=>{delete c[k];}); return c; });
}
async function buildEnvelope(which){
  const {iv,ct}=await encList(JSON.stringify(which||realList()),cryptoKey);
  return {v:2,enc:1,iv,ct,pw:envWraps.pw,rec:envWraps.rec,pfk:envWraps.pfk};
}
function genRecoveryKey(){const c='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let s='';for(let i=0;i<24;i++)s+=c[crypto.getRandomValues(new Uint32Array(1))[0]%c.length];return s.replace(/(.{4})(?=.)/g,'$1-');}
function normRecovery(x){return (x||'').toUpperCase().replace(/[^A-Z0-9]/g,'');}
async function setAppPassword(){                      // first-time setup → new master key + recovery key
  const el=document.getElementById('newPwIn');const pw=el?el.value:'';
  if(!pw||pw.length<4){toast('Use at least 4 characters');return;}
  cryptoKey=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
  const rec=genRecoveryKey();
  envWraps={pw:await wrapMaster(cryptoKey,pw),rec:await wrapMaster(cryptoKey,normRecovery(rec))};
  try{localStorage.setItem(ENCFLAG,'1');}catch{}
  await writeLocal();schedulePush();
  if(el)el.value='';
  renderLockUI();
  showRecovery(rec,'Save your recovery key');
}
async function changeAppPassword(){                   // re-wrap the same master with a new password (keeps recovery key)
  const el=document.getElementById('newPwIn');const pw=el?el.value:'';
  if(!pw||pw.length<4){toast('Use at least 4 characters');return;}
  if(!cryptoKey||!envWraps){toast('Unlock first');return;}
  envWraps={pw:await wrapMaster(cryptoKey,pw),rec:envWraps.rec};
  await writeLocal();schedulePush();
  if(el)el.value='';
  toast('Password changed');renderLockUI();
}
async function regenRecovery(){                       // issue a fresh recovery key (old one stops working)
  if(!cryptoKey||!envWraps){toast('Unlock first');return;}
  const rec=genRecoveryKey();
  envWraps={pw:envWraps.pw,rec:await wrapMaster(cryptoKey,normRecovery(rec))};
  await writeLocal();schedulePush();
  showRecovery(rec,'Your new recovery key');
}
function removeAppPassword(){
  askConfirm({danger:true,title:'Remove password?',msg:'Your list will be stored unencrypted again — on this device and in the cloud.',yes:'Remove',onYes:()=>{
    cryptoKey=null;envWraps=null;
    try{localStorage.removeItem(ENCFLAG);}catch{}
    writeLocal();schedulePush();
    toast('Password removed');renderLockUI();
  }});
}
async function upgradeToV2(pw){                        // migrate an older (v1) password-only list to master+recovery
  cryptoKey=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
  const rec=genRecoveryKey();
  envWraps={pw:await wrapMaster(cryptoKey,pw),rec:await wrapMaster(cryptoKey,normRecovery(rec))};
  await writeLocal();schedulePush();
  showRecovery(rec,'Security upgraded — save your recovery key');
}
let lockRecMode=false;
let _lockTapH=null;
function showLock(){
  appLocked=true;lockRecMode=false;forgetSessionKey();
  try{nativeWidgetClear();}catch(e){}   // off the Home Screen while it is locked
  const el=document.getElementById('lockScreen');if(!el)return;
  // Locking is immediate; SHOWING the lock waits for the boot film to start its
  // dissolve, so the film plays on black and hands over to the lock card instead
  // of sharing the screen with it. On a reload (film already seen this session)
  // afterBoot runs inline and nothing is delayed.
  afterBoot(()=>_revealLock(el));
}
function _revealLock(el){
  if(!appLocked)return;   // unlocked while the film was still running — nothing to show
  el.classList.add('on');
  const i=document.getElementById('lockPw');if(i)i.value='';
  setLockMode(false);   // sets Face ID vs password emphasis, and focuses only when it should
  if(_lockTapH){el.removeEventListener('pointerdown',_lockTapH);_lockTapH=null;}
  // Browsers refuse an un-prompted biometric prompt, so the auto-attempt below is
  // usually blocked — the FIRST tap is what gives WebAuthn the activation it needs.
  // So instead of making you aim at the button, ANY tap on the lock fires Face ID
  // (tapping the password field, its Unlock button, or the recovery link still do
  // their own thing). That collapses the app side to a single tap.
  // Touch devices only. On a phone the biometric IS the fast path, so firing it
  // on sight and on any tap collapses unlocking to one gesture. On a desktop the
  // same code throws a system passkey dialog in your face every single time the
  // lock appears, in front of the password field you were reaching for — the
  // button is right there for anyone who wants it. Coarse pointer = the phone.
  const _touch=(()=>{try{return matchMedia('(pointer:coarse)').matches;}catch(e){return false;}})();
  if(faceIDOn()&&_touch&&!(typeof IS_NATIVE!=='undefined'&&IS_NATIVE)){
    // Not until the overlay is actually gone: a passkey get() raises a full
    // system sheet, and firing it mid-film buries the animation under iOS chrome.
    afterBootDone(()=>setTimeout(()=>{try{tryUnlockFaceID(true);}catch{}},300));
    _lockTapH=function(ev){
      const t=ev.target;
      if(t&&(t.id==='lockPw'||t.id==='lockBtn'||t.id==='lockFace'||(t.closest&&t.closest('#lockAlt'))))return;
      el.removeEventListener('pointerdown',_lockTapH);_lockTapH=null;
      try{doFaceUnlock();}catch(e){}
    };
    el.addEventListener('pointerdown',_lockTapH);
  }
}
function hideLock(){appLocked=false;const el=document.getElementById('lockScreen');if(el){el.classList.remove('on');if(_lockTapH){el.removeEventListener('pointerdown',_lockTapH);_lockTapH=null;}}}
// The web unlock is WebAuthn — the platform authenticator differs by device, so name
// it for what it actually is: Face ID on iPhone/iPad, Touch ID on a Mac, Windows Hello
// on Windows, and a neutral term elsewhere. "Face ID" on a desktop makes no sense.
// (The native iOS app is always Face ID, via LAContext.)
function bioName(){
  if(typeof IS_NATIVE!=='undefined'&&IS_NATIVE)return 'Face ID';
  const ua=navigator.userAgent||'',plat=navigator.platform||'',mt=navigator.maxTouchPoints||0;
  if(/iPhone|iPod|iPad/.test(ua)||(plat==='MacIntel'&&mt>1))return 'Face ID';   // Apple mobile (iPadOS reports as MacIntel+touch)
  if(/Mac/i.test(plat)||/Macintosh/.test(ua))return 'Touch ID';                 // desktop Mac → fingerprint
  if(/Win/i.test(plat)||/Windows/.test(ua))return 'Windows Hello';
  return 'biometric unlock';
}
function setLockMode(rec){
  lockRecMode=rec;
  const t=document.getElementById('lockTitle'),s=document.getElementById('lockSub'),i=document.getElementById('lockPw'),b=document.getElementById('lockBtn'),l=document.getElementById('lockAlt'),e=document.getElementById('lockErr');
  if(e)e.textContent='';
  const f=document.getElementById('lockFace');if(f){f.style.display=(!rec&&faceAvail())?'block':'none';f.textContent='Unlock with '+bioName();} // no biometric while entering a recovery key
  if(!i)return;i.value='';
  if(rec){
    t.textContent='Enter recovery key';s.textContent='Use the recovery key you saved when you set your password.';
    i.type='text';i.placeholder='XXXX-XXXX-XXXX-…';i.setAttribute('onkeydown',"if(event.key==='Enter')tryUnlockRecovery()");
    b.textContent='Recover';b.setAttribute('onclick','tryUnlockRecovery()');l.textContent='← Back to password';
  }else{
    t.textContent='WatchList is locked';
    i.type='password';i.placeholder='Password';i.setAttribute('onkeydown',"if(event.key==='Enter')tryUnlock()");
    b.textContent='Unlock';b.setAttribute('onclick','tryUnlock()');l.textContent='Forgot password? Use recovery key';
    // when Face ID is on it's the way in — give it the primary button and demote
    // the password, rather than leading with a field you won't type in
    const face=faceAvail();
    s.textContent=face?('Tap anywhere to unlock with '+bioName()+' — or use your password below.'):'Enter your password to open your list.';
    if(f)f.className=face?'lock-btn':'lock-btn2';
    b.className=face?'lock-btn2':'lock-btn';
  }
  if(!faceAvail()||rec)i.focus();   // don't throw up the keyboard over a Face ID screen
}
function toggleLockMode(){setLockMode(!lockRecMode);}
function _unlockErr(i,err,msg){if(err)err.textContent=msg;const card=document.querySelector('.lock-card');if(card){card.classList.remove('shake');void card.offsetWidth;card.classList.add('shake');}if(i){i.value='';i.focus();}}
var _pendingPartyJoin=null;   // an invite that arrived while the list was locked
// iOS reloads a standalone app on rotation, on memory pressure, on returning from
// the background — and every reload re-gated a password-locked list, which reads
// as "it locked me out for no reason". The master key is held in sessionStorage
// for the life of this app session so those reloads pass straight through.
//
// The trade-off, stated plainly: while the app is open, the key sits in
// sessionStorage. It dies when the app is closed (not merely backgrounded), and
// anyone who could read it already has the app open in front of them. Locking is
// still real — closing the app, or Lock now, requires the password again.
const SESS_KEY='wl_session_key';
async function rememberSessionKey(){
  try{
    if(!cryptoKey)return;
    const jwk=await crypto.subtle.exportKey('jwk',cryptoKey);
    sessionStorage.setItem(SESS_KEY,JSON.stringify({k:jwk,w:envWraps}));
  }catch(e){}
}
function forgetSessionKey(){try{sessionStorage.removeItem(SESS_KEY);}catch(e){}}
async function resumeSession(){
  let raw=null; try{raw=sessionStorage.getItem(SESS_KEY);}catch(e){}
  if(!raw)return false;
  try{
    const {k,w}=JSON.parse(raw);
    cryptoKey=await crypto.subtle.importKey('jwk',k,{name:'AES-GCM'},true,['encrypt','decrypt']);
    envWraps=w||envWraps;
    const env=await lockedEnvelope();
    if(!isEnvelope(env))throw 0;
    anime=migrate(JSON.parse(await decList(env,cryptoKey)));
    appLocked=false;
    finishUnlock();
    return true;
  }catch(e){cryptoKey=null;forgetSessionKey();return false;}
}
function finishUnlock(){try{rememberSessionKey();}catch(e){}hideLock();render();renderLockUI();setTimeout(syncOnOpen,200);
  // The real list only exists from this moment. The startup update already ran
  // against the empty placeholder that stands in while locked, so without this
  // the server keeps that empty snapshot and every alert stays dead until some
  // unrelated edit happens to push a good list.
  //
  // The widget and the episode alarms are here for the same reason, and on a
  // protected device this is the only path that ever feeds them: both hang off
  // writeLocal(), and unlocking writes nothing — the ciphertext on disk is
  // already correct, so re-encrypting it here would churn the file for nothing.
  // Without these two the list appears, the app looks entirely right, and the
  // Home Screen goes on drawing whatever it held before the password was set
  // while not one alarm is armed, until some unrelated edit happens to save.
  try{nativeWidget();}catch(e){}
  try{nativeScheduleNotifs();}catch(e){}
  try{setTimeout(notifyUpdate,400);}catch(e){}try{setTimeout(fetchCovers,600);}catch{}try{restorePlayer();}catch{}try{alBootSync();}catch{}try{if(_pendingPartyJoin){var _pc=_pendingPartyJoin;_pendingPartyJoin=null;setTimeout(function(){try{window.wlJoinParty(_pc);}catch(e){}},350);}}catch{}}
async function tryUnlock(){                            // unlock with the password
  const i=document.getElementById('lockPw'),err=document.getElementById('lockErr');
  const pw=i?i.value:'';if(!pw)return;if(err)err.textContent='';
  try{
    const env=await lockedEnvelope();if(!isEnvelope(env))throw 0;
    if(env.v===2&&env.pw){                            // master-key envelope
      cryptoKey=await unwrapMaster(env.pw,pw);        // throws if wrong password
      envWraps={pw:env.pw,rec:env.rec,pfk:env.pfk};
      anime=migrate(JSON.parse(await decList(env,cryptoKey)));
      finishUnlock();
    }else{                                            // v1 legacy → decrypt, then upgrade to master+recovery
      const key=await deriveKey(pw,_unb64(env.salt));
      anime=migrate(JSON.parse(await decryptData(env,key)));  // throws if wrong
      await upgradeToV2(pw);
      finishUnlock();
    }
    nativeSavePw(pw);   // in the native app: remember it in the Keychain behind Face ID
  }catch(e){_unlockErr(i,err,'Wrong password — try again');}
}
async function tryUnlockRecovery(){                    // unlock with the recovery key
  const i=document.getElementById('lockPw'),err=document.getElementById('lockErr');
  const code=normRecovery(i?i.value:'');if(!code)return;if(err)err.textContent='';
  try{
    const env=await lockedEnvelope();
    if(!(env&&env.v===2&&env.rec))throw 0;
    cryptoKey=await unwrapMaster(env.rec,code);       // throws if wrong recovery key
    envWraps={pw:env.pw,rec:env.rec,pfk:env.pfk};
    anime=migrate(JSON.parse(await decList(env,cryptoKey)));
    finishUnlock();
    toast('Unlocked. Set a new password below');
    setTimeout(()=>{try{openSheet('securitySheet');}catch{}},600);
  }catch(e){_unlockErr(i,err,'That recovery key didn’t work');}
}
function showRecovery(code,title){
  const sc=document.getElementById('recoveryScreen');if(!sc)return;
  document.getElementById('recCode').textContent=code;
  document.getElementById('recTitle').textContent=title||'Your recovery key';
  sc.classList.add('on');
}
function copyRecovery(){
  const c=document.getElementById('recCode').textContent,done=()=>toast('Recovery key copied');
  if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(c).then(done).catch(()=>{});
  else{try{const t=document.createElement('textarea');t.value=c;document.body.appendChild(t);t.select();document.execCommand('copy');t.remove();done();}catch{}}
}
function closeRecovery(){const sc=document.getElementById('recoveryScreen');if(sc)sc.classList.remove('on');}
// Only offered once a password exists — Face ID unwraps the master key, so
// there has to be one to unwrap. Hidden entirely where the platform can't do it.
async function renderFaceIDUI(){
  const box=document.getElementById('faceBox');if(!box)return;
  if(!await faceIDPossible()){box.innerHTML='';return;}
  const B=bioName();
  box.innerHTML=faceIDOn()
    ? `<div class="dt-label" style="margin-top:16px">${icon('key')} ${B} · ON</div>
       <p class="ai-desc">Unlock with ${B} instead of typing your password. Your password and recovery key still work.</p>
       <button class="imp-all" style="width:100%" onclick="disableFaceID()">Turn off ${B} unlock</button>`
    : `<div class="dt-label" style="margin-top:16px">${icon('key')} ${B}</div>
       <p class="ai-desc">Skip typing your password — unlock with ${B}. Your list stays just as encrypted.</p>
       <button class="parse-btn" style="margin-top:0" onclick="enableFaceID()">Turn on ${B} unlock</button>`;
}

// ─── FACE ID UNLOCK (WebAuthn passkey + PRF) ────────────────────────────────
// Face ID doesn't "know" the password. Instead the passkey's PRF extension
// derives a stable 32-byte secret (iOS 18.4+/iCloud Keychain), and we wrap the
// SAME master key with it — a third wrap beside the password and recovery key.
// So this is real encryption, not a key parked in localStorage behind a check.
const PRF_SALT=new TextEncoder().encode('watchlist-prf-v1');
function passkeyAPI(){return !!(window.PublicKeyCredential&&navigator.credentials&&navigator.credentials.create);}
// Desktop Mac = password-only (no Touch ID), by request. iPhone/iPad (Face ID) and
// Windows Hello are unaffected; the native iOS app uses LAContext, also separate.
function _isDesktopMac(){try{const ua=navigator.userAgent||'',plat=navigator.platform||'',mt=navigator.maxTouchPoints||0;
  if(/iPhone|iPod|iPad/.test(ua)||(plat==='MacIntel'&&mt>1))return false;   // iPhone/iPad, not a desktop Mac
  return /Mac/i.test(plat)||/Macintosh/.test(ua);}catch(e){return false;}}
async function faceIDPossible(){
  if(_isDesktopMac())return false;   // no biometric setup on desktop Mac
  if(!passkeyAPI())return false;
  try{return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();}catch{return false;}
}
function faceIDOn(){try{if(listInIDB())return store().getItem('wl_pfk')==='1';const e=JSON.parse(store().getItem(LSKEY));return !!(e&&e.pfk);}catch{return false;}}
// Native app: Face ID goes through iOS (LAContext) via the native bridge — independent
// of the web passkey (pfk). So it's "available" whenever native, or when a passkey exists.
function faceAvail(){return (typeof IS_NATIVE!=='undefined'&&IS_NATIVE)||(!_isDesktopMac()&&faceIDOn());}
function doFaceUnlock(){
  if(typeof IS_NATIVE!=='undefined'&&IS_NATIVE){try{window.webkit.messageHandlers.wl.postMessage({type:'faceid'});}catch(e){}return;}
  tryUnlockFaceID();
}
window.wlFaceMsg=function(m){try{var e=document.getElementById('lockErr');if(e)e.textContent=m||'';}catch(e){}};
// STABLE user id. With a random one, every re-enable filed a separate "account"
// and iOS stacked up duplicate passkeys, forcing a picker before it would scan.
// Same rp + same user.id + resident key ⇒ re-registering REPLACES the old one.
const PK_USER=new TextEncoder().encode('watchlist-owner');
async function passkeyCreate(){
  const c=await navigator.credentials.create({publicKey:{
    challenge:crypto.getRandomValues(new Uint8Array(32)),
    rp:{name:'WatchList',id:location.hostname},
    user:{id:PK_USER,name:'WatchList',displayName:'WatchList'},
    pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
    authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'required',userVerification:'required'},
    extensions:{prf:{}},timeout:60000,
  }});
  if(!c)throw new Error('cancelled');
  return c;
}
// Naming the credential (allowCredentials + transports:internal) lets iOS skip
// the "which passkey?" sheet and go straight to the Face ID scan. The id isn't
// secret; it rides inside the pfk wrap, so it syncs with the rest.
async function passkeySecret(credId){
  const pk={
    challenge:crypto.getRandomValues(new Uint8Array(32)),
    rpId:location.hostname,userVerification:'required',
    extensions:{prf:{eval:{first:PRF_SALT}}},timeout:60000,
  };
  if(credId)pk.allowCredentials=[{type:'public-key',id:_unb64(credId),transports:['internal']}];
  const a=await navigator.credentials.get({publicKey:pk});
  if(!a)throw new Error('cancelled');
  const r=a.getClientExtensionResults&&a.getClientExtensionResults();
  const first=r&&r.prf&&r.prf.results&&r.prf.results.first;
  if(!first)throw new Error('no-prf');
  return _b64(first);
}
// ─── SIGN IN ON ANOTHER DEVICE (passkey) ────────────────────────────────────
// The list already follows whoever holds the cloud key; the trouble is getting
// the key onto a new device. A passkey does that: it syncs through iCloud
// Keychain or Google Password Manager, and its PRF output is the same secret on
// every device that has it. From that secret come a lookup id and an encryption
// key; the worker holds only the cloud key, encrypted, under that id.
// Web only. The iOS app keeps its own identity in the Keychain.
const PKS_SALT=new TextEncoder().encode('watchlist-signin-v1');
const PKS_USER=new TextEncoder().encode('watchlist-signin');
const PKS_STORE='sync_pk';   // a sync_ key, so it is never itself synced
function pkSyncPossible(){return !(typeof IS_NATIVE!=='undefined'&&IS_NATIVE)&&passkeyAPI()&&!!(window.crypto&&crypto.subtle)&&!!SYNC_URL;}
function pkSyncMine(){try{return JSON.parse(localStorage.getItem(PKS_STORE)||'null');}catch(e){return null;}}
async function pksHash(label,secret){
  const l=new TextEncoder().encode(label), all=new Uint8Array(l.length+secret.length);
  all.set(l); all.set(secret,l.length);
  return new Uint8Array(await crypto.subtle.digest('SHA-256',all));
}
async function pksDerive(secret){
  const s=new Uint8Array(secret);
  const id=[...await pksHash('wl-signin-id',s)].map(b=>b.toString(16).padStart(2,'0')).join('');
  return {id,k:_b64(await pksHash('wl-signin-key',s))};
}
async function pksKey(k){return crypto.subtle.importKey('raw',_unb64(k),'AES-GCM',false,['encrypt','decrypt']);}
async function pksSeal(k,code){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},await pksKey(k),new TextEncoder().encode(code));
  return _b64(iv)+'.'+_b64(new Uint8Array(ct));
}
async function pksOpen(k,blob){
  const [iv,ct]=String(blob).split('.');
  const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:_unb64(iv)},await pksKey(k),_unb64(ct));
  return new TextDecoder().decode(pt);
}
async function pksPost(body){
  const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  let j=null; try{j=await r.json();}catch(e){}
  return {status:r.status,j};
}
function pksPrfOf(cred){const r=cred&&cred.getClientExtensionResults&&cred.getClientExtensionResults();return r&&r.prf&&r.prf.results&&r.prf.results.first;}
// No allowCredentials when signing in: a new device has nothing to name, and the
// phone offers whichever WatchList passkey it holds (or another phone's, by QR).
async function pksAsk(credId){
  const pk={challenge:crypto.getRandomValues(new Uint8Array(32)),rpId:location.hostname,userVerification:'required',
    extensions:{prf:{eval:{first:PKS_SALT}}},timeout:120000};
  if(credId)pk.allowCredentials=[{type:'public-key',id:credId}];
  const a=await navigator.credentials.get({publicKey:pk});
  if(!a)throw new Error('cancelled');
  const first=pksPrfOf(a); if(!first)throw new Error('no-prf');
  return first;
}
function pksWhy(e){
  const m=String((e&&(e.name+' '+e.message))||'');
  if(/no-prf/.test(m))return 'This phone or browser is too old for passkey sign-in. Use your cloud key instead';
  if(/NotAllowed|Abort|cancelled/i.test(m))return 'Cancelled';
  return 'That did not work. Use your cloud key instead';
}
async function pkSyncSetUp(){
  const code=syncCode();
  if(!pkSyncPossible()||!code){toast('Turn on cloud backup first');return;}
  try{
    const cred=await navigator.credentials.create({publicKey:{
      challenge:crypto.getRandomValues(new Uint8Array(32)),
      rp:{name:'WatchList',id:location.hostname},
      user:{id:PKS_USER,name:'WatchList sign-in',displayName:'WatchList sign-in'},
      pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
      authenticatorSelection:{residentKey:'required',userVerification:'required'},
      extensions:{prf:{eval:{first:PKS_SALT}}},timeout:120000,
    }});
    if(!cred)throw new Error('cancelled');
    const secret=pksPrfOf(cred)||await pksAsk(cred.rawId);   // not every browser answers PRF while creating
    const {id,k}=await pksDerive(secret);
    const res=await pksPost({op:'pk_put',id,blob:await pksSeal(k,code)});
    if(!res.j||!res.j.ok){toast('Could not reach the cloud. Try again');return;}
    localStorage.setItem(PKS_STORE,JSON.stringify({id,k,code}));
    toast('Done. On another device, tap Sign in with passkey');
    renderSyncUI();
  }catch(e){toast(pksWhy(e));}
}
// The cloud key can change (a merge, a restore). Keep the passkey pointing at the current one.
async function pkSyncRefresh(){
  try{
    const m=pkSyncMine(), code=syncCode();
    if(!pkSyncPossible()||!m||!m.id||!m.k||!code||m.code===code)return;
    const res=await pksPost({op:'pk_put',id:m.id,blob:await pksSeal(m.k,code)});
    if(res.j&&res.j.ok)localStorage.setItem(PKS_STORE,JSON.stringify({id:m.id,k:m.k,code}));
  }catch(e){}
}
async function pkSyncForget(){
  const m=pkSyncMine(); if(!m)return;
  try{localStorage.removeItem(PKS_STORE);}catch(e){}
  try{await pksPost({op:'pk_del',id:m.id});}catch(e){}
}
async function pkSignIn(){
  if(!pkSyncPossible())return;
  if(appLocked){toast('Unlock the list first');return;}
  const gate=document.getElementById('joinScreen'), atGate=!!(gate&&gate.classList.contains('on'));
  const say=t=>{const er=atGate&&document.getElementById('joinErr'); if(er)er.textContent=t; else toast(t);};
  try{
    const {id,k}=await pksDerive(await pksAsk());
    const res=await pksPost({op:'pk_get',id});
    if(res.status===404){say('No list is saved under that passkey. Pick "WatchList sign-in", or set it up on a device that has your list');return;}
    if(!res.j||!res.j.blob){say('Could not reach the cloud. Try again');return;}
    const code=await pksOpen(k,res.j.blob);
    if(!/^[A-Z0-9]{10,64}$/.test(code)){say('That did not work. Use your cloud key instead');return;}
    localStorage.setItem(PKS_STORE,JSON.stringify({id,k,code}));
    if(atGate){const i=document.getElementById('joinSyncIn'); if(i)i.value=code; await keyUnlock(); return;}
    if(code===syncCode()){toast('This device already has that list');renderSyncUI();return;}
    await joinListByCode(code,false);      // merges, so nothing already here is lost
  }catch(e){say(pksWhy(e));}
}
async function enableFaceID(){
  if(!cryptoKey||!envWraps){toast('Set a password first');return;}
  try{
    const cred=await passkeyCreate();
    const id=cred.rawId?_b64(cred.rawId):'';
    const secret=await passkeySecret(id);        // PRF results aren't guaranteed at create time — read them here
    // stash the credential id inside the wrap: unwrapMaster only reads salt/iv/ct,
    // so it rides along for free and lets unlock skip the passkey picker
    envWraps={pw:envWraps.pw,rec:envWraps.rec,pfk:{...await wrapMaster(cryptoKey,secret),id}};
    await writeLocal();schedulePush();
    toast(bioName()+' unlock is on');renderLockUI();
  }catch(e){
    const m=e&&e.message;
    toast(m==='no-prf'?('This device can’t use '+bioName()+' to unlock yet'):(bioName()+' setup cancelled'));
  }
}
async function disableFaceID(){
  if(!envWraps)return;
  envWraps={pw:envWraps.pw,rec:envWraps.rec};
  await writeLocal();schedulePush();
  toast(bioName()+' unlock removed');renderLockUI();
}
// auto=true → fired automatically on open: fail silently, the buttons are right there
async function tryUnlockFaceID(auto){
  const err=document.getElementById('lockErr');if(err&&!auto)err.textContent='';
  try{
    const env=await lockedEnvelope();
    if(!(env&&env.v===2&&env.pfk))throw new Error('none');
    const secret=await passkeySecret(env.pfk.id);
    cryptoKey=await unwrapMaster(env.pfk,secret);   // throws unless Face ID produced the right secret
    envWraps={pw:env.pw,rec:env.rec,pfk:env.pfk};
    anime=migrate(JSON.parse(await decList(env,cryptoKey)));
    finishUnlock();
  }catch(e){
    if(auto)return;   // Safari may refuse an un-prompted get(), or you dismissed it — say nothing
    if(err)err.textContent=(e&&e.message==='cancelled')?'':(bioName()+' didn’t work — use your password');
  }
}
function renderLockUI(){
  const box=document.getElementById('lockBox');if(!box)return;
  if(encEnabled()){
    box.innerHTML=`<div class="dt-label">${icon('lock')} Password · ON</div>
      <p class="ai-desc">Your list is encrypted — unreadable without your password, on this device <b>and</b> in the cloud. If you ever forget the password, your <b>recovery key</b> is the only way back in.</p>
      <div style="display:flex;gap:8px;margin-top:8px;">
        <input class="ai-prompt-in" id="newPwIn" type="password" placeholder="New password (to change)" autocomplete="new-password">
        <button class="ai-run-btn" onclick="changeAppPassword()">Change</button>
      </div>
      <div style="display:flex;gap:8px;margin-top:8px;">
        <button class="parse-btn" style="margin:0;flex:1" onclick="regenRecovery()">New recovery key</button>
        <button class="imp-all" onclick="removeAppPassword()">Remove</button>
      </div>
      <div id="faceBox"></div>`;
    renderFaceIDUI();
  }else{
    box.innerHTML=`<div class="dt-label">${icon('lock')} Password · OFF</div>
      <p class="ai-desc">Set a password to encrypt your whole list — scrambled on this device and in the cloud, unreadable without the password. You'll get a one-time <b>recovery key</b> to save; it's the only way in if you forget the password. <b>Lose both and the list can't be recovered.</b></p>
      <div style="display:flex;gap:8px;margin-top:8px;">
        <input class="ai-prompt-in" id="newPwIn" type="password" placeholder="Choose a password" autocomplete="new-password">
        <button class="ai-run-btn" onclick="setAppPassword()">Set password</button>
      </div>`;
  }
}
function uid(){return Date.now().toString(36)+Math.random().toString(36).slice(2);}
function touch(a){
  a.upd=Date.now();
  // When you last moved forward in it, which is not the same as when you last
  // edited it: a rating or a rename is not picking a show back up.
  // epN is seeded for every title on render, so the first edit of an old entry
  // is not mistaken for watching it.
  if(a.epN!==undefined&&(a.ep||0)!==a.epN)a.epAt=a.upd;
  a.epN=a.ep||0;
  // Every mutation in the app comes through here, which makes it the one place
  // that sees a show start or finish however it happened — the card's +1, the
  // stepper, a bulk status change, the player's auto-mark. For anything a friend
  // didn't recommend this is a single property check and out.
  try{ if(a&&Array.isArray(a.recFrom)&&a.recFrom.length)recStageCheck(a); }catch(e){}
}
function recStageCheck(a){
  // Dropping it is news too — arguably the most useful kind, since it is the one
  // that tells them not to ask how you're getting on with it.
  if(a.status==='dropped'){tellRec(a,'dropped');return;}
  if(a.status==='finished'){tellRec(a,'finished');return;}
  if(a.status==='watching'||(a.ep||0)>0)tellRec(a,'started');
}

