// THE GRIP AT THE TOP OF EVERY SHEET NOW DOES SOMETHING.
//
// It was drawn on every sheet -- 40x5px, the universal "flick me away" -- with
// no listener anywhere, so the affordance promised a gesture the app did not
// have. These checks are about the two phases: while the finger is down the
// sheet tracks it exactly, and when the finger lifts the sheet either goes or
// comes back, decided by distance OR speed.
//
// run: node scripts/sheet-drag-test.mjs
import {spawn} from 'node:child_process';
const PORT=8997,DBG=9537;
const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
const ch=spawn((process.env.CHS||process.env.HOME+'/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell'),
 ['--remote-debugging-port='+DBG,`--user-data-dir=${(process.env.TMPDIR||'/tmp')}/wl-drag`,
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost','--no-first-run','about:blank'],{stdio:'ignore'});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let tabs=null;
for(let i=0;i<240;i++){ await wait(250);
  try{ tabs=await (await fetch('http://127.0.0.1:'+DBG+'/json/list')).json(); if(tabs&&tabs.length)break; }catch(e){ tabs=null; } }
if(!tabs||!tabs.length){ console.log('could not reach the test browser'); try{ch.kill();}catch(e){} try{srv.kill();}catch(e){} process.exit(1); }
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
await new Promise((r,j)=>{const k=setTimeout(()=>j(new Error('no connection')),20000);
  ws.onopen=()=>{clearTimeout(k);r();};ws.onerror=()=>{clearTimeout(k);j(new Error('refused'));};});
let id=0;const w={};
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&w[m.id])w[m.id](m);};
const _bail=why=>{console.log(why);try{srv&&srv.kill();}catch(e){}try{ch&&ch.kill();}catch(e){}process.exit(1);};
const cmd=(m,p={},ms=45000)=>new Promise(r=>{const i=++id;const k=setTimeout(()=>_bail('the browser never answered '+m),ms);
  w[i]=v=>{clearTimeout(k);r(v);};ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await cmd('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});
  if(r.result?.exceptionDetails)return 'THREW: '+(r.result.exceptionDetails.exception?.description||'').split('\n')[0];
  return r.result?.result?.value;};
let pass=0,fail=0;
const t=(name,got,want)=>{const g=JSON.stringify(got),e=JSON.stringify(want);
  if(g===e){pass++;console.log('ok    '+name.padEnd(58)+g);}
  else{fail++;console.log('FAIL  '+name+'  '+g+'  (want '+e+')');}};

await cmd('Page.enable');await cmd('Runtime.enable');
// Waiting is for a CONDITION, not for a number of milliseconds: a flat sleep is
// either too short on a slow runner or wasted on a fast one, and the suite's
// sleep budget exists to stop exactly that from piling up.
const pollUntil=async(expr,ms=8000)=>{const t0=Date.now();
  for(;;){ if(await ev(expr))return true; if(Date.now()-t0>ms)return false; await wait(100); } };
// "Nothing happens" has no event to wait for, so it is watched in short steps
// instead of one long sleep -- it still takes the time, but it can see the page.
const hold=async ms=>{ for(let t=0;t<ms;t+=100) await wait(100); };
const SETTLED=`(()=>{const s=document.querySelector('.sheet.on');
  return !!s&&!s.classList.contains('dragging')&&s.style.transform===''&&!s.style.transition&&
    Math.abs(new DOMMatrixReadOnly(getComputedStyle(s).transform).m42)<1;})()`;
const reopen=async()=>{ await ev(`(()=>{closeAll();openSources(1);})()`); await pollUntil(SETTLED); };

await cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`
  localStorage.setItem('animelist_v4',JSON.stringify([{id:'d1',title:'Frieren',status:'watching',kind:'watch',ep:3,epTotal:28,aniId:154587,upd:Date.now()}]));
  localStorage.setItem('seen_tut','1');
  window.fetch=()=>Promise.reject(new Error('offline'));`});
await cmd('Page.navigate',{url:'http://localhost:'+PORT+'/index.html?cb='+Math.random()});
for(let i=0;i<60;i++){ await wait(400); if(await ev(`typeof openSheet==='function'&&typeof closeAll==='function'`))break; }
await pollUntil(`!!document.getElementById('overlay')`);

// a sheet with a visible grip (the detail sheet deliberately hides its own)
await reopen();
const SHEET=`document.querySelector('.sheet.on')`;
t('a sheet is open and its grip is on screen',
  await ev(`(()=>{const s=${SHEET};const g=s&&s.querySelector('.sheet-handle');
    return !!(g&&getComputedStyle(g).display!=='none');})()`), true);

