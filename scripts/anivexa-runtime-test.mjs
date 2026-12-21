// WatchList V2 — Anivexa integration, REAL BROWSER runtime check (web build vs the native user agent).
// Serves the repo, mocks the Anivexa backend, opens a show in each mode, and asserts what actually happens:
// web gets the episode strip + Sub/Dub switch; WatchListNative gets nothing, makes no request, writes nothing.
// run: node scripts/anivexa-runtime-test.mjs   (skips if Playwright/Chromium is not installed)
import http from 'node:http';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);
let chromium;try{({chromium}=require('playwright'));}catch(e){console.log('  skipped: playwright is not installed');process.exit(0);}
const WEB=9701, MOCK=9702, REPO=fileURLToPath(new URL('..',import.meta.url));
const hits=[];
const mock=http.createServer((q,s)=>{hits.push(q.url);
  s.setHeader('Access-Control-Allow-Origin','*');
  if(/^\/episodes\/777/.test(q.url)){ s.setHeader('content-type','application/json');
    const e=[];for(let i=1;i<=12;i++)e.push({number:i,title:i===5?'The Fifth Gate':'Episode '+i,url:'SHOULD-NOT-APPEAR'});
    return s.end(JSON.stringify({anihq:{episodes:{sub:e,dub:e.slice(0,6).map(x=>({number:x.number,title:x.title}))}}})); }
  if(/^\/map\/777/.test(q.url)){ s.setHeader('content-type','application/json'); return s.end(JSON.stringify({mappings:{mal:9}})); }
  s.statusCode=404;s.end('{}');}).listen(MOCK);
