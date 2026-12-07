// CAN A USER ACTUALLY WATCH ANYTHING? (2026-12-06)
//
// His report: "many complaints... they're trying to watch stuff, nothing is working".
// Measured on the live site, on a clean phone profile: WATCH_PRESETS 8, the seeded
// hidden list 48, and watchServices() returning ZERO. The per-title Watch sheet was
// empty for everybody on the web app, because three things lined up:
//
//   - seedHiddenDefaults() hid every built-in name, presets included;
//   - the admin's published list, which is what was supposed to unhide them, is
//     deliberately not used on the public build (V1_PUBLIC -> reco = []);
//   - and a new device has no custom services of its own.
//
// So this test holds the floor: a fresh device, with nothing configured and no
// network, must still be offered somewhere to watch. It also holds the repair --
// a device carrying the old v1 seed has to come back on its own, because the v1
// flag means the seed never runs again.
//   run: node scripts/watch-sheet-test.mjs
import {spawn} from 'node:child_process';
import {rmSync, existsSync} from 'node:fs';
const PORT=9061,DBG=9601;
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if(!existsSync(CHS)){console.log('  skipped: no chrome-headless-shell at '+CHS);process.exit(0);}
const PROFILE=`${(process.env.TMPDIR||'/tmp')}/wl-watchsheet-${Date.now()}`;
try{rmSync(PROFILE,{recursive:true,force:true});}catch(e){}
const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
const ch=spawn(CHS,['--remote-debugging-port='+DBG,`--user-data-dir=${PROFILE}`,'--remote-allow-origins=*','--mute-audio','--no-first-run','about:blank'],{stdio:'ignore'});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let tabs=null;
for(let _i=0;_i<120;_i++){ await wait(250);
  try{ tabs=await (await fetch('http://127.0.0.1:'+DBG+'/json/list')).json(); if(tabs&&tabs.length)break; }catch(e){ tabs=null; } }
if(!tabs||!tabs.length){ console.log('could not reach the test browser'); try{srv.kill();ch.kill();}catch(e){} process.exit(1); }
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
await new Promise((r,j)=>{const k=setTimeout(()=>j(new Error('no connection')),20000);ws.onopen=()=>{clearTimeout(k);r();};ws.onerror=()=>{clearTimeout(k);j(new Error('refused'));};});
let id=0;const w={};
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&w[m.id])w[m.id](m);};
const done=(code)=>{try{srv.kill();}catch(e){}try{ch.kill();}catch(e){}try{rmSync(PROFILE,{recursive:true,force:true});}catch(e){}process.exit(code);};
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

// A device that has never seen the app, and no network: the floor has to hold
// without a single successful request.
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`
localStorage.setItem('animelist_v4','[{"id":"m1","kind":"watch","status":"watching","title":"Blue Box","aniId":171018,"ep":9,"epTotal":12,"upd":2000}]');
localStorage.setItem('tut_seen_animelist_v4','1');
localStorage.setItem('seen_release','2026-11-01.64');
window.fetch=function(){return Promise.reject(new Error('offline'));};`});
await cmd('Page.navigate',{url:`http://localhost:${PORT}/index.html?cb=`+Math.random()});
if(!await until('the app to boot',`typeof anime!=='undefined' && typeof watchServices==='function'`)) done(1);

t('a fresh device is offered somewhere to watch', await ev(`watchServices().length > 0`), true);
console.log('    (offers: '+JSON.stringify(await ev(`watchServices().slice(0,4).map(x=>x.name)`))+')');
t('the built-in services are not hidden from it',
  await ev(`(()=>{const h=hiddenSrc();return WATCH_PRESETS.every(p=>!h.includes(srcKey(p.name)));})()`), true);
t('the paid and regional ones still are',
  await ev(`(()=>{const h=hiddenSrc();return h.includes(srcKey('Netflix')) && h.includes(srcKey('Crunchyroll'));})()`), true);
t('and the per-title sheet has something in it',
  await ev(`(()=>{try{const html=titleWatchPickerHTML(anime[0])||'';return html.indexOf('src-chip')>=0;}catch(e){return 'threw: '+e.message;}})()`), true);

// The repair: a device carrying the v1 seed, which hid everything and then latched
// so the seed never ran again.
console.log('\n  a device that already has the old seed:');
await ev(`(()=>{const all=[...PAID_SERVICES,...WATCH_PRESETS,...REGIONAL_SERVICES].map(x=>srcKey(x.name));
  localStorage.setItem('hidden_sources',JSON.stringify(all));
  localStorage.setItem('hidden_seed_v1','1');
  localStorage.removeItem('hidden_seed_v2');return 1;})()`);
await cmd('Page.navigate',{url:`http://localhost:${PORT}/index.html?cb=`+Math.random()});
if(!await until('the app to boot again',`typeof anime!=='undefined' && typeof watchServices==='function'`)) done(1);
t('it comes back on its own', await ev(`watchServices().length > 0`), true);
t('without un-hiding the long tail', await ev(`hiddenSrc().includes(srcKey('Netflix'))`), true);

console.log('');
console.log(fail?`${fail} failed, ${pass} passed`:`${pass} checks passed`);
done(fail?1:0);
