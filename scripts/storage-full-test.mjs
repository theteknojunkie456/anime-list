// WHAT HAPPENS WHEN THE FIVE MEGABYTES RUN OUT.
//
// He sent a photograph of his own phone: a toast reading "Storage full — remove
// an uploaded cover to free ...", clipped mid-sentence, over a list of 283
// titles. Two things were wrong behind it.
//
// The advice was wrong. Uploaded covers live in IndexedDB — that is what the
// whole offload exists for — so removing one frees nothing in localStorage.
// What actually filled it was `wl_prepush_backup`: a restore point written
// before every merge, pull and push, which two of its three writers built with
// JSON.stringify(anime) — the HYDRATED list, with every offloaded cover pulled
// back out of IndexedDB and inlined as base64. A copy nothing reads was eating
// the budget the list itself needed.
//
// And the escalation never dropped it. A save that will not fit already sheds
// caches and then the list's spare copy, but it left the one thing in the store
// that no code anywhere can restore from.
//
// So this test fills localStorage for real, in a real browser, and asks the two
// questions that matter: does the list still save, and was the thing that got
// dropped the dead weight rather than his data.
//   run: node scripts/storage-full-test.mjs
import {spawn} from 'node:child_process';
const PORT=9057,DBG=9597;
// chrome-headless-shell, not his Chrome: --headless=new on the real browser
// takes over the one he is sitting in front of.
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
// A FRESH PROFILE EVERY RUN. The fillers this test writes are the whole point of
// it, and they persist in the browser profile -- so the second run started in a
// store that was already full, the seeded library could not be written, the app
// booted with two titles instead of two hundred, and every number after that was
// measured in somebody else's mess.
import {rmSync, existsSync} from 'node:fs';
const PROFILE=`${(process.env.TMPDIR||'/tmp')}/wl-storagefull-${Date.now()}`;
try{rmSync(PROFILE,{recursive:true,force:true});}catch(e){}
// On a machine without that binary this is a skip, not a failure: it is a browser
// test, and a browser test with no browser has not found anything wrong.
if(!existsSync(CHS)){console.log('  skipped: no chrome-headless-shell at '+CHS);process.exit(0);}
const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
const ch=spawn(CHS,['--remote-debugging-port='+DBG,`--user-data-dir=${PROFILE}`,
  '--remote-allow-origins=*','--mute-audio','--no-first-run','about:blank'],{stdio:'ignore'});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let tabs=null;
for(let _i=0;_i<240;_i++){ await wait(250);
  try{ tabs=await (await fetch('http://127.0.0.1:'+DBG+'/json/list')).json(); if(tabs&&tabs.length)break; }catch(e){ tabs=null; } }
if(!tabs||!tabs.length){ console.log('could not reach the test browser after 60s');
  try{srv&&srv.kill();}catch(e){} try{ch&&ch.kill();}catch(e){} process.exit(1); }
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
await new Promise((r,j)=>{const k=setTimeout(()=>j(new Error('the test browser never accepted a connection')),20000);
  ws.onopen=()=>{clearTimeout(k);r();};ws.onerror=()=>{clearTimeout(k);j(new Error('refused'));};});
let id=0;const w={};
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&w[m.id])w[m.id](m);};
const done=(code)=>{try{srv&&srv.kill();}catch(e){}try{ch&&ch.kill();}catch(e){}
  try{rmSync(PROFILE,{recursive:true,force:true});}catch(e){}process.exit(code);};
