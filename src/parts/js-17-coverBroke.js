// A COVER THAT STOPPED LOADING. AniList renames a cover's file when the art is
// updated, so an address saved months ago can turn into a 404 while the show is
// fine. The placeholder used to stand in for good. Now a broken cover asks the
// database for the current address, once per show per visit, and redraws.
const _coverAsked=new Set();
async function coverBroke(id){
  const a=(typeof anime!=='undefined'?anime:[]).find(x=>x&&x.id===id);
  if(!a||!a.aniId||_coverAsked.has(id))return;
  if(a.img&&!/^https?:/i.test(String(a.img)))return;      // an uploaded picture is the person's, not ours to replace
  _coverAsked.add(id);
  try{
    const q=`{Media(id:${+a.aniId}){coverImage{large extraLarge}}}`;
    const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:q})});
    const d=await r.json();
    const c=d&&d.data&&d.data.Media&&d.data.Media.coverImage;
    const u=c&&(c.extraLarge||c.large);
    if(!u||u===a.img)return;
    a.img=u; if(c.extraLarge)a.imgXL=c.extraLarge;
    try{save();}catch(e){}
    try{if(typeof detailId!=='undefined'&&detailId===id)renderDetail();}catch(e){}
  }catch(e){}
}
function artFallback(el,title,cls){
  try{
    if(!el||!el.parentNode)return;
    const d=document.createElement('div');
    d.className=cls||'pcard-ph';
    d.textContent=(String(title||'?').trim()[0]||'?').toUpperCase();
    el.replaceWith(d);
  }catch(e){try{el.remove();}catch(e2){}}
}
function safeImg(u){u=String(u==null?'':u);return(/^(https?:\/\/|data:image\/|blob:)/i.test(u)&&!/["'<>\\\s]/.test(u))?u:'';}
function safeCode(c){return String(c==null?'':c).replace(/[^A-Za-z0-9]/g,'').slice(0,64);}
// A string going into a SINGLE-QUOTED JS argument inside an HTML attribute has
// to survive two parsers: the HTML one reading the attribute, then the JS one
// reading the call. escH handles the first and leaves the apostrophe alone, so
//   onclick="addPopular(1,'JoJo's Bizarre Adventure')"
// ends the JS string early and throws SyntaxError: Unexpected identifier — which
// is exactly what the error log reported, twice, from the discover list.
function jsq(s){
  return String(s==null?'':s)
    .replace(/\\/g,'\\\\')
    .replace(/'/g,"\\'")
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
    .replace(/\r?\n/g,' ');
}
function safeId(x){return String(x==null?'':x).replace(/[^A-Za-z0-9._:-]/g,'').slice(0,80);}
function safeText(s){return String(s==null?'':s).replace(/[<>]/g,'').slice(0,4000);}
function myServices(){try{return JSON.parse(localStorage.getItem('my_services')||'[]');}catch{return[];}}
function toggleService(id){let s=myServices();s=s.includes(id)?s.filter(x=>x!==id):s.concat(id);try{localStorage.setItem('my_services',JSON.stringify(s));}catch{}renderSource();}
function fillURL(url,a){return url.replace(/\{title\}/g,encodeURIComponent(a.title)).replace(/\{slug\}/g,streamSlug(a.title)).replace(/\{ep\}/g,String(watchEpisode(a)||1));}
// ── AUTO-ROUTING ────────────────────────────────────────────────────────────
// AniList's externalLinks are the OFFICIAL streaming links per title — direct to
// the exact show (no slug-guessing, no 404s), free + subscription. We fetch them,
// rank (your subscriptions → free → subscription), open the exact page, and
// remember your pick so it just opens there next time.
const FREE_SITES=new Set(['youtube','bilibili tv','bilibili','hoopla','pluto tv','the roku channel','roku','roku channel','retrocrush','plex','ani-one','ani-one asia','muse asia','iq','wetv','amazon freevee','freevee','crunchyroll (free)','pokemon tv']);
// map a My-Services id onto how the site appears in AniList (loose contains match)
const SUB_MATCH={crunchyroll:'crunchyroll',netflix:'netflix',hidive:'hidive',hulu:'hulu',disney:'disney',max:'max',prime:'amazon',appletv:'apple'};
async function whereToWatch(a){
  if(a.streams)return a.streams;
  if(!a.aniId)return (a.streams=[]);
  try{
    const q='query($id:Int){Media(id:$id){externalLinks{site url type}}}';
    const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:q,variables:{id:a.aniId}})});
    if(!r.ok)return (a.streams=[]);
    const links=(((await r.json()).data||{}).Media||{}).externalLinks||[];
    const seen=new Set(),out=[];
    for(const l of links){
      if(l.type!=='STREAMING'||!l.url)continue;
      const key=(l.site||'').toLowerCase(); if(!key||seen.has(key))continue; seen.add(key);
      out.push({site:l.site,url:String(l.url).replace(/^http:/,'https:'),free:FREE_SITES.has(key)});
    }
    a.streams=out; try{save();}catch{}
    return out;
  }catch(e){return (a.streams=[]);}
}
// Reads the old key too, so a pick made before this rename still stands.
function sitePref(){try{return localStorage.getItem('site_pref')||localStorage.getItem('legal_pref')||'';}catch{return '';}}
function setSitePref(s){try{localStorage.setItem('site_pref',s||'');localStorage.removeItem('legal_pref');}catch{}}
function subHas(siteLower){return myServices().some(id=>SUB_MATCH[id]&&siteLower.includes(SUB_MATCH[id]));}
// Entry point: look up where it's streaming, auto-open your remembered pick if
// available, otherwise show the chooser of what actually carries THIS title.
async function routeFree(a,epArg,noAvx){
  // A FILM OR A LIVE-ACTION SERIES IS NOT ON AN ANIME SITE. Everything below
  // builds an address from the show's AniList number; one of these has none, so
  // Watch landed on the anime site's front page. It goes to the link you gave it,
  // your own site or a pin on the title, and with neither it opens the box where
  // the link goes.
  if(isLive(a)){
    const ep0=(epArg>0)?epArg:(watchEpisode(a)||1);
    // A link pinned on the title is the most specific thing said about it, so it
    // wins. After that, your own Jellyfin server, if one is connected.
    const pin=(a.srcUrl&&String(a.srcUrl).trim())||'';
    if(!pin&&jfGet()){ autoOpen(a,'Jellyfin',jfURL(a),ep0); return; }
    try{ if(!noAvx&&!pin&&window.AVX&&await AVX.play(a,ep0))return; }catch(e){}   // web build only: a film or TV show, when an in-app source that covers them is on
    const mine=effectiveSource(a);
    if(mine&&!noSourceMode()&&!/\{(anilistid|malid)\}/i.test(mine)){
      const u=SRC_TOKEN_RE.test(mine)?fillSourceTokens(mine,a,ep0):mine;
      let nm='your site'; try{nm=new URL(mine.replace(/\{[^}]+\}/g,'x')).hostname.replace(/^www\./,'');}catch(e){}
      if(u){ autoOpen(a,nm,u,ep0); return; }
    }
    toast('Pin a link for this title first');
    try{ if(detailId!==a.id)openDetail(a.id); const el=document.getElementById('dtPin'); if(el){el.style.display='block'; const i=document.getElementById('dtPinIn'); if(i){i.scrollIntoView({block:'center'}); i.focus();}} }catch(e){}
    return;
  }
  // Web build only: play in-app when an authorized source exists for this episode. AVX.play() resolves false when none does (always, until an adapter is registered), and everything below runs unchanged.
  try{ if(!noAvx&&window.AVX&&a.aniId&&await AVX.play(a,(epArg>0)?epArg:(watchEpisode(a)||1)))return; }catch(e){}
  toast(`Finding where to watch “${a.title}”…`);
  // THE EPISODE THAT WAS TAPPED. This always opened the next unwatched one, so on a
  // finished show every tile in the episode list opened the last episode.
  const ep=(epArg>0)?epArg:(watchEpisode(a)||1);

  // Try built-in stream resolution first (if sources are configured)
  if(V1_PUBLIC && STREAM_SOURCES.some(s=>s.enabled)){
    try{
      toast('Resolving stream…');
      const streamUrl = STREAM_URL.replace('YOUR_STREAM_TOKEN', '');
      // A lookup that never answers must not hold Watch hostage: give it 12 seconds,
      // then fall through to the links below like any other failure.
      const resp = await fetchT(streamUrl, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({title: a.title, episode: ep, type: 'anime'})
      }, 12000);
      if(resp.ok){
        const data = await resp.json();
        if(data.videos && data.videos.length > 0){
          // Found playable stream — play it directly in the player
          toast(`Streaming from ${data.sources[0].name}`);
          watchTarget=a;
          openStreamPlayer(a, ep, data.videos[0].url, data.sources[0].name);
          return;
        }
      }
    }catch(e){
      console.log('Stream resolution failed, falling back to external links');
    }
  }

  // Fall back to traditional route: find external watch links
  const streams=await whereToWatch(a);
  watchTarget=a;
  const pref=sitePref();
  // Check the user's own services first — someone who added one and picked it
  // wants it every time, and it won't be in AniList's list to match against.
  const own=pref&&!isHiddenSrc(pref)&&customServices().find(s=>s.name.toLowerCase()===pref);
  // A site of your own (Sources), or a link pinned on this show, comes first: it
  // was chosen, and the web build's route never asked about it.
  try{
    const mine=effectiveSource(a);
    if(mine&&!noSourceMode()){
      const u=SRC_TOKEN_RE.test(mine)?fillSourceTokens(mine,a,ep):findUrl(a);
      let nm='your site'; try{nm=new URL(mine.replace(/\{[^}]+\}/g,'x')).hostname.replace(/^www\./,'');}catch(e){}
      if(u&&!srcURLBroken(u)){ autoOpen(a,nm,u,ep); return; }
    }
  }catch(e){}
  if(own){ autoOpen(a,own.name,customServiceURL(own,a,ep),ep); return; }
  const hit=pref&&!isHiddenSrc(pref)&&streams.find(s=>s.site.toLowerCase()===pref);
  if(hit){ autoOpen(a,hit.site,hit.url,ep); return; }
  // Nobody has chosen anything yet: use the default he set for everyone, rather
  // than opening a sheet and asking a question the app can already answer. One tap
  // on Watch goes somewhere, which is the whole point of it.
  {
    const def=netSources().filter(s=>!isHiddenSrc(s.name))[0];
    if(def){ autoOpen(a,def.name,customServiceURL(def,a,ep),ep); return; }
  }
  renderWatch(); openSheet('watchSheet');
}

