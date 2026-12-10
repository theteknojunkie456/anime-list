// Records the WatchList trailer: the real page, driven through what people can do,
// with captions drawn by the page itself so they use the app's own type and colours.
// Output is silent (no music is bundled). It needs the network, for covers.
//
// run:  node scripts/make-trailer.mjs out.mp4 [seconds-scale]
// Uses chrome-headless-shell only (never real Chrome), and kills it when done.
import {spawn,execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
const PORT=8991,DBG=9551;
const OUT=process.argv[2]||'watchlist-trailer.mp4';
const SCALE=+(process.argv[3]||1);                 // 0.1 for a quick dry run
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if(!existsSync(CHS)){console.log('no chrome-headless-shell at '+CHS);process.exit(1);}
const TMP=`${process.env.TMPDIR||'/tmp'}/wl-trailer`;rmSync(TMP,{recursive:true,force:true});mkdirSync(TMP+'/f',{recursive:true});
const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
const ch=spawn(CHS,['--remote-debugging-port='+DBG,`--user-data-dir=${TMP}/profile`,'--mute-audio','about:blank'],{stdio:'ignore'});
const done=code=>{try{srv.kill();}catch(e){}try{ch.kill();}catch(e){}process.exit(code);};
const wait=ms=>new Promise(r=>setTimeout(r,ms*SCALE));
const rawWait=ms=>new Promise(r=>setTimeout(r,ms));

// ---- the list: real titles and covers from AniList ------------------------
import {readFileSync} from 'node:fs';
const SEED=`${process.env.TMPDIR||'/tmp'}/wl-trailer-seed.json`;
const gq=async(q)=>{for(let k=0;k<5;k++){const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:q})});
  const j=await r.json().catch(()=>null);if(j&&j.data)return j.data.Page.media;
  console.log('AniList said '+r.status+(j&&j.errors?' '+j.errors[0].message:'')+', waiting');await rawWait(k?20000:8000);}throw new Error('AniList would not answer');};
const F='id title{english romaji} episodes chapters volumes coverImage{extraLarge large} bannerImage genres averageScore';
let an,mg;
if(existsSync(SEED)){({an,mg}=JSON.parse(readFileSync(SEED,'utf8')));}
else{an=await gq(`{Page(perPage:16){media(type:ANIME,sort:POPULARITY_DESC,isAdult:false,format:TV){${F}}}}`);
  mg=await gq(`{Page(perPage:8){media(type:MANGA,sort:POPULARITY_DESC,isAdult:false,format:MANGA){${F}}}}`);
  writeFileSync(SEED,JSON.stringify({an,mg}));}
const st=['watching','watching','plan','finished','watching','plan','finished','dropped','plan','finished','watching','plan','finished','plan','finished','plan'];
const items=[];
an.forEach((m,i)=>{const tot=m.episodes||24,s=st[i];
  items.push({id:'a'+i,title:m.title.english||m.title.romaji,status:s,kind:'watch',ep:{watching:Math.max(2,Math.floor(tot/3)),finished:tot,plan:0,dropped:2}[s],epTotal:tot,eps:tot+' eps',aniId:m.id,img:m.coverImage.extraLarge||m.coverImage.large,banner:m.bannerImage||'',genre:m.genres.slice(0,3).join(', '),fav:i%4===0,rating:s==='finished'?9:0,upd:1796000000000-i*1000000,...((s==='watching')?{airAt:Math.floor(Date.now()/1000)+((i%6)+1)*86400+3600*(17+i%5),airEp:Math.max(2,Math.floor(tot/3))+1}:{})});});
mg.forEach((m,i)=>{const s=['watching','plan','finished','watching','plan','plan','finished','watching'][i],tot=m.chapters||60;
  items.push({id:'m'+i,title:m.title.english||m.title.romaji,status:s,kind:'read',ep:{watching:Math.floor(tot/2),finished:tot,plan:0}[s]||0,epTotal:tot,eps:tot+' ch',img:m.coverImage.extraLarge||m.coverImage.large,banner:m.bannerImage||'',genre:m.genres.slice(0,3).join(', '),rating:s==='finished'?8:0,upd:1795000000000-i*1000000});});

