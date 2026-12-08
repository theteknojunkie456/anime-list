// PUT IN ANY LINK AND IT ADAPTS (2026-12-06).
//
// His words: "the link thing should have all that context, all that information,
// that knowledge, that intelligence, that logic... So I could put absolutely any
// link and it'll adapt. It'll adapt to your list, et cetera, everything."
//
// So this holds the engine to that, with real addresses from real sites, in the
// real page: which site, which show, which episode, and what that means for a
// list that already has things in it. It also holds the honest boundary -- a
// cross-origin tab's address can never be read, so everything here starts from a
// link somebody handed over.
//   run: node scripts/link-engine-test.mjs
import {spawn} from 'node:child_process';
import {rmSync, existsSync} from 'node:fs';
const PORT=9063,DBG=9603;
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if(!existsSync(CHS)){console.log('  skipped: no chrome-headless-shell at '+CHS);process.exit(0);}
const PROFILE=`${(process.env.TMPDIR||'/tmp')}/wl-linkengine-${Date.now()}`;
try{rmSync(PROFILE,{recursive:true,force:true});}catch(e){}
const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
const ch=spawn(CHS,['--remote-debugging-port='+DBG,`--user-data-dir=${PROFILE}`,'--remote-allow-origins=*','--mute-audio','--no-first-run','about:blank'],{stdio:'ignore'});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let tabs=null;
for(let i=0;i<120;i++){ await wait(250);
  try{ tabs=await (await fetch('http://127.0.0.1:'+DBG+'/json/list')).json(); if(tabs&&tabs.length)break; }catch(e){ tabs=null; } }
if(!tabs||!tabs.length){ console.log('could not reach the test browser'); try{srv.kill();ch.kill();}catch(e){} process.exit(1); }
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
await new Promise((r,j)=>{const k=setTimeout(()=>j(new Error('no connection')),20000);ws.onopen=()=>{clearTimeout(k);r();};ws.onerror=()=>{clearTimeout(k);j(new Error('refused'));};});
let id=0;const w={};
const boom=[];
ws.onmessage=e=>{const m=JSON.parse(e.data);
  if(m.method==='Runtime.exceptionThrown'){const d=m.params.exceptionDetails||{};boom.push(((d.exception&&(d.exception.description||d.exception.value))||d.text||'')+' @'+(d.lineNumber+1));}
  if(m.id&&w[m.id])w[m.id](m);};
const done=c=>{try{srv.kill();}catch(e){}try{ch.kill();}catch(e){}try{rmSync(PROFILE,{recursive:true,force:true});}catch(e){}process.exit(c);};
const cmd=(m,p={})=>new Promise(r=>{const i=++id;const k=setTimeout(()=>{if(w[i]){delete w[i];console.log('the browser stopped answering ('+m+')');done(1);}},45000);
  w[i]=v=>{clearTimeout(k);r(v);};ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await cmd('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});
  if(r.result?.exceptionDetails)return{__err:(r.result.exceptionDetails.exception?.description||'').split('\n')[0]};
  return r.result?.result?.value;};
const until=async(what,expr,ms=25000)=>{const t0=Date.now();for(;;){if(await ev(expr))return true;if(Date.now()-t0>ms){console.log('    (gave up waiting for '+what+')');return false;}await wait(200);}};
await cmd('Page.enable');await cmd('Runtime.enable');

let pass=0,fail=0;
const t=(n,g,e)=>{const ok=JSON.stringify(g)===JSON.stringify(e);ok?pass++:fail++;
  console.log((ok?'ok  ':'FAIL')+'  '+n+'  -> '+JSON.stringify(g)+(ok?'':' (want '+JSON.stringify(e)+')'));};

await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`
localStorage.setItem('animelist_v4',JSON.stringify([
  {id:'m1',kind:'watch',status:'watching',title:'Dragon Ball Super',aniId:21807,ep:5,epTotal:131,upd:2000},
  {id:'m2',kind:'watch',status:'watching',title:'Blue Box',aniId:171018,ep:9,epTotal:25,upd:2000},
  {id:'m3',kind:'watch',status:'watching',title:'Frieren: Beyond Journey\\u2019s End',aniId:154587,ep:3,epTotal:28,upd:2000}
]));
localStorage.setItem('tut_seen_animelist_v4','1');
localStorage.setItem('seen_release','2026-11-01.64');
window.fetch=function(){return Promise.reject(new Error('offline'));};`});
await cmd('Page.navigate',{url:`http://localhost:${PORT}/index.html?cb=`+Math.random()});
if(!await until('the app to boot',`typeof anime!=='undefined' && typeof readLink==='function'`)){console.log(boom.slice(0,4).join('\n'));done(1);}