// Open a resolved stream URL directly in the player
function openStreamPlayer(a, ep, videoUrl, sourceName){
  const pvTitle=document.getElementById('pvTitle');
  if(pvTitle) pvTitle.textContent=`${a.title} · Ep ${ep}`;

  // Load the video URL in the player iframe
  const f=document.getElementById('pvFrame');
  if(f){
    applyFrameSandbox(f, videoUrl);
    f.src=videoUrl;
  }

  document.getElementById('playerView').classList.add('on');

  // Track progress like normal watches
  try{ armExternalWatch(a, ep); }catch(e){}
}
// ─── YOUR OWN SERVICES ──────────────────────────────────────────────────────
// PAID_SERVICES and WATCH_PRESETS are US-centric, and AniList's externalLinks
// rarely carry regional catalogues (TVING, Wavve, Coupang Play, U-NEXT, dAnime,
// JioHotstar…). So a subscriber outside the US opens the Watch sheet and sees
// nothing they can actually use. These let them add their own, as many as they
// like, and have them rank ABOVE the built-ins — someone who typed a service in
// by hand subscribes to it, which is a stronger signal than anything we infer.
// Licensed services outside the US/EU, one tap to add. PAID_SERVICES and
// WATCH_PRESETS are US-centric and AniList's externalLinks rarely list these, so
// without them a subscriber in Seoul, Shanghai, Lagos or Mumbai opens Watch and
// sees nothing they can use. Region is a label for grouping only — nothing is
// hidden by location, since people travel, emigrate, and hold foreign accounts.
const REGIONAL_SERVICES=[
  {name:'TVING',       region:'KR', url:'https://www.tving.com/search?keyword={query}'},
  {name:'Wavve',       region:'KR', url:'https://www.wavve.com/search?searchWord={query}'},
  {name:'Coupang Play',region:'KR', url:'https://www.coupangplay.com/search?q={query}'},
  // unverified: blocks automated requests, so the search path couldn't be
  // confirmed. Kept because dropping it loses Korea's anime-specific service —
  // flagged in the UI so a wrong result reads as "check this" not "app broken".
  {name:'Laftel',      region:'KR', url:'https://laftel.net/search?keyword={query}', unverified:true},
  {name:'U-NEXT',      region:'JP', url:'https://video.unext.jp/freeword?query={query}'},
  {name:'Bilibili',    region:'CN', url:'https://www.bilibili.tv/en/search?q={query}'},
  {name:'iQIYI',       region:'CN', url:'https://www.iq.com/search?query={query}'},
  {name:'WeTV',        region:'CN', url:'https://wetv.vip/en/search?q={query}'},
  {name:'Youku',       region:'CN', url:'https://www.youku.tv/search?q={query}'},
  {name:'Showmax',     region:'Africa', url:'https://www.showmax.com/search?q={query}', unverified:true},   // see Laftel note
  {name:'JioHotstar',  region:'IN', url:'https://www.hotstar.com/in/search?q={query}'},
  {name:'Aniplus Asia',region:'SEA', url:'https://www.aniplus-asia.com/?s={query}'},
  {name:'iflix',       region:'SEA', url:'https://www.iflix.com/search?q={query}'},
];
// One tap: add a regional service without pasting anything.
function addRegional(name){
  const s=REGIONAL_SERVICES.find(x=>x.name===name);
  if(s&&addCustomService(s.name,s.url))renderSource();
}
// ─── HIDE / RENAME ANY SOURCE ───────────────────────────────────────────────
// Everything in the Watch sheet is editable, not just the ones you add. Don't
// never use Pluto TV? Hide it and it's gone from every show. Call HIDIVE something else?
// Rename it. Keyed by normalized name so it covers built-in presets, AniList's
// official links, and your own services alike.
const HIDE_KEY='hidden_sources', ALIAS_KEY='source_aliases';
function srcKey(name){return String(name||'').toLowerCase().replace(/[^a-z0-9]/g,'');}
function hiddenSrc(){try{const v=JSON.parse(localStorage.getItem(HIDE_KEY)||'[]');return Array.isArray(v)?v:[];}catch{return[];}}
// "Only my sites": rather than hiding fifty built-ins one at a time — and having
// to hide each new one we ship — this inverts the rule. Anything you didn't add
// yourself is hidden, permanently and by default. Your individual hides still
// apply on top, so turning it back off restores exactly what you had.
const ONLY_MINE_KEY='only_my_sources';
function onlyMine(){try{return localStorage.getItem(ONLY_MINE_KEY)==='1';}catch{return false;}}
function setOnlyMine(v){
  try{v?localStorage.setItem(ONLY_MINE_KEY,'1'):localStorage.removeItem(ONLY_MINE_KEY);}catch{}
  try{renderSource();}catch(e){}
  toast(v?'Only the sites you added':'Showing every source again');
}
function isMySrc(name){const k=srcKey(name);return customServices().some(x=>srcKey(x.name)===k);}
function isHiddenSrc(name){
  if(hiddenSrc().includes(srcKey(name)))return true;
  return onlyMine()&&!isMySrc(name);
}
function toggleHiddenSrc(name){
  const k=srcKey(name),list=hiddenSrc(),i=list.indexOf(k);
  if(i>=0)list.splice(i,1);else list.push(k);
  try{localStorage.setItem(HIDE_KEY,JSON.stringify(list));}catch{}
  // A hidden source can't stay the remembered auto-open pick.
  if(i<0&&sitePref()===String(name||'').toLowerCase())setSitePref('');
  toast(i>=0?`${name} is back`:`${name} hidden`);
  renderSource();
}
function srcAliases(){try{const v=JSON.parse(localStorage.getItem(ALIAS_KEY)||'{}');return (v&&typeof v==='object')?v:{};}catch{return{};}}
function srcLabel(name){const a=srcAliases()[srcKey(name)];return a||name;}
function setSrcAlias(name,label){
  const m=srcAliases(),k=srcKey(name);
  label=String(label||'').trim();
  if(label&&label!==name)m[k]=label;else delete m[k];
  try{localStorage.setItem(ALIAS_KEY,JSON.stringify(m));}catch{}
  renderSource();
}
function renameSrcPrompt(name){
  const cur=srcLabel(name);
  const next=window.prompt(`What should “${name}” be called?`,cur);
  if(next===null)return;                       // cancelled
  setSrcAlias(name,next);
  toast(next.trim()&&next.trim()!==name?`Renamed to ${next.trim()}`:'Name reset');
}
// Every source the user could plausibly see, for the manage list in Settings.
function allKnownSources(){
  const seen=new Set(),out=[];
  const add=(name,kind)=>{const k=srcKey(name);if(!k||seen.has(k))return;seen.add(k);out.push({name,kind});};
  customServices().forEach(s=>add(s.name,'yours'));
  netSources().forEach(s=>add(s.name,'recommended'));
  PAID_SERVICES.forEach(s=>add(s.name,'subscription'));
  WATCH_PRESETS.forEach(p=>add(p.name,'free'));
  REGIONAL_SERVICES.forEach(s=>add(s.name,'regional'));
  return out;
}
// Everyone starts with every built-in service HIDDEN, so the Watch sheet is a
// clean slate — you unhide the ones you use or add your own. Runs ONCE per
// device (a version flag), merging onto anything already hidden, so it never
// re-hides what someone later unhides. Doesn't touch custom services (yours).
const HIDE_SEED_FLAG='hidden_seed_v1';
// THE SEED LEFT THE PUBLIC APP WITH NOTHING TO WATCH ON.
//
// It hid every built-in name, WATCH_PRESETS included, on the understanding that the
// admin's published list would unhide the chosen ones (fetchAdminSources). That
// unhiding never reaches the public web app: `reco` is deliberately empty when
// V1_PUBLIC, which is exactly the build everybody uses at theteknojunkie456.github.io.
// So the per-title picker was: no custom services, no recommended ones by policy,
// and all eight presets hidden by this. Measured on the live site on a clean phone
// profile: WATCH_PRESETS 8, hidden_sources 48, watchServices() 0. Every user who
// tapped Watch got an empty sheet, which is "they're trying to watch stuff, nothing
// is working" exactly.
//
// The presets are the official free services (Roku Channel, Pluto TV, VIZ's own
// channel). They are the floor, not clutter, so they stay visible. The long tail --
// paid services, regional ones, and the names AniList reports -- is what this was
// written to tidy away, and that still happens.
const HIDE_SEED_V2='hidden_seed_v2';
function seedHiddenDefaults(){
  try{
    // v2: take the presets back OUT of a list v1 already wrote. Without this, every
    // device that has ever opened the app stays broken, because the v1 flag means
    // the seed never runs again.
    if(localStorage.getItem(HIDE_SEED_V2)!=='1'){
      const presetKeys=WATCH_PRESETS.map(p=>srcKey(p.name));
      const cleaned=hiddenSrc().filter(k=>!presetKeys.includes(k));
      localStorage.setItem(HIDE_KEY,JSON.stringify(cleaned));
      localStorage.setItem(HIDE_SEED_V2,'1');
    }
    if(localStorage.getItem(HIDE_SEED_FLAG)==='1')return;
    const names=[];
    PAID_SERVICES.forEach(s=>names.push(s.name));
    REGIONAL_SERVICES.forEach(s=>names.push(s.name));
    // common names AniList reports as official streaming links (so those hide too)
    ['Crunchyroll','Netflix','Hulu','Disney+','Max','HBO Max','Amazon Prime Video','Prime Video','Apple TV','HIDIVE','Bilibili TV','Bilibili','iQ','iQIYI','WeTV','Youku','YouTube','Hoopla','Tubi','Tubi TV','Adult Swim','VRV','Funimation','Ani-One','Ani-One Asia','Muse Asia','Aniplus','Pluto TV','The Roku Channel','Roku','RetroCrush','Plex','Peacock','VIZ','Freevee','Amazon Freevee','Pokémon TV'].forEach(n=>names.push(n));
    const keys=[...new Set([...hiddenSrc(),...names.map(srcKey)])].filter(Boolean);
    localStorage.setItem(HIDE_KEY,JSON.stringify(keys));
    localStorage.setItem(HIDE_SEED_FLAG,'1');
  }catch{}
}
const CS_KEY='custom_services';
function customServices(){try{const v=JSON.parse(localStorage.getItem(CS_KEY)||'[]');return Array.isArray(v)?v.filter(s=>s&&s.name&&s.url&&!isRetiredSrc(s.url)):[];}catch{return[];}}
function writeCustomServices(list){try{localStorage.setItem(CS_KEY,JSON.stringify(list));}catch{}}
// tving.com → "Tving", www.u-next.jp → "U-next". Good enough that nobody has to
// think about it, and the field stays editable for the cases it gets wrong.
function serviceNameFromURL(url){
  try{
    const h=new URL(url.replace(/\{[^}]+\}/g,'x')).hostname.replace(/^www\./,'');
    const base=h.split('.')[0]||h;
    return base.charAt(0).toUpperCase()+base.slice(1);
  }catch{return '';}
}
function addCustomService(name,url){
  url=normSrc(String(url||'').trim());
  // Name is optional — derive it from the domain so pasting a URL is enough.
  name=String(name||'').trim()||serviceNameFromURL(url);
  if(!/^https?:\/\//i.test(url)){toast('That doesn’t look like a website address');return false;}
  if(!name){toast('Give the service a name');return false;}
  const list=customServices();
  if(list.some(s=>s.name.toLowerCase()===name.toLowerCase())){toast(`${name} is already on your list`);return false;}
  list.push({id:uid(),name,url});
  writeCustomServices(list);
  // A SITE YOU ADDED YOURSELF IS NEVER HIDDEN. The old built-in list was seeded
  // as hidden-by-default, by NAME, and that seed outlives the list itself -- so
  // adding "Crunchyroll" by hand put a row on your list that the sheet then
  // filtered straight back out, silently. Nothing in the app explained it and
  // nothing in it could be undone from the sheet, which is the same shape of bug
  // as the empty sheet: the app deciding against you without saying so.
  try{ if(isHiddenSrc(name))toggleHiddenSrc(name); }catch(e){}
  toast(`${name} added`);
  return true;
}
function removeCustomService(id){
  writeCustomServices(customServices().filter(s=>s.id!==id));
  // Drop the remembered pick too, or Watch keeps auto-opening a service that's gone.
  renderSource&&renderSource();
  toast('Removed');
}
// Turn a real search URL into a template, so nobody has to learn the tokens.
// Someone searches their own service for anything, copies the address bar, and
// pastes it — we find the query parameter and swap its value for {query}.
// Already-templated URLs pass through untouched.
const SEARCH_PARAMS=['q','query','keyword','keywords','search','searchword','searchWord','phrase','term','text','title','wd','kw','k','s'];
// Is this path segment something a title could never produce? A run of digits,
// or a long mixed-case token with no word breaks — an id, in other words. Said
// plainly rather than inline, because getting it wrong in either direction is
// expensive: miss one and the template hardcodes one show's name into every
// address; call a real slug opaque and a site that needed no setup suddenly
// does.
function looksOpaqueSeg(x){
  const t=String(x||'');
  if(/^\d{3,}$/.test(t))return true;                       // 118541
  if(t.length>=10&&/[a-z]/.test(t)&&/[A-Z]/.test(t)&&/\d/.test(t)&&!/[-_]/.test(t))return true;  // tsBNvEVjxHOc9c180Uofl1l8b0FjbExW
  if(t.length>=16&&/\d/.test(t)&&!/[-_]/.test(t))return true;
  return false;
}
function templatizeSearchURL(raw,show){
  if(SRC_TOKEN_RE.test(raw))return raw;             // already a template
  let u; try{u=new URL(raw);}catch{return raw;}
  for(const k of SEARCH_PARAMS){
    const v=u.searchParams.get(k);
    if(v!==null&&v!==''){u.searchParams.set(k,'__WLQ__');
      return u.toString().replace(/__WLQ__/g,'{query}');}
  }
  // Episodes in the QUERY rather than the path: /watch/some-show?ep=9. Nothing
  // handled this shape, so the whole address came back untouched and the setup
  // said it could not read it. The slug is whichever path segment is not
  // structural, and the id case below is checked first because it cannot
  // generalise at all.
  {
    const EPQ=['ep','episode','e','epi','episodio'];
    let epKey='';
    for(const k of EPQ){const v=u.searchParams.get(k); if(v!==null&&/^\d+$/.test(v)){epKey=k;break;}}
    if(epKey){
      const segs=u.pathname.split('/').filter(Boolean);
      const STRUCTURAL=/^(watch|anime|series|video|tv|show|title|play|stream|v|w)$/i;
      // An opaque numeric id in the path is the thing that cannot be derived from
      // a title, so a template built around it would send every show to this one.
      // Left alone here; quickSetup explains it rather than producing a link that
      // 404s on everything else.
      // An id is not always digits. miruro addresses a show as
      //   /watch/tsBNvEVjxHOc9c180Uofl1l8b0FjbExW/bleach-sennen-kessen-hen-kashin-tan?ep=2
      // and the numeric-only test did not see that first segment as an id, so it
      // templatized THAT as {slug} and left the real show name sitting in the
      // path as a literal. Every other show then built an address with Bleach's
      // name still in it: a guaranteed 404, on everything, forever.
      //
      // When a show's path carries something underivable, no amount of cleverness
      // reconstructs it from a title. The whole run of show segments becomes one
      // {slug}, which the per-show learning already fills in from a page that
      // actually loaded — so one visit teaches this show, and ?ep= gives every
      // episode of it for free.
      const firstShow=segs.findIndex(x=>!STRUCTURAL.test(x));
      const show=firstShow>=0?segs.slice(firstShow):[];
      const underivable=show.some(x=>looksOpaqueSeg(x));
      if(underivable&&show.length){
        const head=segs.slice(0,firstShow);
        u.pathname='/'+head.concat('{slug}').join('/');
        u.searchParams.set(epKey,'__WLEP__');
        return decodeURIComponent(u.toString()).replace(/__WLEP__/g,'{ep}');
      }
      const si=segs.findIndex(x=>!STRUCTURAL.test(x)&&!/^\d{3,}$/.test(x)&&/[a-z]/i.test(x));
      if(si>=0){
        segs[si]='{slug}';
        u.pathname='/'+segs.join('/');
        u.searchParams.set(epKey,'__WLEP__');
        return decodeURIComponent(u.toString()).replace(/__WLEP__/g,'{ep}');
      }
    }
  }
  // A SHOW'S OWN ID, SITTING INSIDE THE ADDRESS.
  //   https://anistream.one/watch/attack-on-titan-16498-episode-1
  // 16498 is Attack on Titan's AniList id, which this app stores for every show,
  // so the whole address is derivable: /watch/{slug}-{anilistid}-episode-{ep}.
  // Left as text it is worse than a failure -- it looks right on the show it was
  // copied from and sends every other show there. So the number is checked
  // against the shows in the list (or the one being pinned): if it is a
  // show's AniList or MAL id it becomes that token; if it belongs to nobody it
  // is the site's own id, which no template can derive, and the address is left
  // alone for the explanation that already exists for that case.
  {
    const segs=u.pathname.split('/').filter(Boolean), i=segs.length-1;
    const m=i>=0&&/^(.+?)-(\d{2,9})-(ep|episode|e)([-_]?)(\d+)$/i.exec(segs[i]);
    if(m){
      const num=m[2];
      let key=null;
      const owns=x=>x&&(String(x.aniId||'')===num?'anilistid':(String(x.malId||'')===num?'malid':null));
      key=owns(show);
      if(!key){ try{ for(const x of (typeof anime!=='undefined'?anime:[])){ key=owns(x); if(key)break; } }catch(e){} }
      if(key){
        segs[i]='{slug}-{'+key+'}-'+m[3]+m[4]+'{ep}';
        u.pathname='/'+segs.join('/');
        return decodeURIComponent(u.toString());
      }
    }
  }
  // /search/cowboy-bebop style — templatize the last path segment instead.
  // Episode-style paths: /watch/tomo-chan-is-a-girl/ep-7 → /watch/{slug}/ep-{ep}
  // The episode marker must carry an ep/episode/e prefix. That's what keeps
  // /watch/86/ep-3 safe: "86" is the TITLE, and a bare number is never read as
  // an episode. The segment before the marker becomes {slug} unless it's
  // structural ("watch", "anime"…), so numeric titles like 86 still template
  // correctly rather than being baked in and sending every show to that title.
  {
    const segs=u.pathname.split('/').filter(Boolean);
    const i=segs.length-1;
    const m=i>=0&&/^(ep|episode|e)[-_]?(\d+)$/i.exec(segs[i]);
    if(m){
      segs[i]=segs[i].replace(/\d+$/,'{ep}');
      const STRUCTURAL=/^(watch|anime|series|video|tv|show|title|play|stream|v|w)$/i;
      if(i-1>=0&&!STRUCTURAL.test(segs[i-1]))segs[i-1]='{slug}';
      u.pathname='/'+segs.join('/');
      return decodeURIComponent(u.toString());
    }
  }
  // Skip segments like Amazon's "ref=x" — those are tracking crumbs, not queries.
  const segs=u.pathname.split('/').filter(Boolean);
  if(segs.length>=2&&/search|browse|find/i.test(segs[segs.length-2])&&!/=/.test(segs[segs.length-1])){
    segs[segs.length-1]='{query}';u.pathname='/'+segs.join('/');
    return decodeURIComponent(u.toString());
  }
  return raw;
}
// Live hint: as they paste a URL, fill the name field for them if it's empty.
function csHintName(){
  const u=document.getElementById('srcCustom'),n=document.getElementById('csName');
  if(!u||!n||n.value.trim())return;
  n.value=serviceNameFromURL(u.value.trim())||'';
}
function addCustomServiceFromForm(){
  const n=document.getElementById('csName'),u=document.getElementById('srcCustom');
  if(!n||!u)return;
  const url=templatizeSearchURL(normSrc(u.value.trim()));
  if(addCustomService(n.value,url)){
    const s=customServices().find(x=>x.url===url); if(s)setSource(s.url);   // added AND selected — one tap
    n.value='';u.value='';renderSource();
  }
}
// Teach-by-example link learning. Paste a REAL working link for one show (say,
// One Piece ep 199) and it generalizes into a token template that adapts to
// every show. Taught links are remembered, so the pattern keeps improving.
// Output is only ever a LINK for the browser to open, never a scraper.
const SRC_EX_KEY='src_examples';
function srcExamples(){try{const v=JSON.parse(localStorage.getItem(SRC_EX_KEY)||'[]');return Array.isArray(v)?v.filter(e=>e&&e.url):[];}catch{return[];}}
function addSrcExample(url,note){
  url=normSrc(String(url||'').trim());
  if(!url||SRC_TOKEN_RE.test(url)||!/^https?:\/\//i.test(url))return;   // only concrete links, never a template
  const list=srcExamples().filter(e=>e.url!==url);
  list.unshift({url,note:String(note||'').slice(0,80)});
  try{localStorage.setItem(SRC_EX_KEY,JSON.stringify(list.slice(0,8)));}catch{}
}
function clearSrcExamples(){try{localStorage.removeItem(SRC_EX_KEY);}catch{}refreshSrcExNote();toast('Taught links cleared');}
function srcExNoteHTML(){const n=srcExamples().length;return n?`Learned from ${n} link${n>1?'s':''}, and adapting. <button type="button" onclick="clearSrcExamples()" style="background:none;border:0;color:var(--a2);text-decoration:underline;padding:0;font:inherit;cursor:pointer">reset</button>`:'';}
function refreshSrcExNote(){const n=document.getElementById('srcExNote');if(n)n.innerHTML=srcExNoteHTML();}

// ─── WHAT EACH SITE CALLS EACH SHOW ─────────────────────────────────────────
// The corrections learned from "Set the right one" are the most valuable thing
// in the app and the most tedious to rebuild, so they're kept in one place that
// can be synced and handed to someone else — rather than only on the list item.
//
// Keyed by SITE, because a slug is only true for the site it was learned on:
// one site may call it initial-d-first-stage where another says initial_d.
// Applying one site's names to a different site would break working links.
const SLUG_MAP_KEY='site_slugs';
// ─── WHICH SITES ACTUALLY FRAME ─────────────────────────────────────────────
// A site that refuses framing looks identical to one that's still loading, and
// cross-origin rules mean we can't ask. So the app stops guessing and starts
// remembering: per host, how often the escape hatch was actually needed, and how
// often a session ran long enough that it plainly worked. Two clear failures
// with nothing on the other side and that host skips the player, so nobody stares
// at a blank rectangle for eight seconds again. One good session clears it.
const FRAME_KEY='frame_ok';
function frameLog(){try{const v=JSON.parse(localStorage.getItem(FRAME_KEY)||'{}');return (v&&typeof v==='object')?v:{};}catch{return{};}}
function saveFrameLog(m){try{localStorage.setItem(FRAME_KEY,JSON.stringify(m));}catch{}}
function noteFrame(host,ok,sure){
  host=String(host||'').toLowerCase(); if(!host)return;
  const m=frameLog(), e=m[host]||{ok:0,bad:0};
  // `sure` is a CONFIRMED refusal: the frame loaded an error page and the host
  // answered a probe, so it's reachable and simply won't be embedded. That
  // doesn't flake the way a timeout does — miruro sits behind a Cloudflare
  // challenge that sets X-Frame-Options: SAMEORIGIN, and it will still be set
  // tomorrow. Counting it as decisive sends Watch straight out next time
  // instead of showing the same dead frame twice more.
  if(ok){e.ok++;e.bad=0;}else{e.bad=sure?Math.max(e.bad+1,2):e.bad+1;}
  m[host]=e; saveFrameLog(m);
}
// The ledger decides, silently, that a site can't be played inside the app. That
// is a good default and a bad thing to be stuck with: a site that was down for a
// day, or a run of bad luck, would keep opening in the browser forever with no
// way to see why or say otherwise. So it's visible, and one tap forgets it.
// The estimate steers a countdown and a notification, so it shouldn't be a
// number only the app can see. One line per source it's worked out, and one tap
// to throw the record away if a site changes how fast it is.
function subLagHTML(){
  const m=subLagLog();
  const hosts=Object.keys(m).filter(h=>subLagLearned(h));
  if(!hosts.length)return '';
  return `<div class="dt-label" style="margin-top:16px">How far behind each site runs</div>
    <p class="ai-desc">Measured from your own watching — how long after an episode airs in Japan that site has actually had it. Countdowns and episode alerts wait this long instead of firing on the broadcast.</p>
    <div class="src-picks">${hosts.map(h=>`<button class="src-chip" onclick="forgetSubLag('${escH(h)}')">${escH(h)} · ~${subLagMins(h)}m · forget</button>`).join('')}</div>`;
}
function forgetSubLag(host){
  const m=subLagLog(); delete m[String(host||'').toLowerCase()]; saveSubLagLog(m);
  toast(`${host} timing forgotten`);
  try{renderSource();}catch(e){}
}
function frameBlockedHTML(){
  const m=frameLog();
  const off=Object.keys(m).filter(h=>frameRefuses(h)&&!challengeHost(h));
  const known=CHALLENGE_HOSTS.filter(h=>Object.keys(m).indexOf(h)>=0||srcHost(streamSource())===h);
  if(!off.length&&!known.length)return '';
  return `<div class="dt-label" style="margin-top:16px">Opens in the browser</div>
    ${known.length?`<p class="ai-desc">${known.map(escH).join(', ')} run a bot check that has to load before the site does, and it refuses to run inside another page — so these always open in a tab. Nothing to fix; it isn't the app.</p>`:''}
    ${off.length?`<p class="ai-desc">These wouldn't play inside the app when tried, so Watch sends them straight out instead of showing you a blank screen. Tap one to give it another go.</p>
    <div class="src-picks">${off.map(h=>`<button class="src-chip" onclick="forgetFrameVerdict('${escH(h)}')">${escH(h)} · try again</button>`).join('')}</div>`:''}`;
}
// A permission you granted has to be visible somewhere you can take it back, or
// it is not a permission, it is a change you forgot you made.
function looseFramesHTML(){
  const hosts=Object.keys(looseFrames());
  if(!hosts.length)return '';
  return `<div class="dt-label" style="margin-top:16px">Allowed their own dialogs</div>
    <p class="ai-desc">These wouldn't play inside the protected frame, so you gave them a little more room. <b>None of them can open a browser tab</b> — nothing in the player leaves WatchList any more. Tap one to put it all the way back.</p>
    <div class="src-picks">${hosts.map(h=>`<button class="src-chip on" onclick="unLoosen('${jsq(h)}')">${escH(h)} · put back</button>`).join('')}</div>`;
}
function unLoosen(host){
  setLooseFrame(host,false);
  toast(`${host} is back inside the protected frame`);
  try{renderSource();}catch(e){}
}
function forgetFrameVerdict(host){
  const m=frameLog(); delete m[String(host||'').toLowerCase()]; saveFrameLog(m);
  toast(`${host} will be tried in the app again`);
  try{renderSource();}catch(e){}
}
// Hosts that sit behind a Cloudflare-style interstitial. Measured, not assumed:
// miruro answers 403 with cf-mitigated:challenge and x-frame-options:SAMEORIGIN.
// The header belongs to the challenge page rather than the site, but that is a
// distinction without a difference — the check has to run before the site loads,
// and it refuses to run in a frame, so the site can never appear in one.
//
// Knowing this up front matters: without it the app has to fail twice on your
// device before it learns, which is two dead rectangles per person per host, and
// it re-learns from scratch on every new device.
const CHALLENGE_HOSTS=['miruro.tv','miruro.online','miruro.to'];
function challengeHost(h){
  h=String(h||'').toLowerCase().replace(/^www\./,'');
  return CHALLENGE_HOSTS.some(x=>h===x||h.endsWith('.'+x));
}
// ─── WHEN A SITE REFUSES THE SANDBOX ────────────────────────────────────────
// The player frame is sandboxed, and two of the things that withholds are the
// reason it exists: a framed site cannot open pop-up tabs, and it cannot
// navigate the whole app away. That is what stops a streaming page from
// replacing WatchList with an ad.
//
// Some sites genuinely will not run inside it — their player opens its own
// window, or they use a modal the sandbox blocks. Dropping the sandbox for
// everyone to fix those is the wrong trade: it hands every site the ability to
// hijack the app, to solve a problem a handful of them have.
//
// So it is per-site, and you choose it. Granting a host more room gives it
// pop-ups and modals. It NEVER grants allow-top-navigation, whatever the site
// claims to need, because that one is the whole app.
const SANDBOX_BASE='allow-scripts allow-same-origin allow-forms allow-presentation allow-orientation-lock';
// NOTHING GETS TO LEAVE THE APP.
//
// `allow-popups` lets a framed site call window.open, and
// `allow-popups-to-escape-sandbox` lets what it opens land as an ordinary
// browser tab with none of these restrictions. That pair is the only way a page
// in the player can put you somewhere else, and it is why miruro.tv kept
// throwing up tabs: it had been given "more room" at some point, and its ads
// used the room. Both are gone. A site can still run its player, submit its
// forms and open its own dialogs; it cannot open a tab, and it has never been
// able to navigate away from the app (allow-top-navigation is not granted, and
// never has been).
//
// Sites that genuinely cannot play in a frame are not fixed by popups anyway —
// that is a refusal from their own headers, and the answer there is the "Open in
// your browser" button, which is you choosing to leave rather than an ad
// deciding for you.
const SANDBOX_LOOSE=SANDBOX_BASE+' allow-modals';
const LOOSE_KEY='loose_frames';
function looseFrames(){try{const v=JSON.parse(localStorage.getItem(LOOSE_KEY)||'{}');return (v&&typeof v==='object')?v:{};}catch(e){return{};}}
function isLooseFrame(host){return !!looseFrames()[String(host||'').toLowerCase()];}
function setLooseFrame(host,on){
  const h=String(host||'').toLowerCase(); if(!h)return;
  const m=looseFrames();
  if(on)m[h]=1; else delete m[h];
  try{localStorage.setItem(LOOSE_KEY,JSON.stringify(m));}catch(e){}
}
// The sandbox a given URL gets. Everything goes through here so the two frames
// can never drift apart.
function frameSandbox(url){
  let h=''; try{h=new URL(String(url||''),location.href).hostname.replace(/^www\./,'').toLowerCase();}catch(e){}
  return (h&&isLooseFrame(h))?SANDBOX_LOOSE:SANDBOX_BASE;
}
function applyFrameSandbox(el,url){
  try{el.setAttribute('sandbox',frameSandbox(url));}catch(e){}
}
// Offered in the player, because that is where you find out. It states the cost
// before it does anything: this site's ads get to open tabs. Top navigation is
// still withheld, so the worst it can do is open a tab you can close, not
// replace the app you are holding.
// Reload the page inside the player. A stalled embed, an ad that swallowed the
// video, a source that came back after a dropout — all of it used to mean closing
// the player and opening it again, which loses your place in the episode.
function pvReload(){
  const f=document.getElementById('pvFrame'); if(!f)return;
  let url=''; try{url=f.src||'';}catch(e){}
  if(!url){toast('Nothing loaded here yet');return;}
  try{applyFrameSandbox(f,url);}catch(e){}
  // Same URL assigned again does not always re-fetch, so it goes blank first.
  try{f.removeAttribute('src');}catch(e){}
  setTimeout(()=>{try{f.src=url;}catch(e){}},30);
  try{pvOfferFix();}catch(e){}          // re-arm the "wrong page?" grace period
  toast('Reloading\u2026',1400);
}
// Nothing in the player can open a tab any more, so the last line no longer has a
// permission to take back. What somebody staring at a blank frame actually needs
// is the way out, and that is a choice they make rather than one a site makes.
function pvLooseLine(){ return null; }
function pvAllowMore(){
  const f=document.getElementById('pvFrame'); if(!f)return;
  let url=''; try{url=f.src||'';}catch(e){}
  let host=''; try{host=new URL(url,location.href).hostname.replace(/^www\./,'').toLowerCase();}catch(e){}
  if(!host){toast('Nothing is loaded here yet');return;}
  if(isLooseFrame(host)){
    setLooseFrame(host,false);
    applyFrameSandbox(f,url); try{f.src=url;}catch(e){}
    toast(`${host} is back inside the protected frame`,3200);
    return;
  }
  askConfirm({
    danger:true,
    title:`Give ${host} more room?`,
    msg:`WatchList plays sites inside a protected frame. Some players need to open their own dialogs and won't start without them.\n\nThis allows that, and nothing else: ${host} still cannot open a browser tab and still cannot navigate away from your list. If the screen stays blank the site is refusing to be framed at all, and "Open in your browser" is the way through. Undo this in Sources.`,
    yes:'Give it more room',
    onYes:()=>{
      setLooseFrame(host,true);
      applyFrameSandbox(f,url); try{f.src=url;}catch(e){}
      toast(`${host} can show its own dialogs now. Undo it in Sources`,3600);
    },
  });
}
function frameRefuses(host){
  if(challengeHost(host))return true;
  const e=frameLog()[String(host||'').toLowerCase()];
  return !!(e&&!e.ok&&e.bad>=2);
}
// What the Action measured from this host's own headers: 'ok', 'blocked', or
// 'unknown' (it sits behind a bot challenge, so the headers we saw belong to the
// challenge page and say nothing about the site). Anything not measured is
// unknown too. Unknown means TRY IT — refusing to load a site on a guess is how
// a working source gets written off.
// Some sites will happily be framed and then refuse to PLAY once they notice the
// frame is sandboxed — aniwatch prints "Sandboxed our player is not allowed" into
// an otherwise working page. That is a third cause, and it was being reported as
// the second: "this site wants to verify you", with a Try again that can never
// work, because retrying changes nothing about the sandbox.
//
// It cannot be detected from here — the frame is cross-origin, which is the whole
// point — so the ones we know are named. Dropping the sandbox to satisfy them is
// not on the table: it is what keeps a player page from opening things over the
// app.
const SANDBOX_REFUSERS=['aniwatch.to','hianime.to','hianime.nz','hianime.sx','hianime.pe','hianimez.to'];
function refusesSandbox(host){
  const h=String(host||'').toLowerCase().replace(/^www\./,'');
  return SANDBOX_REFUSERS.some(d=>h===d||h.endsWith('.'+d));
}
function framesVerdict(host){
  try{
    if(refusesSandbox(host))return 'sandbox';
    const v=_frameVerdicts&&_frameVerdicts[String(host||'').toLowerCase()];
    return (v&&v.frames)||'unknown';
  }catch(e){return 'unknown';}
}
function srcHost(tpl){try{return new URL(String(tpl||'').replace(/\{[^}]+\}/g,'x')).hostname.replace(/^www\./,'').toLowerCase();}catch{return '';}}
function slugMap(){try{const v=JSON.parse(localStorage.getItem(SLUG_MAP_KEY)||'{}');return (v&&typeof v==='object')?v:{};}catch{return{};}}
function saveSlugMap(m){try{localStorage.setItem(SLUG_MAP_KEY,JSON.stringify(m));}catch{}}
function setLearnedSlug(a,slug,tpl){
  const host=srcHost(tpl||effectiveSource(a)); if(!host||!a||!a.aniId||!slug)return;
  const m=slugMap(); (m[host]=m[host]||{})[String(a.aniId)]=String(slug).slice(0,120); saveSlugMap(m);
}
// Works for shows that aren't even on their list yet — the name is a fact about
// the site, not about whether you happen to be tracking the show.
function learnedSlugFor(a){
  if(!a||!a.aniId)return '';
  const host=srcHost(effectiveSource(a)); if(!host)return '';
  return (slugMap()[host]||{})[String(a.aniId)]||'';
}
// A learned name is kept forever, keyed by site and show, and until now nothing
// anywhere could forget ONE of them. That is fine while a site is stable and
// wrong the moment it is not: aggregators retire an entry and mint a new one for
// the same show, and the address we learned keeps resolving — to a page saying
// the entry is gone. The app cannot see that. The frame is cross-origin, so
// "the page loaded" is the most WatchList will ever know about it.
//
// So the recovery has to be something the person can reach, because they are the
// only one who can see the screen. Forgetting the name sends the next Watch back
// through the site's own search instead of a dead address, which is exactly
// where someone browsing the site by hand would have ended up.
function forgetLearnedSlug(a,tpl){
  if(!a||!a.aniId)return false;
  const host=srcHost(tpl||effectiveSource(a)); if(!host)return false;
  const m=slugMap(), forSite=m[host];
  let had=!!(forSite&&forSite[String(a.aniId)]);
  if(forSite){delete forSite[String(a.aniId)]; if(!Object.keys(forSite).length)delete m[host]; saveSlugMap(m);}
  // The per-title copy is a second place the same fact lives. Clearing only the
  // map leaves the dead address on the item itself, and effectiveSource() reads
  // that one first — so Watch would go straight back to the page that is gone.
  if(a.srcSlug){delete a.srcSlug; had=true;}
  return had;
}
function pvForgetLink(){
  const a=anime.find(x=>x.id===pvReturnId); if(!a){toast('Nothing open');return;}
  const name=sourceName&&sourceName();
  forgetLearnedSlug(a);
  try{save();}catch(e){}
  try{document.getElementById('pvWrong').classList.remove('on');}catch(e){}
  toast('Forgotten. Searching '+(name||'the site')+' for it instead');
  try{pvSearchHere();}catch(e){}
}
// ─── SHARE YOUR SETUP ───────────────────────────────────────────────────────
// Getting a streaming site working is the hardest part of the app, and it only
// has to be solved once per site — so someone who has it working can hand the
// whole thing to a friend. Nothing is applied silently: it arrives as an offer,
// they see exactly what they're getting, and they choose.
function mySourcePack(){
  const tpl=streamSource()||'';
  const host=srcHost(tpl);
  // Only the names learned for THIS site travel with it — another site's slugs
  // would resolve to pages that don't exist.
  const slugs=host?(slugMap()[host]||{}):{};
  return {
    src:tpl,
    slugPref:(typeof slugPref==='function'&&slugPref())||'',
    services:customServices().map(s=>({name:s.name,url:s.url})),
    hidden:hiddenSrc(),
    examples:srcExamples(),      // the links you taught it — what it adapts from
    host,
    slugs,                       // aniId → what this site calls that show
  };
}
// Plain-language description of a pack — the same words for the sender's preview
// and the receiver's offer, so nobody has to decode a URL template.
function packSummary(p){
  const bits=[];
  if(p.src){let h=''; try{h=new URL(String(p.src).replace(/\{[^}]+\}/g,'x')).hostname.replace(/^www\./,'');}catch{}
    bits.push(h?`Watch opens <b>${escH(h)}</b>`:'their Watch setting');
    if(/\{ep\d?\}/i.test(p.src))bits.push('straight to the right episode');}
  if(p.services&&p.services.length)bits.push(`${p.services.length} site${p.services.length>1?'s':''} they added`);
  const nSlugs=p.slugs?Object.keys(p.slugs).length:0;
  if(nSlugs)bits.push(`<b>${nSlugs} show${nSlugs>1?'s':''}</b> they already fixed by hand`);
  if(p.examples&&p.examples.length)bits.push(`what it learned from ${p.examples.length} link${p.examples.length>1?'s':''}`);
  if(p.hidden&&p.hidden.length)bits.push(`${p.hidden.length} hidden from the list`);
  return bits.length?bits.join(' · '):'their source settings';
}
// One button, one link. The old flow needed an accepted friend and its own
// screen to pick them — three steps before anything was shared, and no help at
// all for handing your setup to someone who isn't in the app yet. A link works
// for anyone: text it, paste it in Discord. It carries how you watch, never
// anything from your list.
let _shareBusy=false;
async function shareMine(){
  if(_shareBusy)return;
  const pack=mySourcePack();
  if(!pack.src&&!pack.services.length){toast('Set your site first');return;}
  const btn=document.getElementById('shareMineBtn'), old=btn?btn.innerHTML:'';
  _shareBusy=true; if(btn){btn.disabled=true;btn.textContent='Making your link…';}
  try{
    const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({op:'src_pub',pack,from:{name:myFriendName()||'A friend'}})});
    const j=r.ok?await r.json():{};
    if(!j.ok||!j.code)throw new Error('no code');
    showShareLink(location.origin+location.pathname+'?setup='+j.code,pack);
  }catch(e){toast('Couldn’t make a link. Try again');}
  finally{_shareBusy=false; if(btn){btn.disabled=false;btn.innerHTML=old;}}
}
function showShareLink(link,pack){
  const box=document.getElementById('srcQuickOut');   // reuse the panel they're already looking at
  if(box){
    box.style.display='block';
    box.innerHTML=`<div class="src-quick-ok">
      <div class="src-quick-got">${icon('check')} Your setup link is ready.</div>
      <div class="src-quick-sub">Whoever opens it gets ${packSummary(pack)} — once they tap Accept.</div>
      <div class="src-quick-url">${escH(link)}</div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="parse-btn" style="flex:1" onclick="copyShareLink('${jsq(link)}')">Copy link</button>
        ${navigator.share?`<button class="parse-btn" style="flex:0 0 auto;width:auto;padding:0 16px" onclick="sendShareLink('${jsq(link)}')">Send…</button>`:''}
      </div>
    </div>`;
  }
  toast('Link ready. Send it to anyone');
}
function copyShareLink(link){
  try{navigator.clipboard.writeText(link).then(()=>toast('Link copied'),()=>toast('Copy it from the box above'));}
  catch(e){toast('Copy it from the box above');}
}
function sendShareLink(link){
  try{
    const p=navigator.share({title:'My WatchList setup',text:'Use my streaming setup in WatchList',url:link});
    if(p&&p.catch)p.catch(()=>{});   // cancelling the share sheet rejects; that is not a fault
  }catch(e){copyShareLink(link);}
}
// Opening ?setup=CODE fetches that published setup and offers it — the same
// Accept screen either way, so there's only one thing to understand.
async function consumeSetupParam(){
  let code=''; try{code=(new URL(location.href).searchParams.get('setup')||'').toUpperCase();}catch(e){}
  if(!code)return;
  try{const u=new URL(location.href);u.searchParams.delete('setup');history.replaceState(null,'',u.pathname+u.search+u.hash);}catch(e){}
  try{
    const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'src_get',code})});
    const j=r.ok?await r.json():{};
    if(!j.ok||!j.pack){toast('That setup link has expired');return;}
    srcPacksIn=[{id:'link:'+code,from:j.from||{name:'A friend'},pack:j.pack,at:j.at||Date.now()}];
    showSrcOffer();
  }catch(e){toast('Couldn’t open that link');}
}
setTimeout(()=>{try{consumeSetupParam();}catch(e){}},1200);

