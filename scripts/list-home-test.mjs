// A LIST TOO BIG FOR THE SMALL STORE. localStorage is full of the list, so a key
// or a setting saved after it would fail without a word and be gone on the next
// launch. The list has to move to IndexedDB, the setting has to land, and both
// have to be there after a reopen.
//
// run: node scripts/list-home-test.mjs
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
const PORT=8993,DBG=9539;
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if(!existsSync(CHS)){console.log('  skipped: no chrome-headless-shell at '+CHS);process.exit(0);}
const PROFILE=`${process.env.TMPDIR||'/tmp'}/wl-listhome`;
const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
const ch=spawn(CHS,['--remote-debugging-port='+DBG,`--user-data-dir=${PROFILE}`,'--mute-audio','about:blank'],{stdio:'ignore'});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let tabs=null;
for(let i=0;i<240;i++){ await wait(250);
  try{ tabs=await (await fetch('http://127.0.0.1:'+DBG+'/json/list')).json(); if(tabs&&tabs.length)break; }catch(e){ tabs=null; } }
const _bail=why=>{console.log(why);try{srv.kill();}catch(e){}try{ch.kill();}catch(e){}process.exit(1);};
if(!tabs||!tabs.length)_bail('could not reach the test browser');
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
await new Promise((r,j)=>{const k=setTimeout(()=>j(new Error('no connection')),20000);
  ws.onopen=()=>{clearTimeout(k);r();};ws.onerror=()=>{clearTimeout(k);j(new Error('refused'));};});
let id=0;const w={};
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&w[m.id])w[m.id](m);};
const cmd=(m,p={},ms=45000)=>new Promise(r=>{const i=++id;const k=setTimeout(()=>_bail('the browser never answered '+m),ms);
  w[i]=v=>{clearTimeout(k);r(v);};ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await cmd('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});
  if(r.result?.exceptionDetails)return 'THREW: '+(r.result.exceptionDetails.exception?.description||'').split('\n')[0];
  return r.result?.result?.value;};
let pass=0,fail=0;
const t=(name,got,want)=>{const g=JSON.stringify(got),e=JSON.stringify(want);
  if(g===e){pass++;console.log('ok    '+name.padEnd(64)+g);}
  else{fail++;console.log('FAIL  '+name+'  '+g+'  (want '+e+')');}};
const until=async(expr,tries=120)=>{for(let i=0;i<tries;i++){if((await ev(expr))===true)return true;await wait(100);}return false;};
const boot=async()=>{ for(let i=0;i<120;i++){ await wait(250); if((await ev(`typeof listInIDB==='function'&&typeof restoreFromIDB==='function'&&typeof render==='function'&&document.readyState==='complete'`))===true)break; } };

await cmd('Page.enable');await cmd('Runtime.enable');
await cmd('Storage.clearDataForOrigin',{origin:'http://localhost:'+PORT,storageTypes:'all'});
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`
  try{localStorage.setItem('seen_tut','1');}catch(e){}
  window.fetch=()=>Promise.reject(new Error('offline'));`});
await cmd('Page.navigate',{url:'http://localhost:'+PORT+'/index.html?cb='+Math.random()});
await boot();

// 1) a real list, then the small store filled to the brim by something that is not disposable
await ev(`anime=[1,2,3,4,5,6].map(i=>({id:'s'+i,title:'Show '+i,status:'watching',kind:'watch',ep:i,epTotal:24}));listUntrusted=false;save();1`);
await until(`(()=>{try{return JSON.parse(localStorage.getItem('animelist_v4')).length===6;}catch(e){return false;}})()`);
t('the list starts in the small store', await ev(`listInIDB()`), false);
// the list itself is what is big: pad its stored copy until nothing else fits
t('the small store is filled', await ev(`(()=>{
  const raw=Storage.prototype.setItem; let pad='x'.repeat(1<<20), n=0;
  const base=localStorage.getItem('animelist_v4');
  localStorage.removeItem('animelist_v4_bak');
  // a second big key the app does not know how to drop, standing in for a heavy list
  let big='';
  for(;;){ try{ localStorage.setItem('animelist_v4_corrupt', big+pad); big+=pad; n++; }catch(e){ if(pad.length<64)break; pad=pad.slice(0,pad.length>>1); } }
  let full=false; try{ localStorage.setItem('zz_probe','y'.repeat(4096)); localStorage.removeItem('zz_probe'); }catch(e){ full=true; }
  return full;
})()`), true);

// 2) a key saved now must not vanish
const threw=await ev(`(()=>{try{localStorage.setItem('wl_test_admin_key','K'.repeat(4096));return false;}catch(e){return true;}})()`);
t('the first try is refused, as before', threw, true);
t('so the list moves out', await until(`listInIDB()===true`), true);
t('and the key is written once it has', await until(`(localStorage.getItem('wl_test_admin_key')||'').length===4096`), true);
t('the old copy is gone from the small store', await ev(`localStorage.getItem('animelist_v4')===null&&localStorage.getItem('animelist_v4_corrupt')===null`), true);
t('the list is in the large store', await ev(`idbGet(IDB_LIST_KEY).then(r=>JSON.parse(r).length)`), 6);
t('a later setting saves first time', await ev(`(()=>{try{localStorage.setItem('wl_test_setting','on');return localStorage.getItem('wl_test_setting');}catch(e){return 'threw';}})()`), 'on');

// 3) an edit goes to the large store
await ev(`anime.push({id:'s7',title:'Show 7',status:'planned',kind:'watch',ep:0,epTotal:12});save();1`);
t('an edit is saved there', await until(`idbGet(IDB_LIST_KEY).then(r=>JSON.parse(r).length===7)`), true);
t('and not back in the small store', await ev(`localStorage.getItem('animelist_v4')`), null);

// 4) reopen: list, key and setting are all there, with no rescue toast
await cmd('Page.reload',{});
await boot();
t('after a reopen the list is back', await until(`!listUntrusted&&realList().length===7`), true);
t('the key is still there', await ev(`(localStorage.getItem('wl_test_admin_key')||'').length`), 4096);
t('the setting is still there', await ev(`localStorage.getItem('wl_test_setting')`), 'on');
t('it is not treated as an empty phone', await ev(`_BOOT.empty`), false);
t('nor as a first run', await ev(`hasStoredList()`), true);
t('nothing is announced as a recovery', await ev(`!/Restored|Recovered/.test((document.querySelector('#toast')||{}).textContent||'')`), true);
t('the diagnostic says where the list is', await until(`/list in the large store/.test(wipeLine())`), true);

// 5) an edit after the reopen still lands, and survives another reopen
await ev(`anime=anime.filter(a=>a.id!=='s1');save();1`);
await until(`idbGet(IDB_LIST_KEY).then(r=>JSON.parse(r).length===6)`);
await cmd('Page.reload',{});
await boot();
t('a second reopen has the edit', await until(`!listUntrusted&&realList().length===6&&!realList().some(a=>a.id==='s1')`), true);

console.log(`\n${pass} passed, ${fail} failed`);
try{ws.close();}catch(e){}try{srv.kill();}catch(e){}try{ch.kill();}catch(e){}
process.exit(fail?1:0);
