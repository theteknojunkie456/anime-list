// "Nothing is opening in watchlist, constantly opening a new tab."
//
// Two separate things were doing that. Selecting one of the built-in services
// wrote its URL into the same setting a custom site uses, which made the app
// treat Peacock or Plex as "your own source" and try to FRAME them — sites that
// send headers forbidding exactly that. You got a blank rectangle, an eight
// second wait, and the browser anyway. And the Sources screen never said which
// choice plays in-app, so there was no way to find the one that does.
// run: node scripts/watch-route-test.mjs
import {spawn} from 'node:child_process';
const PORT=8999,DBG=9539;
const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
const ch=spawn((process.env.CHS||process.env.HOME+'/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell'),
 ['--remote-debugging-port='+DBG,`--user-data-dir=${(process.env.TMPDIR||'/tmp')}/wl-route`,
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost','--no-first-run','about:blank'],{stdio:'ignore'});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
// Poll for the debugger instead of guessing how long Chrome needs. A fixed
// sleep made this report ECONNREFUSED on a loaded machine — a failure about the
// harness, dressed as a failure about the app, which is the worst kind to read
// at the bottom of a test run.
let tabs=null;
for(let i=0;i<120;i++){
  await wait(500);
  try{ tabs=await (await fetch('http://127.0.0.1:'+DBG+'/json/list')).json(); if(tabs&&tabs.length)break; }catch(e){ tabs=null; }
}
if(!tabs||!tabs.length){
  console.log('could not reach the test browser after 60s — port '+DBG+' busy, or a stale profile lock');
  try{ch.kill();}catch(e){} try{srv.kill();}catch(e){} process.exit(1);
}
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
localStorage.setItem('animelist_v4',JSON.stringify([
 {id:'a',title:'Frieren',status:'watching',kind:'watch',ep:3,epTotal:28,aniId:154587,upd:Date.now()}]));
localStorage.setItem('wl_net_status','approved');
sessionStorage.setItem('wl_booted','1');
window.__opened=[];
window.open=u=>{window.__opened.push(String(u));return {};};
// The hand-off clicks a real anchor, so recording window.open alone recorded
// nothing and the row read as "never opened".
document.addEventListener('DOMContentLoaded',()=>{
  const real=HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click=function(){
    if(this.target==='_blank'){window.__opened.push(String(this.href));return;}
    return real.call(this);
  };
});
window.fetch=()=>new Promise(()=>{});`});
await cmd('Page.navigate',{url:`http://localhost:${PORT}/index.html?cb=`+Math.random()});
await wait(4200);
let pass=0,fail=0;
const BARE='https://example-stream.test/';
await ev(`window.BARE=${JSON.stringify('https://example-stream.test/')}`);

const t=(n,g,e)=>{const ok=JSON.stringify(g)===JSON.stringify(e);ok?pass++:fail++;
  console.log((ok?'ok  ':'FAIL')+'  '+n.padEnd(58)+JSON.stringify(g)+(ok?'':'  (want '+JSON.stringify(e)+')'));};

// ── a built-in service is a built-in service, selected or not ───────────────
t('nothing selected: a preset is not mistaken for your own site',
  await ev(`(()=>{setSource('');return !!streamSource();})()`), false);
// THE BUILT-IN LIST IS GONE (2026-12-06, his instruction: "just keep it as a
// smart link thing ONLY"). What the checks below were really about survives it:
// a bare address nobody tokenised cannot be played inside the app, and one with
// {ep} in it can. That was never a fact about Peacock; it is a fact about the
// address, and these now say so.
t('no built-in list ships at all', await ev(`WATCH_PRESETS.length`), 0);
t('a bare address is not a site you can play in the app',
  await ev(`(()=>{setSource(BARE);
    return {picked:streamSource()===BARE, framable:/\{ep\}/.test(streamSource())};})()`),
  {picked:true,framable:false});
t('a site you supplied yourself is',
  await ev(`(()=>{setSource('https://my-own-site.example/watch/{slug}/ep-{ep}');
    return !!String(streamSource()).trim()&&/\{ep\}/.test(streamSource());})()`), true);

// ── the player is never opened on a site that refuses to be framed ──────────
t('a bare address goes straight out, with no blank frame first',
  await ev(`(async()=>{setSource(BARE);window.__opened=[];
    const a=anime[0];await watchAnime(a.id,4);
    for(let i=0;i<60&&!window.__opened.length;i++)await new Promise(r=>setTimeout(r,50));
    return {opened:window.__opened.length>=1,
            player:document.getElementById('playerView').classList.contains('on')};})()`),
  {opened:true,player:false});
t('and it is the site it said it would open',
  await ev(`(window.__opened[0]||'').includes('example-stream.test')`), true);

// ── the screen now says which choice plays in-app ──────────────────────────
// Nothing set and nothing to fall back on is the state a fresh device is in, because
// every built-in starts hidden. The screen used to answer it with "Open a site" already
// selected, its sub-line reading "Pick one below first", and nothing below to pick. One
// route out now: the paste box. The modes below are about a source that exists.
// "Nothing set up at all" now has two meanings, and they are different screens.
// A web device always has the network default, so Watch does work and the modes
// are real choices. Hide that too -- which is the native build's permanent
// state, netSources() being empty there -- and there genuinely is nowhere to
// go, so the paste box leads instead.
t('with the default available, Sources shows the choices and the paste box',
  await ev(`(()=>{setSource('');
    openSheet('sourceSheet');renderSource();
    return {paste:!!document.getElementById('srcQuickIn'),
            choices:[...document.querySelectorAll('#sourceBody .src-choice .src-name')].length};})()`),
  {paste:true,choices:3});
t('and with nowhere to go at all, it leads with the paste box, not an empty choice',
  await ev(`(()=>{setSource('');
    const def=(netSources()[0]||{}).name;
    if(def&&!isHiddenSrc(def))toggleHiddenSrc(def);
    renderSource();
    const out={paste:!!document.getElementById('srcQuickIn'),
            choices:[...document.querySelectorAll('#sourceBody .src-choice .src-name')].length};
    if(def&&isHiddenSrc(def))toggleHiddenSrc(def);
    renderSource();
    return out;})()`),
  {paste:true,choices:0});
// and the moment one exists, the modes are choices rather than a buried fold
t('Sources offers playing inside the app as a choice, not a buried fold',
  await ev(`(()=>{setSource(BARE);openSheet('sourceSheet');renderSource();
    return [...document.querySelectorAll('#sourceBody .src-choice .src-name')].map(x=>x.textContent);})()`),
  ['Open a site','Play inside WatchList','Ask me each time']);
t('and says plainly that a bare address opens a tab, naming the site',
  await ev(`(()=>{setSource('');setSource(BARE);renderSource();
    return document.querySelector('#sourceBody .src-choice .src-sub').textContent;})()`),
  'Goes to example-stream.test, in a new tab');
t('the mark sits on "Open a site" while that is what happens',
  await ev(`(()=>{setSource('');setSource(BARE);renderSource();
    const on=[...document.querySelectorAll('#sourceBody .src-choice.on .src-name')].map(x=>x.textContent);
    return on;})()`), ['Open a site']);
t('and moves to in-app playback once you have supplied a site',
  await ev(`(()=>{setSource('https://my-own-site.example/watch/{slug}/ep-{ep}');renderSource();
    return [...document.querySelectorAll('#sourceBody .src-choice.on .src-name')].map(x=>x.textContent);})()`),
  ['Play inside WatchList']);
t('a bare address does NOT claim in-app playback',
  await ev(`(()=>{setSource('');setSource(BARE);renderSource();
    return [...document.querySelectorAll('#sourceBody .src-choice.on .src-name')].map(x=>x.textContent);})()`),
  ['Open a site']);
// The paste box used to live in a separate fold headed "Use a site of your own",
// reachable both from that fold and from this choice: one job, two doors. It is
// inside the choice now, so there is nothing to open — it is simply there, and
// the choice puts the cursor in it.
t('the setup sits inside the choice it belongs to, not in a second place',
  await ev(`(()=>{renderSource();
    const own=[...document.querySelectorAll('#sourceBody .src-choice')]
      .find(c=>/Play inside WatchList/.test(c.textContent));
    return {inside:!!(own&&own.querySelector('#srcQuickIn')),
            folds:document.querySelectorAll('#sourceBody .src-fold[data-fold=\"own\"]').length};})()`),
  {inside:true,folds:0});
t('it stays out of the way until that choice is the one being made',
  await ev(`(()=>{setSource('');setSource(BARE);renderSource();
    const own=[...document.querySelectorAll('#sourceBody .src-choice')]
      .find(c=>/Play inside WatchList/.test(c.textContent));
    return getComputedStyle(own.querySelector('.src-own')).display;})()`), 'none');
t('and is simply there once it is',
  await ev(`(()=>{setSource('https://my-own-site.example/watch/{slug}/ep-{ep}');renderSource();
    const own=[...document.querySelectorAll('#sourceBody .src-choice')]
      .find(c=>/Play inside WatchList/.test(c.textContent));
    return getComputedStyle(own.querySelector('.src-own')).display;})()`), 'block');
t('and the choice puts the cursor in it',
  await ev(`(async()=>{setSource('');renderSource();openOwnSource();
    await new Promise(r=>setTimeout(r,400));
    return document.activeElement&&document.activeElement.id;})()`), 'srcQuickIn');
// HIS SCREENSHOT, 2026-12-07. The screen read "Open a site — Goes to Miruro"
// while the preview two cards below said Watch would open https://anineko.to,
// and the preview was the honest one: a source you chose beats the fallback,
// and this line asked the fallback first.
t('the line names the site Watch will actually open, not the fallback',
  await ev(`(()=>{ addCustomService('Fallback','https://fallback.test/watch/{slug}?ep={ep}');
     setSource(''); setSource(BARE); renderSource();
     return document.querySelector('#sourceBody .src-choice .src-sub').textContent;})()`),
  'Goes to example-stream.test, in a new tab');
// And a bare address that this app DOES know gets the site's own search rather
// than its front page -- streamURL() returned a tokenless source untouched.
t('a bare address this app knows becomes that site\u2019s search',
  await ev(`(()=>{ setSource(''); setSource('https://hianime.to');
     return (streamURL(anime[0],3)||{}).url;})()`),
  'https://hianime.to/search?keyword='+encodeURIComponent(await ev(`anime[0].title`)));
t('and one it does not know is still opened as given',
  await ev(`(()=>{ setSource(''); setSource('https://nobody-taught-this.test/');
     return (streamURL(anime[0],3)||{}).url;})()`),
  'https://nobody-taught-this.test/');

t('"Ask me each time" still wins the mark when it is on',
  await ev(`(()=>{setNoSource();renderSource();
    return [...document.querySelectorAll('#sourceBody .src-choice.on .src-name')].map(x=>x.textContent);})()`),
  ['Ask me each time']);

// HIS SCREEN RECORDING, 2026-12-07. Start watching on Blue Box Season 2 opened
// the in-app browser and left it black for the whole four seconds, with nothing
// but a Done button. The saved source was anineko.to, which stopped answering —
// it hangs rather than refusing, so there is no error to show and no page to
// draw. A setting that can only ever do that is not kept.
t('a saved address at a site that is gone is let go',
  await ev(`(()=>{ setSource('https://anineko.to'); return streamSource(); })()`), '');
t('and it is cleared, not just ignored, so it cannot come back',
  await ev(`(()=>{ setSource('https://anineko.to'); streamSource();
     return localStorage.getItem('stream_src')||''; })()`), '');
t('Watch then goes somewhere real instead of the dead site',
  await ev(`(()=>{ setSource('https://anineko.to');
     return /anineko/.test((streamURL(anime[0],3)||{}).url||'') ? 'still the dead site' : 'somewhere else'; })()`),
  'somewhere else');
t('a pin on one show at the same dead site goes too',
  await ev(`(()=>{ setSource(''); return effectiveSource({srcUrl:'https://anineko.to/watch/x?ep=1'}); })()`), '');
t('a site that is still there is left exactly alone',
  await ev(`(()=>{ setSource(BARE); return streamSource(); })()`), await ev('BARE'));

// "i pressed blue box why'd it take me here" -- miruro's search page, 2026-12-07.
// It is the right place to go and the app never said so.
t('landing on a site\u2019s search says why, and what fixes it',
  await ev(`(()=>{ const a=anime[0];
    const u=fillSourceTokens(siteRuleFor('https://hianime.to/'),a,1);
    return {search:wentToSearch(a,u), episode:wentToSearch(a,'https://hianime.to/watch/abc?ep=1')};})()`),
  {search:true,episode:false});

// "i need the episode, not the search bruh" + "the history should save".
// miruro's address for a show is a random 32-character id, so the app cannot
// work it out -- but the person standing on the page can hand it over, and then
// Watch opens the episode and the site keeps the place.
t('coming back from a search asks for the address instead of nothing',
  await ev(`(()=>{ const a=anime[0]; delete a.srcUrl; hideMarkWatched();
    armExternalWatch(a,1,true); settleExternalWatch();
    const bar=document.getElementById('markWatched');
    return {open:bar.classList.contains('on'),
            btn:bar.querySelector('.mw-go').textContent,
            asks:/paste its address/i.test(bar.querySelector('.mw-txt').textContent)};})()`),
  {open:true,btn:'Paste',asks:true});
t('and once pinned, Watch opens that show’s own address, episode and all',
  await ev(`(()=>{ const a=anime[0]; delete a.srcUrl;
    pinURL(a,'https://www.opaque-site.test/watch/xwihANStirjP8A22XOxxXqqCddztkM7X/'+streamSlug(a.title)+'?ep=1');
    const u=(streamURL(a,7)||{}).url||'';
    return {kept:u.indexOf('/watch/xwihANStirjP8A22XOxxXqqCddztkM7X/')>0, ep:/[?&]ep=7$/.test(u)};})()`),
  {kept:true,ep:true});
t('a pasted Miruro address is not kept: the site is retired',
  await ev(`(()=>{ const a=anime[0]; const keep=a.srcUrl;
    pinURL(a,'https://www.miruro.tv/watch/xwihANStirjP8A22XOxxXqqCddztkM7X/x?ep=1');
    const gone=effectiveSource(a).indexOf('miruro')<0; a.srcUrl=keep; return gone;})()`), true);
t('a show that already has its address is not asked again',
  await ev(`(()=>{ const a=anime[0]; hideMarkWatched();
    armExternalWatch(a,1,true); settleExternalWatch();
    return document.getElementById('markWatched').classList.contains('on');})()`), false);
await ev(`(()=>{delete anime[0].srcUrl;hideMarkWatched();})()`);

console.log('\n'+pass+' passed, '+fail+' failed');
ws.close();ch.kill();srv.kill();process.exit(fail?1:0);
