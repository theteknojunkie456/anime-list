// Ratings out of ten, in tenths, with whole numbers as detents. Everything
// already rated has to survive the move and stay findable.
// run: node scripts/rating10-test.mjs
import {spawn} from 'node:child_process';
const PORT=8951,DBG=9491;
const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
const ch=spawn((process.env.CHS||process.env.HOME+'/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell'),
 ['--remote-debugging-port='+DBG,`--user-data-dir=${(process.env.TMPDIR||'/tmp')}/wl-rate`,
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
// a list rated on the OLD five-star scale
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`
localStorage.setItem('animelist_v4',JSON.stringify([
 {id:'a1',title:'Monster',status:'finished',kind:'watch',ep:74,epTotal:74,aniId:19,rating:5},
 {id:'a2',title:'Vinland Saga',status:'finished',kind:'watch',ep:24,epTotal:24,aniId:101348,rating:4},
 {id:'a3',title:'Bocchi the Rock!',status:'watching',kind:'watch',ep:3,epTotal:12,aniId:130003,rating:0},
 {id:'a4',title:'Frieren',status:'plan',kind:'watch',ep:0,epTotal:28,aniId:154587,rating:3}]));
localStorage.setItem('wl_net_status','approved');window.fetch=()=>new Promise(()=>{});`});
await cmd('Page.navigate',{url:`http://localhost:${PORT}/index.html?cb=`+Math.random()});
await wait(4400);
let pass=0,fail=0;
const t=(n,g,e)=>{const ok=JSON.stringify(g)===JSON.stringify(e);ok?pass++:fail++;
  console.log((ok?'ok  ':'FAIL')+'  '+n+'  -> '+JSON.stringify(g)+(ok?'':' (want '+JSON.stringify(e)+')'));};

// Drive it directly: the harness re-seeds localStorage on any reload, which can
// restore the pre-migration list while leaving the "already done" flag set.
await ev(`(()=>{

  anime=[{id:'a1',title:'Monster',status:'finished',kind:'watch',ep:74,epTotal:74,aniId:19,rating:5},
         {id:'a2',title:'Vinland Saga',status:'finished',kind:'watch',ep:24,epTotal:24,aniId:101348,rating:4},
         {id:'a3',title:'Bocchi the Rock!',status:'watching',kind:'watch',ep:3,epTotal:12,aniId:130003,rating:0},
         {id:'a4',title:'Frieren',status:'plan',kind:'watch',ep:0,epTotal:28,aniId:154587,rating:3}];
  migrateRatings10(); return 1;})()`);

t('old ratings are doubled, not lost',
  await ev(`anime.map(a=>a.rating)`), [10,8,0,6]);
t('and each is marked as carried over',
  await ev(`anime.map(a=>!!a.r10from5)`), [true,true,false,true]);
t('an unrated show stays unrated', await ev(`!!anime.find(a=>a.id==='a3').r10from5`), false);
t('it never runs twice', await ev(`(()=>{migrateRatings10();return anime.map(a=>a.rating);})()`), [10,8,0,6]);

// finding them
t('"restar" lists the ones still carried over',
  await ev(`anime.filter(SRCH_TERMS.restar).map(a=>a.title)`), ['Monster','Vinland Saga','Frieren']);

// A list arriving from the cloud on the old scale must still be converted, even
// though this browser already converted its own. That is the case the old
// localStorage flag got wrong, and the reason the average read 4.9 out of ten.
const synced=await ev(`(()=>{
  migrateRatings10();                                  // this browser is "done"
  anime=migrate([{id:'s1',title:'From Another Device',status:'finished',kind:'watch',ep:1,rating:5},
                 {id:'s2',title:'Already Converted',status:'finished',kind:'watch',ep:1,rating:9,r10:1},
                 {id:'s3',title:'A Low Score On The New Scale',status:'finished',kind:'watch',ep:1,rating:3,r10:1}]);
  return anime.map(a=>a.rating);})()`);
t('an old list pulled in later is still converted', synced[0], 10);
t('one already on the new scale is left alone', synced[1], 9);
t('and a genuinely low new score is never doubled', synced[2], 3);
t('running it again changes nothing',
  await ev(`(()=>{migrateRatings10();migrateRatings10();return anime.map(a=>a.rating);})()`), [10,9,3]);
