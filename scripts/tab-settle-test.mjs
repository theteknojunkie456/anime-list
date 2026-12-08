// SWITCHING A TAB IS NOT OPENING THE APP. (harness shared with list-home-test) localStorage is full of the list, so a key
// or a setting saved after it would fail without a word and be gone on the next
// launch. The list has to move to IndexedDB, the setting has to land, and both
// have to be there after a reopen.
//
// run: node scripts/tab-settle-test.mjs
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
const PORT=8988,DBG=9544;
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if(!existsSync(CHS)){console.log('  skipped: no chrome-headless-shell at '+CHS);process.exit(0);}
const PROFILE=`${process.env.TMPDIR||'/tmp'}/wl-settle`;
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


// A tab switch must not blank the grid: no card starts invisible, none waits its
// turn, and it is over quickly. The long staggered entrance is for first paint.
await ev(`anime=Array.from({length:14},(_,i)=>({id:'t'+i,title:'Show '+i,status:i%2?'watching':'plan',kind:'watch',ep:1,epTotal:24}));listUntrusted=false;save();render();1`);
await until(`!document.body.classList.contains('first-paint')`,60);
await ev(`setFilter('watching');1`);
const g=await ev(`(()=>{const c=[...document.querySelectorAll('.grid .pcard')];if(!c.length)return null;const cs=c.map(x=>getComputedStyle(x));
  return {n:c.length,on:document.body.classList.contains('content-in'),name:cs[0].animationName,dur:Math.max(...cs.map(x=>parseFloat(x.animationDuration))),delay:Math.max(...cs.map(x=>parseFloat(x.animationDelay))),minOp:Math.min(...cs.map(x=>+x.opacity))};})()`);
t('the switch shows cards', !!(g&&g.n>=5), true);
t('it uses the short settle, not the opening entrance', g&&g.name, 'cardSettle');
t('it is over in under a fifth of a second', !!(g&&g.dur<=0.2), true);
t('no card waits its turn', g&&g.delay, 0);
t('no card starts invisible', !!(g&&g.minOp>=0.39), true);
t('and the page is still again soon after', await until(`!document.body.classList.contains('content-in')`,8), true);
await ev(`setFilter('all');1`);
await until(`!document.body.classList.contains('content-in')`,8);
t('typing in search does not replay it', await ev(`(()=>{const i=document.getElementById('searchIn')||document.querySelector('input[type=search],.search input');if(!i)return 'no input';i.value='Show 1';i.dispatchEvent(new Event('input',{bubbles:true}));return document.body.classList.contains('content-in');})()`), false);
console.log(`\n${pass} passed, ${fail} failed`);
try{ws.close();}catch(e){}try{srv.kill();}catch(e){}try{ch.kill();}catch(e){}
process.exit(fail?1:0);