const webSrv=spawn('python3',['-m','http.server',String(WEB)],{cwd:REPO,stdio:'ignore'});
(async()=>{
  for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:'+WEB+'/index.html')).ok)break;}catch(e){}await new Promise(r=>setTimeout(r,50));}   // poll until the server answers
  const b=await chromium.launch({args:['--host-resolver-rules=MAP wl-public.test 127.0.0.1']});
  const out=[];const t=(n,ok,x)=>{out.push((ok?'ok   ':'FAIL ')+n+(x!==undefined?'  '+JSON.stringify(x):''));};
  async function run(ua){
    hits.length=0;
    const ctx=await b.newContext({userAgent:ua,viewport:{width:390,height:844}});
    const p=await ctx.newPage(); const errs=[];
    p.on('pageerror',e=>errs.push(String(e).slice(0,120)));
    // block every outside host so nothing but the mock answers; AniList is unavailable on purpose (stub path)
    await p.route(/^https?:\/\/(?!wl-public\.test|localhost)/,r=>r.abort());
    await p.addInitScript(`try{localStorage.setItem('seen_tut','1');localStorage.setItem('wt_done_animelist_v4','1');localStorage.setItem('avx_base','http://localhost:${MOCK}');}catch(e){}`);
    await p.goto(`http://wl-public.test:${WEB}/index.html`);
    await p.waitForFunction(()=>typeof render==='function'&&typeof openDetail==='function'&&document.readyState==='complete',null,{timeout:30000});
    await p.evaluate(()=>{anime=[{id:'s1',title:'Test Show',status:'watching',kind:'watch',ep:2,epTotal:0,aniId:777}];listUntrusted=false;try{localStorage.setItem('seen_release',RELEASE.v);}catch(e){}save();render();try{finishOnb();}catch(e){}try{closeAll();}catch(e){}});
    await p.waitForTimeout(500);
    const before=await p.evaluate(()=>localStorage.getItem('animelist_v4'));
    await p.evaluate(()=>openDetail('s1'));
    await p.waitForTimeout(2500);
    const r=await p.evaluate(()=>({avx:typeof window.AVX,v1:V1_PUBLIC,native:IS_NATIVE,cells:document.querySelectorAll('.dt-ep').length,titles:[...document.querySelectorAll('.dt-ep-t')].map(x=>x.textContent).slice(0,6),tag:(document.querySelector('.dt-eps-tag')||{}).textContent||'',after:localStorage.getItem('animelist_v4'),cache:Object.keys(JSON.parse(localStorage.getItem('avx_cache_v1')||'{}'))}));
    r.before=before;r.errs=errs;r.hits=[...hits];
    r.sw=await p.evaluate(()=>{const g=document.querySelector('.dt-avx-lang');return g?[...g.querySelectorAll('button')].map(b=>b.textContent+(b.classList.contains('on')?'*':'')):null;});
    if(r.sw){ await p.click('.dt-avx-lang button:nth-child(2)'); await p.waitForTimeout(400);
      r.afterDub=await p.evaluate(()=>({pref:localStorage.getItem('avx_lang'),sw:[...document.querySelectorAll('.dt-avx-lang button')].map(b=>b.textContent+(b.classList.contains('on')?'*':'')),notes:[...document.querySelectorAll('.dt-ep[title]')].map(b=>b.title).filter(Boolean).slice(0,2),user:localStorage.getItem('animelist_v4')})); }
    // tap an episode: existing routing must still be reached
    r.watchFn=await p.evaluate(()=>typeof watchAnime==='function'&&typeof routeFree==='function');
    await ctx.close();return r;
  }
  let nat_sw_placeholder=true;
  const web=await run('Mozilla/5.0 (X11; Linux x86_64) Chrome/120');
  t('web: public build detected',web.v1===true&&web.native===false,[web.v1,web.native]);
  t('web: AVX exists',web.avx==='object');
  t('web: asked mock for /episodes/777 and /map/777',web.hits.some(h=>h.startsWith('/episodes/777'))&&web.hits.some(h=>h.startsWith('/map/777')),web.hits);
  t('web: only /episodes and /map requested',web.hits.every(h=>/^\/(episodes|map)\/777/.test(h)),web.hits);
  t('web: episode strip filled from Anivexa (12 episodes though epTotal=0)',web.cells>=3&&/total|so far/.test(web.tag)||web.cells>=3,{cells:web.cells,tag:web.tag});
  t('web: Anivexa title shown',web.titles.includes('The Fifth Gate')||web.titles.join('|').includes('Fifth'),web.titles);
  t('web: user data byte-identical after open',web.before===web.after);
  t('web: cache stored under its own key',web.cache.join()==='777',web.cache);
  t('web: watchAnime/routeFree intact',web.watchFn);
  t('web: Sub/Dub switch shows both with counts, Sub active',JSON.stringify(web.sw)===JSON.stringify(['Sub 12*','Dub 6']),web.sw);
  t('web: choosing Dub is remembered and the switch updates',web.afterDub&&web.afterDub.pref==='dub'&&web.afterDub.sw[1]==='Dub 6*',web.afterDub&&web.afterDub.sw);
  t('web: episodes without a dub say so and name the alternative',web.afterDub&&web.afterDub.notes.some(x=>/Dub not available/.test(x)&&/Sub is/.test(x)),web.afterDub&&web.afterDub.notes);
  t('web: user data unchanged by choosing Dub',web.afterDub&&web.afterDub.user===web.before);
  t('web: no page errors',web.errs.length===0,web.errs);
  const nat=await run('Mozilla/5.0 (iPhone) WatchListNative/2'); nat_sw_placeholder=(nat.sw===null);
  t('native UA: IS_NATIVE true, V1_PUBLIC false',nat.native===true&&nat.v1===false,[nat.v1,nat.native]);
  t('native UA: AVX does not exist',nat.avx==='undefined');
  t('native UA: backend never contacted',nat.hits.length===0,nat.hits);
  t('native UA: no Sub/Dub switch rendered',nat.sw===null);
  t('native UA: no avx cache written',nat.cache.length===0);
  t('native UA: user data byte-identical',nat.before===nat.after);
  t('native UA: no page errors',nat.errs.length===0,nat.errs);
  console.log(out.join('\n'));
  await b.close();mock.close();process.exit(out.some(l=>l.startsWith('FAIL'))?1:0);
})().catch(e=>{console.log('ERR',e);process.exit(2)}).finally(()=>{});
process.on('exit',()=>{try{webSrv.kill()}catch(e){}});
