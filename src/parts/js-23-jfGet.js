// ── JELLYFIN ────────────────────────────────────────────────────────────────
// Jellyfin is a media server you run yourself, for files you own. Connected, it
// is where Watch goes for everything in Movies and TV: straight to the title's
// page on your server when it has been matched there, a search for it otherwise.
// The address and the sign-in stay on this device.
const JF_KEY='jf_server';
function jfGet(){try{const j=JSON.parse(localStorage.getItem(JF_KEY)||'null');return j&&j.url?j:null;}catch(e){return null;}}
function jfLine(){const j=jfGet();return j?('On \u2014 '+(j.name||j.url.replace(/^https?:\/\//,''))+(j.token?'':' \u00b7 by link only')):'Off \u2014 Watch opens movies and TV on your own server';}
function jfURL(a){
  const j=jfGet(); if(!j)return '';
  if(a&&a.jfId&&a.jfSrv===j.url)return `${j.url}/web/#/details?id=${encodeURIComponent(a.jfId)}`+(j.sid?`&serverId=${encodeURIComponent(j.sid)}`:'');
  return `${j.url}/web/#/search.html?query=${encodeURIComponent((a&&a.title)||'')}`;
}
function jfAuthHeader(tok){
  let dev='';try{dev=localStorage.getItem('jf_dev')||'';if(!dev){dev=uid();localStorage.setItem('jf_dev',dev);}}catch(e){dev='watchlist';}
  return `MediaBrowser Client="Watchlist", Device="Browser", DeviceId="${dev}", Version="1"`+(tok?`, Token="${tok}"`:'');
}
function openJellyfin(msg){
  const el=document.getElementById('jfBody');if(!el)return;
  const j=jfGet();
  el.innerHTML=j
    ?`<p class="ai-desc">Connected to <b>${schEsc(j.name||j.url)}</b>${j.user?' as <b>'+schEsc(j.user)+'</b>':''}. Watch on a title found on it opens it there.${j.token?` ${anime.filter(a=>isLive(a)&&a.jfId&&a.jfSrv===j.url).length} of your ${anime.filter(isLive).length} titles were found on it.`:' It opens a search for the title, because the server could not be signed in to from here.'}</p>
      <button class="ai-run-btn" style="margin-top:8px" onclick="jfDisconnect()">Disconnect</button>`
    :`<p class="ai-desc">Jellyfin is a media server you run yourself, for your own films and shows. Connect yours and Watch on a title found on it opens it there.</p>
      <input class="ai-prompt-in" id="jfUrl" style="margin-top:8px;width:100%" placeholder="Server address, e.g. https://jellyfin.example.com" autocomplete="off" autocapitalize="none" autocorrect="off" inputmode="url">
      <input class="ai-prompt-in" id="jfUser" style="margin-top:8px;width:100%" placeholder="Username" autocomplete="off" autocapitalize="none" autocorrect="off">
      <input class="ai-prompt-in" id="jfPass" type="password" style="margin-top:8px;width:100%" placeholder="Password" autocomplete="off">
      <button class="ai-run-btn" id="jfBtn" style="margin-top:8px" onclick="jfConnect()">Connect</button>
      <p class="ai-desc" style="margin-top:8px;font-size:calc(12px*var(--tx,1))">The address and sign-in are kept on this device and sent only to your server.</p>`;
  if(msg)el.insertAdjacentHTML('beforeend',`<p class="ai-desc" style="margin-top:8px">${msg}</p>`);
  openSheet('jfSheet');
}
async function jfConnect(){
  const v=id=>((document.getElementById(id)||{}).value||'').trim();
  let url=v('jfUrl').replace(/\/+$/,'').replace(/\/web(\/.*)?$/,''); const user=v('jfUser'),pass=(document.getElementById('jfPass')||{}).value||'';
  if(url&&!/^https?:\/\//i.test(url))url='http://'+url;
  try{new URL(url);}catch(e){toast('That doesn\u2019t look like a server address');return;}
  const btn=document.getElementById('jfBtn'); if(btn)btn.textContent='Connecting\u2026';
  let rec={url},msg='';
  try{
    const r=await fetch(url+'/Users/AuthenticateByName',{method:'POST',headers:{'Content-Type':'application/json','Authorization':jfAuthHeader()},body:JSON.stringify({Username:user,Pw:pass})});
    if(r.status===401||r.status===403){ if(btn)btn.textContent='Connect'; toast('The server did not accept that username and password'); return; }
    if(!r.ok)throw new Error('http '+r.status);
    const d=await r.json();
    rec={url,token:d.AccessToken||'',uid:(d.User&&d.User.Id)||'',sid:d.ServerId||'',user:(d.User&&d.User.Name)||user};
    try{const i=await (await fetch(url+'/System/Info/Public')).json();rec.name=i.ServerName||'';if(!rec.sid)rec.sid=i.Id||'';}catch(e){}
  }catch(e){
    // A secure page may not talk to a plain http address, and a server can be
    // out of reach from here. The link still works: opening a page is allowed.
    msg=(location.protocol==='https:'&&/^http:/i.test(url))
      ?'This page is secure and that address is not, so the two cannot talk. Watch will open a search on your server. Use its https address to open titles directly.'
      :'The server could not be reached from here. Watch will open a search on it.';
  }
  try{localStorage.setItem(JF_KEY,JSON.stringify(rec));}catch(e){}
  renderSettings&&renderSettings(); openJellyfin(msg);
  if(rec.token)jfMatchAll().then(()=>{ if(document.getElementById('jfSheet').classList.contains('on'))openJellyfin(msg); });
}
function jfDisconnect(){
  try{localStorage.removeItem(JF_KEY);}catch(e){}
  anime.forEach(a=>{if(a.jfId){delete a.jfId;delete a.jfSrv;}}); save();
  try{renderSettings();}catch(e){} openJellyfin();
}
// Find each film and series on the server once, so Watch can open its page.
let _jfMatching=false;
async function jfMatchAll(){
  const j=jfGet(); if(!j||!j.token||_jfMatching)return; _jfMatching=true;
  try{
    let n=0;
    for(const a of anime.filter(x=>isLive(x)&&!(x.jfId&&x.jfSrv===j.url))){
      try{
        const r=await fetch(`${j.url}/Items?searchTerm=${encodeURIComponent(a.title)}&IncludeItemTypes=Movie,Series&Recursive=true&Limit=6&Fields=ProductionYear`+(j.uid?`&userId=${encodeURIComponent(j.uid)}`:''),{headers:{'Authorization':jfAuthHeader(j.token)}});
        if(r.status===401){break;}
        if(!r.ok)continue;
        const items=((await r.json())||{}).Items||[], t=normTitle(a.title);
        const m=items.find(i=>normTitle(i.Name)===t&&(!a.year||!i.ProductionYear||i.ProductionYear===a.year));
        if(m){a.jfId=m.Id;a.jfSrv=j.url;n++;}
      }catch(e){break;}
    }
    if(n)save();
  }finally{_jfMatching=false;}
}
// ── WHEN DID I WATCH IT ─────────────────────────────────────────────────────
function agoWords(t){
  const d=Math.floor((Date.now()-t)/86400000);
  if(d<=0)return 'today'; if(d===1)return 'yesterday'; if(d<14)return d+' days ago';
  if(d<60)return Math.round(d/7)+' weeks ago'; if(d<365)return Math.round(d/30)+' months ago';
  const y=Math.floor(d/365); return y===1?'over a year ago':`over ${y} years ago`;
}
function lastMoved(a){return (a&&(a.ep||0)>0&&a.status!=='finished')?(a.epAt||0):0;}
function whenLine(a){
  const read=kindOf(a)==='read';
  if(a.status==='finished'&&a.finAt)
    return ['Finished',`<b>${new Date(a.finAt).toLocaleDateString([],{day:'numeric',month:'short',year:'numeric'})}</b> <em>\u00b7 ${agoWords(a.finAt)}</em>`];
  const t=lastMoved(a);
  if(t)return [read?'Last read':'Last watched',`<b>${agoWords(t)}</b> <em>\u00b7 ${read?'chapter':(a.fmt==='movie'?'part':'episode')} ${a.ep}</em>`];
  return null;
}
// What you finished and when, newest first, across all three sections. The date
// is finAt, which finishing a title has always stamped; the note under a row is
// the note you wrote on the title, which is where a review lives.
function diaryRows(){return anime.filter(a=>a&&a.status==='finished'&&a.finAt).sort((x,y)=>y.finAt-x.finAt);}
function diaryLine(){
  const n=diaryRows().length;
  return n?`The day you finished each of ${n} title${n===1?'':'s'}`:'Fills in as you finish things';
}
function openDiary(){
  const el=document.getElementById('diaryBody');if(!el)return;
  const rows=diaryRows(), undated=anime.filter(a=>a&&a.status==='finished'&&!a.finAt).length;
  let last='';
  // Things you were in the middle of and have not touched for two weeks or more.
  const idle=anime.filter(a=>a.status==='watching'&&lastMoved(a)&&Date.now()-lastMoved(a)>=14*86400000).sort((x,y)=>lastMoved(x)-lastMoved(y)).slice(0,6);
  const idleHTML=idle.length?`<div class="pick-group">Not picked up in a while</div>`+idle.map(a=>{
    const ch=((a.title||'?').charAt(0)||'?').replace(/[^A-Za-z0-9]/g,'')||'?';
    const cover=a.img?`<img class="pick-img" src="${escH(a.img)}" alt="" loading="lazy">`:`<div class="pick-ph">${ch}</div>`;
    return `<button class="pick-row" data-idle="1" onclick="closeAll();openDetail('${a.id}')">${cover}
      <div class="pick-txt"><div class="pick-t">${schEsc(a.title)}</div><div class="pick-s">Last ${kindOf(a)==='read'?'read':'watched'} ${agoWords(lastMoved(a))} \u00b7 ${kindOf(a)==='read'?'chapter':'episode'} ${a.ep}${a.epTotal?' of '+a.epTotal:''}</div></div></button>`;
  }).join(''):'';
  const html=idleHTML+rows.map(a=>{
    const d=new Date(a.finAt);
    const month=d.toLocaleDateString([],{month:'long',year:'numeric'});
    const head=month!==last?`<div class="pick-group">${month}</div>`:''; last=month;
    const ch=((a.title||'?').charAt(0)||'?').replace(/[^A-Za-z0-9]/g,'')||'?';
    const cover=a.img?`<img class="pick-img" src="${escH(a.img)}" alt="" loading="lazy" onerror="this.outerHTML='<div class=\\'pick-ph\\'>${ch}</div>'">`:`<div class="pick-ph">${ch}</div>`;
    const what=secOf(a)==='read'?'Read':(a.fmt==='movie'?'Film':(a.live?'TV':'Anime'));
    const sub=[d.toLocaleDateString([],{day:'numeric',month:'short'}),what,a.rating?`${a.r10?a.rating:a.rating*2} of 10`:''].filter(Boolean).join(' \u00b7 ');
    const note=String(a.notes||'').trim();
    return head+`<button class="pick-row" onclick="closeAll();openDetail('${a.id}')">${cover}
      <div class="pick-txt"><div class="pick-t">${schEsc(a.title)}</div><div class="pick-s">${sub}</div>${note&&a.lbxNote?`<div class="diary-note">${schEsc(note)}</div>`:''}</div></button>`;
  }).join('');
  el.innerHTML=(html||`<p class="ai-desc">Nothing here yet. Finish a title and the day is kept.</p>`)
    +(undated?`<p class="ai-desc" style="margin-top:16px;font-size:calc(12px*var(--tx,1))">${undated} finished title${undated===1?' has':'s have'} no date and ${undated===1?'is':'are'} left out.</p>`:'');
  openSheet('diarySheet');
}
// ── LETTERBOXD ──────────────────────────────────────────────────────────────
// Its export is a zip of CSV files. Read here, on the device: nothing is uploaded.
function csvRows(text){
  const rows=[];let row=[],cell='',q=false;text=String(text||'').replace(/^\ufeff/,'');
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(q){ if(c==='"'){ if(text[i+1]==='"'){cell+='"';i++;} else q=false; } else cell+=c; }
    else if(c==='"')q=true;
    else if(c===','){row.push(cell);cell='';}
    else if(c==='\n'||c==='\r'){ if(c==='\r'&&text[i+1]==='\n')i++; row.push(cell);cell=''; if(row.length>1||row[0]!=='')rows.push(row); row=[]; }
    else cell+=c;
  }
  if(cell!==''||row.length){row.push(cell);rows.push(row);}
  if(!rows.length)return [];
  const head=rows[0].map(h=>h.trim());
  return rows.slice(1).map(r=>{const o={};head.forEach((h,i)=>o[h]=(r[i]||'').trim());return o;});
}
async function zipTexts(buf){
  const dv=new DataView(buf), out={}, td=new TextDecoder();
  let e=buf.byteLength-22; while(e>=0&&dv.getUint32(e,true)!==0x06054b50)e--;
  if(e<0)throw new Error('not a zip');
  const n=dv.getUint16(e+10,true); let p=dv.getUint32(e+16,true);
  for(let i=0;i<n&&dv.getUint32(p,true)===0x02014b50;i++){
    const method=dv.getUint16(p+10,true), csz=dv.getUint32(p+20,true), nl=dv.getUint16(p+28,true), xl=dv.getUint16(p+30,true), cl=dv.getUint16(p+32,true), off=dv.getUint32(p+42,true);
    const name=td.decode(new Uint8Array(buf,p+46,nl)); p+=46+nl+xl+cl;
    if(!/\.csv$/i.test(name))continue;
    const start=off+30+dv.getUint16(off+26,true)+dv.getUint16(off+28,true);
    const raw=new Uint8Array(buf,start,csz);
    if(method===0)out[name]=td.decode(raw);
    else if(method===8&&typeof DecompressionStream!=='undefined')
      out[name]=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  }
  return out;
}
async function lbxPicked(input){
  const files=[...(input.files||[])]; input.value='';
  if(!files.length)return;
  const btn=document.getElementById('lbxBtn'); if(btn)btn.textContent='Reading\u2026';
  const texts={};
  try{
    for(const f of files){
      if(/\.zip$/i.test(f.name))Object.assign(texts,await zipTexts(await f.arrayBuffer()));
      else if(/\.csv$/i.test(f.name))texts[f.name]=await f.text();
    }
  }catch(e){}
  if(btn)btn.textContent='Choose the export';
  const r=lbxMerge(texts);
  if(!r){toast('That is not a Letterboxd export');return;}
  closeAll(); if(viewKind!=='screen'){viewKind='screen';filterStatus='all';}
  save();render();
  toast(r.added?`${r.added} film${r.added===1?'':'s'} brought over from Letterboxd`+(r.had?` \u00b7 ${r.had} already on your list`:''):(r.had?`All ${r.had} were already on your list`:'That export has no films in it'));
  setTimeout(fetchLiveArt,400);
}
function lbxMerge(texts){
  // Top level only: the export also carries deleted/, orphaned/, likes/ and lists/.
  const file=n=>{const k=Object.keys(texts).find(x=>!/(deleted|orphaned|likes|lists)\//i.test(x)&&x.split('/').pop().toLowerCase()===n);return k?csvRows(texts[k]):null;};
  const watched=file('watched.csv'),ratings=file('ratings.csv'),diary=file('diary.csv'),reviews=file('reviews.csv'),wl=file('watchlist.csv');
  if(!watched&&!ratings&&!diary&&!reviews&&!wl)return null;
  const films=new Map();
  const get=r=>{ if(!r||!r.Name)return null; const k=normTitle(r.Name)+'|'+(r.Year||''); if(!films.has(k))films.set(k,{title:r.Name,year:+r.Year||0,status:'plan',rating:0,finAt:0,notes:''}); return films.get(k); };
  const day=d=>{const t=Date.parse((d||'')+'T12:00:00');return isNaN(t)?0:t;};
  // "Watched Date" is the day it was seen; "Date" is only the day it was logged,
  // so it stands in when no watched day was ever given. Rewatches keep the latest.
  const seen=(f,r)=>{ f.status='finished';
    const w=day(r['Watched Date']); if(w){ if(!f.dated||w>f.finAt)f.finAt=w; f.dated=1; }
    else if(!f.dated){ const t=day(r.Date); if(t>f.finAt)f.finAt=t; }
    const n=parseFloat(r.Rating); if(n>0)f.rating=Math.round(n*2); };
  (wl||[]).forEach(r=>get(r));
  (watched||[]).forEach(r=>{const f=get(r);if(f)seen(f,r);});
  (ratings||[]).forEach(r=>{const f=get(r);if(f)seen(f,r);});
  (diary||[]).forEach(r=>{const f=get(r);if(f)seen(f,r);});
  (reviews||[]).forEach(r=>{const f=get(r);if(f){seen(f,r);if(r.Review)f.notes=r.Review;}});
  let added=0,had=0;
  films.forEach(f=>{
    const mine=anime.find(a=>kindOf(a)==='watch'&&normTitle(a.title)===normTitle(f.title)&&(!a.year||!f.year||a.year===f.year));
    if(mine){
      // Already yours: fill what is missing, change nothing you set.
      had++;
      if(!mine.rating&&f.rating){mine.rating=f.rating;mine.r10=1;}
      if(!mine.finAt&&f.finAt&&mine.status==='finished')mine.finAt=f.finAt;
      if(!String(mine.notes||'').trim()&&f.notes){mine.notes=f.notes;mine.lbxNote=1;}
      mine.upd=Date.now();
      return;
    }
    const fin=f.status==='finished';
    anime.unshift({id:uid(),title:f.title,status:f.status,kind:'watch',live:1,noLink:1,fmt:'movie',year:f.year,
      ep:fin?1:0,eps:'1 film',epTotal:1,rating:f.rating,...(f.rating?{r10:1}:{}),fav:false,time:'',genre:'',order:[],
      notes:f.notes,...(f.notes?{lbxNote:1}:{}),img:'',...(fin&&f.finAt?{finAt:f.finAt}:{}),upd:Date.now()});
    added++;
  });
  return {added,had};
}
// Posters for films and live-action series. AniList is never asked about these
// (coverNeedy skips them), so they get their picture here, one at a time.
let _liveArtRunning=false;
async function fetchLiveArt(){
  if(_liveArtRunning)return; _liveArtRunning=true;
  try{
    let n=0;
    for(;;){
      const a=anime.find(x=>isLive(x)&&!x.img&&!x.imgTried); if(!a)break;
      a.imgTried=true;
      try{
        if(a.fmt!=='tv'){
          const hits=await movieSearch(a.title), t=normTitle(a.title);
          const m=hits.find(h=>normTitle(h.name)===t&&(!a.year||String(h.releaseInfo||'').slice(0,4)===String(a.year)))||hits.find(h=>normTitle(h.name)===t);
          if(m){a.img=moviePoster(m.id);a.imdb=m.id;a.fmt='movie';if(!a.year)a.year=+String(m.releaseInfo||'').slice(0,4)||0;}
        }
        if(!a.img&&a.fmt!=='movie'){
          const tv=(await tvSearch(a.title,3)).find(x=>normTitle(x.name)===normTitle(a.title));
          if(tv&&tv.image){a.img=tv.image.medium||tv.image.original||'';a.tvId=tv.id;a.fmt='tv';}
        }
      }catch(e){ a.imgTried=false; break; }   // offline: stop, and try this one again next time
      if(++n%8===0){save();render();}
      await new Promise(r=>setTimeout(r,120));
    }
    if(n){save();render();}
  }finally{_liveArtRunning=false;}
}
async function fetchCovers(){
  try{fetchLiveArt();}catch(e){}
  try{jfMatchAll();}catch(e){}
  if(coverRunning)return;coverRunning=true;
  let netFails=0,adultRemoved=0,batchSize=25;
  try{
    while(true){
      const needy=coverNeedy();
      if(!needy.length)break;
      // most-visible first so the hero + Watching row fill almost instantly
      const rank={watching:0,plan:1,finished:2,dropped:3};
      needy.sort((a,b)=>(rank[a.status]??9)-(rank[b.status]??9));
      const batch=needy.slice(0,batchSize);
      // query the correct AniList type per item: MANGA for reading (manhwa/webtoon/manga/LN), ANIME otherwise.
      // watch items also pull nextAiringEpisode so the card can show the real next-episode air time.
      const q='{'+batch.map((a,i)=>{
        const read=kindOf(a)==='read';
        const type=read?'MANGA':'ANIME';
        // bannerImage = wide per-title scene art (may be null); coverImage.color = AniList's precomputed dominant hex
        // averageScore = AniList's community score out of 100. It was already
        // being fetched for the detail sheet and thrown away; storing it is what
        // lets anything in the app rank by "is this actually good".
        const fields=read
          ?'id idMal title{romaji english native} coverImage{large extraLarge color} bannerImage chapters volumes genres isAdult averageScore'
          :'id idMal title{romaji english native} coverImage{large extraLarge color} bannerImage episodes duration genres isAdult averageScore studios(isMain:true){nodes{name}} nextAiringEpisode{airingAt episode}';
        // Known season? Refresh that EXACT media by id — a title search would drift to
        // whatever AniList ranks first (often a different, currently-airing season),
        // pinning the wrong air date. Only unknown items fall back to a title search.
        if(!read&&a.aniId)return `a${i}:Media(id:${a.aniId},type:ANIME){${fields}}`;
        return `a${i}:Page(perPage:1){media(search:${JSON.stringify(String(a.title))},type:${type}){${fields}}}`;
      }).join(' ')+'}';
      let data=null,failed=false,rejected=false;
      try{
        const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query:q})});
        if(r.status===429){await pause(5000);continue;} // rate limited — wait and retry same batch
        // GraphQL answers per field: one dead id in a batch of 25 makes AniList
        // return 404 for the WHOLE request while still sending usable data for
        // every other title. Treating that as a failure meant a single bad id
        // (a hand-added title, a deleted entry) starved the other 24 forever —
        // they never got stamped, so every launch retried and lost the same way.
        const body=await r.json().catch(()=>null);
        if(!body)failed=true;                                  // no response body at all → treat as network
        else{
          data=body.data&&Object.values(body.data).some(v=>v!=null)?body.data:null;
          if(!data)rejected=true;                              // answered, but the whole batch came back empty
        }
      }catch{failed=true;}
      // AniList answers a batch all-or-nothing: ONE id it doesn't recognise —
      // a hand-added title, a deleted entry — and the entire request 404s with
      // every alias null. That used to starve the other 24 titles forever,
      // because nothing got written and nothing got stamped, so the same batch
      // came back needy on every launch and failed the same way. Halve the batch
      // and retry until the bad one is alone, then stamp it and move on.
      if(rejected){
        if(batchSize>1){batchSize=Math.max(1,Math.floor(batchSize/2));await pause(400);continue;}
        const bad=batch[0];
        // AND `idTried`. Everything else here was stamped and that one was not,
        // so an item with no aniId stayed needy no matter how many times it was
        // retired: coverNeedy() asks `!a.aniId && !a.idTried`, the loop picked
        // the same title again, stamped the same five fields, called save(), and
        // came straight back round. Forever — a save every two seconds for as
        // long as the tab is open, and because save() re-arms the push debounce
        // each time, the 10s debounce could never fire and the 45s ceiling
        // pushed instead. An idle tab wrote to the cloud ~1,900 times a day on a
        // free quota of 1,000.
        //
        // The success path two hundred lines down already stamps it, with the
        // reason written out: "a title AniList doesn't carry shouldn't be asked
        // about forever". This is that same case, reached by the other door.
        if(bad){bad.scoreTried=1;bad.detTried=true;bad.bannerTried=true;bad.xlTried=1;bad.adultChk=1;bad.idTried=1;if(!bad.img)bad.imgTried=true;if(kindOf(bad)!=='read')bad.airChk=Date.now();}
        batchSize=25;save();await pause(400);continue;
      }
      if(failed||!data){ // network hiccup: back off, retry a few times, then leave the rest for next launch (don't mark tried)
        if(++netFails>=3)break;
        await pause(3000);continue;
      }
      netFails=0;batchSize=25;
      const adultIds=[];
      batch.forEach((a,i)=>{
        const read=kindOf(a)==='read';
        // Media(id:) returns the object directly; Page(search:) wraps it in {media:[…]}
        const node=data['a'+i],m=node?(node.media?node.media[0]:node):null;
        // Universal adult gate: AniList's own isAdult flag / Hentai genre is the
        // authority. Any title that reached the list by ANY path (paste-import,
        // hand-typed, sync) is pulled here the instant its data loads — no reliance
        // on the truncated stored genre string.
        if(m&&isAdultMedia(m)){adultIds.push(a.id);return;}
        if(m){
          if(!a.img&&!a.imgTried)a.img=(m.coverImage&&m.coverImage.large)||'';
          // THE KEY VISUAL, AT THE SIZE IT EXISTS IN.
          // AniList's `coverImage.large` is not the large file — it resolves to
          // /cover/medium/, 230×318. That is a poster thumbnail. `extraLarge` is
          // /cover/large/, 460×636, and is the biggest cover AniList holds. The
          // query has asked for both since covers were added and nothing ever
          // read the second one. A hero 357px wide fed the 230px file is visibly
          // soft; fed this one it is the picture the show was sold with.
          if(m.coverImage&&m.coverImage.extraLarge)a.imgXL=m.coverImage.extraLarge;
          a.xlTried=1;
          // AniList title variants — power the {titleEnglish}/{titleRomaji}/{titleNative} custom-source tokens
          if(m.title){if(m.title.english)a.titleEn=m.title.english;if(m.title.romaji)a.titleRo=m.title.romaji;if(m.title.native)a.titleNa=m.title.native;}
          // Now that the official spelling is known, take its capitalisation if
          // that is the only thing that differs from what was typed.
          try{const _c=a.titleEn||a.titleRo||'';if(_c&&_c!==a.title&&String(_c).toLowerCase()===String(a.title||'').toLowerCase())a.title=_c;}catch(e){}
          // per-title theming: wide banner art + AniList's dominant color (kept independent of any user-set bgImage/bgAccent)
          // Stamped with the id it came from. A banner is the one field that is
          // written even when the cover is already set, so a title whose art was
          // right could still end up wearing another show's scene — and nothing
          // in the record said where it came from, which made it unfixable
          // without wiping the row. Now it can be checked.
          if(m.bannerImage){a.banner=m.bannerImage;a.bannerFor=m.id||a.aniId||0;}
          if(m.coverImage&&m.coverImage.color)a.aniColor=m.coverImage.color;
          // Who made it. Stored on the title so it can be shown and searched
          // without waiting for the per-card detail fetch.
          try{const st=(((m.studios||{}).nodes||[])[0]||{}).name||'';if(st)a.studio=st;}catch(e){}
          if(m.averageScore)a.aniScore=m.averageScore;
          if(!a.eps){
            if(read){
              if(m.chapters){a.eps=`${m.chapters} chapters`;a.epTotal=m.chapters;}
              else if(m.volumes){a.eps=`${m.volumes} volumes`;}
            }else{
              if(m.episodes){a.eps=`${m.episodes} eps`;a.epTotal=m.episodes;}
              if(m.duration)a.dur=m.duration;   // per-episode minutes → exact total watch time + sorting
              if(!a.time&&m.duration&&m.episodes)a.time=`~${Math.max(1,Math.round(m.duration*m.episodes/60))} hrs`;
            }
            if(!a.genre&&m.genres&&m.genres.length)a.genre=m.genres.slice(0,3).join(', ');
          }
          // The id belongs on BOTH kinds. It was only ever stored for anime, which
          // is why nothing on a reading list could be tracked: chapter alerts and
          // the chapter list are both keyed by it, and manga simply never had one.
          if(m.id)a.aniId=m.id;
          // This takes AniList's single best guess for a title search and keeps
          // it. That is right for a cover — a near-miss cover is a cosmetic
          // problem you can see and fix. It is NOT right for the franchise
          // features, because a wrong id there is invisible: the sequel lookup
          // and the seasons drawer both walk relations from this id, and they
          // will confidently show you another show's seasons and never say why.
          //
          // The other match path already gates on titleLooksRight. This one
          // cannot reject outright without losing every abbreviation somebody
          // typed, so it records its own doubt instead, and the features that
          // cannot survive a wrong id sit those ones out.
          try{
            const vs=[m.title&&m.title.english,m.title&&m.title.romaji,m.title&&m.title.native].filter(Boolean);
            if(vs.length&&!vs.some(n=>titleLooksRight(n,a.title))) a.idWeak=1; else delete a.idWeak;
          }catch(e){}
          if(m.title)rememberNames(a,[m.title.english,m.title.romaji,m.title.native]);
          // A {malid} template built an address with a hole in it for every title on
          // the list, because this pass never asked for the id — it only arrived via
          // a season lookup most titles never get. It's a scalar field and costs
          // nothing against the complexity cap.
          if(m.idMal)a.malId=m.idMal;
          if(!read){ // record (or clear) the upcoming-episode air time
            const na=m.nextAiringEpisode;
            if(na&&na.airingAt){a.airAt=na.airingAt;a.airEp=na.episode;}
            else{a.airAt=0;a.airEp=0;}
          }
        }
        if(!m){a.nameFix=1;a.detTried=true;a.bannerTried=true;if(!a.img)a.imgTried=true;}   // no match on the title as typed — try harder below
        if(!read)a.airChk=Date.now(); // stamp even on a miss so we don't re-poll every launch
        if(!a.img)a.imgTried=true;
        a.bannerTried=true; // stamp even when bannerImage was null (some titles have none) so we don't refetch forever
        a.detTried=true;
        a.scoreTried=1; // some titles genuinely have no score — stamp so they aren't refetched forever
        a.idTried=1;    // same for the id: a title AniList doesn't carry shouldn't be asked about forever
        a.adultChk=1;   // verified against AniList's isAdult flag (adult ones already removed above)
      });
      if(adultIds.length){const gone=new Set(adultIds);gone.forEach(id=>tombstone(id));anime=anime.filter(a=>!gone.has(a.id));adultRemoved+=adultIds.length;
        if(detailId&&gone.has(detailId)){detailId=null;try{closeAll();}catch{}}}
      save();renderHome();try{nativeScheduleNotifs();}catch{}
      await pause(1000); // stay comfortably under AniList's per-minute limit
    }
    if(adultRemoved)toast(`Blocked ${adultRemoved} adult title${adultRemoved!==1?'s':''} — not allowed`);
  }finally{coverRunning=false;try{await fixUnmatchedTitles();}catch(e){}try{checkResumedDone();}catch(e){}try{scanUpcomingRelated();}catch(e){}try{await fetchWatchLinks();}catch(e){}}
}
// WHERE EVERY SHOW STREAMS, NOT JUST THE ONE BEING LOOKED AT.
//
// externalLinks is this show's own page on each service, published by the
// service — the difference between Watch opening the show and Watch opening a
// search for its name. It was only ever fetched when a detail sheet happened to
// be open, so the library knew nothing about anything you had not tapped.
//
// It does not fit in the enrichment batch above: measured against AniList,
// adding it there takes a batch of 25 from inside the complexity budget to 675
// against a limit of 500, so every cycle would spend a rejected request and
// halve the batch before getting anywhere. This asks for the links ALONE, which
// is cheap enough to do 50 at a time, and uses Page(id_in:) rather than 50
// aliases because one id AniList does not carry fails a whole aliased query
// ("Not Found") while Page just leaves it out.
//
// streamingEpisodes — the per-episode URLs — stays out of both: it returns an
// object per episode, so one long-running show drags a four-figure list into a
// batch query. The detail sheet fetches those for the show being opened, which
// is the one whose episodes you are about to watch.
function linksNeedy(){
  try{return anime.filter(a=>a&&a.aniId&&!a.svcTried&&kindOf(a)!=='read');}catch(e){return [];}
}
async function fetchWatchLinks(){
  const need=linksNeedy(); if(!need.length)return;
  const q='query($ids:[Int]){Page(perPage:50){media(id_in:$ids,type:ANIME){id externalLinks{site url type}}}}';
  for(let i=0;i<need.length;i+=50){
    const batch=need.slice(i,i+50);
    let data=null;
    try{
      const r=await fetch('https://graphql.anilist.co',{method:'POST',
        headers:{'Content-Type':'application/json','Accept':'application/json'},
        body:JSON.stringify({query:q,variables:{ids:batch.map(a=>+a.aniId)}})});
      if(!r.ok)return;                       // rate-limited or down: leave it for the next launch
      data=await r.json();
      if(data&&data.errors)return;
    }catch(e){return;}
    const ms=((((data||{}).data||{}).Page)||{}).media||[];
    const byId=new Map(ms.map(m=>[+m.id,m]));
    let changed=false;
    batch.forEach(a=>{
      const m=byId.get(+a.aniId);
      // Stamped either way. Plenty of titles genuinely stream nowhere AniList
      // knows about, and asking after those on every launch forever is how the
      // cover fetcher ended up writing to disk every two seconds.
      a.svcTried=1; changed=true;
      if(m)try{ rememberOfficialLinks(a,m); }catch(e){}
    });
    if(changed)save();
    await pause(1000);                        // stay under AniList's per-minute limit
  }
}
// ─── AUTOFILL ───────────────────────────────────────────────────────────────
// Searching used to take the first hit from the first API that answered. Jikan
// (MyAnimeList) is frequently down — it 504s — so "One Piece" would fall through
// to TVMaze and confidently fill in the 2023 Netflix live-action. AniList answers
// reliably and knows both anime and manga, so it leads; TVMaze is only *added* as
// a live-action option rather than used as a silent fallback. And since one title
// can legitimately mean several things, the user picks instead of us guessing.
const ANI_FMT={TV:'TV',TV_SHORT:'TV short',MOVIE:'Movie',SPECIAL:'Special',OVA:'OVA',ONA:'ONA',MUSIC:'Music video',
  MANGA:'Manga',MANHWA:'Manhwa',MANHUA:'Manhua',NOVEL:'Light novel',ONE_SHOT:'One-shot'};
function aniLabel(m){
  return ANI_FMT[m.format]||(m.countryOfOrigin==='KR'?'Manhwa':m.countryOfOrigin==='CN'?'Manhua':'');
}
function aniToData(m,kind){
  const bits=[];const lbl=aniLabel(m);
  if(lbl)bits.push(lbl);
  if(m.averageScore)bits.push(`★ ${(m.averageScore/10).toFixed(1)} on AniList`);
  if(m.status)bits.push(String(m.status).replace(/_/g,' ').toLowerCase());
  if(m.startDate&&m.startDate.year)bits.push(String(m.startDate.year));
  let eps='',time='';
  if(kind==='read'){
    eps=m.chapters?`${m.chapters} chapters`:(m.volumes?`${m.volumes} volumes`:'ongoing');
  }else{
    eps=m.episodes?`${m.episodes} eps`:'TBA';
    if(m.episodes&&m.duration)time=`~${Math.round(m.episodes*m.duration/60)} hrs`;
  }
  return{eps,time,genre:(m.genres||[]).slice(0,3).join(', '),order:[],notes:bits.join(' · '),
    img:(m.coverImage&&m.coverImage.large)||'',aniId:m.id,malId:m.idMal||0,
    aniColor:(m.coverImage&&m.coverImage.color)||'',banner:m.bannerImage||''};
}
// A second manga catalog. AniList is the main one; Kitsu adds most of what it lacks, above all the
// webcomics and manhwa/manhua that never had a print run (about 63,000 titles, 8,000 of them
// manhwa or manhua, kept current by its own community). It answers browsers (CORS open), needs no
// key, and hands back AniList ids for most titles, which is what lets chapter tracking work on
// them. Adult-rated titles are dropped here, the same gate the rest of the app applies.
const KITSU_TYPES={manga:'Manga',manhwa:'Manhwa',manhua:'Manhua',novel:'Novel',oel:'Webcomic',doujin:'Doujinshi',oneshot:'One-shot'};
let _aniBusy=false;
async function kitsuManga(title,n,kind){
  kind=kind||'manga';
  const url='https://kitsu.io/api/edge/'+kind+'?filter%5Btext%5D='+encodeURIComponent(title)+'&page%5Blimit%5D='+(n||10)+'&include=mappings';
  const r=await fetchT(url,{headers:{'Accept':'application/vnd.api+json'}},8000);
  if(!r||!r.ok)return [];
  const j=await r.json();
  const maps={};
  ((j&&j.included)||[]).forEach(x=>{if(x&&x.type==='mappings'&&x.attributes&&x.attributes.externalSite==='anilist/'+kind)maps[x.id]=+x.attributes.externalId||0;});
  // Kitsu's text search also matches words buried in synopses ("true beauty" brought back Bobobo-bo),
  // so a result has to carry every word that was typed, in its title or one of its other names.
  const norm=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const words=norm(title).split(' ').filter(w=>w.length>2);
  return ((j&&j.data)||[]).map(m=>{
    const a=m.attributes||{};
    if(a.nsfw||a.ageRating==='R18')return null;
    const hay=' '+norm([a.canonicalTitle].concat(Object.values(a.titles||{}),a.abbreviatedTitles||[]).join(' '))+' ';
    if(words.length&&!words.every(w=>hay.indexOf(w)>=0))return null;
    const ids=(((m.relationships||{}).mappings||{}).data||[]).map(d=>maps[d.id]).filter(Boolean);
    const name=(a.titles&&(a.titles.en||a.titles.en_us))||a.canonicalTitle;
    if(!name)return null;
    return{id:m.id,title:name,sub:a.subtype,year:(a.startDate||'').slice(0,4),chapters:a.chapterCount||a.episodeCount||0,volumes:a.volumeCount||0,
      status:a.status||'',img:(a.posterImage&&(a.posterImage.medium||a.posterImage.small||a.posterImage.original))||'',aniId:ids[0]||0,
      score:a.averageRating?(+a.averageRating/10).toFixed(1):''};
  }).filter(Boolean);
}
async function aniSearch(title,type){
  const q=`query($s:String,$t:MediaType){Page(perPage:6){media(search:$s,type:$t,sort:SEARCH_MATCH,isAdult:false){
    id idMal title{romaji english} coverImage{large color} bannerImage format episodes chapters volumes duration
    genres averageScore status countryOfOrigin startDate{year}}}}`;
  // The catalog allows about thirty questions a minute per network, and a long list
  // enriching itself in the background uses most of them. A refusal is a wait, not
  // an answer: try again after a short pause, and when it still will not answer say
  // so (_aniBusy) instead of letting the caller report "no match".
  _aniBusy=false;
  let r=null;
  for(let i=0;i<3;i++){
    try{r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},
      body:JSON.stringify({query:q,variables:{s:title,t:type}})});}catch(e){r=null;}
    if(r&&r.status!==429)break;
    if(i<2)await new Promise(res=>setTimeout(res,4000));
  }
  if(!r||!r.ok){_aniBusy=!r||r.status===429;return [];}
  const j=await r.json();
  return ((j&&j.data&&j.data.Page&&j.data.Page.media)||[]).filter(m=>m&&m.id&&!isAdultMedia(m));
}
// Adult / hentai gate — WatchList doesn't allow it. AniList flags it with isAdult
// and/or a "Hentai" genre; MAL (Jikan) uses an "Rx - Hentai" rating / explicit genres.
function isAdultMedia(m){
  if(!m)return false;
  if(m.isAdult)return true;
  const g=(m.genres||[]).map(x=>(x&&x.name)||x||'');
  if(g.some(x=>/hentai/i.test(x)))return true;
  if((m.explicit_genres||[]).length)return true;
  if(/(^|[^a-z])rx\b|hentai/i.test(m.rating||''))return true;
  return false;
}
// Sweep out any adult titles already in the list (e.g. imported before the filter
// existed) — the stored genre string gives them away.
function purgeAdult(){
  const before=anime.length;
  anime=anime.filter(a=>!/\bhentai\b/i.test(a.genre||''));
  const gone=before-anime.length;
  if(gone){save();setTimeout(()=>toast(`Removed ${gone} adult title${gone!==1?'s':''} — not allowed`),900);}
  return gone;
}
async function tvSearch(title,n){
  const r=await fetch(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(title)}`);
  if(!r.ok)return [];
  const j=await r.json();
  return (j||[]).slice(0,n||3).map(x=>x.show).filter(Boolean);
}
// FILMS. AniList only knows anime and TVMaze only knows television, so a film that
// is not anime had no database behind it at all. Cinemeta is the open catalogue
// Stremio publishes for its add-ons: no key, answers a browser directly, and
// carries an IMDb id, a poster, the year, runtime, genres and a rating.
const CINEMETA='https://v3-cinemeta.strem.io';
async function movieSearch(title){
  const r=await fetch(`${CINEMETA}/catalog/movie/top/search=${encodeURIComponent(title)}.json`);
  if(!r.ok)return [];
  const j=await r.json();
  return ((j&&j.metas)||[]).filter(m=>m&&m.id&&m.name);
}
function moviePoster(id){return `https://images.metahub.space/poster/medium/${encodeURIComponent(id)}/img`;}
async function lookupMovieById(id){
  const r=await fetch(`${CINEMETA}/meta/movie/${encodeURIComponent(id)}.json`);
  if(!r.ok)return null;
  const m=((await r.json())||{}).meta; if(!m)return null;
  const year=String(m.year||m.releaseInfo||'').slice(0,4);
  const mins=parseInt(m.runtime)||0;
  const genres=(m.genres||m.genre||[]).slice(0,3);
  return {
    eps:'1 film',
    time:mins?(mins>=90?`~${Math.round(mins/6)/10} hrs`:`${mins} min`):'',
    genre:genres.join(', '),
    notes:['Film',m.imdbRating?`\u2605 ${m.imdbRating} on IMDb`:'',year].filter(Boolean).join(' \u00b7 '),
    img:moviePoster(id),
    live:{imdb:id,fmt:'movie',year:year?+year:0,banner:m.background||'',bannerTried:true},
  };
}
let pickCands=[];
// One base name per show: CUT the title at the first season/part marker (subtitle
// and all), so "Vinland Saga Season 2: Drowning…" and "Jujutsu Kaisen Season 3: The
// Culling Game" both fold into the base. Subtitles WITHOUT a season marker (": The
// Movie", ": No Regrets") are kept — they're genuinely different works.
function seasonBase(title){
  let t=(title||'').toLowerCase();
  t=t.replace(/[:\-–—]?\s*\b((the\s+)?final\s+season|season\s*\d+|\d+(st|nd|rd|th)\s+season|(part|cour)\s*\d+)\b.*$/,'');
  // Only when the numeral ENDS the title. This used to swallow everything after
  // it, and the alternation includes bare v and x — so "Hunter x Hunter" became
  // "hunter", a base generic enough to drag in anything else called Hunter. A
  // numeral in the middle of a name is part of the name.
  t=t.replace(/\s+(ii|iii|iv|v|vi|vii|viii|ix|x)\s*$/,'');
  return t.replace(/[^a-z0-9]+/g,' ').trim();
}
// The series a title belongs to — used to gather seasons/parts under one entry.
function seriesKey(a){return a?seasonBase(a.title):'';}
function seriesOf(a){const k=seriesKey(a);if(!k)return a?[a]:[];return anime.filter(x=>kindOf(x)===kindOf(a)&&seriesKey(x)===k).sort((x,y)=>(x.title||'').localeCompare(y.title||''));}
// Collapse seasons and keep the shortlist to the works people actually search for:
// for anime, only TV / TV short / movie / ONA (drop OVAs, specials, recaps, music).
// Ties keep AniList's best-match order.
function dedupSeasons(media,n,animeOnly){
  // Collapse seasons: dedup by BOTH title forms (a franchise can carry an English
  // title on S1 but only romaji on a later season, so one form isn't enough).
  const pick=formats=>{
    const seen=new Set(),out=[];
    for(const m of media){
      if(formats&&!formats.has(m.format))continue;
      const bases=[seasonBase(m.title.english),seasonBase(m.title.romaji)].filter(Boolean);
      if(!bases.length||bases.some(x=>seen.has(x)))continue;
      bases.forEach(x=>seen.add(x));out.push(m);
      if(out.length>=n)break;
    }
    return out;
  };
  if(!animeOnly) return pick(null);                               // reading list: keep all formats
  const main=pick(new Set(['TV','TV_SHORT','MOVIE']));            // real series/films
  return main.length?main:pick(new Set(['ONA']));                // ONA only when the show IS ONA-original
}
// The same format filter, WITHOUT folding seasons together.
//
// The picker used to collapse them and keep two results, which meant searching
// "Naruto" offered the original and nothing else — Shippuden was not on the list
// to choose. You could not add a second season from the add screen at all; you
// added the base series and then fought it. Now that every season is its own
// card, the picker has to be able to offer every season.
function searchHits(media,n,animeOnly){
  const take=formats=>{
    const seen=new Set(),out=[];
    for(const m of media){
      if(formats&&!formats.has(m.format))continue;
      if(seen.has(m.id))continue;
      seen.add(m.id);out.push(m);
      if(out.length>=n)break;
    }
    return out;
  };
  if(!animeOnly)return take(null);
  const main=take(new Set(['TV','TV_SHORT','MOVIE','ONA']));
  return main.length?main:take(null);
}
// Already on your list? Say so, and let the row take you there instead of
// creating a second copy of something you are already watching.
function onListAlready(aniId,title,kind){
  try{
    return anime.find(a=>kindOf(a)===kind&&((aniId&&a.aniId===aniId)||normTitle(a.title)===normTitle(title)))||null;
  }catch(e){return null;}
}
async function aiAutofill(){
  const title=document.getElementById('fTitle').value.trim();
  if(!title){toast('Enter a title first');return;}
  const btn=document.getElementById('autofillBtn');
  btn.classList.add('loading');btn.innerHTML='<span>'+icon('sparkles')+'</span> Searching databases…';
  const cands=[];
  try{
    // Keep the list short and grouped: a few best anime, then a couple of live-action.
    // AniList/TVMaze already return best-match-first, so the top few are the ones that matter.
    if(curLive){
      const [tv,mv]=await Promise.all([tvSearch(title,5).catch(()=>[]),movieSearch(title).catch(()=>[])]);
      mv.slice(0,5).forEach(m=>cands.push({group:'Movies',title:m.name,
        sub:['Film',m.releaseInfo||''].filter(Boolean).join(' \u00b7 '),img:m.poster||'',mvId:m.id,kind:'watch'}));
      tv.forEach(x=>cands.push({group:'TV shows',title:x.name,
        sub:[(x.premiered||'').slice(0,4),((x.network||x.webChannel||{}).name)||''].filter(Boolean).join(' \u00b7 '),
        img:x.image?(x.image.medium||x.image.original||''):'',tvId:x.id,kind:'watch'}));
    }else if(curKind==='read'){
      searchHits(await aniSearch(title,'MANGA'),8).forEach(m=>cands.push({group:'Manga',
        title:m.title.english||m.title.romaji,
        sub:[aniLabel(m),m.startDate&&m.startDate.year,m.chapters?m.chapters+' ch':''].filter(Boolean).join(' · '),
        img:(m.coverImage&&m.coverImage.large)||'',aniId:m.id,kind:'read',data:aniToData(m,'read')}));
      // More of the catalog: titles AniList does not have, or has under another name. Skipped when
      // the same AniList id or the same name is already in the list above.
      try{
        const norm=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]+/g,'');
        const have=new Set(cands.map(c=>norm(c.title)));const haveIds=new Set(cands.map(c=>c.aniId).filter(Boolean));
        (await kitsuManga(title,20)).slice(0,8).forEach(k=>{
          if((k.aniId&&haveIds.has(k.aniId))||have.has(norm(k.title)))return;
          have.add(norm(k.title));
          const type=KITSU_TYPES[k.sub]||'Comic';
          const bits=[type,k.year,k.chapters?k.chapters+' ch':''].filter(Boolean);
          cands.push({group:'More comics',title:k.title,sub:bits.join(' · '),img:k.img,aniId:k.aniId||0,kind:'read',
            data:{eps:k.chapters?k.chapters+' chapters':(k.volumes?k.volumes+' volumes':'ongoing'),time:'',genre:'',order:[],
              notes:[type,k.score?'\u2605 '+k.score+' on Kitsu':'',String(k.status||'').replace(/_/g,' '),k.year].filter(Boolean).join(' \u00b7 '),
              img:k.img,aniId:k.aniId||0,malId:0,aniColor:'',banner:''}});
        });
      }catch{}
    }else{
      // collapse seasons into one entry — the app shows the full season chain in
      // watch order once you pick the base series, so listing every season is noise.
      searchHits(await aniSearch(title,'ANIME'),8,true).forEach(m=>cands.push({group:'Anime',
        title:m.title.english||m.title.romaji,
        sub:[aniLabel(m),m.startDate&&m.startDate.year,m.episodes?m.episodes+' eps':''].filter(Boolean).join(' · '),
        img:(m.coverImage&&m.coverImage.large)||'',aniId:m.id,kind:'watch',data:aniToData(m,'watch')}));
      // The main catalog gave nothing (busy, or it has not heard of the title yet): ask the second one.
      if(!cands.some(c=>c.group==='Anime')){
        try{
          (await kitsuManga(title,20,'anime')).slice(0,6).forEach(k=>{
            const bits=[String(k.sub||'').toUpperCase(),k.year,k.chapters?k.chapters+' eps':''].filter(Boolean);
            cands.push({group:'Anime',title:k.title,sub:bits.join(' \u00b7 '),img:k.img,aniId:k.aniId||0,kind:'watch',
              data:{eps:k.chapters?k.chapters+' eps':'TBA',time:'',genre:'',order:[],
                notes:[k.score?'\u2605 '+k.score+' on Kitsu':'',String(k.status||'').replace(/_/g,' '),k.year].filter(Boolean).join(' \u00b7 '),
                img:k.img,aniId:k.aniId||0,malId:0,aniColor:'',banner:''}});
          });
        }catch{}
      }
    }
  }catch{}
  btn.classList.remove('loading');formKindLabels();
  if(!cands.length){toast(_aniBusy?'The catalog is busy. Try again in a few seconds.':'No match found. Fill it in manually.');return;}
  pickCands=cands;
  // "Only one result" is not the same as "obviously right". A rare title returns
  // one hit that can still be the wrong season, and it was applied silently.
  // Skipping the picker needs the name to actually match what was typed.
  const typed=normTitle(title);
  const exact=cands.filter(c=>normTitle(c.title)===typed);
  if(exact.length===1){applyCandidate(cands.indexOf(exact[0]));return;}
  if(cands.length===1&&exact.length===1){applyCandidate(0);return;}
  renderPicker();openSheet('pickSheet');
}
function renderPicker(){
  const el=document.getElementById('pickBody');if(!el)return;
  const rowHTML=(c,i)=>{
    const ch=((c.title||'?').charAt(0)||'?').replace(/[^A-Za-z0-9]/g,'')||'?';
    const cover=c.img?`<img class="pick-img" src="${escH(c.img)}" alt="" loading="lazy" onerror="this.outerHTML='<div class=\\'pick-ph\\'>${ch}</div>'">`:`<div class="pick-ph">${ch}</div>`;
    // Adding something twice is the easy mistake here, and more so now the picker
    // lists every season: two of them look nearly identical in a row. If one is
    // already yours the row says so and takes you to it, instead of making a
    // second copy you then have to find and delete.
    const mine=onListAlready(c.aniId,c.title,c.kind||curKind);
    const tag=mine?`<span class="pick-have">On your list</span>`:`<span class="set-chev">${icon('chevron-right')}</span>`;
    const act=mine?`closeAll();openDetail('${mine.id}')`:`applyCandidate(${i})`;
    return`<button class="pick-row${mine?' have':''}" onclick="${act}">${cover}
      <div class="pick-txt"><div class="pick-t">${schEsc(c.title)}</div><div class="pick-s">${schEsc(c.sub||'')}</div></div>
      ${tag}</button>`;
  };
  // group into sections in a stable order, but keep each row's ORIGINAL index so
  // applyCandidate(i) still points at the right candidate.
  const order=['Anime','Manga','More comics'];
  const groups=[...new Set(pickCands.map(c=>c.group||'Result'))].sort((a,b)=>order.indexOf(a)-order.indexOf(b));
  el.innerHTML=groups.map(g=>{
    const rows=pickCands.map((c,i)=>({c,i})).filter(x=>(x.c.group||'Result')===g);
    if(!rows.length)return'';
    const header=(groups.length>1)?`<div class="pick-group">${g}</div>`:'';
    return header+rows.map(x=>rowHTML(x.c,x.i)).join('');
  }).join('');
}
async function applyCandidate(i){
  const c=pickCands[i];if(!c)return;
  closeAll();openSheet('addSheet');
  let data=c.data;
  if(!data&&c.tvId){ // live-action pick — pull its season/episode detail from TVMaze
    try{data=await lookupShowById(c.tvId);}catch{}
    if(data)data.live={tvId:c.tvId,fmt:'tv',year:+(String(c.sub||'').slice(0,4))||0};
  }
  if(!data&&c.mvId){
    try{data=await lookupMovieById(c.mvId);}catch{}
  }
  if(!data){toast('Could not load that one');return;}
  const t=document.getElementById('fTitle');if(t&&c.title)t.value=c.title;
  if(data.eps)document.getElementById('fEps').value=data.eps;
  if(data.time)document.getElementById('fTime').value=data.time;
  if(data.genre)document.getElementById('fGenre').value=data.genre;
  if(data.notes)document.getElementById('fNotes').value=data.notes;
  if(data.img)setCoverPreview(data.img);
  pendingAni=data.aniId?{aniId:data.aniId,aniColor:data.aniColor||'',banner:data.banner||''}:null;
  // A film or a live-action series goes to its own section whichever tab it was found from.
  pendingLive=data.live||null;
  if(pendingLive&&!curLive)setKind('screen');
  if(data.aniId&&curLive)setKind('watch');
  formKindLabels();
  toast('Filled in');
  // Watch order is the one thing only MyAnimeList's relation graph knows. It's
  // best-effort: Jikan is flaky, and a missing watch order is a far smaller loss
  // than a wrong show.
  if(data.malId&&curKind!=='read'){
    try{
      const order=await malWatchOrder(data.malId);
      if(order&&order.length){document.getElementById('fOrder').value=order.join('\n');toast('Watch order added');}
    }catch{}
  }
}

