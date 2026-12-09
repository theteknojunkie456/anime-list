// THE PICKER DOES NOT OFFER WHAT IS ALREADY WATCHED. (harness shared with list-home-test) localStorage is full of the list, so a key
// or a setting saved after it would fail without a word and be gone on the next
// launch. The list has to move to IndexedDB, the setting has to land, and both
// have to be there after a reopen.
//
// run: node scripts/pick-done-test.mjs
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
const PORT=8986,DBG=9546;
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if(!existsSync(CHS)){console.log('  skipped: no chrome-headless-shell at '+CHS);process.exit(0);}
const PROFILE=`${process.env.TMPDIR||'/tmp'}/wl-pickdone`;
const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
const ch=spawn(CHS,['--host-resolver-rules=MAP wl-public.test 127.0.0.1','--remote-debugging-port='+DBG,`--user-data-dir=${PROFILE}`,'--mute-audio','about:blank'],{stdio:'ignore'});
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
const until=async(expr,tries=120)=>{for(let i=0;i<tries;i++){if((await ev(expr))===true)return true;await wait(100);}return false;};
const boot=async()=>{ for(let i=0;i<120;i++){ await wait(250); if((await ev(`typeof listInIDB==='function'&&typeof restoreFromIDB==='function'&&typeof render==='function'&&document.readyState==='complete'`))===true)break; } };

await cmd('Page.enable');await cmd('Runtime.enable');
await cmd('Storage.clearDataForOrigin',{origin:'http://localhost:'+PORT,storageTypes:'all'});
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`
  try{localStorage.setItem('seen_tut','1');}catch(e){}
  window.fetch=()=>Promise.reject(new Error('offline'));`});
await cmd('Page.navigate',{url:'http://localhost:'+PORT+'/index.html?cb='+Math.random()});
await boot();


// His phone, 2026-12-09: "Watch this" offered Vinland Saga, "24 of 24 in, 0 left", with Start under it.
await ev(`anime=[{id:'v1',title:'Vinland Saga',status:'watching',kind:'watch',ep:24,epTotal:24,aniScore:87},{id:'b1',title:'Blue Box',status:'watching',kind:'watch',ep:3,epTotal:12},{id:'p1',title:'Planned One',status:'plan',kind:'watch',ep:0,epTotal:12},{id:'o1',title:'Ongoing',status:'watching',kind:'watch',ep:40}];listUntrusted=false;save();render();1`);
t('a fully watched show is not offered', await ev(`pkCandidates('any').map(a=>a.id).sort().join()`), 'b1,o1,p1');
t('nor under Short', await ev(`pkCandidates('short').some(a=>a.id==='v1')`), false);
t('a show with no known total is still offered', await ev(`pkCandidates('any').some(a=>a.id==='o1')`), true);
// the web version: Read is there, and it opens the link pasted for the series in its own page
await cmd('Page.navigate',{url:'http://wl-public.test:'+PORT+'/index.html?cb='+Math.random()});
await boot();
await ev(`window.fetch=(u)=>String(u).indexOf('/chapters')>=0?Promise.resolve(new Response(JSON.stringify({latest:64}),{headers:{'Content-Type':'application/json'}})):Promise.reject(new Error('offline'));window.__out=[];openExternal=(u)=>{window.__out.push(u);};anime=[{id:'m1',title:'Some Manhwa',status:'watching',kind:'read',ep:1,aniId:170000,srcUrl:'https://reader.test/series/some-manhwa/chapter-{ch}'},{id:'m2',title:'No Link Yet',status:'watching',kind:'read',ep:0}];listUntrusted=false;save();render();openDetail('m1');1`);
t('this is the web version', await ev(`V1_PUBLIC`), true);
t('the Read button shows', await until(`(()=>{const b=document.querySelector('.dt-watch[onclick*="readManga"]');return !!b&&getComputedStyle(b).display!=='none'&&b.getBoundingClientRect().height>20;})()`,60), true);
t('the chapters are listed', await until(`document.querySelectorAll('#dtChapters .dt-ch').length>=8&&getComputedStyle(document.querySelector('#dtChapters .dt-ch')).display!=='none'`,80), true);
await ev(`document.querySelectorAll('#dtChapters .dt-ch')[4].click();1`);
t('tapping chapter 5 opens chapter 5 of the pinned link', await until(`window.__out.some(u=>/reader\\.test\\/series\\/some-manhwa\\/chapter-5$/.test(u))`,60), true);
t('in its own page, not framed inside the app', await ev(`!document.getElementById('playerView').classList.contains('on')`), true);
await ev(`window.__out=[];openDetail('m2');1`);
await until(`detailId==='m2'&&!!document.querySelector('.dt-watch[onclick*="readManga"]')`,60);
await ev(`document.querySelector('.dt-watch[onclick*="readManga"]').click();1`);
t('with no link it opens the place to paste one', await until(`(document.getElementById('dtPin')||{style:{}}).style.display==='block'&&window.__out.length===0`,60), true);
console.log(`\n${pass} passed, ${fail} failed`);
try{ws.close();}catch(e){}try{srv.kill();}catch(e){}try{ch.kill();}catch(e){}
process.exit(fail?1:0);

