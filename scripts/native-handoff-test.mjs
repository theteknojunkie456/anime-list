// The official app must never frame another site: an App Store binary that
// presents someone else's video inside its own chrome, and injects a script into
// that page, is the thing a review or a rights-holder complaint lands on. The web
// build is a browser and keeps doing browser things. IS_NATIVE comes from the
// user agent, so this runs the same page twice — once as the app, once as the web.
// run: node scripts/native-handoff-test.mjs
import {spawn} from 'node:child_process';
const NATIVE_UA='Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 WatchListNative/1.0';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let pass=0,fail=0;
const t=(n,g,e)=>{const ok=JSON.stringify(g)===JSON.stringify(e);ok?pass++:fail++;
  console.log((ok?'ok  ':'FAIL')+'  '+n+'  -> '+JSON.stringify(g)+(ok?'':' (want '+JSON.stringify(e)+')'));};

async function run(ua,port,dbg,profile){
  const srv=spawn('python3',['-m','http.server',String(port)],{cwd:process.cwd(),stdio:'ignore'});
  const args=['--remote-debugging-port='+dbg,
    `--user-data-dir=${(process.env.TMPDIR||'/tmp')}/${profile}`,
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost','--no-first-run'];
  if(ua)args.push('--user-agent='+ua);
  args.push('about:blank');
  const ch=spawn((process.env.CHS||process.env.HOME+'/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell'),args,{stdio:'ignore'});
    // Poll for the debugger rather than guessing how long Chrome needs to come
  // up. A fixed sleep is why this reported ECONNREFUSED on a loaded machine —
  // a failure about the harness, wearing the clothes of a failure about the
  // app, which is the worst kind to read at the bottom of a run.
  let tabs=null;
  for(let _i=0;_i<120;_i++){
    await wait(500);
    try{ tabs=await (await fetch('http://127.0.0.1:'+dbg+'/json/list')).json(); if(tabs&&tabs.length)break; }catch(e){ tabs=null; }
  }
  if(!tabs||!tabs.length){ console.log('could not reach the test browser after 60s');
  // Take the server and the browser down with it. Exiting without this
  // leaks both, and the next run's preflight refuses to start because the
  // ports it needs are held by the run that already gave up.
  try{srv&&srv.kill();}catch(e){} try{ch&&ch.kill();}catch(e){}
  process.exit(1); }
  const ws=new WebSocket(tabs.find(x=>x.type==='page').webSocketDebuggerUrl);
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
    localStorage.setItem('animelist_v4',JSON.stringify([
     {id:'w1',title:'Vinland Saga',status:'watching',kind:'watch',ep:3,epTotal:24,aniId:101348,
      srcUrl:'https://example.com/watch/{title}'}]));
    localStorage.setItem('wl_net_status','approved');
    window.__sent=[];
    window.webkit={messageHandlers:{wl:{postMessage:m=>window.__sent.push(m)}}};
    window.open=()=>{window.__sent.push({type:'window.open'});return null;};
    window.fetch=()=>new Promise(()=>{});`});
  await cmd('Page.navigate',{url:`http://localhost:${port}/index.html?cb=`+Math.random()});
  await wait(4200);
  const isNative=await ev(`IS_NATIVE`);
  const watch=await ev(`(async()=>{window.__sent=[];await watchAnime('w1');
    const f=document.getElementById('pvFrame');
    return {out:window.__sent.some(m=>m.type==='openurl'||m.type==='window.open'),
            framed:!!(f&&f.src&&f.src!=='about:blank'),
            playerOpen:document.getElementById('playerView').classList.contains('on')};})()`);
  // HIS SCREENSHOT, 2026-12-07. Start watching on a show with no site of his
  // own put up the launch card -- "Blue Box Season 2 / Episode 1 -> Miruro" --
  // over a toast reading "That link can't be opened". He had picked Miruro from
  // the chips, so the app knew where it was going and said so; but findUrl()
  // asked only for a site of YOUR OWN and answered 'about:blank' when there was
  // none. The bridge can only open http(s), and nothing checked the answer.
  //
  // The fetch stub is the harness, not the app: this file stubs fetch to never
  // settle, and the web build's route asks the network before it opens anything.
  // Refusing is the honest stand-in for being offline, and it settles, so the
  // press finishes on its own instead of being raced against a timer.
  const bare=await ev(`(async()=>{window.__sent=[];
    try{localStorage.removeItem('stream_src');}catch(e){}
    const old=document.getElementById('launchFX'); if(old)old.remove();
    addCustomService('Anistream','https://anistream.one/watch/{slug}-{anilistid}-episode-{ep}');
    anime.push({id:'b1',title:'Blue Box Season 2',status:'watching',kind:'watch',
                ep:0,epTotal:12,aniId:171018,epTried:1,upd:Date.now()});
    const _f=window.fetch; window.fetch=()=>Promise.reject(new Error('offline'));
    try{ await watchAnime('b1'); }finally{ window.fetch=_f; }
    const u=(window.__sent.find(m=>m.type==='openurl')||{}).url||'';
    return {url:u,http:/^https?:\\/\\//.test(u),blank:/about:blank/.test(u),
            said:(document.querySelector('.toast')||{}).textContent||''};})()`);
  // With genuinely nothing set, the official app asks. That is the two-version
  // split working, and it is a different outcome from handing out a dead link.
  const nothing=await ev(`(async()=>{window.__sent=[];
    try{localStorage.setItem('custom_services','[]');}catch(e){}
    const _f=window.fetch; window.fetch=()=>Promise.reject(new Error('offline'));
    try{ await watchAnime('b1'); }finally{ window.fetch=_f; }
    return {sent:window.__sent.length,said:(document.querySelector('.toast')||{}).textContent||''};})()`);
  // And the other half: a hand-off that IS refused must not be celebrated.
  const refused=await ev(`(()=>{window.__sent=[];
    const old=document.getElementById('launchFX'); if(old)old.remove();
    const said=openExternal('about:blank');
    return {said,sent:window.__sent.length,card:!!document.getElementById('launchFX')};})()`);
  // reading must follow the same rule watching does
  const read=await ev(`(()=>{window.__sent=[];
    const f=document.getElementById('pvFrame'); if(f)f.src='about:blank';
    // A reading source must be SET for a hand-off to be the right outcome. With
    // none, the official app deliberately prompts instead — it ships no reading
    // default, which is the other half of this change.
    anime.push({id:'r1',title:'Some Manga',status:'watching',kind:'read',ep:3,aniId:555,
      srcUrl:'https://example.com/read/{slug}',upd:Date.now()});
    // readManga awaits readerCodes(), and this harness stubs fetch to never
    // resolve — so without this the function hangs before it reaches the handoff.
    window.readerCodes=async()=>({});
    try{readManga('r1',4);}catch(e){}
    return new Promise(r=>setTimeout(()=>r({out:window.__sent.some(m=>m.type==='openurl'||m.type==='window.open'),
            framed:!!(f&&f.src&&f.src!=='about:blank')}),600));})()`);
  const yt=await ev(`(()=>{window.__sent=[];const f=document.getElementById('ytFrame');f.innerHTML='';
    openYT('https://archive.org/embed/whatever','x');
    return {out:window.__sent.some(m=>m.type==='openurl'||m.type==='window.open'),
            iframe:/iframe/i.test(f.innerHTML)};})()`);
  ws.close();ch.kill();srv.kill();
  return {isNative,watch,yt,read,bare,nothing,refused};
}

const app=await run(NATIVE_UA,8965,9505,'wl-nat');
console.log('    official app:', JSON.stringify(app));
t('the build identifies as the app', app.isNative, true);
t('Watch hands the link out', app.watch.out, true);
t('and never loads it in the player frame', app.watch.framed, false);
t('and does not open the in-app player', app.watch.playerOpen, false);
t('with no site of your own, Watch still reaches the one you picked', app.bare.http, true);
t('and never hands the bridge about:blank', app.bare.blank, false);
t('so nothing tells you the link cannot be opened', /can\u2019t be opened|can't be opened/.test(app.bare.said), false);
t('with nothing picked at all it asks, and hands out nothing', app.nothing.sent, 0);
t('and says so plainly', /source/i.test(app.nothing.said), true);
t('a hand-off that is refused says so', app.refused.said, false);
t('and is not celebrated with a launch card', app.refused.card, false);
t('an embed is handed out too', app.yt.out, true);
t('reading hands off as well', app.read.out, true);
t('and does not frame the reader', app.read.framed, false);
t('and no iframe is created for it', app.yt.iframe, false);

const web=await run('',8966,9506,'wl-web');
console.log('    web build:', JSON.stringify(web));
t('the web build is not the app', web.isNative, false);
t('and still frames its embed', web.yt.iframe, true);
console.log('\n'+pass+' passed, '+fail+' failed');
process.exit(fail?1:0);
