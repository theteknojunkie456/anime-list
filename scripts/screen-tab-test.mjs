// MOVIES AND TV IS ITS OWN TAB (he asked 2026-12-09). Films and live-action series live there, are
// never looked up on AniList, a Letterboxd export imports into it, and the diary lists what was finished.
//
// run: node scripts/screen-tab-test.mjs
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
const PORT=8987,DBG=9547;
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if(!existsSync(CHS)){console.log('  skipped: no chrome-headless-shell at '+CHS);process.exit(0);}
const PROFILE=`${process.env.TMPDIR||'/tmp'}/wl-screentab`;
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
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`try{localStorage.setItem('seen_tut','1');}catch(e){}window.fetch=()=>Promise.reject(new Error('offline'));`});
await cmd('Page.navigate',{url:'http://localhost:'+PORT+'/index.html?cb='+Math.random()});
await boot();

// ^ fetch: fixtures for the two databases the third tab uses; anything else is offline
await ev(`window.__asked=[];window.fetch=(u,o)=>{u=String(u);window.__asked.push(u+' '+((o&&o.body)||''));
  const J=x=>Promise.resolve(new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}}));
  if(u.indexOf('cinemeta')>=0&&u.indexOf('/catalog/')>=0)return J({metas:/inception/i.test(u)?[{id:'tt1375666',name:'Inception',releaseInfo:'2010',poster:'p.jpg'}]:/parasite/i.test(u)?[{id:'tt6751668',name:'Parasite',releaseInfo:'2019',poster:'p.jpg'}]:[]});
  if(u.indexOf('cinemeta')>=0&&u.indexOf('/meta/')>=0)return J({meta:{id:'tt1375666',name:'Inception',year:'2010',runtime:'148 min',genres:['Action','Sci-Fi'],imdbRating:'8.8'}});
  if(u.indexOf('tvmaze')>=0&&u.indexOf('/search/')>=0)return J(/inception/i.test(u)?[]:[{show:{id:44933,name:'Severance',premiered:'2022-02-18',network:null,webChannel:{name:'Apple TV+'},image:{medium:'s.jpg'}}}]);
  return Promise.reject(new Error('offline'));};1`);
await ev(`anime=[{id:'a1',title:'Frieren',status:'watching',kind:'watch',ep:3,epTotal:28,aniId:154587,img:'x.jpg'},{id:'m1',title:'Some Manhwa',status:'watching',kind:'read',ep:1},{id:'s1',title:'Severance',status:'watching',kind:'watch',live:1,noLink:1,fmt:'tv',ep:2,epTotal:19,img:'s.jpg'}];listUntrusted=false;save();render();1`);

t('two tabs: it is an anime app first', await ev(`[...document.querySelectorAll('#kindSeg .kseg')].map(b=>b.getAttribute('aria-label'))`), ['Anime','Manga and comics']);
await until(`!!document.getElementById('screenChip')`,60);
t('the filter is offered once there is a film or show, and is off', await ev(`(()=>{const c=document.getElementById('screenChip');return !!c&&c.getAttribute('aria-pressed')+'|'+viewKind;})()`), 'false|watch');
t('the anime tab does not show the live-action series', await ev(`anime.filter(a=>secOf(a)===viewKind).map(a=>a.id).join()`), 'a1');
await ev(`document.getElementById('screenChip').click();1`);
t('turned on, the list shows only those', await ev(`viewKind+':'+anime.filter(a=>secOf(a)===viewKind).map(a=>a.id).join()`), 'screen:s1');
t('it is still something you watch', await ev(`kindOf(anime.find(a=>a.id==='s1'))`), 'watch');
t('AniList is not asked about it', await ev(`coverNeedy().some(a=>a.id==='s1')`), false);

await until(`(document.getElementById('screenChip')||{getAttribute(){}}).getAttribute('aria-pressed')==='true'`,60);
t('the Anime tab stays lit, and the filter says it is on', await ev(`document.querySelector('#kindSeg .kseg').classList.contains('on')+'|'+document.getElementById('screenChip').getAttribute('aria-pressed')`), 'true|true');
// adding a film with the filter on
await ev(`openSheet_add();document.getElementById('fTitle').value='Inception';aiAutofill();1`);
t('the film is found and filled in', await until(`document.getElementById('fEps').value==='1 film'&&document.getElementById('fGenre').value==='Action, Sci-Fi'`,80), true);
t('the search went to the film and TV databases, not AniList', await ev(`window.__asked.some(u=>u.indexOf('cinemeta')>=0)&&window.__asked.some(u=>u.indexOf('tvmaze')>=0)&&!window.__asked.some(u=>u.indexOf('anilist')>=0&&/inception/i.test(u))`), true);
await ev(`document.getElementById('submitBtn').click();1`);
t('it is saved as a film in Movies and TV', await until(`(()=>{const a=anime.find(x=>x.title==='Inception');return !!a&&a.live===1&&a.fmt==='movie'&&a.imdb==='tt1375666'&&a.epTotal===1&&secOf(a)==='screen'&&!a.aniId;})()`,60), true);

