// A SHOW'S OWN ANILIST ID, SITTING INSIDE AN ADDRESS.
//
// He pasted an episode address from anistream.one:
//   https://anistream.one/watch/attack-on-titan-16498-episode-1
// "attack-on-titan" is the title. 16498 is Attack on Titan's AniList id, which
// this app already stores as a.aniId for every show. So the address is fully
// derivable -- /watch/{slug}-{anilistid}-episode-{ep} -- and teaching it from one
// paste should work for every other show.
//
// The trap is the number. Read as part of the name it is hardcoded into the
// template, and then every show opens Attack on Titan: the same failure as a
// site that addresses shows by an id of its own, except this one would look
// like it worked on the very show it was taught with.
//
// run: node scripts/id-in-address-test.mjs
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
const PORT=8995,DBG=9535;
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if(!existsSync(CHS)){console.log('  skipped: no chrome-headless-shell at '+CHS);process.exit(0);}
const PROFILE=`${process.env.TMPDIR||'/tmp'}/wl-idaddr`;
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

await cmd('Page.enable');await cmd('Runtime.enable');
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`
  localStorage.setItem('animelist_v4',JSON.stringify([{id:'a1',title:'Attack on Titan',status:'watching',kind:'watch',ep:0,epTotal:25,aniId:16498},{id:'a2',title:'Blue Box',status:'watching',kind:'watch',ep:0,epTotal:25,aniId:171018}]));
  localStorage.setItem('seen_tut','1');
  window.fetch=()=>Promise.reject(new Error('offline'));`});
await cmd('Page.navigate',{url:'http://localhost:'+PORT+'/index.html?cb='+Math.random()});
for(let i=0;i<120;i++){ await wait(250); if(await ev(`typeof templatizeSearchURL==='function'&&typeof fillSourceTokens==='function'`))break; }

const PASTED='https://anistream.one/watch/attack-on-titan-16498-episode-1';
const AOT=`{id:'a1',title:'Attack on Titan',status:'watching',kind:'watch',ep:0,epTotal:25,aniId:16498}`;
const BLUE=`{id:'a2',title:'Blue Box',status:'watching',kind:'watch',ep:0,epTotal:25,aniId:171018}`;

// what the recogniser makes of it today, on the show it was copied from
console.log('   template read from the paste:',await ev(`templatizeSearchURL(${JSON.stringify(PASTED)},${AOT})`));
console.log('   (and without the show):      ',await ev(`templatizeSearchURL(${JSON.stringify(PASTED)})`));

t('the number that is the show’s AniList id becomes {anilistid}, not text',
  await ev(`(()=>{const tpl=templatizeSearchURL(${JSON.stringify(PASTED)},${AOT});return /\\{anilistid\\}/i.test(tpl)&&!/16498/.test(tpl);})()`), true);
t('and the episode becomes {ep}',
  await ev(`/episode-\\{ep\\}$/.test(templatizeSearchURL(${JSON.stringify(PASTED)},${AOT}))`), true);
t('a DIFFERENT show then opens its own address, not Attack on Titan’s',
  await ev(`(()=>{const tpl=templatizeSearchURL(${JSON.stringify(PASTED)},${AOT});
     return fillSourceTokens(tpl,${BLUE},3);})()`),
  'https://anistream.one/watch/blue-box-171018-episode-3');
t('and the show it was copied from still opens itself',
  await ev(`(()=>{const tpl=templatizeSearchURL(${JSON.stringify(PASTED)},${AOT});
     return fillSourceTokens(tpl,${AOT},1);})()`),
  PASTED);

// a number that is NOBODY'S id is the site's own, and stays untouched
t('a number that belongs to no show is left alone',
  await ev(`templatizeSearchURL('https://example-stream.test/watch/some-show-99999-episode-1')`),
  'https://example-stream.test/watch/some-show-99999-episode-1');
// the Sources box has no show to hand over: it finds the owner in the list
t('with no show handed over, the list supplies the owner of the number',
  await ev(`/\\{anilistid\\}/.test(templatizeSearchURL(${JSON.stringify(PASTED)}))`), true);
// and an address that carries no id at all is unaffected
t('an ordinary slug-and-episode address is read as before',
  await ev(`templatizeSearchURL('https://x.test/watch/tomo-chan-is-a-girl/ep-7')`),
  'https://x.test/watch/{slug}/ep-{ep}');

// THE SHIPPED DEFAULT, which is the same address taught in advance.
t('a show with an AniList id goes straight to its episode on the default',
  await ev(`customServiceURL(DEFAULT_SRC,${BLUE})`),
  'https://anistream.one/watch/blue-box-171018-episode-1');
t('and to the episode that was asked for, when one was',
  await ev(`customServiceURL(DEFAULT_SRC,${BLUE},3)`),
  'https://anistream.one/watch/blue-box-171018-episode-3');
t('a title typed in by hand has no id yet, so it gets the site, not a broken address',
  await ev(`customServiceURL(DEFAULT_SRC,{id:'t',title:'Dandadan',kind:'watch',status:'watching',ep:0},1)`),
  'https://anistream.one/');
t('and nobody else\u2019s source is rewritten: theirs gets its own front page',
  await ev(`customServiceURL({name:'Theirs',url:'https://theirs.test/watch/{anilistid}'},{id:'t',title:'X',kind:'watch'},1)`),
  'https://theirs.test/');

console.log('\n'+pass+' passed, '+fail+' failed');
ws.close();ch.kill();srv.kill();process.exit(fail?1:0);
