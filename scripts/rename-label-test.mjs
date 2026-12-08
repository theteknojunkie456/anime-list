// A NAME YOU GIVE A SHOW IS A LABEL (2026-12-08, his words: "it should just be
// face value only not like when you play it so nothing gets messed up").
// Renaming a matched show changes what the list says; the address Watch builds
// keeps using the name the show had.
//
// run: node scripts/rename-label-test.mjs
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
const PORT=8992,DBG=9532;
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if(!existsSync(CHS)){console.log('  skipped: no chrome-headless-shell at '+CHS);process.exit(0);}
const PROFILE=`${process.env.TMPDIR||'/tmp'}/wl-rename`;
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
  if(!sessionStorage.getItem('seeded')){sessionStorage.setItem('seeded','1');
  localStorage.setItem('animelist_v4',JSON.stringify([
    {id:'a1',title:'Blue Box',status:'watching',kind:'watch',ep:0,epTotal:25,aniId:171018,adultChk:1},
    {id:'a2',title:'Dandadn',status:'watching',kind:'watch',ep:0,epTotal:12,adultChk:1}]));
  localStorage.setItem('seen_tut','1');}
  window.fetch=()=>Promise.reject(new Error('offline'));`});
await cmd('Page.navigate',{url:'http://wl-public.test:'+PORT+'/index.html?cb='+Math.random()});
await until(`typeof submitForm==='function'&&typeof anime!=='undefined'&&anime.length===2`,150);
const before=await ev(`findUrl(anime.find(a=>a.id==='a1'))`);
t('before the rename, Watch opens the show by its name', before, 'https://anistream.one/watch/blue-box-171018-episode-1');
const rename=async(id,to)=>{await ev(`editItem(${JSON.stringify(id)})`);await until(`document.getElementById('fTitle').value.length>0`);
  await ev(`(async()=>{document.getElementById('fTitle').value=${JSON.stringify(to)};await submitForm();})()`);};
await rename('a1','my comfort show');
t('the list shows the new name', await ev(`anime.find(a=>a.id==='a1').title`), 'my comfort show');
t('the name it had is kept for links', await ev(`anime.find(a=>a.id==='a1').srcTitle`), 'Blue Box');
t('Watch opens exactly what it opened before', await ev(`findUrl(anime.find(a=>a.id==='a1'))`), before);
t('a search-style address uses the real name too', await ev(`fillSourceTokens('https://s.test/?q={title}&p={queryplus}',anime.find(a=>a.id==='a1'),1)`), 'https://s.test/?q=Blue%20Box&p=blue+box');
t('the new name is not flagged as a mistake to fix', await ev(`(anime.find(a=>a.id==='a1').titleEn='Blue Box',canonTitle(anime.find(a=>a.id==='a1')))`), '');
await rename('a1','second name');
t('renaming again keeps the first real name', await ev(`anime.find(a=>a.id==='a1').srcTitle`), 'Blue Box');
await rename('a1','Blue Box');
t('renaming it back leaves nothing behind', await ev(`'srcTitle' in anime.find(a=>a.id==='a1')`), false);
await rename('a2','Dandadan');
t('a show not matched yet is renamed for real, so the fix can find it', await ev(`JSON.stringify([anime.find(a=>a.id==='a2').title,anime.find(a=>a.id==='a2').srcTitle||''])`), '["Dandadan",""]');
console.log(`${pass} passed, ${fail} failed`);
srv.kill();ch.kill();process.exit(fail?1:0);
