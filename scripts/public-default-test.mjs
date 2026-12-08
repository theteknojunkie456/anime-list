// ON THE PUBLIC WEB BUILD ANISTREAM IS WHAT WATCH OPENS, whatever sites were added
// before it. Miruro and Reanime address a show by an id of their own, so they were
// winning by being first and could only reach a search or a dead page.
//
// run: node scripts/public-default-test.mjs
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
const PORT=8994,DBG=9534;
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if(!existsSync(CHS)){console.log('  skipped: no chrome-headless-shell at '+CHS);process.exit(0);}
const PROFILE=`${process.env.TMPDIR||'/tmp'}/wl-pubdef`;
const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
const ch=spawn(CHS,['--remote-debugging-port='+DBG,`--user-data-dir=${PROFILE}`,'--mute-audio','--host-resolver-rules=MAP wl-public.test 127.0.0.1','about:blank'],{stdio:'ignore'});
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

const until=async(expr,tries=80)=>{for(let i=0;i<tries;i++){if(await ev(expr))return true;await wait(100);}return false;};
await cmd('Page.enable');await cmd('Runtime.enable');
await cmd('Storage.clearDataForOrigin',{origin:'http://wl-public.test:'+PORT,storageTypes:'all'});
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`
  localStorage.setItem('animelist_v4',JSON.stringify([{id:'a2',title:'Blue Box',status:'watching',kind:'watch',ep:0,epTotal:25,aniId:171018}]));
  localStorage.setItem('seen_tut','1');
  localStorage.setItem('stream_src','https://www.miruro.tv/search?query={queryplus}');
  localStorage.setItem('custom_services',JSON.stringify([{id:'c1',name:'Miruro',url:'https://www.miruro.tv/search?query={queryplus}'},{id:'c2',name:'Reanime',url:'https://reanime.cz/watch/{slug}?ep={ep}'}]));
  window.fetch=()=>Promise.reject(new Error('offline'));`});
await cmd('Page.navigate',{url:'http://wl-public.test:'+PORT+'/index.html?cb='+Math.random()});
await until(`typeof findUrl==='function'`,120);
t('this really is the public build', await ev(`V1_PUBLIC`), true);
t('a saved Miruro source no longer decides', await ev(`/anistream\\.one\\/watch\\/blue-box-171018-episode-/.test(findUrl(anime[0]))`), true);
t('the default for Sources is Anistream', await ev(`freeDefault().name`), 'Anistream');
t('Watch builds the episode, not a search', await ev(`findUrl(anime[0])`), 'https://anistream.one/watch/blue-box-171018-episode-1');
// the web Sources screen: two answers, and Miruro nowhere
await ev(`openSources(0)`);
await until(`!!document.querySelector('#sourceBody .src-choice')`);
const txt=await ev(`document.getElementById('sourceBody').innerText`);
t('Sources names Anistream as what Watch opens', /Anistream/.test(txt)&&/When you tap Watch/.test(txt), true);
t('and offers one alternative: your own site', /Your own site/.test(txt), true);
t('the official-app choices are not on the web screen', /Ask me each time|Play inside WatchList/.test(txt), false);
t('Miruro is gone from the screen', /miruro/i.test(txt), false);
t('Sources is reachable from Settings and the nav', await ev(`getComputedStyle(document.getElementById('nav-sources')).display!=='none'`), true);
// a site of your own still wins once chosen
await ev(`setSource('https://example-site.test/watch/{slug}/ep-{ep}')`);
t('a site you chose is what Watch opens', await ev(`findUrl(anime[0]).startsWith('https://example-site.test/watch/')`), true);
await ev(`setSource('')`);
t('and choosing Anistream again puts it back', await ev(`findUrl(anime[0])`), 'https://anistream.one/watch/blue-box-171018-episode-1');
// "i'm pressing diff episodes for charlotte and it keeps taking me to episode 13"
// (2026-12-08). A finished show: every tile opened the last episode, because the
// web route always asked for the next unwatched one and ignored the tap.
await ev(`anime.push({id:'c1',title:'Charlotte',status:'finished',kind:'watch',ep:13,epTotal:13,aniId:20997,adultChk:1,epTried:1,svcTried:1});
  window.__opened=[];const _c=HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click=function(){ if(this.target==='_blank'){window.__opened.push(String(this.href));return;} return _c.call(this); };
  window.open=function(u){window.__opened.push(String(u));return {closed:false,focus(){} ,location:{}};};`);
const press=async ep=>{await ev(`window.__opened=[];watchEpAt('c1',${ep})`);await until(`window.__opened.length>0`,60);return ev(`window.__opened[0]||'nothing opened'`);};
t('tapping episode 4 of a finished show opens episode 4', await press(4), 'https://anistream.one/watch/charlotte-20997-episode-4');
t('tapping episode 1 opens episode 1', await press(1), 'https://anistream.one/watch/charlotte-20997-episode-1');
t('and the last one still opens the last one', await press(13), 'https://anistream.one/watch/charlotte-20997-episode-13');
t('tapping an old episode does not move your place back', await ev(`anime.find(a=>a.id==='c1').ep`), 13);
await ev(`setSource('https://example-site.test/watch/{slug}/ep-{ep}')`);
t('a site of your own gets the tapped episode too', await press(5), 'https://example-site.test/watch/charlotte/ep-5');
await ev(`setSource('')`);
console.log(`${pass} passed, ${fail} failed`);
srv.kill();ch.kill();process.exit(fail?1:0);