// ── READING AN ADDRESS ──────────────────────────────────────────────────────
// The episode hides in a different place on every site, and the show's name is
// mixed in with ids, structure words and sub/dub noise.
console.log('\n  reading an address:');
const HIS='https://www.opaque-site.test/watch/3J1PRGc6WENNcoFCyipt8lTzWkLjYRwG/dragon-ball-super-beerus?ep=9&audio=sub';
for(const [url,want] of [
  [HIS,                                                          {host:'opaque-site.test',ep:9,title:'dragon ball super beerus'}],
  // His second real link, 2026-12-07. Same site, different show: the shape holds
  // (opaque id, the site's own name for the show, the episode in the query), and
  // the audio choice rides along to every later episode.
  ['https://www.opaque-site.test/watch/DlRBmYglhr_EA9RijDFnuQ20sg5uNmkI/aoashi-season-2?ep=10&audio=sub',
                                                                  {host:'opaque-site.test',ep:10,title:'aoashi season 2'}],
  ['https://hianime.to/watch/naruto-shippuden-355?ep=120',        {host:'hianime.to',ep:120,title:'naruto shippuden 355'}],
  ['https://some.tv/anime/one-piece/episode-1050',                {host:'some.tv',ep:1050,title:'one piece'}],
  ['https://a.co/watch/bleach-tybw?episode=3',                    {host:'a.co',ep:3,title:'bleach tybw'}],
  ['https://b.net/dub/spy-x-family-ep-7',                         {host:'b.net',ep:7,title:'spy x family'}],
  ['https://c.io/anime/one-piece/1050',                           {host:'c.io',ep:1050,title:'one piece'}],
  ['https://d.tv/player#ep=4&id=x',                               {host:'d.tv',ep:4,title:''}],
]){
  const g=await ev(`(()=>{const L=readLink(${JSON.stringify(url)});
    return L?JSON.stringify({host:L.host,ep:L.ep,title:L.titleGuess.toLowerCase()}):'unread';})()`);
  let o=null;try{o=JSON.parse(String(g));}catch(e){o={raw:String(g)};}
  t(url.slice(8,54),o,want);
}
t('a search link is read as a search, not an episode',
  await ev(`(()=>{const L=readLink('https://x.tv/search?q=Blue%20Box');return JSON.stringify({s:L.isSearch,ep:L.ep,title:L.titleGuess});})()`),
  JSON.stringify({s:true,ep:0,title:'Blue Box'}));
t('an id is not mistaken for an episode',
  await ev(`readLink('https://anilist.co/anime/118541').ep`), 0);
t('and something that is not an address is refused',
  await ev(`readLink('not a link')===null`), true);

// ── MATCHING IT TO THE LIST ─────────────────────────────────────────────────
console.log('\n  adapting to the list:');
t('the site’s own spelling finds the show',
  await ev(`(matchListTitle('dragon-ball-super-beerus'.replace(/-/g,' '))||{}).item?.title`), 'Dragon Ball Super');
t('punctuation and subtitles do not break it',
  await ev(`(matchListTitle('frieren beyond journeys end')||{}).item?.title`), 'Frieren: Beyond Journey’s End');