// ─── TOAST ──────────────────────────────────────────────────────────────────
let toastT;
// ─── SCHEDULE (weekly airing calendar) ──────────────────────────────────────
let schedOffset=0; const schedCache={};
function schEsc(s){return String(s==null?'':s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));}
function schPh(ch){return '<div class="sched-thumb-ph">'+ch+'</div>';}
function openSchedule(){schedOffset=0;openSheet('scheduleSheet');renderSchedule();}
function schedWeekStart(off){const d=new Date();d.setHours(0,0,0,0);const dow=(d.getDay()+6)%7;d.setDate(d.getDate()-dow+off*7);return d;}
function schedDayKey(d){return d.getFullYear()*10000+(d.getMonth()+1)*100+d.getDate();}
function schedFmt(d){return d.toLocaleDateString([],{month:'short',day:'numeric'});}
function schedLabel(off){return off===0?'This Week':off===-1?'Last Week':off===1?'Next Week':(off<0?(-off)+' weeks ago':'In '+off+' weeks');}
function schedGo(dir){if(dir==='today')schedOffset=0;else schedOffset+=dir;renderSchedule();}
// Reading on the calendar. Nothing publishes "chapter 47, Thursday 6pm" the way
// AniList does for episodes, so the date comes from rhythm instead: the Action
// records real dated releases per series and their median gap, and the next ones
// are projected from the last one that actually landed. Labelled "expected",
// because that is exactly what it is — a scanlation slipping a week is normal
// and shouldn't read as a broken promise.
// "in 2d 4h" — how long until it lands. Anime carries a real broadcast time
// from AniList so the countdown is exact to the minute; a chapter only ever has
// a date (no platform publishes a time for one), so it counts whole days and
// says so rather than implying a precision that doesn't exist.
function schedCountdown(sec,dayOnly,lagMin){
  const d=sec*1000-Date.now();
  // dayOnly is a chapter, which has no broadcast/sub split to speak of.
  if(d<=0){
    const lag=(lagMin||SUB_LAG_DEF)*60000;
    if(dayOnly||airStage(sec,lag)!=='sub')return 'out now';
    return 'subs '+approx(untilStr(sec*1000+lag-Date.now()));
  }
  if(dayOnly){
    // Calendar days, not 24-hour blocks — something landing tomorrow morning is
    // "tomorrow" even when it's less than a day away.
    const a=new Date();a.setHours(0,0,0,0);
    const b=new Date(sec*1000);b.setHours(0,0,0,0);
    const dd=Math.round((b-a)/864e5);
    return dd<=0?'today':dd===1?'tomorrow':'in '+dd+' days';
  }
  const mins=Math.round(d/60000),hrs=Math.floor(mins/60),days=Math.floor(hrs/24);
  if(days>0)return 'in '+days+'d '+(hrs%24)+'h';
  if(hrs>0)return 'in '+hrs+'h '+(mins%60)+'m';
  return mins<=0?'any minute':'in '+mins+'m';
}
let schedTickT=null;
function schedTick(){
  const els=document.querySelectorAll('#schedDays .sched-cd');
  if(!els.length){clearInterval(schedTickT);schedTickT=null;return;}
  els.forEach(el=>{
    const at=Number(el.getAttribute('data-at'))||0;
    if(at)el.textContent=schedCountdown(at,el.getAttribute('data-day')==='1',Number(el.getAttribute('data-lag'))||0);
  });
}
function schedTickStart(){
  clearInterval(schedTickT);
  // A minute is enough for a countdown measured in hours, and keeps a sheet
  // sitting open off the main thread.
  schedTickT=setInterval(schedTick,60000);
}
function schedReadEntries(startSec,endSec){
  const out=[];
  anime.filter(a=>kindOf(a)==='read'&&(a.status==='watching'||a.status==='plan')).forEach(a=>{
    const rec=feedRec(a);if(!rec)return;
    const rel=rec.releases||[],cad=Number(rec.cadence)||0;
    if(!cad)return;
    // Anchor on the READER when it answered. The release feed indexes one
    // scanlation stream and can sit dozens of chapters behind what's actually
    // published — it had The Stellar Swordmaster at 120 while the reader served
    // 131 — so projecting from it starts two weeks stale. The reader's own
    // timestamps are relative ("4 days ago"), hence ±1 day; the weekday snap
    // below absorbs exactly that.
    const anchor=rec.readAt||(rel.length?rel[rel.length-1].date:'');
    if(!anchor)return;
    const lastAt=Date.parse(anchor+'T12:00:00');
    if(!isFinite(lastAt))return;
    // A series that stopped months ago has a cadence on paper only. Projecting
    // one would fill the calendar with chapters that are never coming.
    if((Date.now()-lastAt)/864e5>Math.max(60,cad*4))return;
    const wd=(rec.weekday==null?null:Number(rec.weekday));
    let t=lastAt;const seen={};
    for(let i=0;i<14;i++){
      t+=cad*864e5;
      const dt=new Date(t);
      // A series that posts on the same day every week is stating its schedule
      // outright — land on that day instead of drifting off whichever release
      // happened to be harvested last.
      if(wd!=null){const sh=(wd-dt.getDay()+7)%7;dt.setDate(dt.getDate()+(sh>3?sh-7:sh));}
      const sec=Math.floor(dt.getTime()/1000);
      if(sec<startSec||sec>=endSec)continue;
      // Snapping can pull two cycles onto the same day; one entry per day.
      const dk=dt.getFullYear()+'-'+dt.getMonth()+'-'+dt.getDate();
      if(seen[dk])continue;seen[dk]=1;
      out.push({id:a.id,title:a.title,img:a.img,airingAt:sec,aniId:a.aniId,read:true,cadence:cad});
    }
  });
  return out;
}
function schedWatchItems(){const own=anime.filter(a=>kindOf(a)==='watch'&&(a.status==='watching'||a.status==='plan'));const rel=upcomingRelated().map(r=>({id:'rel:'+r.aniId,title:r.title,img:r.img||'',aniId:r.aniId,airAt:r.airAt||0,airEp:r.airEp||0}));return own.concat(rel);}
// A FEW AT A TIME, NOT ONE AT A TIME WITH A NAP BETWEEN.
//
// Every bulk scan in here was written as a queue: one request, sleep, the next.
// On his library that is fifteen round trips with fourteen sleeps wedged between
// them -- about seventeen seconds of the app deliberately doing nothing, which is
// most of why "finding seasons and other stuff" takes so long. AniList allows 90
// requests a minute and a whole sweep is fifteen of them, so the sleeps were
// never buying headroom; they were just spending the user's time.
//
// A cap of four keeps it a polite burst rather than a stampede, and keeps one
// slow request from holding up the other fourteen.
async function runPool(items,worker,limit){
  const n=Math.max(1,limit||4), out=new Array(items.length);
  let next=0;
  await Promise.all(Array.from({length:Math.min(n,items.length)},async()=>{
    for(;;){ const i=next++; if(i>=items.length)return;
      try{ out[i]=await worker(items[i],i); }catch(e){ out[i]=undefined; } }
  }));
  return out;
}
// Scan every tracked show's AniList relations for NEW seasons/OVAs/movies/specials not
// yet in your list; stash the upcoming ones so they flow into the schedule + notifications.
async function scanUpcomingRelated(){
  try{
    const last=+(localStorage.getItem('rel_scan_at')||0);
    if(Date.now()-last < 20*3600*1000) return;
    const shows=anime.filter(a=>kindOf(a)==='watch'&&a.aniId&&(a.status==='watching'||a.status==='plan'||a.status==='finished'));
    if(!shows.length){try{localStorage.setItem('rel_scan_at',String(Date.now()));}catch(e){}return;}
    const own=new Set(anime.filter(a=>a.aniId).map(a=>a.aniId));
    const WANT_REL={SEQUEL:1,SIDE_STORY:1}, WANT_FMT={TV:1,TV_SHORT:1,MOVIE:1,SPECIAL:1,OVA:1,ONA:1};
    const found=new Map();
    const batches=[];
    for(let i=0;i<shows.length;i+=20)batches.push(shows.slice(i,i+20));
    await runPool(batches,async batch=>{
      const q='{'+batch.map((a,j)=>`r${j}:Media(id:${a.aniId},type:ANIME){id title{romaji english} relations{edges{relationType node{id type isAdult format status title{romaji english native} coverImage{large color} bannerImage episodes duration genres nextAiringEpisode{airingAt episode}}}}}`).join(' ')+'}';
      let data=null;
      for(let tries=0;tries<2;tries++){
        try{const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query:q})});
          if(r.status===429){await pause(6000);continue;}
          if(r.ok)data=(await r.json()).data;}catch(e){}
        break;
      }
      if(data){batch.forEach((a,j)=>{
        const node=data['r'+j];if(!node||!node.relations)return;
        const parent=(node.title&&(node.title.english||node.title.romaji))||a.title;
        (node.relations.edges||[]).forEach(e=>{
          const n=e.node;if(!n||n.type!=='ANIME')return;
          if(!WANT_REL[e.relationType]||!WANT_FMT[n.format])return;
          if(n.status!=='RELEASING'&&n.status!=='NOT_YET_RELEASED')return;
          if(own.has(n.id)||found.has(n.id))return;
          if(isAdultMedia(n))return;
          const na=n.nextAiringEpisode;
          found.set(n.id,{aniId:n.id,title:(n.title&&(n.title.english||n.title.romaji))||('Anime #'+n.id),titleEn:(n.title&&n.title.english)||'',titleRo:(n.title&&n.title.romaji)||'',format:n.format,status:n.status,airAt:(na&&na.airingAt)||0,airEp:(na&&na.episode)||0,img:(n.coverImage&&n.coverImage.large)||'',banner:n.bannerImage||'',aniColor:(n.coverImage&&n.coverImage.color)||'',epTotal:n.episodes||0,dur:n.duration||0,genre:(n.genres&&n.genres.slice(0,3).join(', '))||'',from:parent,rel:e.relationType});
        });
      });}
    },4);
    try{localStorage.setItem('upcoming_related',JSON.stringify([...found.values()]));}catch(e){}
    try{localStorage.setItem('rel_scan_at',String(Date.now()));}catch(e){}
    try{nativeScheduleNotifs();}catch(e){}
    try{if(!(typeof IS_NATIVE!=='undefined'&&IS_NATIVE))notifyUpdate();}catch(e){}
  }catch(e){}
}
// Tap an upcoming-related row in the schedule -> add it to Plan so it's fully tracked.
function addRelatedSched(aniId){
  aniId=+aniId;
  const r=upcomingRelated().find(x=>x.aniId===aniId);if(!r)return;
  if(haveThis(alreadyHave(),{id:aniId,title:{english:r.titleEn||'',romaji:r.titleRo||'',native:r.title||''}})){toast('Already in your list');return;}
  anime.unshift({id:uid(),kind:'watch',status:'plan',title:r.title,titleEn:r.titleEn||'',titleRo:r.titleRo||'',aniId:r.aniId,malId:0,img:r.img||'',banner:r.banner||'',aniColor:r.aniColor||'',bgImage:'',bgAccent:'',eps:r.epTotal?r.epTotal+' eps':'',epTotal:r.epTotal||0,ep:0,airAt:r.airAt||0,airEp:r.airEp||0,dur:r.dur||0,time:'',genre:r.genre||'',order:[],notes:'',rating:0,fav:false,upd:Date.now()});
  save();render();toast('\u201c'+r.title+'\u201d added to Plan');
  try{nativeScheduleNotifs();}catch(e){}
  setTimeout(fetchCovers,300);
}
// A show you marked Done is airing new episodes again -> offer to move it back to Watching.
function checkResumedDone(){
  try{
    const now=Date.now()/1000;
    const resumed=anime.filter(a=>kindOf(a)==='watch'&&a.status==='finished'&&a.airAt&&a.airAt>now&&!a.resumeAsked);
    if(!resumed.length)return;
    resumed.forEach(a=>{a.resumeAsked=true;});save();
    const one=resumed.length===1;
    const msg=(one?'\u201c'+resumed[0].title+'\u201d is':(resumed.length+' shows you marked Done are'))+' airing new episodes again. Move '+(one?'it':'them')+' back to Watching so you get episode alerts and it lands on your schedule?';
    askConfirm({title:'Airing again',msg:msg,yes:'Move to Watching',onYes:function(){resumed.forEach(a=>{a.status='watching';touch(a);try{alPushItem&&alPushItem(a);}catch(e){}});save();render();toast('Moved to Watching');try{nativeScheduleNotifs();}catch(e){}}});
  }catch(e){}
}
function renderSchedule(){
  const body=document.getElementById('scheduleBody');if(!body)return;
  const ws=schedWeekStart(schedOffset),we=new Date(ws);we.setDate(we.getDate()+6);
  body.innerHTML='<div class="sched-nav">'+
      '<button class="sched-arrow" onclick="schedGo(-1)" aria-label="Previous week">'+icon('chevron-left')+'</button>'+
      '<div class="sched-week"><div class="sched-week-title">'+schedLabel(schedOffset)+'</div><div class="sched-week-range">'+schedFmt(ws)+' – '+schedFmt(we)+'</div></div>'+
      '<button class="sched-arrow" onclick="schedGo(1)" aria-label="Next week">'+icon('chevron-right')+'</button></div>'+
    (schedOffset!==0?'<div class="sched-toolbar"><button class="sched-today-btn" onclick="schedGo(\'today\')">Jump to this week</button></div>':'')+
    '<div class="sched-days" id="schedDays"><div class="sched-loading"><div class="sched-spin">'+icon('loader')+'</div><p>Loading schedule…</p></div></div>';
  loadSchedWeek(ws);
}
