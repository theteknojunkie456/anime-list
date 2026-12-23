// ─── STATUS COLOURS ─────────────────────────────────────────────────────────
// Watching, Plan, Done, Dropped are on every card badge, every filter segment
// and every status button — four colours doing a lot of work, fixed per theme.
// They mean something personal (one person's "Dropped" is another's "paused
// forever"), so they were the obvious last thing to hand over.
const STATUS_KEY='status_colors';
const STATUS_VARS={watching:['--wat','--watbg'],plan:['--pln','--plnbg'],finished:['--fin','--finbg'],dropped:['--drp','--drpbg']};
function statusColors(){try{const v=JSON.parse(localStorage.getItem(STATUS_KEY)||'{}');return (v&&typeof v==='object')?v:{};}catch(e){return{};}}
function applyStatusColors(){
  const el=document.documentElement, m=statusColors();
  Object.values(STATUS_VARS).flat().forEach(v=>el.style.removeProperty(v));
  Object.keys(STATUS_VARS).forEach(k=>{
    const hex=m[k]; if(!hex)return;
    const [r,g,b]=_hex2rgb(hex);
    el.style.setProperty(STATUS_VARS[k][0],hex);
    el.style.setProperty(STATUS_VARS[k][1],`rgba(${r},${g},${b},0.12)`);
  });
}
function setStatusColor(k,hex,redraw){
  const m=statusColors();
  if(hex)m[k]=hex;else delete m[k];
  try{localStorage.setItem(STATUS_KEY,JSON.stringify(m));}catch(e){}
  applyStatusColors();   // --wat/--pln/--fin/--drp; the badges restyle themselves
  if(redraw!==false){try{renderStatusColorRow();}catch(e){}}
  else{const sw=document.querySelector(`#statusColorRow .stc[data-k="${k}"] .stc-sw`);if(sw)sw.style.background=hex||'';}
}
// ─── A LOOK FROM A PICTURE ──────────────────────────────────────────────────
// Drop in an image and take the app's colours from it. The pieces were all here
// already — a canvas reader for focal points, mix(), relLum(), a contrast check,
// an accent override and a surface tint — so this is mostly a matter of asking
// the right question of the pixels.
//
// The question is NOT "what colour appears most". That is almost always a muddy
// mid-grey from the background, which makes every picture produce the same
// disappointing beige. What you want is the colour a person would NAME if you
// asked them about the image: vivid, present in quantity, and not the paper it
// is printed on. So each pixel is scored by how saturated it is, and the winner
// is the best-scoring bucket rather than the biggest one.
function _rgb2hsl(r,g,b){
  r/=255;g/=255;b/=255;
  const mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn;
  let h=0;
  if(d){ h = mx===r ? ((g-b)/d+(g<b?6:0)) : mx===g ? ((b-r)/d+2) : ((r-g)/d+4); h*=60; }
  const l=(mx+mn)/2, sat=d? d/(1-Math.abs(2*l-1)) : 0;
  return [h,sat,l];
}
function _hsl2hex(h,s,l){
  const c=(1-Math.abs(2*l-1))*s, x=c*(1-Math.abs(((h/60)%2)-1)), m=l-c/2;
  let r=0,g=0,b=0;
  if(h<60){r=c;g=x;} else if(h<120){r=x;g=c;} else if(h<180){g=c;b=x;}
  else if(h<240){g=x;b=c;} else if(h<300){r=x;b=c;} else {r=c;b=x;}
  return '#'+[r,g,b].map(v=>Math.round((v+m)*255).toString(16).padStart(2,'0')).join('');
}
function paletteFromImage(img){
  const W=96,H=Math.max(24,Math.round(96*img.height/img.width));
  const c=document.createElement('canvas');c.width=W;c.height=H;
  const g=c.getContext('2d',{willReadFrequently:true});
  // Composite onto solid grey FIRST. A transparent PNG or WebP leaves the canvas
  // empty where the artwork isn't, and the antialiased edge of every shape then
  // fades toward transparent black — inventing hues that were never in the
  // picture and letting a thin outline outvote the subject. On grey, those edges
  // fade to grey and get discarded as the non-colours they are.
  g.fillStyle='#808080';g.fillRect(0,0,W,H);
  g.drawImage(img,0,0,W,H);
  const d=g.getImageData(0,0,W,H).data;
  // 24 hue buckets. Finer than that and a gradient splits its own vote.
  const N=24, score=new Float64Array(N), sumS=new Float64Array(N), sumL=new Float64Array(N), cnt=new Float64Array(N);
  let dark=0,darkN=0;
  for(let i=0;i<d.length;i+=4){
    if(d[i+3]<250)continue;                    // anything not fully opaque is an edge
    const [h,sat,l]=_rgb2hsl(d[i],d[i+1],d[i+2]);
    if(l<0.16){dark+=l;darkN++;}
    if(sat<0.22||l<0.12||l>0.93)continue;      // grey, shadow, or blown highlight
    const k=Math.min(N-1,Math.floor(h/(360/N)));
    // Saturation squared: a small area of real colour beats a large wash of nearly-grey.
    const w=sat*sat;
    score[k]+=w; sumS[k]+=sat*w; sumL[k]+=l*w; cnt[k]+=w;
  }
  let best=-1,bi=0;
  for(let k=0;k<N;k++)if(score[k]>best){best=score[k];bi=k;}
  if(best<=0)return null;                       // a genuinely colourless picture
  const hue=(bi+0.5)*(360/N);
  const sat=Math.min(0.9,Math.max(0.45,sumS[bi]/cnt[bi]));
  const lum=Math.min(0.68,Math.max(0.42,sumL[bi]/cnt[bi]));
  const accent=_hsl2hex(hue,sat,lum);
  // The tint is the same hue taken down to something that can sit under text —
  // the picture's colour, at the app's brightness, not the other way round.
  const tint=_hsl2hex(hue,Math.min(0.55,sat*0.8),0.13);
  // A second hue was computed here and thrown away: on test images it returned
  // the same value for a blue scene and a green one, because at the edges of a
  // shape the anti-aliasing invents hues that were never in the picture. A
  // number that is noise is worse than no number, so it does not ship.
  return {accent,tint};
}
function lookFromFile(file){
  if(!file)return;
  const img=new Image();
  img.onload=()=>{
    let pal=null;
    try{pal=paletteFromImage(img);}catch(e){}
    URL.revokeObjectURL(img.src);
    if(!pal){toast('No colour to take from that one. Try a busier picture',5000);return;}
    setAccent(pal.accent);
    setTint(pal.tint);
    try{renderThemeGrid();}catch(e){}
    // Show the picture next to what was taken from it. An extractor is a guess,
    // and a guess you cannot see is one you cannot disagree with — this is the
    // difference between "it went green for some reason" and "it picked that".
    try{
      const row=document.getElementById('fromImgRow');
      if(row){
        const c=document.createElement('canvas');c.width=64;c.height=64;
        const g=c.getContext('2d');
        const sc=Math.max(64/img.width,64/img.height);
        const w=img.width*sc,h=img.height*sc;
        g.drawImage(img,(64-w)/2,(64-h)/2,w,h);
        const prev=document.createElement('div');
        prev.className='fi-took';
        prev.innerHTML=`<img src="${c.toDataURL('image/jpeg',0.8)}" alt="">
          <div class="fi-took-b"><div class="fi-took-t">Taken from this</div>
            <div class="fi-took-sw"><i style="background:${pal.accent}"></i><i style="background:${pal.tint}"></i></div></div>
          <button class="fi-undo" onclick="setAccent('');setTint('');this.closest('.fi-took').remove();">Undo</button>`;
        row.querySelectorAll('.fi-took').forEach(n=>n.remove());
        row.appendChild(prev);
      }
    }catch(e){}
    toast('Colours taken. Save this look to keep it',6000);
  };
  img.onerror=()=>{URL.revokeObjectURL(img.src);toast('Could not read that image');};
  img.src=URL.createObjectURL(file);
}
function renderFromImageRow(){
  const row=document.getElementById('fromImgRow'); if(!row)return;
  row.innerHTML=`<label class="fi-drop" id="fiDrop">
      ${icon('image')}
      <span class="fi-t">Take the colours from a picture</span>
      <span class="fi-s">A cover, a screenshot, anything — drop it here or tap to choose</span>
      <input type="file" accept="image/*" onchange="lookFromFile(this.files&&this.files[0]);this.value='';">
    </label>`;
  const dz=document.getElementById('fiDrop'); if(!dz)return;
  ['dragenter','dragover'].forEach(t=>dz.addEventListener(t,e=>{e.preventDefault();dz.classList.add('over');}));
  ['dragleave','drop'].forEach(t=>dz.addEventListener(t,e=>{e.preventDefault();dz.classList.remove('over');}));
  dz.addEventListener('drop',e=>{const f=e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files[0];if(f)lookFromFile(f);});
}

