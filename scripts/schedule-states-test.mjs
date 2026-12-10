// Delayed and Airing-next on the weekly schedule.
// run: node scripts/schedule-states-test.mjs
import {spawn} from 'node:child_process';
const PORT=8975,DBG=9515;
const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
const ch=spawn((process.env.CHS||process.env.HOME+'/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell'),
 ['--remote-debugging-port='+DBG,`--user-data-dir=${(process.env.TMPDIR||'/tmp')}/wl-sch`,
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
localStorage.setItem('animelist_v4','[]');
localStorage.setItem('wl_net_status','approved');window.fetch=()=>new Promise(()=>{});`});
await cmd('Page.navigate',{url:`http://localhost:${PORT}/index.html?cb=`+Math.random()});
await wait(4200);
let pass=0,fail=0;
const t=(n,g,e)=>{const ok=JSON.stringify(g)===JSON.stringify(e);ok?pass++:fail++;
  console.log((ok?'ok  ':'FAIL')+'  '+n+'  -> '+JSON.stringify(g)+(ok?'':' (want '+JSON.stringify(e)+')'));};

// drive renderSchedDays directly with a known week
const res=await ev(`(()=>{
  const now=Math.floor(Date.now()/1000);
  const ws=new Date(); ws.setHours(0,0,0,0); ws.setDate(ws.getDate()-ws.getDay());
  // The grid only ever draws ONE week, so an episode seeded at a fixed offset
  // from "now" silently falls out of it near either boundary: two hours before
  // a Sunday 01:00 is last Saturday, and five hours after a Saturday 21:00 is
  // next Sunday. Both ends, not just the one that happened to break today.
  // Squeeze the offsets into whatever of the week is actually left on each
  // side; scaling is monotone, so the order the assertions below rely on holds.
  const wsSec=Math.floor(ws.getTime()/1000), weSec=wsSec+7*86400;
  const fwd=s=>Math.max(1,Math.round(s*Math.min(1,(weSec-now)*0.8/20000)));
  const back=Math.max(1,Math.min(7200,Math.floor((now-wsSec)*0.8)));
  document.getElementById('scheduleBody').innerHTML='<div class="sched-days" id="schedDays"></div>';
  renderSchedDays(ws,[
    {id:'p',title:'Already Aired',img:'',episode:1,airingAt:now-back,aniId:1,lag:0,delayed:0},
    {id:'n',title:'The Next One',img:'',episode:2,airingAt:now+fwd(5400),aniId:2,lag:0,delayed:0},
    {id:'d',title:'Pushed Back',img:'',episode:3,airingAt:now+fwd(9000),aniId:3,lag:0,delayed:now+fwd(3600)},
    {id:'l',title:'Later Still',img:'',episode:4,airingAt:now+fwd(20000),aniId:4,lag:0,delayed:0}]);
  const rows=[...document.querySelectorAll('.sched-row')];
  return {
    total:rows.length,
    next:rows.filter(r=>r.classList.contains('is-next')).map(r=>r.querySelector('.sched-row-title').textContent.replace('Airing next','').trim()),
    delayed:rows.filter(r=>r.classList.contains('is-delayed')).map(r=>r.querySelector('.sched-row-title').textContent.replace('Delayed','').trim()),
    tags:document.querySelectorAll('.sched-next-tag').length,
    badges:document.querySelectorAll('.sched-delay').length};})()`);
console.log('    ', JSON.stringify(res));
t('every episode rendered', res.total, 4);
t('exactly one row is "next"', res.next.length, 1);
t('and it is the soonest FUTURE one, not the aired one', res.next[0], 'The Next One');
t('only one next tag exists', res.tags, 1);
t('the pushed-back one is flagged', res.delayed, ['Pushed Back']);
t('with exactly one badge', res.badges, 1);

// a past-only week must not invent a "next"
const past=await ev(`(()=>{const now=Math.floor(Date.now()/1000);
  const ws=new Date(); ws.setHours(0,0,0,0); ws.setDate(ws.getDate()-ws.getDay());
  document.getElementById('schedDays').innerHTML='';
  renderSchedDays(ws,[{id:'a',title:'Gone',img:'',episode:1,airingAt:now-3600,aniId:9,lag:0,delayed:0}]);
  return document.querySelectorAll('.sched-row.is-next').length;})()`);
t('a week with nothing upcoming marks nothing', past, 0);
console.log('\n'+pass+' passed, '+fail+' failed');
ws.close();ch.kill();srv.kill();process.exit(fail?1:0);