// ── incoming offers ──
let srcPacksIn=[];
async function pullSrcPacks(){
  const code=myFriendCode(); if(!code)return;
  try{
    const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'src_pull',code})});
    if(!r.ok)return;
    const j=await r.json();
    srcPacksIn=Array.isArray(j.packs)?j.packs:[];
    if(srcPacksIn.length)showSrcOffer();
  }catch(e){}
}
function showSrcOffer(){
  const e=srcPacksIn[0]; if(!e||appLocked)return;
  const box=document.getElementById('srcOfferBody'); if(!box)return;
  box.innerHTML=`<p class="ai-desc" style="margin-top:2px"><b>${escH((e.from&&e.from.name)||'A friend')}</b> shared how they watch.</p>
    <div class="shr-preview">${packSummary(e.pack||{})}</div>
    <p class="ai-desc" style="margin-top:12px">Accepting copies it to your app. You can change or undo it any time in <b>Sources</b>.</p>
    <div style="display:flex;gap:8px;margin-top:12px">
      <button class="parse-btn" style="flex:1" onclick="acceptSrcPack('${escH(e.id)}')">Accept</button>
      <button class="parse-btn" style="flex:0 0 auto;width:auto;padding:0 16px" onclick="dismissSrcPack('${escH(e.id)}')">No thanks</button>
    </div>`;
  openSheet('srcOfferSheet');
}
async function clearSrcPack(id){
  if(String(id||'').indexOf('link:')===0){srcPacksIn=srcPacksIn.filter(p=>p.id!==id);return;}
  try{await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'src_clear',code:myFriendCode(),sync:syncCode(),id})});}catch(e){}
  srcPacksIn=srcPacksIn.filter(p=>p.id!==id);
}
function dismissSrcPack(id){clearSrcPack(id);closeAll();}
async function acceptSrcPack(id){
  const e=srcPacksIn.find(p=>p.id===id); if(!e){closeAll();return;}
  const p=e.pack||{};
  // Merge, don't wipe: their sites get added alongside anything you already had.
  (p.services||[]).forEach(s=>{try{addCustomService(s.name,s.url);}catch(_){}});
  (p.hidden||[]).forEach(h=>{try{const cur=hiddenSrc();if(!cur.includes(h)){cur.push(h);localStorage.setItem(HIDE_KEY,JSON.stringify(cur));}}catch(_){}});
  if(p.slugPref){try{setSlugPref(p.slugPref);}catch(_){}}
  if(p.src){try{setSource(p.src);}catch(_){}}
  // The learned names land under the site they belong to, so they apply to shows
  // this person hasn't even added yet — and never to a different site.
  if(p.slugs&&p.host){try{
    const m=slugMap(); m[p.host]=Object.assign({},m[p.host]||{},p.slugs); saveSlugMap(m);
  }catch(_){}}
  if(Array.isArray(p.examples))p.examples.forEach(e=>{try{addSrcExample(e.url,e.note);}catch(_){}});
  try{refreshSrcExNote();}catch(_){}
  await clearSrcPack(id);
  closeAll();
  toast(`You’re set up like ${escH((e.from&&e.from.name)||'your friend')}`);
  try{renderSource();}catch(_){}
  // The setup works on its own; a key is only needed for the app to WRITE new
  // link patterns for them later. Offer it once, here, rather than letting them
  // hit the wall the first time they try it.
  if(!getKey())setTimeout(()=>{try{openSheet('keySheet');toast('Optional: add a free key and WatchList can learn new sites for you');}catch(_){}},900);
}
// ─── ONE-PASTE SETUP ────────────────────────────────────────────────────────
// The old path worked but only if you already understood it: open a fold, paste,
// then say WHICH show and episode the link was, then "learn the pattern", then
// check it, then Add site, then select it. Six moves and three bits of jargon.
// Everything after the paste is inferable from the link itself, so this asks for
// the paste and nothing else, says in plain words what it worked out, and offers
// one button. Same recognizer underneath — this is the front door, not a rewrite.
// Restore a link they pasted before going off to fetch a key. Losing it meant
// finding the episode page a second time — the exact loop that made this painful.
function restoreSrcDraft(){
  const inp=document.getElementById('srcQuickIn'); if(!inp||inp.value)return;
  let d=''; try{d=localStorage.getItem('src_draft')||'';}catch(e){}
  if(!d)return;
  inp.value=d;
  try{quickSetup();}catch(e){}
}
// Is this number an AniList (or MyAnimeList) id for the show named in the same
// address? Ask, and compare what comes back against the slug. A number that
// belongs to a database is a number this app can produce for every other title;
// a number that belongs to the site is not.
async function quickTryIdTemplate(url){
  let u; try{u=new URL(url);}catch(e){return '';}
  const segs=u.pathname.split('/').filter(Boolean);
  const idIdx=segs.findIndex(x=>/^\d{3,}$/.test(x));
  const slugIdx=segs.findIndex(x=>/[a-z]{3,}/i.test(x)&&!/^(watch|anime|series|video|tv|show|title|play|stream)$/i.test(x));
  if(idIdx<0||slugIdx<0)return '';
  const n=Number(segs[idIdx]);
  const norm=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]+/g,'');
  const want=norm(segs[slugIdx]);
  if(!want)return '';
  // ASKED SEPARATELY, DELIBERATELY. Putting both lookups in one aliased query
  // looks obviously right and is wrong: when the idMal half misses, AniList nulls
  // BOTH aliases — {"A":null,"M":null} with a 404 — so the half that would have
  // answered is destroyed by the half that could not. Two requests, and the
  // second only happens if the first misses.
  const ask=async(vars,sel)=>{
    try{
      const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},
        body:JSON.stringify({query:`query($v:Int){Media(${sel}:$v){id title{romaji english} synonyms}}`,variables:{v:vars}})});
      return ((await r.json()).data||{}).Media||null;   // a 404 body still carries usable JSON
    }catch(e){return null;}
  };
  const hit=m=>{
    if(!m)return false;
    // Filter AFTER normalising, not before. A Japanese or Russian synonym is a
    // perfectly non-empty string that strips to nothing once punctuation and
    // non-Latin characters are gone — and an empty name makes
    // want.startsWith('') true, so every id matched every slug. That is how a
    // deliberately wrong id still produced a template.
    const names=[(m.title||{}).romaji,(m.title||{}).english]
      .concat(m.synonyms||[]).map(norm).filter(x=>x.length>=4);
    if(!names.length)return false;
    // The slug is usually a title with the punctuation removed, so a prefix match
    // either way is the honest test — but only on enough characters to mean
    // something.
    const P=12;
    return names.some(x=>x===want||
      (want.length>=P&&x.length>=P&&(x.startsWith(want.slice(0,P))||want.startsWith(x.slice(0,P)))));
  };
  let token='';
  if(hit(await ask(n,'id')))token='{anilistid}';
  else if(hit(await ask(n,'idMal')))token='{malid}';
  if(!token)return '';
  segs[idIdx]=token; segs[slugIdx]='{slug}';
  u.pathname='/'+segs.join('/');
  // Whatever carries the episode in the query comes along too.
  let epKey='';
  for(const k of ['ep','episode','e','epi','episodio']){const v=u.searchParams.get(k); if(v!==null&&/^\d+$/.test(v)){epKey=k;break;}}
  if(epKey)u.searchParams.set(epKey,'__WLEP__');
  return decodeURIComponent(u.toString()).replace(/__WLEP__/g,'{ep}');
}
