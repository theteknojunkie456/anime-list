// Pressing Watch did nothing you could see. The app handed a URL to the browser
// and sat there; a tab appeared somewhere else a second later and that was the
// whole event — the deadest moment in the app, and the one pressed most.
// This is the send-off. It is decoration over a screen you are leaving, which is
// the exact reason it must never be in the way: the hand-off has already
// happened by the time it runs, because the tab has to open inside the gesture
// or the browser refuses it.
// run: node scripts/launch-moment-test.mjs
import {spawn} from 'node:child_process';
const PORT=9009,DBG=9555;
const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
const ch=spawn((process.env.CHS||process.env.HOME+'/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell'),
 ['--remote-debugging-port='+DBG,`--user-data-dir=${(process.env.TMPDIR||'/tmp')}/wl-lm`,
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
const RM=v=>cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:v}]});
await RM('no-preference');
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`
localStorage.setItem('animelist_v4','[]');localStorage.setItem('wl_net_status','approved');
sessionStorage.setItem('wl_booted','1');window.fetch=()=>new Promise(()=>{});`});
await cmd('Page.navigate',{url:`http://localhost:${PORT}/index.html?cb=`+Math.random()});
await wait(4000);
let pass=0,fail=0;
const t=(n,g,e)=>{const ok=JSON.stringify(g)===JSON.stringify(e);ok?pass++:fail++;
  console.log((ok?'ok  ':'FAIL')+'  '+n.padEnd(58)+JSON.stringify(g)+(ok?'':'  (want '+JSON.stringify(e)+')'));};
const GO=`launchFX({title:'Frieren',img:'https://x.test/c.jpg'},4,'Peacock')`;

t('it names the show, the episode and where it is going',
  await ev(`(()=>{${GO};const el=document.getElementById('launchFX');
    return {t:el.querySelector('.lfx-txt b').textContent,
            s:el.querySelector('.lfx-txt span').textContent.trim()};})()`),
  {t:'Frieren',s:'Episode 4 → Peacock'});

t('it cannot swallow a tap, which is the one thing it must never do',
  await ev(`getComputedStyle(document.getElementById('launchFX')).pointerEvents`), 'none');

t('it clears itself',
  await ev(`(async()=>{await new Promise(r=>setTimeout(r,1700));
    return !!document.getElementById('launchFX');})()`), false);

t('pressing again does not stack them up',
  await ev(`(()=>{${GO};${GO};${GO};
    return document.querySelectorAll('.lfx').length;})()`), 1);

t('a show with no cover still gets a send-off',
  await ev(`(()=>{launchFX({title:'Mushishi',img:''},0,'Plex');
    const el=document.getElementById('launchFX');
    return {ph:el.querySelector('.lfx-art-ph').textContent,
            art:!!el.querySelector('.lfx-art[style]')};})()`), {ph:'M',art:false});

t('a cover from anywhere still goes through safeImg',
  await ev(`(()=>{launchFX({title:'X',img:'javascript:alert(1)'},1,'Plex');
    return !!document.getElementById('launchFX').querySelector('.lfx-art-ph');})()`), true);

t('the title is escaped, not interpolated',
  await ev(`(()=>{launchFX({title:'<img src=x onerror=window.__p=1>',img:''},1,'Plex');
    return {ran:!!window.__p,
            text:document.querySelector('.lfx-txt b').textContent};})()`),
  {ran:false,text:'<img src=x onerror=window.__p=1>'});

// the hand-off must not wait for it
t('the send-off runs after the hand-off, never before it',
  await ev(`(()=>{const src=watchAnime.toString();
    // every send-off in watchAnime, however the URL is built, has its hand-off just above it
    const at=[];for(let k=src.indexOf('launchFX(');k>=0;k=src.indexOf('launchFX(',k+1))at.push(k);
    return at.length>0&&at.every(k=>src.slice(Math.max(0,k-400),k).includes('openExternal('));})()`), true);

await RM('reduce');
t('nothing moves for anybody who asked for less motion',
  await ev(`(()=>{const old=document.getElementById('launchFX');if(old)old.remove();
    ${GO};const el=document.getElementById('launchFX');
    return el?getComputedStyle(el).display:'(not built at all)';})()`), '(not built at all)');
await RM('no-preference');

console.log('\n'+pass+' passed, '+fail+' failed');
ws.close();ch.kill();srv.kill();process.exit(fail?1:0);