// ---- browser plumbing ------------------------------------------------------
let tabs=null;
for(let i=0;i<240;i++){await rawWait(250);try{tabs=await (await fetch('http://127.0.0.1:'+DBG+'/json/list')).json();if(tabs&&tabs.length)break;}catch(e){tabs=null;}}
if(!tabs||!tabs.length){console.log('could not reach the browser');done(1);}
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.onopen=r;ws.onerror=()=>j(new Error('refused'));});
let id=0;const w={};
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&w[m.id])w[m.id](m);};
const cmd=(m,p={})=>new Promise(r=>{const i=++id;w[i]=r;ws.send(JSON.stringify({id:i,method:m,params:p}));});
const ev=async x=>{const r=await cmd('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});
  if(r.result?.exceptionDetails)return 'THREW: '+(r.result.exceptionDetails.exception?.description||'').split('\n')[0];return r.result?.result?.value;};
await cmd('Page.enable');await cmd('Runtime.enable');
await cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
await cmd('Storage.clearDataForOrigin',{origin:'http://localhost:'+PORT,storageTypes:'all'});
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`try{localStorage.setItem('seen_tut','1');localStorage.setItem('wt_done_animelist_v4','1');localStorage.setItem('pop_dismiss_animelist_v4','1');sessionStorage.setItem('wl_booted','1');localStorage.setItem('wl_net_status','approved');const _f=window.fetch.bind(window);window.fetch=(u,o)=>/graphql\\.anilist\\.co|localhost/.test(String(u&&u.url||u))?_f(u,o):Promise.reject(new Error('offline'));}catch(e){}`});
await cmd('Page.navigate',{url:'http://localhost:'+PORT+'/index.html?cb='+Date.now()});
for(let i=0;i<120;i++){await rawWait(250);if((await ev(`typeof render==='function'&&typeof restoreFromIDB==='function'&&document.readyState==='complete'`))===true)break;}
await ev(`(()=>{anime=${JSON.stringify(items)};listUntrusted=false;try{localStorage.setItem('seen_release',RELEASE.v);localStorage.setItem('seen_tut','1');}catch(e){}
  save();render();try{hideJoinGate();}catch(e){}try{finishOnb();}catch(e){}try{wtEnd(true);}catch(e){}try{closeAll();}catch(e){}
  try{document.querySelectorAll('.wlc').forEach(e=>e.remove());}catch(e){}
  const st=document.createElement('style');st.textContent=\`
  #tr-cap{position:fixed;left:16px;right:16px;bottom:104px;z-index:99999;padding:12px 16px;border-radius:14px;pointer-events:none;
    background:color-mix(in srgb,var(--bg2) 88%,transparent);border:1px solid var(--b2);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);
    box-shadow:var(--elev-overlay);opacity:0;transform:translateY(8px);transition:opacity .45s var(--ease-out),transform .45s var(--ease-out);}
  #tr-cap.on{opacity:1;transform:none;}
  #tr-cap b{display:block;font-size:17px;font-weight:800;letter-spacing:-.02em;line-height:1.2;color:var(--t1);}
  #tr-cap span{display:block;margin-top:2px;font-size:13px;font-weight:600;line-height:1.35;color:var(--t2);}
  #tr-x{display:none}.nudge,.fixbar{display:none!important;}
  #tr-tap{position:fixed;z-index:99999;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:2px solid var(--a2);background:color-mix(in srgb,var(--a) 22%,transparent);pointer-events:none;opacity:0;transform:scale(1.5);transition:opacity .12s,transform .3s var(--ease-out);}
  #tr-tap.on{opacity:1;transform:scale(1);}
  #tr-card{position:fixed;inset:0;z-index:100000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:32px;text-align:center;background:var(--bg);opacity:0;pointer-events:none;transition:opacity .6s var(--ease-out);}
  #tr-card.on{opacity:1;}
  #tr-card h1{margin:0;font-size:46px;font-weight:800;letter-spacing:-.045em;line-height:1.2;color:var(--t1);}
  #tr-card p{margin:0;font-size:17px;font-weight:600;line-height:1.35;color:var(--t2);max-width:300px;}\`;document.head.appendChild(st);
  for(const [i,h] of [['tr-cap','<b></b><span></span>'],['tr-tap',''],['tr-card','<h1></h1><p></p>']]){const d=document.createElement('div');d.id=i;d.innerHTML=h;document.body.appendChild(d);}
  return 1;})()`);
