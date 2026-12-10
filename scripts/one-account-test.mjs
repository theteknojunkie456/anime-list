// One person, one cloud key. A device that quietly invents its own splits an
// account in two and says nothing. run: node scripts/one-account-test.mjs
import {spawn} from 'node:child_process';
const PORT=8939,DBG=9479;
const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
const ch=spawn((process.env.CHS||process.env.HOME+'/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell'),
 ['--remote-debugging-port='+DBG,`--user-data-dir=${(process.env.TMPDIR||'/tmp')}/wl-key`,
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
localStorage.setItem('wl_net_status','approved');window.fetch=()=>new Promise(()=>{});`});
await cmd('Page.navigate',{url:`http://localhost:${PORT}/index.html?cb=`+Math.random()});
await wait(4200);
let pass=0,fail=0;
const t=(n,g,e)=>{const ok=g===e;ok?pass++:fail++;console.log((ok?'ok  ':'FAIL')+'  '+n+'  -> '+JSON.stringify(g)+(ok?'':' (want '+JSON.stringify(e)+')'));};
const banner=async setup=>ev(`(()=>{${setup};renderSync?renderSync():render();
  const n=document.querySelector('.nudge-t');return n?n.textContent.trim():'(none)';})()`);

// a device that invented its own key, with friends → it has probably split an account
await ev(`(()=>{try{localStorage.removeItem('codeseen_'+LSKEY);}catch(e){}
  setSyncCode(''); localStorage.removeItem(KEY_SELF); ensureBackup(); return 1;})()`);
t('a device with a list mints a key on its own', await ev(`!!syncCode()`), true);
t('and records that it invented it', await ev(`keySelfMade()`), true);

// These two used to assert that the warning appeared only once a friend had
// been added — which was the bug, written down as an expectation: having a
// friend says nothing about whether your devices share a key. The banner now
// says both things whoever you know, because nothing on the device can tell a
// split account from an ordinary first one, and it must not be wrong for
// either. What is still worth holding is that it does not go quiet.
t('a minted key is named as one, with no friends',
  /made up its own cloud code/.test(await banner(`localStorage.setItem('friends','[]')`)), true);
t('and it still says to save the code, which is the other half',
  /Save your code/.test(await banner(`localStorage.setItem('friends','[]')`)), true);
t('having a friend changes nothing about it',
  /made up its own cloud code/.test(await banner(`localStorage.setItem('friends','[{"code":"bbbbbbbbbb2","name":"Rin"}]')`)), true);

// the backup sheet must say what switching costs
const sheet=await ev(`(()=>{renderSyncUI&&renderSyncUI();
  const b=document.getElementById('syncBox')||document.body;
  return b.textContent||'';})()`);
// It used to say the local list "is not merged in", which was true when the
// only options were replace or nothing. There is a merge now, so the warning
// points at it instead — a screen that still said your titles cannot be kept
// would be the app lying about its own feature.
t('the backup screen still counts what replacing would cost', /has 1 of its own/.test(sheet), true);
t('and points at the merge rather than calling it impossible', /Merge it in/.test(sheet), true);
t('and the merge is actually on the screen, not just named in prose',
  await ev(`!!document.querySelector('#syncBox button[onclick*="mergeFromCode"]')`), true);

// entering somebody's key means this device joined rather than started
await ev(`clearKeySelf()`);
t('entering a key clears the "I invented this" mark', await ev(`keySelfMade()`), false);
t('and the banner goes back to normal',
  (await banner(``)).slice(0,26), 'Your list is backed up. Sa');
t('the mark never syncs to another device', await ev(`syncSkip(KEY_SELF)`), true);
console.log('\n'+pass+' passed, '+fail+' failed');
ws.close();ch.kill();srv.kill();process.exit(fail?1:0);