const _bail=(why)=>{console.log(why);done(1);};
const cmd=(m,p={})=>new Promise(r=>{const i=++id;
  const k=setTimeout(()=>{if(w[i]){delete w[i];_bail('the test browser stopped answering ('+m+')');}},45000);
  w[i]=v=>{clearTimeout(k);r(v);};ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await cmd('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});
  if(r.result?.exceptionDetails)return{__err:(r.result.exceptionDetails.exception?.description||'').split('\n')[0]};
  return r.result?.result?.value;};
// Wait for the thing itself, never for a number of milliseconds. My first draft
// slept 1.5 s for a recovery that is asynchronous and reported a failure that was
// only a stopwatch -- which is the exact mistake CONVENTIONS bans and
// sleep-budget-test counts.
const until=async(what,expr,ms=20000)=>{const t0=Date.now();
  for(;;){ if(await ev(expr))return true;
    if(Date.now()-t0>ms){console.log('    (gave up waiting for '+what+')');return false;}
    await wait(200); } };
await cmd('Page.enable');await cmd('Runtime.enable');

// A library the size of his, because the bug is a size bug: with two titles the
// restore point is a few hundred bytes, dropping it frees nothing worth having,
// and the test proves nothing. (It passed twice that way before I noticed.)
const MINE=[{id:'m1',kind:'watch',status:'watching',title:'Blue Box',aniId:171018,ep:9,epTotal:12,upd:2000}];
for(let i=2;i<=200;i++)MINE.push({id:'m'+i,kind:'watch',status:'plan',title:'Title '+i,aniId:1000+i,ep:0,epTotal:12,upd:2000,
  note:'a line of his own about this one, kept with the title '.repeat(3)});
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`
// The fillers below stand in for a store that is ALREADY full. The app now
// notices a refused write and makes room for it, so they use the browser's own
// setter, taken before the app has loaded.
window.__rawSet=Storage.prototype.setItem;
localStorage.setItem('animelist_v4',${JSON.stringify(JSON.stringify(MINE))});
localStorage.setItem('tut_seen_animelist_v4','1');
localStorage.setItem('seen_release','2026-11-01.64');
window.fetch=function(){return new Promise(()=>{});};`});
await cmd('Page.navigate',{url:`http://localhost:${PORT}/index.html?cb=`+Math.random()});
if(!await until('the app to finish booting',`typeof anime!=='undefined'&&anime.length>0&&typeof save==='function'&&typeof preSyncBackup==='function'`))
  _bail('the app never booted');

console.log('    (seeded '+MINE.length+' titles; the app booted with '+(await ev(`anime.length`))+
  ', stored '+(await ev(`(localStorage.getItem('animelist_v4')||'').length`))+' bytes)');
let pass=0,fail=0;
const t=(n,g,e)=>{const ok=JSON.stringify(g)===JSON.stringify(e);ok?pass++:fail++;
  console.log((ok?'ok  ':'FAIL')+'  '+n+'  -> '+JSON.stringify(g)+(ok?'':' (want '+JSON.stringify(e)+')'));};

// FIRST: a cover does not wait for a disaster to leave localStorage. He was still
// getting "Storage full" after the dead restore point was fixed, because offloading
// only ever ran as emergency repair -- so a library with uploaded covers sat at the
// edge of the quota permanently. An ordinary save must move them on its own.
await ev(`(async()=>{ const a=anime[1]; a.img='data:image/png;base64,'+'B'.repeat(150000); save(); })()`);
await until('the ordinary save to put the cover in IndexedDB', `!!anime[1].imgKey`);
t('an ordinary save moves a cover out of localStorage by itself',
  await ev(`!!anime[1].imgKey && (localStorage.getItem('animelist_v4')||'').indexOf('data:')<0`), true);

// A cover he chose himself, offloaded the way the app offloads it.
await ev(`(async()=>{const a=anime[0];a.img='data:image/png;base64,'+'A'.repeat(200000);await offloadImages();writeLocal();})()`);
await until('the cover to reach IndexedDB',`!!anime[0].imgKey&&(localStorage.getItem('animelist_v4')||'').indexOf('data:')<0`);
t('the cover is in IndexedDB, not in the list',
  await ev(`!!anime[0].imgKey && (localStorage.getItem('animelist_v4')||'').indexOf('data:')<0`), true);

// The restore point, written the way a merge or a pull writes one.
console.log('    (preSyncBackup said '+(await ev(`preSyncBackup()`))+')'); await wait(300);
t('the restore point carries no inlined artwork',
  await ev(`(localStorage.getItem('wl_prepush_backup')||'').indexOf('data:')<0`), true);