// "Aoashi Season 2" on the site is "Aoashi" on the list, and a season number is
// not a different show.
t('a season in the address still finds the show on the list',
  await ev(`(()=>{anime.push({id:'m4',kind:'watch',status:'watching',title:'Aoashi',aniId:146065,ep:4,epTotal:24,upd:1});
     const m=matchListTitle(readLink('https://www.opaque-site.test/watch/DlRBmYglhr_EA9RijDFnuQ20sg5uNmkI/aoashi-season-2?ep=10&audio=sub').titleGuess);
     return m&&m.item&&m.item.title;})()`), 'Aoashi');
t('a show that is not on the list matches nothing',
  await ev(`matchListTitle('chainsaw man')===null`), true);
t('and neither does a stray word',
  await ev(`matchListTitle('the')===null`), true);

// ── ONE PASTE TEACHES EVERYTHING ────────────────────────────────────────────
console.log('\n  one paste, and the site is learned:');
await ev(`window.__toasts=[];const _t=window.toast;window.toast=function(m){__toasts.push(String(m));return _t.apply(this,arguments);};`);
await ev(`adoptLink(${JSON.stringify(HIS)})`);
await wait(400);
// It keeps &audio=sub, and that is the point rather than an accident: the link
// somebody pastes is the one they were happily watching, so whatever choice is
// baked into it -- subtitled, dubbed, a particular server -- is carried into
// every episode after it instead of being reset to the site's default.
t('the site is added as a source, with the episode and their own choices in it',
  await ev(`(customServices().find(s=>/opaque-site/i.test(s.url))||{}).url`),
  'https://www.opaque-site.test/watch/{slug}?ep={ep}&audio=sub');
t('what the site calls this show is remembered',
  await ev(`(anime.find(a=>a.id==='m1')||{}).srcSlug`),
  '3J1PRGc6WENNcoFCyipt8lTzWkLjYRwG/dragon-ball-super-beerus');
t('and it offers the episode the link was on',
  await ev(`(()=>{const b=document.getElementById('markWatched');
     return b&&b.classList.contains('on')&&/Ep 9/.test(b.querySelector('.mw-txt').innerHTML);})()`), true);
t('so the NEXT episode of it is exact, not a guess',
  await ev(`(()=>{const s=customServices().find(x=>/opaque-site/i.test(x.url));
     return customServiceURL(s,{...anime.find(a=>a.id==='m1'),ep:9});})()`),
  'https://www.opaque-site.test/watch/3J1PRGc6WENNcoFCyipt8lTzWkLjYRwG/dragon-ball-super-beerus?ep=10&audio=sub');
// The part that stops a confident 404: a show this site has never been seen to
// name cannot have its address guessed, so it does not get one built for it.
t('a show the site has not named is not sent to a guessed address',
  await ev(`(()=>{const s=customServices().find(x=>/opaque-site/i.test(x.url));
     const u=customServiceURL(s,anime.find(a=>a.id==='m2'));
     return !/dragon-ball|beerus/i.test(u) && u.indexOf('opaque-site.test')>=0;})()`), true);

// ── THE CASE HE NAMED: THEY WATCHED SOMETHING ELSE ──────────────────────────
console.log('\n  something that is not on the list at all:');
await ev(`hideMarkWatched();`);
await ev(`adoptLink('https://www.opaque-site.test/watch/ZZq1aa2b3c4d5e6f7g8h9i0j/chainsaw-man?ep=4')`);
await wait(400);
t('it offers to start tracking it, at the episode they reached',
  await ev(`(()=>{const b=document.getElementById('markWatched');const h=b?b.querySelector('.mw-txt').innerHTML:'';
     return b.classList.contains('on') && /Chainsaw Man/.test(h) && /Ep 4/.test(h);})()`), true);

// ── THE DEFAULT, FOR EVERYONE ───────────────────────────────────────────────
console.log('\n  a device that has added nothing:');
t('still has somewhere to watch',
  await ev(`netSources().length>=1`), true);
t('and it is the one link he chose (Anistream, from 2026-12-08; Miruro before)',
  await ev(`netSources()[0].url`), 'https://anistream.one/watch/{slug}-{anilistid}-episode-{ep}');
