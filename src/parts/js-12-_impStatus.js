// Turn a messy pasted list into clean items. Understands section headers
// ("Watching:", "## Completed", "Plan to Watch (23)") that set the status for the
// lines under them; many separators (| , tab, " - ", " — ", " : "); episode and
// rating in assorted shapes; list markers and dividers; and de-dupes as it goes.
function _impStatus(w){
  w=(w||'').toLowerCase();
  if(/on[-\s]?hold|paused|hiatus/.test(w))return 'plan';
  if(/plan|to[-\s]?watch|to[-\s]?read|want\s+to|backlog|queue|wishlist|ptw/.test(w))return 'plan';
  if(/watching|currently|current|ongoing|in[-\s]?progress|reading|cw\b/.test(w))return 'watching';
  if(/finish|complet|\bdone\b|watched|\bread\b|\bcompleted\b/.test(w))return 'finished';
  if(/drop|quit|abandon/.test(w))return 'dropped';
  return '';
}
// A section header is a line that IS a status phrase — nothing else. Must match
// start-to-end, so "Bleach - dropped" (a title) is NOT mistaken for a header.
// Strips markdown/list markers and a trailing "(12)" count first.
const _HDR_RE=/^(?:currently\s+)?(?:watching|watched|completed?|finished|in\s+progress|plan(?:ned|ning)?(?:\s+to\s+(?:watch|read))?|to\s+(?:watch|read)|ptw|cw|dropped|on[-\s]?hold|paused|hiatus|reading|to\s+read|favou?rites?|watch\s*list|read\s*list)$/i;
function _impHeader(line){
  if(/\|/.test(line))return '';
  const h=line.replace(/^[#>*\-–—\s]+/,'').replace(/[*_~`]/g,'').replace(/\(\s*\d+\s*\)\s*$/,'').replace(/[:：\s]+$/,'').trim();
  if(!h||!_HDR_RE.test(h))return '';
  return _impStatus(h)||'';
}
function _impLine(line,ctx){
  line=line.replace(/^\s*(?:\d+[.)]\s+|[-*•·▪‣>]\s+)/,'').trim();   // strip list markers
  if(!line||/^[-=_*~#]{2,}\s*$/.test(line))return null;             // blank / divider
  let parts;
  if(/\|/.test(line))parts=line.split('|');
  else if(/\t/.test(line))parts=line.split('\t');
  else if(/\s[-–—:：]\s/.test(line))parts=line.split(/\s[-–—:：]\s/);
  else parts=[line];
  let title=parts[0].trim();
  // Shorthand tags in ()/[] at the end:
  //   w · wt · webtoon · manga · novel · ln → it's a comic → the Reading list
  //   m · movie · film · anime movie · ova  → keep it (a movie), just drop the tag
  //   g · game · ps2 · pc · xbox · switch   → not anime/manga → skip the line
  let isRead=false,skip=false;
  const mk=title.match(/[\(\[]\s*(wt|w|webtoon|toon|manga|novel|ln|light\s*novel|r|reading|m|movie|film|anime\s*movie|ova|g|game|ps[0-9]?|pc|xbox|switch)\s*[\)\]]\s*$/i);
  if(mk){const t=mk[1].toLowerCase().replace(/\s+/g,'');
    if(/^(wt|w|webtoon|toon|manga|novel|ln|lightnovel|r|reading)$/.test(t))isRead=true;
    else if(/^(g|game|ps[0-9]?|pc|xbox|switch)$/.test(t))skip=true;
    // movie tags fall through — kept, just stripped
    title=title.slice(0,mk.index).trim();
  }
  if(skip)return null;
  const attrs=parts.slice(1).join(' • '), hay=attrs||line;
  // status: attributes → inline (finished)/": done" on the title → section context.
  let status=_impStatus(attrs);
  if(!status){const pm=title.match(/[\(\[]\s*(plan\w*|watch\w*|current|ongoing|finish\w*|complet\w*|done|watched|drop\w*|quit|on[-\s]?hold|paused)\s*[\)\]]/i);
    if(pm)status=_impStatus(pm[1]);}
  if(!status){const tm=title.match(/[-–—:：|]\s*(done|watched|watching|finished|completed?|dropped|reading|plan\w*)\s*$/i);
    if(tm)status=_impStatus(tm[1]);}
  if(!status)status=ctx||'plan';
  // episode: "ep 5", "episode 5", "e5", "#5", "5/12"
  let ep=0,em=hay.match(/\b(?:ep(?:isode)?s?\.?\s*|e|#)\s*(\d{1,4})(?:\s*\/\s*\d+)?\b/i)||attrs.match(/\b(\d{1,4})\s*\/\s*\d+\b/);
  if(em)ep=parseInt(em[1],10)||0;
  // rating: "4/5", "★4", "8/10", "rated 4"
  let rating=0,rm=hay.match(/(?:★|rated?\s*)\s*(\d(?:\.\d)?)|(\d(?:\.\d)?)\s*(?:\/\s*5|★|stars?)/i);
  const _snap=v=>snapRate(v);
  if(rm)rating=_snap((parseFloat(rm[1]||rm[2])||0)*2);   // "4/5" and "★4" are out of five
  else{const r10=hay.match(/\b(\d{1,2}(?:\.\d)?)\s*\/\s*10\b/);if(r10)rating=_snap(parseFloat(r10[1]));}
  // Scrub leftover attributes the split didn't peel off — a trailing "(finished)",
  // "★5", "9/10", "ep 12", or ": done" — while leaving numbers that belong to the
  // title (86, Gundam 00, Mob Psycho 100) intact, since those carry no ep/rating cue.
  title=title
    .replace(/[\(\[]\s*(?:plan\w*|watch\w*|current|ongoing|finish\w*|complet\w*|done|watched|drop\w*|quit|on[-\s]?hold|paused|hiatus)\s*[\)\]]/ig,' ')
    .replace(/★+\s*\d(?:\.\d)?/g,' ')
    .replace(/(?:^|\s)\d{1,2}(?:\.\d)?\s*\/\s*(?:5|10)(?=\s|$)/g,' ')
    .replace(/(?:^|\s)(?:ep(?:isode)?s?\.?|e)\s*\d{1,4}(?:\s*\/\s*\d+)?(?=\s|$)/ig,' ')
    .replace(/[-–—:：|]\s*(?:done|watched|watching|finished|completed?|dropped|reading|plan\w*)\s*$/i,'')
    .replace(/\s{2,}/g,' ').replace(/\s*[|\-–—:：(\[]\s*$/,'').trim();
  if(!title||/^\d+$/.test(title)||title.length<2)return null;
  // Common list-title banners aren't shows.
  if(/^(?:my\s+)?(?:anime|manga)?\s*(?:watch\s*)?list$/i.test(title))return null;
  return {title:_titleCase(title),status,ep,rating,kind:isRead?'read':''};
}
// Tidy capitalization on messy input ("dr stone" → "Dr Stone") without wrecking
// stylised names: any word that already contains a capital is left alone (JoJo,
// Re:Zero, FMA), and minor words stay lowercase unless they lead.
const _MINOR=new Set(['of','the','in','on','to','a','an','and','or','no','ga','wa','ni','vs','de','wo']);
function _titleCase(s){
  let wi=0;
  return s.split(/(\s+)/).map(tok=>{
    if(/^\s+$/.test(tok)||!tok)return tok;
    const first=(wi++)===0;
    if(/[A-Z]/.test(tok))return tok;                 // already stylised → keep
    const lw=tok.toLowerCase();
    if(!first&&_MINOR.has(lw))return lw;
    return tok.charAt(0).toUpperCase()+tok.slice(1);
  }).join('');
}
// Optional AI booster over the regex import. The plain parser always works with
// no key; this just does better on the hard stuff a regex can't: typos ("Ninja
// Kamwey"→Ninja Kamui), lines with several titles mashed together, odd formats.
// It fills the SAME preview, which you still review before adding — so a wrong
// guess is caught, not committed.
async function aiCleanImport(){
  const box=document.getElementById('importPaste'); const raw=maybeDecodeList((box&&box.value||'').trim());
  if(!raw){toast('Paste a list first');return;}
  if(!getKey()){toast('Add an AI key below first');return;}
  const btn=document.getElementById('aiCleanBtn'); const was=btn?btn.innerHTML:'';
  if(btn){btn.disabled=true;btn.innerHTML=icon('loader')+' Cleaning up…';}
  // A long list used to be cut at 6000 characters and the rest silently dropped —
  // on a list of a couple of hundred titles that is most of it, and nothing said
  // so. Split on line boundaries and ask about each piece in turn.
  const chunks=[]; let cur='';
  for(const line of raw.split(/\r?\n/)){
    if(cur.length+line.length>4500){chunks.push(cur);cur='';}
    cur+=line+'\n';
  }
  if(cur.trim())chunks.push(cur);
  const ask=async (text,i)=>{
    if(btn&&chunks.length>1)btn.innerHTML=icon('loader')+` Cleaning up… ${i+1}/${chunks.length}`;
    // Progress and score are asked for too. The plain parser reads "ep 12" and
    // "★8" perfectly well, and the AI pass used to throw both away — so tidying
    // a list cost you exactly the detail that makes it yours.
    const prompt=`You are cleaning up a messy anime/manga watchlist for import. For EACH entry in the text below, output the correct official title. Fix typos and abbreviations.
Return ONLY a JSON array, no prose, each item: {"title": "Official Title", "status": "plan|watching|finished|dropped", "kind": "watch|read", "ep": 0, "rating": 0}.
Rules: kind is "read" for manga/manhwa/webtoons/light novels, else "watch". If a status isn't stated, use "plan". "ep" is the episode or chapter the person has reached, 0 if not stated. "rating" is their score out of 10, 0 if not stated — convert a /5 score by doubling it. Keep numbers that are part of a title (e.g. 86, Mob Psycho 100).
TEXT:
${text}`;
    const out=await callAI(prompt);
    const m=out.match(/\[[\s\S]*\]/); if(!m)throw 0;
    const arr=JSON.parse(m[0]);
    if(!Array.isArray(arr))throw 0;
    return arr;
  };
  try{
    let all=[];
    for(let i=0;i<chunks.length;i++) all=all.concat(await ask(chunks[i],i));
    if(!all.length)throw 0;
    const seen=new Set();
    importItems=all.map((x,i)=>{
      const title=String(x&&x.title||'').trim(); if(!title)return null;
      const key=normTitle(title); if(!key||seen.has(key))return null; seen.add(key);
      const status=/watch|current/i.test(x.status)?'watching':/finish|complet|done/i.test(x.status)?'finished':/drop/i.test(x.status)?'dropped':'plan';
      const ep=Math.max(0,parseInt(x.ep,10)||0);
      let rating=Math.max(0,Math.min(10,parseFloat(x.rating)||0));
      return {id:i,title,status,ep,rating,kind:/read/i.test(x.kind||'')?'read':'',selected:true};
    }).filter(Boolean);
    if(!importItems.length)throw 0;
    renderPreview();
    document.getElementById('importActions').style.display='flex';
    const withEp=importItems.filter(x=>x.ep||x.rating).length;
    toast(`AI sorted ${importItems.length}${withEp?`, kept progress on ${withEp}`:''}. Check them over`);
  }catch(e){
    toast('AI cleanup didn’t work. Added them as they were');
    parseImport();   // fall back to the reliable regex import
  }finally{ if(btn){btn.disabled=false;btn.innerHTML=was;} }
}
// ─── POPULAR SHELF (empty-state onboarding) ─────────────────────────────────
// A newbie with no list shouldn't hit a dead end. Pull what's genuinely popular
// from AniList (so it stays fresh on its own) and let them tap to add. Cached
// for the session so it doesn't refetch on every render.
let _popCache=null;
async function loadPopularShelf(){
  const box=document.getElementById('popularShelf'); if(!box)return;
  try{
    if(!_popCache){
      // Beginner shelf = entry points only, so a new user starts a series at the
      // beginning and watches in order. Pull a wider popular set and drop anything
      // that has a PREQUEL (i.e. a season/part comes before it): keeps Naruto, drops
      // Naruto Shippuden; keeps Attack on Titan, drops its later seasons; keeps Bleach,
      // drops Thousand-Year Blood War. Then take the first 14 that survive.
      const q=`query{Page(perPage:50){media(type:ANIME,sort:POPULARITY_DESC,isAdult:false){id title{romaji english} coverImage{large} episodes relations{edges{relationType node{id}}}}}}`;
      const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:q})});
      const d=await r.json();
      const all=(((d.data||{}).Page||{}).media||[]);
      const isEntryPoint=m=>!(((m.relations||{}).edges)||[]).some(e=>e&&e.relationType==='PREQUEL');
      _popCache=all.filter(isEntryPoint).slice(0,14);
    }
    if(!_popCache.length){box.innerHTML='';return;}
    box.innerHTML=_popCache.map(m=>{
      const t=(m.title.english||m.title.romaji||'').replace(/'/g,'&#39;');
      const img=safeImg((m.coverImage||{}).large||'');   // sanitized: lands in url('…') and a JS-string onclick arg
      const have=haveThis(_popHave||(_popHave=alreadyHave()),m);   // already on the list → show it checked, not tappable
      return `<button class="pop-card${have?' added':''}"${have?' disabled':''} onclick="addPopular(${m.id},'${jsq(t)}','${img}',${m.episodes||0},this)">
        <div class="pop-cover" style="background-image:url('${img}')"></div>
        <div class="pop-name">${escH(m.title.english||m.title.romaji||'')}</div></button>`;
    }).join('');
  }catch(e){
    // It used to go blank here, under a line that says "tap the ones you know".
    box.innerHTML=`<div class="pop-loading pop-failed">Suggestions did not load. <button class="inline-link" onclick="this.parentNode.innerHTML=icon('loader')+' Loading\u2026';loadPopularShelf()">Try again</button></div>`;
  }
}
// Beginner discovery shelf. A brand-new user (empty list at load) gets a "Popular
// right now" bar and can tap several titles straight in. The bar is gated on a
// load-time "new user" snapshot + a saved dismiss flag — NOT on the empty state —
// so a background cover-fetch re-render (which flips the home to populated) can't
// wipe it mid-add. It shows until the user dismisses it for good; after that the
// compass (For You) up top is everyone's ongoing way to find more.
let _hadItemsAtLoad=false;   // snapshot at boot: true = returning user (never show the beginner shelf)
function popDismissed(){try{return localStorage.getItem('pop_dismiss_'+LSKEY)==='1';}catch(e){return false;}}
function beginnerShelfActive(isRead){return !isRead && !_hadItemsAtLoad && !popDismissed();}
function dismissPopShelf(){try{localStorage.setItem('pop_dismiss_'+LSKEY,'1');}catch(e){}render();document.getElementById('pageEl').scrollTo({top:0,behavior:_scrollBehavior()});}
// WHAT A TAP MEANS. Every tap used to add to Plan, so the first list anybody
// built was a list of things they had never seen -- and the half of this that is
// actually theirs, the years of watching behind them, had to be typed in one by
// one. Nobody does that, so nobody's history ever got in.
//
// His ask, 2026-12-06: it should be "the foundation of their entire anime
// journey... the stuff they've already completed and the stuff they'll do in the
// future". That is two different taps, so this is the one control that says which
// -- and it starts on Seen it, because a list with your history in it is a list
// you recognise as yours, and a list of homework is not.
const POP_MODE_KEY='pop_mode';
function popMode(){try{return localStorage.getItem(POP_MODE_KEY)==='plan'?'plan':'finished';}catch(e){return 'finished';}}
function setPopMode(m){try{localStorage.setItem(POP_MODE_KEY,m==='plan'?'plan':'finished');}catch(e){}
  const w=document.getElementById('popMode'); if(w)w.querySelectorAll('.pop-seg').forEach(b=>b.classList.toggle('on',b.dataset.mode===popMode()));}
function beginnerShelfHTML(){
  const m=popMode();
  return `<div class="beg-shelf">
    <div class="dt-label" style="margin:2px 0 2px">${icon('trophy')} Start your list</div>
    <p class="ai-desc" style="margin-bottom:8px">Tap the ones you know. Your list is as much what you’ve already watched as what’s next — so start with the ones you’ve seen.</p>
    <div class="pop-mode" id="popMode">
      <button class="pop-seg${m==='finished'?' on':''}" data-mode="finished" onclick="setPopMode('finished')">${icon('check')} Seen it</button>
      <button class="pop-seg${m==='plan'?' on':''}" data-mode="plan" onclick="setPopMode('plan')">${icon('clock')} Want to watch</button>
    </div>
    <div class="pop-shelf" id="popularShelf"><div class="pop-loading">${icon('loader')} Loading…</div></div>
    <button class="beg-dismiss" onclick="dismissPopShelf()">${icon('check')} Done — hide this</button>
  </div>`;
}
function addPopular(aniId,title,img,eps,btn){
  const t=String(title||'').trim(); if(!t)return;
  if(anime.some(a=>a.aniId===aniId||normTitle(a.title)===normTitle(t))){toast(`“${t}” is already on your list`);return;}
  // Seen it means seen it: the whole run counted, and dated, so the year in
  // review and every total below it has something true to add up.
  const seen=popMode()==='finished'&&(eps||0)>0;
  anime.unshift({id:uid(),title:t,status:seen?'finished':'plan',kind:'watch',ep:seen?(eps||0):0,epTotal:eps||0,
    finAt:seen?Date.now():undefined,rating:0,fav:false,eps:'',time:'',genre:'',order:[],notes:'',img:img||'',aniId,upd:Date.now()});
  dedupeAnime();save();setTimeout(fetchCovers,300);
  // Mark the tapped card in place and keep the shelf up — no full render, so the grid
  // doesn't jump. If a background render does fire, loadPopularShelf re-marks added
  // titles from list membership, so the checks survive either way.
  if(btn&&btn.classList){btn.classList.add('added');btn.disabled=true;toast(seen?`“${t}” — all ${eps} watched`:`Added “${t}”`);return;}
  render();toast(seen?`“${t}” marked finished`:`Added “${t}” to Plan`);
}
function parseMessyList(raw){
  const out=[],seen=new Set();let ctx='plan';
  for(const rawLine of raw.split(/\r?\n/)){
    const line=rawLine.trim(); if(!line)continue;
    const hs=_impHeader(line); if(hs){ctx=hs;continue;}
    const it=_impLine(line,ctx); if(!it)continue;
    const key=normTitle(it.title); if(!key||seen.has(key))continue; seen.add(key);
    out.push({id:out.length,title:it.title,status:it.status,ep:it.ep,rating:it.rating,kind:it.kind||'',selected:true});
  }
  return out;
}
function renderPreview(){
  const existing=new Set(anime.map(a=>a.title.toLowerCase().trim()));
  const seg=(item,s,lbl)=>`<button class="pseg${item.status===s?' on-'+s:''}" onclick="event.stopPropagation();setImportStatus(${item.id},'${s}')">${lbl}</button>`;
  const bulk=importItems.length>1?`<div class="bulk-row"><span>Set all:</span>
    <button class="pseg" onclick="setAllImportStatus('plan')">${icon('clipboard')} Plan</button>
    <button class="pseg" onclick="setAllImportStatus('watching')">${icon('play')} Watch</button>
    <button class="pseg" onclick="setAllImportStatus('finished')">${icon('check')} Done</button></div>`:'';
  document.getElementById('previewList').innerHTML=bulk+importItems.map(item=>{
    const dup=existing.has(item.title.toLowerCase().trim());
    return`<div class="preview-item${item.selected&&!dup?' sel':''}" onclick="toggleImport(${item.id})">
      <div class="prev-check">${item.selected&&!dup?icon('check'):''}</div>
      <div class="prev-main">
        <div class="prev-name">${schEsc(item.title)}${item.ep?` <span style="color:var(--t3);font-size:calc(10px*var(--tx,1))">· ep ${schEsc(String(item.ep))}</span>`:''}${dup?' <span style="color:var(--t3);font-size:calc(10px*var(--tx,1))">(already added)</span>':''}</div>
        ${dup?'':`<div class="prev-seg">${seg(item,'plan',icon('clipboard')+' Plan')}${seg(item,'watching',icon('play')+' Watch')}${seg(item,'finished',icon('check')+' Done')}${seg(item,'dropped',icon('x')+' Drop')}</div>`}
      </div>
    </div>`;
  }).join('');
}
function setImportStatus(id,s){const it=importItems.find(x=>x.id===id);if(it){it.status=s;it.selected=true;renderPreview();}}
function setAllImportStatus(s){importItems.forEach(x=>x.status=s);renderPreview();toast(`All set to ${STATUS_META[s].label}`);}
function toggleImport(id){const item=importItems.find(x=>x.id===id);if(item)item.selected=!item.selected;renderPreview();}
function toggleAllImport(){const allOn=importItems.every(x=>x.selected);importItems.forEach(x=>x.selected=!allOn);renderPreview();}
// ─── IMPORT FROM AN ACCOUNT (AniList / MyAnimeList) ─────────────────────────
let accSrc='anilist';
function setAccSrc(s){accSrc=s;document.querySelectorAll('.acc-opt').forEach(b=>b.classList.toggle('on',b.dataset.acc===s));
  document.getElementById('accHint').innerHTML=s==='mal'
    ? 'Your MAL list must be <b>public</b> (Settings → list visibility). Both anime and manga come over.'
    : 'Your AniList list must be <b>public</b>. Both your watch and reading lists come over.';}
// AniList/MAL statuses → ours
function mapAniStatus(s){return {CURRENT:'watching',REPEATING:'watching',PLANNING:'plan',COMPLETED:'finished',DROPPED:'dropped',PAUSED:'plan'}[s]||'plan';}
function mapMalStatus(s){return {watching:'watching',reading:'watching',plan_to_watch:'plan',plan_to_read:'plan',completed:'finished',dropped:'dropped',on_hold:'plan'}[s]||'plan';}
// A fully-formed item from a list entry (richer than paste — carries aniId/cover/progress)
function accItem(o){
  return {id:uid(),title:o.title,status:o.status,kind:o.kind,ep:o.progress||0,rating:o.rating||0,fav:false,
    eps:o.eps||'',epTotal:o.epTotal||0,time:'',genre:(o.genres||[]).slice(0,3).join(', '),order:[],notes:'',
    img:o.img||'',aniId:o.aniId||0,malId:o.malId||0,aniColor:o.color||'',banner:o.banner||'',bannerTried:!!o.banner,upd:Date.now()};
}
// Every id a title can be known by — dedup collapses on ANY match, so the same
// show from AniList (english title + id) and MAL (romaji title + its own id) is
// caught even though the title strings differ. Falls back to normalized title.
// Lists carry the same show under different names, and the commonest shape by far
// is an alternate title in brackets: "Ao Haru Ride (Blue Spring Ride)" imported
// beside a plain "Ao Haru Ride" is two entries that share no key at all, because
// normTitle keeps every word. So a bracketed ALTERNATE TITLE also yields keys for
// the name without it and for the alternate on its own — match either and it is
// the same show.
//
// A bracket containing a DIGIT is left alone: "(1995)" and "(2017)", or
// "(Season 2)", are what tells two entries apart, and stripping those would merge
// genuinely different things — the one mistake that is not recoverable here.
function titleAliases(t){
  const raw=String(t||'').trim(); if(!raw)return [];
  const out=[raw];
  const m=raw.match(/^(.*?)[\(\[]([^)\]]{2,})[\)\]]\s*$/);
  if(m){
    const base=m[1].trim(), alt=m[2].trim();
    if(base && alt && !/\d/.test(alt)){ out.push(base); out.push(alt); }
  }
  return [...new Set(out)];
}
// Every name a title answers to, kept on the item so a later import in the other
// language collides with it instead of landing beside it. Capped, and never
// storing the displayed title twice.
function rememberNames(a,names){
  if(!a||!Array.isArray(names))return;
  const seen=new Set([normTitle(a.title)]);
  const out=Array.isArray(a.alt)?a.alt.slice():[];
  out.forEach(n=>seen.add(normTitle(n)));
  for(const n of names){
    const t=String(n||'').trim(); const nt=normTitle(t);
    if(!t||!nt||seen.has(nt))continue;
    seen.add(nt); out.push(t);
  }
  if(out.length)a.alt=out.slice(0,6);
}
function dupeKeys(a){
  const k=[]; const kind=kindOf(a);
  if(a.aniId)k.push('ani:'+a.aniId);
  if(a.malId)k.push('mal:'+a.malId+'|'+kind);
  // An item stores ONE title — english or romaji, whichever the source used. Two
  // lists that made opposite choices ("Dusk Maiden of Amnesia" / "Tasogare Otome
  // x Amnesia") therefore shared no key at all unless both happened to carry an
  // id, which is exactly the import that came back full of duplicates. `alt`
  // holds every name AniList gave us, so both spellings collide the way they
  // always should have.
  const names=[a.title,...(Array.isArray(a.alt)?a.alt:[])];
  names.forEach(n=>titleAliases(n).forEach(t=>{const nt=normTitle(t); if(nt)k.push('t:'+nt+'|'+kind);}));
  return k;
}
// Hard guarantee: the list never holds the same title twice, no matter how it got
// in (Notes paste, a friend's shared list, AniList sync, a recommendation, manual
// add). Collapse any duplicates by dupeKeys into ONE, keeping the richer copy
// (further-along status, higher ep/rating, any id/cover/notes). Returns # removed.
const _statusRank={finished:3,watching:2,plan:1,dropped:0};
function dedupeList(list){
  const seen=new Map(); const kept=[]; let removed=0;
  for(const a of (list||[])){
    const keys=dupeKeys(a); let hit=-1;
    for(const k of keys){ if(seen.has(k)){hit=seen.get(k);break;} }
    if(hit<0){ const i=kept.length; kept.push(a); keys.forEach(k=>seen.set(k,i)); continue; }
    const b=kept[hit];   // merge a into the kept copy b
    if(!b.aniId&&a.aniId)b.aniId=a.aniId;
    rememberNames(b,[a.title,...(Array.isArray(a.alt)?a.alt:[])]);
    if(!b.malId&&a.malId)b.malId=a.malId;
    if((a.ep||0)>(b.ep||0))b.ep=a.ep;
    if(!b.epTotal&&a.epTotal)b.epTotal=a.epTotal;
    if(!b.img&&a.img)b.img=a.img;
    if(!b.genre&&a.genre)b.genre=a.genre;
    if(!b.eps&&a.eps)b.eps=a.eps;
    if(!b.time&&a.time)b.time=a.time;
    if(!b.dur&&a.dur)b.dur=a.dur;
    if(a.notes&&!String(b.notes||'').includes(a.notes))b.notes=[b.notes,a.notes].filter(Boolean).join('\n');
    if((a.rating||0)>(b.rating||0))b.rating=a.rating;
    if(a.fav)b.fav=true;
    if((_statusRank[a.status]||0)>(_statusRank[b.status]||0))b.status=a.status;
    b.upd=Math.max(b.upd||0,a.upd||0);
    // Everything else the discarded copy knew and the kept one doesn't. The
    // merge above names the fields it cares about, which quietly threw away
    // every field added since it was written — noLink among them, so a title you
    // had marked "this really isn't in the database" came back counted as broken
    // the next time its duplicate was collapsed. Only genuinely absent keys are
    // filled, so nothing already decided is overwritten.
    for(const k in a){ if(b[k]===undefined&&a[k]!==undefined)b[k]=a[k]; }
    // A kept copy with no id inherits the "leave it alone" mark; one that HAS an
    // id is linked, and the mark would be a lie.
    if(a.noLink&&!b.aniId)b.noLink=1; else if(b.aniId)delete b.noLink;
    dupeKeys(b).forEach(k=>seen.set(k,hit));   // b may have just gained an id key
    removed++;
  }
  return {kept,removed};
}
function dedupeAnime(){const r=dedupeList(anime);if(r.removed)anime=r.kept;return r.removed;}
// Dedupe, and if anything collapsed, persist + repaint.
async function aniListEntries(user,type){
  const q=`query($n:String,$t:MediaType){MediaListCollection(userName:$n,type:$t){lists{entries{status progress score media{id idMal isAdult title{romaji english} episodes chapters genres coverImage{large color} bannerImage}}}}}`;
  const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query:q,variables:{n:user,t:type}})});
  if(!r.ok)throw new Error('AniList '+r.status);
  const j=await r.json();
  if(j.errors)throw new Error(j.errors[0].message||'not found');
  const lists=(j.data&&j.data.MediaListCollection&&j.data.MediaListCollection.lists)||[];
  const out=[],seen=new Set();
  for(const l of lists)for(const e of l.entries){
    const m=e.media; if(!m||seen.has(m.id))continue; seen.add(m.id);
    const total=type==='ANIME'?m.episodes:m.chapters;
    out.push({title:m.title.english||m.title.romaji,status:mapAniStatus(e.status),kind:type==='ANIME'?'watch':'read',
      progress:e.progress||0,rating:e.score?Math.round(e.score/2):0,epTotal:total||0,
      eps:total?`${total} ${type==='ANIME'?'eps':'chapters'}`:'',genres:m.genres,
      img:(m.coverImage&&m.coverImage.large)||'',color:(m.coverImage&&m.coverImage.color)||'',banner:m.bannerImage||'',aniId:m.id,malId:m.idMal||0,adult:isAdultMedia(m)});
  }
  return out;
}
async function malEntries(user,type){ // via Jikan (flaky but keyless)
  const out=[];
  for(let page=1;page<=8;page++){
    const url=`https://api.jikan.moe/v4/users/${encodeURIComponent(user)}/${type}list?page=${page}`;
    let j; try{const r=await fetch(url);if(r.status===429){await pause(1200);page--;continue;}if(!r.ok)break;j=await r.json();}catch{break;}
    const data=j.data||[]; if(!data.length)break;
    for(const e of data){
      const m=type==='anime'?e.anime:e.manga; if(!m)continue;
      const total=type==='anime'?m.episodes:m.chapters;
      out.push({title:m.title,status:mapMalStatus(e.status),kind:type==='anime'?'watch':'read',
        progress:(type==='anime'?e.watching_episodes:e.reading_chapters)||e.episodes_watched||e.chapters_read||0,
        rating:e.score?Math.round(e.score/2):0,epTotal:total||0,eps:total?`${total} ${type==='anime'?'eps':'chapters'}`:'',
        genres:(m.genres||[]).map(g=>g.name),img:m.images?.jpg?.large_image_url||m.images?.jpg?.image_url||'',aniId:0,
        malId:m.mal_id||0,adult:isAdultMedia({rating:m.rating,genres:m.genres,explicit_genres:m.explicit_genres})});
      if(out.length>=1000)return out;
    }
    if(data.length<300)break;
    await pause(500);
  }
  return out;
}
async function fetchAccountList(){
  const user=(document.getElementById('accUser').value||'').trim();
  if(!user){toast('Enter your username');return;}
  const btn=document.getElementById('accBtn');btn.classList.add('loading');btn.textContent='Fetching…';
  try{
    let watch,read;
    if(accSrc==='anilist'){ [watch,read]=await Promise.all([aniListEntries(user,'ANIME'),aniListEntries(user,'MANGA')]); }
    else { watch=await malEntries(user,'anime'); read=await malEntries(user,'manga'); }
    const all=[...watch,...read];
    if(!all.length){toast('No public list found for that username');btn.classList.remove('loading');btn.textContent='Fetch';return;}
    accImportItems=all;   // fully-formed, straight to confirm (no paste-style preview needed)
    doAccountImport();
  }catch(e){toast('Couldn\'t fetch — check the username, and that the list is public');}
  btn.classList.remove('loading');btn.textContent='Fetch';
}
let accImportItems=[];
function doAccountImport(){
  const have=new Set();anime.forEach(a=>dupeKeys(a).forEach(k=>have.add(k)));
  let adult=0,dupes=0;const fresh=[];
  for(const o of accImportItems){
    if(o.adult){adult++;continue;}                       // hentai / adult — never imported
    const keys=dupeKeys(o);
    if(keys.some(k=>have.has(k))){dupes++;continue;}      // already have it (matched by id OR title)
    keys.forEach(k=>have.add(k));fresh.push(o);           // register keys so intra-import dupes are caught too
  }
  fresh.forEach(o=>anime.unshift(accItem(o)));
  dedupeAnime();save();closeAll();render();
  toast(`Imported ${fresh.length}${dupes?` · ${dupes} already had`:''}${adult?` · ${adult} adult title${adult!==1?'s':''} blocked`:''}`);
  setTimeout(fetchCovers,600);
}
// ─── ANILIST TWO-WAY SYNC ────────────────────────────────────────────────────
// The app becomes the hub: connect an AniList account and progress flows both
// ways — mark an episode here and it lands on AniList; anything a site (or you)
// pushed to AniList flows back in. AniList's GraphQL allows browser calls and its
// OAuth implicit grant needs no server or secret, so this stays a pure static
// app. Matching is by media id (a.aniId); manual/live-action items (no aniId)
// simply don't sync.
const ANILIST_CLIENT_ID='';   // optional built-in default; a user can paste their own instead
const AL_SYNC_THROTTLE=30*60*1000;   // background re-sync at most every 30 min
function alClientId(){try{return(localStorage.getItem('al_client')||ANILIST_CLIENT_ID||'').trim();}catch{return ANILIST_CLIENT_ID;}}
function alToken(){try{return localStorage.getItem('al_token')||'';}catch{return'';}}
function alUser(){try{return localStorage.getItem('al_user')||'';}catch{return'';}}
function alConnected(){return !!alToken();}
function alLastSync(){try{return +localStorage.getItem('al_last')||0;}catch{return 0;}}
function toAniStatus(s){return {watching:'CURRENT',plan:'PLANNING',finished:'COMPLETED',dropped:'DROPPED'}[s]||'CURRENT';}
function alConfigured(){return !!alClientId();}

