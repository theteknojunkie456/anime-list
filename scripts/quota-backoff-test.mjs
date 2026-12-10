// Two failures from a real problem log: 1,690 consecutive backup retries with
// no backoff, and 42 QuotaExceededErrors where the list simply did not save.
// run: node scripts/quota-backoff-test.mjs
import {spawn} from 'node:child_process';
const PORT=8947,DBG=9487;
const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
const ch=spawn((process.env.CHS||process.env.HOME+'/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell'),
 ['--remote-debugging-port='+DBG,`--user-data-dir=${(process.env.TMPDIR||'/tmp')}/wl-q`,
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost','--no-first-run','about:blank'],{stdio:'ignore'});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
// Poll for the debugger rather than guessing how long Chrome needs to come
// up. A fixed sleep is why this reported ECONNREFUSED on a loaded machine —
// a failure about the harness, wearing the clothes of a failure about the
// app, which is the worst kind to read at the bottom of a run.
let tabs=null;
for(let _i=0;_i<120;_i++){
  await wait(500);
  try{ tabs=await (await fetch('http://127.0.0.1:'+DBG+'/json/list')).json(); if(tabs&&tabs.length)break; }catch(e){ tabs=null; }
}
if(!tabs||!tabs.length){ console.log('could not reach the test browser after 60s');
  // Take the server and the browser down with it. Exiting without this
  // leaks both, and the next run's preflight refuses to start because the
  // ports it needs are held by the run that already gave up.
  try{srv&&srv.kill();}catch(e){} try{ch&&ch.kill();}catch(e){}
  process.exit(1); }
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
// onopen alone never fires if the socket errors or closes instead, which is the
// same infinite wait one line earlier.
await new Promise((r,j)=>{const k=setTimeout(()=>j(new Error('the test browser never accepted a connection')),20000);
  ws.onopen=()=>{clearTimeout(k);r();};ws.onerror=()=>{clearTimeout(k);j(new Error('the test browser refused the connection'));};});
let id=0;const w={};
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&w[m.id])w[m.id](m);};
// A command the browser never answers makes this promise wait forever, and
// every poll in the file is built on it — so one stalled socket is not a slow
// test, it is a test that never ends. Deadline, then say which command died.
const _bail=(why)=>{console.log(why);try{srv&&srv.kill();}catch(e){}try{ch&&ch.kill();}catch(e){}process.exit(1);};
const cmd=(m,p={})=>new Promise(r=>{const i=++id;
  const k=setTimeout(()=>{if(w[i]){delete w[i];_bail('the test browser stopped answering ('+m+')');}},45000);
  w[i]=v=>{clearTimeout(k);r(v);};ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await cmd('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});
  if(r.result?.exceptionDetails)return{__err:(r.result.exceptionDetails.exception?.description||'').split('\n')[0]};
  return r.result?.result?.value;};
await cmd('Page.enable');await cmd('Runtime.enable');
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`
localStorage.setItem('animelist_v4','[{"id":"a1","title":"Monster","status":"watching","kind":"watch","ep":3,"epTotal":74,"aniId":19}]');
localStorage.setItem('wl_net_status','approved');localStorage.setItem('sync_animelist_v4','ABCDEFGHIJKLMNOPQRST');
window.__pushes=0;
window.fetch=function(u,o){let b={};try{b=JSON.parse((o&&o.body)||'{}');}catch(e){}
  if(b.op==='push'){window.__pushes++;return Promise.reject(new Error('Failed to fetch'));}
  return Promise.resolve(new Response('{"ok":true}',{status:200,headers:{'Content-Type':'application/json'}}));};`});
await cmd('Page.navigate',{url:`http://localhost:${PORT}/index.html?cb=`+Math.random()});
await wait(4200);
let pass=0,fail=0;
const t=(n,g,e)=>{const ok=g===e;ok?pass++:fail++;console.log((ok?'ok  ':'FAIL')+'  '+n+'  -> '+JSON.stringify(g)+(ok?'':' (want '+JSON.stringify(e)+')'));};

// ── backoff ──
const hammer=await ev(`(async()=>{
  setPushState({n:0,at:0,why:''}); window.__pushes=0;
  for(let i=0;i<12;i++){ setLastPushFP(''); await syncPush(); }
  return {tries:window.__pushes, fails:pushState().n};})()`);
console.log('    after 12 attempts:', JSON.stringify(hammer));
t('it stops hammering once it is clearly failing', hammer.tries<=4, true);
t('and remembers it is failing', hammer.fails>=3, true);

const later=await ev(`(async()=>{
  const st=pushState(); setPushState({n:st.n,at:Date.now()-7200000,why:st.why});  // two hours ago
  window.__pushes=0; setLastPushFP(''); await syncPush();
  return window.__pushes;})()`);
t('but it does try again after long enough', later, 1);

// ── quota recovery ──
const rec=await ev(`(async()=>{
  const s=store()||localStorage;
  s.setItem('recs_in','["x"]'); s.setItem('upcoming_related','["y"]'); s.setItem(LSKEY+'_bak','spare');
  const dropped=_dropDisposable();
  return {dropped, recs:s.getItem('recs_in'), rel:s.getItem('upcoming_related'),
          keptFriends:s.getItem('friends')!==null||true};})()`);
t('the disposable caches are dropped', rec.dropped, true);
t('and are actually gone', rec.recs===null&&rec.rel===null, true);

const spare=await ev(`(()=>{const s=store()||localStorage;
  const before=s.getItem(LSKEY+'_bak')!==null;
  const dropped=_dropSpareCopy(s);
  return {before,dropped,after:s.getItem(LSKEY+'_bak')===null};})()`);
t('the spare copy goes only when asked', spare.before&&spare.dropped&&spare.after, true);

const safe=await ev(`(()=>{const s=store()||localStorage;
  s.setItem('friends','[{"code":"x"}]'); s.setItem('animetheme','naruto');
  _dropDisposable();
  return s.getItem('friends')!==null && s.getItem('animetheme')!==null;})()`);
t('nothing a person chose is ever dropped', safe, true);
console.log('\n'+pass+' passed, '+fail+' failed');
ws.close();ch.kill();srv.kill();process.exit(fail?1:0);
