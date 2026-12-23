// Wide enough for both? Then the detail is a pane, not a takeover — and the
// class has to go on before the sheet opens, so the list narrows in the same
// frame the panel slides in rather than jumping afterwards.
function twoPaneOK(){try{return matchMedia('(min-width:1200px)').matches;}catch(e){return false;}}
// Moments: lines you keep from a chapter or episode, each tagged with where you
// were and when. The note above is one block about the title; these are the
// things worth finding again, kept in order. They live on the item, so they
// travel with it through sync and backup.
function momentsHTML(a){
  const read=kindOf(a)==='read', unit=read?'Ch ':'Ep ';
  const list=Array.isArray(a.hl)?a.hl:[];
  const rows=list.map(m=>{
    const d=new Date(m.at||0), when=isNaN(d)?'':d.toLocaleDateString(undefined,{month:'short',day:'numeric'});
    const tag=(m.ch>0?unit+m.ch+' · ':'')+when;
    return `<div class="dt-moment"><span class="dt-moment-tag">${schEsc(tag)}</span><span class="dt-moment-txt">${schEsc(m.t)}</span>`
      +`<button class="dt-moment-x" aria-label="Remove this moment" onclick="delMoment('${a.id}','${m.id}')">\u00d7</button></div>`;
  }).join('');
  return `<div class="dt-label">Moments</div>
    ${rows?`<div class="dt-moments">${rows}</div>`:''}
    <div class="dt-moment-add">
      <input class="ai-prompt-in" id="dtMomentIn" maxlength="280" placeholder="${read?'A line worth keeping from this chapter':'A moment worth keeping from this episode'}"
        onkeydown="if(event.key==='Enter'){event.preventDefault();addMoment('${a.id}');}">
      <button class="parse-btn" style="flex:0 0 auto;width:auto;padding-left:16px;padding-right:16px" onclick="addMoment('${a.id}')">Save</button>
    </div>`;
}
function addMoment(id){
  const a=anime.find(x=>x.id===id); if(!a)return;
  const el=document.getElementById('dtMomentIn'); if(!el)return;
  const t=el.value.trim().slice(0,280); if(!t)return;
  if(!Array.isArray(a.hl))a.hl=[];
  a.hl.push({id:uid(),t,ch:Math.max(0,+a.ep||0),at:Date.now()});
  a.upd=Date.now();
  save(); openDetail(id);
  toast('Moment saved');
}
function delMoment(id,mid){
  const a=anime.find(x=>x.id===id); if(!a||!Array.isArray(a.hl))return;
  a.hl=a.hl.filter(m=>m.id!==mid); a.upd=Date.now();
  save(); openDetail(id);
}
// Write a note without leaving the card you thought of it on.
function editNote(id){
  const a=anime.find(x=>x.id===id); if(!a)return;
  const view=document.getElementById('dtNote'), box=document.getElementById('dtNoteEdit'), ta=document.getElementById('dtNoteIn');
  if(!view||!box||!ta)return;
  ta.value=String(a.notes||'');
  view.style.display='none'; box.style.display='';
  try{ta.focus({preventScroll:true});ta.setSelectionRange(ta.value.length,ta.value.length);}catch(e){}
}
function cancelNote(){
  const v=document.getElementById('dtNote'), b=document.getElementById('dtNoteEdit');
  if(b)b.style.display='none'; if(v)v.style.display='';
}
function saveNote(id){
  const a=anime.find(x=>x.id===id); if(!a)return;
  const ta=document.getElementById('dtNoteIn'); if(!ta)return;
  const v=ta.value.trim();
  if(v===String(a.notes||'').trim()){cancelNote();return;}
  a.notes=v; a.upd=Date.now();
  save(); openDetail(id);
  toast(v?'Note saved':'Note cleared');
}
// A show with no AniList number can only be sent to a search, because the
// default address is built from that number. Opening the show is the moment to
// get it: a lookup in the background, once per show per visit, so it is there
// before Watch is pressed and the press itself stays inside the gesture.
const _aniIdAsked=new Set();
async function learnAniId(a){
  if(!a||a.aniId||kindOf(a)!=='watch'||_aniIdAsked.has(a.id))return;
  _aniIdAsked.add(a.id);
  const typed=a.title;
  try{
    const q=`{a:Page(perPage:1){media(search:${JSON.stringify(typed)},type:ANIME){id idMal title{romaji english native}}}}`;
    const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:q})});
    const d=await r.json();
    const m=(d&&d.data&&d.data.a&&d.data.a.media||[])[0];
    // The list may have been replaced while this was away (a cloud pull): write to
    // the record that is in the list now, not the one this started with.
    try{const live=(typeof anime!=='undefined')&&anime.find(x=>x&&x.id===a.id);if(live)a=live;}catch(e){}
    if(!m||a.aniId)return;
    const names=[m.title&&m.title.english,m.title&&m.title.romaji,m.title&&m.title.native].filter(Boolean);
    if(!names.some(n=>titleLooksRight(n,typed)))return;   // a lead is not an answer
    a.aniId=m.id; if(m.idMal&&!a.malId)a.malId=m.idMal;
    try{rememberNames(a,names);}catch(e){}
    try{save();}catch(e){}
  }catch(e){ _aniIdAsked.delete(a.id); }   // the request failed, which is not an answer: ask again next time
}
function openDetail(id){
  return _openDetailReal(id);
}
function _openDetailReal(id){
  if(detailId!==id){_epsAll=0;_epsFocus=0;}   // a new show starts with the windowed strip
  if(recSel){if(recSel.has(id))recSel.delete(id);else recSel.add(id);updateRecSelBar();render();return;}   // selection mode: tap toggles
  detailId=id;
  const it=anime.find(a=>a.id===id);setAmbient(it?titleAccent(it):'');
  try{hydrateOne(it);}catch(e){}   // pull this title's offloaded art on demand
  try{learnAniId(it);}catch(e){}   // so Watch has its address by the time it is pressed
  renderDetail();
  const sh=document.getElementById('detailSheet');if(sh)sh.scrollTop=0;
  openSheet('detailSheet');
}
let _dtRAF=0;
function onDetailScroll(){
  if(_dtRAF)return;
  _dtRAF=requestAnimationFrame(()=>{
    _dtRAF=0;
    const sh=document.getElementById('detailSheet');if(!sh)return;
    const img=sh.querySelector('.dt-banner-img'),bn=sh.querySelector('.dt-banner');
    if(img)img.style.transform='translateY('+(sh.scrollTop*0.4).toFixed(1)+'px) scale(1.05)';
    if(bn)bn.style.opacity=Math.max(0,1-sh.scrollTop/320).toFixed(2);
  });
}
function renderDetail(){
  if(_hidden()){_detailDirty=true;return;}
  const a=anime.find(x=>x.id===detailId);if(!a)return;
  const read=kindOf(a)==='read';
  // The artwork carries the progress. A translucent wash of the title's own
  // accent rises from the bottom of the poster to how far in you are, with a
  // bright line at the waterline — so "where am I in this" is answered by the
  // biggest, most recognisable thing on the screen before you read a number.
  const _pw=Math.max(0,Math.min(1,prog(a)));
  const _lvl=(a.epTotal&&_pw>0)?`<div class="dt-level${_pw>=1?' full':''}" style="height:${(_pw*100).toFixed(1)}%"></div>`:'';
  const cover=`<div class="dt-cover-wrap">`+(a.img
    ?`<img loading="lazy" class="dt-cover" decoding="async" src="${escH(pxSrc(a.img))}" alt="" onerror="artFallback(this,${JSON.stringify(String(a.title||'?')).replace(/"/g,'&quot;')},'dt-cover-ph');coverBroke('${jsq(a.id)}')">`
    :`<div class="dt-cover-ph">${((a.title||'?').trim()[0]||'?').toUpperCase().replace(/['"<&]/g,'?')}</div>`)+_lvl+`</div>`;
  // per-title banner header + accent tint (scoped to this sheet only, never the global chrome)
  const art=titleBg(a);
  // THE SAME LIGHT AS THE CARD YOU TAPPED TO GET HERE.
  // The home hero is lit in the show's own colour and this page was not, so
  // opening a title went from a frame with a light in it to a flat one — the
  // kind of seam you feel without being able to name. Same two layers, same
  // colour off the same record, and both collapse to nothing when AniList
  // never sent one. The scrim stays where it is and still owns the darkening;
  // the grade only ever adds.
  // THE HEADER IS NOT A LETTERBOX, SO IT CANNOT BE FED LETTERBOX ART.
  // On a phone this frame is full-bleed and 360px tall — near enough square —
  // and it was being handed the 1900×400 banner, so it showed about a quarter
  // of its width: whatever happened to be in that quarter, which for most shows
  // is sky. Same mistake the home hero made, on the next surface along, and the
  // same fix: the tall frame gets the key visual, the wide one keeps the banner,
  // and one <picture> lets the browser fetch only the shape it is showing.
  const _kv=safeImg(keyVisual(a));
  const _wide=art||_kv, _tall=_kv||art;
  // The header class follows what is DRAWN, not what is stored. A title with a
  // cover and no wide banner still gets the picture header (from the cover), and
  // it used to be laid out as if it had none: title, meta and Favorite sat at
  // the top of the page, underneath the picture, where nobody could see them.
  const bannerHTML=_wide?`<div class="dt-banner" style="${accentVars(a)}"><picture class="hero-art">${(_tall&&_tall!==_wide)?`<source media="(orientation:portrait) and (max-width:759px)" srcset="${escH(_tall)}">`:''}<img class="dt-banner-img" decoding="async" src="${escH(_wide)}" loading="lazy" alt="" onerror="this.closest('.dt-banner').remove()"></picture><div class="hero-grade"></div><div class="dt-banner-scrim"></div><div class="hero-grain"></div></div>`:'';
  // Watch/Plan/Done/Drop reads wrong on a manga. Same four states, said the way
  // that kind of thing is actually talked about.
  const stLabel=st=>statusLabel(st,read);
  const statusBtns=Object.keys(STATUS_META).map(s=>
    `<button class="dpick${a.status===s?' on-'+s:''}" onclick="setDetailStatus('${s}')">${STATUS_META[s].icon} ${stLabel(s)}</button>`).join('');
  const p=prog(a);
  const _res=resumeAt(a);
  // No "Episode progress" heading any more. The poster shows the fill, the pill
  // says what's left and this row is plainly a counter — a label above it was
  // the third thing on screen naming the same fact. The resume note went too:
  // the Continue button underneath already says "Resume Ep 5 at 12:04".
  // A film is watched or it is not: no counter, no episode list, no seasons.
  const _film=a.fmt==='movie'&&isLive(a);
  const progHTML=_film?'':`<div class="prog-row">
      <button class="prog-btn" onpointerdown="epHoldStart(-1,event)" onclick="event.preventDefault()" aria-label="One fewer episode">−</button>
      <div class="prog-mid">
        <div class="prog-num">${a.ep||0}${a.epTotal?` <span>/ ${a.epTotal}</span>`:''}</div>
      </div>
      <button class="prog-btn" onpointerdown="epHoldStart(1,event)" onclick="event.preventDefault()" aria-label="One more episode">＋</button>
    </div>`;
  // Out of ten, as numbers. Five stars asks "how many stars" and gets a shrug at
  // 3; a number is the thing people already say out loud about a show.
  // Tenths. A phone-width track gives each stop about three pixels, so landing on
  // a round number by aim alone is not realistic — which is why every whole
  // number is a detent: the value snaps to it from within a tenth either side.
  // You get 8 when you meant 8, and 8.3 when you meant 8.3.
  const _rv=+(a.rating||0);
  const stars=`<div class="dt-label">Your rating</div>`+
    `<div class="rate-row"><span class="rate-out${_rv?'':' none'}" id="rateVal">${_rv?fmtRate(_rv):'\u2014'}</span>`+
      `<span class="rate-max">/ 10</span>`+
      `${_rv?`<button class="rate-clear" onclick="setRating(0)">Clear</button>`:''}</div>`+
    `<input class="rate-range" type="range" min="0" max="10" step="0.1" value="${_rv}"
       aria-label="Your rating out of 10"
       oninput="rateSlide(this.value)" onchange="setRating(this.value)">`+
    `<div class="rate-ends"><span>0</span><span>5</span><span>10</span></div>`+
    (a.r10from5?`<p class="ai-desc rate-was">Carried over from ${starWas(a)} out of five. Move it to say what it really is.</p>`:'');
  const chips=genresOf(a).map(g=>`<span class="chip">${g}</span>`).join('');
  // A filled colour slab in front of every line, at the same weight whether the
  // line mattered or not, made this read as a table of labels rather than an
  // order to follow. It is a run down the page now: one rule, a dot per stop, the
  // step in normal type, and what the step costs you sitting quietly at the end.
  // The kind is only called out when it is NOT the ordinary case.
  //
  // `text` used to be interpolated raw. It comes from the Edit form, from AI
  // autofill and from a pasted import — and friends.html renders a FRIEND's list
  // through this same code, so a title's watch order was a way into someone
  // else's page. It is escaped.
  const li=(step,strip)=>{
    const s=step.toLowerCase();
    let cls='ob-tv',lbl='TV';
    if(s.startsWith('skip:')){cls='ob-skip';lbl='SKIP';}
    else if(s.startsWith('key:')){cls='ob-key';lbl='KEY';}
    else if(s.startsWith('ova:')){cls='ob-ova';lbl='OVA';}
    else if(s.startsWith('movie:')){cls='ob-movie';lbl='FILM';}
    else if(s.startsWith('special:')||s.startsWith('web:')||s.startsWith('live action:')){cls='ob-special';lbl='SPEC';}
    let text=step.replace(/^[^:]+:\s*/,'');
    if(strip)text=text.replace(/\s*—\s*side film.*$/i,'');
    // "Season 2 (Zoku) — 13 eps" is a step and a cost; they are not the same
    // thing and should not be the same colour.
    const parts=String(text).split(/\s+[—–-]\s+/);
    const head=parts.shift()||text, tail=parts.join(' — ');
    return`<li class="order-item ${cls}"><span class="order-dot" aria-hidden="true"></span>`
      +`<span class="order-t">${schEsc(head)}</span>`
      +(lbl!=='TV'?`<span class="order-k">${lbl}</span>`:'')
      +(tail?`<span class="order-d">${schEsc(tail)}</span>`:'')
      +`</li>`;
  };
  let orderHTML='';
  if(a.order&&a.order.length){
    const isFilm=s=>/^movie:/i.test(s)&&/side film/i.test(s);
    const films=a.order.filter(isFilm);
    const grouped=films.length>=3;
    const main=grouped?a.order.filter(s=>!isFilm(s)):a.order;
    const filmsHTML=grouped?`<details class="films-acc"><summary>${icon('film')} ${films.length} side films — optional, watch any time</summary><ol class="order-list">${films.map(s=>li(s,true)).join('')}</ol></details>`:'';
    orderHTML=`<div class="dt-label">${read?'Read order':'Watch order'}</div><ol class="order-list">${main.map(s=>li(s,false)).join('')}</ol>${filmsHTML}`;
  }
  // Notes were display-only here, and only appeared once one existed. Writing one
  // meant leaving the card for the whole Edit form, so in practice the note you
  // thought of while looking at a show never got written. It belongs where you
  // are when you think of it.
  const _nt=String(a.notes||'').trim();
  const notesHTML=`<div class="dt-label">Notes</div>
    <div class="dt-note${_nt?'':' dt-note-add'}" id="dtNote" tabindex="0" role="button"
      onclick="editNote('${a.id}')"
      onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();editNote('${a.id}');}"
      >${_nt?schEsc(_nt):'Add a note'}</div>
    <div id="dtNoteEdit" style="display:none">
      <textarea class="ai-prompt-in" id="dtNoteIn" rows="3" placeholder="Where you left off, who recommended it, why it's here"></textarea>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="parse-btn" style="flex:1" onclick="saveNote('${a.id}')">Save note</button>
        <button class="parse-btn" style="flex:0 0 auto;width:auto;padding-left:16px;padding-right:16px" onclick="cancelNote()">Cancel</button>
      </div>
    </div>
    ${momentsHTML(a)}`;
  // Seasons/parts. For watch items with an AniList id we show the WHOLE franchise
  // (every season, even ones not on your list), filled async by loadFranchise().
  // Everything else falls back to just the seasons already on your list.
  const sibs=seriesOf(a);
  let seasonsHTML='';
  if(kindOf(a)==='watch'&&a.aniId){
    seasonsHTML=`<div id="dt-franchise" style="min-height:76px"><div class="dt-season-load">${icon('loader')} Loading seasons, films &amp; specials…</div></div>`;
  }else if(sibs.length>1){
    seasonsHTML=`<div class="dt-label">${read?'Parts':'Seasons'} · ${sibs.length}</div>
    <div class="dt-seasons">${sibs.map(s=>{const cur=s.id===a.id,st=STATUS_META[s.status];
      return `<button class="dt-season${cur?' cur':''}"${cur?'':` onclick="openDetail('${s.id}')"`}>
        ${s.img?`<img src="${escH(s.img)}" alt="">`:`<div class="ph">${escH(((s.title||'?').trim()[0]||'?').toUpperCase())}</div>`}
        <div class="dt-season-info"><div class="dt-season-t">${schEsc(s.title)}</div><div class="dt-season-s">${st?st.label:s.status}${s.epTotal?` · ${s.ep||0}/${s.epTotal}`:''}</div></div>
        ${cur?'<span class="dt-season-here">Viewing</span>':icon('chevron-right')}
      </button>`;}).join('')}</div>`;
  }
  const body=document.getElementById('detailBody');
  body.setAttribute('style',accentVars(a));
  try{setTimeout(tuneBackdrops,140);}catch(e){}
  body.innerHTML=`
    <div class="dt-top${_wide?' has-banner':''}">
      ${bannerHTML}
      ${cover}
      <div class="dt-info">
        <div class="dt-title">${schEsc(a.title)}</div>
        ${jpLine(a)}
        <div class="dt-meta">${[a.eps, kindOf(a)==='read'?a.time:''].filter(Boolean).join(' · ')}</div>
        <button class="dt-fav${a.fav?' on':''}" onclick="toggleFav()">${a.fav?icon('heart','fill')+' Favorited':icon('heart')+' Favorite'}</button>
      </div>
    </div>
    ${(()=>{
      // The facts, aligned in a column instead of scattered as pills of different
      // widths. A label and a value, tabular figures, so the eye runs straight
      // down them and two shows put the same fact in the same place.
      const rows=[];
      const done=Math.min(a.ep||0,a.epTotal||0), tw=totalWatchMins(a);
      if(a.studio)rows.push(['Studio',`<em>${schEsc(a.studio)}</em>`]);
      if(kindOf(a)==='watch'&&tw){
        const left=a.epTotal?Math.max(0,a.epTotal-done):0;
        // "~59h to watch all 148 episodes" is only true before you start. On a
        // show you finished it is simply wrong, and the number anyone wants is
        // what is LEFT — so derive it from where you actually are.
        if(a.epTotal&&done>=a.epTotal)rows.push(['Remaining',`<em>Finished · ${fmtWatch(tw)} watched</em>`]);
        else if(a.epTotal&&done>0)rows.push(['Remaining',`<b>${fmtWatch(Math.round(tw*left/a.epTotal))}</b> <em>· ${left} eps</em>`]);
        else rows.push(['Remaining',`<b>${fmtWatch(tw)}</b>${a.fmt==='movie'?'':` <em>· all ${a.epTotal||'?'} eps</em>`}`]);
      }
      // WHEN DID I WATCH THIS. The answer belongs on the title, where the
      // question gets asked: the day you finished it, or how long since you
      // last picked it up.
      { const w=whenLine(a); if(w)rows.push(w); }
      if(a.dur)rows.push(['Episode',`${a.dur} min`]);
      const air=airingInfo(a);
      if(air)rows.push(['Airs',`<b>Ep ${air.ep}</b> <em>· ${air.out?(air.sub?'aired, subs soon':'out now'):air.when}</em>`]);
      if(!rows.length)return '';
      return `<div class="dt-facts">${rows.map(([k,v])=>
        `<span class="dt-fk">${k}</span><span class="dt-fv">${v}</span>`).join('')}</div>`;
    })()}
    ${(()=>{const n=nextUpOf(a);if(!n)return'';
      // Beside the poster this had about 140px to work with, so "Next season"
      // wrapped and the title clipped to "Ove…". Full width, one line, below the
      // header — the same information with room to be read.
      return `<div class="dt-next">
        <span class="dt-next-info">
          <span class="dt-next-k">${n.soon?'Next season · not out yet':'Next season'}</span>
          <span class="dt-next-t">${schEsc(n.title)}</span>
        </span>
        <button class="dt-next-go" onclick="addNextUp('${escH(a.id)}',event)">${n.soon?'Plan it':'Watch it'}</button>
        <button class="dt-next-x" onclick="clearNextUp('${escH(a.id)}',event)" aria-label="Not interested">${icon('x')}</button>
      </div>`;})()}
    ${friendRecBadge(a)}
    <div class="dt-deck">
    ${(kindOf(a)==='watch')?`
    ${notOutYet(a)
      ? `<button class="dt-watch" disabled aria-disabled="true">${icon('calendar')} ${(()=>{const air=airingInfo(a);return air&&air.when?`Episode 1 airs ${schEsc(air.when)}`:'Not out yet';})()}</button>`
      : `<button class="dt-watch" onclick="watchAnime('${a.id}')">${icon('play')} ${_film?(a.status==='finished'?'Watch again':'Watch'):(_res&&canResumeHere(a))?`Resume Ep ${a.posEp} at ${fmtPos(_res)}`:(((a.epTotal&&(a.ep||0)>=a.epTotal)||a.status==='finished')?'Rewatch'
      :((a.ep||0)>0?'Continue watching':'Start watching'))}</button>`}
    ${kindOf(a)==='watch'?`<button class="dt-together" onclick="watchTogether('${a.id}')">${icon('users')} ${partyActive()?'Watch this in the party':'Watch together'}</button>`:''}
    ${progHTML}
    ${titleWatchPickerHTML(a)}
    <button class="dt-pin-toggle" onclick="togglePin()">${icon('external')} ${a.srcUrl?'Advanced: edit the direct link':'Advanced: paste a direct episode link'}</button>
    <div id="dtPin" style="display:none">
      <textarea class="ai-prompt-in urlin" rows="2" id="dtPinIn" placeholder="https://site.com/watch/slug/ep-{ep}" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="url" onkeydown="if(event.key==='Enter')event.preventDefault();">${escH(a.srcUrl||'')}</textarea>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="parse-btn" style="flex:1" onclick="savePin('${a.id}')">Save</button>
        <button class="parse-btn" style="flex:0 0 auto;width:auto;padding-left:16px;padding-right:16px" onclick="testPin('${a.id}')">Test</button>
        ${a.srcUrl?`<button class="parse-btn" style="flex:0 0 auto;width:auto;padding-left:16px;padding-right:16px" onclick="clearPin('${a.id}')">Clear</button>`:''}
      </div>
      <div id="dtPinOut" style="display:none;margin-top:8px;padding:8px 12px;border-radius:10px;background:var(--bg2);color:var(--t2);font:calc(12px*var(--tx,1))/1.45 ui-monospace,Menlo,monospace;word-break:break-all;white-space:pre-wrap"></div>
      <p class="ai-desc" style="margin-top:8px;font-size:calc(12px*var(--tx,1))">Set once for this show, then Watch goes straight here. Put <code>{ep}</code> where the episode number goes; Next/Prev then auto-advance.</p>
    </div></details>`:`<button class="dt-watch" onclick="readManga('${a.id}')">${icon('book')} ${(a.ep||0)>0?'Continue reading':'Start reading'}</button>`+progHTML}
    <div class="dt-status">${statusBtns}</div>
    </div>
    <div id="dtRich" class="dt-rich"></div>
    ${read?`<div id="dtChapters"></div>`:''}
    ${stars}
    ${seasonsHTML}
    ${chips?`<div class="dt-label">Genres</div><div class="chips">${chips}</div>`:''}
    ${orderHTML}
    ${notesHTML}
    <div id="ai-box-detail" style="margin-top:16px"></div>
    ${kindOf(a)==='read'?`
    <button class="dt-pin-toggle" onclick="togglePin()">${icon('external')} ${a.srcUrl?'Direct link pinned — edit':'Pin a direct link for this title'}</button>
    <div id="dtPin" style="display:none">
      <textarea class="ai-prompt-in urlin" rows="2" id="dtPinIn" placeholder="https://reader.com/manga/{slug}" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="url" onkeydown="if(event.key==='Enter')event.preventDefault();">${escH(a.srcUrl||'')}</textarea>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="parse-btn" style="flex:1" onclick="savePin('${a.id}')">Save</button>
        <button class="parse-btn" style="flex:0 0 auto;width:auto;padding-left:16px;padding-right:16px" onclick="testPin('${a.id}')">Test</button>
        ${a.srcUrl?`<button class="parse-btn" style="flex:0 0 auto;width:auto;padding-left:16px;padding-right:16px" onclick="clearPin('${a.id}')">Clear</button>`:''}
      </div>
      <div id="dtPinOut" style="display:none;margin-top:8px;padding:8px 12px;border-radius:10px;background:var(--bg2);color:var(--t2);font:calc(12px*var(--tx,1))/1.45 ui-monospace,Menlo,monospace;word-break:break-all;white-space:pre-wrap"></div>
      <p class="ai-desc" style="margin-top:8px;font-size:calc(12px*var(--tx,1))">Set once for this title, then Read goes straight here. Use <code>{slug}</code> or <code>{query}</code>.</p>
    </div>`:''}
    <div class="dt-actions">
      <button class="dact ai-act" onclick="aiCardInsight('${a.id}')">${icon('sparkles')} AI Insight</button>
      <button class="dact" onclick="recThis('${a.id}',event)">${icon('send')} Recommend</button>
      <button class="dact" onclick="editItem('${a.id}')">${icon('edit')} Edit</button>
      <button class="dact danger" onclick="confirmDelete('${a.id}')" aria-label="Remove from my list" title="Remove from my list">${icon('trash')}</button>
    </div>`;
  // fill the franchise season list — from cache instantly, else fetch.
  // The `a.aniId` requirement was the reason so many titles showed no seasons at
  // all: fetchFranchise only NEEDS an id for its first source (the relation
  // graph), and falls back to a title search and a MyAnimeList walk without one.
  // Requiring the id here meant every unmatched title — and there are plenty —
  // silently had no franchise, including ones whose seasons were sitting on the
  // list right next to them.
  // Seasons come from AniList, by title when there is no id: a film or live-action
  // series asked that way gets an anime's seasons hung on it.
  if(kindOf(a)==='watch'&&!isLive(a)){
    if(curFranchiseFor===a.id&&curFranchise.length)paintFranchise();
    else loadFranchise(a.id,a.aniId);
  }
  if(kindOf(a)==='watch'&&a.aniId){loadRichDetail(a.aniId,a.id);
    // Web build only (window.AVX exists nowhere else): ask Anivexa for this show's episode list by AniList id, then repaint the strip.
    try{window.AVX&&AVX.prime(a.aniId,function(){if(detailId!==a.id||!_richLast||_richLast.forId!==a.id)return;var el=document.getElementById('dtRich');if(el)el.innerHTML=richDetailHTML(_richLast.d,a.id);});}catch(e){}
  }
  // A show AniList has never been asked about still has episodes to list.
  else if(kindOf(a)==='watch'&&!_film&&(a.epTotal||a.airEp)){ try{const el=document.getElementById('dtRich'); if(el){_richLast={d:{_stub:true,episodes:a.epTotal||0},forId:a.id}; el.innerHTML=richDetailHTML(_richLast.d,a.id);} }catch(e){} }
  if(read)loadChapters(a.aniId||0,a.id,a.title);
  try{cdTick();}catch(e){}   // (re)arm any countdown this paint put on screen
}
// ─── CHAPTER LIST ───────────────────────────────────────────────────────────
// The watch side gets an episode strip; reading had nothing, because AniList's
// chapter count is null for anything still releasing. The count comes from the
// same MangaUpdates lookup the alerts use, so an ongoing series has a real
// number here — and every chapter is one tap into the reader.
let _chCache={};
async function loadChapters(aniId,forId,title){
  const mount=document.getElementById('dtChapters'); if(!mount)return;
  const paint=n=>{
    if(detailId!==forId)return;
    const el=document.getElementById('dtChapters'); if(!el)return;
    const it=anime.find(x=>x.id===forId); if(!it)return;
    if(!n){el.innerHTML='';return;}
    const cur=Math.min(it.ep||0,n);
    const all=_chAll[forId]===1;
    const lo=all?1:Math.max(1,cur-2), hi=all?n:Math.min(n,Math.max(cur+8,8));
    const cells=[];
    for(let i=lo;i<=hi;i++){
      const cls=i<=cur?' seen':(i===cur+1?' next':'');
      cells.push(`<button class="dt-ch${cls}" onclick="readManga('${forId}',${i})">${i}</button>`);
    }
    const hidden=n-cells.length;
    const deep=readHasChapter(it);
    el.innerHTML=`<div class="dt-label" style="margin-top:16px">${icon('book')} Chapters<span class="dt-eps-tag">${n} out</span></div>
      <div class="dt-chs">${cells.join('')}</div>`
      +(hidden>0?`<button class="dt-pin-toggle" onclick="_chAll['${forId}']=1;loadChapters(${aniId},'${forId}')">${icon('layers')} Show all ${n} chapters</button>`:'')
      // Without a chapter token every one of these opens the same series page,
      // which looks broken. Say why, and say exactly what fixes it.
      +(deep?'':((typeof V1_PUBLIC!=='undefined'&&V1_PUBLIC)
        ?(effectiveReadSource(it)?`<p class="ai-desc" style="margin-top:8px;font-size:calc(12px*var(--tx,1))">These open the series page: the link pinned for this title is a series, not a chapter. To jump straight to a chapter, pin the address of <b>a chapter</b> instead.</p>`:'')
        :`<p class="ai-desc" style="margin-top:8px;font-size:calc(12px*var(--tx,1))">These open the series page — your reading source points at a series, not a chapter. To jump straight to a chapter, open <b>Sources → Reading</b> and paste the address of <b>a chapter</b> instead.</p>`));
  };
  // How many chapters does YOUR source actually have?
  //
  // This used to be one number for everyone — the highest count across every
  // database and reader we know of. If your reader is twenty chapters behind
  // that, the strip offered you chapters that 404 on the site you actually
  // read from; if it's ahead, the ones you could read weren't listed at all.
  // The feed now records a count per reader, so the right answer is the one
  // for the host your source points at.
  const _it=anime.find(x=>x.id===forId);
  try{
    await readerCodes();
    const rec=_it?feedRec(_it):null;
    const host=srcHost(effectiveReadSource(_it||{}));
    const mine=rec&&rec.readBy&&rec.readBy[host];
    // Keyed by host as well: the same series has a different count on a
    // different reader, so caching it under the series alone would serve the
    // old site's number the moment someone switches source.
    if(mine&&mine.chapter){ _chCache[ck0(aniId,title)+'@'+host]=mine.chapter; paint(mine.chapter); return; }
  }catch(e){}

  const ck=aniId||('t:'+String(title||'').toLowerCase());
  if(_chCache[ck]!==undefined){paint(_chCache[ck]);return;}
  try{
    const r=await fetch(NOTIFY_URL+'/chapters',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({aniId,title:title||''})});
    const j=r.ok?await r.json():null;
    _chCache[ck]=(j&&j.latest)||0;
  }catch(e){_chCache[ck]=0;}
  paint(_chCache[ck]);
}
// Same cache key the fallback path uses, so a source-specific answer and a
// generic one never collide in the cache.
function ck0(aniId,title){return aniId||('t:'+String(title||'').toLowerCase());}
let _chAll={};
// ─── RICH DETAIL — synopsis, meta, trailer, characters, "more like this" ─────
// Loads AniList's full metadata on open (cached per id) and renders it into #dtRich,
// so clicking an anime shows everything about it, in the WatchList theme.
let _richCache={};
function _stripHtml(s){return String(s||'').replace(/<br\s*\/?>(\s*)/gi,'\n').replace(/<[^>]+>/g,'').replace(/\n{3,}/g,'\n\n').trim();}
let _epsAll=0,_epsFocus=0,_richLast=null;
// A thousand-episode show can't be reached by scrolling. Type a number and the
// window moves there — the same job the filter box does on sites that carry long
// runs, without loading a thousand buttons to do it.
function dtJumpEp(v){
  const n=parseInt(v,10);
  if(!n||n<1)return;
  _epsFocus=n;_epsAll=0;
  try{renderDetail();}catch(e){}
  setTimeout(()=>{try{const el=document.querySelector('.dt-eps .dt-ep.focus');if(el)el.scrollIntoView({inline:'center',block:'nearest'});}catch(e){}},60);
}
// Expanding the episode strip is a repaint, not a refetch — the data is already
// in _richCache, and the network shouldn't be touched to reveal what we have.
function dtShowAllEps(){
  _epsAll=1;
  if(!_richLast)return;
  const el=document.getElementById('dtRich');
  if(el)el.innerHTML=richDetailHTML(_richLast.d,_richLast.forId);
}
async function loadRichDetail(aniId,forId){
  const mount=document.getElementById('dtRich');if(!mount)return;
  const paint=d=>{if(detailId!==forId)return;_richLast={d,forId};const el=document.getElementById('dtRich');if(el)el.innerHTML=richDetailHTML(d,forId);};
  if(_richCache[aniId]){paint(_richCache[aniId]);return;}
  // THE EPISODES DO NOT WAIT FOR ANILIST. The list used to exist only inside
  // AniList's answer: a slow answer was a spinner where the episodes go, and a
  // refused one (it rate-limits at thirty requests a minute) was nothing at all,
  // on a show whose episode count was already sitting in the list. So the strip
  // is drawn at once from what this device knows, the last answer is kept on
  // the device and painted next, and the network only ever improves on that.
  const it=anime.find(x=>x.id===forId);
  let painted=false;
  try{ paint({_stub:true,episodes:(it&&it.epTotal)||0}); painted=true; }catch(e){}
  if(!painted)mount.innerHTML=`<div class="dt-rich-load">${icon('loader')} Loading details…</div>`;
  let fresh=false;
  try{
    const raw=await Promise.race([idbGet('rich:'+aniId),new Promise(res=>setTimeout(()=>res(null),1500))]);
    if(raw){ const box=JSON.parse(raw); if(box&&box.d){ _richCache[aniId]=box.d; paint(box.d); painted=true; fresh=(Date.now()-(box.at||0))<86400000; } }
  }catch(e){}
  if(fresh)return;
  try{
    const q=`query($id:Int){Media(id:$id,type:ANIME){description(asHtml:false) averageScore episodes duration format status season seasonYear source genres externalLinks{site url type} studios(isMain:true){nodes{name}} trailer{id site} streamingEpisodes{title thumbnail url site} characters(sort:ROLE,perPage:12){edges{role node{name{full} image{medium}}}} recommendations(sort:RATING_DESC,perPage:12){nodes{mediaRecommendation{id isAdult genres title{romaji english} coverImage{large} episodes}}}}}`;
    const ask=()=>fetchT('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query:q,variables:{id:aniId}})},10000);
    let r=await ask();
    if(r.status===429){ await pause(2500); r=await ask(); }
    if(!r.ok)throw 0;
    const d=((await r.json()).data||{}).Media;if(!d)throw 0;
    _richCache[aniId]=d;paint(d);
    try{idbSet('rich:'+aniId,JSON.stringify({at:Date.now(),d})).catch(()=>{});}catch(e){}
  }catch(e){
    // Whatever is already on screen stays: the episodes from this device, or the
    // last answer. Only a sheet with nothing at all is cleared.
    if(!painted){const el=document.getElementById('dtRich');if(el&&detailId===forId)el.innerHTML='';}
  }
}
// In-app playback for episodes the rights-holders publish on YouTube themselves
// (Muse Asia, Ani-One, and the like). Uses YouTube's own iframe embed, which
// their terms allow. No scraping: we only ever embed a real YouTube video id.
function playYouTube(videoId,forId,ep){
  if(!videoId)return;closeYouTube();
  // Same session record the in-app player writes, so a reload (or a lock) can
  // put you back rather than dropping you on the home screen.
  try{if(forId)savePvSession(forId,ep||0,'yt:'+videoId);}catch(e){}
  const ov=document.createElement('div');ov.id='ytOverlay';ov.className='yt-overlay';
  ov.onclick=function(e){if(e.target===ov)closeYouTube();};
  ov.innerHTML='<div class="yt-box"><div class="yt-bar"><span class="yt-lbl">'+icon('play')+' Playing on YouTube</span><button class="yt-x" onclick="closeYouTube()" aria-label="Close">'+icon('x')+'</button></div><div class="yt-frame"><div class="yt-wait" id="ytWait">Loading trailer\u2026</div><iframe id="ytFrame" src="https://www.youtube.com/embed/'+encodeURIComponent(videoId)+'?autoplay=1&rel=0&modestbranding=1&playsinline=1" title="YouTube player" sandbox="allow-scripts allow-same-origin allow-presentation" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div></div>';
  document.body.appendChild(ov);document.body.classList.add('yt-open');
  // Plenty of official anime trailers have embedding switched off by the channel
  // that owns them. The iframe still "loads" — it loads YouTube's refusal — so
  // there is nothing to listen for and it just sits there looking broken. After a
  // few seconds, stop pretending and offer the thing that always works.
  const wait=ov.querySelector('#ytWait'), fr=ov.querySelector('#ytFrame');
  if(fr)fr.addEventListener('load',()=>{if(wait)wait.classList.add('loaded');},{once:true});
  ov._t=setTimeout(()=>{
    if(!wait||!ov.isConnected)return;
    wait.classList.remove('loaded');
    wait.innerHTML='This trailer can\u2019t play inside an app \u2014 the channel that owns it has embedding switched off.'
      +'<button class="yt-out" onclick="openExternal(\'https://www.youtube.com/watch?v='+encodeURIComponent(videoId)+'\');closeYouTube();">Open on YouTube</button>';
    wait.classList.add('failed');
    try{logProblem('trailer','embed did not start',videoId);}catch(e){}
  },6000);
  ov._esc=function(e){if(e.key==='Escape')closeYouTube();};document.addEventListener('keydown',ov._esc);
}
function closeYouTube(){try{const p=JSON.parse(localStorage.getItem(PV_ACTIVE)||'null');if(p&&String(p.kind||'').indexOf('yt:')===0)clearPvSession();}catch(e){}
const ov=document.getElementById('ytOverlay');if(!ov)return;if(ov._t)clearTimeout(ov._t);if(ov._esc)document.removeEventListener('keydown',ov._esc);ov.remove();document.body.classList.remove('yt-open');}
function richDetailHTML(d,forId){
  const _it=forId?anime.find(x=>x.id===forId):null;const _hasSrc=!!(_it&&effectiveSource(_it));   // user set their own source → episodes route to it
  const cap=s=>String(s||'').replace(/_/g,' ').toLowerCase().replace(/\b\w/g,c=>c.toUpperCase());
  const meta=[];
  if(d.averageScore)meta.push(`${icon('star')}${d.averageScore}%`);
  if(d.format)meta.push(cap(d.format));
  if(d.status)meta.push(cap(d.status));
  if(d.episodes)meta.push(`${d.episodes} eps`);
  if(d.duration)meta.push(`${d.duration}m`);
  if(d.seasonYear)meta.push(`${d.season?cap(d.season)+' ':''}${d.seasonYear}`);
  // The studio has its own row in the facts column now, so it is not repeated
  // here — but a title added before this shipped has no stored studio, and this
  // response carries one, so it is filled in.
  const studio=(((d.studios||{}).nodes||[])[0]||{}).name||'';
  try{ if(studio&&_it&&_it.studio!==studio){_it.studio=studio;save();} }catch(e){}
  const metaHTML=meta.length?`<div class="dt-rich-meta">${meta.map(m=>`<span>${m.indexOf('<')>=0?m:schEsc(m)}</span>`).join('')}</div>`:'';
  // These two fields are the authoritative answer to "where is this show, and
  // where is this EPISODE" — published by the services themselves. They were
  // fetched, rendered once into the detail sheet, and thrown away, while the
  // Watch button went off and built a search URL from the title. So pressing
  // Watch landed on a search results page for a show the app could already name
  // the exact episode URL of. Keep them.
  try{ if(!d._stub&&rememberOfficialLinks(_it,d))save(); }catch(e){}
  const _seenSite=new Set();const links=((d.externalLinks)||[]).filter(l=>{if(!(l&&l.type==='STREAMING'&&l.url))return false;const k=(l.site||'').trim().toLowerCase();if(!k||k==='crunchyroll'||_seenSite.has(k))return false;_seenSite.add(k);return true;});
  const linksHTML=links.length?`<div class="dt-label" style="margin-top:16px">${icon('external')} Also streaming on</div><div class="dt-watchlinks">${links.map(l=>`<button class="dt-watchlink" onclick="openExternal('${escH(l.url).replace(/'/g,"\\'")}')">${schEsc(l.site)} ${icon('external')}</button>`).join('')}</div>`:'';
  // Per-episode links AniList carries, published by the services themselves — opens the source.
  const eps=((d.streamingEpisodes)||[]).filter(e=>e&&e.url&&e.title);
  const epTotalN=(d.episodes||(_it&&_it.epTotal)||0);
  let epsHTML='';
  // EVERY show gets its episodes listed. The count comes from whatever knows it:
  // AniList's total, your own tracked total, how far it has aired, or — for a
  // show still running with none of those — the episodes AniList does list.
  // Only a show with no episode information anywhere shows nothing.
  // Web build only: Anivexa's episode list for this AniList id, if it has answered. It fills gaps (a count when nothing else knows one, titles AniList lacks); it never overrides a count the app already has.
  let _avx=null;try{_avx=(window.AVX&&_it&&_it.aniId)?AVX.peek(_it.aniId):null;}catch(e){}
  const epCount=Math.max(epTotalN|0,(_it&&_it.airEp)|0,eps.length|0,(!epTotalN&&_avx)?(_avx.total|0):0);
  if(epCount>0&&forId){
    // Thumbnails where AniList published them, plain numbers everywhere else, in
    // one continuous list — so ep 12 looks like ep 11 even when only the first
    // few carry art. Watched ones dim, the next one is lit. Every tap goes
    // through watchAnime, so it obeys Sources exactly like Watch does.
    // The cap used to apply to the whole strip, which quietly made episodes past
    // 600 unreachable — on a 1,173-episode show that's the back half of the
    // series. It only ever existed to stop "show all" building a thousand
    // buttons, so it belongs on that expansion alone. The window renders about
    // eleven cells wherever it sits, so it can address the real total.
    const cur=(_it&&_it.ep)||0,N=epCount,ALL_CAP=600;
    const art={};
    eps.forEach((e,i)=>{const en=(String(e.title).match(/\d+/)||[])[0];const n=en?+en:(i+1);if(!art[n])art[n]={img:safeImg(e.thumbnail||''),title:e.title};});
    // Web build only: episode titles from Anivexa fill the numbers AniList has no entry for.
    if(_avx&&_avx.eps)for(const k in _avx.eps){const t=_avx.eps[k].t;if(t&&!art[k])art[k]={img:'',title:t};}
    // Every cell carries art: AniList's own episode still where it published one,
    // otherwise the show's cover, dimmed with the number over it — so the strip
    // reads as one list instead of photos trailing off into bare boxes.
    const fallbackImg=safeImg((_it&&(_it.img||_it.banner))||'');
    // A 100-episode show used to put 100 buttons in the DOM and the tab order.
    // Show the stretch around where you are; the rest is one tap away.
    const WIN=8;
    // The window centres on wherever you jumped to, or on where you actually are.
    const anchor=_epsFocus?Math.min(_epsFocus,N):cur;
    const lo=_epsAll?1:Math.max(1,(_epsFocus?anchor-2:Math.max(1,cur-2)));
    const hi=_epsAll?Math.min(N,ALL_CAP):Math.min(N,Math.max(anchor+WIN,WIN));
    const cells=[];
    for(let n=lo;n<=hi;n++){
      const cls=(n<=cur?' seen':(n===cur+1?' next':''))+(n===_epsFocus?' focus':'');
      const a2=art[n], img=(a2&&a2.img)||fallbackImg;
      let _avxL=null;try{_avxL=(_avx&&_it)?AVX.lang(_it.aniId,n):null;}catch(e){}   // web build only
      cells.push(`<button class="dt-ep${cls}${a2&&a2.img?'':' generic'}${_avxL&&_avxL.known&&!_avxL.use?' avx-none':''}"${_avxL&&_avxL.known?` title="${!_avxL.use?'No Sub or Dub listed':(_avxL.fellBack?(_avxL.want==='dub'?'Dub':'Sub')+' not available \u2014 '+(_avxL.use==='dub'?'Dub':'Sub')+' is':'')}"`:''} onclick="watchAnime('${forId}',${n})"><div class="dt-ep-img"${img?` style="background-image:url('${img}')"`:''}>${a2&&a2.img?'':`<span class="dt-ep-n">${n}</span>`}</div><div class="dt-ep-t">${a2?schEsc(a2.title):('Episode '+n)}</div></button>`);
    }
    // Web build only: Sub/Dub switch, shown when Anivexa lists both for this show. The choice is remembered per device.
    let _avxSwitch='';try{if(_avx&&_it){const c=AVX.langs(_it.aniId),p=AVX.pref();if(c.sub&&c.dub){const rp="(function(){var el=document.getElementById('dtRich');if(el&&_richLast)el.innerHTML=richDetailHTML(_richLast.d,_richLast.forId);})()";_avxSwitch=`<span class="dt-avx-lang" role="group" aria-label="Language"><button class="${p==='sub'?'on':''}" onclick="AVX.setPref('sub');${rp}">Sub ${c.sub}</button><button class="${p==='dub'?'on':''}" onclick="AVX.setPref('dub');${rp}">Dub ${c.dub}</button></span>`;}}}catch(e){}
    let tag=_hasSrc?'your source':(epTotalN?`${epTotalN} total`:`${N} so far`);
    try{if(window.AVX&&_it&&AVX.pending(_it.aniId))tag+=' \u00b7 checking\u2026';}catch(e){}   // web build only: loading state
    const hidden=N-cells.length;
    // Only worth offering once the list is long enough that scrolling has failed.
    const jump=N>40?`<input class="dt-ep-jump" type="number" min="1" max="${N}" inputmode="numeric"
      placeholder="Ep #" value="${_epsFocus||''}" aria-label="Jump to episode"
      onkeydown="if(event.key==='Enter'){event.preventDefault();dtJumpEp(this.value);}"
      onchange="dtJumpEp(this.value)">`:'';
    epsHTML=`<div class="dt-label" style="margin-top:16px">${icon('play')} Episodes<span class="dt-eps-tag">${tag}</span>${_avxSwitch}${jump}</div><div class="dt-eps">${cells.join('')}</div>`
      +(hidden>0?`<button class="dt-pin-toggle" onclick="dtShowAllEps()">${icon('layers')} Show ${Math.min(N,ALL_CAP)===N?`all ${N}`:`the first ${ALL_CAP}`} episodes${N>ALL_CAP?` \u00b7 type a number for the rest`:''}</button>`:'')
      +(()=>{
        // The bar belongs where the episodes are — that is the thing it measures.
        // Up in the deck it was a second drawing of the counter sitting right
        // beside it; here it reads as a position in the list you are looking at.
        if(!_it||!_it.epTotal)return '';
        const done=Math.min(_it.ep||0,_it.epTotal);
        return `<div class="dt-epbar"><div class="pbar"><div class="pfill" style="width:${Math.round(prog(_it)*100)}%"></div></div>
          <span>${done} of ${_it.epTotal} watched</span></div>`;
      })()
      +epNextHTML(_it);
  }
  const desc=_stripHtml(d.description);
  const synHTML=desc?`<div class="dt-label" style="margin-top:16px">Synopsis</div><p class="dt-synopsis" role="button" tabindex="0" aria-label="Synopsis — press to show all or less" onclick="this.classList.toggle('open')">${schEsc(desc)}</p>`:'';
  let trailerHTML='';
  if(d.trailer&&d.trailer.site==='youtube'&&d.trailer.id){
    // Plays in WatchList's own YouTube overlay — the trailer is an official
    // upload, so there's no reason to throw anyone out of the app to watch it.
    trailerHTML=`<button class="dt-trailer" onclick="playYouTube('${escH(String(d.trailer.id)).replace(/'/g,"\\'")}')">${icon('play')} Watch trailer</button>`;
  }
  const chars=((d.characters||{}).edges)||[];
  const charsHTML=chars.length?`<div class="dt-label" style="margin-top:16px">Characters</div><div class="dt-chars">${chars.map(e=>{const n=e.node||{};const img=safeImg(((n.image||{}).medium)||'');const nm=((n.name||{}).full)||'';return `<div class="dt-char"><div class="dt-char-img"${img?` style="background-image:url('${img}')"`:''}></div><div class="dt-char-n">${schEsc(nm)}</div><div class="dt-char-r">${schEsc((e.role||'').toLowerCase())}</div></div>`;}).join('')}</div>`:'';
  const recs=(((d.recommendations||{}).nodes)||[]).map(n=>n&&n.mediaRecommendation).filter(x=>x&&!isAdultMedia(x));
  const recsHTML=recs.length?`<div class="dt-label" style="margin-top:16px">More like this</div><div class="dt-recs">${recs.map(m=>{const t=(m.title.english||m.title.romaji||'').replace(/'/g,'&#39;');const img=safeImg(((m.coverImage||{}).large)||'');return `<button class="dt-rec" onclick="addPopular(${m.id},'${jsq(t)}','${img}',${m.episodes||0})"><div class="dt-rec-img"${img?` style="background-image:url('${img}')"`:''}></div><div class="dt-rec-t">${schEsc(m.title.english||m.title.romaji||'')}</div></button>`;}).join('')}</div>`:'';
  // Order by what you came for. "Also streaming on" sat between the tags and the
  // episode list, so seven service buttons — none of which is the source you
  // actually use — pushed the episodes most of a screen down the page. It is a
  // fallback, not a destination: episodes, then what the show is, then where
  // else it exists.
  return metaHTML+epsHTML+synHTML+linksHTML+trailerHTML+charsHTML+recsHTML;
}
// ─── FRANCHISE (every season of a title, on-list or not) ────────────────────
// Seasons come from TWO independent sources so a gap in one can't hide a season:
//   1) AniList's sequel/prequel graph (walked hop-by-hop) — catches arc-named
//      seasons (Demon Slayer) and seasons whose titles differ wildly.
//   2) MyAnimeList via Jikan (same graph walk) — a second opinion; MAL and
//      AniList each list entries the other misses.
// Plus an AniList title search as a cheap third net. All merged by AniList id /
// MAL id into one normalized list. Cached per franchise.
let franchiseCache={},curFranchise=[],curFranchiseFor='';
// A franchise does not change between Tuesday and Wednesday, so the answer is
// worth keeping. In memory it only survives until the tab closes, which is why
// "Loading seasons, films & specials" came back every single launch. On disk it
// survives, and a title you have opened before paints instantly.
const FRAN_KEY='wl_fran_v1', FRAN_TTL=7*86400000;
function franDisk(){try{const v=JSON.parse(localStorage.getItem(FRAN_KEY)||'{}');return (v&&typeof v==='object')?v:{};}catch(e){return {};}}
function franDiskGet(k){
  try{const box=franDisk()[k];
    if(box&&box.at&&(Date.now()-box.at)<FRAN_TTL&&Array.isArray(box.v))return box.v;}catch(e){}
  return null;
}
function franDiskPut(k,v){
  try{
    const all=franDisk();
    all[k]={at:Date.now(),v:v};
    // Oldest out first, so this cannot grow without limit on a big list.
    const keys=Object.keys(all);
    if(keys.length>120){
      keys.sort((a,b)=>(all[a].at||0)-(all[b].at||0)).slice(0,keys.length-120).forEach(x=>{delete all[x];});
    }
    localStorage.setItem(FRAN_KEY,JSON.stringify(all));
  }catch(e){}
}
const SEASON_FMT=new Set(['TV','TV_SHORT','ONA']);   // the numbered run — what "Season 2" means
// Films, OVAs and specials used to be thrown away here, which meant a franchise
// panel could tell you there were three seasons while saying nothing about the
// two movies that come between them. They're kept now, in their own group, so
// they're reachable without crowding the numbered run.
const EXTRA_FMT=new Set(['MOVIE','SPECIAL','OVA']);
function aniSeason(m){const na=m.nextAiringEpisode;return{aniId:m.id,malId:m.idMal||0,
  title:(m.title&&(m.title.english||m.title.romaji))||'?',
  year:(m.startDate&&m.startDate.year)||m.seasonYear||0,month:(m.startDate&&m.startDate.month)||0,
  format:m.format||'',status:m.status||'',episodes:m.episodes||0,
  img:(m.coverImage&&m.coverImage.large)||'',airingAt:(na&&na.airingAt)||0,airEp:(na&&na.episode)||0,src:'anilist'};}