// The dock's other two targets. These lived in the theme sheet once, where you
// could not see what they were doing to anything; over the live list they are
// the point rather than the clutter.
function renderTintRow(){
  const row=document.getElementById('tintRow'); if(!row)return;
  const cur=surfaceTint();
  const PICKS=['#3a2b5e','#1f3d5c','#123f3a','#4a2b2b','#3d2f1c','#2b2b33'];
  row.innerHTML=`<button class="acc-sw acc-none${cur?'':' on'}" onclick="setTint('')" title="No tint"><span>None</span></button>`
    +PICKS.map(c=>`<button class="acc-sw${cur.toLowerCase()===c?' on':''}" style="--sw:${c}" onclick="setTint('${c}')" aria-label="Tint ${c}"></button>`).join('')
    +`<label class="acc-sw acc-custom${cur&&PICKS.indexOf(cur.toLowerCase())<0?' on':''}" style="--sw:${cur||'#888'}" title="Any colour">
        <input type="color" value="${cur||'#3a2b5e'}" oninput="setTint(this.value,false)" onchange="setTint(this.value)"></label>`;
}
function renderStatusColorRow(){
  const row=document.getElementById('statusColorRow'); if(!row)return;
  const m=statusColors();
  row.innerHTML=Object.keys(STATUS_VARS).map(k=>{
    const cur=m[k]||'';
    const lbl=statusLabel(k,viewKind==='read');
    return `<label class="stc" data-k="${k}" title="${escH(lbl)}">
      <span class="stc-sw" style="background:${cur||`var(${STATUS_VARS[k][0]})`}"></span>
      <span class="stc-n">${escH(lbl)}</span>
      <input type="color" value="${cur||'#888888'}" oninput="setStatusColor('${k}',this.value,false)" onchange="setStatusColor('${k}',this.value)">
    </label>`;}).join('');
}

function renderGlowRow(){
  const row=document.getElementById('glowRow');if(!row)return;
  const m=glowMode();
  const specials=[['adaptive','Adaptive','conic-gradient(from 210deg,#ff5f8f,#f5a623,#33c65a,#3b9eff,#8b5cff,#ff5f8f)'],['theme','Theme','var(--a)'],['off','Off','']];
  const modes=specials.map(function(x){var id=x[0],lb=x[1],bg=x[2],off=(id==='off');
    return '<button class="glow-mode'+(m===id?' on':'')+'" onclick="setGlow(\''+id+'\')" aria-label="'+lb+'">'
      +'<span class="glow-sw'+(off?' glow-off':'')+'" style="background:'+(bg||'var(--bg4)')+'"></span>'
      +'<span class="glow-lb">'+lb+'</span></button>';});
  var isCustom=/^#[0-9a-fA-F]{3,8}$/.test(m);
  var cur=isCustom?m:'#8b5cff';
  var custom='<label class="glow-mode'+(isCustom?' on':'')+'" aria-label="Custom glow color">'
    +'<span class="glow-sw glow-cpick" style="background:'+cur+'"><input type="color" value="'+cur+'" oninput="glowColorLive(this.value)"></span>'
    +'<span class="glow-lb">Custom</span></label>';
  row.innerHTML='<div class="glow-modes">'+modes[0]+modes[1]+custom+modes[2]+'</div>';
}

