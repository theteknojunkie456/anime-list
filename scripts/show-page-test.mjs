// A SHOW PAGE SAYS WHICH SHOW IT IS. With a banner behind the header, the title,
// the favourite button and the meta line beside the poster were not on screen
// (seen on his phone 2026-12-09). Also: the seasons list, and cover placeholders.
//
// run: node scripts/show-page-test.mjs
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
const PORT=8990,DBG=9550;
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if(!existsSync(CHS)){console.log('  skipped: no chrome-headless-shell at '+CHS);process.exit(0);}
const PROFILE=`${process.env.TMPDIR||'/tmp'}/wl-showpage`;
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
await cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
await cmd('Storage.clearDataForOrigin',{origin:'http://localhost:'+PORT,storageTypes:'all'});
await cmd('Page.addScriptToEvaluateOnNewDocument',{source:`try{localStorage.setItem('seen_tut','1');localStorage.setItem('wt_done_animelist_v4','1');}catch(e){}window.fetch=()=>Promise.reject(new Error('offline'));`});
await cmd('Page.navigate',{url:'http://localhost:'+PORT+'/index.html?cb='+Math.random()});
await boot();
// a 1x1 picture, so "has a banner" is true without the network
const PX='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
await ev(`anime=[{id:'b1',title:'The Apothecary Diaries',status:'watching',kind:'watch',ep:3,epTotal:24,eps:'24 eps',img:location.origin+'/preview.png'},
  {id:'p1',title:'Plain Show',status:'watching',kind:'watch',ep:1,epTotal:12}];
  listUntrusted=false;try{localStorage.setItem('seen_release',RELEASE.v);}catch(e){}save();render();
  try{hideJoinGate();}catch(e){}try{finishOnb();}catch(e){}try{wtEnd(true);}catch(e){}try{closeAll();}catch(e){}1`);

await until(`!document.querySelector('.wlc')`,150);   // the opening film is over
// 1. THE TITLE IS ON SCREEN, banner or not
const seen=sel=>`(()=>{const e=document.querySelector('#detailBody ${sel}');if(!e)return 'missing';
  const r=e.getBoundingClientRect(),cs=getComputedStyle(e);
  if(r.width<2||r.height<2)return 'no size';
  if(r.top<0||r.bottom>innerHeight||r.left<0||r.right>innerWidth)return 'off screen '+Math.round(r.top)+'..'+Math.round(r.bottom);
  if(+cs.opacity<0.9||cs.visibility!=='visible')return 'hidden';
  const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
  return (hit===e||e.contains(hit)||(hit&&hit.contains(e)&&hit.closest('.dt-info')))?true:'covered by '+(hit?hit.tagName+'.'+String(hit.className).split(' ')[0]:'nothing');})()`;
await ev(`openDetail('p1');1`);await until(`detailId==='p1'&&!!document.querySelector('#detailBody .dt-title')`,60);await wait(450);
t('with no picture at all the title is on screen', await ev(seen('.dt-title')), true);
await ev(`closeAll();openDetail('b1');1`);await until(`detailId==='b1'&&!!document.querySelector('#detailBody .dt-banner')`,60);await wait(450);
t('a cover alone still makes the picture header', await ev(`!!document.querySelector('#detailBody .dt-banner')`), true);
t('and the title is on screen, over it', await ev(seen('.dt-title')), true);
t('and reads as the show', await ev(`(document.querySelector('#detailBody .dt-title')||{}).textContent`), 'The Apothecary Diaries');
t('the favourite button is on screen too', await ev(seen('.dt-fav')), true);

