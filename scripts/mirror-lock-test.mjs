// A LOCKED LIST THAT ONLY THE LARGE STORE HOLDS. (header below is from list-home-test) localStorage is full of the list, so a key
// or a setting saved after it would fail without a word and be gone on the next
// launch. The list has to move to IndexedDB, the setting has to land, and both
// have to be there after a reopen.
//
// run: node scripts/mirror-lock-test.mjs
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
const PORT=8990,DBG=9542;
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if(!existsSync(CHS)){console.log('  skipped: no chrome-headless-shell at '+CHS);process.exit(0);}
const PROFILE=`${process.env.TMPDIR||'/tmp'}/wl-mirrorlock`;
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


// His phone, 2026-12-08: a password on the list, the encrypted copy in IndexedDB
// marked newer, and no list in localStorage at all. It opened empty and never
// asked for the password. Make that state with a real password, then reopen.
await ev(`anime=[1,2,3,4,5].map(i=>({id:'s'+i,title:'Show '+i,status:'watching',kind:'watch',ep:i,epTotal:24}));listUntrusted=false;save();1`);
t('a password goes on', await ev(`(async()=>{ cryptoKey=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']); envWraps={pw:await wrapMaster(cryptoKey,'hunter22-test'),rec:await wrapMaster(cryptoKey,'ABCDEFGHJKLMNPQRSTUVWXYZ')}; localStorage.setItem('enc_animelist_v4','1'); await writeLocal(); try{await _writeChain;}catch(e){} return localStorage.getItem('enc_animelist_v4'); })()`), '1');
await until(`(()=>{try{return JSON.parse(localStorage.getItem('animelist_v4')).enc===1;}catch(e){return false;}})()`);
t('the phone is left as his was', await ev(`(async()=>{ const env=localStorage.getItem('animelist_v4');
  await idbSet('__list__',env); await idbSet('__list_newer__','1');
  localStorage.removeItem('animelist_v4'); localStorage.removeItem('animelist_v4_bak'); localStorage.removeItem('enc_animelist_v4');
  sessionStorage.clear(); return JSON.parse(await idbGet('__list__')).enc; })()`), 1);
await cmd('Page.reload',{}); await boot();
t('it locks instead of opening empty', await until(`appLocked===true&&document.getElementById('lockScreen')&&getComputedStyle(document.getElementById('lockScreen')).display!=='none'`), true);
t('the password field is there to type in', await ev(`!!document.getElementById('lockPw')`), true);
t('a wrong password does not open it', await ev(`(async()=>{document.getElementById('lockPw').value='nope';await tryUnlock();return appLocked;})()`), true);
t('the right one brings every title back', await ev(`(async()=>{document.getElementById('lockPw').value='hunter22-test';await tryUnlock();return [appLocked,realList().length];})()`), [false,5]);
await ev(`anime.push({id:'s6',title:'Show 6',status:'planned',kind:'watch',ep:0,epTotal:12});save();1`);
t('and an edit after that is kept', await until(`(()=>{try{return JSON.parse(localStorage.getItem('animelist_v4')).enc===1;}catch(e){return false;}})()`), true);
await ev(`sessionStorage.clear();1`);
await cmd('Page.reload',{}); await boot();
t('the next launch asks for the password the ordinary way', await until(`appLocked===true`), true);
t('and opens to six titles', await ev(`(async()=>{await new Promise(r=>{const k=setInterval(()=>{if(document.getElementById('lockPw')){clearInterval(k);r();}},50);});document.getElementById('lockPw').value='hunter22-test';await tryUnlock();return realList().length;})()`), 6);
console.log(`\n${pass} passed, ${fail} failed`);
try{ws.close();}catch(e){}try{srv.kill();}catch(e){}try{ch.kill();}catch(e){}
process.exit(fail?1:0);

