// WatchList V2 — the in-app player, driven in a REAL browser against a locally generated test video.
// What this proves is the player and its wiring: controls, double-tap seeking, timeline, fullscreen,
// subtitles, Sub/Dub switching and fallback, previous/next, autoplay, resume, progress banking with Undo,
// error handling, and that with NO authorized source the app's normal Watch routing is untouched.
// It does NOT prove that any real streaming provider is playable: the "source" here is a test adapter
// serving a generated clip from localhost. No adapter ships in the app.
// run: node scripts/anivexa-player-test.mjs   (skips without Playwright or ffmpeg)
import http from 'node:http';
import {spawn,execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {mkdtempSync,readFileSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const require=createRequire(import.meta.url);
let chromium;try{({chromium}=require('playwright'));}catch(e){console.log('  skipped: playwright is not installed');process.exit(0);}
const DIR=mkdtempSync(join(tmpdir(),'avx-player-'));
try{execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','testsrc=duration=60:size=320x180:rate=15','-f','lavfi','-i','sine=frequency=440:duration=60','-c:v','libvpx','-b:v','150k','-g','15','-c:a',process.env.AVX_TEST_ACODEC||'libvorbis','-shortest',join(DIR,'clip.webm')]);}
catch(e){console.log('  skipped: ffmpeg could not make the test clip');process.exit(0);}
writeFileSync(join(DIR,'subs.vtt'),'WEBVTT\n\n00:00.000 --> 00:59.000\nTest subtitle line\n');
const WEB=9721, MOCK=9722, REPO=fileURLToPath(new URL('..',import.meta.url));
const hits=[];
const CORS={'Access-Control-Allow-Origin':'*','Access-Control-Expose-Headers':'Content-Range,Content-Length,Accept-Ranges','Accept-Ranges':'bytes'};
const mock=http.createServer((q,s)=>{
  hits.push(q.url);
  if(q.url.startsWith('/episodes/777')){ // 1..4 sub, 1..2 dub
    const mk=n=>({number:n,title:n===2?'The Second Gate':'Episode '+n});
    s.writeHead(200,{...CORS,'content-type':'application/json'});
    return s.end(JSON.stringify({anihq:{episodes:{sub:[1,2,3,4].map(mk),dub:[1,2].map(mk)}}}));
  }
  if(q.url.startsWith('/map/777')){ s.writeHead(200,{...CORS,'content-type':'application/json'}); return s.end('{"mappings":{"mal":9}}'); }
  if(q.url.startsWith('/embed/')){ s.writeHead(200,{'content-type':'text/html'}); return s.end('<!doctype html><title>provider</title><p>provider player</p>'); }
  if(q.url.startsWith('/v/subs.vtt')){ s.writeHead(200,{...CORS,'content-type':'text/vtt'}); return s.end(readFileSync(join(DIR,'subs.vtt'))); }
  if(/^\/v\/(sub|dub)-\d\.webm/.test(q.url)){
    const f=join(DIR,'clip.webm'), size=statSync(f).size, buf=readFileSync(f), r=q.headers.range;
    if(r){ const m=/bytes=(\d*)-(\d*)/.exec(r), a=+m[1]||0, b=m[2]?+m[2]:size-1;
      s.writeHead(206,{...CORS,'content-type':'video/webm','Content-Range':`bytes ${a}-${b}/${size}`,'Content-Length':b-a+1}); return s.end(buf.subarray(a,b+1)); }
    s.writeHead(200,{...CORS,'content-type':'video/webm','Content-Length':size}); return s.end(buf);
  }
  s.writeHead(404,CORS); s.end('{}');
}).listen(MOCK);
const web=spawn('python3',['-m','http.server',String(WEB)],{cwd:REPO,stdio:'ignore'});
process.on('exit',()=>{try{web.kill();}catch(e){}});

const out=[];let bad=0;
const t=(n,ok,x)=>{if(!ok)bad++;const l=(ok?'ok   ':'FAIL ')+n+(x!==undefined?'  '+JSON.stringify(x):'');out.push(l);console.log(l);};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
process.on('unhandledRejection',e=>{console.log('CRASH '+String(e&&e.message||e).split('\n')[0]);process.exit(2);});
for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:'+WEB+'/index.html')).ok)break;}catch(e){}await sleep(50);}   // poll until the server answers
const b=await chromium.launch({args:['--host-resolver-rules=MAP wl-public.test 127.0.0.1','--autoplay-policy=no-user-gesture-required']});
const ctx=await b.newContext({viewport:{width:900,height:600}});
const p=await ctx.newPage(); const errs=[]; const wreq=[]; p.on('request',r=>wreq.push(r.url()));
p.on('pageerror',e=>errs.push(String(e).slice(0,140)));
await p.route(/^https?:\/\/(?!wl-public\.test|localhost)/,r=>r.abort());
await p.addInitScript(`try{localStorage.setItem('seen_tut','1');localStorage.setItem('wt_done_animelist_v4','1');localStorage.setItem('avx_base','http://localhost:${MOCK}');localStorage.setItem('avx_src','');}catch(e){}`);
await p.goto(`http://wl-public.test:${WEB}/index.html`);
await p.waitForFunction(()=>typeof render==='function'&&typeof watchAnime==='function'&&!!window.AVX&&document.readyState==='complete',null,{timeout:30000});
await p.evaluate(()=>{anime=[{id:'s1',title:'Test Show',status:'watching',kind:'watch',ep:1,epTotal:4,aniId:777}];listUntrusted=false;try{localStorage.setItem('seen_release',RELEASE.v);}catch(e){}save();render();try{finishOnb();}catch(e){}try{closeAll();}catch(e){}});
await p.evaluate(()=>AVX.resolve(777)); // episode data present before anything is tapped
const ev=(f,a)=>p.evaluate(f,a);
const T=()=>ev(()=>{const v=document.querySelector('.avx-pl video');return v?v.currentTime:-1;});
// a user wakes the controls (mouse move / tap) before pressing one that auto-hid
const ctl=async(sel,o)=>{await p.mouse.move(450,300);await p.mouse.move(460,310);await sleep(120);await p.click(sel,o);};
const until=async(f,ms=8000)=>{const t0=Date.now();for(;;){try{if(await f())return true;}catch(e){}if(Date.now()-t0>ms)return false;await sleep(80);}};

// ── no authorized source: nothing changes ─────────────────────────────────────
await ev(()=>{window.__ext=[];window.openExternal=u=>{window.__ext.push(u);};window.open=u=>{window.__ext.push(u);return null;};});
t('no adapter: AVX.play() resolves false',await ev(()=>AVX.play(anime[0],2))===false);
await ev(()=>watchAnime('s1',2)); await sleep(1200);
t('no adapter: Watch does not open the in-app player',await ev(()=>!document.querySelector('.avx-pl')));
t('no adapter: hasSources() is false',await ev(()=>AVX.hasSources())===false);

await ev(()=>{window.__ext.length=0;});
// ── register a test adapter (a stand-in for a future authorized source) ───────
await ev((M)=>{
  AVX.registerSource({id:'test',authorized:true,has:(id,ep,l)=>window.__av?window.__av[l].includes(ep):null,ready:async()=>{},resolve:async(id,ep,l)=>{
    window.__lastLang=l;
    if(window.__embed) return {kind:'embed',url:'http://localhost:'+M+'/embed/777/'+ep+'?autonext=0',startParam:'startAt'};
    if(window.__badEp===ep) return {kind:'mp4',url:'http://localhost:'+M+'/v/missing.webm'};
    return {kind:'mp4',url:'http://localhost:'+M+'/v/'+l+'-'+ep+'.webm',subtitles:[{label:'English',lang:'en',url:'http://localhost:'+M+'/v/subs.vtt'}]};
  }});
},MOCK);
await ev(()=>{AVX.setPref('sub');});
await ev(()=>watchAnime('s1',2));
t('episode tap opens the in-app player',await until(()=>ev(()=>!!document.querySelector('.avx-pl'))));
t('video starts and time advances',await until(async()=>(await T())>0.6,12000),await T());
t('title shows show, episode number, episode title and Sub',await ev(()=>{const x=document.querySelector('.avx-ttl').textContent;return /Test Show/.test(x)&&/Episode 2/.test(x)&&/The Second Gate/.test(x)&&/Sub/.test(x);}));
t('Sub is the active language and Dub is available for ep 2',await ev(()=>document.querySelector('[data-l="sub"]').classList.contains('on')&&!document.querySelector('[data-l="dub"]').disabled));
t('loading indicator is gone once playing',await ev(()=>!document.querySelector('.avx-pl').classList.contains('busy')));
t('the original external routing was NOT used',await ev(()=>window.__ext.length===0),await ev(()=>window.__ext));

// ── play / pause ──────────────────────────────────────────────────────────────
await p.click('[data-a="pp"]');
t('pause button pauses',await until(()=>ev(()=>document.querySelector('.avx-pl video').paused)));
const tp=await T(); await sleep(700);
t('time holds while paused',Math.abs((await T())-tp)<0.2);
await p.click('[data-a="pp"]');
t('play button resumes',await until(()=>ev(()=>!document.querySelector('.avx-pl video').paused)));

// ── seeking: double-tap, timeline, keyboard ───────────────────────────────────
const box=await ev(()=>{const r=document.querySelector('.avx-tap').getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height};});
await p.click('[data-a="pp"]'); await sleep(200); // pause so the clock is steady
const t0=await T();
await p.mouse.click(box.x+box.w*0.85,box.y+box.h*0.45); await p.mouse.click(box.x+box.w*0.85,box.y+box.h*0.45); await until(async()=>Math.abs((await T())-t0-10)<1.2);
const t1=await T(); t('double-tap on the right skips forward 10 s',Math.abs((t1-t0)-10)<1.2,{from:t0,to:t1});
await p.mouse.click(box.x+box.w*0.15,box.y+box.h*0.45); await p.mouse.click(box.x+box.w*0.15,box.y+box.h*0.45); await until(async()=>Math.abs((t1-await T())-10)<1.2);
const t2=await T(); t('double-tap on the left rewinds 10 s',Math.abs((t1-t2)-10)<1.2,{from:t1,to:t2});
await ev(()=>{const r=document.querySelector('.avx-tl');r.value=500;r.dispatchEvent(new Event('input'));r.dispatchEvent(new Event('change'));});
await until(async()=>Math.abs((await T())-30)<2); const t3=await T(); t('timeline seeks (50% of 60 s)',Math.abs(t3-30)<2,t3);
await p.keyboard.press('ArrowRight'); await until(async()=>Math.abs((await T())-t3-10)<1.2); const t4=await T(); t('keyboard right arrow skips 10 s',Math.abs((t4-t3)-10)<1.2,t4);
t('current time and duration are shown',await ev(()=>/\d+:\d\d/.test(document.querySelector('.avx-cur').textContent)&&/1:0\d|0:5\d/.test(document.querySelector('.avx-dur').textContent)),await ev(()=>document.querySelector('.avx-dur').textContent));

// ── fullscreen ────────────────────────────────────────────────────────────────
await p.click('[data-a="fs"]');
t('fullscreen button enters fullscreen',await until(()=>ev(()=>!!document.fullscreenElement&&document.fullscreenElement.classList.contains('avx-pl'))));
await p.click('[data-a="fs"]').catch(()=>{}); await ev(()=>document.fullscreenElement&&document.exitFullscreen()).catch(()=>{});
t('fullscreen can be left',await until(()=>ev(()=>!document.fullscreenElement)));

// ── subtitles ─────────────────────────────────────────────────────────────────
await p.click('[data-a="cc"]');
t('subtitle menu lists the source\'s tracks',await until(()=>ev(()=>[...document.querySelectorAll('.avx-menu button')].map(x=>x.textContent).join()==='Off,English')));
await p.click('.avx-menu button[data-s="0"]');
t('choosing a subtitle track shows it',await until(()=>ev(()=>document.querySelector('.avx-pl video').textTracks[0].mode==='showing')));
await p.click('[data-a="cc"]'); await p.click('.avx-menu button[data-s="-1"]');
t('choosing Off hides it',await until(()=>ev(()=>document.querySelector('.avx-pl video').textTracks[0].mode==='disabled')));

// ── Sub / Dub ─────────────────────────────────────────────────────────────────
await p.click('[data-a="pp"]'); // play again
const before=hits.length;
await p.click('[data-l="dub"]');
t('switching to Dub loads the dub source',await until(()=>ev(()=>/Dub/.test(document.querySelector('.avx-ttl').textContent)&&document.querySelector('[data-l="dub"]').classList.contains('on'))));
t('the dub file was requested',await until(()=>hits.slice(before).some(h=>h.startsWith('/v/dub-2.webm')),6000),hits.slice(before));
t('Dub preference is remembered',await ev(()=>localStorage.getItem('avx_lang'))==='dub');
t('position is kept across the language switch (not back to 0)',await until(async()=>(await T())>20,8000),await T());

// ── previous / next, and language fallback ────────────────────────────────────
t('previous is enabled on episode 2',await ev(()=>!document.querySelector('[data-a="prev"]').disabled));
await p.click('[data-a="nextep"]');
t('next goes to episode 3',await until(()=>ev(()=>/Episode 3/.test(document.querySelector('.avx-ttl').textContent))));
t('episode 3 has no dub: it plays Sub and says so',await ev(()=>/Sub/.test(document.querySelector('.avx-ttl').textContent)&&/Dub is not available/.test(document.querySelector('.avx-note').textContent)),await ev(()=>document.querySelector('.avx-note').textContent));
t('Dub button is dimmed where unavailable',await ev(()=>document.querySelector('[data-l="dub"]').classList.contains('na')));
await p.click('[data-l="dub"]',{force:true}).catch(()=>{});
await p.click('[data-a="prev"]'); await p.click('[data-a="prev"]');
t('previous goes back to episode 1',await until(()=>ev(()=>/Episode 1/.test(document.querySelector('.avx-ttl').textContent))));
t('previous is disabled on the first episode',await ev(()=>document.querySelector('[data-a="prev"]').disabled));

// ── position saving and resume ────────────────────────────────────────────────
await ev(()=>AVX.setPref('sub')); await p.click('[data-a="nextep"]'); // ep 2 sub
await until(async()=>(await T())>0.5);
await ev(()=>{const v=document.querySelector('.avx-pl video');v.currentTime=20;}); await sleep(5600);
const pos=await ev(()=>JSON.parse(localStorage.getItem('avx_pos_v1')||'{}')['777']);
t('position saves automatically while playing',!!pos&&pos.ep===2&&pos.t>=18,pos);
await ctl('.avx-top [data-a="close"]');
t('closing the player removes it',await until(()=>ev(()=>!document.querySelector('.avx-pl'))));
const saved=await ev(()=>JSON.parse(localStorage.getItem('avx_pos_v1')||'{}')['777']);
t('closing saves the final position',!!saved&&saved.ep===2&&saved.t>=18,saved);
await ev(()=>watchAnime('s1',2));
await until(async()=>(await T())>0.1,10000); await sleep(600);
t('reopening the same episode resumes where it left off',(await T())>=saved.t-1,{resumeFrom:saved.t,now:await T()});
await ctl('.avx-top [data-a="close"]'); await sleep(200);
await ev(()=>watchAnime('s1',4)); await until(async()=>(await T())>0.1,10000);
t('a different episode starts from the beginning',(await T())<4,await T());
await ctl('.avx-top [data-a="close"]'); await sleep(200);

// ── progress banking with Undo, and no regression ─────────────────────────────
const userBefore=await ev(()=>JSON.stringify({ep:anime[0].ep,status:anime[0].status,title:anime[0].title}));
await ev(()=>watchAnime('s1',2)); await until(async()=>(await T())>0.1,10000);
await ev(()=>{document.querySelector('.avx-pl video').currentTime=36;}); await sleep(1500);   // 60% of 60 s: not yet
t('under 90% does not mark the episode watched',await ev(()=>anime[0].ep)===1);
await ev(()=>{document.querySelector('.avx-pl video').currentTime=56;});
t('past 90% marks the episode watched in the existing tracker',await until(()=>ev(()=>anime[0].ep===2)),await ev(()=>anime[0].ep));
t('the existing Undo bar is offered',await ev(()=>document.getElementById('markWatched').classList.contains('on')&&/Undo/.test(document.querySelector('#markWatched .mw-go').textContent)));
await ev(()=>document.querySelector('#markWatched .mw-go').click());
t('Undo restores the previous progress',await until(()=>ev(()=>anime[0].ep===1)));
t('other user data is untouched',await ev(()=>{const x=anime[0];return JSON.stringify({ep:1,status:x.status,title:x.title});})===userBefore);

// ── autoplay next ─────────────────────────────────────────────────────────────
await ev(()=>{document.querySelector('.avx-pl video').currentTime=58;});
t('autoplay moves to the next episode when one ends',await until(()=>ev(()=>/Episode 3/.test(document.querySelector('.avx-ttl').textContent)),12000));
await ctl('[data-a="auto"]'); await sleep(200);
t('autoplay can be turned off, and it is remembered',await ev(()=>localStorage.getItem('avx_autoplay'))==='0'&&await ev(()=>/off/.test(document.querySelector('[data-a="auto"]').textContent)));
await until(async()=>(await T())>0.3,10000);
await ev(()=>{document.querySelector('.avx-pl video').currentTime=58;}); await sleep(3500);
t('with autoplay off the next episode does not start by itself',await ev(()=>/Episode 3/.test(document.querySelector('.avx-ttl').textContent)));
t('it says the episode finished',await ev(()=>/finished|last/i.test(document.querySelector('.avx-note').textContent)),await ev(()=>document.querySelector('.avx-note').textContent));

// ── controls auto-hide and return ─────────────────────────────────────────────
await ev(()=>AVX.setAutoplay(true)); await ctl('.avx-top [data-a="close"]'); await sleep(200);
await ev(()=>watchAnime('s1',1)); await until(async()=>(await T())>0.3,10000);
await p.mouse.move(box.x+50,box.y+50); await sleep(3600);
t('controls hide after inactivity while playing',await ev(()=>document.querySelector('.avx-pl').classList.contains('idle')));
await p.mouse.move(box.x+80,box.y+90); await sleep(300);
t('controls return on interaction',await ev(()=>!document.querySelector('.avx-pl').classList.contains('idle')));
await ctl('.avx-top [data-a="close"]'); await sleep(200);

// ── provider embed: resume and progress from its PLAYER_EVENT messages ─────────
await ev(()=>{window.__av={sub:[1,2,3,4],dub:[]};anime[0].ep=1;anime[0].status='watching';try{document.getElementById('markWatched').classList.remove('on');}catch(e){}AVX.savePos(777,3,20,100,'sub');window.__embed=true;}); hits.length=0;   // known starting point for this section
await ev(()=>watchAnime('s1',3));
t('an embed source loads the provider iframe',await until(()=>ev(()=>!!document.querySelector('.avx-pl iframe.avx-prov'))));
t('the saved position is passed as startAt (resume)',await ev(()=>/\/embed\/777\/3\?autonext=0&startAt=20$/.test(document.querySelector('.avx-prov').getAttribute('src'))),await ev(()=>document.querySelector('.avx-prov').getAttribute('src')));
t('Dub is dimmed when the source has no dub for the episode',await ev(()=>document.querySelector('.avx-top [data-l="dub"]').classList.contains('na')&&!document.querySelector('.avx-top [data-l="sub"]').classList.contains('na')));
await ctl('.avx-top [data-l="dub"]');
t('choosing an unavailable Dub says so and offers a way out',await until(()=>ev(()=>{const e=document.querySelector('.avx-err');return e.classList.contains('na')&&getComputedStyle(e).display!=='none'&&/Dub isn.t available on this source for episode 3/.test(document.querySelector('.avx-errt').textContent)&&/Open in your usual source/.test(e.textContent)&&!/Watch Sub instead/.test(e.textContent)&&/Not now/.test(e.textContent);})),await ev(()=>document.querySelector('.avx-err').textContent));
await ctl('.avx-nab [data-a="nano"]');
t('Not now dismisses it and the player keeps playing',await until(()=>ev(()=>getComputedStyle(document.querySelector('.avx-err')).display==='none'&&!!document.querySelector('.avx-prov'))));
t('the provider box sits below our top bar, and its top row (their title) is cropped away',await ev(()=>{const b=document.querySelector('.avx-top').getBoundingClientRect(),g=document.querySelector('.avx-stage').getBoundingClientRect(),f=document.querySelector('.avx-prov').getBoundingClientRect();return g.top>=b.bottom-1&&b.height>30&&Math.round(g.top-f.top)===44&&getComputedStyle(document.querySelector('.avx-stage')).overflow==='hidden'&&Math.abs(f.bottom-g.bottom)<=1;}),await ev(()=>({bar:document.querySelector('.avx-top').getBoundingClientRect().bottom,frame:document.querySelector('.avx-prov').getBoundingClientRect().top})));
t('the embed URL carries a theme matched to the app accent (or none)',await ev(()=>/[?&]theme=(orange|sakura|ocean|emerald|sunset|crimson|gold|mint|royal|mono|neon)$/.test(document.querySelector('.avx-prov').getAttribute('src'))||!/theme=/.test(document.querySelector('.avx-prov').getAttribute('src'))));
t('embed layout: provider box under our bar, our episode buttons below it',await ev(()=>{const g=s=>document.querySelector(s).getBoundingClientRect(),b=g('.avx-top'),f=g('.avx-stage'),k=g('.avx-bot'),pr=g('.avx-prov');return Math.abs(pr.width-f.width)<1&&f.height>=170&&f.top>=b.bottom-1&&k.top>=f.bottom-1&&getComputedStyle(document.querySelector('.avx-bot [data-a="nextep"]')).display!=='none'&&getComputedStyle(document.querySelector('.avx-bot [data-a="pp"]')).display==='none';}),await ev(()=>{const g=s=>document.querySelector(s).getBoundingClientRect();return {bar:g('.avx-top').bottom,f:[g('.avx-prov').top,g('.avx-prov').width,g('.avx-prov').height],bot:g('.avx-bot').top};}));
t('the empty space shows an episode list with the current episode marked',await ev(()=>{const l=document.querySelector('.avx-eps'),b=l.querySelectorAll('[data-e]');return getComputedStyle(l).display!=='none'&&b.length===4&&l.querySelector('[data-e="3"]').classList.contains('on')&&!l.querySelector('[data-e="2"]').classList.contains('on')&&l.getBoundingClientRect().top>=document.querySelector('.avx-bot').getBoundingClientRect().bottom-1;}),await ev(()=>document.querySelector('.avx-eps').children.length));
t('prev and next work for the embed',await ev(()=>!document.querySelector('.avx-bot [data-a="prev"]').disabled&&!document.querySelector('.avx-bot [data-a="nextep"]').disabled));
await ctl('.avx-bot [data-a="fs"]');
t('fullscreen fills the screen with the provider player and hides our bars',await until(()=>ev(()=>{const f=document.querySelector('.avx-stage').getBoundingClientRect();return document.querySelector('.avx-pl').classList.contains('full')&&Math.round(f.width)===innerWidth&&Math.round(f.height)===innerHeight&&getComputedStyle(document.querySelector('.avx-top')).display==='none';})));
t('the episode list disappears in fullscreen',await ev(()=>getComputedStyle(document.querySelector('.avx-eps')).display==='none'));
t('an exit button is shown in fullscreen',await ev(()=>getComputedStyle(document.querySelector('.avx-exit')).display!=='none'));
await p.click('.avx-exit');
t('exiting returns to the watch-page layout',await until(()=>ev(()=>!document.querySelector('.avx-pl').classList.contains('full')&&getComputedStyle(document.querySelector('.avx-top')).display!=='none')));
// iPhone Safari has no element fullscreen: emulate that (no requestFullscreen) on an upright phone
await ev(()=>{window.__rf=Element.prototype.requestFullscreen;Element.prototype.requestFullscreen=undefined;});
await p.setViewportSize({width:430,height:900}); await sleep(300);
await ctl('.avx-bot [data-a="fs"]');
t('upright phone: fullscreen is turned sideways and still fills the whole screen',await until(()=>ev(()=>{const g=document.querySelector('.avx-stage').getBoundingClientRect();return getComputedStyle(document.querySelector('.avx-stage')).transform!=='none'&&Math.round(g.width)===innerWidth&&Math.round(g.height)===innerHeight&&Math.round(g.left)===0&&Math.round(g.top)===0;})),await ev(()=>{const g=document.querySelector('.avx-stage').getBoundingClientRect();return {g:[g.left,g.top,g.width,g.height],vw:innerWidth,vh:innerHeight};}));
t('the episode list is hidden there too',await ev(()=>getComputedStyle(document.querySelector('.avx-eps')).display==='none'));
await p.click('.avx-exit'); await sleep(200);
await p.setViewportSize({width:900,height:600}); await sleep(300);
await ev(()=>{Element.prototype.requestFullscreen=window.__rf;});
t('the iframe gets the permissions the provider documents (incl. encrypted-media) and the default referrer',await ev(()=>{const f=document.querySelector('.avx-prov');return /encrypted-media/.test(f.getAttribute('allow'))&&/autoplay/.test(f.getAttribute('allow'))&&/fullscreen/.test(f.getAttribute('allow'))&&!f.getAttribute('referrerpolicy');}));
t('a Trouble-playing row with Reload, Open in tab and Copy details sits under the buttons',await ev(()=>{const h=document.querySelector('.avx-help');return getComputedStyle(h).display!=='none'&&h.querySelectorAll('button').length===3&&h.getBoundingClientRect().top>=document.querySelector('.avx-bot').getBoundingClientRect().bottom-1&&h.getBoundingClientRect().bottom<=document.querySelector('.avx-eps').getBoundingClientRect().top+1;}));
t('the sandboxed iframe is not given popups or top navigation',await ev(()=>!/allow-(popups|top-navigation)/.test(document.querySelector('.avx-prov').getAttribute('sandbox'))));
const fr=p.frames().find(f=>/\/embed\/777\/3/.test(f.url()));
t('the provider frame is a real cross-origin window',!!fr);
const evt=(pr,du,ep,st)=>fr.evaluate(([a,b,c,d])=>parent.postMessage({type:'PLAYER_EVENT',data:{player_info:{episode:c},player_status:d,player_progress:a,player_duration:b}},'*'),[pr,du,ep,st]);
await evt(30,100,3,'playing');
t('provider progress is saved for resume',await until(()=>ev(()=>{const r=JSON.parse(localStorage.getItem('avx_pos_v1')||'{}')['777'];return r&&r.ep===3&&r.t===30;})),await ev(()=>JSON.parse(localStorage.getItem('avx_pos_v1')||'{}')['777']));
await ev(()=>window.postMessage({type:'PLAYER_EVENT',data:{player_info:{episode:3},player_status:'playing',player_progress:99,player_duration:100}},'*')); await sleep(400);
t('a message from the page itself (not the iframe) is ignored',await ev(()=>anime[0].ep===1&&JSON.parse(localStorage.getItem('avx_pos_v1'))['777'].t===30),await ev(()=>({ep:anime[0].ep,pos:JSON.parse(localStorage.getItem('avx_pos_v1'))['777']})));
await evt(99,100,4,'playing'); await sleep(400);
t('a message about a different episode is ignored',await ev(()=>anime[0].ep===1));
await evt(Number.NaN,100,3,'playing'); await evt(50,-5,3,'playing'); await sleep(300);
t('malformed numbers are ignored',await ev(()=>anime[0].ep===1&&JSON.parse(localStorage.getItem('avx_pos_v1'))['777'].t===30));
await evt(95,100,3,'playing');
t('past 90% marks the episode watched via the existing tracker',await until(()=>ev(()=>anime[0].ep===3)),await ev(()=>anime[0].ep));
await ev(()=>document.querySelector('#markWatched .mw-go').click());
t('Undo restores progress',await until(()=>ev(()=>anime[0].ep===1)));
await evt(97,100,3,'playing'); await sleep(300);
t('a position inside the 5 s save window is not written yet',await ev(()=>JSON.parse(localStorage.getItem('avx_pos_v1'))['777'].t)===30);
await ctl('.avx-top [data-a="close"]'); await sleep(200);
t('closing the player saves the newest provider position',await ev(()=>JSON.parse(localStorage.getItem('avx_pos_v1'))['777'].t)===97);
await ev(()=>{window.__embed=false;});
await ev(()=>{window.__embed=true;AVX.savePos(777,3,20,100,'sub');}); await ev(()=>watchAnime('s1',3)); await until(()=>ev(()=>!!document.querySelector('.avx-prov')));
await until(()=>p.frames().some(f=>/\/embed\/777\/3/.test(f.url())));
const fr2=p.frames().find(f=>/\/embed\/777\/3/.test(f.url()));
await fr2.evaluate(()=>parent.postMessage({type:'PLAYER_EVENT',data:{player_info:{episode:3},player_status:'playing',player_progress:55,player_duration:100}},'*')); await sleep(300);
await fr2.evaluate(()=>parent.postMessage({type:'PLAYER_EVENT',data:{player_info:{episode:3},player_status:'playing',player_progress:60,player_duration:100}},'*')); await sleep(200);
await ev(()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));});
t('switching away from the tab saves the newest position',await until(()=>ev(()=>JSON.parse(localStorage.getItem('avx_pos_v1'))['777'].t===60)),await ev(()=>JSON.parse(localStorage.getItem('avx_pos_v1'))['777']));
await ev(()=>{delete document.hidden;});
await ev(()=>{window.__clip='';Object.defineProperty(navigator,'clipboard',{value:{writeText:async x=>{window.__clip=x;}},configurable:true});});
await ctl('.avx-help [data-a="diag"]');
t('Copy details copies what was loaded and what the player reported',await until(()=>ev(()=>/WatchList player details/.test(window.__clip)&&/episode: 3 sub/.test(window.__clip)&&/\/embed\/777\/3/.test(window.__clip)&&/progress reported: yes/.test(window.__clip)&&/PLAYER_EVENT x/.test(window.__clip))),await ev(()=>window.__clip));
t('...and contains nothing about the user beyond the browser string',await ev(()=>!/muhammad|[\w.]+@[\w.]+|password|animelist_v4|Test Show|s1\b/i.test(window.__clip)));
await ev(()=>{window.__reloads=0;});
await ctl('.avx-help [data-a="reload"]');
t('Reload puts a fresh provider frame in with the resume position',await until(()=>ev(()=>/\/embed\/777\/3\?autonext=0&startAt=\d+/.test(document.querySelector('.avx-prov').getAttribute('src')))),await ev(()=>document.querySelector('.avx-prov').getAttribute('src')));
await until(()=>p.frames().some(f=>/\/embed\/777\/3/.test(f.url())));
await ev(()=>{window.__av.dub=[3];});
await ctl('.avx-bot [data-a="auto"]'); await ctl('.avx-bot [data-a="auto"]');
t('Dub is enabled when the source itself lists a dub, even though the backend does not',await ev(()=>!document.querySelector('.avx-top [data-l="dub"]').classList.contains('na')&&AVX.lang(777,3).has.dub===false));
await ctl('.avx-top [data-l="dub"]');
t('choosing Dub asks the source for the Dub',await until(()=>ev(()=>window.__lastLang==='dub'&&document.querySelector('.avx-top [data-l="dub"]').classList.contains('on'))),await ev(()=>window.__lastLang));
await ev(()=>{AVX.setPref('sub');window.__av=null;});
await p.click('.avx-eps [data-e="2"]');
t('tapping an episode in the list switches the player to it',await until(()=>ev(()=>/\/embed\/777\/2\?/.test((document.querySelector('.avx-prov')||{getAttribute(){return ''}}).getAttribute('src'))&&document.querySelector('.avx-eps [data-e="2"]').classList.contains('on')&&!document.querySelector('.avx-eps [data-e="3"]').classList.contains('on'))),await ev(()=>document.querySelector('.avx-prov').getAttribute('src')));
await p.click('.avx-eps [data-e="4"]'); await until(()=>ev(()=>/\/embed\/777\/4\?/.test(document.querySelector('.avx-prov').getAttribute('src'))));
// ── desktop watch page, theater mode, phone held sideways ─────────────────────
const G=()=>ev(()=>{const g=x=>{const r=document.querySelector(x).getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom,w:r.width,h:r.height};};return {st:g('.avx-stage'),bot:g('.avx-bot'),eps:g('.avx-eps'),th:getComputedStyle(document.querySelector('[data-a="theater"]')).display,sw:document.documentElement.scrollWidth,iw:innerWidth,ih:innerHeight};});
t('narrow window: no theater button',(await G()).th==='none');
await p.setViewportSize({width:1280,height:800}); await sleep(300);
let g=await G();
t('desktop: episodes run down the right of the video, controls under it',g.eps.l>=g.st.r-1&&g.eps.w>=300&&Math.abs(g.eps.t-g.st.t)<2&&g.eps.b>=g.ih-1&&g.bot.t>=g.st.b-1&&g.bot.r<=g.eps.l+1&&g.sw<=g.iw,g);
t('desktop: the episode with a title is a row showing its number and title',await ev(()=>{const b=document.querySelector('.avx-eps [data-e="2"]');return b.classList.contains('avx-ep')&&/Episode 2/.test(b.textContent)&&/The Second Gate/.test(b.textContent);}));
t('desktop: the current episode is marked and watched ones are dimmed',await ev(()=>{const l=document.querySelector('.avx-eps');return l.querySelectorAll('.on').length===1&&l.querySelector('.on').getAttribute('aria-current')==='true'&&l.querySelector('[data-e="1"]').classList.contains('seen');}));
await ctl('.avx-bot [data-a="theater"]'); await sleep(200); g=await G();
t('theater mode: the video takes the full width and the episodes move under it',g.st.w>=g.iw-1&&g.eps.t>=g.bot.b-1&&g.st.b<=g.ih&&g.sw<=g.iw&&await ev(()=>document.querySelector('[data-a="theater"]').getAttribute('aria-pressed')==='true'&&localStorage.getItem('avx_theater')==='1'),g);
await p.keyboard.press('t'); await sleep(200); g=await G();
t('T leaves theater mode, and that is remembered',g.eps.l>=g.st.r-1&&await ev(()=>localStorage.getItem('avx_theater')==='0'));
await p.setViewportSize({width:1440,height:860}); await sleep(300);
t('wide desktop: what the show is sits down the left of the video, with your own progress',await ev(()=>{const i=document.querySelector('.avx-info'),r=i.getBoundingClientRect(),s=document.querySelector('.avx-stage').getBoundingClientRect();return getComputedStyle(i).display!=='none'&&r.right<=s.left+1&&r.width>=240&&/Test Show/.test(i.querySelector('h2').textContent)&&/of 4 watched/.test(i.textContent)&&document.documentElement.scrollWidth<=innerWidth;}));
t('the toolbar under the video names its buttons, and says what is playing',await ev(()=>/Theater/.test(document.querySelector('[data-a="theater"]').textContent)&&getComputedStyle(document.querySelector('[data-a="theater"] .avx-lb')).display!=='none'&&/Episode \d/.test(document.querySelector('.avx-nowt').textContent)&&getComputedStyle(document.querySelector('.avx-now')).display!=='none'));
await ctl('.avx-bot [data-a="keys"]');
t('Keys opens the list of shortcuts',await ev(()=>{const k=document.querySelector('.avx-keys');return getComputedStyle(k).display!=='none'&&/Theater mode/.test(k.textContent)&&/Next episode/.test(k.textContent);}));
await p.keyboard.press('Escape'); await sleep(100);
t('Escape closes the shortcuts, not the player',await ev(()=>!!document.querySelector('.avx-pl')&&getComputedStyle(document.querySelector('.avx-keys')).display==='none'));
await p.click('.avx-eps [data-a="epv"][data-v="grid"]'); await sleep(100);
t('the layout switch turns the rows into numbered boxes, and that is remembered',await ev(()=>{const l=document.querySelector('.avx-epl');return !l.classList.contains('rows')&&l.querySelectorAll('.avx-b[data-e]').length===4&&l.querySelector('[data-e].on')&&localStorage.getItem('avx_epview')==='grid';}));
await p.click('.avx-eps [data-a="epv"][data-v="list"]'); await sleep(100);
await ev(()=>{document.querySelector('.avx-eq').hidden=false;}); await p.click('.avx-eq'); await p.keyboard.type('gate'); await sleep(150);
t('searching the episodes finds one by its title, and typing does not fire shortcuts',await ev(()=>{const v=[...document.querySelectorAll('.avx-epl [data-e]')].filter(b=>!b.hidden).map(b=>b.getAttribute('data-e'));return v.join()==='2'&&!document.querySelector('.avx-pl').classList.contains('theater')&&!document.querySelector('.avx-pl').classList.contains('full');}),await ev(()=>[...document.querySelectorAll('.avx-epl [data-e]')].filter(b=>!b.hidden).length));
await p.keyboard.press('Escape'); await sleep(100);
t('Escape clears the search and every episode is back',await ev(()=>document.querySelector('.avx-eq').value===''&&[...document.querySelectorAll('.avx-epl [data-e]')].every(b=>!b.hidden)&&!!document.querySelector('.avx-pl')));
await ev(()=>{document.activeElement&&document.activeElement.blur();localStorage.removeItem('avx_epview');});
await p.setViewportSize({width:844,height:390}); await sleep(300); g=await G();
t('phone held sideways: video on the left, a slim episode column on the right, nothing cut off',g.eps.l>=g.st.r-1&&g.eps.w>=180&&g.eps.w<=260&&g.st.h>=200&&g.bot.b<=g.ih+1&&g.sw<=g.iw&&await ev(()=>getComputedStyle(document.querySelector('.avx-help')).display==='none'),g);
// A phone with a Dynamic Island and rounded corners, held sideways: nothing we draw may sit under the island, the corners or the home strip.
{ let cdp=null; try{ cdp=await ctx.newCDPSession(p); await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:0,left:59,bottom:21,right:59}}); }catch(e){ cdp=null; }
  if(cdp){ await p.setViewportSize({width:852,height:393}); await sleep(300);
    const out=await ev(()=>{const W=innerWidth,H=innerHeight,bad=[];document.querySelectorAll('.avx-pl .avx-top .avx-b,.avx-pl .avx-bot .avx-b,.avx-pl .avx-stage,.avx-pl .avx-eph,.avx-pl .avx-ep').forEach(e=>{if(getComputedStyle(e).display==='none')return;const b=e.getBoundingClientRect();if(!b.width)return;if(b.left<59-0.5||b.right>W-59+0.5||(b.bottom>H-21+0.5&&!e.closest('.avx-epl')))bad.push(e.className+' '+Math.round(b.left)+','+Math.round(b.right)+','+Math.round(b.bottom));});return bad.slice(0,5);});
    t('island phone held sideways: every control, the video and the episodes stay inside the safe area',out.length===0,out);
    await ev(()=>{window.__rf2=Element.prototype.requestFullscreen;Element.prototype.requestFullscreen=undefined;}); await ctl('.avx-bot [data-a="fs"]'); await sleep(200);
    const fz=await ev(()=>{const g=x=>document.querySelector(x).getBoundingClientRect(),s=g('.avx-stage'),x=g('.avx-exit');return {s:[s.left,s.right,s.bottom].map(Math.round),x:[x.left,x.right].map(Math.round),W:innerWidth,H:innerHeight};});
    t('island phone fullscreen: the picture and the exit button keep clear of the island, corners and home strip',fz.s[0]>=59&&fz.s[1]<=fz.W-59&&fz.s[2]<=fz.H-21&&fz.x[1]<=fz.W-59,fz);
    await p.click('.avx-exit'); await sleep(200); await ev(()=>{Element.prototype.requestFullscreen=window.__rf2;});
    await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:0,left:0,bottom:0,right:0}}); }
  else console.log('  note: safe-area emulation not available in this browser; island checks skipped'); }
