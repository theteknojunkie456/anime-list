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

// A device that has never seen the app, and no network.
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`
localStorage.setItem('animelist_v4','[{"id":"m1","kind":"watch","status":"watching","title":"Blue Box","aniId":171018,"ep":9,"epTotal":12,"upd":2000}]');
localStorage.setItem('tut_seen_animelist_v4','1');
localStorage.setItem('seen_release','2026-11-01.64');
window.fetch=function(){return Promise.reject(new Error('offline'));};`});
await cmd('Page.navigate',{url:`http://localhost:${PORT}/index.html?cb=`+Math.random()});
if(!await until('the app to boot',`typeof anime!=='undefined' && typeof watchServices==='function'`)) done(1);

// THE CONTRACT, in his words: a smart link thing ONLY. No built-in menu of
// services nobody asked for -- and never a dead end either, which is what the
// empty sheet was.
t('nothing is offered that he did not add', await ev(`watchServices().length`), 0);
t('and no built-in list is shipped', await ev(`WATCH_PRESETS.length`), 0);

await ev(`(()=>{ const box=document.createElement('div'); box.id='watchBody'; document.body.appendChild(box); return 1; })()`);
// The empty sheet was the bug he reported, and it is now unreachable on the web:
// a device that has added nothing still gets the one default he set, plus the
// paste box. The dead end is gone rather than merely signposted.
t('a device that has added nothing is still offered somewhere to watch',
  await ev(`(()=>{try{ watchTarget=anime[0]; renderWatch();
     const h=(document.getElementById('watchBody')||{}).innerHTML||'';
     return h.indexOf('Recommended')>=0 && h.indexOf('wtLink')>=0;
   }catch(e){return 'threw: '+e.message;}})()`), true);
t('and the invitation to add their own is still one tap away',
  await ev(`typeof openSources==='function' && typeof useWatchLink==='function'`), true);

// And the whole point: whatever he puts in has to work for every title.
t('a site he adds becomes a working link',
  await ev(`(()=>{try{
     addCustomService('His site','https://example.com/search?q={title}');
     const u=customServiceURL(customServices()[0], anime[0]);
     return u.indexOf('example.com')>=0 && /blue|Blue/.test(decodeURIComponent(u));
   }catch(e){return 'threw: '+e.message;}})()`), true);
t('a bare domain works too, through the search builder',
  await ev(`(()=>{try{
     addCustomService('Bare','https://hianime.to');
     const s=customServices().filter(x=>x.name==='Bare')[0];
     const u=customServiceURL(s, anime[0]);
     return typeof u==='string' && u.indexOf('hianime.to')>=0;
   }catch(e){return 'threw: '+e.message;}})()`), true);
t('and once he has one, the sheet offers it', await ev(`watchServices().length >= 2`), true);

// THE SMART PART, and it asks nothing of the network or of a key: what is known
// about how these sites address a show, written down.
// The default he sets for everybody: published once, carried by every web device
// that has not chosen its own.
console.log('\n  the default he publishes for everyone:');
await ev(`localStorage.setItem('admin_sources',JSON.stringify([{name:'His pick',url:'https://example-site.to/search?keyword={title}'}]))`);
t('a published default is offered without anyone adding anything',
  await ev(`adminSources().length`), 1);
t('and it becomes a working link for a title',
  await ev(`(()=>{const d=adminSources()[0];const u=customServiceURL(d,anime[0]);
     return u.indexOf('example-site.to')>=0 && /blue/i.test(decodeURIComponent(u));})()`), true);
t('the Watch sheet shows it under Recommended',
  await ev(`(()=>{try{ watchTarget=anime[0]; renderWatch();
     const h=(document.getElementById('watchBody')||{}).innerHTML||'';
     return h.indexOf('His pick')>=0; }catch(e){return 'threw: '+e.message;}})()`), true);