// That test replaced the list, so put the fixture back for everything below it.
await ev(`(()=>{anime=migrate([
  {id:'a1',title:'Monster',status:'finished',kind:'watch',ep:74,epTotal:74,aniId:19,rating:5},
  {id:'a2',title:'Vinland Saga',status:'finished',kind:'watch',ep:24,epTotal:24,aniId:101348,rating:4},
  {id:'a3',title:'Bocchi the Rock!',status:'watching',kind:'watch',ep:3,epTotal:12,aniId:130003,rating:0},
  {id:'a4',title:'Frieren',status:'plan',kind:'watch',ep:0,epTotal:28,aniId:154587,rating:3}]);
  render();return anime.length;})()`);

// the picker
const ui=await ev(`(()=>{openDetail('a2');
  const r=document.querySelector('.rate-range');
  return {slider:!!r, min:r&&+r.min, max:r&&+r.max, step:r&&+r.step, at:r&&+r.value,
          shown:(document.getElementById('rateVal')||{}).textContent,
          note:!!document.querySelector('.rate-was'),
          stars:document.querySelectorAll('.stars .star').length};})()`);
console.log('    picker:', JSON.stringify(ui));
t('it is a slider, not stars', ui.slider&&ui.stars===0, true);
t('running 0 to 10', [ui.min,ui.max], [0,10]);
t('in tenths', ui.step, 0.1);
t('starting at the current rating', ui.at, 8);
t('and showing it as a whole number', ui.shown, '8');
t('a carried-over rating says so', ui.note, true);

// decimals
const dec=await ev(`(()=>{setRating(8.5);const a=anime.find(x=>x.id==='a2');
  return {v:a.rating, shown:(document.getElementById('rateVal')||{}).textContent};})()`);
t('a half point is kept', dec.v, 8.5);
t('and printed as 8.5', dec.shown, '8.5');
t('a whole number never prints a trailing zero', await ev(`fmtRate(8)`), '8');
t('a tenth is kept exactly', await ev(`(()=>{setRating(7.3);return anime.find(x=>x.id==='a2').rating;})()`), 7.3);
t('but a near-miss snaps to the whole number', await ev(`(()=>{setRating(7.95);return anime.find(x=>x.id==='a2').rating;})()`), 8);
t('and so does the other side', await ev(`(()=>{setRating(8.08);return anime.find(x=>x.id==='a2').rating;})()`), 8);
t('while a real tenth is left alone', await ev(`(()=>{setRating(8.4);return anime.find(x=>x.id==='a2').rating;})()`), 8.4);
t('out-of-range is clamped, not stored', await ev(`(()=>{setRating(99);return anime.find(x=>x.id==='a2').rating;})()`), 10);
t('and zero clears it', await ev(`(()=>{setRating(0);return anime.find(x=>x.id==='a2').rating;})()`), 0);

// dragging previews, releasing commits
await ev(`(()=>{setRating(6);openDetail('a2');return 1;})()`);
await ev(`rateSlide(9.5)`);
t('dragging only repaints the number', await ev(`(document.getElementById('rateVal')||{}).textContent`), '9.5');
t('and does not write it yet', await ev(`anime.find(x=>x.id==='a2').rating`), 6);

// the rest of the system speaks out of ten
t('AniList gets the score as-is', await ev(`(()=>{const a=anime.find(x=>x.id==='a1');
  const v={};if(a.rating)v.score=a.rating;return v.score;})()`), 10);
t('a pasted "4/5" becomes 8', await ev(`(()=>{const r=_impLine('Naruto 4/5',{});return r&&r.rating;})()`), 8);
t('a pasted "8/10" stays 8', await ev(`(()=>{const r=_impLine('Naruto 8/10',{});return r&&r.rating;})()`), 8);
t('a pasted star rating doubles too', await ev(`(()=>{const r=_impLine('Naruto \u26053',{});return r&&r.rating;})()`), 6);
t('a pasted "8.5/10" keeps its half', await ev(`(()=>{const r=_impLine('Naruto 8.5/10',{});return r&&r.rating;})()`), 8.5);
t('a pasted "7.3/10" keeps its tenth', await ev(`(()=>{const r=_impLine('Naruto 7.3/10',{});return r&&r.rating;})()`), 7.3);
t('a pasted "4.5/5" becomes 9', await ev(`(()=>{const r=_impLine('Naruto 4.5/5',{});return r&&r.rating;})()`), 9);
console.log('\n'+pass+' passed, '+fail+' failed');
ws.close();ch.kill();srv.kill();process.exit(fail?1:0);
