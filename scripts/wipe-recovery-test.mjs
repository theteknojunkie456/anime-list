// THE LIST LIVES IN INDEXEDDB, AND LAUNCH HAS TO FIND IT.
//
// His phone, 2026-12-08: localStorage filled, the list moved to the IndexedDB
// mirror (778d31a), and two launches later the app opened EMPTY. Two ways that
// happened, both fixed, both locked in here:
//   1. the list is only in IndexedDB (wl_list_home=idb, nothing in localStorage)
//      -> launch must wait for that read and show the titles (2327031)
//   2. the list in IndexedDB is password-locked and localStorage has none
//      -> launch must show the lock screen, never an empty list (7e6ffee)
// The third piece -- a full localStorage keeping keys and settings -- is
// scripts/storage-full-test.mjs, which fills the store for real.
//
// How it seeds: the state is written on the app's ORIGIN before the app ever
// loads (a 404 page on the same server), and the write is awaited. Seeding from
// a script that races the app's own boot proves nothing either way, and the
// database is wl_media / store img, exactly as index.html opens it.
//   run: node scripts/wipe-recovery-test.mjs
import {spawn} from 'node:child_process';
import {rmSync, existsSync} from 'node:fs';
const PORT=9661,DBG=9663;
// chrome-headless-shell, never his real Chrome.
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if(!existsSync(CHS)){console.log('  skipped: no chrome-headless-shell at '+CHS);process.exit(0);}

const wait=ms=>new Promise(r=>setTimeout(r,ms));
let pass=0,fail=0;
const t=(n,ok,why)=>{ok?pass++:fail++;console.log((ok?'ok  ':'FAIL')+'  '+n+(ok?'':' -> '+why));};

// One fresh browser profile per case: the state each case plants must not leak into the next.
async function withBrowser(name,fn){
  const PROFILE=`${process.env.TMPDIR||'/tmp'}/wl-wipe-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
  const ch=spawn(CHS,['--remote-debugging-port='+DBG,`--user-data-dir=${PROFILE}`,'--remote-allow-origins=*',
    '--mute-audio','--no-first-run','about:blank'],{stdio:'ignore'});
  try{
    let tabs=null;
    for(let i=0;i<120;i++){await wait(250);try{tabs=await (await fetch(`http://127.0.0.1:${DBG}/json/list`)).json();if(tabs?.length)break;}catch(e){}}
    const page=tabs?.find(x=>x.type==='page'); if(!page)throw new Error('could not reach the test browser');
    const ws=new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r,j)=>{ws.onopen=r;ws.onerror=()=>j(new Error('devtools refused'));});
    let id=0;const w={};ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&w[m.id]){w[m.id](m);delete w[m.id];}};
    const cmd=(m,p={})=>new Promise(r=>{const i=++id;w[i]=r;ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(w[i]){delete w[i];r({});}},45000);});
    const ev=async x=>{const r=await cmd('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});
      if(r.result?.exceptionDetails)throw new Error((r.result.exceptionDetails.exception?.description||'page error').split('\n')[0]);
      return r.result?.result?.value;};
    const until=async(expr,ms=30000)=>{const t0=Date.now();for(;;){try{if(await ev(expr))return true;}catch(e){}if(Date.now()-t0>ms)return false;await wait(300);}};
    const go=async url=>{await cmd('Page.navigate',{url});await wait(400);};
    await cmd('Page.enable');
    // The app must not reach the network: the cloud would answer with a real list or none.
    await cmd('Page.addScriptToEvaluateOnNewDocument',{source:'if(location.pathname.endsWith("index.html"))window.fetch=()=>new Promise(()=>{});'});
    await fn({ev,until,go});
    try{ws.close();}catch(e){}
  }catch(e){t(name,false,e.message);}
  finally{try{ch.kill();}catch(e){}try{srv.kill();}catch(e){}for(let i=0;i<40&&ch.exitCode===null&&ch.signalCode===null;i++)await wait(50);try{rmSync(PROFILE,{recursive:true,force:true});}catch(e){}}
}