// Watch on a film does not go to an anime site
await ev(`window.__out=[];openExternal=(u)=>{window.__out.push(u);};autoOpen=(a,n,u)=>{window.__out.push(u);};routeFree(anime.find(x=>x.title==='Inception'),1);1`);
t('Watch with no link asks for one instead of opening an anime site', await until(`window.__out.length===0&&(document.getElementById('dtPin')||{style:{}}).style.display==='block'`,60), true);
await ev(`(()=>{const f=anime.find(x=>x.title==='Inception');f.srcUrl='https://films.test/watch/inception';window.__out=[];routeFree(f,1);})();1`);
t('with a pinned link it opens that link', await until(`window.__out.join()==='https://films.test/watch/inception'`,60), true);

// a film's page is worded as a film
await ev(`closeAll();openDetail(anime.find(x=>x.title==='Inception').id);1`);
t('a film has no episode counter or episode list', await until(`detailId===anime.find(x=>x.title==='Inception').id&&!document.querySelector('#detailSheet .prog-row, .prog-row')&&!/Episode 1/.test((document.getElementById('dtRich')||{}).textContent||'')`,60), true);
t('and its button says Watch', await ev(`(document.querySelector('.dt-watch[onclick*="watchAnime"]')||{}).textContent.trim()`), 'Watch');
await ev(`openDetail('a1');1`);
t('an anime still has its counter', await until(`!!document.querySelector('.prog-row')`,60), true);
await ev(`closeAll();1`);
// Jellyfin: your own server is where Watch goes for these
await ev(`(()=>{const f=anime.find(x=>x.title==='Inception');delete f.srcUrl;localStorage.setItem('jf_server',JSON.stringify({url:'https://jf.test',token:'tok',uid:'u1',sid:'s1',name:'Home'}));
  const of=window.fetch;window.fetch=(u,o)=>{u=String(u);if(u.indexOf('jf.test/Items')>=0){window.__jfAuth=(o&&o.headers&&o.headers.Authorization)||'';return Promise.resolve(new Response(JSON.stringify({Items:/Inception/i.test(u)?[{Id:'abc123',Name:'Inception',ProductionYear:2010}]:[]}),{headers:{'Content-Type':'application/json'}}));}return of(u,o);};
  window.__out=[];routeFree(f,1);})();1`);
t('before it is matched, Watch opens a search on your server', await until(`window.__out.join()==='https://jf.test/web/#/search.html?query=Inception'`,60), true);
await ev(`jfMatchAll().then(()=>{window.__out=[];routeFree(anime.find(x=>x.title==='Inception'),1);});1`);
t('once matched, Watch opens the title page there', await until(`window.__out.join()==='https://jf.test/web/#/details?id=abc123&serverId=s1'`,60), true);
t('the sign-in goes in the header, to your server only', await ev(`/Token="tok"/.test(window.__jfAuth)&&!window.__asked.some(u=>/tok/.test(u))`), true);
await ev(`(()=>{const f=anime.find(x=>x.title==='Inception');f.srcUrl='https://films.test/watch/inception';window.__out=[];routeFree(f,1);})();1`);
t('a link pinned on the title still wins', await until(`window.__out.join()==='https://films.test/watch/inception'`,60), true);
await ev(`jfDisconnect();closeAll();1`);
t('disconnecting forgets the server and the matches', await ev(`String(localStorage.getItem('jf_server'))+'|'+anime.some(a=>a.jfId)`), 'null|false');
// Letterboxd
await ev(`closeAll();window.__r=lbxMerge({
 'watched.csv':'Date,Name,Year,Letterboxd URI\\n2024-01-05,Parasite,2019,https://boxd.it/a\\n2024-02-01,"Crouching Tiger, Hidden Dragon",2000,https://boxd.it/b\\n2024-03-01,Inception,2010,https://boxd.it/c\\n',
 'ratings.csv':'Date,Name,Year,Letterboxd URI,Rating\\n2024-01-05,Parasite,2019,https://boxd.it/a,4.5\\n',
 'diary.csv':'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\\n2024-01-05,Parasite,2019,https://boxd.it/a,4.5,,,2024-01-03\\n',
 'reviews.csv':'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date\\n2024-01-05,Parasite,2019,https://boxd.it/a,4.5,,"Stairs, again. ""Wow.""",,2024-01-03\\n',
 'watchlist.csv':'Date,Name,Year,Letterboxd URI\\n2024-04-01,Dune,2021,https://boxd.it/d\\n',
 'deleted/diary.csv':'Date,Name,Year,Letterboxd URI\\n2024-04-01,Gone,2001,https://boxd.it/e\\n'});save();render();1`);