await ev(`(()=>{try{setNetStatus('approved');hideJoinGate();}catch(e){}return 1;})()`);
await rawWait(6000);   // covers
await ev(`(()=>{try{setNetStatus('approved');hideJoinGate();closeAll();}catch(e){}return 1;})()`);

// ---- recording: frames with real timestamps -------------------------------
let rec=false,n=0;const frames=[];
(async()=>{while(true){if(!rec){await rawWait(40);continue;}
  const t0=Date.now();const p=await cmd('Page.captureScreenshot',{format:'jpeg',quality:74});
  if(p.result&&rec){const f=`${TMP}/f/${String(n++).padStart(6,'0')}.jpg`;writeFileSync(f,Buffer.from(p.result.data,'base64'));frames.push({f,t:t0});}
  }})();
const cap=(h,s)=>ev(`(()=>{const c=document.getElementById('tr-cap');if(!${JSON.stringify(h)}){c.classList.remove('on');return 1;}
  c.classList.remove('on');setTimeout(()=>{c.querySelector('b').textContent=${JSON.stringify(h)};c.querySelector('span').textContent=${JSON.stringify(s||'')};c.classList.add('on');},350);return 1;})()`);
const card=(h,p)=>ev(`(()=>{const c=document.getElementById('tr-card');if(!${JSON.stringify(h)}){c.classList.remove('on');return 1;}c.querySelector('h1').textContent=${JSON.stringify(h)};c.querySelector('p').textContent=${JSON.stringify(p||'')};c.classList.add('on');return 1;})()`);
// tap something: show a ring on it, then press it
const tap=async sel=>{const r=await ev(`(()=>{const e=typeof ${JSON.stringify(sel)}==='string'?document.querySelector(${JSON.stringify(sel)}):null;if(!e)return 'missing';
  const b=e.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2,t=document.getElementById('tr-tap');t.style.left=x+'px';t.style.top=y+'px';t.classList.add('on');
  setTimeout(()=>{e.click();t.classList.remove('on');},260);return 'ok';})()`);await wait(520);if(r!=='ok')console.log('   tap missed: '+sel);return r;};
const type=async(inp,text,per=120)=>{for(let i=1;i<=text.length;i++){await ev(`(()=>{const e=document.getElementById(${JSON.stringify(inp)});e.focus({preventScroll:true});e.value=${JSON.stringify(text.slice(0,i))};e.dispatchEvent(new Event('input',{bubbles:true}));return 1;})()`);await wait(per);}};
const scrollTo=async(sel,y,ms)=>{await ev(`(()=>{const e=${sel};e.scrollTo({top:${y},behavior:'smooth'});return 1;})()`);await wait(ms);};
const log=(...a)=>console.log(((Date.now()-T0)/1000).toFixed(0).padStart(4)+'s',...a);
const scene=async(h,s,fn)=>{log(h);await cap(h,s);await fn();};