// Writes `value` under `key` in the app's own database, and waits for the write to land.
const seedIDB=(key,value)=>`new Promise((res,rej)=>{const r=indexedDB.open('wl_media',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('img');
  r.onsuccess=()=>{const db=r.result,tx=db.transaction('img','readwrite');tx.objectStore('img').put(${JSON.stringify(value)},${JSON.stringify(key)});
    tx.oncomplete=()=>{db.close();res(true);};tx.onerror=()=>rej(tx.error);};
  r.onerror=()=>rej(r.error);})`;
const ORIGIN=`http://localhost:${PORT}`;
const APP=`${ORIGIN}/index.html?wipe=`;
const LIST=[{id:'i1',title:'In IDB One',kind:'watch',status:'watching',ep:3,epTotal:12},
            {id:'i2',title:'In IDB Two',kind:'watch',status:'plan',ep:0,epTotal:24},
            {id:'i3',title:'In IDB Three',kind:'watch',status:'completed',ep:12,epTotal:12}];

console.log('list-wipe recovery (browser):');

await withBrowser('list only in IndexedDB',async({ev,until,go})=>{
  await go(`${ORIGIN}/__seed__`);                       // same origin, no app code running
  await ev(`localStorage.clear();localStorage.setItem('wl_list_home','idb');true`);
  await ev(seedIDB('__list__',JSON.stringify(LIST)));
  // the seed has to be real, or every check below is about nothing
  const seeded=await ev(`new Promise(res=>{const r=indexedDB.open('wl_media',1);r.onsuccess=()=>{const q=r.result.transaction('img').objectStore('img').get('__list__');q.onsuccess=()=>res(!!q.result);};})`);
  if(!seeded)return t('list only in IndexedDB',false,'seed did not land');
  await go(APP+Math.random());
  const shown=await until(`typeof anime!=='undefined'&&anime.length===3`);
  const titles=shown?await ev(`anime.map(a=>a.title).sort().join('|')`):'';
  t('list only in IndexedDB: all 3 titles load',shown&&titles==='In IDB One|In IDB Three|In IDB Two',
    shown?'wrong titles: '+titles:'list never loaded (anime.length='+(await ev(`typeof anime==='undefined'?'none':anime.length`))+')');
  t('list only in IndexedDB: localStorage still points at IndexedDB',await ev(`localStorage.getItem('wl_list_home')`)==='idb',
    'wl_list_home='+(await ev(`localStorage.getItem('wl_list_home')`)));
});

await withBrowser('locked list only in IndexedDB',async({ev,until,go})=>{
  await go(`${ORIGIN}/__seed__`);
  // A well-formed envelope (enc:1, iv, ct) is all launch looks at to know the list is locked;
  // the ciphertext itself is never opened here.
  const env={v:2,enc:1,iv:'AAAAAAAAAAAAAAAA',ct:'bG9ja2VkIGxpc3QgY2lwaGVydGV4dA==',pw:null,rec:null,pfk:null};
  await ev(`localStorage.clear();localStorage.setItem('wl_list_home','idb');true`);
  await ev(seedIDB('__list__',JSON.stringify(env)));
  await go(APP+Math.random());
  const locked=await until(`typeof appLocked!=='undefined'&&appLocked===true`);
  t('locked list: app knows it is locked',locked,'appLocked never became true');
  const lockShown=await until(`document.getElementById('lockScreen')?.classList.contains('on')`,30000);
  t('locked list: the lock screen is on screen',lockShown,'lock screen never shown');
  t('locked list: no empty list behind it',await ev(`anime.length===0&&!document.querySelector('.card')`)!==false,'titles or cards were rendered while locked');
});

console.log('');
console.log(fail?`${fail} failed, ${pass} passed`:`${pass} checks passed`);
process.exit(fail?1:0);
