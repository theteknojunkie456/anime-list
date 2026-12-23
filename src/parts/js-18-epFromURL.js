// ASKING THE AI TO READ AN ADDRESS, AND THEN CHECKING ITS HOMEWORK.
//
// The deterministic recogniser handles the shapes it knows. When it cannot read
// a page's address the remaining options were: type {ep} by hand into a URL, or
// give up. An AI is genuinely good at "which part of this string is the show and
// which is the episode" — it is a structure question about text that is right in
// front of it.
//
// What it is NOT good at, and is never asked here, is inventing an address for a
// site from memory. That produces a plausible URL that 404s, which is worse than
// no answer: the person follows it, lands on an error, and has no idea whether
// the site changed or the app is broken. The only input is an address they are
// standing on.
//
// And the answer is checked rather than trusted. A template is accepted only if
// it is the same site, carries an episode token, and — the one that matters —
// rebuilds the exact address it was given when filled back in with that address's
// own values. A template that cannot reproduce its own example is wrong, however
// confident the prose around it was.
function epFromURL(u){
  try{
    const url=new URL(u);
    for(const k of ['ep','episode','e','epi','episodio']){
      const v=url.searchParams.get(k);
      if(v!==null&&/^\d+$/.test(v))return +v;
    }
    const m=/\/(?:ep|episode|e)[-_]?(\d{1,4})(?:\/|$)/i.exec(url.pathname);
    if(m)return +m[1];
  }catch(e){}
  return 0;
}
function aiTemplateProblem(tpl,url){
  if(!tpl)return 'it did not return an address';
  if(!SRC_TOKEN_RE.test(tpl))return 'it came back with no {ep} or {slug} in it';
  let th='',uh='';
  try{th=new URL(tpl.replace(/\{[^}]+\}/g,'x')).hostname.replace(/^www\./,'');}catch(e){return 'what it returned is not a web address';}
  try{uh=new URL(url).hostname.replace(/^www\./,'');}catch(e){return 'that is not a web address';}
  if(th.toLowerCase()!==uh.toLowerCase())return 'it pointed at '+th+' instead of '+uh;
  const ep=epFromURL(url);
  if(!ep)return 'there is no episode number in the address you pasted';
  let rebuilt='';
  try{rebuilt=fillSourceTokens(tpl,{title:'x',srcSlug:slugFromURL(url,tpl)},ep);}catch(e){return 'it could not be filled back in';}
  const norm=x=>String(x||'').replace(/\/+$/,'');
  if(norm(rebuilt)!==norm(url))return 'it does not rebuild the address you pasted';
  return '';
}
function quickSetup(){
  const inp=document.getElementById('srcQuickIn'),out=document.getElementById('srcQuickOut');
  if(!inp||!out)return;
  const raw=(inp.value||'').trim();
  try{raw?localStorage.setItem('src_draft',raw):localStorage.removeItem('src_draft');}catch(e){}
  // Was `raw.length<12`, a guard against reacting to half-typed text that also
  // refused netflix.com (11 characters), hulu.com and max.com — the shortest and
  // likeliest things anyone would paste. Length was never the question: a dot with
  // something after it is what makes an address, so that is what it asks for.
  if(raw.length<4||!/[a-z0-9-]\.[a-z]{2,}/i.test(raw)){out.style.display='none';return;}
  const url=normSrc(raw);
  const tpl=templatizeSearchURL(url);
  out.style.display='block';
  if(!SRC_TOKEN_RE.test(tpl)){
    // Couldn't see a show/episode in it — usually a homepage, or a player page
    // that hides the show behind a query string. Say what would work, and offer
    // the AI as a way out rather than a prerequisite.
    // A site that addresses shows by a number of its own — /watch/162804/... — is
    // not a template problem, it is unsolvable by template: that number cannot be
    // worked out from a title, so any pattern built around it would send every
    // other show to this one. Say that, rather than "I can't read it", and point
    // at the thing that does work.
    const opaqueId=(()=>{try{
      // Same test as the template builder, for the same reason it had to change
      // there: an id is not always digits. miruro's is a 32-character mixed-case
      // token, so a digits-only check called it a show name — the builder then
      // hardcoded one show into the template, and this explanation told the
      // person nothing was wrong. One definition, used by both.
      const segs=new URL(url).pathname.split('/').filter(Boolean);
      return segs.some(x=>looksOpaqueSeg(x))&&segs.some(x=>/[a-z]{3,}/i.test(x));
    }catch(e){return false;}})();
    // Before giving up: that number may not be the site's own at all. Aggregators
    // very often address shows by their AniList or MyAnimeList id — miruro does —
    // and those are numbers this app already stores on every linked title. If the
    // id resolves to a show whose name matches the slug in the same address, the
    // whole thing templatises after all.
    if(opaqueId){
      quickTryIdTemplate(url).then(tpl2=>{
        if(tpl2)quickShowTemplate(tpl2,url);
      }).catch(()=>{});
    }
    if(opaqueId){
      let host=''; try{host=new URL(url).hostname.replace(/^www\./,'');}catch(e){}
      out.innerHTML=`<div class="src-quick-bad">${icon('search')} ${escH(host||'That site')} gives every show its own number, and that number can't be worked out from a title.<br>
        A pattern built on this link would send <b>every</b> show to this one, so there's nothing to learn here.
        <p class="ai-desc" style="margin:8px 0 0">What works instead: open a show, and use <b>Advanced: paste a direct episode link</b> on its card. That pins the address for that one title, and the episode number still follows you through it.</p>
        </div>`;
      return;
    }
    // A SITE ON ITS OWN IS A VALID ANSWER.
    // Pasting netflix.com used to be refused — "I can't tell which show or episode
    // that address points at" — which is true and beside the point. Somebody who
    // wants Netflix wants Watch to take them to Netflix. The app cannot know how a
    // site it has never seen names its shows, so it says that plainly and takes
    // the person at their word instead of sending them away to find a better link.
    const bareSite=(()=>{try{
      const u=new URL(url);
      // A locale is not a destination. Plenty of sites put you on /en-us or /en-gb
      // before you have chosen anything -- crunchyroll and disneyplus both do -- so
      // the address someone copies off their own homepage carries one. Read past it:
      // it says which language they browse in, never which show they want.
      const p=u.pathname.replace(/\/+$/,'').replace(/^\/[a-z]{2}(-[a-z]{2})?(?=\/|$)/i,'');
      return p===''||/^\/(browse|home|search|tv|anime)\/?$/i.test(p);
    }catch(e){return false;}})();
    if(bareSite){
      let hostn=''; try{hostn=new URL(url).hostname.replace(/^www\./,'');}catch(e){}
      out.dataset.tpl=url; out.dataset.site=hostn;
      out.innerHTML=`<div class="src-quick-ok">
        <div class="src-quick-got">${icon('check')} Watch will open <b>${escH(hostn||'that site')}</b>.</div>
        <div class="src-quick-sub">It lands you on the site rather than on the episode — this address does not show how
          ${escH(hostn||'the site')} names its shows, so there is nothing to follow. Open any episode there and paste
          <b>that</b> address instead, and every show goes straight to its page.</div>
        <button class="parse-btn" style="margin-top:8px" onclick="quickSetupUse()">Use ${escH(hostn||'this site')}</button>
      </div>`;
      return;
    }
    out.innerHTML=`<div class="src-quick-bad">${icon('search')} I can't tell which show or episode that address points at.<br>
      The one to copy is a <b>single episode's</b> page — its address usually has the show's name in it.
      ${getKey()?`
      <input class="ai-prompt-in" id="srcQuickWant" placeholder="or tell me: which show and episode is it?" autocomplete="off" style="margin-top:8px;background:var(--bg2)">
      <button class="parse-btn" id="srcAiBtn" style="margin-top:8px" onclick="aiBuildSource()">${icon('sparkles')} Work it out for me</button>`
      :`<p class="ai-desc" style="margin:8px 0 0">Or let AI work it out. That needs a free key first: about two minutes, no card. <b>Your link is saved</b>, so it'll still be here when you get back.</p>
      <button class="parse-btn" style="margin-top:8px" onclick="openKeySheet()">${icon('key')} Get a free key first</button>`}
      </div>`;
    return;
  }
  quickShowTemplate(tpl,url);
}
// The one confirmation card: what it read, proof it generalises, one button.
function quickShowTemplate(tpl,url){
  const out=document.getElementById('srcQuickOut'); if(!out)return;
  out.style.display='block';
  // Name the show and episode back to them, so they can see it understood the
  // link rather than having to trust it. Both are read out of the address.
  const epM=/\{ep\d?\}/.test(tpl)&&url.match(/(?:ep|episode|e)[-_]?(\d+)(?!.*\d)/i);
  const ep=epM?epM[1]:'';
  const slugSeg=(()=>{try{
    const a=new URL(url).pathname.split('/').filter(Boolean);
    // Split the TEMPLATE as text, not through URL(): the constructor
    // percent-encodes the braces, so {slug} came back as %7Bslug%7D and never
    // matched — which is why this always said "that show".
    const b=String(tpl).replace(/^https?:\/\/[^/]+/i,'').split('?')[0].split('/').filter(Boolean);
    for(let i=0;i<b.length;i++)if(/\{(slug|slug_|query|queryplus|title\w*)\}/i.test(decodeURIComponent(b[i])))return a[i]||'';
    return '';
  }catch{return '';}})();
  const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,'');
  const known=slugSeg?anime.find(a=>norm(slugTitle(a))===norm(slugSeg))
    ||anime.find(a=>norm(slugTitle(a)).startsWith(norm(slugSeg).slice(0,10))&&norm(slugSeg).length>5):null;
  const showName=known?known.title:(slugSeg?slugSeg.replace(/[-_]+/g,' ').replace(/\b\w/g,c=>c.toUpperCase()):'that show');
  // Read the host from the address they pasted, not from the template. Templates
  // can start with a {domain} token, and blanking tokens to "x" then made the
  // hostname literally "x" — which is what "That's 162804 on x." was.
  let site=''; try{site=new URL(url).hostname.replace(/^www\./,'');}catch{}
  if(!site){try{site=new URL(tpl.replace(/\{[^}]+\}/g,'x')).hostname.replace(/^www\./,'');}catch{}}
  // Prove it generalises: resolve the SAME template for a different show they own.
  const other=anime.find(a=>kindOf(a)==='watch'&&a!==known)||anime.find(a=>a!==known);
  const proof=other?fillSourceTokens(tpl,other,3):'';
  out.innerHTML=`<div class="src-quick-ok">
      <div class="src-quick-got">${icon('check')} That's <b>${escH(showName)}</b>${ep?` episode ${escH(ep)}`:''} on <b>${escH(site||'your site')}</b>.</div>
      <div class="src-quick-sub">Watch will open every show the same way${other?` — ${escH(other.title)} episode 3 would go to:`:'.'}</div>
      ${proof?`<div class="src-quick-url">${escH(proof)}</div>`:''}
      ${/\{(slug|slug_|title\w*)\}/i.test(tpl)?`<div class="src-quick-sub" style="margin-top:8px">Sites spell shows their own
        way, so one may not open under the name above. When that happens the player asks which page is right — you point it
        out once and every episode of that show follows.</div>`:''}
      <button class="parse-btn" style="margin-top:8px" onclick="quickSetupUse()">Use this for everything</button>
    </div>`;
  out.dataset.tpl=tpl; out.dataset.site=site;
}
// One button: save the site, make it the active source, and get out of the way.
function quickSetupUse(){
  const out=document.getElementById('srcQuickOut'); if(!out||!out.dataset.tpl)return;
  const tpl=out.dataset.tpl, site=out.dataset.site||'Your site';
  const name=site.replace(/\.(tv|to|com|net|org|io|me|cc|se|gg|xyz)$/i,'').replace(/^\w/,c=>c.toUpperCase());
  try{addCustomService(name,tpl);}catch(e){}
  try{addSrcExample((document.getElementById('srcQuickIn')||{}).value||'','');refreshSrcExNote();}catch(e){}
  setSource(tpl);                       // clears No-source mode and selects it
  try{localStorage.removeItem('src_draft');}catch(e){}
  closeAll();
  toast(`Watch now opens ${name}`);
}
// The AI path is a FALLBACK, not a parallel route. It only surfaces from the
// paste box when the free recognizer can't read a link, so nobody is sent off to
// fetch an API key before they can set a source — the common case never needs one.
async function aiBuildSource(){
  const site=document.getElementById('srcQuickIn')||document.getElementById('srcCustom');
  const want=document.getElementById('srcQuickWant')||document.getElementById('srcAiWant');
  if(!site) return;
  const raw=(site.value||'').trim(), note=(want&&want.value||'').trim();
  // 1) Instant, free pass — our own recognizer already handles the common shapes
  //    (/watch/one-piece/ep-199 becomes /watch/{slug}/ep-{ep};  ?q=naruto becomes ?q={query}).
  if(raw&&!SRC_TOKEN_RE.test(raw)){
    const mech=templatizeSearchURL(normSrc(raw));
    if(SRC_TOKEN_RE.test(mech)){
      addSrcExample(raw,note);refreshSrcExNote();
      if(document.getElementById('srcQuickIn')===site){quickShowTemplate(mech,raw);return;}
      site.value=mech;try{csHintName();testSource();}catch(e){}toast('Pattern learned. Check it, then save it');return;
    }
  }
  // 1b) Still free, still no key: the site may simply be one we know. A bare
  //     domain for any of the sites in SITE_RULES has a real search address, and
  //     that is knowledge, not a request to anybody.
  if(raw&&!SRC_TOKEN_RE.test(raw)){
    const known=siteRuleFor(normSrc(raw));
    if(known){
      addSrcExample(raw,note);refreshSrcExNote();
      if(document.getElementById('srcQuickIn')===site){quickShowTemplate(known,raw);return;}
      site.value=known;try{csHintName();testSource();}catch(e){}toast('I know that site. Check it, then save it');return;
    }
  }
  // 1c) And the last free pass, which is the one that works for sites nobody has
  //     ever heard of: if the link he pasted is a page for a show that is in HIS
  //     list, the title is in the URL somewhere -- swap it for the token and the
  //     pattern is learned, from one example, with nothing asked of anyone.
  if(raw&&!SRC_TOKEN_RE.test(raw)){
    let learned='';
    try{
      const here=(typeof detailId!=='undefined'&&detailId)?(anime.find(x=>x&&x.id===detailId)||null):null;
      if(here)learned=learnTemplate(normSrc(raw),here.title);
      if(!learned){
        // longest titles first: "Blue Box Season 2" should win over "Blue Box"
        const by=[...anime].filter(a=>a&&a.title).sort((a,b)=>String(b.title).length-String(a.title).length);
        for(const a of by){ learned=learnTemplate(normSrc(raw),a.title); if(learned)break; }
      }
    }catch(e){}
    if(learned&&SRC_TOKEN_RE.test(learned)){
      addSrcExample(raw,note);refreshSrcExNote();
      if(document.getElementById('srcQuickIn')===site){quickShowTemplate(learned,raw);return;}
      site.value=learned;try{csHintName();testSource();}catch(e){}toast('Pattern learned from that link. Check it, then save it');return;
    }
  }
  // 2) Trickier links, or a plain-English wish — hand it to the user's own AI.
  if(!getKey()){toast('Add your AI key first');try{openKeySheet();}catch(e){}return;}
  if(!raw&&!note){toast('Paste a real link from your site, or say what you want');return;}
  const btn=document.getElementById('srcAiBtn'), old=btn?btn.innerHTML:'', ex=srcExamples();
  if(btn){btn.disabled=true;btn.textContent='Learning…';}
  try{
    const prompt=`You learn a website's link pattern and write ONE reusable link template. It is only a URL for a browser to open, never a scraper or downloader.
${ex.length?`Working links the user already taught you (same site):\n${ex.map(e=>`- ${e.url}${e.note?`  (${e.note})`:''}`).join('\n')}\n`:''}New from the user: ${raw||'(no link given, use the description)'}
What it is / what they want: ${note||'open the show, or a specific episode'}
Generalize into ONE template: put a title or slug placeholder where the show name is, and {ep} where the episode number is. Reply with ONLY the template on one line, no quotes or fences or explanation, starting with http:// or https://.
Placeholders: {query}=title as search text, {queryplus}=title+with+plus, {slug}=title-with-hyphens, {slug_}=title_with_underscores, {ep}=episode number, {ep2}/{ep3}=episode padded to 2 or 3 digits, {titleRomaji} {titleEnglish} {titleNative}=exact title, {malId} {anilistId}=id.
Examples:
https://example.com/search?q={query}
https://example.com/watch/{slug}/episode-{ep}`;
    const out=String(await callAI(prompt)||'').trim();
    const m=out.match(/https?:\/\/\S+/);
    if(!m){toast('The AI didn’t return a link, try wording it differently');return;}
    const learned=m[0].replace(/[\s"'`)\].,]+$/,'').replace(/\\/g,'');
    // CHECK ITS HOMEWORK.
    //
    // Whatever came back was the first URL-shaped thing in the reply, and it was
    // used as-is. Nothing asked whether it pointed at the same site, whether it
    // had an episode in it, or whether it worked — so a confident wrong answer
    // was indistinguishable from a right one until every show started 404ing,
    // by which time the template was saved and the original address forgotten.
    //
    // When the person pasted a real address there IS something to check against:
    // filled back in with that address's own show and episode, a correct
    // template reproduces it exactly. One that cannot reproduce its own example
    // is wrong, however well the prose around it read. Refuse it and say which
    // part failed, rather than saving it and letting them find out.
    //
    // Only when there is an example to check. Someone who typed a wish instead of
    // pasting a link gets the old behaviour, because there is nothing to verify
    // against and pretending otherwise would be its own kind of lie.
    if(raw&&/^https?:\/\//i.test(normSrc(raw))&&epFromURL(normSrc(raw))){
      const bad=aiTemplateProblem(learned,normSrc(raw));
      if(bad){
        const o=document.getElementById('srcQuickOut');
        if(o){o.style.display='block';
          o.innerHTML='<div class="src-quick-bad">'+icon('search')+' The AI answered, but '+escH(bad)+
            '. Nothing was saved \u2014 a pattern that can\u2019t rebuild the very address it was shown would send every show somewhere wrong.</div>';}
        else toast('That answer didn\u2019t check out \u2014 nothing saved');
        return;
      }
    }
    if(raw)addSrcExample(raw,note);
    refreshSrcExNote();
    if(document.getElementById('srcQuickIn')===site){
      // Straight into the same "here's what it does, use it?" card as a paste.
      quickShowTemplate(learned,raw);
    }else{
      site.value=learned;
      try{csHintName();}catch(e){}
      try{testSource();}catch(e){}
      toast('Pattern learned. Check it, then save it');
    }
  }catch(e){
    toast(e===NO_KEY?'Add your AI key first':aiReason(e));
  }finally{
    if(btn){btn.disabled=false;btn.innerHTML=old;}
  }
}
// ── THE SMART LINK ──────────────────────────────────────────────────────────
// "It should be based off pure knowledge, and I don't think it should need an API
// key" -- and it doesn't. None of this calls anything: it is what is already known
// about how these sites address a show, written down.
//
// A bare domain used to open the site's front page, which is not watching
// anything; the person then had to find the show by hand on a phone. Three steps
// now, in order, and the first that fits wins:
//
//   1. the template says it     -- {title}/{slug}/{ep} tokens get filled
//   2. the site is known        -- SITE_RULES below, its real search address
//   3. the pattern was learned  -- see learnTemplate: paste any page for any show
//                                  and the title in it is swapped for a token
//
// If none fit, it opens the site, which is where it started. Nothing here can get
// worse than that.
const SITE_RULES=[
  [/(^|\.)crunchyroll\.com$/,      'https://www.crunchyroll.com/search?q={title}'],
  [/(^|\.)netflix\.com$/,          'https://www.netflix.com/search?q={title}'],
  [/(^|\.)youtube\.com$/,          'https://www.youtube.com/results?search_query={title}'],
  [/(^|\.)hulu\.com$/,             'https://www.hulu.com/search?q={title}'],
  [/(^|\.)disneyplus\.com$/,       'https://www.disneyplus.com/search?q={title}'],
  [/(^|\.)primevideo\.com$/,       'https://www.primevideo.com/search/ref=atv_nb_sr?phrase={title}'],
  [/(^|\.)max\.com$/,              'https://www.max.com/search?q={title}'],
  [/(^|\.)hidive\.com$/,           'https://www.hidive.com/search?q={title}'],
  [/(^|\.)anilist\.co$/,           'https://anilist.co/search/anime?search={title}'],
  [/(^|\.)myanimelist\.net$/,      'https://myanimelist.net/anime.php?q={title}'],
  [/(^|\.)livechart\.me$/,         'https://www.livechart.me/search?q={title}'],
  [/(^|\.)tubitv\.com$/,           'https://tubitv.com/search/{title}'],
  // Confirmed from a real search on the site, 2026-12-07 (he sent it; Cloudflare
  // Turnstile blocks every way of checking from here). It wants `+` between the
  // words rather than %20, which is what {queryplus} produces, and sorting by
  // popularity puts the show somebody is actually looking for first.
  [/(^|\.)pluto\.tv$/,             'https://pluto.tv/en/search/details?query={title}'],
  [/(^|\.)plex\.tv$/,              'https://watch.plex.tv/search?query={title}'],
  [/(^|\.)bilibili\.tv$/,          'https://www.bilibili.tv/en/search?keyword={title}'],
  [/(^|\.)iq\.com$/,               'https://www.iq.com/search?query={title}'],
  [/(^|\.)viki\.com$/,             'https://www.viki.com/search?q={title}'],
  [/(^|\.)archive\.org$/,          'https://archive.org/search?query={title}'],
  [/(^|\.)roku\.com$/,             'https://therokuchannel.roku.com/search/{title}'],
  // the sites people actually type in for anime, by how each one addresses a search
  [/(^|\.)(hianime|aniwatch|zoro|kaido)\./, 'https://{host}/search?keyword={title}'],
  [/(^|\.)gogoanime/,               'https://{host}/search.html?keyword={title}'],
  [/(^|\.)9anime/,                  'https://{host}/filter?keyword={title}'],
  [/(^|\.)animepahe\./,            'https://{host}/anime?q={title}'],
  [/(^|\.)anix\./,                 'https://{host}/filter?keyword={title}'],
  [/(^|\.)animekai\./,             'https://{host}/browser?keyword={title}'],
  [/(^|\.)anizone\./,              'https://{host}/anime?search={title}'],
];
function hostOf(u){try{return new URL(/^https?:\/\//i.test(u)?u:'https://'+u).hostname.toLowerCase();}catch(e){return '';}}
function siteRuleFor(u){
  const h=hostOf(u); if(!h)return '';
  for(const [re,tpl] of SITE_RULES) if(re.test(h)) return tpl.replace('{host}',h);
  return '';
}
// KEYLESS PATTERN LEARNING. Paste the page you are on for ANY show -- a search
// result, a series page, anything with the name in it -- and the name is swapped
// for the token. Handles the three ways a title survives a URL: as written, with
// + or %20 for the spaces, and as a hyphenated slug.
function learnTemplate(url,title){
  let u=String(url||''); const t=String(title||'').trim();
  if(!u||!t)return '';
  // Which token to leave behind matters as much as finding the title: a slug-shaped
  // address wants {slug} (blue-box), a query wants {title} (Blue%20Box). Swapping a
  // slug for {title} gives you /watch/Blue%20Box-episode-9, which is a 404 on every
  // site in the world.
  const forms=[
    [encodeURIComponent(t),'{title}'],
    [t.replace(/\s+/g,'+'),'{title}'],
    [t.replace(/\s+/g,'%20'),'{title}'],
    [t,'{title}'],
    [streamSlug(t),'{slug}'],
    [t.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''),'{slug}'],
  ];
  // longest first, so "blue-box" is preferred over a bare word that happens to appear
  forms.sort((a,b)=>b[0].length-a[0].length);
  for(const [f,tok] of forms){ if(f && u.toLowerCase().indexOf(f.toLowerCase())>=0){
    const i=u.toLowerCase().indexOf(f.toLowerCase());
    return u.slice(0,i)+tok+u.slice(i+f.length);
  } }
  return '';
}
// ─── "WHAT I WATCHED" ───────────────────────────────────────────────────────
// The sibling of the link engine below, for when there is no link to give it:
// they watched something somewhere the app has never heard of. His ask,
// 2026-12-06: "they can do something that's like WHAT I WATCHED, and then they
// can put in the show name and then the covers fill for them, or if they don't
// have the show yet, it'll add it for them, and then how many episodes so far,
// with the timestamp and everything -- they don't have to go manually do it."
//
// So nothing here is typed except the name. The covers, the episode count, the
// genres and the dates come from the database; the only question asked is how
// far they got, and even that arrives with the right answer already in it.
let logPicks=[], logChoice=null;
function openWatchedLog(prefill){
  logPicks=[]; logChoice=null;
  renderLogFind(String(prefill||''));
  openSheet('logSheet');
  setTimeout(()=>{const i=document.getElementById('logQ');if(i)try{i.focus({preventScroll:true});}catch(e){}},360);
}
function renderLogFind(q){
  const box=document.getElementById('logBody'); if(!box)return;
  box.innerHTML=`<p class="ai-desc">Watched something somewhere else? Name it and it goes on your list, at the episode you got to.</p>
    <div class="wt-paste-row" style="margin-top:2px">
      <input id="logQ" class="wt-paste-in" type="text" autocomplete="off" spellcheck="false" placeholder="Show name"
        value="${escH(q||'')}" oninput="logTypeAhead()" onkeydown="if(event.key==='Enter'){event.preventDefault();logFind();}">
      <button class="wt-paste-go" onclick="logFind()">Find</button>
    </div>
    <div id="logResults"></div>`;
  logTypeAhead();
}
// What they are already tracking answers this instantly and offline, and is the
// likeliest answer anyway -- most of what anybody watches is something they are
// already partway through.
function logTypeAhead(){
  const el=document.getElementById('logResults'); if(!el)return;
  const q=((document.getElementById('logQ')||{}).value||'').trim();
  if(!q){el.innerHTML='';return;}
  const key=titleKey(q);
  const mine=anime.filter(a=>kindOf(a)==='watch'&&titleKey(a.title).indexOf(key)>=0).slice(0,4);
  logPicks=mine.map(a=>({title:a.title,img:a.img,eps:a.epTotal||0,item:a,
    sub:[a.epTotal?a.epTotal+' eps':'',a.ep?'you’re on Ep '+a.ep:'not started'].filter(Boolean).join(' · ')}));
  el.innerHTML=(mine.length?`<div class="dt-label" style="margin-top:12px">On your list</div>`+logPicks.map(c=>logRow(c)).join(''):'')
    +`<div id="logFound"></div>`;
}
async function logFind(){
  const q=((document.getElementById('logQ')||{}).value||'').trim();
  if(!q){toast('Type the name of what you watched');return;}
  const found=document.getElementById('logFound');
  if(found)found.innerHTML=`<div class="share-wait">${icon('loader')} Looking it up…</div>`;
  let media=[];
  try{ media=searchHits(await aniSearch(q,'ANIME'),6,true); }catch(e){ media=[]; }
  const base=logPicks.length;
  // Anything already on the list is above under "On your list" -- listing it twice
  // is how you end up with two copies of the same show.
  const fresh=media.filter(m=>!onListAlready(m.id,m.title.english||m.title.romaji,'watch'))
    .map(m=>({title:m.title.english||m.title.romaji,img:(m.coverImage&&m.coverImage.large)||'',
      eps:m.episodes||0,item:null,data:aniToData(m,'watch'),
      sub:[aniLabel(m),m.startDate&&m.startDate.year,m.episodes?m.episodes+' eps':''].filter(Boolean).join(' · ')}));
  logPicks=logPicks.concat(fresh);
  if(!found)return;
  // Not finding it is not a dead end: the name they typed is enough to track by,
  // and a cover can be filled in later.
  found.innerHTML=(fresh.length?`<div class="dt-label" style="margin-top:12px">Found</div>`
      +fresh.map((c,i)=>logRow(c,base+i)).join('')
    :`<p class="ai-desc" style="margin-top:12px">No match in the database. That’s fine.</p>`)
    +`<button class="wt-nudge" onclick="logAsTyped()">${icon('plus')} Add “${escH(q)}” as I typed it</button>`;
}
function logRow(c,i){
  const ch=((c.title||'?').charAt(0)||'?').replace(/[^A-Za-z0-9]/g,'')||'?';
  const cover=c.img?`<img class="pick-img" src="${escH(c.img)}" alt="" loading="lazy">`:`<div class="pick-ph">${ch}</div>`;
  return `<button class="pick-row" onclick="logPick(${i})">${cover}
    <div class="pick-txt"><div class="pick-t">${schEsc(c.title)}</div><div class="pick-s">${schEsc(c.sub||'')}</div></div>
    <span class="set-chev">${icon('chevron-right')}</span></button>`;
}
function logAsTyped(){
  const q=((document.getElementById('logQ')||{}).value||'').trim(); if(!q)return;
  logPicks.push({title:q,img:'',eps:0,item:null,data:null,sub:''});
  logPick(logPicks.length-1);
}
// The only question, and it opens on the answer: one past where they were, or
// episode one for something new.
function logPick(i){
  const c=logPicks[i]; if(!c)return;
  logChoice=c;
  const now=c.item?(c.item.ep||0):0, guess=Math.min(now+1,c.eps||(now+1));
  const box=document.getElementById('logBody'); if(!box)return;
  const ch=((c.title||'?').charAt(0)||'?').replace(/[^A-Za-z0-9]/g,'')||'?';
  box.innerHTML=`<button class="log-back" onclick="renderLogFind(logChoice?logChoice.title:'')">${icon('chevron-left')} Back</button>
    <div class="log-head">${c.img?`<img class="pick-img" src="${escH(c.img)}" alt="">`:`<div class="pick-ph">${ch}</div>`}
      <div class="pick-txt"><div class="pick-t">${schEsc(c.title)}</div>
        <div class="pick-s">${c.item?`on your list · you’re on Ep ${c.item.ep||0}`:(c.eps?c.eps+' episodes':'new to your list')}</div></div></div>
    <div class="dt-label" style="margin-top:16px">How far did you get?</div>
    <div class="log-step">
      <button class="log-pm" onclick="logBump(-1)" aria-label="One fewer">${icon('minus')}</button>
      <input id="logEp" class="log-ep" type="number" inputmode="numeric" min="1" ${c.eps?`max="${c.eps}"`:''} value="${guess}">
      <button class="log-pm" onclick="logBump(1)" aria-label="One more">${icon('plus')}</button>
    </div>
    ${c.eps?`<button class="log-all" onclick="logFinishedIt()">${icon('check')} I finished it — all ${c.eps}</button>`:''}
    <button class="wt-paste-go log-save" onclick="logSave()">Save it</button>`;
}
function logBump(d){
  const el=document.getElementById('logEp'); if(!el)return;
  const max=logChoice&&logChoice.eps?logChoice.eps:9999;
  el.value=String(Math.max(1,Math.min(max,(+el.value||1)+d)));
}
function logFinishedIt(){
  const el=document.getElementById('logEp');
  if(el&&logChoice&&logChoice.eps)el.value=String(logChoice.eps);
  logSave();
}
function logSave(){
  const c=logChoice; if(!c)return;
  const ep=Math.max(1,+((document.getElementById('logEp')||{}).value||1));
  closeAll();
  if(c.item){
    // Already theirs: the app's own progress path, so a stale resume point is
    // cleared and finishing is noticed exactly as it is everywhere else.
    if(ep<=(c.item.ep||0)){toast(`Already saved up to Ep ${c.item.ep}`);return;}
    const prev=applyWatched(c.item.id,ep);
    const span=ep-((prev&&prev.ep)||0)>1?`Eps ${((prev&&prev.ep)||0)+1}–${ep}`:`Ep ${ep}`;
    showMWBar(`Marked <b>${span}</b> of ${schEsc(c.item.title)} watched`,'Undo',()=>{
      const x=anime.find(y=>y.id===c.item.id);
      if(x&&prev){x.ep=prev.ep;x.status=prev.status;touch(x);save();render();if(detailId===x.id)renderDetail();}
      toast('Undone');
    });
    return;
  }
  // New to the list: everything but the name comes from the database, and the
  // timestamp is now, because now is when they told us.
  const d=c.data||{};
  const done=!!(c.eps&&ep>=c.eps);
  const item={id:uid(),title:c.title,kind:'watch',status:done?'finished':'watching',
    ep,epTotal:c.eps||0,rating:0,fav:false,
    eps:d.eps||'',time:d.time||'',genre:d.genre||'',order:[],notes:d.notes||'',
    img:d.img||c.img||'',aniId:d.aniId||0,malId:d.malId||0,
    aniColor:d.aniColor||'',banner:d.banner||'',
    finAt:done?Date.now():undefined,upd:Date.now()};
  anime.unshift(item);
  dedupeAnime();save();render();
  try{setTimeout(fetchCovers,300);}catch(e){}
  showMWBar(`Added <b>${schEsc(c.title)}</b> — ${done?'finished':'up to Ep '+ep}`,'Undo',()=>{
    anime=anime.filter(a=>a.id!==item.id);save();render();toast('Undone');
  });
}

// ─── ANY LINK, UNDERSTOOD ───────────────────────────────────────────────────
// His instruction, 2026-12-06: "I could put absolutely any link and it'll adapt.
// It'll adapt to your list, et cetera, everything." So one function carries
// everything the app knows about addresses, and carries it without a key: it
// reads a link the way a person reads it -- which site, which show, which
// episode -- and then works out what that means for THIS list.
//
// What it can honestly see is the link. A tab on another site is cross-origin,
// so the browser will never let WatchList read the address bar of a page it
// opened; anyone who promises otherwise is promising a thing browsers do not do.
// Every smart part below therefore hangs off a link the person hands over, and
// off the time they were away, which is the one signal that crosses that wall.
const LINK_STRUCT=/^(watch|watching|anime|animes|series|serie|video|videos|tv|show|shows|title|titles|play|player|stream|streaming|v|w|en|detail|details|info|media|browse|home|episode|episodes|ep)$/i;
const LINK_EPQ=['ep','episode','e','epi','episodio','epnum','episode_number','num'];
// Words that decorate a show's name in an address without being part of it.
const LINK_NOISE=/\b(sub|subbed|dub|dubbed|raw|uncensored|uncut|hd|fhd|sd|1080p|720p|480p|movie|ova|ona|special|specials|english|japanese|vostfr)\b/ig;
function titleFromSlug(s){
  return String(s||'').replace(/\.(html?|php|aspx?)$/i,'')
    .replace(/[-_+]+/g,' ')
    .replace(/\b(ep|episode)\s*\d{1,4}\b/ig,'')
    .replace(LINK_NOISE,' ')
    .replace(/\b(19|20)\d{2}\b/g,' ')
    .replace(/\s+/g,' ').trim();
}
// Everything an address will tell you, in one object.
function readLink(raw){
  let u; try{u=new URL(normSrc(String(raw||'').trim()));}catch{return null;}
  if(!/^https?:$/.test(u.protocol))return null;
  const host=u.hostname.replace(/^www\./i,'').toLowerCase();
  const segs=u.pathname.split('/').filter(Boolean).map(x=>{try{return decodeURIComponent(x);}catch{return x;}});
  // The episode hides in four places across these sites, so look in all four.
  let ep=0;
  for(const k of LINK_EPQ){const v=u.searchParams.get(k); if(v&&/^\d{1,4}$/.test(v)){ep=+v;break;}}
  if(!ep)for(const x of segs){const m=/^(?:ep|episode|e)[-_]?(\d{1,4})$/i.exec(x)||/[-_](?:ep|episode)[-_](\d{1,4})$/i.exec(x); if(m)ep=+m[1];}
  if(!ep){const m=/[?&#](?:ep|episode)=(\d{1,4})\b/i.exec(u.hash||''); if(m)ep=+m[1];}
  // A bare trailing number is an episode only when something nameable precedes it,
  // or /anime/118541 (an id) reads as episode 118541.
  if(!ep&&segs.length>=2&&/^\d{1,4}$/.test(segs[segs.length-1])&&/[a-z]/i.test(segs[segs.length-2]||'')&&!looksOpaqueSeg(segs[segs.length-2]))ep=+segs[segs.length-1];
  // A search link carries the name in the query instead of the path.
  let q=''; for(const k of SEARCH_PARAMS){const v=u.searchParams.get(k); if(v&&String(v).trim()){q=String(v).trim();break;}}
  const show=segs.filter(x=>!LINK_STRUCT.test(x)&&!/^(?:ep|episode|e)[-_]?\d{1,4}$/i.test(x)&&!/^\d{1,4}$/.test(x)&&!/^(sub|dub|raw)$/i.test(x));
  const named=show.filter(x=>!looksOpaqueSeg(x));
  return {url:u.toString(),host,segs,show,named,
    slug:show.join('/'),
    ep,
    dub:/audio=dub/i.test(u.search)||/\bdub(bed)?\b/i.test(u.pathname),
    q, isSearch:!!q,
    titleGuess:q||titleFromSlug(named[named.length-1]||'')};
}
// Two titles are the same show when what is left after the decoration matches.
const LINK_STOP=/\b(the|a|an|of|and|season|part|cour|final|movie|series)\b/g;
function titleKey(s){
  return String(s||'').toLowerCase()
    .replace(/[‘’'"`:;!?,.()\[\]]/g,'')
    .replace(/\bs(\d{1,2})\b/g,' ').replace(/\b\d(?:nd|rd|st|th)\b/g,' ')
    .replace(LINK_STOP,' ').replace(/[^a-z0-9]+/g,' ').trim();
}
// Which show on the list is this address about? Every name we hold for a show
// gets a vote, including the one the site itself taught us.
function matchListTitle(guess){
  const g=titleKey(guess); if(g.length<3)return null;
  const gt=g.split(' ').filter(Boolean);
  let best=null,score=0;
  for(const a of anime){
    for(const cand of [a.title,a.titleEn,a.titleRo,a.titleNa,a.titleAlt,a.srcSlug&&String(a.srcSlug).replace(/[-_/]+/g,' ')]){
      const c=titleKey(cand); if(c.length<3)continue;
      let sc=0;
      if(c===g)sc=1;
      else if(c.indexOf(g)===0||g.indexOf(c)===0)sc=0.92-Math.abs(c.length-g.length)/Math.max(c.length,g.length)*0.25;
      else{const ct=new Set(c.split(' ')); const hit=gt.filter(t=>ct.has(t)).length;
           if(hit)sc=0.8*hit/Math.max(gt.length,ct.size);}
      if(sc>score){score=sc;best=a;}
    }
  }
  return score>=0.6?{item:best,score:+score.toFixed(2)}:null;
}
// A show this site has already been taught, found by the name the SITE uses.
function slugOwner(host,slug){
  const m=slugMap()[String(host||'').toLowerCase()]||{}, want=String(slug||'').toLowerCase();
  if(!want)return null;
  for(const id in m){ if(String(m[id]||'').toLowerCase()===want) return anime.find(a=>String(a.aniId)===id)||null; }
  return null;
}
// Is the name this site uses for this show something we KNOW, rather than
// something we guessed from the title? The difference is a page that loads and a
// confident 404.
function knownSlug(a,tpl){
  if(!a)return false;
  const host=srcHost(tpl); if(!host)return false;
  if(a.srcSlug&&srcHost(effectiveSource(a))===host)return true;
  return !!(a.aniId&&(slugMap()[host]||{})[String(a.aniId)]);
}
// THE ONE ENTRY POINT. Hand it any address and it does everything it can:
// learns the site's shape for every other show, learns what this site calls this
// show, advances the episode you were on, and -- when it is something you are not
// tracking at all -- offers to start tracking it at the episode you reached.
async function adoptLink(raw,opts){
  opts=opts||{};
  const L=readLink(raw);
  if(!L){toast('That doesn’t look like a web address');return null;}
  const tpl=templatizeSearchURL(L.url), siteName=serviceNameFromURL(tpl)||L.host;
  // 1. THE SITE. A template is worth more than the link that taught it: it is
  //    every other show on the same site, for free.
  let learnedSite=false;
  if(SRC_TOKEN_RE.test(tpl)){
    const same=customServices().find(s=>srcHost(s.url)===srcHost(tpl));
    if(!same){ if(addCustomService(siteName,tpl))learnedSite=true; }
    else if(!/\{(ep|ep2|ep3|episode)\}/i.test(same.url)&&/\{(ep|ep2|ep3|episode)\}/i.test(tpl)){
      // The site can reach an episode and what we had could only reach the show.
      writeCustomServices(customServices().map(s=>s.id===same.id?{...s,url:tpl}:s));
      learnedSite=true;
    }
    try{addSrcExample(L.url,'');}catch(e){}
  }
  // 2. THE SHOW. The site's own name for it is the strongest evidence, then the
  //    list, then the show the person was looking at when they pasted.
  let item=null;
  if(L.slug&&!L.isSearch)item=slugOwner(L.host,L.slug);
  if(!item&&L.titleGuess){const m=matchListTitle(L.titleGuess); if(m)item=m.item;}
  if(!item&&opts.fallback&&(!L.titleGuess||!L.named.length))item=opts.fallback;
  if(item){
    if(L.slug&&!L.isSearch){ item.srcSlug=L.slug; setLearnedSlug(item,L.slug,tpl); }
    try{save();}catch(e){}
    // 3. THE EPISODE. They are further along than the list thinks, and the link
    //    says so plainly -- whether or not they ever pressed a next button.
    if(L.ep&&kindOf(item)==='watch'&&L.ep>(item.ep||0)){ markWatchedPrompt(item.id,L.ep,item.title); }
    else toast(learnedSite?`Learned ${siteName} — “${item.title}” opens there now`:`Got it — “${item.title}” on ${L.host}`);
    return {item,host:L.host,ep:L.ep,learnedSite};
  }
  // 4. SOMETHING ELSE ENTIRELY. His case, in his words: they went off to a
  //    different show through the site, so offer to keep it instead of losing it.
  if(L.isSearch||!L.titleGuess){ toast(learnedSite?`Learned ${siteName}`:'Nothing to add from that link'); return null; }
  offerAddFromLink(L);
  return {item:null,host:L.host,ep:L.ep,learnedSite};
}
function offerAddFromLink(L){
  const nice=L.titleGuess.replace(/\s+/g,' ').trim().replace(/\b\w/g,c=>c.toUpperCase());
  showMWBar(`Add <b>${schEsc(nice)}</b>${L.ep?` — you’re on Ep ${L.ep}`:''}?`,'Add it',()=>{
    addFromSearch(nice,L.ep);
  },11000);
}
// The paste box on the Watch sheet. The clipboard is offered first because it is
// almost always already holding the link, but it is never required: the field is
// there whether or not the browser allows the read.
async function useWatchLink(){
  const el=document.getElementById('wtLink');
  const v=((el&&el.value)||'').trim();
  if(!v){ try{ if(navigator.clipboard&&navigator.clipboard.readText){
      const t=String(await navigator.clipboard.readText()||'').trim();
      if(/^https?:\/\//i.test(t)&&el){el.value=t;return;}   // show them what it will use first
    } }catch(e){}
    toast('Paste a link from the site you watch on'); if(el)try{el.focus();}catch(e){} return; }
  const target=watchTarget;
  closeAll();
  adoptLink(v,{fallback:target});
}
// Back from a long session on a site, and nothing on this show moved. The likeliest
// reason is the one he described: they watched something else over there.
function offerPinPaste(id){
  const a=anime.find(x=>x.id===id); if(!a)return;
  showMWBar(`Found <b>${schEsc(a.title)}</b>? Paste its address and Watch opens the episode itself next time.`,'Paste',async()=>{
    let t=''; try{ t=await navigator.clipboard.readText(); }catch(e){}
    t=String(t||'').trim();
    // No clipboard, or nothing in it: the box is the same job done by hand, so
    // open it rather than report a failure the person cannot act on.
    if(!/^https?:\/\//i.test(t)){ try{openDetail(id);togglePin();}catch(e){} toast('Copy the address from the site, then paste it in the box',5000); return; }
    if(!pinURL(a,t)){ toast('That doesn\u2019t look like a website address'); return; }
    if(typeof detailId!=='undefined'&&detailId===id){try{renderDetail();}catch(e){}}
    toast(/\{ep\}/i.test(a.srcUrl||'')?`Pinned \u2014 Watch opens ${a.title} here from now on`:'Pinned for this show');
  },14000);
}
function offerStrayWatch(src){
  showMWBar(`Watched something else on <b>${schEsc(srcLabel(src||'')||'that site')}</b>?`,'Add it',()=>{
    openWatchedLog('');
  },10000);
}
// Build this title's URL for a custom service. A template with tokens gets them
// filled; a known site gets its real search address; anything else opens as it is.
function customServiceURL(s,a,ep){
  const _e=(ep>0)?ep:(watchEpisode(a)||1);   // the episode that was tapped, else the next one

  // {anilistid} filled from a show that has none is an empty string in the middle
  // of an address: /watch/blue-box--episode-3, which is a 404 that looks like a
  // result. A show you typed in by hand has no id until the database lookup has
  // run, so it goes to the front of the site rather than to a broken page.
  if(/\{(anilistid|malid)\}/i.test(s.url)){
    const need=/\{anilistid\}/i.test(s.url)?!a.aniId:!a.malId;
    if(need){
      // The front page of the site: opening the show's page already looks the number up,
      // so this is only a show that has not been matched to the database yet.
      try{return new URL(s.url.replace(/\{[^}]+\}/g,'x')).origin+'/';}catch(e){}
    }
  }
  if(SRC_TOKEN_RE.test(s.url)){
    // A {slug} template is only ever as good as the name this site uses for THIS
    // show. Deriving one from the title is how you get a confident 404 -- and the
    // default everyone starts on is exactly that case, because nobody has taught
    // it anything yet. So when nothing authoritative is known, send them to the
    // site's own search, where a person looking for it by hand would have gone.
    // One visit, one paste, and this show is exact here forever after.
    if(/\{slug/i.test(s.url)&&!knownSlug(a,s.url)){
      const r=siteRuleFor(s.url); if(r)return fillSourceTokens(r,a,_e);
    }
    return fillSourceTokens(s.url,a,_e);
  }
  const rule=siteRuleFor(s.url);
  if(rule)return fillSourceTokens(rule,a,_e);
  return fillURL(s.url,a);
}
let watchTarget=null, watchOpts=[];
// THE DEFAULT, FOR EVERYONE (2026-12-06). He asked for one link set centrally so
// that somebody who has added nothing still presses Watch and arrives somewhere,
// and gave the link himself. It is shipped rather than published because a cloud
// record needs his admin token to write and a person with no network gets nothing
// from it; anything he publishes later overrides this without a deploy.
//
// The shape is the one the site actually uses -- /watch/<its id>/<its name>?ep=N --
// so once this show is known here, every episode of it is one tap and exact. Until
// then customServiceURL sends it through the site's own search instead of building
// an address out of a guess.
// Anistream, since 2026-12-08, because its address is built from things this app
// already holds: /watch/attack-on-titan-16498-episode-1 is the title and the
// show's AniList id. Miruro addressed every show by an id of its own, so Watch
// could only ever reach its search page and the episode needed a paste per show.
// Miruro still works for anybody who pastes it (the site rule is untouched).
const DEFAULT_SRC={name:'Anistream',url:'https://anistream.one/watch/{slug}-{anilistid}-episode-{ep}'};
// The network-wide default: whatever he has published, or the shipped one. Not on
// the native build, where an App Store rule -- not a preference -- says a shipped
// app must not present third-party sources.
function netSources(){
  if(IS_NATIVE)return [];
  // A published source only counts if pressing Watch can land on the SHOW. The
  // list published on 2026-12-07 was one bare home page -- no tokens, and no
  // rule here for how that site spells a search -- so every
  // tap opened a front door and left the person to search by hand. That is the
  // complaint he reported, arriving through the default itself. When what is
  // published cannot reach a title, the shipped default stands in until he
  // publishes one that can (a search URL, the way he sent miruro's).
  const pub=adminSources().filter(srcReachesTitle);
  return pub.length?pub:[DEFAULT_SRC];
}
// Can this source be turned into an address for one particular show? Either it
// carries tokens of its own, or this app knows how that site spells a search.
// AND WHETHER IT CAN BE PLAYED HERE, which is a stricter question. The in-app
// player needs an address that names the EPISODE; a front door has nothing to
// play. This used to be answered by "is it one of WATCH_PRESETS", and with the
// built-in list gone (his instruction, 2026-12-06) that is always false -- so
// every source set, a bare home page included, was treated as a site of the
// person's own and framed: a blank rectangle, an eight-second wait, and the
// browser anyway. The question was never which list an address came from.
function srcPlayable(u){ try{ return !!String(u||'').trim()&&SRC_TOKEN_RE.test(String(u)); }catch(e){ return false; } }
function srcReachesTitle(s){
  try{ return !!s && !!s.url && (SRC_TOKEN_RE.test(s.url) || !!siteRuleFor(s.url)); }catch(e){ return false; }
}
// Only the two that answer "will this cost me anything?". Everything else is
// said by the heading the row sits under.
const WT_TAG={free:['Free','wt-t-free'],sub:['Subscription','wt-t-sub']};
function renderWatch(){
  const a=watchTarget, box=document.getElementById('watchBody'); if(!a||!box)return;
  const streams=a.streams||[];
  const prio=s=>{const k=s.site.toLowerCase();return subHas(k)?0:(s.free?1:2);};
  const avail=streams.slice().sort((x,y)=>prio(x)-prio(y)).map(s=>{const k=s.site.toLowerCase();return {label:s.site,url:s.url,site:k,kind:subHas(k)?'mine':(s.free?'free':'sub'),exact:true};});
  // THE SERVICE'S OWN ADDRESS FOR THE NEXT EPISODE, when AniList has one. Watch
  // itself only uses it when that service is the chosen source (it will not
  // overrule a setting), so without this row the link was known and never shown.
  // It lists beside the other official links and changes nothing about where
  // Watch goes.
  try{
    const _ep=watchEpisode(a)||((+a.ep||0)+1), _eu=a.epUrl&&a.epUrl[_ep];
    if(_eu){
      const _nm=serviceNameFromURL(_eu);
      if(_nm&&!isHiddenSrc(_nm))avail.unshift({label:_nm+' \u00b7 Ep '+_ep,url:_eu,site:_nm.toLowerCase(),kind:subHas(_nm.toLowerCase())?'mine':'sub',exact:true});
    }
  }catch(e){}
  // HIS OWN SITE TRAVELS WITH HIM, on every build. The public v1 used to drop
  // custom sites -- "the official links and the free-to-watch presets are the whole
  // of its where-to-watch" -- and with the presets gone that left the public app,
  // which is the one everybody uses, with nothing at all. His instruction
  // (2026-12-06) is the other way round: "just keep it as a smart link thing ONLY,
  // then they can put wtv they want and itll work 100%". A site the person typed in
  // themselves is not third-party curation; it is the feature.
  //
  // What stays public-excluded is `reco` below: the network-wide list somebody else
  // publishes. That is the curation the split exists for.
  const mine=customServices().map(s=>({label:s.name,url:customServiceURL(s,a),site:s.name.toLowerCase(),kind:'yours',exact:false}));
  // Admin-recommended services (network-wide picks) — templated like a custom
  // service so tokens/search paths fill in the same way. Skipped if the admin's
  // pick is a service the member already added by hand (no duplicate row).
  const mineKeys=new Set(customServices().map(s=>srcKey(s.name)));
  // Admin-recommended (network-wide) sources are a WEB-only surface. The native app
  // must not present unofficial third-party sources (App Store policy), so on iOS this
  // stays empty and the "Recommended" section never renders — the two-version split.
  // HIS PUBLISHED SOURCE IS THE DEFAULT FOR EVERYONE, which is what he asked for:
  // one link, set centrally, for people who have not added their own. It stays out
  // of the native app -- an App Store build must not present third-party sources,
  // and that is the part of the split that is about a rule rather than a preference.
  const reco=netSources().filter(s=>!mineKeys.has(srcKey(s.name))).map(s=>({label:s.name,url:customServiceURL(s,a),site:s.name.toLowerCase(),kind:'reco',exact:false}));
  const cat=WATCH_PRESETS.map(p=>({label:p.name,url:fillURL(p.url,a),site:p.name.toLowerCase(),kind:'search',exact:false}));
  // Hidden sources are gone from every show; renames apply everywhere at once.
  const dress=list=>list.filter(o=>!isHiddenSrc(o.label)).map(o=>({...o,label:srcLabel(o.label)}));
  const myShown=dress(mine), recoShown=dress(reco), availShown=dress(avail), catShown=dress(cat);
  watchOpts=myShown.concat(recoShown,availShown,catShown);
  // A tag on every row is a tag on nothing: when all six say something, none of
  // them is read. The only thing a tag decides here is whether watching costs
  // money, so that is the only thing it says -- and the section heading already
  // tells you whose a row is. Same for the second line: "straight to the show" on
  // five rows out of six is furniture, so only the rows that CANNOT go straight
  // there speak up.
  // ...and a line that says the same thing under every row says nothing: it is
  // there to tell two rows apart, so it appears only when there is a row to be
  // told apart FROM.
  const mixed=()=>watchOpts.some(o=>o.exact)&&watchOpts.some(o=>!o.exact);
  const row=(o,i)=>{const tag=WT_TAG[o.kind]||null;
    return `<button class="wt-opt${sitePref()===o.site?' on':''}" onclick="watchOpen(${i})">
    <div class="wt-main"><div class="wt-name">${escH(o.label)}</div>${(!o.exact&&mixed())?'<div class="wt-sub">opens a search for the title</div>':''}</div>
    ${tag?`<span class="wt-tag ${tag[1]}">${tag[0]}</span>`:''}
    ${icon('chevron-right','wt-go')}</button>`;};
  const sec=(label,items,off)=>items.length?`<div class="dt-label" style="margin-top:12px">${label}</div>`+items.map((o,i)=>row(o,off+i)).join(''):'';
  // ANY LINK, AND IT ADAPTS. The one place in the app where the link engine is
  // offered rather than waited for: paste the page you are on and it learns the
  // site, learns what that site calls this show, and picks up the episode you
  // reached. It sits last because it is the repair, not the route.
  const pasteBox=`<div class="wt-paste">
    <div class="wt-paste-h">Watching somewhere else?</div>
    <p class="wt-paste-p">Paste the page you\u2019re on. It learns the site, remembers where this show lives there, and picks up the episode you reached.</p>
    <div class="wt-paste-row">
      <input id="wtLink" class="wt-paste-in" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste a link" onkeydown="if(event.key==='Enter')useWatchLink()">
      <button class="wt-paste-go" onclick="useWatchLink()">Use link</button>
    </div>
    <button class="wt-noLink" onclick="closeAll();setTimeout(()=>openWatchedLog(''),240)">No link? Say what you watched instead</button>
    </div>`;
  // Native nudge: with no services ticked, the "Open in ___" routing has nothing to
  // prefer — point them to My Services so it can open the apps they already pay for.
  // AN EMPTY SHEET IS THE BUG HE REPORTED, so when there is nothing to show at all
  // the sheet IS the invitation: one button, straight to the place you add a site.
  // With the built-in list gone this is what a new person meets, and it has to read
  // as the first step rather than as a dead end.
  if(!myShown.length&&!recoShown.length&&!availShown.length&&!catShown.length){
    watchOpts=[];
    box.innerHTML=`<p class="ai-desc">Add the site you watch on, once. After that, <b>${escH(a.title)}</b> and everything else opens there in a tap.</p>`
      +`<button class="wt-nudge" onclick="closeAll();setTimeout(()=>openSources(0),260)">${icon('plus')} Add a site</button>`
      +pasteBox;
    return;
  }
  const nudge=(IS_NATIVE&&!myServices().length)?`<button class="wt-nudge" onclick="closeAll();setTimeout(()=>openSources(1),260)">${icon('film')}<span>Set up <b>My services</b> — so WatchList opens shows in the apps you already pay for.</span></button>`:'';
  box.innerHTML=`<p class="ai-desc">Where do you want to watch <b>${escH(a.title)}</b>? Tap one and it remembers — next time it opens there automatically.</p>`
    +nudge
    +sec(myShown.length?'Your services':'',myShown,0)
    +sec(recoShown.length?'Recommended':'',recoShown,myShown.length)
    +sec(availShown.length?'Available now — official':'',availShown,myShown.length+recoShown.length)
    +sec('Free — search',catShown,myShown.length+recoShown.length+availShown.length)
    +(availShown.length||myShown.length||recoShown.length?'':'<p class="ai-desc" style="margin-top:8px">Nothing here yet. Your services start hidden, so tap <b>Sources</b> in the bottom bar to unhide the ones you use or add your own.</p>')
    +pasteBox;
}
// ─── IN-APP PLAYER ──────────────────────────────────────────────────────────
// Plays inline ONLY where the host publishes an embed API and licenses it —
// which in practice means YouTube (Muse Asia, Ani-One and other rights-holders
// stream full episodes there; see FREE_SITES). Everything else opens
// externally, and that is not a policy choice we could code around: Crunchyroll,
// Netflix, Hulu and Max all send X-Frame-Options/frame-ancestors that make an
// iframe render blank. Embedding is a permission, not a technique.
// Returns the video id for a YouTube URL, or '' for anything else.
function ytId(url){
  try{
    const u=new URL(url);
    const h=u.hostname.replace(/^www\./,'');
    if(h==='youtu.be')return u.pathname.slice(1).split('/')[0]||'';
    if(!/(^|\.)youtube(-nocookie)?\.com$/.test(h))return '';
    if(u.pathname==='/watch')return u.searchParams.get('v')||'';
    const m=u.pathname.match(/^\/(embed|v|shorts|live)\/([^/?#]+)/);
    return m?m[2]:'';
  }catch(e){return '';}
}
// Your own media server — Jellyfin, Plex, Emby — is on your network, serves your
// own library, and doesn't block framing. That's the other genuinely embeddable
// case, and private addressing is what makes the rule safe: a public streaming
// site can never be at 192.168.x or *.local, so this can't become a way to frame
// arbitrary sites.
function isPrivateHost(h){
  h=(h||'').toLowerCase();
  return h==='localhost'||/\.local$|\.lan$|\.home$/.test(h)
    ||/^127\./.test(h)||/^10\./.test(h)||/^192\.168\./.test(h)
    ||/^172\.(1[6-9]|2\d|3[01])\./.test(h);
}
// Returns a URL safe to play inline, or '' meaning "open it in the browser".
// Deliberately an allowlist: embedding is a permission the host grants, and the
// absence of a blocking header is not the same as permission.
function embedTarget(url){
  const id=ytId(url);
  if(id)return 'https://www.youtube-nocookie.com/embed/'+encodeURIComponent(id)+'?autoplay=1&rel=0&playsinline=1&enablejsapi=1';
  let u; try{u=new URL(url);}catch{return '';}
  if(isPrivateHost(u.hostname))return url;                       // your own server
  if(/(^|\.)archive\.org$/.test(u.hostname))                     // public-domain library
    return url.replace('/details/','/embed/');
  return '';
}
function openYT(target,label){
  const v=document.getElementById('ytView'),f=document.getElementById('ytFrame'),t=document.getElementById('ytTitle');
  // THE OFFICIAL APP NEVER FRAMES ANOTHER SITE. embedTarget() can hand this a
  // private host or an archive.org page, and a custom source is whatever somebody
  // typed in. On the web that is a browser doing browser things. Shipped as an
  // App Store binary it is the app presenting another site's video in its own
  // chrome, which is what a review or a rights-holder complaint lands on. The
  // native build hands off instead: same destination, their browser, their
  // session. The web build is untouched.
  // and the public web build hands off for the same reason the native one does:
  // v1 presents no video in its own chrome, it points at who has the licence.
  if(target&&((typeof IS_NATIVE!=='undefined'&&IS_NATIVE)||(typeof V1_PUBLIC!=='undefined'&&V1_PUBLIC))){ openExternal(target); return true; }
  if(!v||!f||!target)return false;
  if(t)t.textContent=label||'Watch';
  // Same sandbox the main player uses. embedTarget() can hand this a private
  // host or an archive.org page, not just YouTube, and this frame was the one
  // place a framed site could still open tabs or navigate the whole app away.
  f.innerHTML='<iframe src="'+escH(target)+'" title="'+escH(label||'Watch')+
    '" sandbox="'+frameSandbox(target)+'"'+
    ' allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="no-referrer"></iframe>';
  v.classList.add('on');
  return true;
}
// Tearing the iframe down on close stops playback and frees the player —
// leaving it mounted keeps audio running behind the list.
function closeYT(){
  const v=document.getElementById('ytView'),f=document.getElementById('ytFrame');
  if(v)v.classList.remove('on');
  if(f)f.innerHTML='';
}
function watchOpen(i){
  const o=watchOpts[i],a=watchTarget;if(!o||!a)return;
  setSitePref(o.site);
  // Exact-match links only: a search-preset URL isn't a video, so never embed it.
  // Your own server is the exception — its search page IS the app.
  let tgt='';
  try{tgt=(o.exact||isPrivateHost(new URL(o.url).hostname))?embedTarget(o.url):'';}catch{}
  if(tgt){closeAll();openYT(tgt,a.title);return;}
  // Leaving the app — start the clock so progress still gets tracked.
  armExternalWatch(a,watchEpisode(a)||1);
  openExternal(o.url);closeAll();toast(`Opening ${o.label}…`);
}

// ═══ FRIENDS — recommend shows to friends (public web build only) ════════════
// No accounts: each person has a random "friend code" (a shareable bearer token).
// You add friends by their code, then push show recommendations (+ an optional
// note) to their code's mailbox on the worker. They pull it and the shows appear
// in a "Your Friends Recommend" row, tinted in the sender's colour, note attached.
// All localStorage + the KV mailbox. Gated to the web build (mirrors party=app).
const FRIEND_COLORS=['#ff6b6b','#4dabf7','#51cf66','#ffd43b','#cc5de8','#20c997','#ff922b','#f783ac','#748ffc','#a9e34b'];
function friendColor(code){let h=2166136261;const s=String(code||'');for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return FRIEND_COLORS[(h>>>0)%FRIEND_COLORS.length];}
function myFriendCode(){try{let c=localStorage.getItem('friend_code');if(!c||!/^[A-Za-z0-9]{10,64}$/.test(c)){c=(Math.random().toString(36).slice(2)+Math.random().toString(36).slice(2)+Date.now().toString(36)).replace(/[^A-Za-z0-9]/g,'').slice(0,16);while(c.length<12)c+='7';localStorage.setItem('friend_code',c);try{_mintedNow.add('friend_code');}catch(e){}}return c;}catch{return '';}}
function myFriendName(){try{return localStorage.getItem('friend_name')||localStorage.getItem('party_name')||'';}catch{return '';}}
function setMyFriendName(n){try{localStorage.setItem('friend_name',String(n||'').slice(0,40));}catch{}}
function friendsList(){try{const a=JSON.parse(localStorage.getItem('friends')||'[]');return Array.isArray(a)?a:[];}catch{return [];}}
function saveFriends(a){try{localStorage.setItem('friends',JSON.stringify(a.slice(0,200)));}catch{}}
// Pending outgoing requests (I asked them) + handled message ids (so accepts/reqs
// aren't processed twice). Incoming requests live in memory (friendReqs), pulled.
function friendsOut(){try{const a=JSON.parse(localStorage.getItem('friend_out')||'[]');return Array.isArray(a)?a:[];}catch{return [];}}
function saveFriendsOut(a){try{localStorage.setItem('friend_out',JSON.stringify(a.slice(0,200)));}catch{}}
function frHandled(){try{const a=JSON.parse(localStorage.getItem('fr_handled')||'[]');return Array.isArray(a)?a:[];}catch{return [];}}
function addFrHandled(id){try{const a=frHandled();if(!a.includes(id)){a.push(id);localStorage.setItem('fr_handled',JSON.stringify(a.slice(-500)));}}catch{}}
let friendReqs=[];   // pending incoming requests [{id,from:{code,name},at}]
// Friending is now a two-sided request: this posts a request to their mailbox and
// marks it pending. They accept → an 'accept' comes back and both sides add each other.
// From the admin roster: one tap instead of a code read out over Messages.
async function adminAddFriend(code,name,btn){
  if(btn){btn.disabled=true;btn.textContent='Sending\u2026';}
  let err='';
  try{ err=await sendFriendRequest(code,name); }catch(e){ err='Network error, try again.'; }
  if(err){
    toast(err);
    if(btn){btn.disabled=false;btn.innerHTML=icon('plus')+' Add friend';}
    return;
  }
  toast('Request sent to '+(name||'them'));
  try{renderFriends();}catch(e){}
  try{loadMembers();}catch(e){}          // the row becomes "requested"
}
async function sendFriendRequest(code,name){
  code=String(code||'').trim();
  if(!/^[A-Za-z0-9]{10,64}$/.test(code))return "That doesn't look like a friend code.";
  if(code===myFriendCode())return "That's your own code.";
  if(friendsList().some(f=>f.code===code))return "You're already friends.";
  let out=friendsOut().filter(f=>f.code!==code);out.push({code,name:String(name||'').slice(0,40)});saveFriendsOut(out);
  try{
    const from={code:myFriendCode(),name:myFriendName()||'A friend'};
    const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'fr_send',to:code,from})});
    const j=r.ok?await r.json():{};
    if(!j.ok)return "Couldn't send — double-check the code.";
  }catch(e){return "Network error — try again.";}
  return '';
}
function removeFriend(code){saveFriends(friendsList().filter(f=>f.code!==code));renderFriends();}
function cancelOutgoing(code){saveFriendsOut(friendsOut().filter(f=>f.code!==code));renderFriends();}