function alConnect(){
  if(!alConfigured()){toast('Add your AniList Client ID first');return;}
  location.href=`https://anilist.co/api/v2/oauth/authorize?client_id=${alClientId()}&response_type=token`;
}
function alSaveClient(){
  const v=(document.getElementById('alClientIn').value||'').trim();
  if(!/^\d+$/.test(v)){toast('The Client ID is just a number');return;}
  try{localStorage.setItem('al_client',v);}catch{}
  toast('Client ID saved. Now connect');renderAniList();
}
function alDisconnect(){
  try{['al_token','al_user','al_uid','al_exp','al_last'].forEach(k=>localStorage.removeItem(k));}catch{}
  toast('AniList disconnected');renderAniList();
}
// AniList redirects back with the token in the URL fragment — grab it, store it,
// scrub it from the address bar, and flag a first full sync. The sync itself waits
// for alBootSync so it never runs against a still-locked (ciphertext) list.
async function alCatchRedirect(){
  if(!location.hash||location.hash.indexOf('access_token=')<0)return false;
  const p=new URLSearchParams(location.hash.slice(1));
  const tok=p.get('access_token'); if(!tok)return false;
  try{
    localStorage.setItem('al_token',tok);
    if(p.get('expires_in'))localStorage.setItem('al_exp',String(Date.now()+(+p.get('expires_in'))*1000));
    localStorage.setItem('al_fresh','1');   // do a full first sync once the list is available
  }catch{}
  history.replaceState(null,'',location.pathname+location.search);
  try{await alFetchViewer();}catch{}
  return true;
}
// Sync once the real list is loaded (called at boot when unlocked, and after unlock).
async function alBootSync(){
  if(!alConnected())return;
  let fresh=false; try{fresh=localStorage.getItem('al_fresh')==='1';}catch{}
  try{
    if(fresh){
      const r=await alSync({importNew:true});
      if(r.failed){toast('Couldn’t reach AniList. Retrying');}
      else{try{localStorage.removeItem('al_fresh');}catch{}
        toast(`AniList synced · ${r.pulled} in, ${r.pushed} out${r.added?`, ${r.added} added`:''}`);}
    }else await alAutoSync();
  }catch{}
  renderAniList();
}
async function alGQL(query,variables){
  const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json','Authorization':'Bearer '+alToken()},body:JSON.stringify({query,variables:variables||{}})});
  if(r.status===401){alDisconnect();throw new Error('AniList session expired — reconnect');}
  const j=await r.json();
  if(j.errors&&j.errors.length)throw new Error(j.errors[0].message||'AniList error');
  return j.data;
}
async function alFetchViewer(){
  const d=await alGQL('query{Viewer{id name}}');
  try{localStorage.setItem('al_user',d.Viewer.name);localStorage.setItem('al_uid',String(d.Viewer.id));}catch{}
  return d.Viewer;
}
// The viewer's own list (authenticated, so private lists work too). Shaped like
// aniListEntries so accItem/reconcile can consume it.
async function alFetchList(type){
  const uid=+(localStorage.getItem('al_uid')||0); if(!uid)return[];
  const q=`query($u:Int,$t:MediaType){MediaListCollection(userId:$u,type:$t){lists{entries{status progress score media{id idMal isAdult title{romaji english} episodes chapters genres coverImage{large color} bannerImage}}}}}`;
  const d=await alGQL(q,{u:uid,t:type}); const out=[],seen=new Set();
  const lists=(d.MediaListCollection&&d.MediaListCollection.lists)||[];
  for(const l of lists)for(const e of l.entries){
    const m=e.media; if(!m||seen.has(m.id))continue; seen.add(m.id);
    if(isAdultMedia(m))continue;                            // never sync adult content in
    const total=type==='ANIME'?m.episodes:m.chapters;
    out.push({title:m.title.english||m.title.romaji,status:mapAniStatus(e.status),kind:type==='ANIME'?'watch':'read',
      progress:e.progress||0,rating:e.score?Math.round(e.score/2):0,epTotal:total||0,
      eps:total?`${total} ${type==='ANIME'?'eps':'chapters'}`:'',genres:m.genres,
      img:(m.coverImage&&m.coverImage.large)||'',color:(m.coverImage&&m.coverImage.color)||'',banner:m.bannerImage||'',aniId:m.id,malId:m.idMal||0});
  }
  return out;
}
// Push one item up (fire-and-forget, serialized + spaced to respect the rate limit).
let alQueue=Promise.resolve();
function alPushItem(a){
  if(!alConnected()||!a||!a.aniId)return;
  if(kindOf(a)!=='watch'&&kindOf(a)!=='read')return;
  const vars={mediaId:a.aniId,progress:a.ep||0,status:toAniStatus(a.status)};
  if(a.rating)vars.score=a.rating;     // both are 0–10 now
  alQueue=alQueue.then(async()=>{
    await alGQL('mutation($mediaId:Int,$progress:Int,$status:MediaListStatus,$score:Float){SaveMediaListEntry(mediaId:$mediaId,progress:$progress,status:$status,score:$score){id}}',vars);
    await pause(700);
  }).catch(()=>{});   // one failed push shouldn't break the chain or nag
}
// Pull the AniList list and reconcile every matched item by highest progress
// (never regress a count). Local-only items get created on AniList; remote-only
// items are imported only when asked (first connect / full sync), so a title you
// deleted here doesn't keep coming back on every background sync.
async function alSync(opts){
  if(!alConnected())return {pulled:0,pushed:0,added:0};
  opts=opts||{};
  let pulled=0,pushed=0,added=0,okTypes=0;
  const remote=new Map();
  for(const type of ['ANIME','MANGA']){
    let list; try{list=await alFetchList(type);okTypes++;}catch(e){if(!alConnected())throw e;continue;}
    for(const e of list)remote.set(e.aniId+'|'+e.kind,e);
  }
  // couldn't read the remote list at all → do nothing, rather than mistake an
  // empty map for "AniList has nothing" and push/overwrite the whole list.
  if(!okTypes)return {pulled:0,pushed:0,added:0,failed:true};
  for(const a of anime){
    if(!a.aniId||(kindOf(a)!=='watch'&&kindOf(a)!=='read'))continue;
    const key=a.aniId+'|'+kindOf(a), r=remote.get(key);
    if(!r){alPushItem(a);pushed++;continue;}   // local-only → create it on AniList
    remote.delete(key);
    const le=a.ep||0, re=r.progress||0;
    if(re>le){a.ep=r.epTotal?Math.min(re,r.epTotal):re;a.status=r.status;touch(a);pulled++;}
    else if(le>re){alPushItem(a);pushed++;}
    // equal → assume already in sync (avoids status ping-pong)
  }
  if(opts.importNew){for(const r of remote.values()){anime.unshift(accItem(r));added++;}}
  if(pulled||added){dedupeAnime();save();render();}
  try{localStorage.setItem('al_last',String(Date.now()));}catch{}
  return {pulled,pushed,added};
}
// Background sync on app open, throttled — keeps things fresh without hammering.
async function alAutoSync(){
  if(!alConnected())return;
  if(Date.now()-alLastSync()<AL_SYNC_THROTTLE)return;
  try{await alSync();}catch{}
}
async function alSyncNow(){
  const btn=document.getElementById('alSyncBtn'); if(btn){btn.classList.add('loading');btn.textContent='Syncing…';}
  try{const r=await alSync({importNew:true});
    toast(r.failed?'Couldn’t reach AniList — try again':`Synced · ${r.pulled} in, ${r.pushed} out${r.added?`, ${r.added} added`:''}`);}
  catch(e){toast(e.message||'Sync failed');}
  renderAniList();
}
function relTime(t){if(!t)return'never';const s=Math.floor((Date.now()-t)/1000);if(s<60)return'just now';const m=Math.floor(s/60);if(m<60)return m+'m ago';const h=Math.floor(m/60);if(h<24)return h+'h ago';return Math.floor(h/24)+'d ago';}
function renderAniList(){
  const box=document.getElementById('anilistBody'); if(!box)return;
  if(!alConfigured()){
    box.innerHTML=`
      <p class="ai-desc">Sync your progress with <b>AniList</b> so it's the same everywhere — mark an episode here and it lands on AniList; anything a site linked to AniList updates flows back in.</p>
      <div class="al-steps">
        <div class="al-step"><span class="al-num">1</span> Open <b>anilist.co → Settings → Developer → Create New Client</b></div>
        <div class="al-step"><span class="al-num">2</span> Set <b>Redirect URL</b> to <code>${location.origin+location.pathname}</code></div>
        <div class="al-step"><span class="al-num">3</span> Paste the <b>Client ID</b> it gives you below</div>
      </div>
      <input class="ai-prompt-in" id="alClientIn" placeholder="Client ID (a number)" inputmode="numeric" autocomplete="off" style="margin-top:8px">
      <button class="parse-btn" onclick="alSaveClient()">Save Client ID</button>
      <p class="ai-desc" style="margin-top:12px;font-size:calc(12px*var(--tx,1))">One-time setup. The Client ID isn't a secret; it only tells AniList which app is asking.</p>`;
    return;
  }
  const syncable=anime.filter(a=>a.aniId&&(kindOf(a)==='watch'||kindOf(a)==='read')).length;
  if(!alConnected()){
    box.innerHTML=`
      <p class="ai-desc">Connect your AniList account and your progress stays in sync <b>everywhere</b>: mark an episode here and it lands on AniList; anything you (or a site linked to AniList) update flows back in. Your list becomes one shared number per show.</p>
      <button class="parse-btn" onclick="alConnect()">${icon('refresh')} Connect AniList</button>
      <p class="ai-desc" style="margin-top:12px;font-size:calc(12px*var(--tx,1))">${syncable} of your titles have an AniList match and will sync. Manual or live-action entries won’t.</p>`;
    return;
  }
  box.innerHTML=`
    <div class="al-acct">${icon('check')}<div><div class="al-name">${schEsc(alUser())}</div><div class="al-sub">Connected · last synced ${relTime(alLastSync())}</div></div></div>
    <p class="ai-desc">Marking episodes, changing status or rating here pushes to AniList automatically. Pull the latest anytime:</p>
    <button class="parse-btn" id="alSyncBtn" onclick="alSyncNow()">${icon('refresh')} Sync now</button>
    <button class="src-opt" style="margin-top:8px" onclick="alDisconnect()"><div class="src-name" style="color:var(--t2)">Disconnect AniList</div><div class="src-sub">Stops syncing. Your list stays here untouched.</div></button>
    <p class="ai-desc" style="margin-top:12px;font-size:calc(12px*var(--tx,1))">${syncable} titles sync (matched by AniList id). Progress reconciles to the higher count, so nothing goes backwards.</p>`;
}