function malSeason(d){return{aniId:0,malId:d.mal_id,title:d.title_english||d.title||'?',
  year:d.year||(d.aired&&d.aired.prop&&d.aired.prop.from&&d.aired.prop.from.year)||0,month:0,
  format:(d.type||'').toUpperCase().replace(/\s+/g,'_'),status:'',episodes:d.episodes||0,
  img:(d.images&&d.images.jpg&&(d.images.jpg.large_image_url||d.images.jpg.image_url))||'',airingAt:0,airEp:0,src:'mal'};}
// Walk AniList sequel/prequel edges from a seed id, returning every reached node.
// Everything that belongs to the same franchise. SEQUEL/PREQUEL alone missed
// specials, OVAs, movies and side stories entirely — which is most of what a
// long-running series actually consists of. ADAPTATION/SOURCE/CHARACTER are
// deliberately absent: those cross into the manga and other media, not more of
// the show. Node type is filtered to ANIME regardless.
const FRANCHISE_RELS=new Set(['SEQUEL','PREQUEL','SIDE_STORY','PARENT','ALTERNATIVE','SPIN_OFF','SUMMARY','COMPILATION','CONTAINS']);
// One request PER NODE, in a queue, with a 320ms sleep between each — up to 26 of
// them. That is eight seconds of deliberate waiting before AniList has done
// anything, which is why "Loading seasons, films & specials" sat there on a big
// franchise.
//
// The walk is breadth-first, so a whole level can be asked for at once. AniList
// takes aliased queries — the cover fetcher already leans on that for 25 titles a
// request — so a franchise that took twenty-odd round trips now takes two or
// three, and the sleep only happens between LEVELS rather than between nodes.
const GRAPH_FIELDS='id idMal isAdult genres format status episodes seasonYear startDate{year month} title{romaji english} coverImage{large} nextAiringEpisode{airingAt episode} relations{edges{relationType node{id type isAdult genres}}}';
// A request that never answers is worse than one that fails: the seasons list
// sat on "Looking up..." for as long as the network cared to hold the socket.
// Every lookup below gets a deadline, and a timeout is a failure like any other.
function fetchT(url,opts,ms){
  const c=new AbortController(),t=setTimeout(()=>c.abort(),ms||8000);
  return fetch(url,Object.assign({},opts||{},{signal:c.signal})).finally(()=>clearTimeout(t));
}
async function aniGraph(seedId){
  aniGraph.failed=false;
  const nodes={},seen=new Set([seedId]);
  let level=[seedId],depth=0;
  while(level.length&&depth<4&&Object.keys(nodes).length<40){
    depth++;
    const batch=level.slice(0,24);
    const q='{'+batch.map((id,i)=>`n${i}:Media(id:${id}){${GRAPH_FIELDS}}`).join(' ')+'}';
    let data=null;
    try{
      const _o={method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query:q})};
      let r=await fetchT('https://graphql.anilist.co',_o,9000);
      if(r.status===429){ await pause(1200);
        r=await fetchT('https://graphql.anilist.co',_o,9000); }
      // A batch answers per field: one dead id does not have to cost the rest.
      const body=await r.json().catch(()=>null);
      data=body&&body.data;
    }catch(e){}
    if(!data){aniGraph.failed=true;break;}   // the walk stopped short: what it has is not the franchise
    const next=[];
    Object.keys(data).forEach(k=>{
      const m=data[k];
      if(!m||isAdultMedia(m))return;              // never surfaces, and never walked through
      nodes[m.id]=m;
      ((m.relations&&m.relations.edges)||[]).forEach(e=>{
        if(!e||!e.node||e.node.type!=='ANIME'||seen.has(e.node.id))return;
        if(!FRANCHISE_RELS.has(e.relationType))return;
        // Adult spin-offs hang off perfectly ordinary series. The flag travels on
        // the edge, so they are dropped before they are ever fetched or shown.
        if(isAdultMedia(e.node)){seen.add(e.node.id);return;}
        seen.add(e.node.id);
        // The main line first, so a franchise with a dozen side stories still
        // reaches season 3 before it runs out of depth.
        if(e.relationType==='SEQUEL'||e.relationType==='PREQUEL')next.unshift(e.node.id);
        else next.push(e.node.id);
      });
    });
    level=next;
    if(level.length)await pause(260);
  }
  return Object.values(nodes);
}
// Same walk on MyAnimeList (Jikan). Follows Sequel/Prequel relations.
async function malGraph(seedMal){
  const nodes={},want=[seedMal],seen=new Set([seedMal]);let hops=0;const t0=Date.now();
  while(want.length&&hops<12&&Date.now()-t0<12000){
    hops++;const id=want.shift();
    let d;try{const r=await fetchT(`https://api.jikan.moe/v4/anime/${id}/full`,null,5000);if(r.status===429){await pause(1400);want.unshift(id);hops--;continue;}if(!r.ok)continue;d=(await r.json()).data;}catch{break;}   // unreachable or timed out: stop, do not retry every id
    if(!d)continue;
    if(isAdultMedia({rating:d.rating,genres:d.genres,explicit_genres:d.explicit_genres}))continue;   // drop it AND its branches
    nodes[d.mal_id]=d;
    ((d.relations)||[]).forEach(rel=>{if(/Sequel|Prequel|Side story|Parent story|Alternative|Spin-?off|Summary|Full story/i.test(rel.relation||'')){((rel.entry)||[]).forEach(e=>{if(e.type==='anime'&&!seen.has(e.mal_id)){seen.add(e.mal_id);want.push(e.mal_id);}});}});
    if(want.length)await pause(400);
  }
  return Object.values(nodes);
}
async function aniSearchSeasons(base){
  const q=`query($s:String){Page(perPage:30){media(search:$s,type:ANIME,isAdult:false,sort:SEARCH_MATCH){id idMal format status episodes seasonYear startDate{year month} title{romaji english} coverImage{large} nextAiringEpisode{airingAt episode}}}}`;
  try{const r=await fetchT('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query:q,variables:{s:base}})},8000);
    if(!r.ok)return[];const media=(((await r.json()).data||{}).Page||{}).media||[];
    // The graph nets are relations — they are facts. This one is a name match,
    // and a name match on a single short word is a guess: search "hunter" and
    // every show with that word comes back, each one looking like a season of
    // whatever you were holding. Two tokens, or long enough to be a name, or the
    // guess is not worth making.
    const tokens=String(base||'').split(' ').filter(Boolean);
    if(tokens.length<2&&base.length<8)return[];
    return media.filter(m=>m&&[seasonBase(m.title.english),seasonBase(m.title.romaji)].filter(Boolean).some(x=>x===base));
  }catch{return[];}
}
async function fetchFranchise(a,onPartial){
  const base=seasonBase(a.title)||normTitle(a.title);
  const key=a.aniId?('id:'+a.aniId):('mal:'+(a.malId||0)+'|t:'+base);
  if(franchiseCache[key])return franchiseCache[key];
  const onDisk=franDiskGet(key);
  // A LOOKUP THAT FAILED IS NOT AN ANSWER. Offline or rate-limited, the walk
  // returns nothing and the list falls back to the title on its own. That one
  // row used to be kept, in memory and on the device, so a show stayed "Season
  // 2" alone for good. A single saved row cannot be told apart from one of
  // those (the walk also stopped after its first step), so a one-row answer
  // from the device is checked again once per launch; a show that really does
  // stand alone costs one request for that.
  const _stub=l=>l.length===1;
  if(onDisk&&onDisk.length&&!_stub(onDisk)){ franchiseCache[key]=onDisk; return onDisk; }
  // merge everything into one list, deduped by AniList id and MAL id
  const list=[],byAni=new Map(),byMal=new Map();
  const merge=s=>{
    if(!s||!s.title)return;
    const ex=(s.aniId&&byAni.get(s.aniId))||(s.malId&&byMal.get(s.malId))||null;
    if(ex){ // same season from another source — fill gaps, prefer AniList's richer fields
      if(!ex.aniId&&s.aniId)ex.aniId=s.aniId;
      if(!ex.malId&&s.malId)ex.malId=s.malId;
      ['img','year','month','episodes','airingAt','airEp'].forEach(k=>{if(!ex[k]&&s[k])ex[k]=s[k];});
      if(s.src==='anilist'&&s.status)ex.status=s.status;
      if(ex.aniId)byAni.set(ex.aniId,ex);
      if(ex.malId)byMal.set(ex.malId,ex);   // now findable by either id
      return;
    }
    list.push(s);
    if(s.aniId)byAni.set(s.aniId,s);
    if(s.malId)byMal.set(s.malId,s);
  };
  // 1) AniList graph (+ discover the seed's MAL id for the MAL walk)
  let seedMal=a.malId||0, _short=false;
  if(a.aniId){
    const g=await aniGraph(a.aniId);
    _short=aniGraph.failed||!g.length;
    g.forEach(m=>{if(m.id===a.aniId&&m.idMal)seedMal=seedMal||m.idMal;merge(aniSeason(m));});
  }
  // 2) AniList title search (cheap third net; also seeds MAL id if graph gave none)
  (await aniSearchSeasons(base)).forEach(m=>{if(!seedMal&&m.idMal)seedMal=m.idMal;merge(aniSeason(m));});
  // Show what we have before going out again. The MyAnimeList walk is a second
  // opinion that fills gaps; making people watch a spinner for it when AniList
  // has already answered is the wrong way round.
  try{ if(typeof onPartial==='function'&&list.length)onPartial(list.slice()); }catch(e){}
  // 3) MyAnimeList graph — the independent second source
  if(seedMal){(await malGraph(seedMal)).forEach(d=>merge(malSeason(d)));}
  // keep only real seasons; always include the one you're viewing
  let seasons=list.filter(s=>SEASON_FMT.has(s.format)||EXTRA_FMT.has(s.format)||(a.aniId&&s.aniId===a.aniId));
  if(a.aniId&&!seasons.some(s=>s.aniId===a.aniId))
    seasons.unshift({aniId:a.aniId,malId:a.malId||0,title:a.title,year:0,month:0,format:'TV',status:'',episodes:a.epTotal||0,img:a.img||'',airingAt:a.airAt||0,airEp:a.airEp||0,src:'self'});
  seasons.sort((x,y)=>(x.year||9999)-(y.year||9999)||(x.month||0)-(y.month||0));
  // The merge above pairs entries by id — but the same season can arrive from
  // AniList carrying only an AniList id and from MyAnimeList carrying only a MAL
  // id, and with no id in common it is pushed twice. On screen that is the same
  // season listed twice, both rows pointing at the same title on your list.
  //
  // So a second pass on the one thing both copies always have: the title. Only
  // collapsed when the format agrees (or one of them never said) and the years
  // do not contradict each other — a remake and its original share a title and
  // must stay two rows.
  seasons=(()=>{
    const out=[],byName=new Map();
    seasons.forEach(sn=>{
      const k=normTitle(sn.title||'')+'|'+(sn.format||'');
      const ex=byName.get(k)||byName.get(normTitle(sn.title||'')+'|');
      const clash=ex&&ex.year&&sn.year&&ex.year!==sn.year;
      if(ex&&!clash){
        if(!ex.aniId&&sn.aniId)ex.aniId=sn.aniId;
        if(!ex.malId&&sn.malId)ex.malId=sn.malId;
        ['img','year','month','episodes','airingAt','airEp','format','status'].forEach(f=>{if(!ex[f]&&sn[f])ex[f]=sn[f];});
        return;
      }
      out.push(sn);
      byName.set(normTitle(sn.title||'')+'|'+(sn.format||''),sn);
    });
    return out;
  })();
  if(_short)return seasons;                    // shown for now, asked again next time
  franchiseCache[key]=seasons;
  try{if(seasons.length)franDiskPut(key,seasons);}catch(e){}
  return seasons;
}
async function loadFranchise(detId){
  const a=anime.find(x=>x.id===detId);if(!a)return;
  let seasons=[];
  try{
    seasons=await fetchFranchise(a,partial=>{
      // First pass: draw it. The second source only ever adds to this.
      if(detailId!==detId)return;
      try{
        const shown=partial.filter(x=>SEASON_FMT.has(x.format)||EXTRA_FMT.has(x.format))
          .sort((x,y)=>(x.year||9999)-(y.year||9999)||(x.month||0)-(y.month||0));
        if(shown.length>1){curFranchise=shown;curFranchiseFor=detId;paintFranchise();}
      }catch(e){}
    });
  }catch{}
  if(detailId!==detId)return;   // navigated away while the request was in flight
  curFranchise=seasons;curFranchiseFor=detId;
  paintFranchise();
}
function franchiseMine(s){return anime.find(x=>kindOf(x)==='watch'&&((s.aniId&&x.aniId===s.aniId)||(s.malId&&x.malId&&x.malId===s.malId)))||null;}
function isExtra(s){return !!(s&&EXTRA_FMT.has(s.format)&&!SEASON_FMT.has(s.format));}
function fmtLabel(s){return s.format==='MOVIE'?'Film':s.format==='OVA'?'OVA':s.format==='SPECIAL'?'Special':'';}
function paintFranchise(){
  const box=document.getElementById('dt-franchise');if(!box)return;
  const seasons=curFranchise||[];
  if(seasons.length<2){box.innerHTML='';return;}   // one entry → nothing to group
  const a=anime.find(x=>x.id===detailId);
  // Indices are the flat position in curFranchise — toggleSeasonSeen() addresses
  // them that way — so the split happens at render time, not in the data.
  const rowFor=(s,idx)=>{
    const mine=franchiseMine(s),cur=mine&&a&&mine.id===a.id,done=mine&&mine.status==='finished';
    const title=s.title||'?';
    let sub;
    const kind=fmtLabel(s);
    if(!mine)sub=(s.status==='NOT_YET_RELEASED'?'Upcoming':'Not on your list')+(s.year?` · ${s.year}`:'');
    else{const st=STATUS_META[mine.status];sub=(st?st.label:mine.status)+(mine.epTotal?` · ${mine.ep||0}/${mine.epTotal}`:'');}
    if(kind)sub=kind+' · '+sub;
    let up='';
    if(s.airingAt&&s.airingAt*1000>Date.now()){
      const d=new Date(s.airingAt*1000),soon=(s.airingAt*1000-Date.now())<7*86400000;
      up=`<span class="dt-season-up">${icon('calendar')} ${soon?d.toLocaleDateString([],{weekday:'short'}):d.toLocaleDateString([],{month:'short',day:'numeric'})}</span>`;
    }
    const check=`<button class="dt-seen-btn${done?' on':''}" onclick="event.stopPropagation();toggleSeasonSeen(${idx})" title="${done?'Watched — tap to unmark':'Mark as watched'}" aria-label="Mark season watched" aria-pressed="${done}">${icon('check')}</button>`;
    const img=s.img||(mine&&mine.img)||'';
    const open=` onclick="openSeason(${idx})"`;
    return `<div class="dt-season${cur?' cur':''}${done?' done':''}${mine?'':' off'}" role="button" tabindex="0"${open}>
      ${img?`<img src="${escH(img)}" alt="">`:`<div class="ph">${escH((title.trim()[0]||'?').toUpperCase())}</div>`}
      <div class="dt-season-info"><div class="dt-season-t">${schEsc(title)}</div><div class="dt-season-s">${schEsc(sub)}</div></div>
      ${up}${cur?'<span class="dt-season-here">Viewing</span>':''}${mine?'':'<span class="dt-season-add" aria-hidden="true">'+icon('plus')+'</span>'}${check}
    </div>`;
  };
  const idx=seasons.map((s,i)=>i);
  const mainIdx=idx.filter(i=>!isExtra(seasons[i]));
  const extraIdx=idx.filter(i=>isExtra(seasons[i]));
  // "Seen all" still means the numbered run only. Silently marking somebody's
  // films watched because they tapped it on the seasons list would be a lie.
  const allSeen=mainIdx.length&&mainIdx.every(i=>{const mine=franchiseMine(seasons[i]);return mine&&mine.status==='finished';});
  // A new season landing is the one moment the earlier ones matter again — and
  // it is exactly when people go "wait, what happened in season 2". If something
  // in this franchise is still to come and you have already finished something
  // earlier, say so, and put the way back to them one tap away. It offers; it
  // never moves anything, because "finished" is a record of what you did and
  // resetting it to stage a rewatch would be a lie about your own history.
  let html='';
  (()=>{
    const soonest=seasons.filter(x=>x.status==='NOT_YET_RELEASED'||(x.airingAt&&x.airingAt*1000>Date.now()))
      .sort((x,y)=>(x.airingAt||Infinity)-(y.airingAt||Infinity))[0];
    if(!soonest)return;
    const doneCount=seasons.filter(x=>{const m=franchiseMine(x);return m&&m.status==='finished';}).length;
    if(!doneCount)return;                       // nothing to rewatch yet
    let when='';
    if(soonest.airingAt&&soonest.airingAt*1000>Date.now()){
      const d=new Date(soonest.airingAt*1000);
      when=(soonest.airingAt*1000-Date.now())<7*86400000
        ? d.toLocaleDateString([],{weekday:'long'})
        : d.toLocaleDateString([],{month:'short',day:'numeric'});
    } else if(soonest.year) when=String(soonest.year);
    html+=`<div class="dt-rewatch">
      <span class="dt-rewatch-ic">${icon('refresh')}</span>
      <div class="dt-rewatch-c">
        <div class="dt-rewatch-t">${schEsc(soonest.title||'A new season')}${when?' lands '+schEsc(when):' is coming'}</div>
        <div class="dt-rewatch-s">Care for a rewatch? You have finished ${doneCount} already.</div>
      </div>
      <button class="dt-rewatch-go" onclick="openSeasonsDrawer('${escH(a.id)}')">Show them</button>
    </div>`;
  })();
  if(mainIdx.length)
    html+=`<div class="dt-seasons-head"><div class="dt-label">Seasons · ${mainIdx.length}</div>
      <button class="dt-seenall" onclick="markFranchiseSeen()">${icon(allSeen?'check':'layers')} ${allSeen?'All seen':'Seen all'}</button></div>
      <div class="dt-seasons">${mainIdx.map(i=>rowFor(seasons[i],i)).join('')}</div>`;
  if(extraIdx.length)
    html+=`<div class="dt-seasons-head" style="margin-top:12px"><div class="dt-label">Films, OVAs &amp; specials · ${extraIdx.length}</div></div>
      <div class="dt-seasons">${extraIdx.map(i=>rowFor(seasons[i],i)).join('')}</div>`;
  box.innerHTML=html;
}
// ─── WHAT'S NEXT ────────────────────────────────────────────────────────────
// Finishing a season is the exact moment you'd want the next one, and it's also
// the moment the app knows something you might not: whether one exists. Asked
// once, never nagged — a "no" is remembered per show, and a sequel already on
// your list is never offered.
const NEXT_SKIP_KEY='next_declined';
function nextDeclined(){try{const v=JSON.parse(localStorage.getItem(NEXT_SKIP_KEY)||'[]');return Array.isArray(v)?v:[];}catch{return[];}}
function declineNext(aniId){try{const l=nextDeclined();if(!l.includes(aniId)){l.push(aniId);localStorage.setItem(NEXT_SKIP_KEY,JSON.stringify(l.slice(-300)));}}catch{}}
// One small query — the direct sequel only. The full franchise walk is many
// requests, and finishing a show shouldn't kick one off.
async function fetchSequel(aniId){
  const q=`query($id:Int){Media(id:$id){relations{edges{relationType node{id type isAdult genres format status episodes seasonYear title{romaji english} coverImage{large}}}}}}`;
  try{
    const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query:q,variables:{id:aniId}})});
    if(!r.ok)return null;
    const edges=((((await r.json()).data||{}).Media||{}).relations||{}).edges||[];
    const e=edges.find(x=>x&&x.relationType==='SEQUEL'&&x.node&&x.node.type==='ANIME'&&!isAdultMedia(x.node));
    return e?e.node:null;
  }catch(e){return null;}
}
// Finishing something used to pop a sheet, once, and remember a "Not now"
// forever — so the answer to "what's next?" existed for about four seconds and
// then never again. The lookup is the same; what changes is that the result is
// kept on the item, where the cover card and the show page can both point at it
// for as long as it's true.
function nextUpOf(a){
  if(!a||kindOf(a)!=='watch')return null;
  if(a.idWeak)return null;            // including any stored before the link was doubted
  const n=a.nextUp;
  if(!n||!n.id)return null;
  // A stored answer says nothing about the question it answered, and this one is
  // derived from an id that can change under it — a title re-matched, edited or
  // imported keeps whatever sequel the OLD id had. That is how a finished show
  // ends up offering another show's next season, in full confidence, forever,
  // because nothing ever asks the question a second time.
  //
  // So it carries the id it came from and is only shown while that still matches.
  // One that cannot vouch for itself is not displayed and is queued to be asked
  // again, which is a blank space for one pass rather than a wrong answer for good.
  if(+n.from!==(+a.aniId||0))return null;
  if(anime.some(x=>x.aniId===n.id))return null;   // on the list already — seen it, or watching it
  try{if(nextDeclined().includes(n.id))return null;}catch(e){}   // told us no
  return n;
}
function clearNextUp(id,ev){
  if(ev&&ev.stopPropagation)ev.stopPropagation();
  const a=anime.find(x=>x.id===id);if(!a||!a.nextUp)return;
  try{declineNext(a.nextUp.id);}catch(e){}
  delete a.nextUp;touch(a);save();render();
  if(detailId===id)renderDetail();
}
function addNextUp(id,ev){
  if(ev&&ev.stopPropagation)ev.stopPropagation();
  const a=anime.find(x=>x.id===id);const n=a&&nextUpOf(a);if(!n)return;
  const item=seasonToItem({aniId:n.id,malId:0,title:n.title,img:n.img||'',episodes:n.eps||0,year:n.year||0},n.soon?'plan':'watching');
  anime.unshift(item);
  delete a.nextUp;touch(a);
  save();render();
  try{fetchCovers();}catch(e){}
  openDetail(item.id);
  toast(n.soon?('Added '+item.title+' to Plan'):('Added '+item.title));
}
async function offerNextSeason(a){
  if(!a||kindOf(a)!=='watch'||!a.aniId)return;
  if(a.idWeak)return;                 // a sequel of the wrong show is not a sequel
  const nxt=await fetchSequel(a.aniId);
  if(!nxt||!nxt.id)return;
  if(nextDeclined().includes(nxt.id))return;                 // they already said no
  if(anime.some(x=>x.aniId===nxt.id))return;                 // already on their list
  const title=(nxt.title&&(nxt.title.english||nxt.title.romaji))||'The next season';
  const soon=nxt.status==='NOT_YET_RELEASED';
  // Record it and repaint. No sheet, nothing to dismiss, nothing lost.
  a.nextUp={id:nxt.id,title,img:(nxt.coverImage&&nxt.coverImage.large)||'',soon,eps:nxt.episodes||0,year:nxt.seasonYear||0,from:+a.aniId||0};
  touch(a);save();render();
  if(detailId===a.id)renderDetail();
}
function seasonToItem(s,status){
  return {id:uid(),kind:'watch',status,title:s.title||'Untitled',aniId:s.aniId||0,malId:s.malId||0,
    img:s.img||'',eps:s.episodes?s.episodes+' eps':'',epTotal:s.episodes||0,
    ep:status==='finished'?(s.episodes||0):0,
    time:'',genre:'',order:[],notes:'',rating:0,fav:false,upd:Date.now()};
}