const rpLen=await ev(`(localStorage.getItem('wl_prepush_backup')||'').length`);
const listLen=await ev(`(localStorage.getItem('animelist_v4')||'').length`);
console.log(`    (the restore point is ${rpLen} bytes against a ${listLen}-byte list)`);
t('and it is the list, not a second copy of the pictures', rpLen>listLen*0.5 && rpLen<listLen*3, true);

// And the path that actually went wrong: a merge writes its own restore point.
// This is the one that used to call JSON.stringify(anime) -- the list with the
// cover hydrated back into it -- so with a 200 KB cover in memory the restore
// point came out 200 KB heavier than the list it was protecting.
await ev(`localStorage.removeItem('wl_prepush_backup'); mergeFinish([]);`); await wait(400);
const mergeRp=await ev(`(localStorage.getItem('wl_prepush_backup')||'').length`);
t('a merge writes the lean list, not the hydrated one',
  await ev(`(localStorage.getItem('wl_prepush_backup')||'').indexOf('data:')<0`), true);
console.log(`    (the merge's restore point is ${mergeRp} bytes; the cover alone is 200 KB)`);
t('and it is nowhere near the size of the artwork', mergeRp<200000, true);

// Now fill the store, for real, until the browser refuses — then change the
// list, which is the moment his phone was in when it said "Storage full".
// Filled to the brim, not merely to the last big block: stopping when a 100 KB
// write fails leaves ~100 KB free, which a two-title list fits into happily, and
// then nothing is being tested at all. (It passed that way first time round.)
const filled=await ev(`(()=>{let n=0; const _raw=(k,v)=>window.__rawSet.call(localStorage,k,v);
  for(const sz of [100000,10000,1000,100]){const blob='x'.repeat(sz);
    try{for(let k=0;k<3000;k++){_raw('wl_fill_'+sz+'_'+k,blob);n++;}}catch(e){}}
  let headroom=0; try{_raw('wl_fill_probe','x'.repeat(2000));headroom=2000;localStorage.removeItem('wl_fill_probe');}catch(e){}
  return {n,headroom};})()`);
t('the store is genuinely full', !!filled && filled.n>0 && filled.headroom===0, true);
// And a change that needs MORE room than the value it replaces. Ticking an
// episode from 9 to 10 does not: the string is the same length, so the browser
// writes it in place and a full store never notices. His phone was failing on
// saves that grow — a note typed, a title added, a cover chosen.
await ev(`anime[0].ep=10;anime[0].note='x'.repeat(6000);save();`);
// The recovery is asynchronous -- offloadImages() is awaited before anything is
// dropped -- so give it room. A second and a half caught it mid-escalation and
// reported a failure that was only a stopwatch.
await until('the list to save through the recovery',`JSON.parse(localStorage.getItem('animelist_v4')||'[]').find(a=>a.id==='m1')?.ep===10`);
console.log('    (save attempts that failed: '+(await ev(`_saveFails`))+')');

t('his list still saved', await ev(`JSON.parse(localStorage.getItem('animelist_v4')||'[]').find(a=>a.id==='m1')?.ep`), 10);
t('the dead restore point is what got dropped', await ev(`localStorage.getItem('wl_prepush_backup')===null`), true);
t('the cover survived in IndexedDB', await ev(`idbGet(anime[0].imgKey).then(v=>!!v&&v.length>1000)`), true);

// ── AND THE SECOND COPY, WHICH IS THE ONE HE WAS ACTUALLY HITTING ───────────
// 2026-12-07, his phone, 283 titles: "Storage full -- your list isn't saving",
// with the restore point already gone and the pictures already in IndexedDB. Every
// successful write was storing the whole list TWICE in the same five megabytes --
// once as the list, once as its spare copy -- so a library only has to pass about
// half the cap for its own backup to be what stops it saving. The escalation could
// never fix that, because the step that drops the spare copy writes it again on
// the next line.
console.log('\n  a list too big to keep two copies of:');
await ev(`(()=>{for(let i=0;i<300;i++)localStorage.removeItem('wl_fill_100000_'+i);return 1;})()`);
t('a small list still keeps its spare copy, because it costs nothing',
  await ev(`(()=>{anime=[{id:'s1',title:'Small',kind:'watch',status:'watching',ep:1,epTotal:12,upd:1}];
     writeLocal(); return localStorage.getItem('animelist_v4_bak')!==null;})()`), true);