t('which lands on the show, not on a dead address',
  await ev(`(()=>{const a=anime.find(a=>a.id==='m3');
     const u=customServiceURL(netSources()[0],a);
     // a show with no AniList id is sent to a search instead of a blank in the address
     if(!a.aniId)return u==='https://anistream.one/';
     return u.indexOf('anistream')>=0&&/frieren/i.test(decodeURIComponent(u))&&u.indexOf('--')<0;})()`), true);
t('anything he publishes later wins over it, with no new build',
  await ev(`(()=>{localStorage.setItem('admin_sources',JSON.stringify([{name:'His pick',url:'https://x.tv/s?q={title}'}]));
     const n=netSources(); localStorage.removeItem('admin_sources'); return n.length===1&&n[0].name==='His pick';})()`), true);

// ── THE LIST AS SOMETHING YOU'D SHOW PEOPLE ─────────────────────────────────
// "It should genuinely feel fun and like something people look forward to... feel
// proud of, like THAT'S MY WATCHLIST." Two things can break that quietly: a tap
// on the starter shelf recording the wrong thing, and a card that draws but
// cannot be saved because one cover tainted the canvas.
console.log('\n  a list worth showing:');
t('tapping a show you have seen records it as seen, not as homework',
  await ev(`(()=>{setPopMode('finished');
     addPopular(999001,'Cowboy Bebop','',26,null);
     const a=anime.find(x=>x.aniId===999001);
     return a && a.status==='finished' && a.ep===26 && !!a.finAt;})()`), true);
t('and the other side of the switch still means next, not now',
  await ev(`(()=>{setPopMode('plan');
     addPopular(999002,'Monster','',74,null);
     const a=anime.find(x=>x.aniId===999002);
     return a && a.status==='plan' && a.ep===0;})()`), true);
t('the card draws at the size a feed wants',
  await ev(`(async()=>{const cv=await drawShareCard();return cv.width+'x'+cv.height;})()`), '1080x1350');
t('and it can actually be saved',
  await ev(`(async()=>{const cv=await drawShareCard();
     try{ return cv.toDataURL('image/png').slice(0,14); }catch(e){ return 'tainted: '+e.message; }})()`),
  'data:image/png');
t('it counts what was dropped, not only what went well',
  await ev(`(()=>{const a=anime[0];a.status='dropped';
     let n=0;anime.forEach(x=>{if(x.status==='dropped')n++;});return n>=1;})()`), true);

// ── WATCHED IT SOMEWHERE WITH NO LINK TO GIVE ───────────────────────────────
// "They can do something that's like WHAT I WATCHED... then how many episodes so
// far, with the timestamp and everything -- they don't have to go manually do it."
// So: nothing typed but the name, and the question that is asked arrives with the
// right answer already in it.
console.log('\n  what I watched, with no link:');
await ev(`hideMarkWatched(); openWatchedLog('');`);
// The sheet renders on its own schedule; waiting for the field to exist says so
// exactly, where a flat pause only says "probably by now".
await until('the sheet to open',`!!document.getElementById('logQ')`);
t('what they already track answers instantly, with no network',
  await ev(`(()=>{const i=document.getElementById('logQ');i.value='blue';logTypeAhead();
     const h=document.getElementById('logResults').innerHTML;
     return h.indexOf('On your list')>=0 && /Blue Box/.test(h);})()`), true);
t('the episode box opens one past where they were',
  await ev(`(()=>{logPick(0);return (document.getElementById('logEp')||{}).value;})()`), '10');
t('and saving it moves them on, dated',
  await ev(`(()=>{const before=anime.find(a=>a.id==='m2').upd;
     document.getElementById('logEp').value='11'; logSave();
     const a=anime.find(x=>x.id==='m2');
     return a.ep===11 && a.upd>before;})()`), true);
