// A PHONE THAT OPENS EMPTY. The Home Screen app starts with no list and no code:
// the launch has to say so, record it, and offer the way back; a launch with data
// must not count as a wipe.
//
// run: node scripts/wipe-check-test.mjs
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
const PORT=8996,DBG=9536;
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if(!existsSync(CHS)){console.log('  skipped: no chrome-headless-shell at '+CHS);process.exit(0);}
const PROFILE=`${process.env.TMPDIR||'/tmp'}/wl-wipe`;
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

const until=async(expr,tries=80)=>{for(let i=0;i<tries;i++){if(await ev(expr))return true;await wait(100);}return false;};
await cmd('Page.enable');await cmd('Runtime.enable');
// 1) a first launch with nothing, as a Home Screen app (the profile folder outlives a run, so empty it)
await cmd('Storage.clearDataForOrigin',{origin:'http://localhost:'+PORT,storageTypes:'all'});
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`
  try{Object.defineProperty(navigator,'standalone',{get:()=>true});}catch(e){}
  localStorage.setItem('seen_tut','1');
  window.fetch=()=>Promise.reject(new Error('offline'));`});
// seen_tut is set after the empty check on purpose: the check reads the list and the code
await cmd('Page.navigate',{url:'http://localhost:'+PORT+'/index.html?cb='+Math.random()});
for(let i=0;i<120;i++){ await wait(250); if(await ev(`typeof wipeCheck==='function'&&typeof _BOOT!=='undefined'`))break; }
await until(`(bootDiag()||{}).n>=1`,120);
t('first launch with nothing is noticed', await ev(`_BOOT.empty`), true);
t('and recorded once', await ev(`(bootDiag()||{}).emptyN`), 1);
t('it knows this is a Home Screen app', await ev(`(bootDiag()||{}).standalone`), true);
t('and says what it found', await ev(`(bootDiag()||{}).outcome`), 'nothing left to restore from');
t('the launch says so out loud', await ev(`/Nothing is saved on this phone/i.test(document.querySelector('#markWatched .mw-txt').textContent)&&document.getElementById('markWatched').classList.contains('on')`), true);
t('the Settings line reads in plain words', await ev(`/Home Screen app/.test(wipeLine())&&/opened empty 1 time/.test(wipeLine())`), true);
t('the settings row is there', await ev(`renderSettings();/Does this phone keep its data/.test(document.getElementById('settingsBody').innerText)`), true);

// 2) the second launch has data, so it is not another wipe
await ev(`localStorage.setItem('animelist_v4',JSON.stringify([{id:'a1',title:'Blue Box',status:'watching',kind:'watch',ep:0,epTotal:25}]));localStorage.setItem('sync_animelist_v4','ABCDEFGHJKLMNPQRSTUV')`);
await cmd('Page.reload',{});
for(let i=0;i<120;i++){ await wait(250); if(await ev(`typeof wipeCheck==='function'`))break; }
await until(`(bootDiag()||{}).n>=2`,120);
t('a launch with data is not counted as a wipe', await ev(`(bootDiag()||{}).emptyN`), 1);
t('the launch count goes up', await ev(`(bootDiag()||{}).n>=2`), true);

// 3) the cloud panel offers the Keychain, as a login form the browser recognises
await ev(`openSheet('backupSheet');renderSyncUI();`);
await until(`!!document.querySelector('#kcBox form')`);
t('with a code, it offers to save it to Keychain', await ev(`!!document.querySelector('#kcBox form input[type=password][autocomplete=current-password]')`), true);
await ev(`setSyncCode('');renderSyncUI();`);
await until(`!!document.querySelector('#kcBox #kcCode')`);
t('without one, it offers a field the Keychain can fill', await ev(`!!document.querySelector('#kcBox #kcCode')`), true);
console.log(`${pass} passed, ${fail} failed`);
srv.kill();ch.kill();process.exit(fail?1:0);
