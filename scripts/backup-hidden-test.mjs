// CLOSING THE APP IS NOT A FAILED BACKUP. iOS cuts requests off when the app goes to the
// background; three of those raised "the last 3 backups failed" on his phone (2026-12-09).
//
// run: node scripts/backup-hidden-test.mjs
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
const PORT=8988,DBG=9548;
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if(!existsSync(CHS)){console.log('  skipped: no chrome-headless-shell at '+CHS);process.exit(0);}
const PROFILE=`${process.env.TMPDIR||'/tmp'}/wl-bkhidden`;
const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
const ch=spawn(CHS,['--host-resolver-rules=MAP wl-public.test 127.0.0.1','--remote-debugging-port='+DBG,`--user-data-dir=${PROFILE}`,'--mute-audio','about:blank'],{stdio:'ignore'});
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
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`try{localStorage.setItem('seen_tut','1');}catch(e){}window.fetch=()=>Promise.reject(new Error('offline'));`});
await cmd('Page.navigate',{url:'http://localhost:'+PORT+'/index.html?cb='+Math.random()});
await boot();
// the sync worker: 'cut' = the request dies (what iOS does to a backgrounded app), 'ok' = it answers
await ev(`window.__mode='cut';window.__ops=[];window.__hid=false;
  Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.__hid});
  Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.__hid?'hidden':'visible'});
  window.fetch=(u,o)=>{u=String(u);
    if(u.indexOf('watchlist-sync')<0)return Promise.reject(new Error('offline'));
    let op='',B={};try{B=JSON.parse(o.body);op=B.op;}catch(e){}
    window.__ops.push(op);
    if(window.__mode==='cut')return Promise.reject(new TypeError('Load failed'));
    const J=x=>Promise.resolve(new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}}));
    if(op==='pull')return J(window.__cloud||{data:null,updatedAt:0});
    if(op==='push'){window.__cloud={data:B.data,updatedAt:Date.now(),n:B.n};return J({ok:true,updatedAt:window.__cloud.updatedAt});}
    return J({ok:true,devices:[],adopt:0,adoptBy:''});};
  localStorage.setItem('sync_animelist_v4','TESTCODE1234567890AB');
  anime=[{id:'a1',title:'Frieren',status:'watching',kind:'watch',ep:3,epTotal:28,aniId:154587,img:'x.jpg'}];listUntrusted=false;save();render();
  setPushState({n:0,at:0,why:''});clearTimeout(pushT);window.__errs0=(localStorage.getItem('wl_errs')||'').length;1`);
await ev(`clearTimeout(pushT);_pushPending=false;setPushState({n:0,at:0,why:''});window.__ops=[];1`);

// 1. the app is put away with a backup pending and the read is cut off
await ev(`window.__hid=true;_pushPending=true;_pushSince=Date.now();document.dispatchEvent(new Event('visibilitychange',{bubbles:true}));1`);
t('putting the app away tries the backup', await until(`window.__ops.indexOf('pull')>=0`,40), true);
await until(`_pushPending===true`,40);
t('a read cut off in the background is not a failed backup', await ev(`pushState().n`), 0);
t('the backup stays pending', await ev(`_pushPending`), true);
t('nothing is pushed blind', await ev(`window.__ops.indexOf('push')`), -1);
// three times over, as on his phone
for(let i=0;i<3;i++){ await ev(`_pushPending=true;flushPush();1`); await until(`_pushPending===true`,40); }
t('three closes do not raise the failing flag', await ev(`backupFailing()`), false);

// 2. back in front, the cloud answers: the pending backup goes out by itself
await ev(`window.__mode='ok';window.__ops=[];window.__hid=false;document.dispatchEvent(new Event('visibilitychange',{bubbles:true}));1`);
t('coming back sends the pending backup', await until(`window.__ops.indexOf('push')>=0`,60), true);
t('and it is recorded as backed up', await until(`pushState().n===0&&_pushPending===false&&!!syncAt()`,40), true);

// 3. a real failure while the app is in front still counts
await ev(`window.__mode='cut';anime[0].ep=4;touch(anime[0]);save();clearTimeout(pushT);_pushPending=false;1`);
for(let i=0;i<3;i++){ await ev(`syncPush()`); }
t('three failures in front still raise the flag', await ev(`backupFailing()`), true);
t('the log says why', await ev(`/Load failed/.test(localStorage.getItem('wl_errs')||'')`), true);

// 4. and reopening retries a failed backup without waiting for an edit (once the
//    one-minute backoff after three failures has passed)
await ev(`setPushState(Object.assign(pushState(),{at:Date.now()-61000}));window.__mode='ok';window.__ops=[];window.__hid=true;document.dispatchEvent(new Event('visibilitychange',{bubbles:true}));window.__hid=false;document.dispatchEvent(new Event('visibilitychange',{bubbles:true}));1`);
t('reopening retries a failed backup', await until(`window.__ops.indexOf('push')>=0&&pushState().n===0`,60), true);
t('the Settings line is back to normal', await ev(`/^On — backed up/.test(backupStatusLine())`), true);

console.log(`\n${pass} passed, ${fail} failed`);
try{ws.close();}catch(e){}try{srv.kill();}catch(e){}try{ch.kill();}catch(e){}
process.exit(fail?1:0);