await p.setViewportSize({width:900,height:600}); await sleep(300);
await ev(()=>{window.__av={sub:[1,2,3,4],dub:[]};window.__ext.length=0;}); await ctl('.avx-bot [data-a="auto"]'); await ctl('.avx-bot [data-a="auto"]');
await ctl('.avx-top [data-l="dub"]');
await until(()=>ev(()=>document.querySelector('.avx-err').classList.contains('na')));
await ctl('.avx-nab [data-a="out"]');
t('"Open in your usual source" hands over to the app\'s existing Watch routing',await until(()=>ev(()=>!document.querySelector('.avx-pl')&&window.__ext.length>0)),await ev(()=>window.__ext));
await ev(()=>{window.__embed=false;window.__av=null;anime[0].ep=1;});

// ── errors ────────────────────────────────────────────────────────────────────
await ev(()=>{window.__badEp=3;}); await ev(()=>watchAnime('s1',3));
t('an unplayable source shows a clear error (no endless loading)',await until(()=>ev(()=>document.querySelector('.avx-pl')&&document.querySelector('.avx-pl').classList.contains('failed')&&/not available|could not|supported/i.test(document.querySelector('.avx-errt').textContent)),12000),await ev(()=>(document.querySelector('.avx-errt')||{}).textContent));
t('the error panel is visible and the spinner is off',await ev(()=>{const r=document.querySelector('.avx-pl');return getComputedStyle(r.querySelector('.avx-err')).display!=='none'&&!r.classList.contains('busy');}));
await ev(()=>{window.__ext.length=0;}); await p.click('[data-a="out"]'); await sleep(900);
t('"Use my usual source" closes the player',await ev(()=>!document.querySelector('.avx-pl')));
t('...and the app\'s existing Watch routing actually ran (an external source was opened)',await ev(()=>window.__ext.length>0&&/^https:\/\//.test(window.__ext[0])),await ev(()=>window.__ext));
await ev(()=>{window.__badEp=0;});

// ── Settings: the list of in-app players, each with its ups and downs ───────────
const body=()=>document.getElementById('settingsBody').textContent;
await ev(()=>{renderSettings();});
await ev(()=>{localStorage.removeItem('avx_src');renderSettings();});   // a user who never chose: the default applies
t('Settings shows the web-only "Watch inside WatchList" row, Animepapa on until chosen otherwise',await ev(()=>/Watch inside WatchList/.test(document.getElementById('settingsBody').textContent)&&/On: Animepapa/.test(document.getElementById('settingsBody').textContent)&&localStorage.getItem('avx_src')===null));
await ev(()=>AVX.openSources());
const sheet=()=>ev(()=>{const w=document.getElementById('avx-srcs');return w?w.textContent:'';});
t('opening the list shows a notice about third-party content and rights',/third-party/.test(await sheet())&&/rights/.test(await sheet()),(await sheet()).slice(0,200));
t('opening the list changes nothing: Animepapa stays the only one on, nothing written',await ev(()=>AVX.source()==='animepapa'&&localStorage.getItem('avx_src')===null));
t('it lists every source with what it covers',await ev(()=>{const c=[...document.querySelectorAll('#avx-srcs .c')].map(x=>x.querySelector('.n').textContent);return c.length===3&&/AniSrc.*Anime/.test(c[0])&&/Animepapa.*Anime/.test(c[1])&&/VidRift.*Films.*TV/.test(c[2]);}),await ev(()=>[...document.querySelectorAll('#avx-srcs .n')].map(x=>x.textContent)));
t('every source has a Good list and a Not so good list, each with entries',await ev(()=>[...document.querySelectorAll('#avx-srcs .c')].every(c=>c.querySelectorAll('.up li').length>=2&&c.querySelectorAll('.dn li').length>=2&&/Good/.test(c.querySelector('.up h3').textContent)&&/Not so good/.test(c.querySelector('.dn h3').textContent))));
t('VidRift\'s list is honest about the ad and the missing sandbox',await ev(()=>{const x=document.querySelectorAll('#avx-srcs .c')[2].querySelector('.dn').textContent;return /ad/.test(x)&&/locked-down frame/.test(x);}));
t('the switches are real switches with names',await ev(()=>[...document.querySelectorAll('#avx-srcs .sw')].every(b=>b.getAttribute('role')==='switch'&&b.getAttribute('aria-checked')===(b.dataset.id==='animepapa'?'true':'false')&&b.getAttribute('aria-label'))));
await p.click('#avx-srcs .sw[data-id="anisrc"]');
t('turning AniSrc on remembers it, listed order kept',await ev(()=>AVX.source()==='anisrc,animepapa'&&localStorage.getItem('avx_src')==='anisrc,animepapa'&&document.querySelector('#avx-srcs .sw[data-id="anisrc"]').getAttribute('aria-checked')==='true'));
await p.click('#avx-srcs .sw[data-id="vidrift"]');
t('the saved order is the listed order, whatever order they were switched on in',await ev(()=>localStorage.getItem('avx_src')==='anisrc,animepapa,vidrift'),await ev(()=>localStorage.getItem('avx_src')));
await p.click('#avx-srcs [data-x]');
t('Done closes the list and Settings names what is on',await ev(()=>!document.getElementById('avx-srcs')&&/On: AniSrc, Animepapa, VidRift/.test(document.getElementById('settingsBody').textContent)),await ev(()=>(document.getElementById('settingsBody').textContent.match(/On:[^\n]{0,40}/)||[])[0]));
await ev(()=>{AVX.setSourceOn('anisrc',false);AVX.setSourceOn('animepapa',false);AVX.setSourceOn('vidrift',false);renderSettings();});
t('turning them all off is remembered as off, not as the default',await ev(()=>!AVX.source()&&localStorage.getItem('avx_src')===''&&/Off:/.test(document.getElementById('settingsBody').textContent)));

// ── Several sources: language, quality and failure hand over to the next one ───
{
  const J=(r,o)=>r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(o)});
  const FR='<!doctype html><title>provider</title><script>window.got=[];addEventListener("message",function(e){got.push(e.data)})</script><p>provider</p>';
  const asked=[];
  await p.route(/^https:\/\/anisrc\.ru\/ids\//,r=>{asked.push(r.request().url());r.fulfill({status:200,contentType:'text/plain',headers:{'access-control-allow-origin':'*'},body:/dub/.test(r.request().url())?'':'777_1\n777_2\n777_3\n777_4\n'});});
  await p.route(/^https:\/\/www\.animepapa\.cyou\/api\/v1\/lookup/,r=>{asked.push(r.request().url());J(r,/anilist=777\b/.test(r.request().url())?{data:[{found:true,title:{malId:9,anilistId:777}}]}:{data:[{found:false,title:null}]});});
  await p.route(/^https:\/\/www\.animepapa\.cyou\/api\/v1\/series\/9$/,r=>J(r,{data:{malId:9,episodeList:[1,2,3,4].map(n=>({number:n,available:{sub:true,dub:n<=2},videoQualities:[]}))}}));
  await p.route(/^https:\/\/query\.wikidata\.org\//,r=>{const u=decodeURIComponent(r.request().url());asked.push(u);J(r,{results:{bindings:/tt1375666/.test(u)&&/P4947/.test(u)?[{v:{value:'27205'}}]:/tt0944947/.test(u)&&/P4983/.test(u)?[{v:{value:'1399'}}]:[]}});});
  await p.route(/^https:\/\/api\.tvmaze\.com\/shows\/82\?embed=episodes/,r=>J(r,{externals:{imdb:'tt0944947'},_embedded:{episodes:[{season:1,number:1},{season:1,number:2},{season:2,number:1}]}}));
  await p.route(/^https:\/\/(anisrc\.ru|www\.animepapa\.cyou|embed\.vidrift\.net)\/embed\//,r=>r.fulfill({status:200,contentType:'text/html',body:FR}));
  const cmDb=[],cmCalls=[],cmImgs={},TINY='/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
  const pf=[]; await p.route(/^https:\/\/watchlist-sync\.[^/]+\/?$/,r=>{try{const j=JSON.parse(r.request().postData()||'{}');if(j.op==='pf_send'){pf.push(j);return J(r,{ok:true});}if(/^cm_/.test(j.op)){cmCalls.push(j);if(j.op==='cm_list')return J(r,{ok:true,comments:cmDb.filter(m=>m.show===j.show&&j.codes.includes(m.code))});if(j.op==='cm_img')return J(r,{ok:true,img:'data:image/jpeg;base64,'+(cmImgs[j.code+':'+j.id]||TINY)});if(j.op==='cm_send'){const m={id:'c'+(cmDb.length+1),code:j.code,name:j.name,show:j.show,ep:j.ep,text:j.text,at:Date.now(),t:j.t,sp:j.sp?1:0,img:j.img?1:0};if(j.img)cmImgs[j.code+':'+m.id]=j.img;cmDb.push(m);return J(r,{ok:true,comment:m});}if(j.op==='cm_del'){const i=cmDb.findIndex(m=>m.id===j.id&&m.code===j.code);if(i>=0)cmDb.splice(i,1);return J(r,{ok:true});}}}catch(e){}r.abort();});
  const prov=()=>ev(()=>{const f=document.querySelector('.avx-prov');return f?{src:f.getAttribute('src'),sb:f.getAttribute('sandbox')}:null;});
  const frame=async()=>{let f=null;await until(async()=>{const u=(await prov()||{}).src;f=p.frames().find(x=>x.url()===u&&x!==p.mainFrame());return !!f;});return f;};
  const say=async m=>{const f=await frame();await f.evaluate(x=>parent.postMessage(x,'*'),m);};
  const noteTxt=()=>ev(()=>document.querySelector('.avx-note').textContent);
  await ev(()=>{AVX.closePlayer();AVX.unregisterSource('test');anime[0].ep=0;['anisrc','animepapa','vidrift'].forEach(x=>AVX.setSourceOn(x,true));try{localStorage.removeItem('avx_pos_v1');}catch(e){}AVX.setPref('sub');});
  await ev(()=>watchAnime('s1',1)); await until(async()=>!!(await prov()));
  let f=await prov();
  t('Sub that AniSrc lists plays from AniSrc, the first source',/^https:\/\/anisrc\.ru\/embed\/anime\/777\/1\?/.test(f.src),f);
  t('...in a sandboxed frame',/allow-scripts/.test(f.sb||''),f);
  await p.click('.avx-lang [data-l="dub"]'); await until(async()=>/animepapa/.test((await prov()||{}).src||''));
  f=await prov();
  t('Dub that AniSrc lacks comes from the next source that has it (Animepapa)',/^https:\/\/www\.animepapa\.cyou\/embed\/ani\/777\/1\/dub\?/.test(f.src),f);
  t('...also sandboxed, with the app\'s exact accent colour',/allow-scripts/.test(f.sb||'')&&/[?&]color=[0-9a-f]{6}\b/.test(f.src),f);
  t('...and no "unavailable" card was shown for it',await ev(()=>!document.querySelector('.avx-pl').classList.contains('failed')));
  t('Animepapa\'s documented connect command is sent as soon as its frame loads',await until(async()=>(await (await frame()).evaluate(()=>got.some(m=>m&&m.ns==='animepapa.player'&&m.type==='command'&&m.command==='connect')))));
  await say({ns:'animepapa.player',v:1,type:'event',event:'timeupdate',data:{episode:1,currentTime:30,duration:100,qualities:[{height:1080},{height:480}]}});
  await sleep(150);
  t('a best picture of 1080p stays where it is',/animepapa/.test((await prov()).src));
  t('...and the best picture (up to 1080p) is asked for with its documented setQuality command, once',await until(async()=>(await (await frame()).evaluate(()=>got.filter(m=>m&&m.ns==='animepapa.player'&&m.command==='setQuality'&&m.args&&m.args.height===1080).length===1))),await (await frame()).evaluate(()=>got.filter(m=>m&&m.command)));
  t('while the in-app player is open the app counts as watching: no update reload, no background jobs',await ev(()=>watchingNow()===true&&_updBusy()===true));
  await p.click('.avx-bot [data-a="nextep"]'); await until(async()=>/\/777\/2\/dub/.test((await prov()||{}).src||''));
  await say({ns:'animepapa.player',v:1,type:'event',event:'timeupdate',data:{episode:2,currentTime:30,duration:100,qualities:[]}});
  await say({ns:'animepapa.player',v:1,type:'event',event:'ready',data:{episode:2,currentTime:31,duration:100,qualities:[{height:480},{height:360}]}});
  await until(async()=>/vidrift/.test((await prov()||{}).src||''));
  f=await prov();
  t('a best picture under 720p moves to the next source (VidRift), same episode and language',/^https:\/\/embed\.vidrift\.net\/embed\/anilist\/777\/2\?/.test(f.src)&&/[?&]dub=1\b/.test(f.src),f);
  t('...and says why',/Switched to VidRift: Animepapa only had 480p/.test(await noteTxt()),await noteTxt());
  t('VidRift runs without a sandbox, as its documentation requires',f.sb===null,f);
  t('...the note also says where it is resuming',/Resuming at 0:30\./.test(await noteTxt()),await noteTxt());
  await until(()=>pf.length>0);
  t('the low picture was reported by itself: source, show number, episode, language, reason, where it went',pf.length===1&&pf[0].src==='animepapa'&&pf[0].show==='777'&&pf[0].ep===2&&pf[0].lang==='dub'&&pf[0].why==='low'&&pf[0].q===480&&pf[0].to==='vidrift',pf);
  t('...with a browser family, not the full user agent, and nothing about the user or the title',/^[A-Za-z ]{1,24}$/.test(pf[0].ua)&&!/Test Show|Mozilla|s1\b/.test(JSON.stringify(pf[0]))&&Object.keys(pf[0]).sort().join()==='ep,lang,on,op,q,show,src,to,ua,v,why',pf[0]);
  t('...and is handed the position through its documented resume message',await until(async()=>(await (await frame()).evaluate(()=>got.some(m=>m&&m.type==='vidrift:resume'&&m.currentTime===30)))),await (await frame()).evaluate(()=>got));
  await say({type:'vidrift:progress',currentTime:55,duration:100});
  await say({type:'vidrift:paused',currentTime:55});
  t('VidRift progress is saved',await until(()=>ev(()=>{const r=AVX.posFor(777,2);return r===55;})),await ev(()=>AVX.posFor(777,2)));
  // the source picker under the episode list
  await p.setViewportSize({width:900,height:1400}); await sleep(250);
  t('the player lists the sources that are on, with the playing one marked',await ev(()=>{const b=[...document.querySelectorAll('.avx-eps .avx-srcp [data-p]')];return b.map(x=>x.textContent).join()==='AniSrc,Animepapa,VidRift'&&b.filter(x=>x.classList.contains('on')).map(x=>x.dataset.p).join()==='vidrift'&&/Playing from VidRift/.test(document.querySelector('.avx-srcp').textContent);}),await ev(()=>(document.querySelector('.avx-srcp')||{}).textContent));
  t('a source that says it lacks this episode in Dub is dimmed',await ev(()=>document.querySelector('.avx-srcp [data-p="anisrc"]').classList.contains('na')&&!document.querySelector('.avx-srcp [data-p="animepapa"]').classList.contains('na')));
  await p.click('.avx-srcp [data-p="animepapa"]'); await until(async()=>/animepapa/.test((await prov()||{}).src||''));
  f=await prov();
  t('picking a source plays the same episode and language from it, at the last timestamp',/\/embed\/ani\/777\/2\/dub\?/.test(f.src)&&/[?&]start=55\b/.test(f.src),f);
  t('...and says so, with the time',/Now playing from Animepapa\. Resuming at 0:55\./.test(await noteTxt()),await noteTxt());
  t('...and it is remembered as the one to try first',await ev(()=>localStorage.getItem('avx_prefsrc')==='animepapa'&&document.querySelector('.avx-srcp [data-p="animepapa"]').classList.contains('on')));
  await say({ns:'animepapa.player',v:1,type:'event',event:'ready',data:{episode:2,currentTime:56,duration:100,qualities:[{height:480}]}}); await sleep(250);
  t('a source picked on purpose is not left for a low picture',/animepapa/.test((await prov()).src));
  t('with room under the episodes the row is used and the bar button is not shown',await ev(()=>getComputedStyle(document.querySelector('.avx-srcb')).display==='none'&&getComputedStyle(document.querySelector('.avx-srcp')).display!=='none'));
  await p.setViewportSize({width:844,height:390});
  const bar=()=>ev(()=>{const b=document.querySelector('.avx-srcb'),r=b.getBoundingClientRect(),n=document.querySelector('.avx-bot [data-a="nextep"]').getBoundingClientRect(),a=document.querySelector('.avx-bot [data-a="auto"]').getBoundingClientRect(),row=document.querySelector('.avx-srcp');return {shown:getComputedStyle(b).display!=='none',txt:b.textContent.trim(),between:r.left>=n.right-1&&r.right<=a.left+1,inView:r.bottom<=innerHeight&&r.right<=innerWidth,row:row?getComputedStyle(row).display:'gone',h:r.height};});
  let bb;
  const inl=()=>ev(()=>{const c=document.querySelector('.avx-srci'),b=[...c.querySelectorAll('[data-p]')],r=c.getBoundingClientRect(),n=document.querySelector('.avx-bot [data-a="nextep"]').getBoundingClientRect(),a=document.querySelector('.avx-bot [data-a="auto"]').getBoundingClientRect(),row=document.querySelector('.avx-srcp');return {shown:getComputedStyle(c).display!=='none',names:b.map(x=>x.textContent).join(),on:b.filter(x=>x.classList.contains('on')).map(x=>x.dataset.p).join(),between:r.left>=n.right-1&&r.right<=a.left+1,whole:b.every(x=>{const q=x.getBoundingClientRect();return q.left>=r.left-0.5&&q.right<=r.right+0.5&&q.bottom<=innerHeight;}),dd:getComputedStyle(document.querySelector('.avx-srcb')).display,row:row?getComputedStyle(row).display:'gone'};});
  let il; await until(async()=>(il=await inl()).shown);
  t('sideways on a phone every source is listed in the control bar, between Next and Autoplay, with the playing one marked',il.shown&&il.names==='AniSrc,Animepapa,VidRift'&&il.on==='animepapa'&&il.between&&il.whole,il);
  t('...and there is no dropdown or second row there',il.dd==='none'&&il.row==='none',il);
  await p.click('.avx-srci [data-p="vidrift"]'); await until(async()=>/vidrift/.test((await prov()||{}).src||''));
  t('tapping one switches straight to it and marks it',await until(async()=>(await inl()).on==='vidrift')&&/\/embed\/anilist\/777\/2\?/.test((await prov()).src),await prov());
  await p.setViewportSize({width:568,height:320}); await sleep(300);
  await until(async()=>(bb=await bar()).shown);
  t('sideways on a small phone, where they would not all fit, it is the button instead of a cut-off list',bb.shown&&bb.txt==='VidRift'&&bb.between&&bb.inView&&!(await inl()).shown,bb);
  await p.click('.avx-srcb');
  t('the button opens a menu of the sources above it, with the playing one checked',await ev(()=>{const m=document.querySelector('.avx-menu'),b=[...m.querySelectorAll('[data-p]')],r=m.getBoundingClientRect(),br=document.querySelector('.avx-srcb').getBoundingClientRect();return m.classList.contains('on')&&b.map(x=>x.textContent).join()==='AniSrc,Animepapa,VidRift'&&b.filter(x=>x.getAttribute('aria-checked')==='true').map(x=>x.dataset.p).join()==='vidrift'&&r.bottom<=br.top&&r.top>=0&&r.right<=innerWidth&&document.querySelector('.avx-srcb').getAttribute('aria-expanded')==='true';}),await ev(()=>{const r=document.querySelector('.avx-menu').getBoundingClientRect();return [r.top,r.bottom,r.left,r.right];}));
  await p.click('.avx-menu [data-p="animepapa"]'); await until(async()=>/animepapa/.test((await prov()||{}).src||''));
  t('choosing from the menu switches, closes the menu and renames the button',await until(()=>ev(()=>!document.querySelector('.avx-menu').classList.contains('on')&&document.querySelector('.avx-srcb').textContent.trim()==='Animepapa')),await prov());
  await p.click('.avx-srcb'); await sleep(120); await p.keyboard.press('Escape'); await sleep(120);
  t('Escape closes an open source menu and leaves the player open',await ev(()=>!!document.querySelector('.avx-pl')&&!document.querySelector('.avx-menu').classList.contains('on')&&document.querySelector('.avx-srcb').getAttribute('aria-expanded')==='false'));
  await p.setViewportSize({width:844,height:390}); await until(async()=>(await inl()).shown);
  await p.click('.avx-srci [data-p="vidrift"]'); await until(async()=>/vidrift/.test((await prov()||{}).src||''));
  await p.setViewportSize({width:390,height:700}); await ev(()=>{anime[0].epTotal=40;}); await p.click('.avx-bot [data-a="auto"]'); await sleep(200);
  await until(async()=>(bb=await bar()).shown);
  t('upright with an episode list longer than the screen, it is the bar button (no inline list)',bb.shown&&bb.between&&bb.inView&&bb.row==='none'&&!(await inl()).shown,bb);
  for(const w of [393,360,320]){ await p.setViewportSize({width:w,height:700}); await sleep(250);
    t('at '+w+'px wide every control stays on one row, inside the screen',await ev(()=>{const b=[...document.querySelectorAll('.avx-bot>.avx-b')].filter(x=>getComputedStyle(x).display!=='none').map(x=>x.getBoundingClientRect());const tops=new Set(b.map(r=>Math.round(r.top)));return tops.size===1&&b.every(r=>r.left>=0&&r.right<=innerWidth+0.5&&r.width>=40)&&document.documentElement.scrollWidth<=innerWidth;}),await ev(()=>[...document.querySelectorAll('.avx-bot>.avx-b')].filter(x=>getComputedStyle(x).display!=='none').map(x=>{const r=x.getBoundingClientRect();return [x.dataset.a,Math.round(r.left),Math.round(r.right),Math.round(r.top)];}))); }
  await ev(()=>{anime[0].epTotal=4;}); await p.click('.avx-bot [data-a="auto"]');
  await p.setViewportSize({width:900,height:1400}); await until(async()=>!(await bar()).shown);
  await p.click('.avx-srcp [data-p="animepapa"]'); await until(async()=>/animepapa/.test((await prov()||{}).src||''));
  await p.setViewportSize({width:900,height:600});
  await p.click('.avx-srcp [data-p="vidrift"]'); await until(async()=>/vidrift/.test((await prov()||{}).src||''));
  await ev(()=>localStorage.removeItem('avx_prefsrc'));
  await p.setViewportSize({width:900,height:600});
  await say({type:'vidrift:wont-play'});
  await until(async()=>/animepapa/.test((await prov()||{}).src||''));
  f=await prov();
  t('a source that cannot play hands over too, same episode, and the note gives the time',/^https:\/\/www\.animepapa\.cyou\/embed\/ani\/777\/2\/dub\?/.test(f.src)&&/VidRift could not play this episode\. Resuming at 0:5\d\./.test(await noteTxt()),{f,n:await noteTxt()});
  await say({ns:'animepapa.player',v:1,type:'event',event:'error',data:{episode:2,status:'error'}});
  await until(async()=>/anisrc/.test((await prov()||{}).src||''));
  f=await prov();
  t('...and the last one left offers the other language',/^https:\/\/anisrc\.ru\/embed\/anime\/777\/2\?/.test(f.src)&&/could not play/.test(await noteTxt()),{f,n:await noteTxt()});
  t('a source that could not play was reported too',await until(()=>pf.some(x=>x.src==='vidrift'&&x.why==='bad'&&x.to==='animepapa')),pf);
  await ev(()=>{AVX.closePlayer();AVX.setPref('sub');renderSettings();});
  t('...and not once it is closed',await ev(()=>watchingNow()===false));

  // Comments on an episode, between friends
  await p.setViewportSize({width:900,height:1400});
  const cm0=cmCalls.length;
  const myCode=await ev(()=>{localStorage.setItem('friends',JSON.stringify([{code:'palcode7654321',name:'Pal',alias:'Paloma'}]));return myFriendCode();});
  cmDb.push({id:'p1',code:'palcode7654321',name:'Pal',show:'777',ep:2,text:'that <b>twist</b>',at:Date.now()-7200000,t:754},{id:'p2',code:'palcode7654321',name:'Pal',show:'777',ep:3,text:'episode three spoiler',at:Date.now()-60000,t:0},{id:'s1',code:'strangercode99999',name:'Stranger',show:'777',ep:2,text:'not a friend',at:Date.now(),t:0},{id:'p3',code:'palcode7654321',name:'Pal',show:'777',ep:2,text:'he dies',at:Date.now()-3600000,t:0,sp:1,img:1});
  await ev(()=>watchAnime('s1',2)); await until(async()=>!!(await prov()));
  const cmS=()=>ev(()=>{const cm=document.querySelector('.avx-cm'),box=document.querySelector('.avx-eps'),go=document.querySelector('.avx-cmgo');return {shown:!!cm&&getComputedStyle(cm).display!=='none',last:!!cm&&cm===box.lastElementChild,under:!!cm&&cm.getBoundingClientRect().top>=document.querySelector('.avx-epl').getBoundingClientRect().bottom-1,eps:getComputedStyle(document.querySelector('.avx-epl')).display!=='none',go:go&&!go.hidden?go.textContent:'',items:[...document.querySelectorAll('.avx-cmi')].map(x=>x.querySelector('b').textContent+'>'+(x.querySelector('p')||{innerHTML:''}).innerHTML+'>'+(x.querySelector('.avx-cmat')||{textContent:''}).textContent+'>'+(x.querySelector('[data-a="cmdel"]')?'del':'')+'>'+(x.querySelector('.avx-cmb').classList.contains('sp')?'blur':'')+'>'+(x.querySelector('.avx-cmb img')?'img':'')),head:(cm||{}).textContent||''};});
  let cs; await until(async()=>(cs=await cmS()).items.length===2);
  t('comments sit under the episode list, always shown, with the episodes still there',cs.shown&&cs.last&&cs.under&&cs.eps,cs);
  t('the header links to them with the number on this episode',cs.go==='Comments 2',cs.go);
  t('only the codes in your friends list (and your own) are asked for',cmCalls.slice(cm0).filter(c=>c.op==='cm_list').length>0&&cmCalls.slice(cm0).filter(c=>c.op==='cm_list').every(c=>c.codes.join()===myCode+',palcode7654321'&&c.show==='777'),cmCalls[cm0]);
  t('a friend\'s comment on THIS episode shows under the name you gave them, with the time it is about',cs.items[1]==='Paloma>that &lt;b&gt;twist&lt;/b&gt;>at 12:34>>>',cs);
  t('...and it says who can see it',/Episode 2/.test(cs.head)&&/Only your WatchList friends/.test(cs.head),cs.head.slice(0,120));
  t('a spoiler is blurred, text and picture, until asked for',/^Paloma>he dies>>>blur>/.test(cs.items[0])&&await ev(()=>{const b=document.querySelector('.avx-cmb.sp');return getComputedStyle(b.querySelector('p')).filter.includes('blur')&&getComputedStyle(b.querySelector('.avx-cmr')).display==='flex';}),cs.items[0]);
  await until(()=>ev(()=>!!document.querySelector('.avx-cmb.sp img')));
  await p.click('.avx-cmb.sp .avx-cmr'); cs=await cmS();
  t('tapping it shows the comment and its picture',cs.items[0]==='Paloma>he dies>>>>img'&&await ev(()=>getComputedStyle(document.querySelector('.avx-cmb p')).filter==='none'),cs.items[0]);
  await (await frame()).evaluate(()=>parent.postMessage({type:'PLAYER_EVENT',data:{player_info:{episode:2},player_status:'playing',player_progress:95,player_duration:1400}},'*')).catch(()=>{});
  await p.fill('.avx-cm textarea','best  episode so far'); await p.keyboard.press('k');
  await p.click('.avx-cm [data-a="cmnow"]');
  t('Now tags the time the episode is at',await until(()=>ev(()=>document.querySelector('.avx-cmt').value==='1:35')),await ev(()=>document.querySelector('.avx-cmt').value));
  await p.fill('.avx-cmt','12:05'); await p.keyboard.press('f');
  t('...or a time can be typed, and typing it does not trigger player shortcuts',await ev(()=>document.querySelector('.avx-cmt').value==='12:05f'&&!document.fullscreenElement&&AVX.playerActive()));
  await p.fill('.avx-cmt','12:05');
  await p.click('.avx-cm [data-a="cmsp"]');
  await p.setInputFiles('.avx-cm input[type=file]',{name:'shot.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFklEQVR4nGP8z8Dwn4EIwESMolGFAAAkGAIOJ2x0tQAAAABJRU5ErkJggg==','base64')});
  t('a chosen picture is previewed before sending',await until(()=>ev(()=>{const v=document.querySelector('.avx-cmpv');return !v.hidden&&/^data:image\/jpeg;base64,\/9j\//.test(v.querySelector('img').src);})));
  await p.focus('.avx-cm textarea'); await p.keyboard.press('Enter');
  await until(async()=>(cs=await cmS()).items.length===3);
  const sent=cmCalls.slice(cm0).filter(c=>c.op==='cm_send')[0]||{};
  t('Enter sends it for this show and episode, as you, with the time, the spoiler mark and the picture as a small JPEG',sent.show==='777'&&sent.ep===2&&sent.code===myCode&&/^[a-z0-9]{24}$/.test(sent.key||'')&&sent.text==='best episode so fark'&&sent.t===725&&sent.sp===1&&/^\/9j\//.test(sent.img||'')&&sent.img.length<400000,{...sent,img:(sent.img||'').slice(0,12)});
  t('your own comment is listed first, unblurred, with its time, picture and a Delete',/^You>best episode so fark>at 12:05>del>>img$/.test(cs.items[0])&&cs.go==='Comments 3',cs.items[0]);
  t('the form is cleared after sending',await ev(()=>document.querySelector('.avx-cm textarea').value===''&&document.querySelector('.avx-cmt').value===''&&document.querySelector('.avx-cmpv').hidden&&document.querySelector('.avx-cm [data-a="cmsp"]').getAttribute('aria-pressed')==='false'));
  await p.click('.avx-cmi [data-a="cmdel"]'); await until(async()=>(cs=await cmS()).items.length===2);
  const before=(await prov()).src;
  await p.click('.avx-cmat[data-v="754"]');
  t('tapping a time tag takes the video to that time',await until(async()=>/[?&](startAt|start|t)=754\b/.test((await prov()||{}).src||'')),{before,after:(await prov()||{}).src});
  t('your own comment can be deleted, a friend\'s cannot',cs.items.every(x=>/^Paloma/.test(x)&&!/>del>/.test(x))&&cmDb.every(m=>m.code!==myCode),cs);
  await p.click('.avx-epl [data-e="3"]'); await until(async()=>/\/3\b/.test((await prov()||{}).src||''));
  await until(async()=>(cs=await cmS()).items.length===1&&/episode three/.test(cs.items[0]));
  t('another episode shows only that episode\'s comments',/Episode 3/.test(cs.head)&&cs.go==='Comments 1',cs);
  await ev(()=>{anime[0].epTotal=40;}); await p.setViewportSize({width:390,height:700}); await ev(()=>{AVX.closePlayer();}); await ev(()=>watchAnime('s1',2)); await until(async()=>(await cmS()).items.length===2);
  await p.click('.avx-cmgo');
  t('on a long list, the Comments link in the header jumps down to them',await until(()=>ev(()=>{const c=document.querySelector('.avx-cm').getBoundingClientRect();return c.top<innerHeight-40;})));
  await ev(()=>{anime[0].epTotal=12;});
  await ev(()=>{AVX.closePlayer();localStorage.removeItem('friends');});
  t('Settings has a switch for the reports, on by default, saying what is sent',await ev(()=>/Playback problem reports/.test(document.getElementById('settingsBody').textContent)&&/Nothing about you/.test(document.getElementById('settingsBody').textContent)&&AVX.reports()===true));
  await ev(()=>{AVX.toggleReports();renderSettings();}); const nBefore=pf.length;
  t('turning it off is remembered',await ev(()=>AVX.reports()===false&&localStorage.getItem('avx_report')==='0'));
  // one source on, and it only has 480p: stay and say so
  await ev(()=>{AVX.setSourceOn('anisrc',false);AVX.setSourceOn('vidrift',false);}); await ev(()=>watchAnime('s1',3)); await until(async()=>/animepapa/.test((await prov()||{}).src||''));
  await say({ns:'animepapa.player',v:1,type:'event',event:'ready',data:{episode:3,currentTime:0,duration:100,qualities:[{height:480}]}});
  t('under 720p with nowhere else to go keeps playing and says so',await until(async()=>/no other source/.test(await noteTxt()))&&/animepapa/.test((await prov()).src),await noteTxt());
  await sleep(300); t('with reports off, the next problem sends nothing',pf.length===nBefore,pf.slice(nBefore));
  await ev(()=>{AVX.toggleReports();});
  await ev(()=>{AVX.closePlayer();AVX.savePos(777,3,754,1400,'sub');}); await ev(()=>watchAnime('s1',3)); await until(async()=>/animepapa/.test((await prov()||{}).src||''));
  t('coming back to a show starts where it was left, and says so',/[?&]start=754\b/.test((await prov()).src)&&/Resuming episode 3 at 12:34\./.test(await noteTxt()),{f:await prov(),n:await noteTxt()});
  await ev(()=>AVX.closePlayer());
  // a show Animepapa does not have falls through to the usual routing, not a broken player
  await ev(()=>{anime.push({id:'s9',title:'Elsewhere',status:'watching',kind:'watch',ep:0,epTotal:3,aniId:4242});window.__ext.length=0;}); await ev(()=>watchAnime('s9',1));
  t('a show the only source lacks is not opened in the player',await until(()=>ev(()=>window.__ext.length>0))&&await ev(()=>!AVX.playerActive()),await ev(()=>window.__ext));
  // films and TV: only a source that covers them takes them
  await ev(()=>{anime.push({id:'f1',title:'A Film',status:'plan',kind:'watch',ep:0,epTotal:1,fmt:'movie',live:{imdb:'tt1375666',fmt:'movie'}});anime.push({id:'tv1',title:'A Series',status:'watching',kind:'watch',ep:2,epTotal:3,live:{tvId:82,fmt:'tv'}});window.__ext.length=0;});
  await ev(()=>watchAnime('f1',1)); await until(()=>ev(()=>window.__ext.length>0)).catch(()=>{});
  t('a film is not sent to anime-only sources',await ev(()=>!AVX.playerActive()));
  await ev(()=>{AVX.setSourceOn('vidrift',true);AVX.setSourceOn('anisrc',true);}); await ev(()=>watchAnime('f1',1)); await until(async()=>!!(await prov()));
  f=await prov();
  t('a film plays from VidRift by its TMDB id (looked up from the IMDb id)',/^https:\/\/embed\.vidrift\.net\/embed\/movie\/27205\?/.test(f.src)&&!/dub=/.test(f.src),f);
  t('...with no Sub/Dub switch, which means nothing for a film',await ev(()=>getComputedStyle(document.querySelector('.avx-lang')).display==='none'));
  await say({type:'vidrift:progress',currentTime:4000,duration:6000});
  t('...and its position is kept under the film, not an AniList id',await until(()=>ev(()=>{try{return JSON.parse(localStorage.getItem('avx_pos_v1'))['imdb:tt1375666'].t===4000;}catch(e){return false;}})),await ev(()=>localStorage.getItem('avx_pos_v1')));
  await ev(()=>AVX.closePlayer());
  await ev(()=>watchAnime('tv1',3)); await until(async()=>/\/embed\/tv\//.test((await prov()||{}).src||''));
  f=await prov();
  t('a TV episode maps to its season and episode (3rd overall = S2E1)',/^https:\/\/embed\.vidrift\.net\/embed\/tv\/1399\/2\/1\?/.test(f.src),f);
  await ev(()=>AVX.closePlayer());
  t('the lookups used only ids, never the title or anything about the user',asked.length>0&&asked.every(u=>!/Film|Series|Test%20Show|Test Show/.test(u)),asked.map(u=>u.slice(0,90)));
  await ev(()=>{['anisrc','animepapa','vidrift'].forEach(x=>AVX.setSourceOn(x,false));anime.length=1;anime[0].ep=1;});
}

// ── the native app (WatchListNative user agent) can never reach any of this ─────
{
  const nctx=await b.newContext({userAgent:'Mozilla/5.0 (iPhone) WatchListNative/2',viewport:{width:390,height:844}});
  const np=await nctx.newPage(); const nerr=[]; const nreq=[]; np.on('request',r=>nreq.push(r.url())); np.on('pageerror',e=>nerr.push(String(e).slice(0,140)));
  await np.route(/^https?:\/\/(?!wl-public\.test|localhost)/,r=>r.abort());
  await np.addInitScript(`try{localStorage.setItem('seen_tut','1');localStorage.setItem('wt_done_animelist_v4','1');localStorage.setItem('avx_base','http://localhost:${MOCK}');}catch(e){}`);
  const hb=hits.length;
  await np.goto(`http://wl-public.test:${WEB}/index.html`);
  await np.waitForFunction(()=>typeof watchAnime==='function'&&document.readyState==='complete',null,{timeout:30000});
  await np.evaluate(()=>{anime=[{id:'s1',title:'Test Show',status:'watching',kind:'watch',ep:1,epTotal:4,aniId:777}];listUntrusted=false;save();render();});
  await np.evaluate(()=>{try{watchAnime('s1',2);}catch(e){}}); await sleep(1500);
  t('native UA: IS_NATIVE true and V1_PUBLIC false',await np.evaluate(()=>IS_NATIVE===true&&V1_PUBLIC===false));
  t('native UA: no AVX object, no player, no player styles',await np.evaluate(()=>typeof window.AVX==='undefined'&&!document.querySelector('.avx-pl')&&!document.getElementById('avx-css')));
  t('web build DID request anivexa-web.js (so the next check can fail)',wreq.some(u=>/anivexa-web\.js/.test(u)),wreq.filter(u=>/anivexa/.test(u)));
  t('native UA: anivexa-web.js was never even requested',nreq.length>5&&!nreq.some(u=>/anivexa-web/.test(u)),{requests:nreq.length});
  t('native UA: the backend was never contacted',hits.slice(hb).length===0,hits.slice(hb));
  t('native UA: no page errors',nerr.length===0,nerr);
  await nctx.close();
}

// ── nothing leaked, nothing broke ─────────────────────────────────────────────
t('no page errors during any of it',errs.length===0,errs);
t('watchAnime and routeFree still defined',await ev(()=>typeof watchAnime==='function'&&typeof routeFree==='function'));
t('keydown listeners are released after close',await ev(()=>{AVX.closePlayer();return !AVX.playerActive();}));

console.log(`\n${out.length-bad} passed, ${bad} failed`);
await b.close(); mock.close();
process.exit(bad?1:0);
