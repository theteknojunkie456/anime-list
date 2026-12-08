// THE EPISODE LIST DOES NOT WAIT FOR ANILIST. (harness shared with list-home-test) localStorage is full of the list, so a key
// or a setting saved after it would fail without a word and be gone on the next
// launch. The list has to move to IndexedDB, the setting has to land, and both
// have to be there after a reopen.
//
// run: node scripts/eps-now-test.mjs
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
const PORT=8989,DBG=9543;
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if(!existsSync(CHS)){console.log('  skipped: no chrome-headless-shell at '+CHS);process.exit(0);}
const PROFILE=`${process.env.TMPDIR||'/tmp'}/wl-epsnow`;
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
const until=async(expr,tries=120)=>{for(let i=0;i<tries;i++){if((await ev(expr))===true)return true;await wait(100);}return false;};
const boot=async()=>{ for(let i=0;i<120;i++){ await wait(250); if((await ev(`typeof listInIDB==='function'&&typeof restoreFromIDB==='function'&&typeof render==='function'&&document.readyState==='complete'`))===true)break; } };

await cmd('Page.enable');await cmd('Runtime.enable');
await cmd('Storage.clearDataForOrigin',{origin:'http://localhost:'+PORT,storageTypes:'all'});
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`
  try{localStorage.setItem('seen_tut','1');}catch(e){}
  window.fetch=()=>Promise.reject(new Error('offline'));`});
await cmd('Page.navigate',{url:'http://localhost:'+PORT+'/index.html?cb='+Math.random()});
await boot();


// AniList is unreachable for the whole run (fetch rejects), which is the state his
// phone was in: a title page with no episodes on it at all.
await ev(`anime=[{id:'k1',title:'Saiki K',status:'plan',kind:'watch',ep:0,epTotal:120,aniId:21804},{id:'k2',title:'No Id Show',status:'watching',kind:'watch',ep:3,epTotal:12}];listUntrusted=false;save();render();1`);
await ev(`openDetail('k1');1`);
t('the episodes are listed with AniList unreachable', await until(`document.querySelectorAll('#dtRich .dt-eps .dt-ep').length>=8`), true);
t('they stay after the request fails', await ev(`new Promise(r=>setTimeout(()=>r(document.querySelectorAll('#dtRich .dt-eps .dt-ep').length>=8),0))`), true);
t('the first one is marked as next', await ev(`document.querySelector('#dtRich .dt-eps .dt-ep.next .dt-ep-n').textContent`), '1');
t('a long show offers a jump box', await ev(`!!document.querySelector('#dtRich .dt-ep-jump')`), true);
t('tapping episode 5 asks for episode 5', await ev(`(()=>{let got=null;const o=watchAnime;watchAnime=(id,ep)=>{got=[id,ep];};document.querySelectorAll('#dtRich .dt-eps .dt-ep')[4].click();watchAnime=o;return got;})()`), ['k1',5]);
t('no spinner is left where the episodes go', await ev(`!document.querySelector('#dtRich .dt-rich-load')`), true);
await ev(`openDetail('k2');1`);
t('a show with no AniList id lists its episodes too', await until(`detailId==='k2'&&document.querySelectorAll('#dtRich .dt-eps .dt-ep').length>=8&&document.querySelector('#dtRich .dt-eps .dt-ep.next .dt-ep-n').textContent==='4'`), true);
// and the last real answer is kept on the device, so the next open paints it without the network
await ev(`idbSet('rich:21804',JSON.stringify({at:Date.now(),d:{episodes:120,description:'A pink-haired psychic wants a quiet life.',streamingEpisodes:[]}})).then(()=>{Object.keys(_richCache).forEach(k=>delete _richCache[k]);openDetail('k1');return 1;})`);
t('a saved answer paints with the network down', await until(`/pink-haired psychic/.test((document.getElementById('dtRich')||{}).textContent||'')`), true);
console.log(`\n${pass} passed, ${fail} failed`);
try{ws.close();}catch(e){}try{srv.kill();}catch(e){}try{ch.kill();}catch(e){}
process.exit(fail?1:0);