const big=await ev(`(()=>{anime=[];
  for(let i=0;i<400;i++)anime.push({id:'b'+i,title:'Title '+i,kind:'watch',status:'watching',
    ep:3,epTotal:24,upd:1,notes:'n'.repeat(3200)});
  writeLocal();
  return JSON.stringify({bak:localStorage.getItem('animelist_v4_bak')===null,
    list:(localStorage.getItem('animelist_v4')||'').length});})()`);
const bigO=JSON.parse(String(big));
console.log('    (the list alone is '+bigO.list+' bytes)');
t('the spare copy is not kept beside it in the same five megabytes', bigO.bak, true);
t('and the list itself saved', bigO.list>1200000, true);

// The other half of that trade: the IndexedDB mirror was written on every save
// and read by nothing, so dropping the localStorage spare would have left a big
// list with no spare at all.
await ev(`flushMirror();`);
await until('the mirror to be written',`idbGet('__list__').then(v=>!!v&&v.length>1000)`);
t('the mirror holds the list, and now something reads it',
  await ev(`(async()=>{
     localStorage.removeItem('animelist_v4'); localStorage.removeItem('animelist_v4_bak');
     anime=[];
     const ok=await recoverFromMirror();
     return ok && anime.length===400;})()`), true);
t('and recovering it writes it back where it belongs',
  await ev(`(localStorage.getItem('animelist_v4')||'').length>1200000`), true);

console.log('\n  and it can say what is using the space:');
const rep=await ev(`JSON.stringify((()=>{const r=storageReport();
  return {titles:r.titles,top:r.rows[0]&&r.rows[0].k,heavy:r.heavy[0]&&r.heavy[0].worst};})())`);
console.log('    '+rep);
const repO=JSON.parse(String(rep));
t('it names the biggest thing in the store', repO.top, 'animelist_v4');
t('and which field of the heaviest title is doing it', repO.heavy, 'notes');

// THE REPORT HAS TO WEIGH WHAT IS STORED. He opened it on his phone and the
// heaviest title read 12.1 MB inside a 4.0 MB store -- a number that cannot be
// true. It was measuring the HYDRATED list, where every offloaded cover has been
// pulled back out of IndexedDB and is sitting in the object as base64, so it
// blamed a field that was not costing anything in the quota.
console.log('\n  it weighs what is stored, not what is in memory:');
const hyd=await ev(`(async()=>{
  anime=[{id:'h1',title:'Hydrated',kind:'watch',status:'watching',ep:1,epTotal:12,upd:1,
          img:'data:image/png;base64,'+'A'.repeat(400000),notes:'n'.repeat(500)}];
  await offloadImages();           // the cover moves to IndexedDB, the key is kept
  writeLocal();
  const r=storageReport();
  return JSON.stringify({inMemory:JSON.stringify(anime[0]).length,
    reported:r.heavy[0]&&r.heavy[0].n, worst:r.heavy[0]&&r.heavy[0].worst});})()`);
const hydO=JSON.parse(String(hyd));
console.log('    (in memory '+hydO.inMemory+' bytes, stored '+hydO.reported+')');
t('an offloaded cover is not counted against its title', hydO.reported<5000, true);
t('and the field it blames is one that is actually stored', hydO.worst, 'notes');


