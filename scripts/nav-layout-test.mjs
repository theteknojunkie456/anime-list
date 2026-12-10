// The nav stands up into a left rail only when there is room for it: wide AND
// tall. A phone in landscape is wide but short, and a rail would cram there.
// run: node scripts/nav-layout-test.mjs
import {spawn} from 'node:child_process';
const PORT=8979,DBG=9519;
const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
const ch=spawn((process.env.CHS||process.env.HOME+'/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell'),
 ['--remote-debugging-port='+DBG,`--user-data-dir=${(process.env.TMPDIR||'/tmp')}/wl-nav`,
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
const ev=async x=>(await cmd('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true})).result?.result?.value;
await cmd('Page.enable');await cmd('Runtime.enable');
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`
localStorage.setItem('animelist_v4','[]');
localStorage.setItem('wl_net_status','approved');window.fetch=()=>new Promise(()=>{});`});
await cmd('Page.navigate',{url:`http://localhost:${PORT}/index.html?cb=`+Math.random()});
await wait(4000);

let pass=0,fail=0;
const t=(n,g,e)=>{const ok=g===e;ok?pass++:fail++;
  console.log((ok?'ok  ':'FAIL')+'  '+n.padEnd(42)+String(g)+(ok?'':'  (want '+e+')'));};

async function shape(wpx,hpx){
  await cmd('Emulation.setDeviceMetricsOverride',{width:wpx,height:hpx,deviceScaleFactor:1,mobile:false});
  await wait(260);
  return await ev(`(()=>{const n=document.querySelector('.nav');const r=n.getBoundingClientRect();
    // A rail is taller than it is wide and lives on the left. It is NOT necessarily
    // pinned to the corner: the current one floats clear of the edge and is centred
    // vertically, which this check used to call a bar purely because left and top
    // were not zero. A bar is wider than it is tall and sits at the bottom.
    const vertical = r.height > r.width;
    const onTheLeft = r.left < innerWidth/3;
    const atTheBottom = r.top > innerHeight/2;
    return (vertical && onTheLeft && !atTheBottom) ? 'rail' : 'bar';})()`);
}

t('desktop 1440x900',            await shape(1440,900),  'rail');
t('tablet landscape 1180x820',   await shape(1180,820),  'rail');
t('phone landscape 932x430',     await shape(932,430),   'rail');   // asked for: a phone on its side gets the desktop layout
t('phone portrait 430x932',      await shape(430,932),   'bar');   // too narrow for anything beside it
t('squashed window 1400x500',    await shape(1400,500),  'rail');  // 500 is still taller than the 304 a rail needs
t('tablet portrait 820x1180',    await shape(820,1180),  'rail');  // wide AND tall, so it qualifies on both counts
t('back to desktop still a rail',await shape(1440,900),  'rail');

// The + is the only filled object in the bar, so the eye measures the bar from
// it. That only works if it is actually in the middle: an even number of tracks
// puts it off-centre by half a track and there is nothing to nudge. These check
// the arrangement, not a pixel — the tolerance is 1px for subpixel rounding.
await shape(430,932);
const bar=await ev(`(()=>{const n=document.querySelector('.nav');
  const ids=[...n.querySelectorAll('.nbtn')].filter(b=>getComputedStyle(b).display!=='none').map(b=>b.id);
  const a=document.getElementById('nav-add').getBoundingClientRect();
  const r=n.getBoundingClientRect();
  return {ids, off:Math.abs((a.left+a.width/2)-(r.left+r.width/2)),
          idx:ids.indexOf('nav-add')};})()`);
t('bar has an odd number of tabs',  bar.ids.length%2,            1);
t('+ is the middle tab',           bar.idx,                     (bar.ids.length-1)/2);
t('+ sits on the bar centre',      bar.off<=1,                  true);
t('Sources is in the bar',         bar.ids.includes('nav-sources'), true);
t('Cloud is not',                  bar.ids.includes('nav-cloud'),   false);
// Cloud left the bar, so Settings is the only way in that is always on screen.
// If that tile ever stops being rendered, backup becomes unreachable for anyone
// who does not know the keyboard, which is the whole phone.
const cloudInSettings=await ev(`(()=>{openSheet('settingsSheet');
  return /backupSheet/.test(document.getElementById('settingsSheet').innerHTML);})()`);
t('Settings still opens Cloud',    cloudInSettings,             true);

// ── controls the page ships empty still own their space ─────────────────────
// Both are written by script into an empty container, so until that runs they
// have no size: the search pill was drawn 94px too wide and the filter row 8px
// tall instead of 42, and the whole list below started high and dropped as they
// arrived. On a list with a password that is not a boot-time flicker — the
// script runs when the password is accepted, so it happens in front of you.
// Measured by emptying each one and re-measuring, which is the state the page
// is actually in before render() has run.
const held=await ev(`(()=>{
  const seg=document.getElementById('kindSeg'), row=document.getElementById('filtRow');
  const segFull=Math.round(seg.getBoundingClientRect().width);
  const rowFull=Math.round(row.getBoundingClientRect().height);
  const segHTML=seg.innerHTML, rowHTML=row.innerHTML;
  seg.innerHTML=''; row.innerHTML='';
  const segEmpty=Math.round(seg.getBoundingClientRect().width);
  const rowEmpty=Math.round(row.getBoundingClientRect().height);
  seg.innerHTML=segHTML; row.innerHTML=rowHTML;
  return {segFull,segEmpty,rowFull,rowEmpty};})()`);
t('the watch/read switch holds its width before it has buttons',
  held.segEmpty===held.segFull, true);
t('the filter row holds its height before it has segments',
  held.rowEmpty===held.rowFull, true);
// The reservation is worth nothing if it is not the size the control ends up.
t('and the sizes held are the real ones',
  held.segFull===96 && held.rowFull===44, true);

console.log('\n'+pass+' passed, '+fail+' failed');
ws.close();ch.kill();srv.kill();process.exit(fail?1:0);