t('three films come over and the one already there is not doubled', await ev(`window.__r.added+'/'+window.__r.had+'/'+anime.filter(a=>a.title==='Inception').length`), '3/1/1');
t('a rating out of five becomes out of ten, with the day watched and the review', await ev(`(()=>{const a=anime.find(x=>x.title==='Parasite');return [a.rating,a.r10,a.status,new Date(a.finAt).toISOString().slice(0,10),a.notes,secOf(a)].join('|');})()`), '9|1|finished|2024-01-03|Stairs, again. "Wow."|screen');
t('a comma inside a quoted title survives', await ev(`anime.some(a=>a.title==='Crouching Tiger, Hidden Dragon'&&a.year===2000)`), true);
t('the watchlist lands as planned', await ev(`anime.find(a=>a.title==='Dune').status`), 'plan');
t('deleted entries are left behind', await ev(`anime.some(a=>a.title==='Gone')`), false);
t('something that is not an export is refused', await ev(`lbxMerge({'notes.csv':'a,b\\n1,2\\n'})`), null);
await ev(`fetchLiveArt();1`);
t('posters are looked up for the imported films', await until(`anime.find(a=>a.title==='Parasite').img.indexOf('tt6751668')>0`,80), true);

// a zip, the way the export arrives (stored + deflated entries)
t('the zip is read on the device', await ev(`(async()=>{
  const enc=new TextEncoder(), files=[['watched.csv','Date,Name,Year\\n2024-01-01,Heat,1995\\n',0],['ratings.csv','Date,Name,Year,Rating\\n2024-01-01,Heat,1995,5\\n',8]];
  const parts=[],cd=[];let off=0;
  for(const [n,txt,m] of files){
    const name=enc.encode(n);let data=enc.encode(txt);const usz=data.length;
    if(m===8)data=new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const lh=new DataView(new ArrayBuffer(30));lh.setUint32(0,0x04034b50,true);lh.setUint16(8,m,true);lh.setUint32(18,data.length,true);lh.setUint32(22,usz,true);lh.setUint16(26,name.length,true);
    const ch=new DataView(new ArrayBuffer(46));ch.setUint32(0,0x02014b50,true);ch.setUint16(10,m,true);ch.setUint32(20,data.length,true);ch.setUint32(24,usz,true);ch.setUint16(28,name.length,true);ch.setUint32(42,off,true);
    parts.push(new Uint8Array(lh.buffer),name,data);cd.push(new Uint8Array(ch.buffer),name);off+=30+name.length+data.length;
  }
  const cdLen=cd.reduce((a,b)=>a+b.length,0);
  const eo=new DataView(new ArrayBuffer(22));eo.setUint32(0,0x06054b50,true);eo.setUint16(8,2,true);eo.setUint16(10,2,true);eo.setUint32(12,cdLen,true);eo.setUint32(16,off,true);
  const buf=await new Blob([...parts,...cd,new Uint8Array(eo.buffer)]).arrayBuffer();
  const r=lbxMerge(await zipTexts(buf));const a=anime.find(x=>x.title==='Heat');
  return r.added+'|'+(a&&a.rating);})()`), '1|10');

// when did I watch it
await ev(`(()=>{const a=anime.find(x=>x.id==='a1');a.ep=4;touch(a);})();1`);
t('moving forward stamps when; a rename does not', await ev(`(()=>{const a=anime.find(x=>x.id==='a1');const t0=a.epAt;a.epAt=t0-20*86400000;a.title='Frieren!';touch(a);return (t0>0)+'|'+(a.epAt===t0-20*86400000);})()`), 'true|true');
t('the title says how long since you picked it up', await ev(`whenLine(anime.find(x=>x.id==='a1')).join(' ').replace(/<[^>]+>/g,'')`), 'Last watched 3 weeks ago \u00b7 episode 4');
t('a finished title says the day', await ev(`whenLine(anime.find(x=>x.title==='Parasite')).join(' ').replace(/<[^>]+>/g,'').indexOf('Finished 3 Jan 2024')===0||whenLine(anime.find(x=>x.title==='Parasite')).join(' ').replace(/<[^>]+>/g,'').indexOf('Finished Jan 3, 2024')===0`), true);
await ev(`openDiary();1`);
t('things left for two weeks are listed first', await ev(`[...document.querySelectorAll('#diaryBody [data-idle] .pick-t')].map(e=>e.textContent).join()`), 'Frieren!');
t('the diary lists what was finished, newest first, under its month', await ev(`[...document.querySelectorAll('#diaryBody .pick-row:not([data-idle]) .pick-t')].map(e=>e.textContent).slice(0,4).join('>')+'|'+document.querySelectorAll('#diaryBody .pick-group').length`), 'Crouching Tiger, Hidden Dragon>Parasite>Heat|3');
t('with the imported review under its film', await ev(`(document.querySelector('#diaryBody .diary-note')||{}).textContent`), 'Stairs, again. "Wow."');
t('a film already on the list keeps the status it had', await ev(`anime.find(a=>a.title==='Inception').status`), 'plan');
console.log(`\n${pass} passed, ${fail} failed`);
try{ws.close();}catch(e){}try{srv.kill();}catch(e){}try{ch.kill();}catch(e){}
process.exit(fail?1:0);