// WHAT WAS ACTUALLY PUBLISHED, 2026-12-07: [{name:'Anineko', url:'https://anineko.to/'}]
// -- a bare home page. No tokens, and no rule here for how that site spells a
// search, so every Watch tap opened a front door and left the person to search by
// hand. His complaint, arriving through the default itself. The floor is that a
// published source only counts if it can reach the SHOW.
console.log('\n  a published default that cannot reach a title:');
await ev(`localStorage.setItem('admin_sources',JSON.stringify([{name:'Anineko',url:'https://anineko.to/'}]))`);
t('a bare home page is not what anyone is sent to',
  await ev(`netSources().map(s=>s.name).join(',')`), 'Anistream');
t('and the stand-in lands on the show, not a front door',
  await ev(`(()=>{const u=customServiceURL(netSources()[0],anime[0]);
     return /anistream/.test(u) && /blue/i.test(decodeURIComponent(u)) && u!=='https://anistream.one/';})()`), true);
t('a published source that CAN reach a title still wins',
  await ev(`(()=>{localStorage.setItem('admin_sources',JSON.stringify([{name:'His pick',url:'https://example-site.to/search?keyword={title}'}]));
     return netSources().map(s=>s.name).join(',');})()`), 'His pick');
await ev(`localStorage.removeItem('admin_sources')`);
t('with nothing published at all, the shipped default stands',
  await ev(`netSources().map(s=>s.name).join(',')`), 'Anistream');

// AND IT CANNOT BE PUBLISHED AGAIN. The panel pushes to 50 people at once, so a
// source nobody can reach a title through has to be refused where it is typed.
console.log('\n  the panel that publishes it:');
await ev(`(()=>{const d=document.createElement('div');
  d.innerHTML='<input id="asName"><input id="asURL">'; document.body.appendChild(d);
  window.__toasts=[]; window.toast=(m)=>window.__toasts.push(String(m)); return 1;})()`);
t('a home page is refused, and says what to paste instead',
  await ev(`(()=>{ _adminSrcDraft=[]; __toasts=[];
     asName.value='Anineko'; asURL.value='https://anineko.to/'; adminSrcAddRow();
     return _adminSrcDraft.length===0 && /home page/.test(__toasts.join(' '));})()`), true);
t('a search on that same site is accepted',
  await ev(`(()=>{ _adminSrcDraft=[]; __toasts=[];
     asName.value='Miruro'; asURL.value='https://www.miruro.tv/search?query=blue+box&sort=-popularity';
     adminSrcAddRow();
     return _adminSrcDraft.length===1 && /\\{query/.test(_adminSrcDraft[0].url);})()`), true);


// The default he set for everyone, as the site itself spells a search. He sent a
// real one on 2026-12-07 after Cloudflare blocked every attempt to check it from
// here: /search?query=classroom+of+the+elite+&sort=-popularity
console.log('\n  the default, for a show the site has not been seen to name:');
t('it searches the site the way the site searches itself',
  await ev(`(()=>{const u=customServiceURL({name:'Miruro',url:'https://www.miruro.tv/watch/{slug}?ep={ep}'},
     {id:'z',title:'Classroom of the Elite',aniId:98659});
     return u;})()`),
  'https://www.miruro.tv/search?query=classroom+of+the+elite&sort=-popularity');