const T0=Date.now();rec=true;
const PG=`document.getElementById('pageEl')`;
// 1 ----- open
await card('WatchList','Everything you watch and read, in one place that stays yours.');await wait(7000);await card('');await wait(900);
// 2 ----- home
await scene('Your whole list, at a glance','The next thing to watch is always on top.',async()=>{await wait(5000);await scrollTo(PG,560,5000);await scrollTo(PG,1300,5500);await scrollTo(PG,0,4500);});
// 3 ----- search
await scene('Search your list','Find anything you saved, as you type.',async()=>{await wait(1200);await type('searchIn','one',260);await wait(3200);await type('searchIn','',10);await ev(`(()=>{const e=document.getElementById('searchIn');e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));e.blur();return 1;})()`);await wait(1500);});
// 4 ----- filters
await scene('See where you are with each','Watching, plan to watch, finished, dropped.',async()=>{await ev(`setFilter('watching');1`);await wait(3000);await ev(`setFilter('plan');1`);await wait(3000);await ev(`setFilter('finished');1`);await wait(3000);await ev(`setFilter('all');1`);await wait(2500);});
// 5 ----- sort
await scene('Sort it your way','Recent, title, rating, and more.',async()=>{await tap('#sortBtn, .sort-btn, [onclick*="openSortMenu"]');await wait(4500);await ev(`closeAll();document.querySelectorAll('.sort-menu.on,.sort-menu.open').forEach(e=>e.classList.remove('on','open'));1`);await wait(1500);});
// 6 ----- manga
await scene('Anime and manga, side by side','Switch lists with one tap. Read picks up where you left off.',async()=>{await ev(`setKind('read');render();1`);await wait(2000);await scrollTo(PG,520,4500);await scrollTo(PG,0,3500);await ev(`setKind('watch');render();1`);await wait(2500);});
// 7 ----- add
await scene('Add anything in seconds','Search a title, tap it, and it lands on your list with its cover.',async()=>{await ev(`openSheet_add();1`);await wait(2500);await type('fTitle','Frieren',280);await wait(5500);await ev(`closeAll();try{closeStats();}catch(e){}try{closeSeasonsDrawer();}catch(e){}try{document.getElementById('wheelView').classList.remove('on');}catch(e){}document.querySelectorAll('.view.on,.fullview.on,#statsView.on,#hubView.on,#forYouView.on,#schedView.on').forEach(e=>e.classList.remove('on'));1`);await wait(1500);});
// 8 ----- title page
await scene('Every title has its own page','Banner, episodes, genres and your own progress.',async()=>{await ev(`openDetail('a4');1`);await wait(4500);const D=`document.getElementById('detailSheet')`;await scrollTo(D,420,4500);await scrollTo(D,900,4500);await scrollTo(D,0,3500);});
// 9 ----- progress
await scene('Tap + as you watch','Your count moves up, and the bar fills in.',async()=>{await ev(`openDetail('a4');1`);await wait(1500);for(let i=0;i<3;i++){await ev(`(()=>{const e=[...document.querySelectorAll('#detailBody button')].find(b=>b.textContent.trim()==='+'||/plus/.test(b.innerHTML));const t=document.getElementById('tr-tap');
      if(e){const b=e.getBoundingClientRect();t.style.left=(b.left+b.width/2)+'px';t.style.top=(b.top+b.height/2)+'px';t.classList.add('on');}
      setTimeout(()=>{bumpEp(1);t.classList.remove('on');},300);return !!e;})()`);await wait(1800);}await wait(1500);});