// ─── PAINT MODE ─────────────────────────────────────────────────────────────
// Colour used to be chosen inside a sheet that covered the thing being coloured,
// which is why every attempt to explain it needed a preview — a fake card
// standing in for the real one four inches behind it.
//
// So the controls come out of the sheet and sit over your actual list. Press and
// hold the WatchList logo and a small dock appears at the bottom; everything
// above it is your own library, at full size, changing as you touch a swatch.
// Nothing is a stand-in, because nothing needs to be.
let _painting=false;
function paintOn(){return _painting;}
function startPaint(){
  if(_painting)return;
  _painting=true;
  document.documentElement.classList.add('painting');
  try{closeAll();}catch(e){}
  const el=document.createElement('div');
  el.id='paintDock';el.className='paint-dock';
  el.innerHTML=`<div class="paint-head">
      <span class="paint-t">Look</span>

      <button class="paint-done" onclick="endPaint()">Done</button>
    </div>
    <div class="paint-body">
      <div class="paint-lb">Looks</div>
      <div class="theme-grid" id="themeGrid"></div>
      <details class="paint-fold" id="paintFoldColors">
      <summary>Customize colors</summary>
      <div class="paint-lb">Accent</div>
      <div class="acc-row" id="accentRow"></div>
      <div class="paint-lb">Background</div>
      <div class="acc-row" id="tintRow"></div>
      <div class="paint-lb">Brightness</div>
      <div class="bright-row">
        <input type="range" id="brightSlider" min="0" max="100" step="1" value="0"
               oninput="setBgBright(this.value)" aria-label="Background brightness">
      </div>
      <div class="paint-savebar">
        <input class="paint-name" id="lookName" type="text" maxlength="14" autocomplete="off"
               placeholder="Name this look" aria-label="Name for your look"
               onkeydown="if(event.key==='Enter'){event.preventDefault();saveLookAsTheme();}">
        <button class="paint-save" onclick="saveLookAsTheme()"><i data-ic="check"></i> Save</button>
      </div>
      </details>
      <details class="paint-fold" id="paintFoldMore">
      <summary>More</summary>
      <div class="paint-lb" id="retroLb">Retro</div>
      <div class="acc-row" id="retroRow"></div>
      <div class="paint-lb" id="retroLb2" style="display:none">Top shadow color</div>
      <div class="acc-row" id="retroRow2" style="display:none"></div>
      <div class="paint-lb" id="retroLb3" style="display:none">Bottom shadow color</div>
      <div class="acc-row" id="retroRow3" style="display:none"></div>
      <div class="paint-lb" id="retroLb4" style="display:none">How many bits</div>
      <div class="acc-row" id="retroRow4" style="display:none"></div>
      <div class="paint-lb">Statuses</div>
      <div class="stc-row" id="statusColorRow"></div>
      <div class="paint-lb">Glow</div>
      <div class="glow-modes" id="glowRow"></div>
      <div class="paint-lb">Card size</div>
      <div class="art-seg" id="densityRow"></div>
      <div id="fromImgRow"></div>
      </details>
      <button class="th-reset" onclick="resetTheme()"><i data-ic="refresh"></i> Put everything back to default</button>
    </div>`;
  document.body.appendChild(el);
  try{renderThemeGrid();}catch(e){}
  try{renderTintRow();renderStatusColorRow();renderGlowRow();}catch(e){}
  try{const _b=el.querySelector('#brightSlider');if(_b)_b.value=bgBright();}catch(e){}
  try{hydrateIcons(el);}catch(e){}
  try{el.querySelector('.paint-body').scrollTop=0;}catch(e){}
  try{navigator.vibrate&&navigator.vibrate(12);}catch(e){}
  toast('Pick a look \u2014 your list changes as you go',2600);
}
function endPaint(){
  if(!_painting)return;
  _painting=false;
  document.documentElement.classList.remove('painting');
  const el=document.getElementById('paintDock'); if(el)el.remove();
  // The sheet owns these rows when it is open; hand them back.
  try{renderThemeGrid();}catch(e){}
}
function togglePaint(){_painting?endPaint():startPaint();}
// What you have built by hand IS a theme — an accent and a ground — so it can be
// kept as one and picked again later, alongside the seven that shipped.
function saveLookAsTheme(){
  const cs=getComputedStyle(document.documentElement);
  const accent=(accentOverride()||cs.getPropertyValue('--a').trim()||'#da374f');
  const bg=(surfaceTint()||cs.getPropertyValue('--bg').trim()||'#0a0a0c');
  // Named in the panel, not in a dialog. A modal to name a thing you just made
  // by eye is a needless stop, and prompt() blocks the page hard enough that an
  // automated pass over the UI hangs on it forever. Leave the field empty and it
  // names itself, so the naming is an option rather than a toll.
  const box=document.getElementById('lookName');
  const typed=((box&&box.value)||'').trim().replace(/[<>"'&]/g,'').slice(0,14);
  const mine=customThemes().filter(t=>/^My theme/.test(t.name||'')).length;
  const name=typed||('My theme'+(mine?' '+(mine+1):''));
  const t={id:'c'+uid(),name,emoji:'\u2726',accent,bg,darken:!surfaceTint()};
  setCustomThemes([...customThemes(),t]);
  if(box)box.value='';
  toast(`${name} saved. It's in Looks now`,2800);
  try{renderThemeGrid();}catch(e){}
}

// ─── THE WAY BACK ───────────────────────────────────────────────────────────
// A first-time visitor to this sheet reported being lost, which is what happens
// when a screen offers nine ways to change something and none to undo them. One
// button that puts every one of them back, so nothing here is a commitment.
function resetTheme(){
  ['accent_override','surface_tint','status_colors',
   'card_density','glow_mode']
    .forEach(k=>{try{localStorage.removeItem(k);}catch(e){}});
  try{applyTheme('default');}catch(e){}
  [applyAccent,applyTint,applyStatusColors,applyDensity].forEach(f=>{try{f();}catch(e){}});
  // applyGlow() does not exist and never did — this call has been silently doing
  // nothing, so resetting your appearance left the ambient glow exactly as it
  // was, still lit in the old accent. applyAmbient() is the function that reads
  // glow_mode, which the line above has just cleared.
  try{applyAmbient();}catch(e){}
  try{render();}catch(e){}
  try{renderThemeGrid();}catch(e){}
  ['renderAccentRow',
   'renderDensityRow']
    .forEach(n=>{try{window[n]&&window[n]();}catch(e){}});
  toast('Back to default');
}

// ─── SURFACE TINT ───────────────────────────────────────────────────────────
// The accent colours what you press. This colours what you press it ON — every
// panel, card, sheet and bar — which is most of the screen and, until now, the
// one part no theme let you touch without adopting its accent too.
//
// It mixes into the ACTIVE theme's own greys rather than replacing them, so the
// relationship between the five surface steps survives and a tinted Naruto still
// reads as Naruto. Read the computed values, mix, write back: CSS can't reference
// a variable it's in the middle of redefining.
const TINT_KEY='surface_tint';
function surfaceTint(){try{return localStorage.getItem(TINT_KEY)||'';}catch(e){return '';}}
function applyTint(){
  const el=document.documentElement, hex=surfaceTint();
  const keys=['--bg','--bg2','--bg3','--bg4','--bg5'];
  keys.forEach(k=>el.style.removeProperty(k));
  if(!hex)return;
  // Strength rises with the step: the deepest ground barely moves (it's what
  // keeps the app dark) while raised panels take enough to read as coloured.
  const amounts=[0.05,0.09,0.13,0.17,0.21];
  const cs=getComputedStyle(el);
  keys.forEach((k,i)=>{
    const base=(cs.getPropertyValue(k)||'').trim();
    if(!/^#/.test(base))return;
    try{el.style.setProperty(k,mix(base,hex,amounts[i]));}catch(e){}
  });
}
function setTint(hex,redraw){
  try{hex?localStorage.setItem(TINT_KEY,hex):localStorage.removeItem(TINT_KEY);}catch(e){}
  applyTint();
  if(redraw!==false){try{renderTintRow();}catch(e){}}
}
// ─── UI STYLE ───────────────────────────────────────────────────────────────
// Same app, different build. Radius is not tokenised in this file — 163 hardcoded
// values against zero uses of --r — so a style sheet that rewrote everything
// would be a refactor pretending to be a feature. These override the surfaces
// that actually carry the character: cards, sheets, bars, buttons, chips, the
// nav. Change those and the whole thing changes; change the other 140 and nobody
// can tell.

// ─── HOW MUCH FITS ──────────────────────────────────────────────────────────
// One person wants to see their whole library at a glance and another wants the
// artwork big enough to enjoy. Both are right, and the grid is already auto-fill
// — so the only thing that has to change is the minimum a poster may be, and the
// column count follows on every screen size by itself.
// Edition: how the app itself is arranged — where navigation lives, whether
// there is a hero, how big everything is. Distinct from layout, which is about a
// title, and from look, which is about corners. This one moves furniture.
// Layout: which of the three ways to show the list. Kept separate from density
// because they answer different questions — this one is "what does a title look
// like", density is "how many of them fit".
// Each option draws the thing it does. A label tells you the name of a choice;
// a diagram tells you the choice. For anything spatial — where the bar sits, how
// many fit across, how round a corner is — the drawing IS the explanation.
const DENSITY_KEY='card_density';
// `min` drives the desktop grid; `w` drives the phone's rows, which are a flex
// strip of fixed-width cards rather than a grid.
const DENSITIES={compact:{min:104,w:84,label:'Compact',sub:'More per row'},
                 comfy:{min:150,w:104,label:'Comfortable',sub:'The default'},
                 large:{min:200,w:132,label:'Large',sub:'Bigger artwork'}};
function density(){try{const v=localStorage.getItem(DENSITY_KEY);return DENSITIES[v]?v:'comfy';}catch(e){return 'comfy';}}
function applyDensity(){
  try{
    const d=DENSITIES[density()]||DENSITIES.comfy;
    const st=document.documentElement.style;
    st.setProperty('--card-min',d.min+'px');
    st.setProperty('--card-w',d.w+'px');
  }catch(e){}
}
function setDensity(d){
  try{localStorage.setItem(DENSITY_KEY,DENSITIES[d]?d:'comfy');}catch(e){}
  applyDensity();renderDensityRow();   // --card-min does the rest; no rebuild needed
}
function renderDensityRow(){
  const row=document.getElementById('densityRow'); if(!row)return;
  const cur=density();
  const N={compact:6,comfy:4,large:3};   // how many fit across, drawn to scale
  row.innerHTML=Object.keys(DENSITIES).map(k=>`<button class="art-opt has-d${cur===k?' on':''}" onclick="setDensity('${k}')">
    <i class="d-dense" style="--n:${N[k]}">${'<b></b>'.repeat(N[k])}</i>
    <span class="art-lb">${DENSITIES[k].label}</span><span class="art-sub">${DENSITIES[k].sub}</span></button>`).join('');
}
try{applyDensity();}catch(e){}
function renderAccentRow(){
  const row=document.getElementById('accentRow'); if(!row)return;
  const cur=accentOverride();
  const PICKS=['#da374f','#e0873f','#f0c92e','#5ed47a','#3fb6c9','#4f7fd4','#8b6fd4','#e0568a'];
  row.innerHTML=`<button class="acc-sw acc-none${cur?'':' on'}" onclick="setAccent('')" title="Use the theme's own accent"><span>Theme</span></button>`
    +PICKS.map(c=>`<button class="acc-sw${cur.toLowerCase()===c?' on':''}" style="--sw:${c}" onclick="setAccent('${c}')" aria-label="Accent ${c}"></button>`).join('')
    +`<label class="acc-sw acc-custom${cur&&PICKS.indexOf(cur.toLowerCase())<0?' on':''}" style="--sw:${cur||'#888'}" title="Any colour">
        <input type="color" value="${cur||'#da374f'}" oninput="setAccent(this.value,false)" onchange="setAccent(this.value)"></label>`;
}
// ─── HARMONIZE ──────────────────────────────────────────────────────────────
// A hand-picked accent and background almost never land: the accent is muddy or
// neon, the background is a flat half-dark, and the two look unrelated. This
// keeps the hues they chose — their vision — and fixes everything underneath,
// in the spaces the eye actually works in rather than in HSL.
//
// HSL is the wrong tool and it is worth saying why: at the same HSL lightness a
// yellow is roughly three times as bright as a blue, so any rule written in HSL
// treats half the colour wheel unfairly. Everything below runs in Oklab/OKLCH
// (perceptually uniform lightness, hue-independent chroma), contrast is measured
// with APCA rather than the WCAG ratio (which badly misjudges light-on-dark —
// exactly this app), out-of-gamut colours are mapped the way CSS Color 4 says
// to, and the final pair is checked under simulated colour blindness.
//
//   Oklab matrices           — Björn Ottosson
//   APCA SA98G constants     — Myndex / apca-w3
//   Gamut mapping            — CSS Color 4, binary search on chroma in OKLCH
//   CVD matrices             — Machado, Oliveira & Fernandes 2009, severity 1.0
//   Harmony findings         — Ou & Luo, two-colour harmony model

// sRGB ↔ linear light. Everything perceptual has to happen in linear light.
const srgb2lin=v=>{v/=255;return v<=0.04045?v/12.92:Math.pow((v+0.055)/1.055,2.4);};
const lin2srgb=v=>{v=Math.max(0,Math.min(1,v));v=v<=0.0031308?v*12.92:1.055*Math.pow(v,1/2.4)-0.055;return Math.round(v*255);};
function hex2oklab(hex){
  const [r,g,b]=hex2rgb(hex).map(srgb2lin);
  const l=Math.cbrt(0.4122214708*r+0.5363325363*g+0.0514459929*b);
  const m=Math.cbrt(0.2119034982*r+0.6806995451*g+0.1073969566*b);
  const s=Math.cbrt(0.0883024619*r+0.2817188376*g+0.6299787005*b);
  return [0.2104542553*l+0.7936177850*m-0.0040720468*s,
          1.9779984951*l-2.4285922050*m+0.4505937099*s,
          0.0259040371*l+0.7827717662*m-0.8086757660*s];
}
function oklab2lin(L,a,b){
  const l_=L+0.3963377774*a+0.2158037573*b, m_=L-0.1055613458*a-0.0638541728*b, s_=L-0.0894841775*a-1.2914855480*b;
  const l=l_*l_*l_, m=m_*m_*m_, s=s_*s_*s_;
  return [ 4.0767416621*l-3.3077115913*m+0.2309699292*s,
          -1.2684380046*l+2.6097574011*m-0.3413193965*s,
          -0.0041960863*l-0.7034186147*m+1.7076147010*s];
}
function hex2oklch(hex){const [L,a,b]=hex2oklab(hex);return [L,Math.hypot(a,b),((Math.atan2(b,a)*180/Math.PI)%360+360)%360];}
const linInGamut=c=>c.every(v=>v>=-0.0002&&v<=1.0002);
// CSS Color 4 gamut mapping: hold lightness and hue, binary-search the chroma
// down until the colour is displayable. Clipping RGB instead (the naive fix)
// shifts hue — a "too saturated" blue clips toward purple.
function oklch2hex(L,C,h){
  const rad=h*Math.PI/180, at=c=>oklab2lin(L,c*Math.cos(rad),c*Math.sin(rad));
  let c=Math.max(0,C);
  if(!linInGamut(at(c))){
    let lo=0,hi=c;
    for(let i=0;i<22;i++){const mid=(lo+hi)/2;if(linInGamut(at(mid)))lo=mid;else hi=mid;}
    c=lo;
  }
  return '#'+at(c).map(v=>lin2srgb(v).toString(16).padStart(2,'0')).join('');
}
// The most chroma this hue can hold at this lightness. Yellow can carry far more
// than blue; asking every hue for the same number is what makes palettes patchy.
function maxChroma(L,h){
  const rad=h*Math.PI/180;
  let lo=0,hi=0.42;
  for(let i=0;i<22;i++){const mid=(lo+hi)/2;if(linInGamut(oklab2lin(L,mid*Math.cos(rad),mid*Math.sin(rad))))lo=mid;else hi=mid;}
  return lo;
}
// APCA (SA98G). Signed Lc: positive = dark text on light, negative = light on
// dark. |Lc| 60 is body-text grade, 75+ is emphatic. Used instead of the WCAG
// ratio because WCAG 2 systematically overstates contrast on dark backgrounds.
function apcaY(hex){
  const [r,g,b]=hex2rgb(hex).map(v=>Math.pow(v/255,2.4));
  const Y=0.2126729*r+0.7151522*g+0.0721750*b;
  return Y>0.022?Y:Y+Math.pow(0.022-Y,1.414);          // black soft clamp
}
function apcaLc(txt,bg){
  const Yt=apcaY(txt),Yb=apcaY(bg);
  if(Yb>Yt){const S=(Math.pow(Yb,0.56)-Math.pow(Yt,0.57))*1.14;return S<0.1?0:(S-0.027)*100;}
  const S=(Math.pow(Yb,0.65)-Math.pow(Yt,0.62))*1.14;return S>-0.1?0:(S+0.027)*100;
}
// Machado 2009, severity 1.0 — how these colours land for a red-green colour
// blind viewer, which is roughly one man in twelve.
const CVD_M={
  protan:[0.152286,1.052583,-0.204868, 0.114503,0.786281,0.099216, -0.003882,-0.048116,1.051998],
  deutan:[0.367322,0.860646,-0.227968, 0.280085,0.672501,0.047413, -0.011820,0.042940,0.968881],
};
function cvdHex(hex,m){
  const [r,g,b]=hex2rgb(hex).map(srgb2lin);
  return '#'+[m[0]*r+m[1]*g+m[2]*b, m[3]*r+m[4]*g+m[5]*b, m[6]*r+m[7]*g+m[8]*b]
    .map(v=>lin2srgb(v).toString(16).padStart(2,'0')).join('');
}
// Perceptual distance in Oklab — the CSS Color 4 ΔEOK.
function dEok(h1,h2){const a=hex2oklab(h1),b=hex2oklab(h2);return Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);}
// Nudge one hue toward another the short way round the wheel.
function hueToward(from,to,w){const d=((to-from+540)%360)-180;return ((from+d*w)%360+360)%360;}
const hueGap=(a,b)=>{const d=Math.abs(((a-b)%360+360)%360);return d>180?360-d:d;};

// The classical schemes as OKLCH hue offsets from the accent. `partner` carries
// the ambient glow — the palette's second voice; `support` tints the background.
// Chosen by how far apart the user's OWN two colours already sit, so the result
// is the scheme they were reaching for, snapped onto exact geometry rather than
// left between two of them, which is precisely what reads as "off".
const TONE_SCHEMES=[
  [22 ,'Analogous',        32,  -32],
  [55 ,'Wide analogous',   44,  -44],
  [110,'Triadic',         120, -120],
  [150,'Split complement',150, -150],
  [181,'Tetradic',        180,   32],   // two opposite pairs, ~30° apart
];
// Hue names in OKLCH degrees — these are NOT the HSL angles (OKLCH red is ~29°,
// yellow ~110°, blue ~264°), so the bands are placed by where the eye puts them.
const TONE_HUES=[[20,'Rose'],[42,'Ember'],[62,'Rust'],[85,'Amber'],[105,'Gold'],[130,'Lime'],[152,'Jade'],[180,'Fern'],[205,'Teal'],[232,'Aqua'],[258,'Cobalt'],[285,'Indigo'],[310,'Iris'],[335,'Orchid'],[361,'Rose']];
const TONE_EMOJI=[[42,'🌸'],[62,'🔥'],[105,'🌅'],[130,'⭐'],[180,'🍀'],[232,'🌊'],[285,'💎'],[335,'🔮'],[361,'🌸']];
const pickBand=(bands,h)=>{for(const[max,val]of bands)if(h<max)return val;return bands[bands.length-1][1];};

function harmonizeTheme(){
  const aIn=document.getElementById('ctAccent'),bIn=document.getElementById('ctBg');
  if(!aIn||!bIn)return;
  const [,aC,aH]=hex2oklch(aIn.value);
  const [bL0,bC0,bH0]=hex2oklch(bIn.value);
  const light=bL0>0.62;                       // they're after a light theme — respect it
  // A colourless pick is a CHOICE — monochrome. Forcing a scheme onto it would
  // hand back a red theme nobody asked for; it only gets its depth fixed.
  const mono=aC<0.03;
  const gap=hueGap(aH,bH0);
  const [,schemeName,partnerOff,supportOff]=TONE_SCHEMES.find(s=>gap<s[0])||TONE_SCHEMES[TONE_SCHEMES.length-1];
  const support=((aH+supportOff)%360+360)%360;
  let partner=((aH+partnerOff)%360+360)%360;

  // 60 — the background covers the most surface, so it takes the quietest
  // colour: the support hue at a whisper of chroma. Ou & Luo found near-neutrals
  // sharing the palette's hue read as harmonious where flat grey reads as dead,
  // and that SLIGHT lightness differences are the disharmonious ones — so the
  // background commits to a depth instead of sitting halfway.
  const bH=mono?bH0:hueToward(bH0,support,0.7);
  const bC=mono?Math.min(bC0,0.006):Math.min(0.030,Math.max(0.012,bC0));
  const bL=light?Math.min(0.97,Math.max(0.94,bL0)):Math.min(0.24,Math.max(0.16,bL0));
  const bg=oklch2hex(bL,bC,bH);

  // 10 — the accent is the smallest area, so it earns the most intensity. Every
  // hue holds its most chroma at its OWN lightness (yellow peaks bright near
  // 0.9, blue deep near 0.5), so rather than fixing a lightness and taking what
  // chroma is left — which is what turns accents pastel — this searches the
  // whole range and keeps the most saturated colour that still clears the
  // contrast floor. Vivid first, legible always.
  // A hard contrast floor is the obvious move and it is wrong: deep hues cannot
  // meet it without being bleached. Blue at its most saturated scores APCA 19 on
  // near-black, and this app's own accent — the one that looks right — scores
  // only 33. Forcing every theme to 58 would pastel-ise half the wheel.
  // So: maximise chroma, scaled by a penalty that bites below Lc 45. Vivid hues
  // keep their punch, dim ones get lifted just far enough to be seen.
  let accent='',best=-1;
  for(let L=0.30;L<=0.94;L+=0.01){
    const hex=oklch2hex(L,mono?Math.min(aC,0.012):Math.min(0.34,maxChroma(L,aH)*0.94),aH);
    const lc=Math.abs(apcaLc(hex,bg));
    const score=mono
      ? -Math.abs(lc-62)                     // a monochrome accent just wants to read
      : hex2oklch(hex)[1]*Math.pow(Math.min(1,lc/45),0.6);
    if(score>best){best=score;accent=hex;}
  }

  // 30 — the ambient glow is the palette's second voice. Handing it the PARTNER
  // hue is what stops a custom theme reading as one colour smeared over a page.
  const glowOf=h=>oklch2hex(light?0.68:0.74,Math.min(0.20,maxChroma(light?0.68:0.74,h)*0.82),h);
  let glow=mono?oklch2hex(light?0.68:0.74,0.012,bH):glowOf(partner);
  // Two hues can be a textbook complement and still collapse into one colour for
  // a red-green colour blind viewer. If they do, rotate the partner until the
  // pair survives both protanopia and deuteranopia.
  if(!mono){
    for(let i=0;i<7;i++){
      const gap2=Math.min(dEok(cvdHex(accent,CVD_M.protan),cvdHex(glow,CVD_M.protan)),
                          dEok(cvdHex(accent,CVD_M.deutan),cvdHex(glow,CVD_M.deutan)));
      if(gap2>=0.13)break;
      partner=(partner+34)%360; glow=glowOf(partner);
    }
  }

  aIn.value=accent; bIn.value=bg;
  // Saves + applies the glow without setGlow's own toast — one button, one message.
  glowColorLive(glow);
  // Brightness rides with the theme: a light theme wants the backdrop lifted, a
  // dark one only as much lift as their own pick was already asking for.
  setBgBright(light?78:Math.max(0,Math.min(14,Math.round((bL0-0.16)*140))));
  const sl=document.getElementById('brightSlider'); if(sl)sl.value=bgBright();

  // A name that goes with it: the accent says which colour, the background says
  // which mood. Deterministic, so the same palette always earns the same name.
  const moods=light?['Dawn','Frost','Linen']:['Night','Dusk','Noir','Ink'];
  const tone=mono?(light?'Linen':'Slate'):pickBand(TONE_HUES,aH);
  const name=`${tone} ${moods[Math.round(bH/90)%moods.length]}`.slice(0,14);
  const nIn=document.getElementById('ctName'); if(nIn)nIn.value=name;
  const eIn=document.getElementById('ctEmoji'); if(eIn&&!eIn.value.trim())eIn.value=mono?'🌙':pickBand(TONE_EMOJI,aH);
  toast(`${name} · ${mono?'Monochrome':schemeName}`);
}
function saveCustomTheme(){
  const name=(document.getElementById('ctName').value.trim()||'Custom').replace(/[<>"'&]/g,'').slice(0,14);
  const emoji=(document.getElementById('ctEmoji').value.trim()||'✨').replace(/[<>"'&]/g,'').slice(0,4);
  const darken=(document.getElementById('ctDarken')||{checked:true}).checked!==false;
  const t={id:'c'+uid(),name,emoji,accent:document.getElementById('ctAccent').value,bg:document.getElementById('ctBg').value,darken};
  setCustomThemes([...customThemes(),t]);
  document.getElementById('ctName').value='';
  applyTheme(t.id);
  closeAll();   // one button: save + apply + close, so nobody re-taps into duplicate themes
  toast(`${name} applied`);
}
function deleteCustomTheme(id){
  setCustomThemes(customThemes().filter(t=>t.id!==id));
  if(curTheme===id)applyTheme('default');else renderThemeGrid();
  toast('Theme deleted');
}
function renderThemeGrid(){
  try{renderRetroRow();}catch(e){}
  try{renderAccentRow();}catch(e){}
  try{renderDensityRow();}catch(e){}
  try{renderFromImageRow();}catch(e){}
  const bs=document.getElementById('brightSlider');if(bs)bs.value=bgBright();
  const g=document.getElementById('themeGrid');if(!g)return;
  g.innerHTML=allThemes().map(t=>{
    // Show the swatch in the SAME dark background the theme actually applies —
    // otherwise a custom tile previews bright while the real theme is dark.
    const sbg=t.custom?(t.darken===false?t.bg:darkenBg(t.bg)):t.bg;
    return `
    <button class="topt${curTheme===t.id?' on':''}" onclick="pickTheme('${t.id}')">
      <div class="tswatch" style="background:linear-gradient(135deg,${sbg} 0%,${sbg}dd 100%)">
        <span>${t.emoji}</span>
        <div class="taccent-bar" style="background:${t.accent}"></div>
        ${t.custom?`<div class="tdel" onclick="event.stopPropagation();deleteCustomTheme('${t.id}')">${icon('x')}</div>`:''}
      </div>
      <div class="tname">${schEsc(t.name)}</div>
    </button>`;
  }).join('');
}

// ─── CONTINUE WATCHING ──────────────────────────────────────────────────────
// The single biggest "open app → back to watching" lever: in-progress titles that
// jump STRAIGHT into the next episode's player, skipping the detail page. Only
// anime (aniId + known episode count) can deep-link to an episode, so the rail is
// Both sides now. The note here used to say a reading equivalent "would land on
// a search, not a resume" — true before the chapters feed knew what each reader
// calls a series, and false since.
function resumeItems(pool,isRead){
  // The home screen's single watching surface: EVERY watching title, seasons of a
  // series collapsed to one card, most-recently-touched first. (The old separate
  // "Watching" row was merged in here — see renderHome. The "Watching" tab up top
  // is unaffected and still lists every title.)
  // Shows with new episodes waiting (you're "behind") float to the front — the
  // most-pressing thing to watch — then fall back to most-recently-touched.
  const behindMap={};try{behindItems().forEach(x=>{if(x&&x.a)behindMap[x.a.id]=x.behind||0;});}catch(e){}
  const list=pool.filter(a=>a.status==='watching' && kindOf(a)===(isRead?'read':'watch'))
    .sort((a,b)=>{const ba=behindMap[a.id]||0,bb=behindMap[b.id]||0;return ba!==bb?bb-ba:(b.upd||0)-(a.upd||0);});
  return collapseSeries(list).map(c=>c.a);
}
// A RAIL IS NOT A CATALOGUE.
//
// Both of these build one card per eligible title, uncapped, into a horizontal
// strip that shows about three at a time. On a 3,000-title library that is 1,490
// cards and roughly 15,000 elements of markup nobody will ever scroll to —
// measured at 939 KB of home-page HTML and 448 ms per renderHome, against 145 KB
// and 43 ms for the same page at 100 titles. The card count was never the thing
// that grew; these two rails were.
//
// Resume is sorted most-behind-first and Airing by air time, so the cap keeps
// exactly the end anyone reaches for, and every filtered view still shows the
// lot. Generous enough that nobody meets it by accident: past about twenty
// swipes a strip has stopped being a way to find anything.
const RAIL_CAP=24;
function resumeRailHTML(items,isRead){
  // Reading was excluded because it "has no episode deep-link". That stopped
  // being true when chapter links landed — readManga(id, chapter) opens a
  // specific chapter the same way watching opens an episode — so the reading
  // side was missing its most useful shelf for no remaining reason.
  if(!items||!items.length) return '';
  const card=a=>{
    // Titles with a known episode count show "Episode N" + a progress bar (resume);
    // ones without (movies, or metadata not yet fetched) just show the title, so the
    // merged-in Watching titles still render cleanly.
    // Chapters are open-ended: a running series has no total, so "chapter 132 of
    // ?" can't be a progress bar. Show the next number, skip the bar.
    const known=isRead?((a.ep||0)>0):!!a.epTotal;
    // The number and the position belong ON the still — that's where every video
    // UI puts them, and it frees the line underneath for the title alone instead
    // of "Episode 6 · 12:04 in" competing with it.
    const res=isRead?0:resumeAt(a);
    const next=isRead?((a.ep||0)+1):(known?Math.min((a.ep||0)+1,a.epTotal):0);
    const p=(!isRead&&known)?Math.round(prog(a)*100):0;
    const showBar=!isRead&&known;
    const art=titleBg(a)||a.img;
    const ch=((a.title||'?').trim()[0]||'?').toUpperCase().replace(/['"<&]/g,'?');
    const bg=art?`<img class="rz-img" decoding="async" src="${escH(art)}" loading="lazy" alt="" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'rz-ph',textContent:'${ch}'}))">`:`<div class="rz-ph">${ch}</div>`;
    return `<button class="rz-card" onclick="${isRead?`readManga('${a.id}',${next})`:`resumeWatch('${a.id}')`}">
      ${bg}<div class="rz-scrim"></div>
      <div class="rz-play">${icon(isRead?'book':'play')}</div>
      ${known?`<div class="rz-ep">${isRead?'CH':'EP'} ${next}</div>`:''}
      ${res?`<div class="rz-at">${fmtPos(res)}<span>/${fmtPos(a.posOf||0)}</span></div>`:''}
      <div class="rz-meta"><div class="rz-title">${schEsc(a.title)}</div></div>
      ${res?`<div class="rz-bar"><div class="rz-fill" style="width:${Math.round(res/(a.posOf||1)*100)}%"></div></div>`
           :(showBar?`<div class="rz-bar"><div class="rz-fill" style="width:${p}%"></div></div>`:'')}
    </button>`;
  };
  // Loop the row when there's enough to overflow: render the set twice so it can
  // scroll forever, wrapping seamlessly at the seam (see rzLoop).
  const loop=items.length>=3;
  const cards=(loop?items.concat(items):items).map(card).join('');
  // The hero directly above this says "Continue watching" over one title, and
  // this shelf said it again over a different set — the same two words a thumb
  // apart, naming two things, which reads as the hero having fallen out of the
  // shelf rather than as two sections. The hero keeps the phrase because it is
  // describing what you are doing; the shelf is the queue behind it, so it is
  // named for its place in the queue. It also happens to be the only name here
  // that is true of a reading list as well.
  return `<div class="rz-sec"><div class="rz-head" style="--fill:${shelfFill(items)}">Up next</div>
    <div class="rz-scroll" id="rzScroll"${loop?' data-loop="1"':''}>${cards}</div></div>`;
}
// Seamless infinite horizontal loop. The items are rendered twice; when the
// scroll settles inside the second copy we jump back by one copy-width — same
// pixels, so it's invisible. Critically this happens ONLY after scrolling STOPS,
// never mid-gesture: adjusting scrollLeft while iOS momentum is running fights
// the fling (that was the lag — a hard flick kept getting yanked back).
function rzLoop(){
  const sc=document.getElementById('rzScroll');
  if(!sc||sc.dataset.loop!=='1'||sc._looped)return;
  sc._looped=true;
  let t=0;
  const settle=()=>{
    const half=sc.scrollWidth/2; if(half<10)return;
    if(sc.scrollLeft>=half) sc.scrollLeft-=half;        // deep in copy 2 → rewind one copy
    else if(sc.scrollLeft<1) sc.scrollLeft+=half;       // rubber-banded to the start → advance one
  };
  sc.addEventListener('scroll',()=>{clearTimeout(t);t=setTimeout(settle,140);},{passive:true});
}
function resumeWatch(id){
  // exactly what Watch now does, but invoked from the rail — straight to the episode
  watchAnime(id);
}
// ─── QUICK PICKS — a "help me decide" strip (watch list only) ────────────────
// Minutes left to finish a title — powers the "Short one" pick.
function qpLeftMins(a){
  const per=a.dur||24, total=a.epTotal||0;
  if(!total) return 1e9;                          // unknown length → never "shortest"
  const done=Math.min(a.ep||0,total);
  return Math.max(per,(total-done)*per);
}
function quickPickStripHTML(pool,isRead){
  if(isRead) return '';                            // watch list only for now
  if(pool.filter(a=>a.status==='watching'||a.status==='plan').length<2) return '';
  // One chip, not four. The moods still exist — they live inside the picker now,
  // where you can change your mind without going back to the home screen.
  return `<div class="qp-sec"><div class="qp-chips"><span class="qp-head">Not sure what to watch?</span>
    <button class="qp-chip" onclick="decideForMe()">${icon('compass')}<span>Pick one for me</span></button>
    ${(isAdminDevice()&&pool.filter(a=>a.status==='plan').length>=3)?`<button class="qp-chip" onclick="openNatural()">${icon('layers')}<span>Natural selection</span></button>`:''}</div></div>`;
}
// ─── HOME RENDER ────────────────────────────────────────────────────────────
function sorted(list){
  const l=[...list];
  if(sortMode==='az')l.sort((a,b)=>a.title.localeCompare(b.title));
  else if(sortMode==='rating')l.sort((a,b)=>(b.rating||0)-(a.rating||0));
  else if(sortMode==='score')l.sort((a,b)=>(b.aniScore||0)-(a.aniScore||0));   // AniList community score, unrated last
  else if(sortMode==='progress')l.sort((a,b)=>prog(b)-prog(a));
  else if(sortMode==='duration')l.sort((a,b)=>(totalWatchMins(a)||Infinity)-(totalWatchMins(b)||Infinity));   // shortest first
  else l.sort((a,b)=>(b.upd||0)-(a.upd||0));
  return l;
}
function prog(a){return a.status==='finished'?1:(a.epTotal?Math.max(0,Math.min(1,(a.ep||0)/a.epTotal)):0);}
// ── WHAT IS LEFT ───────────────────────────────────────────────
// Everything the app counted, it counted the way round that has no end in it.
// 9 / 24 is where you are. Hours watched is where you have been. Neither of
// them is a finish line, and the thing is called a LIST — a list is something
// you get to the bottom of.
// Zero where there is nothing honest to count against: an open-ended manga, a
// movie, a title the database never matched. A guessed remainder is worse than
// no remainder, because it is the number somebody would plan an evening around.
function leftOf(a){
  if(!a||a.status==='finished')return 0;
  const t=+a.epTotal||0; if(!t)return 0;
  return Math.max(0,t-Math.min(+a.ep||0,t));
}
// Can it actually be crossed off tonight? A season with its finale still to air
// cannot, however close the count looks — "2 left" about an episode that comes
// out on Saturday is a promise the list cannot keep, and the one kind of wrong
// that would make the whole idea untrustworthy.
function finishable(a){
  if(!a||a.status!=='watching')return false;
  if(!leftOf(a))return false;
  if(a.airAt&&a.airAt*1000>Date.now())return false;
  return true;
}
// One sitting, not one weekend. Three episodes is an evening; ten is a plan,
// and a shelf of plans is the backlog again under a kinder name.
const FINISH_REACH=3;
function nearlyDone(list){
  return (list||[]).filter(a=>finishable(a)&&leftOf(a)<=FINISH_REACH)
    .sort((x,y)=>leftOf(x)-leftOf(y)||(y.upd||0)-(x.upd||0));
}
// The whole list as one figure. Dropped titles are left out of both halves:
// dropping something is a decision, not outstanding work, and counting it as
// unfinished means the only way to reach 100% is to finish things you chose
// not to.
function finishLine(list){
  const L=(list||[]).filter(a=>a&&a.status!=='dropped');
  const total=L.length, done=L.filter(a=>a.status==='finished').length;
  let eps=0,chs=0,mins=0;
  L.forEach(a=>{ const k=leftOf(a); if(!k)return;
    if(kindOf(a)==='read')chs+=k; else {eps+=k;mins+=k*(+a.dur||24);} });
  return {total,done,pct:total?Math.round(done/total*100):0,eps,chs,hrs:Math.round(mins/60)};
}
// How far through a whole shelf you are: the mean of its titles' progress. The
// hairline at the head of each shelf is filled to this, so the rule that
// separates the heading from its count is also reporting something. A shelf
// with nothing started returns 0% and the rule is simply a rule.
// The shelf is the point of the whole idea: the titles one evening from done,
// nearest first. Seasons are NOT collapsed here — everywhere else on home a
// stack of seasons is one card because you are browsing a show, but this shelf
// is about a specific season being two episodes from over, and folding it into
// its siblings hides exactly the thing it exists to say.
function nearlyRowHTML(items){
  if(!items||!items.length)return '';
  const cells=items.map(a=>({a,n:1}));
  return `<div class="row-sec" data-amb="${titleAccent(items[0])}">
    <div class="row-head" style="--rc:${(STATUS_META.finished||{}).color||'var(--a2)'};--fill:${shelfFill(items)}">
      <div class="row-title">Nearly done</div><div class="row-count">${cells.length}</div></div>
    ${railScroll(cells,'watching')}</div>`;
}
function shelfFill(items){
  if(!items||!items.length)return '0%';
  let t=0;for(const a of items)t+=prog(a);
  return Math.round(t/items.length*100)+'%';
}
// Total minutes to watch every episode. Uses the real per-episode runtime (a.dur,
// filled from AniList) × episode count; falls back to the stored "~N hrs" string,
// then to a 24-min TV estimate — so every title has a sortable, showable duration.
function totalWatchMins(a){
  if(a.dur&&a.epTotal)return a.dur*a.epTotal;
  if(a.dur&&!a.epTotal)return a.dur;              // a movie
  const h=parseHrs(a.time); if(h)return Math.round(h*60);
  if(a.epTotal)return 24*a.epTotal;
  return 0;
}
// ─── WHAT YOU ACTUALLY GOT THROUGH ──────────────────────────────────────────
// Stats measured hours by reading the "~N hrs" string on a title. Most entries
// don't have one — it's only set on some import paths — so a list with hundreds
// of episodes behind it could report single-digit hours, and everything you
// dropped halfway counted as nothing at all.
//
// These three are the shared answer, used by every count in the app: episodes
// you got through, minutes per episode with the same fallbacks as everywhere
// else, and the two multiplied. Reading is counted in chapters, never in hours —
// there is no honest minutes-per-chapter number, and inventing one would put a
// made-up figure in the middle of the one screen that is meant to be true.
function perEpMins(a){
  if(a&&a.dur)return a.dur;
  const t=totalWatchMins(a);
  if(t&&a&&a.epTotal)return t/a.epTotal;
  return 24;
}
function epsDone(a){
  if(!a)return 0;
  if(a.status==='finished')return Math.max(0,a.epTotal||a.ep||0);   // finished means all of it
  return Math.max(0,a.ep||0);                                        // dropped halfway still counts
}
function watchedMins(a){
  if(!a||kindOf(a)==='read')return 0;
  return Math.round(epsDone(a)*perEpMins(a));
}
function libraryTotals(list){
  const L=list||anime||[];
  let mins=0,eps=0,chaps=0;
  L.forEach(a=>{
    if(kindOf(a)==='read')chaps+=epsDone(a);
    else{eps+=epsDone(a);mins+=watchedMins(a);}
  });
  return {mins,eps,chaps,hrs:Math.round(mins/60),days:+(mins/1440).toFixed(1)};
}

// Estimated minutes for the side films in a title's watch order (~110 min each).
function filmMins(a){const n=(a.order||[]).filter(s=>/^movie:/i.test(s)).length;return n*110;}
// The pixel font has no tilde worth the name — it draws one as a dash, so
// "about five hours" reads as MINUS five hours on every card in retro. The
// approximation is worth saying where the font can say it, and not worth saying
// wrong where it cannot.
function approx(v){
  try{ if(document.documentElement.hasAttribute('data-retro'))return String(v); }catch(e){}
  return '~'+v;
}
function fmtWatch(mins){
  if(!mins)return '';
  if(mins<60)return approx(mins+'m');
  const h=Math.round(mins/60);
  if(h<48)return approx(h+'h');
  return approx(h+'h')+` · ${Math.round(h/24)}d`;
}
// per-title theming: user's own bg wins over AniList banner; accent follows the same source.
// Your own background always wins and is always yours. An AniList banner is only
// used when it can be shown to belong to THIS title: it carries the id it was
// fetched for, and if that does not match the title's own id it is somebody
// else's artwork and is not drawn. Banners saved before the stamp existed cannot
// be checked, so `repairBanners()` re-derives them once rather than trusting them.
// MORE PIXELLY, THE ONLY WAY THAT ACTUALLY WORKS.
// Two attempts failed at making the browser throw pixels away: a transform-scale
// trick (Chrome re-rasterises at the final size, so nothing is lost) and an SVG
// tile filter (its cells never filled). The answer is not to discard pixels at
// all — it is to ASK FOR FEWER. AniList serves every cover at more than one size
// off the same path, so retro points at the small one and lets it scale up.
// A ~100px source in a 200px card, drawn nearest-neighbour, is genuinely blocky:
// real pixels, no canvas, and it downloads less than it did before.
// 64-bit keeps the full-size art, because that setting is meant to be the good
// screen — the palette does the work there.
function pxSrc(url){
  try{
    if(!retroMode())return url;
    // Asking for the small file was the old way of throwing pixels away, and it is
    // exactly what made the look depend on which size a cover happened to have.
    // The block count is fixed now, so the source only decides how clean each
    // block's colour is — more source per block is better, never worse.
    return url;
  }catch(e){return url;}
}
// ─── REAL BLOCKS ────────────────────────────────────────────────────────────
// The one method that genuinely mosaics an image is to resample it yourself:
// draw it into a tiny canvas with smoothing off, then let that tiny picture
// scale back up. Everything else I tried was the browser politely refusing to
// lose quality.
//
// This is the machinery that once sat overnight at "45396 / 45400", so it is
// built to be incapable of that:
//   - no requestAnimationFrame, no progress counter, no pending/stuck bookkeeping.
//     Those were the parts that could never finish, not the drawing.
//   - one shot per image, marked on the element, so a re-render cannot re-enter it.
//   - a cache keyed by URL AND block size, so 186 cards that share art cost one
//     canvas between them, and switching bits does not redo what is already done.
//   - the source is fetched into a SEPARATE Image with crossOrigin set, so the
//     picture you are looking at is never held up by this, and a host that
//     refuses CORS simply fails that one probe and is left alone forever.
//   - a hard cap per pass, so a big list spreads over several idle turns instead
//     of doing 186 canvases in one frame.
// EVERY piece of artwork in the app, in one place. The airing row was smooth
// while the grid below it was blocky, because this list lived in two forms — a
// selector for the canvas pass and a different one for the colour filter — and
// they drifted. One list, both consumers.
// EVERY picture, not most of them. Eight classes were listed and the app draws
// artwork in fifteen, so the schedule thumbnails, the For You rail, the resume
// card, the recommendation notes and the trail all stayed smooth while
// everything around them went to pixels — which reads as the effect failing
// rather than as a choice.
const PX_ART=['.pcard-img','.rz-img','.pk-cover','.dt-cover','.dt-banner-img','.hero-bg-img',
  '.sd-art','.rtm-art','.fy-img','.pick-img','.ptrail-art','.rc-note-img',
  '.sched-thumb'];
const _pxCache=new Map();
const PX_MAX_PER_PASS=12;
// 64-bit used to return 0 — no canvas, no blocks — on the theory that it was the
// "good screen" whose palette did the work. But it is the DEFAULT, so the common
// case was retro with no pixels in it at all. Every level blocks now; 64 is
// simply the gentlest.
// The divisor: a /cover/medium/ source is about 100px, so 8-bit at 6 leaves a
// ~17px picture to blow back up. Nine was past the point where a face survived
// it, which reads as damage rather than as a low-resolution screen.
// How many source pixels collapse into one block. Bigger is blockier. Tied to the
// setting above, because a control that reads back the same picture at every
// position is not a control.
// How wide one block lands ON SCREEN, in CSS pixels.
//
// This used to be a divisor on the source file, and that is the whole bug behind
// "some covers are sharp": AniList serves the same art at several sizes, so a
// cover fetched at 100px became ~17 blocks across and one fetched at 460px became
// ~77 — the second is barely pixelated at all, sitting in a row of the first.
// Nothing about the picture on screen decided that; the file it happened to come
// in did. Measuring the block against the CARD instead makes every cover identical
// whatever it was fetched at, which is the point of a look.
function pxBlock(){
  switch(retroBits()){
    case 'off': return 0;      // nothing resampled
    case '8':   return 6;      // coarse cells
    case '64':  return 2;      // a fine grid
    default:    return 3;      // 16: the middle, and what the covers match
  }
}
// Blocks across this element, from how wide it actually is. Falls back to a
// typical card when it has not been laid out yet, and never goes under 16 —
// below that a cover stops being a picture.
function pxCells(el,px,natW,natH){
  let w=0;
  try{w=el.clientWidth||el.getBoundingClientRect().width||0;}catch(e){}
  if(!w)w=200;
  const cells=Math.max(16,Math.round(w/Math.max(1,px)));
  const ratio=(natW&&natH)?(natH/natW):1.42;
  return {w:cells,h:Math.max(16,Math.round(cells*ratio))};
}
function pxOne(img,n){
  const src=img.getAttribute('data-pxsrc')||img.getAttribute('src')||'';
  if(!src)return;
  // Artwork somebody uploaded is a data: URL, and skipping those is why a row of
  // pixelated covers had a sharp one sitting in the middle of it. There is no
  // network and no CORS question here — it is already local — so it takes the
  // canvas path directly, which is the same path a cross-origin cover ends up on.
  if(src.slice(0,5)==='data:'){
    img.dataset.pxd='1';
    try{pxCanvasFallback(img,n);}catch(e){try{delete img.dataset.pxd;}catch(_){}}
    return;
  }
  img.dataset.pxd='1';                                   // never twice, whatever happens next
  const key=src+'|'+n;
  const hit=_pxCache.get(key);
  if(hit){ img.setAttribute('data-pxsrc',src); img.src=hit; return; }
  const probe=new Image();
  probe.crossOrigin='anonymous';                         // required, or the canvas is tainted
  // THE TRAP THAT MADE THIS DO NOTHING.
  // The card already fetched this exact URL for display, WITHOUT crossOrigin, so
  // the browser has a cached response carrying no CORS headers. A second request
  // for the same URL — even one asking for CORS — is served from that cache,
  // fails the check, and lands in onerror. Silently. Every image, every time.
  // A query string the CDN ignores gives it a cache entry of its own, fetched
  // with the headers this needs.
  const bust=src+(src.indexOf('?')>=0?'&':'?')+'wlpx=1';
  probe.onload=()=>{
    try{
      const {w,h}=pxCells(img,n,probe.naturalWidth,probe.naturalHeight);
      const c=document.createElement('canvas'); c.width=w; c.height=h;
      const x=c.getContext('2d'); if(!x)return;
      x.imageSmoothingEnabled=false;
      x.drawImage(probe,0,0,w,h);
      const url=c.toDataURL('image/png');                // throws if tainted -> caught
      _pxCache.set(key,url);
      if(_pxCache.size>400)_pxCache.clear();             // a ceiling, not a leak
      img.setAttribute('data-pxsrc',src);
      img.src=url;
    }catch(e){}
  };
  // A failure here is not permanent: the mark is lifted so a later pass can try
  // again (a cold CDN, a dropped connection). It will not spin, because a pass
  // only runs on render and only twelve images at a time.
  // A host that sends no CORS headers at all cannot be read back, and giving up
  // here is why one cover sat crisp in a grid of pixelated ones — retro looking
  // broken on exactly the images it could not reach.
  //
  // But tainting only blocks READING a canvas. Drawing into one is fine, and so
  // is showing it. So the fallback never reads: it draws the picture small and
  // lets the browser blow the canvas itself back up with image-rendering set to
  // pixelated. Same look, no pixel access, works on any host.
  probe.onerror=()=>{ try{pxCanvasFallback(img,n);}catch(e){ try{delete img.dataset.pxd;}catch(_){} } };
  probe.src=bust;
}
function pxCanvasFallback(img,n){
  const src=img.getAttribute('data-pxsrc')||img.getAttribute('src')||'';
  if(!src||img.previousElementSibling&&img.previousElementSibling.dataset&&img.previousElementSibling.dataset.pxc==='1'){return;}
  const raw=new Image();                                  // no crossOrigin: we never read it
  raw.onload=()=>{
    try{
      if(!img.isConnected)return;
      const {w,h}=pxCells(img,n,raw.naturalWidth,raw.naturalHeight);
      const c=document.createElement('canvas'); c.width=w; c.height=h;
      const x=c.getContext('2d'); if(!x)return;
      x.imageSmoothingEnabled=false;
      x.drawImage(raw,0,0,w,h);
      // Wears the image's own classes so it lands at exactly the same size and
      // shape — the card has no idea it is looking at a canvas.
      c.className=img.className; c.dataset.pxc='1';
      c.style.imageRendering='pixelated';
      img.parentNode.insertBefore(c,img);
      img.style.display='none'; img.dataset.pxHidden='1';
    }catch(e){ try{delete img.dataset.pxd;}catch(_){} }
  };
  raw.onerror=()=>{ try{delete img.dataset.pxd;}catch(e){} };
  raw.src=src;
}