console.log('\n  a bare domain, no tokens, no key:');
for (const [host, want] of [['crunchyroll.com','crunchyroll.com/search?q='], ['https://www.netflix.com','netflix.com/search?q='],
                            ['youtube.com','youtube.com/results?search_query='], ['hianime.to','hianime.to/search?keyword='],
                            ['tubitv.com','tubitv.com/search/'], ['myanimelist.net','myanimelist.net/anime.php?q=']]) {
  const u = await ev(`(()=>{try{ return customServiceURL({name:'x',url:${JSON.stringify(host)}}, anime[0]); }catch(e){ return 'threw: '+e.message; }})()`);
  const ok = typeof u === 'string' && u.indexOf(want) >= 0 && /blue/i.test(decodeURIComponent(u));
  ok ? pass++ : fail++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${host.padEnd(26)} -> ${String(u).slice(0, 72)}`);
}

console.log('\n  and a site nobody has taught it, learned from one pasted page:');
t('the title in a pasted URL becomes the token',
  await ev(`learnTemplate('https://some-site.tv/watch/blue-box-episode-9','Blue Box')`), 'https://some-site.tv/watch/{slug}-episode-9');
t('it reads an encoded one too',
  await ev(`learnTemplate('https://s.tv/search?q=Blue%20Box&x=1','Blue Box')`), 'https://s.tv/search?q={title}&x=1');
t('and says so plainly when the title is not in there',
  await ev(`learnTemplate('https://s.tv/browse','Blue Box')`), '');
t('a learned template then works for any title',
  await ev(`(()=>{const t=learnTemplate('https://s.tv/search?q=Blue%20Box','Blue Box');
     return customServiceURL({name:'s',url:t}, {title:'Frieren', id:'z'}).indexOf('Frieren')>=0;})()`), true);

// A TITLE SOMEBODY TYPED, with no AniList id behind it. Measured on the live
// build by walking the whole journey: type "Dandadan" into Add, tap Add to List
// without running the database lookup, press Watch -- and nothing happened,
// because Watch refused anything without an id and said "Watch is for anime
// only" about an anime. Every route Watch has works from the title.
console.log('\n  a title typed by hand, with no database entry behind it:');
t('it can still be watched',
  await ev(`(async()=>{try{
     anime.push({id:'typed1',kind:'watch',status:'watching',title:'Dandadan',ep:3,upd:Date.now()});
     window.__opened=[];
     const _c=HTMLAnchorElement.prototype.click;
     HTMLAnchorElement.prototype.click=function(){ if(this.target==='_blank'){window.__opened.push(String(this.href));return;} return _c.call(this); };
     await watchAnime('typed1',4);
     for(let i=0;i<40&&!window.__opened.length;i++)await new Promise(r=>setTimeout(r,60));
     HTMLAnchorElement.prototype.click=_c;
     return window.__opened[0]||'nothing opened';
   }catch(e){return 'threw: '+e.message;}})()`),
  'https://www.miruro.tv/search?query=dandadan&sort=-popularity');
t('and a reading entry is still turned away, which is what the message meant',
  await ev(`(async()=>{try{
     anime.push({id:'typed2',kind:'read',status:'reading',title:'Berserk',ep:1,upd:Date.now()});
     window.__opened=[];
     const _c=HTMLAnchorElement.prototype.click;
     HTMLAnchorElement.prototype.click=function(){ if(this.target==='_blank'){window.__opened.push(String(this.href));return;} return _c.call(this); };
     await watchAnime('typed2',1);
     await new Promise(r=>setTimeout(r,200));
     HTMLAnchorElement.prototype.click=_c;
     return window.__opened.length;}catch(e){return 'threw: '+e.message;}})()`), 0);

// WHAT THE SETUP SCREEN TELLS A FRESH DEVICE. It used to open with "Watch has
// nowhere to go yet -- nothing is set up for you, on purpose" while pressing
// Watch went straight to the default. The screen that explains the feature was
// the one place claiming it did not exist.
console.log('\n  the Sources screen, on a device that has added nothing:');
t('a site of your own still comes first',
  await ev(`(()=>{const f=freeDefault(); return f?f.name:'nothing';})()`), 'His site');
t('and with none of your own, it knows the default every web device has',
  await ev(`(()=>{ writeCustomServices([]);
     const f=freeDefault(); return f?f.name:'nothing';})()`), 'Anistream');
t('so it does not claim Watch has nowhere to go',
  await ev(`(()=>{try{ const box=document.getElementById('sourceBody')||(()=>{const d=document.createElement('div');d.id='sourceBody';document.body.appendChild(d);return d;})();
     renderSource();
     return /nowhere to go yet/.test(box.innerHTML);}catch(e){return 'threw: '+e.message;}})()`), false);

console.log('');
console.log(fail?`${fail} failed, ${pass} passed`:`${pass} checks passed`);
done(fail?1:0);