// ─── WATCH PARTY ─────────────────────────────────────────────────────────────
// A short room code lets friends watch together: shared presence, a live chat,
// the host's current episode, and a synchronized "3·2·1 play" cue. Playback isn't
// frame-synced (the video is a cross-origin frame we can't control) — everyone
// just starts together on the count. Backed by the sync worker (party- ops).
let partyCode='',partyIsHost=false,partyRoom=null,partyTimer=0,partySeenPlay=0,partyChatRev=-1;
// Running inside the native WatchList app? (it appends this to the user-agent.)
// When true, "Share your screen" fires the app's native iPhone broadcast instead
// of the desktop-only getDisplayMedia, so a phone can host — using this party's code.
const IS_NATIVE=/WatchListNative/i.test(navigator.userAgent||'');
// Public web build = pure tracker: hide every party entry point. Only the official
// app (WatchListNative UA) shows parties. CSS keys off body.no-party.
// Parties are on for the web build too (the in-app player runs them). body.no-party is no longer set.
// v1 ships publicly as the tracker alone. The official app (native UA) and a
// private host keep everything; the public web build drops the player, Read now,
// custom streaming sources and AI chat. Nothing is deleted -- one flag decides.
const V1_PUBLIC=!IS_NATIVE&&!isPrivateHost(location.hostname);
if(V1_PUBLIC){try{document.body.classList.add('v1public');}catch(e){}}
// WEB ONLY: Anivexa metadata/episode resolution lives in its own file. It is requested
// only when this is the public web build and never inside the native app; the file
// checks both conditions again itself. See docs/ANIVEXA.md.
if(V1_PUBLIC&&!IS_NATIVE){try{const s=document.createElement('script');s.src='anivexa-web.js';s.async=true;document.head.appendChild(s);}catch(e){}}
// The broadcast runs in a separate process with its own storage, so unless it is
// handed this page's party identity it joins the room as a SECOND member — and
// then `sharing` comes back as an id this page does not recognise, so the host
// sees somebody else broadcasting and never themselves.
function nativeBroadcast(){
  try{window.webkit.messageHandlers.wl.postMessage({type:'broadcast',code:partyCode||'',
    uid:partyUid(),name:partyName()||'Host'});}
  catch(e){toast('Broadcasting needs the WatchList app');}
}
// (4) A 3-2-1 count before the screen broadcast fires — same overlay as "Start together".
function broadcastCountdown(){
  const ov=document.getElementById('partyCount'),num=document.getElementById('pcNum'),lbl=document.getElementById('pcLbl');
  if(!ov||!num||!lbl){nativeBroadcast();return;}
  lbl.textContent='Broadcasting in…';ov.classList.add('on');let n=3;
  const step=()=>{ if(n>0){num.textContent=n;num.style.animation='none';void num.offsetWidth;num.style.animation='';n--;setTimeout(step,1000);}
    else{num.innerHTML=icon('play');lbl.textContent='Broadcasting!';setTimeout(()=>{ov.classList.remove('on');nativeBroadcast();},550);} };
  step();
}
function nativeNotifyCode(){if(!IS_NATIVE)return;try{window.webkit.messageHandlers.wl.postMessage({type:'code',code:partyCode||''});}catch(e){}}
// Inside the app there's no web push — so hand the native shell every upcoming
// episode air time and let it schedule free on-device local notifications instead.
// Debounced and de-duplicated for the same reason the widget is: this is called
// from every path that can touch an airing time, and during a binge that is
// every few seconds. The phone rebuilds up to sixty scheduled notifications
// each time, so an unchanged set must cost nothing.
let _nfT=0,_nfLast='';
function nativeScheduleNotifs(){
  if(!IS_NATIVE)return;
  clearTimeout(_nfT);_nfT=setTimeout(_nativeNotifsNow,1200);
}
function _nativeNotifsNow(){
  if(!IS_NATIVE)return;
  // Turning episode alerts off and then editing anything used to turn them
  // back on: nothing on this path ever asked whether they were wanted. Hanging
  // it off writeLocal would have made that happen on every single edit.
  try{if(!notifyOn())return;}catch(e){return;}
  try{
    // Each item carries its own source's lag, so the phone buzzes when that
    // source has it rather than when Tokyo aired it. Anything that aired within
    // the longest lag we'd ever apply still has a notification ahead of it, so
    // it can't be filtered out here.
    const now=Date.now()/1000-SUB_LAG_MAX*60;
    const _list=anime.filter(a=>kindOf(a)==='watch'&&(a.status==='watching'||a.status==='plan'||a.status==='finished')&&a.airAt&&a.airAt>now)
      .map(a=>({title:a.title,at:a.airAt,ep:a.airEp||0,lag:subLagMins(itemHost(a))*60}));
    upcomingRelated().forEach(r=>{if(r.airAt&&r.airAt>now)_list.push({title:r.title,at:r.airAt,ep:r.airEp||0,lag:subLagMins(itemHost(r))*60});});
    const items=_list.sort((x,y)=>x.at-y.at).slice(0,60);
    // A password on the list takes the titles off the Home Screen already. An
    // alert that names the show is the same list on the same lock screen, so it
    // travels with a flag rather than with the name removed here: an older build
    // ignores the flag and behaves exactly as it did, which is what lets this
    // ship before the build that acts on it. The alarm still fires either way.
    const hide=(()=>{try{return encEnabled();}catch(e){return false;}})();
    // In the signature, or turning the password on would not re-arm anything.
    const sig=JSON.stringify([hide,items]);
    if(sig===_nfLast)return;        // nothing moved: do not rebuild sixty alarms
    _nfLast=sig;
    window.webkit.messageHandlers.wl.postMessage({type:'notify',items,hide});
  }catch(e){}
}
// ── THE HOME SCREEN WIDGET ───────────────────────────────────────
// The widget is a separate process on the Home Screen. It cannot read this page
// — not the list, not the theme — and it draws at moments iOS picks, usually
// while the app is closed. So it is handed everything in advance: the few titles
// you are part-way through, the next episode due, and the colours the app is
// wearing, so the tile matches the app it opens rather than a palette chosen
// once at build time.
let _wgT=0,_wgLast='';
function nativeWidget(){
  if(!IS_NATIVE)return;
  // Ticking an episode saves, renders and would post on every tap. iOS budgets
  // widget reloads — tens a day, spent silently — so a burst is coalesced into
  // one message rather than burning the budget before lunch.
  clearTimeout(_wgT);_wgT=setTimeout(_nativeWidgetNow,1200);
}
function _nativeWidgetNow(){
  try{
    if(typeof appLocked!=='undefined'&&appLocked)return;   // a locked list stays off the Home Screen
    const css=getComputedStyle(document.documentElement);
    const v=k=>String(css.getPropertyValue(k)||'').trim();
    const up=resumeItems(anime.filter(a=>kindOf(a)==='watch'),false).slice(0,4).map(a=>({
      id:a.id,title:a.title||'',
      ep:(+a.ep||0)+1,                      // what to watch next, not what was watched
      total:+a.epTotal||0,img:a.img||'',
      // The wide art, for the wide size. A portrait cover cropped to a medium
      // widget is a band across somebody's chin.
      banner:a.banner||a.bgImage||''}));
    const nx=airingThisWeek()[0];
    const msg={type:'widget',up,
      air:nx?{title:nx.title||'',at:+nx.airAt||0,ep:+nx.airEp||0}:null,
      watching:anime.filter(a=>kindOf(a)==='watch'&&a.status==='watching').length,
      theme:{a:v('--a'),bg:v('--bg'),bg2:v('--bg2'),t1:v('--t1'),t2:v('--t2')}};
    const sig=JSON.stringify(msg);
    if(sig===_wgLast)return;                // nothing moved: do not spend a reload
    _wgLast=sig;
    window.webkit.messageHandlers.wl.postMessage(msg);
  }catch(e){}
}
// Locking the app, or signing out of it, has to take the titles off the Home
// Screen too — otherwise the lock screen is a password in front of a list that
// anybody can read on the way past.
function nativeWidgetClear(){
  if(!IS_NATIVE)return;
  _wgLast='';clearTimeout(_wgT);
  try{window.webkit.messageHandlers.wl.postMessage({type:'widgetclear'});}catch(e){}
}
// A tap on the widget: the shell turns watchlist://title/<id> into this call
// once the page is up to be asked.
window.wlOpenTitle=function(id){
  try{
    // A widget tap is not a key. If the app is locked it opens the lock, and
    // whatever was tapped is simply not what happens next.
    if(typeof appLocked!=='undefined'&&appLocked)return;
    if(!anime.some(a=>a.id===id))return;    // deleted since the widget last drew
    openDetail(id);
  }catch(e){}
};
// Native Face ID → password auto-unlock: the app saves the password in the iPhone
// Keychain (behind Face ID) and calls wlNativeUnlock() to fill + submit it for you.
function nativeSavePw(pw){if(!IS_NATIVE||!pw)return;try{window.webkit.messageHandlers.wl.postMessage({type:'savepw',pw});}catch(e){}}
window.wlNativeUnlock=function(pw){try{if(typeof appLocked!=='undefined'&&!appLocked)return;const i=document.getElementById('lockPw');if(i&&pw){i.value=pw;tryUnlock();}}catch(e){}};
let pcs={},localStream=null,partySeenSig=new Set(),partyPrevSharing='';   // WebRTC screen-share state
let partySeenReact=new Set(),partyInSession=false,partyCurEp=0;
const PARTY_EMOJI=['❤️','😂','🔥','😱','😭','👏','💀','🎉'];
function spawnReact(emoji){const layer=document.getElementById('reactLayer');if(!layer)return;const el=document.createElement('div');el.className='react-fly';el.textContent=emoji;el.style.left=(8+Math.random()*82)+'%';el.style.fontSize=(28+Math.random()*16)+'px';layer.appendChild(el);setTimeout(()=>el.remove(),2700);}
function partyReact(e){if(!partyActive())return;spawnReact(e);wsSend({t:'react',emoji:e});}
function processReacts(reacts){if(!reacts)return;const me=partyUid();for(const r of reacts){if(partySeenReact.has(r.id))continue;partySeenReact.add(r.id);if(r.uid!==me)spawnReact(r.emoji);}if(partySeenReact.size>240)partySeenReact=new Set([...partySeenReact].slice(-120));}
function partyUid(){try{let u=localStorage.getItem('party_uid');if(!u){u='u'+Math.random().toString(36).slice(2)+Date.now().toString(36);localStorage.setItem('party_uid',u);}return u;}catch{return'u'+Date.now();}}
function partyName(){try{return localStorage.getItem('party_name')||'';}catch{return'';}}
function setPartyName(n){try{localStorage.setItem('party_name',n);}catch{}}
// ── real-time connection (WebSocket → the room's Durable Object) ─────────────
let partyWS=null,partyReconn=0,partyReconnecting=false,_partyPrevMembers=null,_chatUnread=0,_lastChatLen=0;
function wsUrl(code,create){const base=(window.SYNC_URL||SYNC_URL).replace(/^http/,'ws');return `${base}/party/${code}?uid=${encodeURIComponent(partyUid())}&name=${encodeURIComponent(partyName()||'Guest')}${create?'&create=1':''}`;}
function wsSend(obj){if(partyWS&&partyWS.readyState===1){partyWS.send(JSON.stringify(obj));return true;}return false;}
let partyJoinErr='',partyTriedCode='';
function partyConnect(code,create){
  if(!create)partyTriedCode=code;
  partyCode=code;partySeenPlay=0;partySeenReact=new Set();nativeNotifyCode();
  let ws;try{ws=new WebSocket(wsUrl(code,create));}catch{toast('Couldn’t connect to the party');return;}
  partyWS=ws;
  ws.onopen=()=>{partyReconn=0;if(partyReconnecting){partyReconnecting=false;toast('Back in the party');}updatePartyPill();};
  ws.onmessage=e=>{let m;try{m=JSON.parse(e.data);}catch{return;}
    if(m.t==='state'){notePartyClock(m);applyRoom(m.room);partyApplyPending();partyTellFriends();}
    else if(m.t==='react')processReacts(m.r?[m.r]:m.reacts);   // lightweight: float the emoji, no full-state churn
    else if(m.t==='ytsync')applyYtSync(m);                      // follow the host's player, hands-free
    else if(m.t==='psync')applyPlaybackSync(m);                 // …and on real sites, in the app
    else if(m.t==='typing')partyShowTyping(m.name,m.uid);
    else if(m.t==='signal')handleSignalMsg(m);
    else if(m.t==='error'){
      // A code that is wrong, or whose party has ended, used to flash a toast and
      // drop you back on the form with the code you typed wiped out. Three seconds
      // later there was nothing on screen that said anything had happened, and the
      // thing you would want to check -- what you typed -- had been cleared for you.
      // Keep both: the reason, and the code, until the next attempt replaces them.
      partyJoinErr=(m.msg==='no such party')
        ?'No party with that code. A code stops working once the host leaves, so ask them for the one they have now.'
        :(m.msg||'The party refused that.');
      partyEnd(true);renderParty();
    }
  };
  ws.onclose=()=>{ if(partyWS!==ws)return;   // a newer socket superseded this one
    if(partyCode&&partyReconn<14){
      // Six tries at 700ms steps gave up after about 15 seconds, which is shorter
      // than a lift, a tunnel, or the pause between Wi-Fi dropping and cellular
      // taking over — and "leave and rejoin" is a poor answer to a blip. Backoff
      // now stretches to a 5s ceiling and keeps going for about a minute.
      if(!partyReconnecting){partyReconnecting=true;toast('Connection lost. Reconnecting…');updatePartyPill();}
      partyReconn++;setTimeout(()=>{if(partyCode)partyConnect(partyCode,false);},Math.min(5000,600*partyReconn));
    }else if(partyCode){
      partyReconnecting=false;updatePartyPill();toast('Couldn’t reconnect. Leave and rejoin the party');
    }
  };
  ws.onerror=()=>{};
}
function partyActive(){return !!partyCode;}
function updatePartyPill(){const el=document.getElementById('partyPill');if(!el)return;const sheetOpen=document.getElementById('partySheet').classList.contains('on');el.classList.toggle('on',partyActive()&&!sheetOpen);const t=document.getElementById('ppText');if(t)t.textContent=partyReconnecting?'Reconnecting…':(partyRoom?`Party · ${partyRoom.members.length}${_chatUnread?` · ${_chatUnread} new`:''}`:'Party');}
// A signature of only the fields renderParty actually draws (reactions excluded —
// they float via processReacts). If it's unchanged, a re-render would be identical, so
// we skip it: that alone kills the reaction/presence re-render storm that made the
// whole party feel laggy. Real changes are coalesced to one render per frame.
let _prSig='',_prPend=false;
function _partyRenderSig(r){
  const c=r.chat||[],m=r.members||[],q=r.queue||[];
  return m.map(x=>x.uid+':'+x.name).join(',')+'|'+r.host+'|'+c.length+':'+((c[c.length-1]||{}).id||'')+'|'+q.length+':'+((q[q.length-1]||{}).id||'')+'|'+(r.title||'')+'|'+(r.ep||'')+'|'+(r.sharing||'')+'|'+(r.playAt||0)+'|'+(r.paused?1:0);
}
function _schedulePartyRender(){
  if(_prPend)return;_prPend=true;
  requestAnimationFrame(()=>{_prPend=false;try{if(document.getElementById('partySheet').classList.contains('on'))renderParty();}catch(e){}});
}
function applyRoom(room){
  if(!room)return;
  // Presence: quietly announce who joins and leaves so the party feels live. Skip the
  // first snapshot (you just arrived — everyone already here isn't "joining") and skip
  // yourself. Survives reconnects: _partyPrevMembers persists, so a dropped-and-restored
  // socket doesn't re-toast the whole room.
  try{
    const me=partyUid();
    const now=new Map((room.members||[]).map(m=>[m.uid,m.name||'Someone']));
    if(_partyPrevMembers){
      for(const [uid,name] of now){if(uid!==me&&!_partyPrevMembers.has(uid))toast(`${name} joined`);}
      for(const [uid,name] of _partyPrevMembers){if(uid!==me&&!now.has(uid))toast(`${name} left`);}
    }
    _partyPrevMembers=now;
  }catch(e){}
  // Unread chat badge on the pill while the party sheet is closed.
  try{
    const chatLen=(room.chat||[]).length, sheetOpen=document.getElementById('partySheet').classList.contains('on');
    if(sheetOpen)_chatUnread=0;
    else if(chatLen>_lastChatLen){const me=partyUid();_chatUnread+=(room.chat||[]).slice(_lastChatLen).filter(m=>!m.sys&&m.uid!==me).length;}
    _lastChatLen=chatLen;
  }catch(e){}
  partyRoom=room; partyIsHost=(room.host===partyUid());
  // THE HOST PRESSED PLAY.
  //
  // playAt is the instant the ROOM starts, set a few seconds ahead precisely so
  // every device can count down to the same moment -- it is the only thing holding
  // a party together on the web, where a page cannot read, let alone move, a video
  // on another origin. Nothing was reading it. partyCue() was defined and never
  // called, partySeenPlay was initialised and never read again, and partyFollowHost
  // is only reachable through partyCue, so "Following the host" never fired either.
  // The host pressed Play, the room recorded it, the message arrived, and every
  // guest ignored it. That is the whole of party playback on the web.
  //
  // A start that has already happened is not cued: somebody arriving ten minutes in
  // receives the room's state with that old playAt, and counting them into a
  // beginning that is long past would throw them at the top of an episode everybody
  // else is halfway through. They join where they are, which is the honest answer
  // when there is no way to seek another site's player.
  try{
    if(room.playAt && room.playAt!==partySeenPlay){
      partySeenPlay=room.playAt;
      if(room.playAt-partyNow() > -2000) partyCue(room);
    }
  }catch(e){}
  // ...and everything the host does AFTER that: switching episode, pausing, resuming.
  // partyCue only fires once per start. Gated by the viewer's own setting.
  try{ if(partyFollow()) followHost(room); }catch(e){}
  updatePartyPill();
  if(document.getElementById('partySheet').classList.contains('on')){
    const sig=_partyRenderSig(room);
    if(sig!==_prSig){_prSig=sig;_schedulePartyRender();}   // only when something visible actually changed
  }
  try{rtcTick(room);}catch(e){}          // drive the screen-share mesh
  try{vrtcTick(room);}catch(e){}         // drive the voice mesh
  try{processReacts(room.reacts);}catch(e){}   // float everyone's emoji (from a full-state sync)
  try{renderPvHostBar();}catch(e){}      // keep the host's in-player remote current
}
function handleSignalMsg(m){try{
  if(m.kind==='offer')pcHandleOffer(m.from,m.data);
  else if(m.kind==='answer')pcHandleAnswer(m.from,m.data);
  else if(m.kind==='reoffer'){pcClose(m.from);pcConnectToViewer(m.from);}   // a viewer asked us to re-establish (Retry) — only the sharer has localStream, so others ignore
  else if(m.kind==='voffer')vpcHandleOffer(m.from,m.data);   // voice mesh
  else if(m.kind==='vanswer')vpcHandleAnswer(m.from,m.data);
}catch(e){}}
// Viewer-side "Retry connection": drop the dead peer and ask the sharer to re-offer.
function partyRetryShare(){
  const to=(partyRoom&&partyRoom.sharing)||(partyRoom&&partyRoom.host);
  if(!to){setShareStatus('No one is sharing right now.',true);return;}
  const rb=document.getElementById('shRetry');if(rb)rb.style.display='none';
  setShareStatus('Retrying…');
  try{Object.keys(pcs).forEach(pcClose);}catch(e){}
  wsSend({t:'signal',to,kind:'reoffer'});
}
function partyCue(room){
  try{partyFollowHost(room);}catch(e){}
  const ov=document.getElementById('partyCount'),num=document.getElementById('pcNum'),lbl=document.getElementById('pcLbl');
  if(!ov)return;
  lbl.textContent='Get ready…';ov.classList.add('on');
  const tick=()=>{
    // Against the ROOM's clock. A device a few seconds fast used to start that
    // many seconds early and blame the network for it.
    const left=Math.ceil((room.playAt-partyNow())/1000);
    if(left>0){num.textContent=left;num.style.animation='none';void num.offsetWidth;num.style.animation='';setTimeout(tick,Math.min(1000,room.playAt-partyNow()));}
    else{num.innerHTML=icon('play');lbl.textContent='Playing!';setTimeout(()=>{ov.classList.remove('on');closeAll();if(room.title)watchParty(room.title,room.ep,room.aniId||0);},450);}
  };
  tick();
}
// Open the player straight from a title/episode — a party member may not even have
// the show in their own list, so this doesn't go through watchAnime.
// A third hand-rolled URL builder used to live here, and it had the same flaw as
// the next-episode one: global source only, slug derived from the title, and just
// {title}/{slug}/{ep} understood. So the host pressing Play in a party ignored
// their pinned link and the name they'd corrected — and 404'd on exactly the
// shows they'd already fixed. It resolves the title against their own list first,
// then goes through the same builder as everything else.
function partyStreamURL(title,ep,aniId){
  let a=null;
  if(aniId)a=anime.find(x=>+x.aniId===+aniId)||null;
  if(!a)a=anime.find(x=>normTitle(x.title)===normTitle(title))||null;
  const item=a||{title,aniId:aniId||0,ep:0,epTotal:0};      // not on their list → still openable
  const src=effectiveSource(item);
  if(!src)return '';   // no source set → party falls back to screen-broadcast
  return fillSourceTokens(src,item,ep||1);
}
// Everyone opens the same episode in the in-app player at the same moment (the
// 3-2-1 cue calls this on every device). The player belongs to each person: their
// own stream, their own subtitles. What the host does with it (play, pause, seek)
// is relayed to the rest, see avxHookHost and applyYtSync. When the player has
// nothing for this episode, or this is the app, the usual source frame opens.
function partyPlayerOpened(ok,title,ep,aniId){
  if(ok){partyInSession=true;partyCurEp=ep;try{hidePauseOverlay();}catch(e){}try{if(partyIsHost)startYtSync();}catch(e){}}
  else watchPartyFrame(title,ep,aniId);
}
function watchParty(title,ep,aniId){
  try{ if(!IS_NATIVE&&window.AVX&&+aniId){ const own=anime.find(x=>+x.aniId===+aniId)||{id:'party-'+aniId,title,aniId:+aniId,ep:0,epTotal:0,kind:'watch'}; Promise.resolve(AVX.play(own,ep||1)).then(ok=>partyPlayerOpened(ok,title,ep,aniId),()=>partyPlayerOpened(false,title,ep,aniId)); return; } }catch(e){}
  watchPartyFrame(title,ep,aniId);
}
function watchPartyFrame(title,ep,aniId){
  pvReturnId=null;pvWatchEp=null;pvOpenTime=0;pvCanNav=false;_pvReadFrom=null;
  document.getElementById('pvTitle').textContent=title+(ep?` · Ep ${ep}`:'')+' · Party';
  // Search recovery should use their own copy of the show when they have one, so
  // a corrected name is used here too.
  const own=aniId?anime.find(x=>+x.aniId===+aniId):null;
  const ext=document.getElementById('pvExt');ext.onclick=()=>{const u=findUrl(own||{title});if(u&&u!=='about:blank'){const _f=document.getElementById('pvFrame');applyFrameSandbox(_f,u);_f.src=u;}};
  const purl=partyStreamURL(title,ep,aniId);
  // srcdoc, not a data: URL — the frame's src now accepts http(s) only, and this
  // is app-authored markup rather than an address anyway.
  {
    const _f=document.getElementById('pvFrame');
    if(purl)_f.src=purl;
    else{_f.removeAttribute('src');_f.srcdoc="<body style='margin:0;background:#0b0b0f;color:#aaa;font:15px -apple-system,system-ui;display:flex;align-items:center;justify-content:center;text-align:center;padding:24px;height:100vh'>Set your own streaming source in Settings, or use <b style='color:#fff'>&nbsp;Broadcast your screen&nbsp;</b> to watch together.</body>";}
  }
  document.getElementById('playerView').classList.add('on');
  try{document.documentElement.classList.add('watching');}catch(e){}
  renderPvNav(null);
  partyInSession=true;partyCurEp=ep;hidePauseOverlay();renderPvHostBar();
  // Only the host is hands-on: they simply watch, and their player's position is
  // reported for everyone else to follow.
  try{if(partyIsHost)startYtSync();}catch(e){}
}
// ── letting your friends know ───────────────────────────────────────────────
// Sending a code out-of-band was the only way in, which meant a party only ever
// happened between people already talking somewhere else. Every friend gets a
// row instead — passive, no push — so opening the app is enough to find out.
//
// Only the host tells anyone. A guest doing it too would mean five people
// filing five rows for one party, and the room would look like five parties.
let _ptToldRoom='',_ptToldTitle='';
function partyTellFriends(){
  if(!partyActive()||!partyIsHost)return;
  const code=myFriendCode(); if(!code)return;
  const room=partyCode,title=(partyRoom&&partyRoom.title)||'';
  // Re-announced when the party changes what it is showing, so the row stays
  // true. Not on every room update — those arrive on chat, reactions and each
  // tick, and each one would be another write.
  if(room===_ptToldRoom&&title===_ptToldTitle)return;
  _ptToldRoom=room;_ptToldTitle=title;
  fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    op:'party_tell',from:{code,name:partyName()||'A friend'},room,title,
    img:(partyRoom&&partyRoom.img)||''})}).catch(()=>{});
}
