// +1 ON A SHOW THAT HAS NOTHING LEFT TO COUNT.
// A show still marked "watching" with every episode counted used to answer the +1 with
// "That's the last episode" and stay where it was, for ever. The tap now finishes it, and
// Undo puts it back. A show already finished, and the normal +1, are unchanged.
//   run: node scripts/bump-finish-test.mjs   (skips without Playwright)
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);
let chromium;try{({chromium}=require('playwright'));}catch(e){console.log('  skipped: playwright is not installed');process.exit(0);}
const WEB=9751, REPO=fileURLToPath(new URL('..',import.meta.url));
const web=spawn('python3',['-m','http.server',String(WEB)],{cwd:REPO,stdio:'ignore'});
process.on('exit',()=>{try{web.kill();}catch(e){}});
let bad=0;const t=(n,ok,x)=>{if(!ok)bad++;console.log((ok?'ok   ':'FAIL ')+n+(x!==undefined&&!ok?'  '+JSON.stringify(x):''));};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:'+WEB+'/index.html')).ok)break;}catch(e){}await sleep(50);}
const b=await chromium.launch({args:['--host-resolver-rules=MAP wl-public.test 127.0.0.1']});
const p=await (await b.newContext({viewport:{width:390,height:844}})).newPage();const errs=[];p.on('pageerror',e=>errs.push(String(e).slice(0,140)));
await p.route(/^https?:\/\/(?!wl-public\.test|localhost)/,r=>r.abort());
await p.addInitScript(`try{localStorage.setItem('seen_tut','1');localStorage.setItem('wt_done_animelist_v4','1');}catch(e){}`);
await p.goto(`http://wl-public.test:${WEB}/index.html`);
await p.waitForFunction(()=>typeof render==='function'&&typeof cardBump==='function'&&document.readyState==='complete',null,{timeout:30000});
const ev=(f,a)=>p.evaluate(f,a);
await ev(()=>{anime=[{id:'full',title:'Full Count',status:'watching',kind:'watch',ep:12,epTotal:12},{id:'mid',title:'Midway',status:'watching',kind:'watch',ep:3,epTotal:12},{id:'book',title:'Read Through',status:'watching',kind:'read',ep:40,epTotal:40}];listUntrusted=false;try{localStorage.setItem('seen_release',RELEASE.v);}catch(e){}save();render();try{finishOnb();}catch(e){}try{closeAll();}catch(e){}});
const E={stopPropagation(){},preventDefault(){}};
await ev(()=>cardBump('full',{stopPropagation(){},preventDefault(){}}));
let s=await ev(()=>{const a=anime.find(x=>x.id==='full');return {st:a.status,ep:a.ep,fin:a.finAt>0,toast:document.getElementById('toast').textContent,undo:!!document.querySelector('#toast .toast-undo')};});
t('+1 at a full count finishes the show and stamps when',s.st==='finished'&&s.ep===12&&s.fin,s);
t('it says so, with an Undo, and no longer says "That\u2019s the last episode"',/Ep 12/.test(s.toast)&&/finished/.test(s.toast)&&!/last episode/.test(s.toast)&&s.undo,s);
await ev(()=>document.querySelector('#toast .toast-undo').click());
s=await ev(()=>{const a=anime.find(x=>x.id==='full');return {st:a.status,ep:a.ep,fin:a.finAt};});
t('Undo puts it back to watching, count untouched, no finish date left behind',s.st==='watching'&&s.ep===12&&s.fin===undefined,s);
await ev(()=>cardBump('book',{stopPropagation(){},preventDefault(){}}));
s=await ev(()=>{const a=anime.find(x=>x.id==='book');return {st:a.status,toast:document.getElementById('toast').textContent};});
t('the same for something read: it finishes, and the word is chapter',s.st==='finished'&&/Ch 40/.test(s.toast),s);
await ev(()=>cardBump('mid',{stopPropagation(){},preventDefault(){}}));
s=await ev(()=>{const a=anime.find(x=>x.id==='mid');return {st:a.status,ep:a.ep};});
t('an ordinary +1 still just counts one more',s.st==='watching'&&s.ep===4,s);
await ev(()=>{const a=anime.find(x=>x.id==='full');a.status='finished';cardBump('full',{stopPropagation(){},preventDefault(){}});});
s=await ev(()=>({st:anime.find(x=>x.id==='full').status,toast:document.getElementById('toast').textContent}));
t('a show already finished is left alone',s.st==='finished'&&/last episode/.test(s.toast),s);
t('no uncaught errors',errs.length===0,errs);
await b.close();
console.log(`\n${6+1-bad} passed, ${bad} failed`);process.exit(bad?1:0);
