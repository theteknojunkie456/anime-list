// Turning pixels off has to put the pictures back. A processed image is carrying a
// data: URL in src and the original in data-pxsrc, and anything not redrawn by
// the next render would otherwise stay blocky forever.
function pxRestore(){
  try{
    document.querySelectorAll('img[data-pxsrc]').forEach(img=>{
      const orig=img.getAttribute('data-pxsrc');
      if(orig)img.src=orig;
      img.removeAttribute('data-pxsrc');
      try{delete img.dataset.pxd;}catch(e){}
    });
    // The other kind: a stand-in canvas in front of a hidden picture.
    document.querySelectorAll('canvas[data-pxc="1"]').forEach(c=>{ try{c.remove();}catch(e){} });
    document.querySelectorAll('img[data-px-hidden="1"]').forEach(img=>{
      img.style.display=''; try{delete img.dataset.pxHidden;delete img.dataset.pxd;}catch(e){}
    });
  }catch(e){}
}
// Covers arrive rather than snap in. Deliberately opt-IN: an image only becomes
// transparent once this has marked it as still loading, so if any of this fails
// to run the default is a fully visible picture. Hiding artwork by default and
// relying on a listener to reveal it is the version of this that leaves people
// staring at blank cards.
//
// A cached cover is already `complete`, so it is marked shown immediately and
// never fades — which is most of them, most of the time. Only a genuinely slow
// one gets the 180ms.
function fadeArtIn(){
  try{
    const sel=PX_ART.map(c=>'img'+c+':not([data-fd])').join(',');
    document.querySelectorAll(sel).forEach(img=>{
      if(img.complete){img.setAttribute('data-fd','in');return;}
      img.setAttribute('data-fd','wait');
      const show=()=>{try{img.setAttribute('data-fd','in');}catch(e){}};
      img.addEventListener('load',show,{once:true});
      img.addEventListener('error',show,{once:true});   // a broken cover must not stay invisible
    });
  }catch(e){}
}
let _pxT=0;
function pixelateCovers(){
  // A COVER THAT HAS ALREADY BEEN PIXELATED SHOULD NEVER APPEAR SMOOTH AGAIN.
  //
  // Switching to Watching or Plan re-renders the grid, which means new <img>
  // elements for covers that were pixelated seconds ago. They then queued behind
  // a 120ms debounce and a twelve-at-a-time batch — so the shelf arrived smooth
  // and popped to pixels a beat later, every single time, for artwork that was
  // already sitting in the cache.
  //
  // The expensive part is the fetch and the canvas. Reusing a result that is
  // already in memory costs a string assignment, so it does not belong behind any
  // of that: every cache hit is applied now, synchronously, before anything is
  // scheduled. Only the genuinely new covers go through the batching below.
  try{
    if(retroMode()&&pxBlock()&&_pxCache.size){
      const n=pxBlock();
      document.querySelectorAll(PX_ART.map(c=>'img'+c+':not([data-pxd])').join(',')).forEach(img=>{
        const src=img.getAttribute('data-pxsrc')||img.getAttribute('src')||'';
        if(!src)return;
        const hit=_pxCache.get(src+'|'+n);
        if(!hit)return;
        img.dataset.pxd='1';
        img.setAttribute('data-pxsrc',src);
        img.src=hit;
      });
    }
  }catch(e){}
  clearTimeout(_pxT);
  _pxT=setTimeout(()=>{
    try{
      const n=pxBlock();
      if(!retroMode()||!n)return;
      const list=document.querySelectorAll(PX_ART.map(c=>'img'+c+':not([data-pxd])').join(','));
      let done=0;
      for(const img of list){
        if(done>=PX_MAX_PER_PASS)break;
        if(!img.getAttribute('src'))continue;
        pxOne(img,n); done++;
      }
      if(done>=PX_MAX_PER_PASS)pixelateCovers();          // more to do: next turn, not this frame
    }catch(e){}
  },120);
}
function titleBg(a){
  if(!a)return '';
  if(a.bgImage)return a.bgImage;
  if(!a.banner)return '';
  if(a.bannerFor&&a.aniId&&a.bannerFor!==a.aniId)return '';
  return a.banner;
}
// THE PORTRAIT FRAME WANTS THE PORTRAIT ART.
// titleBg() hands back the wide banner — a 4.75:1 strip. Cropped to a 4:5
// frame it shows about a sixth of its width, and whatever happens to be there
// is what you get. The cover is the key visual: one picture, composed by the
// people who made the show, for exactly this shape. A background the owner set
// themselves still outranks both.
function keyVisual(a){
  if(!a)return '';
  return a.bgImage||a.imgXL||a.img||'';
}
function titleAccent(a){if(!a)return'';return (a.bgImage?(a.bgAccent||a.aniColor):a.aniColor)||'';}
let _ambBase='';   // last adaptive color from what you're browsing
// The background glow (--amb) obeys a user setting: adaptive (follow content),
// theme (lock to accent), off, or a fixed color.
function glowMode(){try{const s=store();return (s&&s.getItem('glow_mode'))||'adaptive';}catch{return 'adaptive';}}
// The live accent, read once and remembered. getComputedStyle forces the engine
// to resolve style before it can answer, so calling it per scroll frame is a
// stall per frame — and this value only moves when a theme or accent is applied.
let _accNow='';
function accentNow(){
  if(_accNow)return _accNow;
  try{_accNow=(getComputedStyle(document.documentElement).getPropertyValue('--a')||'').trim();}catch(e){_accNow='';}
  return _accNow;
}
function forgetAccent(){_accNow='';}
// Keep `col`'s saturation and lightness; pull its HUE to within `limit` degrees
// of `ref`, the short way round the circle. The artwork still changes the light
// in the room; it no longer repaints the walls.
//
// Built on the _rgb2hsl/_hsl2hex pair that was already here for building a theme
// out of a picture. A first version of this declared its own copies of both,
// taking a hex string rather than three channels — same names, same scope, so
// the later declarations would have won and quietly handed the theme extractor
// a parsed-as-hex pixel value. Nothing would have thrown; the colours would just
// have been wrong.
function hueNear(col,ref,limit){
  try{
    const [ch,cs,cl]=_rgb2hsl.apply(null,hex2rgb(col));
    const [rh]=_rgb2hsl.apply(null,hex2rgb(ref));
    let d=((ch-rh+540)%360)-180;            // signed shortest way round
    if(Math.abs(d)>limit)d=limit*Math.sign(d);
    return _hsl2hex(((rh+d)%360+360)%360,cs,cl);
  }catch(e){return col;}
}
function applyAmbient(){
  const m=glowMode();let col;
  if(m==='off')col='transparent';
  else if(m==='theme')col=accentNow()||'transparent';
  else if(m==='adaptive'){
    const sampled=conditionAccent(_ambBase);
    const acc=accentNow();
    const ok=/^#[0-9a-fA-F]{6}$/.test(acc);
    // Was: mix(sampled, accent, 0.5), described as "never argues with the
    // theme". Measured, it argues plenty. Mixing complements in RGB walks
    // toward grey and comes out on a hue neither parent had — green artwork
    // under the red theme landed on yellow-green, 89 degrees off the accent,
    // which is the green wash under a red app that got reported. Averaging
    // channels is simply the wrong operation on colour.
    //
    // Hue is the part that reads as "what colour is this app". Clamp that to
    // the accent's neighbourhood and let the artwork keep moving saturation
    // and lightness, which is what actually feels like the art lighting the
    // room. Nothing is averaged, so nothing goes grey.
    col=sampled?(ok?hueNear(sampled,acc,34):sampled):(ok?acc:'transparent');
  }
  else col=m;   // a fixed hex color
  try{document.documentElement.style.setProperty('--amb',col||'transparent');}catch{}
  // Glow off means off: the violet wash goes with it, so a black theme is black.
  try{document.documentElement.style.setProperty('--uv',m==='off'?'transparent':'#7c5cff');}catch{}
}
function setAmbient(c){if(c===_ambBase)return;_ambBase=c;applyAmbient();}
function setGlow(m){
  try{const s=store();if(s)s.setItem('glow_mode',m);}catch{}
  applyAmbient();
  toast(m==='off'?'Glow off':m==='adaptive'?'Glow follows what you browse':m==='theme'?'Glow matches your theme':'Glow color set');
}
// Live glow-color update while the native color picker is OPEN. Applies + saves but does
// NOT rebuild the row — rebuilding removes the <input> and iOS closes the picker mid-pick.
function glowColorLive(m){
  try{const s=store();if(s)s.setItem('glow_mode',m);}catch(e){}
  applyAmbient();
  try{var sw=document.querySelector('.glow-cpick');if(sw)sw.style.background=m;}catch(e){}
}
const GLOW_SWATCHES=['#8b5cff','#3b9eff','#1fc2b0','#33c65a','#f5a623','#ff5f8f','#e0445c','#e8e8f0'];
// Artwork treatment. The app used to boost saturation and shade most of a
// picture by default, which is a house style imposed on somebody else's drawing —
// so Natural is the default and the old look is a choice, not the condition.
// Applied at parse time too: waiting for a render would flash the other treatment.
let heroAmb='',_ambRAF=0;
// Which band you are looking at drives the ambient colour. Finding it used to
// mean a querySelectorAll plus a getBoundingClientRect per band, on every scroll
// frame — a forced layout per frame, on the one interaction that has to stay at
// 60fps. The list is cached until the page is rebuilt, and the measuring runs a
// few times a second rather than sixty: the colour crossfades over a second
// anyway, so nobody can see the difference.
let _ambBands=null,_ambLast=0;
function forgetAmbBands(){_ambBands=null;}
function onPageScroll(){
  if(_ambRAF)return;
  _ambRAF=requestAnimationFrame(()=>{
    _ambRAF=0;const pg=document.getElementById('pageEl');if(!pg)return;
    try{document.documentElement.classList.toggle('pg-scrolled',pg.scrollTop>6);}catch(e){}
    if(pg.scrollTop<50){if(heroAmb)setAmbient(heroAmb);return;}
    const now=performance.now();
    if(now-_ambLast<220)return;
    _ambLast=now;
    if(!_ambBands)_ambBands=[...pg.querySelectorAll('.row-sec[data-amb]')].filter(s=>s.getAttribute('data-amb'));
    if(!_ambBands.length)return;
    const ptop=pg.getBoundingClientRect().top;let col='',best=-1e9;
    for(const s of _ambBands){const t=s.getBoundingClientRect().top-ptop;if(t<=130&&t>best){best=t;col=s.getAttribute('data-amb');}}
    if(col)setAmbient(col);
  });
}
// scoped CSS-var override string that tints a title's own detail/hero accents without touching global chrome
// The accent is the app's, not the artwork's. Deriving it per title meant a
// brown show made brown buttons and a brown progress bar sitting on blue sky —
// one screen never matched the next. Artwork still drives the ambient light
// behind the page; it no longer drives anything you press.
// THE SHOW'S OWN LIGHT.
// AniList sends coverImage.color — the dominant colour of the key art — and the
// app has stored it as aniColor since covers were added. This function used to
// be the thing that spent it and was emptied to a stub, so every hero has been
// lit the same grey since. It is the one piece of per-title art direction that
// costs nothing: the colour is already on the record.
// Validated, because a bad value here lands in a style attribute.
function accentVars(a){
  try{
    const c=a&&a.aniColor?String(a.aniColor).trim():'';
    if(!/^#[0-9a-f]{6}$/i.test(c))return '';
    return '--sc:'+c+';';
  }catch(e){ return ''; }
}
function query(){return document.getElementById('searchIn').value.toLowerCase().trim();}
// Searching your own list is the thing you do most, and it was a substring test
// against title+genre+notes. So "aot" found nothing. "shingeki" found nothing,
// even though it's the same show under the name half the internet uses. One
// dropped letter found nothing. Every one of those is a search for something you
// already know is in there — the worst kind of miss.
function srchInitials(s){return String(s||'').split(/[^a-z0-9]+/i).filter(Boolean).map(w=>w[0]).join('').toLowerCase();}
// Every letter present, in order: survives a typo, a dropped vowel, or a space
// someone didn't type. Only used as the last resort, and never for 1–2 letters,
// where it would match nearly everything.
function srchSubseq(hay,needle){
  let i=0;
  for(let j=0;j<hay.length&&i<needle.length;j++)if(hay[j]===needle[i])i++;
  return i===needle.length;
}
function searchScore(a,q){
  if(!q)return 1;
  const t=(a.title||'').toLowerCase();
  // The romaji/English/native names, and the title it had before a site renamed
  // it — all of them are things a person legitimately types.
  const alts=[a.titleEn,a.titleRo,a.titleNa,a.titleAlt].filter(Boolean).map(s=>String(s).toLowerCase());
  if(t===q)return 100;
  if(t.startsWith(q))return 90;
  if(t.includes(q))return 80;
  for(const s of alts){if(s===q)return 75;if(s.startsWith(q))return 70;if(s.includes(q))return 65;}
  const ini=srchInitials(a.title);
  if(ini===q)return 60;                       // "aot"
  if(q.length>=2&&ini.startsWith(q))return 55;
  for(const s of alts){const si=srchInitials(s);if(si===q)return 52;if(q.length>=2&&si.startsWith(q))return 50;}
  const fq=q.replace(/[^a-z0-9]/g,'');
  if(fq){
    const flat=t.replace(/[^a-z0-9]/g,'');
    if(flat.includes(fq))return 45;            // "onepiece", "attackontitan"
    for(const s of alts)if(s.replace(/[^a-z0-9]/g,'').includes(fq))return 40;
    if(fq.length>=3&&srchSubseq(flat,fq))return 30;
  }
  const meta=((a.genre||'')+' '+(a.notes||'')+' '+(a.studio||'')).toLowerCase();
  if(meta.includes(q))return 20;
  // WORD ORDER. Everything above tests the query as one run of characters, so
  // "attack titan" only survives as a subsequence and "titan attack" not at all —
  // even though both are obviously the same show. If every word lands somewhere
  // on this title, it counts; the score sits under the contiguous matches
  // because a looser match should never outrank an exact one.
  const words=q.split(/\s+/).filter(w=>w.length>1);
  if(words.length>1){
    const hay=[t].concat(alts).join(' ')+' '+meta;
    const flatHay=hay.replace(/[^a-z0-9]/g,'');
    if(words.every(w=>hay.includes(w)||flatHay.includes(w.replace(/[^a-z0-9]/g,''))))return 25;
  }
  return 0;
}
// WHAT YOU ACTUALLY TYPE. "finished romance" is a sentence about your own list,
// and it used to find nothing: the whole string was matched against one title at
// a time, so the two words could only ever both land on a show literally called
// that. These words are pulled out and applied as conditions, and whatever is
// left is the title search.
const SRCH_TERMS={
  finished:a=>a.status==='finished', done:a=>a.status==='finished',
  watching:a=>a.status==='watching', reading:a=>a.status==='watching',
  plan:a=>a.status==='plan', planned:a=>a.status==='plan',
  dropped:a=>a.status==='dropped',
  fav:a=>!!a.fav, favorite:a=>!!a.fav, favourite:a=>!!a.fav,
  airing:a=>{try{return !!airingInfo(a);}catch(e){return false;}},
  unwatched:a=>!(a.ep>0), started:a=>(a.ep||0)>0,
  rated:a=>(a.rating||0)>0, unrated:a=>!(a.rating||0),
  restar:a=>!!a.r10from5, converted:a=>!!a.r10from5,
  weak:a=>!!a.idWeak, mismatched:a=>!!a.idWeak,
};
// Said back in the sentence when a filter word matches nothing, so the answer
// names what was asked rather than quoting the word back.
const TERM_SAYS={
  restar:'still carried over from a star rating', converted:'still carried over from a star rating',
  weak:'doubtfully matched to the database', mismatched:'doubtfully matched to the database',
  rated:'rated', unrated:'unrated', fav:'a favourite', favorite:'a favourite', favourite:'a favourite',
  airing:'airing', unwatched:'unstarted', started:'started',
  watching:'in progress', reading:'in progress', plan:'planned', planned:'planned',
  dropped:'dropped', finished:'finished', done:'finished',
};
function parseQuery(q){
  const out={terms:[],text:'',words:[]};
  const keep=[];
  String(q||'').split(/\s+/).filter(Boolean).forEach(w=>{
    const fn=SRCH_TERMS[w];
    if(fn)out.words.push(w);
    if(fn)out.terms.push(fn); else keep.push(w);
  });
  out.text=keep.join(' ').trim();
  return out;
}
// A year on its own is a filter too — "2016" should not be hunting for a title
// with 2016 in the name.
function yearOf(a){
  const m=String(a&&a.notes||'').match(/\b(19|20)\d{2}\b/);
  return m?m[0]:'';
}

// Rebuilding the home list costs 40–90ms of main thread on a 108-title list
// (measured in Chrome; several times that on a phone) and it sits behind a
// full-screen player, so while something is playing it paints nothing anyone can
// see. Following along in-frame banks an episode mid-playback, which used to
// mean paying that cost for a hidden view during a video — exactly the sort of
// hitch the player is supposed to be free of. Mark it dirty, render on the way
// out. flushRender() is called when the player closes.
let _renderDirty=false,_detailDirty=false;
// Keyed on the overlay's own state, not the `watching` class on <html>: three
// paths set that class and only closePlayer() clears it, so a path that skipped
// closePlayer would strand it and renders would stop for good — invisibly,
// because that class otherwise only stands timers down. A stranded `.on` is a
// full-screen panel you can see, which is not a silent failure.
function _hidden(){
  try{const v=document.getElementById('playerView');return !!(v&&v.classList.contains('on'));}
  catch(e){return false;}
}
function flushRender(){
  if(_renderDirty){_renderDirty=false;render();}
  if(_detailDirty){_detailDirty=false;try{renderDetail();}catch(e){}}
}
// Seventy call sites ask for a render, and they cluster: a mutation saves and
// renders, the sync that save scheduled comes back and renders, a status change
// renders and then re-sorts. Each one rebuilt the whole page. They are collapsed
// into one rebuild per frame — the screen cannot show more than that anyway, and
// nothing here reads the DOM straight after asking, so no caller loses.
let _renderRAF=0;
function render(){
  if(_hidden()){_renderDirty=true;return;}
  if(_renderRAF)return;
  _renderRAF=requestAnimationFrame(()=>{_renderRAF=0;renderNow();});
}
// The escape hatch, for the few places that DO need the DOM to exist on the next
// line — measuring, focusing, scrolling to something just drawn.
function renderSync(){ if(_renderRAF){cancelAnimationFrame(_renderRAF);_renderRAF=0;} renderNow(); }
// ─── A RAIL RENDERS WHAT YOU CAN SEE ────────────────────────────────────────
// A row-scroll is horizontal and roughly four cards wide. Building an entire
// library into one costs the same as building it seventy-five times over — and
// with up to ten genre rows, a three-hundred-title list built 1,425 cards to
// show maybe forty of them. Measured at 4x CPU throttle that was 584ms of frozen
// UI per render, against 18ms for the browser to parse the same HTML: the cost
// was making the cards, not showing them.
//
// Each rail now renders a screenful and fills in as you scroll it. Nothing is
// removed from any row; you just stop paying for the part that is off screen.
const RAIL_FIRST=18, RAIL_STEP=18;
let _railRest=Object.create(null), _railN=0;
// `oneStatus` is the status this rail is entirely made of, when its heading
// already names it — the cards inside then drop their status tag. Favorites and
// the genre rails pass nothing, because theirs really do mix.
function railScroll(cells,oneStatus){
  const head=cells.slice(0,RAIL_FIRST).map(s=>posterCard(s.a,s.n)).join('');
  const tagless=oneStatus?` data-onestatus="${escH(oneStatus)}"`:'';
  if(cells.length<=RAIL_FIRST)return `<div class="row-scroll"${tagless}>${head}</div>`;
  const id='rail'+(++_railN);
  _railRest[id]={cells,at:RAIL_FIRST};
  return `<div class="row-scroll"${tagless} data-rail="${id}" onscroll="railMore(this)">${head}</div>`;
}
function railMore(el){
  const id=el&&el.getAttribute('data-rail'), st=id&&_railRest[id];
  if(!st)return;
  // A card is ~110px, so a screen ahead is enough warning to fill in unnoticed.
  if(el.scrollLeft+el.clientWidth < el.scrollWidth-500)return;
  const next=st.cells.slice(st.at,st.at+RAIL_STEP);
  if(!next.length){delete _railRest[id];el.removeAttribute('data-rail');return;}
  st.at+=next.length;
  el.insertAdjacentHTML('beforeend',next.map(s=>posterCard(s.a,s.n)).join(''));
  // the same passes a fresh render would have done for these cards
  try{fadeArtIn();}catch(e){}
  try{pixelateCovers();}catch(e){}
}
function renderNow(){
  if(_hidden()){_renderDirty=true;return;}
  // Each section renders independently so one thrower can't blank the whole app.
  const step=fn=>{try{fn();}catch(e){try{console.error('render',e);}catch{}}};
  step(renderKindSeg);step(renderFiltRow);step(renderSortRow);step(renderHome);
  forgetAmbBands();   // the bands just moved
  try{fadeArtIn();}catch(e){}
  try{pixelateCovers();}catch(e){}
  try{refreshPixels();}catch(e){}
}
function renderKindSeg(){
  const el=document.getElementById('kindSeg');if(!el)return;
  const opts=[['watch','play','Anime'],['read','book','Manga and comics']];
  el.innerHTML=opts.map(([k,ic,lbl])=>
    `<button class="kseg${(viewKind===k||(k==='watch'&&viewKind==='screen'))?' on':''}" onclick="setViewKind('${k}')" title="${lbl}" aria-label="${lbl}" aria-pressed="${viewKind===k||(k==='watch'&&viewKind==='screen')}">${icon(ic)}</button>`).join('');
}
// WATCHLIST IS AN ANIME APP FIRST (he said so, 2026-12-09). Movies and TV that are
// not anime are not a tab: they are a filter on the anime list, off unless you
// turn it on, so scrolling your list you never meet them by accident. The chip
// only exists once you have at least one such title.
function toggleScreenFilter(){
  viewKind=(viewKind==='screen')?'watch':'screen';filterStatus='all';
  render();document.getElementById('pageEl').scrollTo({top:0,behavior:_scrollBehavior()});
}
function setViewKind(k){
  if(k==='watch'&&viewKind==='screen')k='watch';
  if(viewKind===k)return;
  viewKind=k;filterStatus='all';
  const s=document.getElementById('searchIn');if(s)s.value='';
  render();document.getElementById('pageEl').scrollTo({top:0,behavior:_scrollBehavior()});
}
// ─── AIRING (AniList nextAiringEpisode, display-only) ───────────────────────
// The day something lands is the day you care about it most, and this used to go
// blank the instant the clock passed the air time — so a show released this
// morning read as having nothing due. Anything that aired earlier today keeps a
// label, and says it's out rather than counting down to a moment that's gone.
function airedToday(a){
  if(kindOf(a)!=='watch'||!a.airAt)return false;
  const ms=a.airAt*1000;
  if(ms>Date.now())return false;
  const d=new Date();d.setHours(0,0,0,0);
  return ms>=d.getTime();
}
// airAt is the Japanese broadcast slot, which is not the moment anything is
// watchable here — a simulcast is subtitled after the episode airs, usually
// inside the hour. Flipping straight to "out now" sent you to a source that
// genuinely didn't have it yet, so the first stretch past zero says so.
// An hour is the simulcast average and nothing's average. One source mirrors
// within minutes, another is reliably three hours behind, and the only source
// that matters is the one you actually open — so each host earns its own number
// the same way hosts already earn a framing verdict: from what happened.
//
// Two kinds of evidence, and they bracket the answer from opposite sides. An
// episode that PLAYED at +40m proves it existed by then — an upper bound, never
// a measurement, because you opened it when you opened it, not the moment it
// landed. An episode opened at +25m that never played is the other half: weak
// on its own, but a repeated one says the source isn't ready that early.
const SUBLAG_KEY='sub_lag';
const SUB_LAG_DEF=60, SUB_LAG_MIN=5, SUB_LAG_MAX=360;   // minutes
function subLagLog(){try{const v=JSON.parse(localStorage.getItem(SUBLAG_KEY)||'{}');return (v&&typeof v==='object')?v:{};}catch{return{};}}
function saveSubLagLog(m){try{localStorage.setItem(SUBLAG_KEY,JSON.stringify(m));}catch{}}
function noteSubLag(host,mins,ok){
  host=String(host||'').toLowerCase();
  if(!host||!(mins>0)||mins>SUB_LAG_MAX)return;
  const m=subLagLog(), e=m[host]||{hit:[],miss:[]};
  const arr=ok?(e.hit=e.hit||[]):(e.miss=e.miss||[]);
  arr.push(Math.round(mins));
  if(arr.length>12)arr.shift();          // a source that speeds up shouldn't be judged on last year
  m[host]=e; saveSubLagLog(m);
}
function subLagMins(host){
  const e=subLagLog()[String(host||'').toLowerCase()];
  if(!e)return SUB_LAG_DEF;
  const hit=(e.hit||[]).slice().sort((a,b)=>a-b), miss=(e.miss||[]).slice().sort((a,b)=>a-b);
  if(hit.length<3)return SUB_LAG_DEF;    // two lucky opens is a coincidence, not a pattern
  // A low percentile, not the median: every hit is an upper bound, so the middle
  // of them measures your viewing habits rather than the source. The earliest
  // the source has repeatedly been ready is the closest thing to the truth here.
  let est=hit[Math.floor(hit.length*0.2)];
  // A bail-out only tells us anything if it happened EARLIER than the source has
  // ever been proven to have something. Later than that and it contradicts a real
  // play, which means it was a wrong episode or a changed mind, not an absence —
  // guesswork must never outrank proof. Second-earliest, so one bad night is not
  // evidence on its own.
  const early=miss.filter(v=>v<hit[0]);
  if(early.length>=2)est=Math.max(est,early[1]+10);
  return Math.min(SUB_LAG_MAX,Math.max(SUB_LAG_MIN,est));
}
// Turn one watch session into evidence about its source's timing. Strictly the
// episode that just aired: any other one and the gap measures your backlog, not
// the source. Watching episode 3 of a finished show would otherwise teach the
// app that the site is four years slow.
function noteSubLagSession(id,ep,ok){
  try{
    const a=anime.find(x=>x.id===id);
    if(!a||kindOf(a)!=='watch'||!a.airAt||!ep||ep!==a.airEp)return;
    const mins=(Date.now()-a.airAt*1000)/60000;
    if(mins>0)noteSubLag(itemHost(a),mins,ok);
  }catch(e){}
}
function subLagLearned(host){const e=subLagLog()[String(host||'').toLowerCase()];return !!(e&&(e.hit||[]).length>=3);}
function itemHost(a){try{return a?srcHost(effectiveSource(a)||''):'';}catch(e){return '';}}
function subLagMs(a){return subLagMins(itemHost(a))*60000;}
function airStage(sec,lagMs){                 // 'wait' | 'sub' | 'out'
  if(!sec)return 'wait';
  const d=sec*1000-Date.now();
  if(d>0)return 'wait';
  return -d<(lagMs||SUB_LAG_DEF*60000)?'sub':'out';
}
function airingInfo(a){
  if(kindOf(a)!=='watch'||!a.airAt)return null;
  const ms=a.airAt*1000;
  if(ms<Date.now()){
    if(!airedToday(a))return null;   // properly in the past — refreshed by fetchCovers
    const t=new Date(ms).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
    const sub=airStage(a.airAt,subLagMs(a))==='sub';
    return{ep:a.airEp||0,soon:true,out:true,sub,day:'',time:t,date:'',when:sub?'Subs soon':'Out now'};
  }
  const d=new Date(ms);
  // Within a week → weekday + time ("Wed 4:00 PM"); further out → the actual date
  // ("Aug 6"), so a premiere months away doesn't read as this coming Wednesday.
  const soon=(ms-Date.now())<7*86400000;
  const day=d.toLocaleDateString([],{weekday:'short'}),time=d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
  const date=d.toLocaleDateString([],{month:'short',day:'numeric'});
  return{ep:a.airEp||0,soon,day,time,date,when:soon?`${day} ${time}`:date};
}
// What each count was last time, so only a number that MOVED reacts. The filter
// row is rebuilt on every render, so animating on insert would have every count
// flashing at you constantly — which is the same trap that made entrance
// animations re-run on every tap.
let _lastCounts={};
function renderFiltRow(){
  for(const x of anime)if(x&&x.epN===undefined)x.epN=x.ep||0;
  const items=anime.filter(a=>secOf(a)===viewKind);
  const counts={all:items.length,watching:0,plan:0,finished:0,dropped:0};
  items.forEach(a=>counts[a.status]!==undefined&&counts[a.status]++);

  const isRead=viewKind==='read';
  // just the everyday three so the row never scrolls; Finished/Dropped live in the sort menu
  const filts=[['all','All'],['watching',isRead?'Reading':'Watching'],['plan',isRead?'To Read':'Plan']];

  document.getElementById('filtRow').innerHTML=filts.map(([f,l])=>{
    const on=filterStatus===f;
    const cls=on?(f==='all'?'on':'on-'+f):'';
    const n=counts[f]||0;
    const moved=_lastCounts[f]!==undefined&&_lastCounts[f]!==n;
    _lastCounts[f]=n;
    return`<button class="fchip${cls?' '+cls:''}" onclick="setFilter('${f}')">${l}<span class="fn${moved?' bumped':''}">${n}</span></button>`;
  }).join('')

  // Sits with the Plan chip because that's the pile you stare at without choosing.
  ;   // "Decide" used to sit here, crowding the filter row it had nothing to do with — it lives under "Not sure what to watch?" now.
}
// Two different kinds of broken, and only one of them was being counted.
//
// A title with no aniId never matched anything — invisible to chapter counts,
// the calendar and alerts. But a title that DID match can still be wrong on
// screen: a lossy import strips apostrophes and case, so "The Ogre's Bride"
// is stored as "the ogre s bride" even though the record behind it is correct.
// Those read as broken to anyone looking at the list, and there were far more
// of them than unmatched ones.
//
// They're also the easy case: normalise both and they're identical, which is
// exactly what makes the fix safe to apply without asking. A title that differs
// by more than punctuation and case is a deliberate rename and is left alone.
const _tnorm=t=>String(t||'').toLowerCase().replace(/[^a-z0-9]/g,'');
// A title that differs from the show's own ONLY in capitalisation is not a
// rename — it is the same title, spelled the way the people who made it spell
// it. So it is adopted silently, rather than sitting in the "messy names" bar
// waiting for permission to fix a difference nobody would call a difference.
//
// Anything else — a real spelling variant, different punctuation, a different
// romanisation — still goes through Fix all, where you can see it first.
function adoptOfficialCase(){
  let n=0;
  anime.forEach(a=>{
    if(!a||!a.aniId)return;
    const c=a.titleEn||a.titleRo||'';
    if(!c||c===a.title)return;
    if(String(c).toLowerCase()!==String(a.title||'').toLowerCase())return;   // not just case
    a.title=c;n++;
  });
  return n;
}
function canonTitle(a){
  const c=a.titleEn||a.titleRo||'';
  if(!c||!a.aniId)return '';
  if(c===a.title)return '';
  if(a.srcTitle)return '';   // renamed on purpose: their label, not a mistake to correct
  // Case-only differences are handled silently by adoptOfficialCase, so they no
  // longer show up here as something needing a decision.
  if(String(c).toLowerCase()===String(a.title||'').toLowerCase())return '';
  return _tnorm(c)===_tnorm(a.title)?c:'';     // same title, better spelling
}
// `noLink` means "I know this isn't in the database, leave it alone". Plenty of
// things genuinely aren't on AniList — original work, small webtoons, live-action
// that only TVMaze carries — and without a way to say so the fix bar was a red
// banner that could never be cleared, re-querying the same titles over the
// network on every Fix all and offering only "Rename": change a correctly-named
// title to suit a database. The app's own rule about the problems row applies —
// a permanent warning makes a working app look broken.
function needsFix(kind){
  const items=anime.filter(a=>secOf(a)===kind);
  return {
    unmatched:items.filter(a=>!a.aniId&&!a.noLink),
    mistitled:items.filter(a=>canonTitle(a)),
  };
}
// Set by Home each time it draws: true while a backup banner is up.
let _nudgeUp=false;
function renderFixBar(){
  const bar=document.getElementById('fixBar'); if(!bar)return;
  // The swipe leaves transform:translateX(-110%) and opacity:0 on the element as
  // INLINE styles, and nothing cleared them. While dismissed that is invisible —
  // the class hides it anyway — but the moment the count changes and this bar is
  // shown again it becomes display:flex while still transparent and shifted off
  // to the left: a full-height strip of nothing, which is the blank gap. Clear
  // them on every render, so the element's appearance always follows its state.
  bar.style.transform='';bar.style.opacity='';bar.style.transition='';
  if(typeof _fixHidden==='undefined')_fixHidden=-1;
  const {unmatched,mistitled}=needsFix(viewKind);
  const n=unmatched.length+mistitled.length;
  if(!n){bar.className='fixbar';bar.innerHTML='';return;}
  // ONE BANNER ABOVE THE FIRST SHELF. While Home is showing a backup banner,
  // this waits its turn.
  if(_nudgeUp){bar.className='fixbar';bar.innerHTML='';return;}
  // Name both kinds — "6 unmatched" while a dozen titles look mangled reads as
  // the app miscounting.
  const bits=[];
  if(mistitled.length)bits.push(mistitled.length+' with messy names');
  if(unmatched.length)bits.push(unmatched.length+' not linked');
  // Dismissed for this run? Stay gone until something changes or the app reopens.
  if(_fixHidden===n){bar.className='fixbar';bar.innerHTML='';return;}
  bar.className='fixbar on';
  bar.innerHTML=`<span class="fixbar-i">${icon('refresh')}</span>`
    +`<span class="fixbar-t">${bits.join(' \u00b7 ')}</span>`
    +(unmatched.length?`<button class="fixbar-b ghost" onclick="deleteUnlinked()">Delete</button>`:'')
    +`<button class="fixbar-b" onclick="fixAll()">Fix all</button>`;
  armFixSwipe(bar,n);
}
// Swipe it away to the left. It follows your finger, fades as it goes, and snaps
// back if you change your mind — a banner that can only be satisfied and never
// dismissed is a banner you learn to ignore.
let _fixHidden=-1;
function armFixSwipe(bar,n){
  if(bar._swiped)return; bar._swiped=1;
  let x0=0,dx=0,live=false;
  const end=()=>{
    if(!live)return; live=false;
    bar.style.transition='transform .22s cubic-bezier(.32,.72,.28,1),opacity .22s';
    if(dx<-70){
      // Past the threshold: finish the motion it was already making, then go.
      bar.style.transform='translateX(-110%)';bar.style.opacity='0';
      _fixHidden=n;
      setTimeout(()=>{try{renderFixBar();}catch(e){}},210);
    }else{bar.style.transform='';bar.style.opacity='';}
    dx=0;
  };
  bar.addEventListener('touchstart',e=>{
    if(e.touches.length!==1)return;
    x0=e.touches[0].clientX;live=true;dx=0;bar.style.transition='none';
  },{passive:true});
  bar.addEventListener('touchmove',e=>{
    if(!live)return;
    dx=e.touches[0].clientX-x0;
    if(dx>0)dx=0;                                   // leftward only
    bar.style.transform='translateX('+dx+'px)';
    bar.style.opacity=String(Math.max(0,1+dx/220));
  },{passive:true});
  bar.addEventListener('touchend',end,{passive:true});
  bar.addEventListener('touchcancel',end,{passive:true});
}
// One tap, and the instant part really is instant: the messy names are fixed
// from data already on the device, with no network at all. Only the genuinely
// unlinked titles need a lookup, and they run after, so the list visibly
// improves straight away instead of after a round trip.
// Not everything the bar complains about is worth rescuing. A lossy import
// leaves rows that never matched anything and never will — junk with a title
// attached — and the only offer was "Fix all", which spends a database lookup on
// each one and then reports the same count back. Deleting them is the honest
// answer for that pile, so it is offered next to the fix rather than instead of
// it, and only for the ones that failed to link (a messy NAME is fixable; a row
// that matches nothing usually isn't a show).
function deleteUnlinked(){
  const {unmatched}=needsFix(viewKind);
  if(!unmatched.length){toast('Nothing to delete');return;}
  const shown=unmatched.slice(0,4).map(a=>a.title).filter(Boolean);
  const rest=unmatched.length-shown.length;
  askConfirm({
    danger:true,
    title:`Delete ${unmatched.length} unlinked ${unmatched.length===1?'title':'titles'}?`,
    msg:shown.join(', ')+(rest>0?`, and ${rest} more`:'')+'. These never matched a database entry. You can undo straight after.',
    yes:'Delete',
    onYes:()=>{
      const ids=new Set(unmatched.map(a=>a.id));
      const removed=anime.filter(a=>ids.has(a.id));
      // Tombstone each, or the next sync pulls them back from another device.
      removed.forEach(a=>{try{tombstone(a.id);}catch(e){}});
      anime=anime.filter(a=>!ids.has(a.id));
  try{setTimeout(()=>sweepImages(true),1200);}catch(e){}   // their artwork goes with them
      save();render();
      toast(`Deleted ${removed.length}`,7000,()=>{
        // Fresh ids on the way back: tombstones merge as a union across devices,
        // so a restored row keeping its old id would be deleted again on sync.
        removed.forEach(a=>anime.unshift({...a,id:uid(),upd:Date.now()}));
        save();render();toast('Brought back');
      });
    }
  });
}
async function fixAll(){
  const {unmatched,mistitled}=needsFix(viewKind);
  let renamed=0;
  mistitled.forEach(a=>{const c=canonTitle(a);if(c){a.title=c;a.upd=Date.now();renamed++;}});
  if(renamed){try{save();render();}catch(e){}toast(`Fixed ${renamed} name${renamed>1?'s':''}`);}
  if(!unmatched.length){if(!renamed)toast('Nothing to fix');return;}
  await retryUnmatched();
}
// ─── FIX TITLES THAT NEVER MATCHED ──────────────────────────────────────────
// "Still no match — try renaming them" named neither the titles nor what to
// rename them to, and the automatic rescue leans on an AI key that may be dead.
// This asks the database what it has and lets the answer be a tap.
// A lossy import doesn't just look wrong, it breaks searching outright: strip
// the apostrophe from "The Ogre's Bride" and you get an orphan "s" token, and
// AniList returns NOTHING for "the ogre s bride" while "the ogre's bride"
// finds it first try. Same for "tamon s b side" -> "tamon's b-side".
// So repair the obvious damage before deciding a title has no match.
// A trailing token of random-looking junk — "Yu Yu Hakusho Ghostfiles Mzvfd3".
// It arrives from whatever list someone imported, and the person who sent it does
// not know why it is there either, so the app has to cope rather than the sender.
//
// This only ever produces a CANDIDATE. Every variant here is checked against the
// database and the first one that actually matches wins, so a wrong guess costs
// nothing — which is what makes the heuristic safe to be loose. It has to be:
// real titles are full of things that look like junk. "86", "Mob Psycho 100" and
// "Season 2" end in digits, so a pure number is never stripped; only a token
// mixing letters AND digits, which is what an id looks like and what a word does
// not.
function junkTailStripped(raw){
  const parts=String(raw||'').trim().split(/\s+/);
  if(parts.length<2)return '';
  const last=parts[parts.length-1];
  if(last.length<4||last.length>24)return '';
  if(!/[a-z]/i.test(last)||!/\d/.test(last))return '';     // needs both to look like an id
  if(/^(s|season|ep|episode|part|vol|volume|cour)\d+$/i.test(last))return '';
  return parts.slice(0,-1).join(' ');
}
function titleRepairs(t){
  const raw=String(t||'').trim(); if(!raw)return [];
  // Same reason the dedupe needs them: AniList finds nothing for
  // "Ao Haru Ride (Blue Spring Ride)" but finds either half first try, which is
  // why an imported title like that sits unlinked with a placeholder cover.
  const out=[...titleAliases(raw)];
  const noTail=junkTailStripped(raw);
  if(noTail){ out.push(noTail); titleAliases(noTail).forEach(v=>out.push(v)); }
  // orphan possessive: "ogre s bride" -> "ogre's bride"
  const poss=raw.replace(/\b([A-Za-z]{2,})\s+s\b/g,"$1's");
  if(poss!==raw)out.push(poss);
  // stranded single letters: "b side" -> "b-side"
  const hy=poss.replace(/\b([A-Za-z])\s+([A-Za-z]{2,})\b/g,'$1-$2');
  if(hy!==poss&&hy!==raw)out.push(hy);
  // last resort: the distinctive words only, which fuzzy search handles well
  const STOP=/^(the|a|an|of|and|to|in|is|i|am|my|me|be|was|it|s)$/i;
  const key=raw.split(/\s+/).filter(w=>w.length>2&&!STOP.test(w)).slice(0,4).join(' ');
  if(key&&key.toLowerCase()!==raw.toLowerCase())out.push(key);
  return [...new Set(out)];
}
async function fixCandidates(a){
  const type=kindOf(a)==='read'?'MANGA':'ANIME';
  for(const t of titleRepairs(a.title)){
    let hits=[];
    try{hits=await aniSearch(t,type);}catch(e){}
    if(hits.length)return hits;
    await pause(350);
  }
  return [];
}
async function openFixSheet(){
  openSheet('fixSheet');
  const body=document.getElementById('fixBody'); if(!body)return;
  const stuck=anime.filter(a=>secOf(a)===viewKind&&!a.aniId&&!a.noLink);
  if(!stuck.length){body.innerHTML='<p class="ai-desc" style="padding:16px">Everything here is linked up.</p>';return;}
  body.innerHTML='<p class="ai-desc" style="padding:0 16px 4px">Tap the right one and it links up — cover, episodes, dates and alerts all follow.</p>'
    +stuck.map(a=>`<div class="fx-row" id="fx-${escH(a.id)}">
      <div class="fx-have">${escH(a.title||'(untitled)')}</div>
      <div class="fx-opts" id="fxo-${escH(a.id)}"><span class="fx-load">Looking…</span></div>
    </div>`).join('');
  // One at a time — AniList rate-limits hard, and a burst is how a whole batch
  // comes back empty and looks like "no match" all over again.
  for(const a of stuck){
    const box=document.getElementById('fxo-'+a.id); if(!box)continue;
    let hits=await fixCandidates(a);
    if(!hits.length){
      box.innerHTML='<span class="fx-none">Nothing found for this name</span>'
        +`<button class="fx-rename" onclick="fixRename('${escH(a.id)}')">Rename</button>`
        +`<button class="fx-rename" onclick="fixKeep('${escH(a.id)}')">Keep as is</button>`
        +`<button class="fx-del" onclick="fixDelete('${escH(a.id)}')">${icon('trash')} Delete</button>`;
      await pause(400); continue;
    }
    box.innerHTML=hits.slice(0,4).map(m=>{
      const t=(m.title.english||m.title.romaji||'?');
      const yr=(m.startDate&&m.startDate.year)||'';
      const img=m.coverImage&&m.coverImage.large;
      return `<button class="fx-opt" onclick="fixPick('${escH(a.id)}',${m.id})">`
        +(img?`<img src="${escH(img)}" alt="" loading="lazy">`:'<span class="fx-ph"></span>')
        +`<span class="fx-opt-t">${schEsc(t)}${yr?` <em>${yr}</em>`:''}</span></button>`;
    }).join('')+`<button class="fx-rename" onclick="fixRename('${escH(a.id)}')">None of these</button>`
      +`<button class="fx-rename" onclick="fixKeep('${escH(a.id)}')">Keep as is</button>`
      +`<button class="fx-del" onclick="fixDelete('${escH(a.id)}')">${icon('trash')} Delete</button>`;
    await pause(400);
  }
}
async function fixPick(id,aniId){
  const a=anime.find(x=>x.id===id); if(!a)return;
  a.aniId=aniId; delete a.noLink;
  // Clear the "already asked, don't ask again" flags so the normal enrichment
  // pass fills in cover, episodes, dates and canonical titles from the id.
  delete a.idTried;delete a.imgTried;delete a.detTried;delete a.bannerTried;delete a.scoreTried;delete a.nameFix;
  a.upd=Date.now();
  const row=document.getElementById('fx-'+id);
  if(row){row.classList.add('fx-done');row.innerHTML='<div class="fx-have">'+escH(a.title)+'</div><span class="fx-ok">Linked</span>';}
  try{save();}catch(e){}
  try{await fetchCovers();}catch(e){}
  try{save();render();}catch(e){}
  if(row)row.querySelector('.fx-have').textContent=a.title;
}
// Says: this one has no database entry and that's correct. It keeps its cover,
// its progress and everything else — it just stops being counted as broken, and
// stops costing a lookup on every retry. Renaming it or picking a match later
// undoes this on its own, because either is a fresh reason to look again.
function fixKeep(id){
  const a=anime.find(x=>x.id===id); if(!a)return;
  a.noLink=1; a.upd=Date.now();
  try{save();render();}catch(e){}
  const row=document.getElementById('fx-'+id);
  if(row){row.classList.add('fx-done');row.innerHTML='<div class="fx-have">'+escH(a.title)+'</div><span class="fx-ok">Kept</span>';}
  const {unmatched}=needsFix(kindOf(a));
  toast(unmatched.length?'Kept as is':'Kept — nothing left to fix');
}
function fixDelete(id){
  const a=anime.find(x=>x.id===id); if(!a)return;
  const title=a.title||'this one';
  askConfirm({danger:true,title:'Delete “'+title+'”?',msg:'It comes off your list on every device. This is not the same as Keep as is, which leaves it alone.',
    yes:'Delete',onYes:function(){
      const i=anime.findIndex(x=>x.id===id); if(i<0)return;
      anime.splice(i,1);
      tombstone(id);                 // or the next sync brings it back from another device
      try{save();render();}catch(e){}
      const row=document.getElementById('fx-'+id);
      if(row){row.classList.add('fx-done');row.innerHTML='<div class="fx-have">'+escH(title)+'</div><span class="fx-ok">Deleted</span>';}
      const {unmatched}=needsFix(kindOf(a));
      toast(unmatched.length?'Deleted':'Deleted — nothing left to fix');
    }});
}
function fixRename(id){
  const a=anime.find(x=>x.id===id); if(!a)return;
  closeAll();
  try{editItem(id);}catch(e){toast('Open it and change the title');}
}
// Retry the titles that never matched. They carry idTried/imgTried flags so the
// enrichment loop stops asking about them forever — a title AniList genuinely
// doesn't carry shouldn't cost a request every pass. Clearing those flags is
// what makes a retry a retry; then the normal loop runs, and fixUnmatchedTitles
// takes whatever's still stuck through spelling variants and one AI call.
let _reMatching=false;
async function retryUnmatched(){
  if(_reMatching){toast('Already looking');return;}
  const stuck=anime.filter(a=>secOf(a)===viewKind&&!a.aniId&&!a.noLink);
  if(!stuck.length){toast('Nothing to fix');return;}
  _reMatching=true;
  stuck.forEach(a=>{delete a.idTried;delete a.detTried;delete a.bannerTried;delete a.imgTried;delete a.scoreTried;a.nameFix=1;});
  try{save();}catch(e){}
  toast(`Looking up ${stuck.length}\u2026`);
  try{
    if(typeof fetchCovers==='function')await fetchCovers();
    if(typeof fixUnmatchedTitles==='function')await fixUnmatchedTitles();
  }catch(e){}
  _reMatching=false;
  const left=anime.filter(a=>secOf(a)===viewKind&&!a.aniId&&!a.noLink).length;
  const fixed=stuck.length-left;
  try{save();render();}catch(e){}
  if(left){
    // Don't dead-end on "try renaming them" — show them and let a tap do it.
    toast(fixed>0?`Matched ${fixed}, ${left} need a hand`:`${left} need a hand`);
    try{openFixSheet();}catch(e){}
  }else toast(`Matched all ${fixed}`);
}
// Two different ratings, so both say whose: 'Rating' is your own stars, 'Top
// rated' is AniList's community score, stored per title since the score work.
const SORT_MODES=[['recent','clock','Recent'],['az',null,'A–Z'],['rating','star','Your rating'],['score','trophy','Top rated'],['progress','play','Progress'],['duration','film','Shortest']];
// Favorites was a row on the home screen and nothing you could actually filter
// TO — the one list you curate by hand, with no way to see only it.
const MENU_FILTS=[['fav','heart','Favorites'],['rec','users','From friends'],['finished','check','Finished'],['dropped','x','Dropped']];
function renderSortRow(){
  try{renderFixBar();}catch(e){}
  const curSort=SORT_MODES.find(x=>x[0]===sortMode)||SORT_MODES[0];
  const activeFilt=MENU_FILTS.find(x=>x[0]===filterStatus);   // Finished/Dropped active?
  const btn=document.getElementById('sortBtn');
  if(btn){
    // when a menu-filter is active, the button shows THAT (so you can see it at a glance); else the sort
    btn.innerHTML=activeFilt?`${icon(activeFilt[1])}<span>${activeFilt[2]}</span>${icon('chevron-down')}`
      :`${curSort[1]?icon(curSort[1]):icon('sort')}<span>${curSort[2]}</span>${icon('chevron-down')}`;
    btn.classList.toggle('filt-on',!!activeFilt);
  }
  const menu=document.getElementById('sortMenu');
  if(menu){
    const items=anime.filter(a=>secOf(a)===viewKind); const cnt={finished:0,dropped:0};
    items.forEach(a=>{if(cnt[a.status]!==undefined)cnt[a.status]++;});
    cnt.fav=items.filter(a=>a.fav).length;
    // What the From Friends view will actually show — which includes things a
    // friend sent that are NOT on your list, so counting your own items undercounted
    // exactly the ones that still want a decision.
    try{cnt.rec=recsToMeRows(1).filter(r=>secOf(r.item||{})===viewKind).length;}
    catch(e){cnt.rec=items.filter(a=>Array.isArray(a.recFrom)&&a.recFrom.length).length;}
    const sortHTML=SORT_MODES.map(([m,ic,t])=>`<button class="sort-opt${sortMode===m?' on':''}" onclick="pickSort('${m}')">${ic?icon(ic):'<span class="ico"></span>'}<span>${t}</span>${sortMode===m?`<span class="chk">${icon('check')}</span>`:''}</button>`).join('');
    const filtHTML=MENU_FILTS.map(([f,ic,t])=>`<button class="sort-opt${filterStatus===f?' on':''}" onclick="pickFilt('${f}')">${icon(ic)}<span>${t}</span><span class="sort-cnt">${cnt[f]||0}</span>${filterStatus===f?`<span class="chk">${icon('check')}</span>`:''}</button>`).join('');
    menu.innerHTML=sortHTML+`<div class="sort-div"></div>`+filtHTML;
  }
}
function pickFilt(f){const menu=document.getElementById('sortMenu'),btn=document.getElementById('sortBtn');if(menu)menu.classList.remove('on');if(btn)btn.classList.remove('on');setFilter(f);}
function openSortMenu(e){
  if(e)e.stopPropagation();
  const menu=document.getElementById('sortMenu'),btn=document.getElementById('sortBtn');
  if(!menu||!btn)return;
  const open=menu.classList.toggle('on'); btn.classList.toggle('on',open);
  if(open)setTimeout(()=>{const close=(ev)=>{if(!menu.contains(ev.target)&&!btn.contains(ev.target)){menu.classList.remove('on');btn.classList.remove('on');document.removeEventListener('click',close);}};document.addEventListener('click',close);},0);
}
function pickSort(m){sortMode=m;const menu=document.getElementById('sortMenu'),btn=document.getElementById('sortBtn');if(menu)menu.classList.remove('on');if(btn)btn.classList.remove('on');render();}
function setFilter(f){filterStatus=f;renderFiltRow();renderSortRow();renderHome();document.getElementById('pageEl').scrollTo({top:0,behavior:_scrollBehavior()});}
// The rail folds away, which is the one thing in the reference that is a control
// rather than a decoration. Collapsed it leaves a slim tab holding the chevron,
// so there is always something to press to bring it back — a sidebar that can
// vanish with no way back is a trapdoor.
const RAIL_FOLD='wl_rail_folded';
function railFolded(){try{return localStorage.getItem(RAIL_FOLD)==='1';}catch(e){return false;}}
// THE WAY IT STARTS.
//
// A console makes starting up an event: the room goes dark, one light does
// something deliberate, the name of the thing resolves, and then it hands you
// over. That staging is what makes it feel like hardware waking rather than a
// page loading — and it is the staging that does it, not any particular logo, so
// this is WatchList's own and borrows nobody's.
//
// Runs before the lock screen and before the join gate, because the ceremony is
// the app saying hello, not the app letting you in. Roughly two and a half
// seconds, once per launch, and a touch anywhere cuts it short — the second time
// you see something like this you already want it gone, and an animation you
// cannot skip is a toll.
// THE SOUND OF IT STARTING.
//
// Synthesised rather than sampled: four oscillators, a noise burst and two
// filters, generated at runtime. That means no audio files to ship, no second
// request on boot, and a sound that is built to this sequence's timings rather
// than trimmed to fit them — each cue is scheduled against the same clock the
// CSS is using.
//
// A drone that rises under the dark, a filtered sweep as the beam releases, an
// impact when the flare blows out, and a two-note shimmer as the wordmark lands.
// Quiet: peak gain is 0.18, because an opening that makes somebody reach for the
// volume key has failed no matter how good it sounds.
const SFX_KEY='wl_boot_sfx';
function bootSfxOn(){try{return localStorage.getItem(SFX_KEY)!=='0';}catch(e){return true;}}
function setBootSfx(on){try{localStorage.setItem(SFX_KEY,on?'1':'0');}catch(e){}}
async function bootSound(){
  if(!bootSfxOn())return;
  let ctx;
  try{
    const AC=window.AudioContext||window.webkitAudioContext;
    if(!AC)return;
    ctx=new AC();
  }catch(e){return;}
  // resume() is asynchronous and the try/catch around it could never have caught
  // anything: a rejected promise is not a thrown exception. So the old pair of
  // lines did two wrong things at once. ctx.state is still 'suspended' on the
  // line after resume() is called — always, whatever the outcome — so the
  // context was closed immediately every time, which rejected the resume() that
  // was still in flight ("AudioContext closed before a pending resume() could
  // complete") with nothing attached to catch it. And because it returned right
  // after, the boot sound never played at all when the context started
  // suspended, which is the ordinary case: browsers start it suspended until a
  // user gesture, so the one path this code exists to rescue was the one it
  // guaranteed to fail. Wait for the answer before acting on it.
  if(ctx.state==='suspended'){
    try{ await ctx.resume(); }catch(e){}
    if(ctx.state==='suspended'){ await closeCtx(ctx); return; }
  }
  const t0=ctx.currentTime+0.02;
  const out=ctx.createGain();
  out.gain.value=0.2;
  out.connect(ctx.destination);
  // A little room on the end of everything. Dry synthesis is what made the first
  // version sound like a toy: real openings are recorded in a space, and the tail
  // is most of what makes a sound feel expensive rather than plastic.
  let tail=out;
  try{
    const cv=ctx.createConvolver(), len=Math.floor(ctx.sampleRate*2.2);
    const b=ctx.createBuffer(2,len,ctx.sampleRate);
    for(let c=0;c<2;c++){
      const d=b.getChannelData(c);
      for(let k=0;k<len;k++)d[k]=(Math.random()*2-1)*Math.pow(1-k/len,2.6);
    }
    cv.buffer=b;
    const wet=ctx.createGain(); wet.gain.value=0.3;
    cv.connect(wet).connect(ctx.destination);
    tail=ctx.createGain(); tail.gain.value=1; tail.connect(out); tail.connect(cv);
  }catch(e){}

  // 1. A low swell under the dark. Stacked sines on one note and its octave —
  //    no glide, because a rising pitch is the single most cartoonish thing a
  //    synthesiser can do and it was most of why the first attempt was funny.
  [36.7,73.4,110.0].forEach((f,i)=>{
    const o=ctx.createOscillator(), g=ctx.createGain();
    o.type='sine'; o.frequency.value=f;
    o.detune.value=(i-1)*4;                      // just enough width to not sound synthetic
    g.gain.setValueAtTime(0.0001,t0);
    g.gain.exponentialRampToValueAtTime(0.5/(i+1),t0+2.1);
    g.gain.exponentialRampToValueAtTime(0.0001,t0+3.4);
    o.connect(g).connect(tail); o.start(t0); o.stop(t0+3.5);
  });

  // 2. Air moving, instead of a riser. Filtered noise opening slowly: it reads as
  //    something approaching rather than something sliding up a scale.
  {
    const len=Math.floor(ctx.sampleRate*2.6);
    const b=ctx.createBuffer(1,len,ctx.sampleRate);
    const d=b.getChannelData(0);
    for(let k=0;k<len;k++)d[k]=(Math.random()*2-1);
    const n=ctx.createBufferSource(), g=ctx.createGain(), lp=ctx.createBiquadFilter();
    n.buffer=b; lp.type='lowpass';
    lp.frequency.setValueAtTime(180,t0);
    lp.frequency.exponentialRampToValueAtTime(2600,t0+2.25);
    g.gain.setValueAtTime(0.0001,t0+0.1);
    g.gain.exponentialRampToValueAtTime(0.16,t0+2.2);
    g.gain.exponentialRampToValueAtTime(0.0001,t0+2.9);
    n.connect(lp).connect(g).connect(tail); n.start(t0);
  }

  // 3. The impact. Deep, short, and left to decay into the room rather than
  //    clicking off — the tail is the whole point of it.
  {
    const o=ctx.createOscillator(), g=ctx.createGain();
    o.type='sine';
    o.frequency.setValueAtTime(90,t0+2.25);
    o.frequency.exponentialRampToValueAtTime(33,t0+2.9);
    g.gain.setValueAtTime(0.0001,t0+2.25);
    g.gain.exponentialRampToValueAtTime(1.0,t0+2.3);
    g.gain.exponentialRampToValueAtTime(0.0001,t0+3.4);
    o.connect(g).connect(tail); o.start(t0+2.25); o.stop(t0+3.5);
  }

  // 4. The chord the wordmark lands on. A major triad held and released slowly,
  //    not two bright notes struck one after the other — that was the doorbell.
  [220,277.18,329.63,440].forEach((f,i)=>{
    const o=ctx.createOscillator(), g=ctx.createGain(), lp=ctx.createBiquadFilter();
    o.type='sine'; o.frequency.value=f; o.detune.value=(i%2?5:-5);
    lp.type='lowpass'; lp.frequency.value=2400;
    const at=t0+2.42;
    g.gain.setValueAtTime(0.0001,at);
    g.gain.exponentialRampToValueAtTime(0.2/(1+i*0.35),at+0.55);   // slow in, no attack transient
    g.gain.exponentialRampToValueAtTime(0.0001,at+2.0);
    o.connect(lp).connect(g).connect(tail); o.start(at); o.stop(at+2.1);
  });

  try{setTimeout(()=>{closeCtx(ctx);},6000);}catch(e){}
}