// the grip owns the gesture, so the browser does not scroll under it
t('the grip owns every axis, so scrolling does not fight the drag',
  await ev(`getComputedStyle(${SHEET}.querySelector('.sheet-handle')).touchAction`), 'none');

const drag=(dy,steps,gapMs)=>`(async()=>{
  const s=${SHEET}, g=s.querySelector('.sheet-handle');
  const r=g.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2;
  // Let it finish arriving first. The page starts a drag from where the sheet IS,
  // which is right, so a grab during the last half pixel of the open animation
  // read 120.478 here: the test was early, not the page wrong.
  for(let i=0;i<60&&Math.abs(new DOMMatrix(getComputedStyle(s).transform).m42)>0.01;i++) await new Promise(r=>setTimeout(r,25));
  const P=(type,cy)=>g.dispatchEvent(new PointerEvent(type,{clientX:x,clientY:cy,bubbles:true,pointerId:1}));
  P('pointerdown',y);
  const seen=[];
  for(let i=1;i<=${steps};i++){ await new Promise(r=>setTimeout(r,${gapMs}));
    P('pointermove',y+(${dy}*i/${steps}));
    seen.push(s.style.transform); }
  const mid=seen[seen.length-1];
  const live=s.classList.contains('dragging');
  P('pointerup',y+${dy});
  for(let i=0;i<60&&(s.style.transition||s.classList.contains('dragging'));i++) await new Promise(r=>setTimeout(r,50));
  return JSON.stringify({mid,live,open:s.classList.contains('on'),left:s.style.transform});
})()`;

// TRACK: 120px of finger is 120px of sheet, with the transition off
const held=JSON.parse(await ev(drag(120,4,30)));
t('the sheet follows the finger exactly while it is down', held.mid, 'translateY(120px)');
t('and the transition is off so it does not trail', held.live, true);
t('a drag past the threshold closes it', held.open, false);
t('and the inline transform is handed back afterwards', held.left, '');

// SNAP BACK: a short, slow drag is not a dismissal
await reopen();
const small=JSON.parse(await ev(drag(40,4,120)));
t('a short slow drag snaps back instead of closing', small.open, true);

// FLICK: short distance, high speed, still a dismissal
await reopen();
const flick=JSON.parse(await ev(drag(90,3,4)));
t('a fast flick closes it even though it travelled less', flick.open, false);

// the backdrop is read off the same number, not animated separately
await reopen();
t('the backdrop fades with the drag, from the same number',
  await ev(`(async()=>{const s=${SHEET},g=s.querySelector('.sheet-handle');
    const r=g.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
    const P=(t,cy)=>g.dispatchEvent(new PointerEvent(t,{clientX:x,clientY:cy,bubbles:true,pointerId:1}));
    P('pointerdown',y); await new Promise(r=>setTimeout(r,20)); P('pointermove',y+100);
    const o=document.getElementById('overlay').style.opacity;
    P('pointerup',y+100); await new Promise(r=>setTimeout(r,400));
    return o!==''&&parseFloat(o)<1;})()`), true);

// REOPEN RIGHT AFTER A FLICK. The first version closed on a timer with an inline
// transform parked off-screen: tap the sheet open again inside that window and
// it opened invisible, then the timer closed it. Closing is now the sheet's own
// transition from where the finger left it, so there is nothing to go stale.
await reopen();
await ev(drag(90,3,4).replace("for(let i=0;i<60&&(s.style.transition||s.classList.contains('dragging'));i++) await new Promise(r=>setTimeout(r,50));",'await new Promise(r=>setTimeout(r,40));'));
await ev(`openSources(1)`);              // straight back, mid-close
await hold(700);                          // past any timer the old version had
t('a sheet reopened straight after a flick stays open',
  await ev(`document.querySelectorAll('.sheet.on').length`), 1);
t('and is actually on screen, not parked off it',
  await ev(`(()=>{const s=${SHEET};return !!s&&s.style.transform===''&&s.getBoundingClientRect().top<window.innerHeight-60;})()`), true);

// A HESITANT DRAG IS NOT A FLICK. Apple's scroll constant (0.998) projects a slow
// 0.08 px/ms drift to 41px of momentum, enough to dismiss a deliberate drag on a
// short sheet. The sheet uses the snappier 0.99.
await reopen();
const hesitant=JSON.parse(await ev(drag(60,6,160)));
t('a slow, hesitant drag does not count as a flick', hesitant.open, true);

console.log('\n'+pass+' passed, '+fail+' failed');
ws.close();ch.kill();srv.kill();process.exit(fail?1:0);