// ── THE BIGGEST THING IN THE LIST IS NOT A PICTURE ──────────────────────────
// Measured on a library his size: 283 KB of a 403 KB list was `epUrl`, the
// service's own address for every episode, from twelve long-running shows. More
// than every cover, title and note put together, and it rode to the cloud on
// every push as well. It is pure cache -- AniList hands it back for the asking --
// so it goes where the covers go, and it never travels in a backup.
console.log('\n  the per-episode address maps:');
const bulk=await ev(`(async()=>{
  anime=[];
  for(let i=0;i<12;i++){const eu={};
    for(let e=1;e<=290;e++)eu[e]='https://www.crunchyroll.com/watch/GQWH0M9NX/episode-'+e+'-a-fairly-long-title';
    anime.push({id:'L'+i,title:'Long Show '+i,kind:'watch',status:'watching',ep:5,epTotal:290,upd:1,epUrl:eu});}
  for(let i=0;i<50;i++)anime.push({id:'S'+i,title:'Short '+i,kind:'watch',status:'plan',ep:0,epTotal:12,upd:1,
    epUrl:{1:'https://x.tv/1',2:'https://x.tv/2'}});
  const before=JSON.stringify(_persistList()).length;
  await offloadBulk();
  const after=JSON.stringify(_persistList()).length;
  return JSON.stringify({before,after,
    small:!!anime.find(a=>a.id==='S0').epUrl,          // a 12-episode show is not the problem
    smallKey:!!anime.find(a=>a.id==='S0').epUrlKey,
    bigKey:!!anime.find(a=>a.id==='L0').epUrlKey});})()`);
const b=JSON.parse(String(bulk));
console.log('    (list '+b.before+' -> '+b.after+' bytes)');
t('offloading them shrinks the list by most of its size', b.after<b.before*0.35, true);
t('a long show\u2019s map moves out', b.bigKey, true);
t('a short show\u2019s stays inline, because it costs nothing', b.small&&!b.smallKey, true);
t('and the addresses come back when asked for',
  await ev(`(async()=>{const a=anime.find(x=>x.id==='L0');delete a.epUrl;await hydrateOne(a);
     return !!(a.epUrl&&a.epUrl[7]&&String(a.epUrl[7]).indexOf('episode-7')>0);})()`), true);
t('the housekeeping sweep does not mistake them for junk',
  await ev(`(async()=>{await sweepImages(true);const a=anime.find(x=>x.id==='L0');
     const v=await idbGet(a.epUrlKey); return !!v&&v.length>1000;})()`), true);
t('and none of it is sent to the cloud, because it is cache',
  await ev(`(()=>{const sent=forBackup(realList());
     return !sent.some(a=>a.epUrl||a.epUrlKey);})()`), true);

// ── A PASSWORD MUST NOT COST YOU THE SAVE ───────────────────────────────────
// He was still getting "Storage full" after everything above was fixed, because
// a list with a password set took a different branch entirely: it encrypted
// realList() -- the HYDRATED list, every offloaded cover inlined as base64 and
// every episode map with it -- and on a quota error went straight to the
// warning. No offload, no dropping the restore point, no dropping the spare
// copy; the whole ladder existed only on the plaintext path. Ciphertext is
// base64 on top, about a third larger again, so the branch that could least
// afford the weight was the only one carrying all of it.
console.log('\n  with a password set:');
t('the ciphertext is built from the lean list, not the hydrated one',
  await ev(`(async()=>{
     anime=[{id:'e1',title:'Encrypted',kind:'watch',status:'watching',ep:1,epTotal:12,upd:1,
             img:'data:image/png;base64,'+'A'.repeat(300000),
             epUrl:(()=>{const o={};for(let i=1;i<=250;i++)o[i]='https://x.tv/watch/abcdefgh/episode-'+i;return o;})()}];
     await offloadImages(); await offloadBulk();
     const hydrated=JSON.stringify(realList()).length;
     const lean=JSON.stringify(_persistList()).length;
     return hydrated>300000 && lean<4000;})()`), true);
