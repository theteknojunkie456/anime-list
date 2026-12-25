// Sign in on another device with a passkey: one device sets it up, a second one with the
// same synced passkey gets the list's key and merges. Run: node scripts/passkey-signin-test.mjs
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import worker from '../cloud/sync-worker.js';
const require=createRequire(new URL('../',import.meta.url));
let chromium;try{({chromium}=require('playwright'));}catch(e){console.log('  skipped: playwright is not installed');process.exit(0);}
const root=new URL('../',import.meta.url).pathname;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let pass=0,fail=0;const t=(n,ok,x)=>{if(ok){pass++;console.log('ok   '+n);}else{fail++;console.log('FAIL '+n+(x===undefined?'':'  '+JSON.stringify(x)));}};
const until=async f=>{for(let i=0;i<120;i++){try{if(await f())return true;}catch(e){}await sleep(100);}return false;};
const PORT=9731;const web=spawn('python3',['-m','http.server',String(PORT)],{cwd:root,stdio:'ignore'});
for(let i=0;i<100;i++){try{if((await fetch('http://localhost:'+PORT+'/index.html')).ok)break;}catch(e){}await sleep(50);}
const kv=new Map(), env={LISTS:{async get(k){return kv.has(k)?kv.get(k):null;},async put(k,v){kv.set(k,v);},async delete(k){kv.delete(k);},async list(){return {keys:[]};}}};
const b=await chromium.launch();
async function device(list){
  const ctx=await b.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  await ctx.route(u=>!u.href.startsWith('http://localhost:'+PORT),async r=>{
    const q=r.request();
    if(/watchlist-sync\./.test(q.url())&&q.method()==='POST'){
      const res=await worker.fetch(new Request('https://s/',{method:'POST',headers:{'Content-Type':'application/json'},body:q.postData()}),env,{waitUntil(){}});
      return r.fulfill({status:res.status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:await res.text()});
    }
    return r.abort();
  });
  const p=await ctx.newPage();
  await p.addInitScript(`try{localStorage.setItem('seen_tut','1');localStorage.setItem('wt_done_animelist_v4','1');}catch(e){}`);
  await p.goto('http://localhost:'+PORT+'/index.html');
  await p.waitForFunction(()=>typeof pkSignIn==='function'&&document.readyState==='complete',null,{timeout:30000});
  await p.evaluate(l=>{anime=l;listUntrusted=false;appLocked=false;save();render();const g=document.getElementById('joinScreen');if(g)g.style.display='none';},list);
  const cdp=await ctx.newCDPSession(p);await cdp.send('WebAuthn.enable');
  const {authenticatorId}=await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',ctap2Version:'ctap2_1',transport:'internal',hasResidentKey:true,hasUserVerification:true,hasPrf:true,isUserVerified:true,automaticPresenceSimulation:true}});
  return {p,cdp,authenticatorId,ctx};
}
const show=(id,title)=>({id,title,status:'watching',kind:'watch',ep:1,epTotal:12});
const A=await device([show('a1','Frieren')]);
const code=await A.p.evaluate(async()=>{setSyncCode(genCode());await syncPush();return syncCode();});
await A.p.evaluate(()=>{openSheet('backupSheet');renderSyncUI();});
t('the Cloud backup panel offers passkey sign-in',await A.p.evaluate(()=>!!document.getElementById('pkSetBtn')&&!!document.getElementById('pkInBtn')));
await A.p.evaluate(()=>pkSyncSetUp());
t('setting it up stores one record',await until(()=>[...kv.keys()].filter(k=>k.startsWith('pk:')).length===1));
const rec=[...kv.entries()].find(([k])=>k.startsWith('pk:'));
t('the cloud never sees the key in that record',!!rec&&!rec[1].includes(code),rec);
// The second device: the same passkey (a virtual one cannot be copied with its secret, so it
// stays put) and none of the first device's storage, with a list and a key of its own.
const B=A;
await B.p.evaluate(async l=>{closeAll();localStorage.removeItem('sync_pk');setSyncCode('');anime=l;save();render();setSyncCode(genCode());await syncPush();},[show('b1','Mushishi')]);
t('the second device starts on a different key, without the first list',await B.p.evaluate(c=>syncCode()!==c&&!anime.some(a=>a.title==='Frieren'),code));
await B.p.evaluate(()=>pkSignIn());
t('signing in puts it on the same key',await until(async()=>await B.p.evaluate(()=>syncCode())===code),await B.p.evaluate(()=>syncCode()));
t('...with both lists kept',await until(()=>B.p.evaluate(()=>['Frieren','Mushishi'].every(n=>anime.some(a=>a.title===n)))),await B.p.evaluate(()=>anime.map(a=>a.title)));
// a changed key is followed
const next=await B.p.evaluate(async()=>{const c=genCode();setSyncCode(c);return c;});
t('a changed cloud key updates what the passkey opens',await until(()=>B.p.evaluate(c=>(pkSyncMine()||{}).code===c,next)),next);
// someone with an unrelated passkey gets nothing
const C=await device([]);
await C.p.evaluate(async()=>{await navigator.credentials.create({publicKey:{challenge:new Uint8Array(32),rp:{name:'WatchList',id:location.hostname},user:{id:new Uint8Array([1]),name:'x',displayName:'x'},pubKeyCredParams:[{type:'public-key',alg:-7}],authenticatorSelection:{residentKey:'required',userVerification:'required'},extensions:{prf:{}}}});await pkSignIn();});
t('a different passkey opens nothing',await C.p.evaluate(()=>!syncCode()));
await A.p.evaluate(()=>{localStorage.removeItem('sync_pk');setSyncCode('');anime=[];save();render();showJoinGate('');});
t('the welcome screen offers it too',await A.p.evaluate(()=>{const l=document.getElementById('joinPasskey');return !!l&&l.style.display!=='none';}));
await A.p.evaluate(async()=>{window.__code='';const o=keyUnlock;keyUnlock=async()=>{window.__code=document.getElementById('joinSyncIn').value;};await pkSignIn();keyUnlock=o;});
t('...and hands the key to the usual welcome-back path',await A.p.evaluate(c=>window.__code===c,next),await A.p.evaluate(()=>window.__code));
await A.p.evaluate(async()=>{await pkSyncForget();});
t('erasing removes the record',[...kv.keys()].filter(k=>k.startsWith('pk:')).length===0,[...kv.keys()]);
const N=await device([]);
await N.p.addInitScript(`window.webkit={messageHandlers:{wl:{postMessage(){}}}}`);
t('the iOS app is not offered it',await N.p.evaluate(()=>typeof IS_NATIVE!=='undefined')&&await (async()=>{const x=await b.newContext({userAgent:'Mozilla/5.0 (iPhone) WatchListNative'});const p=await x.newPage();await p.route(u=>!u.href.startsWith('http://localhost:'+PORT),r=>r.abort());await p.goto('http://localhost:'+PORT+'/index.html');await p.waitForFunction(()=>typeof pkSyncPossible==='function');const r=await p.evaluate(()=>IS_NATIVE===true&&pkSyncPossible()===false);await x.close();return r;})());
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();web.kill();process.exit(fail?1:0);