// 10 ---- status + favourite
await scene('Mark it how you feel','Watching, plan, done or dropped. Heart the ones you love.',async()=>{await tap('[onclick*="setStatus(\'plan\')"], [onclick*="detStatus"]');await wait(2800);await tap('.dt-fav');await wait(3500);await ev(`closeAll();try{closeStats();}catch(e){}try{closeSeasonsDrawer();}catch(e){}try{document.getElementById('wheelView').classList.remove('on');}catch(e){}document.querySelectorAll('.view.on,.fullview.on,#statsView.on,#hubView.on,#forYouView.on,#schedView.on').forEach(e=>e.classList.remove('on'));1`);await wait(1200);});
// 11 ---- seasons
await scene('Every season, film and special','In order, with what you have done with each.',async()=>{await ev(`openDetail('a0');1`);await wait(3500);await ev(`(()=>{const a=anime.find(x=>x.id==='a0');openSeasonsDrawer(a.id);return 1;})()`);await wait(9000);await ev(`closeAll();try{closeStats();}catch(e){}try{closeSeasonsDrawer();}catch(e){}try{document.getElementById('wheelView').classList.remove('on');}catch(e){}document.querySelectorAll('.view.on,.fullview.on,#statsView.on,#hubView.on,#forYouView.on,#schedView.on').forEach(e=>e.classList.remove('on'));1`);await wait(1500);});
// 12 ---- stats
await scene('Your numbers','What you finish, how long it took, and where it goes.',async()=>{await ev(`openStats();1`);await wait(5000);const D=`document.getElementById('statsView')`;await scrollTo(D,500,5500);await scrollTo(D,1100,5500);await wait(1500);await ev(`closeAll();try{closeStats();}catch(e){}try{closeSeasonsDrawer();}catch(e){}try{document.getElementById('wheelView').classList.remove('on');}catch(e){}document.querySelectorAll('.view.on,.fullview.on,#statsView.on,#hubView.on,#forYouView.on,#schedView.on').forEach(e=>e.classList.remove('on'));1`);await wait(1200);});
// 13 ---- schedule
await scene('What airs this week','Your shows, by day, with the time they air.',async()=>{await ev(`openSchedule();1`);await wait(9000);await ev(`closeAll();try{closeStats();}catch(e){}try{closeSeasonsDrawer();}catch(e){}try{document.getElementById('wheelView').classList.remove('on');}catch(e){}document.querySelectorAll('.view.on,.fullview.on,#statsView.on,#hubView.on,#forYouView.on,#schedView.on').forEach(e=>e.classList.remove('on'));1`);await wait(1200);});
// 14 ---- for you
await scene('Picks from what you finished','New things to try, based on your own list.',async()=>{await ev(`openForYou();1`);await wait(8000);await ev(`closeAll();try{closeStats();}catch(e){}try{closeSeasonsDrawer();}catch(e){}try{document.getElementById('wheelView').classList.remove('on');}catch(e){}document.querySelectorAll('.view.on,.fullview.on,#statsView.on,#hubView.on,#forYouView.on,#schedView.on').forEach(e=>e.classList.remove('on'));1`);await wait(1200);});
// 15 ---- pick one
await scene('Cannot decide?','One tap picks something from your plan list.',async()=>{await ev(`closeAll();goHome();1`);await wait(1500);await ev(`decideForMe();1`);await wait(7500);await ev(`closeAll();try{closeStats();}catch(e){}try{closeSeasonsDrawer();}catch(e){}try{document.getElementById('wheelView').classList.remove('on');}catch(e){}document.querySelectorAll('.view.on,.fullview.on,#statsView.on,#hubView.on,#forYouView.on,#schedView.on').forEach(e=>e.classList.remove('on'));1`);await wait(1200);});
// 16 ---- friends
await scene('Send a friend what to watch','Recommendations between people you know. Nothing public.',async()=>{await ev(`openHub();1`);await wait(9000);await ev(`closeAll();try{closeStats();}catch(e){}try{closeSeasonsDrawer();}catch(e){}try{document.getElementById('wheelView').classList.remove('on');}catch(e){}document.querySelectorAll('.view.on,.fullview.on,#statsView.on,#hubView.on,#forYouView.on,#schedView.on').forEach(e=>e.classList.remove('on'));1`);await wait(1200);});
// 17 ---- themes
await scene('Make it yours','Pick a look and the whole app follows.',async()=>{for(const t of ['naruto','luffy','zoro','sasuke','default']){await ev(`pickTheme('${t}');1`);await wait(2800);}});
// 18 ---- settings
await scene('Back it up, import it, keep it','Cloud backup, a list you already keep, reminders when the next episode is out.',async()=>{await ev(`openSheet('settingsSheet');1`);await wait(4500);const D=`document.querySelector('#settingsSheet .sheet-body, #settingsSheet')`;await scrollTo(D,420,5000);await scrollTo(D,900,5000);await wait(1500);await ev(`closeAll();try{closeStats();}catch(e){}try{closeSeasonsDrawer();}catch(e){}try{document.getElementById('wheelView').classList.remove('on');}catch(e){}document.querySelectorAll('.view.on,.fullview.on,#statsView.on,#hubView.on,#forYouView.on,#schedView.on').forEach(e=>e.classList.remove('on'));1`);await wait(1200);});
// 19 ---- close
await cap('');await card('WatchList','Everything you watch and read, in one place that stays yours.');await wait(9000);
rec=false;await rawWait(600);

// ---- encode: frames have real times, so the video runs at real speed -------
const lines=[];frames.forEach((x,i)=>{const d=((i+1<frames.length?frames[i+1].t:x.t+120)-x.t)/1000;lines.push(`file '${x.f}'`,`duration ${d.toFixed(4)}`);});
lines.push(`file '${frames[frames.length-1].f}'`);
writeFileSync(`${TMP}/list.txt`,lines.join('\n'));
const secs=((frames[frames.length-1].t-frames[0].t)/1000);
console.log(`${frames.length} frames, ${secs.toFixed(0)}s`);
try{ws.close();}catch(e){}try{ch.kill();}catch(e){}try{srv.kill();}catch(e){}
execFileSync('ffmpeg',['-loglevel','error','-y','-f','concat','-safe','0','-i',`${TMP}/list.txt`,'-vf','fps=30,scale=780:1688:flags=lanczos,format=yuv420p','-c:v','libx264','-crf','24','-preset','medium','-movflags','+faststart',OUT]);
rmSync(TMP,{recursive:true,force:true});
console.log('wrote '+OUT);process.exit(0);