const encFull=await ev(`(async()=>{
  // a real key and wraps, so the encrypted branch is genuinely taken
  cryptoKey=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
  envWraps={pw:'x',rec:'y',pfk:'z'};
  localStorage.removeItem('animelist_v4'); localStorage.removeItem('animelist_v4_bak');
  // the dead restore point, and then the store packed out around it
  localStorage.setItem('wl_prepush_backup','p'.repeat(300000));
  const _raw=(k,v)=>window.__rawSet.call(localStorage,k,v);
  let n=0; for(const sz of [100000,10000,1000,100]){const blob='y'.repeat(sz);
    try{for(let k=0;k<3000;k++){_raw('wl_pad_'+sz+'_'+k,blob);n++;}}catch(e){}}
  let headroom=0; try{_raw('wl_probe','y'.repeat(2000));headroom=1;localStorage.removeItem('wl_probe');}catch(e){}
  _saveFails=0; _saveWarnAt=0;
  await writeLocal();
  await new Promise(r=>setTimeout(r,400));
  const raw=localStorage.getItem('animelist_v4')||'';
  let enc=false; try{enc=!!JSON.parse(raw).enc;}catch(e){}
  return JSON.stringify({headroom,enc,dropped:localStorage.getItem('wl_prepush_backup')===null,fails:_saveFails});})()`);
const ef=JSON.parse(String(encFull));
console.log('    (store had no headroom: '+(ef.headroom===0)+', save failures: '+ef.fails+')');
t('it still saves with the store packed out', ef.enc, true);
t('and it sheds the dead restore point to do it, like the plaintext path',
  ef.dropped, true);
await ev(`cryptoKey=null; envWraps=null;`);

// ── THE STORE WITH ROOM, WHEN THERE IS NONE ─────────────────────────────────
// After every step above, his phone still said "Storage full — your list isn't
// saving". It was telling the truth: once the ladder was exhausted the list was
// in memory and nowhere else. The IndexedDB mirror -- hundreds of megabytes,
// built for exactly this -- was only ever written by backupLocal(), which runs
// only AFTER the localStorage write has succeeded. The one store with room was
// unused precisely when there was no room.
console.log('\n  when nothing will fit at all:');
const ditch=await ev(`(async()=>{
  cryptoKey=null; envWraps=null;
  localStorage.clear();
  try{await idbDel('__list__');}catch(e){} try{await idbDel('__list_newer__');}catch(e){}
  _mirrorDirty=null;
  anime=[]; for(let i=0;i<40;i++)anime.push({id:'t'+i,title:'Title number '+i,kind:'watch',status:'watching',ep:i,epTotal:24,upd:i,notes:'n'.repeat(400)});
  // pack it out so even the lean list has nowhere to go, with nothing the
  // ladder is allowed to drop
  const _raw=(k,v)=>window.__rawSet.call(localStorage,k,v);
  for(const sz of [100000,10000,1000,100]){const blob='z'.repeat(sz);
    try{for(let k=0;k<3000;k++)_raw('pad_'+sz+'_'+k,blob);}catch(e){}}
  let headroom=0; try{_raw('probe','z'.repeat(4000));headroom=1;localStorage.removeItem('probe');}catch(e){}
  window.__toasts=[]; window.toast=(m)=>{window.__toasts.push(String(m));};
  _saveFails=0; _saveWarnAt=0; _mirrorWarnAt=0;
  await writeLocal();
  // poll for the mirror rather than sleeping at it: thirty browsers in one suite
  // make every fixed wait optimistic
  const until=async(f,ms)=>{const t0=Date.now();for(;;){try{if(await f())return true;}catch(e){}
    if(Date.now()-t0>ms)return false; await new Promise(r=>setTimeout(r,60));}};
  await until(async()=>{const v=await idbGet('__list__'); try{return JSON.parse(v||'[]').length===40;}catch(e){return false;}},8000);
  const mir=await idbGet('__list__'), dirty=await idbGet('__list_newer__');
  let n=0; try{n=JSON.parse(mir||'[]').length;}catch(e){}
  return JSON.stringify({headroom,saved:(localStorage.getItem('animelist_v4')||'').length,
    mirrored:n, dirty:!!dirty, home:localStorage.getItem('wl_list_home'), toasts:window.__toasts});})()`);