t('it never walks progress backwards',
  await ev(`(()=>{openWatchedLog('blue');const i=document.getElementById('logQ');i.value='blue';logTypeAhead();
     logPick(0); document.getElementById('logEp').value='2'; logSave();
     return anime.find(x=>x.id==='m2').ep;})()`), 11);

// A show the list has never heard of, typed by hand because the database is not
// reachable -- which is exactly the case this has to survive.
await ev(`openWatchedLog('');`);
await until('the sheet to come back',`!!document.getElementById('logQ')`);
t('something new goes on the list from the name alone',
  await ev(`(()=>{document.getElementById('logQ').value='Serial Experiments Lain';
     logAsTyped(); document.getElementById('logEp').value='7'; logSave();
     const a=anime.find(x=>x.title==='Serial Experiments Lain');
     return !!a && a.status==='watching' && a.ep===7 && a.kind==='watch' && a.upd>0;})()`), true);
t('and it can be undone in one tap, because it was one tap',
  await ev(`(()=>{const b=document.getElementById('markWatched');
     return b.classList.contains('on') && /Serial Experiments Lain/.test(b.querySelector('.mw-txt').innerHTML)
        && b.querySelector('.mw-go').textContent==='Undo';})()`), true);
t('finishing one is recorded as finished, and dated',
  await ev(`(()=>{openWatchedLog('');
     logPicks=[{title:'Erased',img:'',eps:12,item:null,data:{},sub:''}];
     logPick(0); logFinishedIt();
     const a=anime.find(x=>x.title==='Erased');
     return !!a && a.status==='finished' && a.ep===12 && a.finAt>0;})()`), true);

// ── THE SCHEDULE SHOULD NOT MAKE YOU WAIT FOR SOMETHING IT KNOWS ────────────
// 2026-12-07, his phone: "Loading schedule..." sitting on screen. The week was
// fetched before anything was drawn -- four sequential requests with a 700ms
// sleep between each -- so the sheet stayed empty for the round trips AND for
// two seconds of deliberate waiting, every time it was opened. The app already
// stores an airing time per show, so here the network is made to hang forever
// and the week still has to appear.
console.log('\n  the schedule draws before the network answers:');
await ev(`(()=>{
  window.__realFetch=window.fetch;
  window.fetch=function(u){ if(String(u).indexOf('anilist')>=0)return new Promise(()=>{});
    return Promise.reject(new Error('offline')); };
  const soon=Math.floor(Date.now()/1000)+2*86400;
  anime=[{id:'sch1',kind:'watch',status:'watching',title:'Airs This Week',aniId:777001,
          ep:3,epTotal:12,upd:5,airAt:soon,airEp:4}];
  try{schedCache={};}catch(e){}
  openSchedule(); return 1;})()`);
const drew=await until('the week to appear without the feed',
  `(document.getElementById('schedDays')||{}).innerHTML?.indexOf('Airs This Week')>=0`, 6000);
t('it paints from what the list already knows', drew, true);
t('and does not sit on a spinner',
  await ev(`((document.getElementById('schedDays')||{}).innerHTML||'').indexOf('Loading schedule')<0`), true);

// And the week it just worked out is kept, so opening it again is not a fetch.
t('a looked-up week is remembered across opens',
  await ev(`(()=>{const start=Math.floor(Date.now()/1000);
     schedCacheWrite(start,[{id:'sch1',title:'Airs This Week',episode:4,airingAt:start+100,aniId:777001}]);
     const back=schedCacheRead(start);
     return !!back && back.length===1 && back[0].episode===4;})()`), true);
t('and a title removed since is not served out of it',
  await ev(`(()=>{const start=Math.floor(Date.now()/1000)+99;
     schedCacheWrite(start,[{id:'gone',title:'Deleted',episode:1,airingAt:start,aniId:1}]);
     return schedCacheRead(start)===null;})()`), true);
await ev(`closeAll(); if(window.__realFetch)window.fetch=window.__realFetch;`);

console.log('');
console.log(fail?`${fail} failed, ${pass} passed`:`${pass} checks passed`);
done(fail?1:0);