// 2. THE SEASONS LIST IS NOT WHATEVER A FAILED LOOKUP LEFT BEHIND
// Offline, the lookup can only return the title itself. That one-row answer used
// to be kept, in memory and on the device, so the list stayed "Season 2" alone
// for good, long after the network was back.
await ev(`closeAll();anime.push({id:'s2',title:'The Apothecary Diaries Season 2',status:'finished',kind:'watch',ep:24,epTotal:24,aniId:176301});save();
  window.__net=false;
  window.fetch=(u,o)=>{u=String(u);
    if(!window.__net||u.indexOf('graphql.anilist.co')<0)return Promise.reject(new Error('offline'));
    const q=JSON.parse(o.body).query||'';
    const J=x=>Promise.resolve(new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}}));
    if(q.indexOf('Page(')>=0)return J({data:{Page:{media:[]}}});
    const M={176301:{id:176301,idMal:0,isAdult:false,genres:[],format:'TV',status:'FINISHED',episodes:24,seasonYear:2025,startDate:{year:2025,month:1},title:{romaji:'Kusuriya no Hitorigoto 2',english:'The Apothecary Diaries Season 2'},coverImage:{large:''},relations:{edges:[{relationType:'PREQUEL',node:{id:161645,type:'ANIME',isAdult:false,genres:[]}}]}},
             161645:{id:161645,idMal:0,isAdult:false,genres:[],format:'TV',status:'FINISHED',episodes:24,seasonYear:2023,startDate:{year:2023,month:10},title:{romaji:'Kusuriya no Hitorigoto',english:'The Apothecary Diaries'},coverImage:{large:''},relations:{edges:[{relationType:'SEQUEL',node:{id:176301,type:'ANIME',isAdult:false,genres:[]}}]}}};
    const data={};[...q.matchAll(/(n\\d+):Media\\(id:(\\d+)\\)/g)].forEach(m=>{data[m[1]]=M[m[2]]||null;});
    return J({data});};1`);
const fran=`(async()=>{const l=await fetchFranchise(anime.find(x=>x.id==='s2'));return l.map(s=>s.title).join(' | ');})()`;
t('offline, the list is just this season', await ev(fran), 'The Apothecary Diaries Season 2');
await ev(`window.__net=true;1`);
t('back online, the first season is found', await ev(fran), 'The Apothecary Diaries | The Apothecary Diaries Season 2');
t('and that complete answer is the one kept', await ev(`window.__net=false;1`)&&await ev(fran), 'The Apothecary Diaries | The Apothecary Diaries Season 2');

// 3. A COVER THAT HAS NOT ARRIVED YET IS NOT A BLANK BOX
// The frame was sized but empty, so a shelf still loading was a row of dark
// rectangles. Under the picture there is now the title's initial on the theme's
// surface colour, the same plate a title with no cover gets.
await ev(`closeAll();anime=['Frieren','Fate','Fairy Tail','Free','FLCL','Fruits Basket'].map((t,i)=>({id:'c'+i,title:t,status:i%2?'plan':'watching',kind:'watch',ep:1,epTotal:28,genre:'Action',img:location.origin+'/preview.png'}));save();render();1`);
await until(`!!document.querySelector('.pcard-wrap .pcard-img')`,60);
const plate=await ev(`(()=>{const w=document.querySelector('.pcard-wrap'),i=w.querySelector('.pcard-img');
  const b=getComputedStyle(w,'::before'),r=i.getBoundingClientRect();
  return {letter:b.content.replace(/"/g,''),sized:Math.round(parseFloat(b.width))===Math.round(r.width)&&Math.round(parseFloat(b.height))===Math.round(r.height),
    surface:b.backgroundColor!=='rgba(0, 0, 0, 0)',imgClear:getComputedStyle(i).backgroundColor==='rgba(0, 0, 0, 0)'};})()`);
t('behind a cover is a plate with the title’s initial', plate.letter, 'F');
t('the same size as the cover', plate.sized, true);
t('in a surface colour, with the picture drawn over it', plate.surface&&plate.imgClear, true);

console.log(`\n${pass} passed, ${fail} failed`);
try{ws.close();}catch(e){}try{srv.kill();}catch(e){}try{ch.kill();}catch(e){}
process.exit(fail?1:0);