const dt=JSON.parse(String(ditch));
console.log('    (store had no headroom: '+(dt.headroom===0)+', localStorage holds '+dt.saved+' bytes)');
t('the list goes to the store that does have room', dt.mirrored, 40);
t('and it is marked as the newer of the two copies', dt.dirty, true);
t('nobody is told their list is not saving', dt.toasts.some(m=>/isn.t saving/.test(m)), false);
// 2026-12-08: and it STAYS there. The stale copy left behind in localStorage is
// what kept the small store full, so his keys and settings stopped saving.
t('the list has moved there for good, and says so', dt.home, 'idb');
t('no copy of it is left filling the small store', dt.saved, 0);
t('the next launch reads it from there, without calling it a rescue',
  await ev(`(async()=>{ anime=[]; listUntrusted=true; window.__toasts=[];
     await recoverFromMirror();
     return anime.length===40 && !listUntrusted && window.__toasts.length===0;})()`), true);
t('an edit is written there and the small store stays free',
  await ev(`(async()=>{ anime[0].ep=7; await writeLocal();
     const v=JSON.parse(await idbGet('__list__')||'[]');
     return v.length===40 && v[0].ep===7 && localStorage.getItem('animelist_v4')===null;})()`), true);

// And the half that makes it worth anything: the next launch takes it. Before,
// recoverFromMirror() stood down the moment any list had loaded -- so the OLDER
// copy that localStorage still held won, silently, and the work was gone.
console.log('\n  and the next launch picks it up:');
t('a newer mirror beats the stale copy that loaded',
  await ev(`(async()=>{
     localStorage.removeItem('wl_list_home');     // as an earlier build left it: mirror newer, list not yet moved
     anime=[{id:'t0',title:'Title number 0',kind:'watch',status:'watching',ep:0,epTotal:24,upd:0}];
     listUntrusted=false; _mirrorDirty=null;
     window.__toasts=[];
     const got=await recoverFromMirror();
     return got===true && anime.length===40;})()`), true);
const cleared=await ev(`(async()=>{
     // taking the mirror saved it, and with the pads still in the way that save
     // moves the list out again; let it land before putting the old state back
     {const t0=Date.now(); while(localStorage.getItem('wl_list_home')!=='idb'&&Date.now()-t0<6000)await new Promise(r=>setTimeout(r,60)); try{await _writeChain;}catch(e){}}
     for(const k of Object.keys(localStorage))if(/^pad_/.test(k))localStorage.removeItem(k);
     localStorage.removeItem('wl_list_home');
     anime=[{id:'z1',title:'Only this one now',kind:'watch',status:'watching',ep:1,epTotal:12,upd:9}];
     const until=async(f,ms)=>{const t0=Date.now();for(;;){try{if(await f())return true;}catch(e){}
       if(Date.now()-t0>ms)return false; await new Promise(r=>setTimeout(r,60));}};
     // the mark goes AND the mirror catches up, in that window immediately
     // rather than on its debounce. A save still in flight from the step above
     // can move the list out once more, so the old state is put back until it holds.
     for(let i=0;i<8;i++){
       localStorage.removeItem('wl_list_home');
       writeLocal();
       if(await until(async()=>{ if(localStorage.getItem('wl_list_home'))return false; if(await idbGet('__list_newer__'))return false;
         try{return JSON.parse(await idbGet('__list__')||'[]').length===1;}catch(e){return false;} },1500))break;
     }
     const dirty=await idbGet('__list_newer__');
     let mir=-1; try{mir=JSON.parse(await idbGet('__list__')||'[]').length;}catch(e){}
     const saved=(localStorage.getItem('animelist_v4')||'').length;
     _mirrorDirty=null;
     const stood=await recoverFromMirror();
     return JSON.stringify({dirty:!!dirty,mir,saved,stood,n:anime.length});})()`);
const cl=JSON.parse(String(cleared));
console.log('    (mark '+(cl.dirty?'still set':'cleared')+', mirror holds '+cl.mir+', localStorage holds '+cl.saved+' bytes)');
t('and a write that fits clears the mark, so it does not win twice',
  !cl.dirty && cl.stood===false && cl.n===1, true);

console.log('');
console.log(fail?`${fail} failed, ${pass} passed`:`${pass} checks passed`);
done(fail?1:0);
