// ─── PUSH NOTIFICATIONS (companion notify worker matches AniList media ids) ──
function notifyOn(){try{return localStorage.getItem('notify_on')==='1';}catch{return false;}}
function setNotifyOn(v){try{if(v)localStorage.setItem('notify_on','1');else localStorage.removeItem('notify_on');}catch{}}
function pushSupported(){return ('Notification'in window)&&('PushManager'in window)&&('serviceWorker'in navigator);}
// aniIds of the shows we want the worker to poll: Watching/Plan watch items that have a captured AniList id.
function upcomingRelated(){try{return (JSON.parse(localStorage.getItem('upcoming_related')||'[]')||[]).filter(r=>r&&r.aniId);}catch(e){return[];}}
function notifyAnimeIds(){const own=anime.filter(a=>kindOf(a)==='watch'&&(a.status==='watching'||a.status==='plan'||a.status==='finished')&&a.aniId).map(a=>a.aniId);const rel=upcomingRelated().map(r=>r.aniId).filter(Boolean);return [...new Set(own.concat(rel))];}
// Manga you're actually following. Anime gets an airing time; manga gets a
// chapter count, so the server watches that count and tells you when it moves.
// 'finished' is in here for the same reason it's in the anime list: a series you
// have caught up on is the one you most want told about. Plenty of people mark
// an ongoing manga Read once they're current rather than leaving it Reading, and
// those were getting no chapter alerts at all. A genuinely completed series
// costs nothing to carry — its chapter count never moves, so it never fires.
function notifyMangaIds(){return [...new Set(anime.filter(a=>kindOf(a)==='read'&&(a.status==='watching'||a.status==='plan'||a.status==='finished')&&a.aniId).map(a=>a.aniId))];}
async function getPushSub(){try{const reg=await navigator.serviceWorker.ready;return await reg.pushManager.getSubscription();}catch{return null;}}
async function enableNotify(){
  if(typeof IS_NATIVE!=='undefined'&&IS_NATIVE){setNotifyOn(true);try{nativeScheduleNotifs();}catch{}toast('Notifications on');renderNotifyUI();return;}
  if(!pushSupported()){toast('On iPhone: Add to Home Screen first (iOS 16.4+)');renderNotifyUI();return;}
  try{
    const perm=await Notification.requestPermission();
    if(perm!=='granted'){toast('Notifications not allowed');renderNotifyUI();return;}
    const reg=await navigator.serviceWorker.ready;
    let sub=await reg.pushManager.getSubscription();
    if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlBase64ToUint8Array(VAPID_PUBLIC)});
    let ids=notifyAnimeIds();
    if(!ids.length){ // ids not populated yet — trigger a cover fetch (it also captures aniIds), then recompute
      toast('Loading show data…');
      try{await fetchCovers();}catch{}
      ids=notifyAnimeIds();
    }
    const r=await fetch(NOTIFY_URL+'/subscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({subscription:sub,animeIds:ids,mangaIds:notifyMangaIds(),tz:(Intl.DateTimeFormat().resolvedOptions().timeZone)||'UTC'})});
    if(!r.ok)throw new Error('subscribe '+r.status);
    setNotifyOn(true);
    toast(ids.length?`Notifications on · tracking ${ids.length} show${ids.length!==1?'s':''}`:'Notifications on · open your shows once to start tracking them');
  }catch(e){toast('Couldn’t turn on notifications. Try again');}
  renderNotifyUI();
}
async function disableNotify(){
  if(typeof IS_NATIVE!=='undefined'&&IS_NATIVE){setNotifyOn(false);try{_nfLast='';window.webkit.messageHandlers.wl.postMessage({type:'notify',items:[]});}catch{}toast('Notifications off');renderNotifyUI();return;}
  try{
    const sub=await getPushSub();
    if(sub){
      try{await fetch(NOTIFY_URL+'/unsubscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({endpoint:sub.endpoint})});}catch{}
      try{await sub.unsubscribe();}catch{}
    }
  }catch{}
  setNotifyOn(false);toast('Notifications off');renderNotifyUI();
}
let notifyUpdT;
// Proves the whole chain — VAPID signing → Apple's push service → service worker
// → your lock screen — without waiting on an episode to air.
async function sendTestNotify(){
  try{
    const reg=await navigator.serviceWorker.ready;
    const sub=await reg.pushManager.getSubscription();
    if(!sub){toast('Turn notifications off and on again');return;}
    toast('Sending…');
    const r=await fetch(NOTIFY_URL+'/test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({endpoint:sub.endpoint})});
    const d=await r.json().catch(()=>({}));
    if(r.ok&&d.ok){toast('Sent. It should arrive in a second');return;}
    if(r.status===410||r.status===404){ // endpoint died (usually a reinstall) — re-subscribe
      toast('Subscription expired. Turning it back on');
      setNotifyOn(false);await enableNotify();return;
    }
    toast('Test failed'+(d.status?' ('+d.status+')':''));
  }catch(e){toast('Test failed. Check your connection');}
}
function scheduleNotifyUpdate(){if(!notifyOn())return;clearTimeout(notifyUpdT);notifyUpdT=setTimeout(notifyUpdate,2500);}
// Keep the worker's tracked list current (fire-and-forget).
// A live push subscription IS the consent — it only exists because they granted
// permission on this device. Gating on the local notifyOn() flag as well meant a
// device whose flag drifted (cleared storage, restored backup, a build that
// never set it) kept its subscription on the server with an EMPTY show list: the
// broadcasts arrived, but the every-15-minutes airing check had nothing to look
// at, so "new episode" alerts could never fire. Now the subscription decides.
// This sends whatever the list holds RIGHT NOW, and it replaces the server's
// copy outright — so a single call made before the list has loaded wipes it.
// That is not hypothetical: a tracked list went from 99 shows and 3 manga to 1
// and 0, which silently ends every episode and chapter alert until something
// happens to send a good list again.
//
// A real list doesn't collapse by 90% in one step. A collapse like that means
// the list wasn't ready, not that it was emptied — so it's refused, and the
// previous good list stays. Deleting everything deliberately still works: it
// just takes the next update, once the count is genuinely small.
const NOTIFY_SENT_KEY='wl_notify_count';
// Per-kind high-water marks, so a collapse in one kind can't hide behind the
// size of the other.
const NOTIFY_KINDS_KEY='wl_notify_kinds';
let _nuLast='';
async function notifyUpdate(){
  if(!pushSupported())return;
  try{
    const sub=await getPushSub();if(!sub)return;
    // While locked, `anime` is an empty placeholder standing in for the real
    // list — writeLocal already refuses to persist it over the ciphertext, and
    // sending it is the same mistake against the server.
    if(typeof appLocked!=='undefined'&&appLocked)return;
    if(typeof listUntrusted!=='undefined'&&listUntrusted)return;
    const animeIds=notifyAnimeIds(),mangaIds=notifyMangaIds();
    const n=animeIds.length+mangaIds.length;
    // The count guard alone can't save a device that already sent a bad list —
    // once the server holds 1, every later 1 looks like a legitimate small list.
    // So check against what's actually STORED on the device rather than against
    // the last thing sent: if the list on disk is bigger than what's in memory,
    // memory hasn't finished loading and nothing should be sent yet.
    let stored=0;
    try{
      const raw=localStorage.getItem(LSKEY);
      if(raw){const v=JSON.parse(raw);if(Array.isArray(v))stored=v.length;}   // encrypted -> not an array -> 0, guard stays inert
    }catch(e){}
    if(stored>n+2&&stored>=5)return;              // memory behind disk — not loaded yet
    let last=0; try{last=Number(localStorage.getItem(NOTIFY_SENT_KEY))||0;}catch(e){}
    if(last>=10&&n<last*0.4)return;               // a real list doesn't collapse 90% at once
    // The guard above counts the WHOLE list, so one kind can empty out while the
    // total barely moves — a reading list going from three tracked series to one
    // is a 67% collapse in chapter alerts and about 2% of the total, which sails
    // straight through. Each kind is now checked against what it last published.
    let lastA=0,lastM=0;
    try{const p=JSON.parse(localStorage.getItem(NOTIFY_KINDS_KEY)||'null')||{};lastA=p.a||0;lastM=p.m||0;}catch(e){}
    if(lastA>=4&&animeIds.length<lastA*0.4){try{logProblem('notify','refused a collapsed episode-alert list',animeIds.length+' vs '+lastA);}catch(e){}return;}
    if(lastM>=4&&mangaIds.length<lastM*0.4){try{logProblem('notify','refused a collapsed chapter-alert list',mangaIds.length+' vs '+lastM);}catch(e){}return;}
    // Every one of these is a write on the server, and the free write quota is
    // a ceiling this project has already hit. Ticking episodes all evening
    // changes nothing the server polls — the ids only move when a title joins
    // or leaves the list — so an unchanged set must not cost one. Remembered in
    // memory only, and only once the POST has landed: a failed send has to be
    // retried, and a reload paying for one redundant write is a cheaper mistake
    // than a device that has quietly stopped publishing.
    const sig=JSON.stringify({e:sub.endpoint,a:animeIds,m:mangaIds});
    if(sig===_nuLast)return;
    await fetch(NOTIFY_URL+'/update',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({endpoint:sub.endpoint,animeIds,mangaIds})});
    _nuLast=sig;
    try{localStorage.setItem(NOTIFY_SENT_KEY,String(n));}catch(e){}
    try{localStorage.setItem(NOTIFY_KINDS_KEY,JSON.stringify({a:animeIds.length,m:mangaIds.length}));}catch(e){}
  }catch{}
}
// "I haven't seen anything" is almost always "nothing aired", not "it's broken" —
// a list of mostly finished shows can go weeks without an episode. Say what's
// tracked and what's next, so silence is explained rather than suspicious.
function nextAiring(){
  const now=Date.now();
  const up=anime.filter(a=>kindOf(a)==='watch'&&(a.status==='watching'||a.status==='plan')&&a.airAt&&a.airAt*1000>now)
                .sort((x,y)=>x.airAt-y.airAt)[0];
  if(!up)return null;
  const d=new Date(up.airAt*1000);
  const days=Math.round((up.airAt*1000-now)/86400000);
  return{title:up.title,ep:up.airEp||0,
    when:d.toLocaleDateString([],{weekday:'long'})+' '+d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}),
    rel:days<=0?'today':days===1?'tomorrow':'in '+days+' days'};
}
function notifyUIHTML(){
  if(!pushSupported()&&!(typeof IS_NATIVE!=='undefined'&&IS_NATIVE)){
    return`<div class="dt-label">${icon('bell')} Episode notifications</div>
      <p class="ai-desc">Get notified when a new episode of your Watching/Plan shows airs. <strong style="color:var(--t1)">On iPhone/iPad</strong> this needs Safari's <strong style="color:var(--t1)">Add to Home Screen</strong> (iOS 16.4+): install the app, open it from your Home Screen, then turn this on.</p>`;
  }
  const granted=(typeof IS_NATIVE!=='undefined'&&IS_NATIVE)?true:(('Notification'in window)&&Notification.permission==='granted');
  const on=notifyOn()&&granted;
  if(on){
    const n=notifyAnimeIds().length, m=notifyMangaIds().length, nx=nextAiring();
    // Chapters were never mentioned here, so a reading list could be covered by
    // nothing at all and the panel would still read "Tracking 14 shows".
    const both=`Tracking <b>${n}</b> show${n!==1?'s':''}`+(m?` and <b>${m}</b> series for new chapters`:'')+`.`;
    const status=nx
      ? `${both} Next up: <b>${schEsc(nx.title)}</b>${nx.ep?' Ep '+nx.ep:''} — ${nx.when} (${nx.rel}).`
      : `${both} <b>Nothing's airing soon</b> — most of your list has finished, so it'll stay quiet until something new drops. That's expected, not a fault.`;
    // What's NOT covered, and why. A title with no AniList id can never be
    // tracked — the alert is keyed by that id — so it drops out silently and
    // stays out. Naming it is the difference between "alerts are broken" and
    // "these two need linking".
    const notTracked=anime.filter(a=>!a.aniId&&!a.noLink&&['watching','plan','finished'].includes(a.status));
    const dropped=anime.filter(a=>kindOf(a)==='read'&&a.status==='dropped').length;
    const gaps=notTracked.length?`<p class="ai-desc" style="color:var(--a2)">
        <b>${notTracked.length}</b> ${notTracked.length===1?'title isn\u2019t':'titles aren\u2019t'} covered \u2014 ${schEsc(notTracked.slice(0,3).map(a=>a.title).join(', '))}${notTracked.length>3?` and ${notTracked.length-3} more`:''}.
        ${notTracked.length===1?'It has':'They have'} no database link, and alerts are keyed to it. Link ${notTracked.length===1?'it':'them'} from the <b>Fix</b> bar on your list.</p>`:'';
    const dropNote=dropped?`<p class="ai-desc" style="font-size:calc(12px*var(--tx,1))">${dropped} dropped series ${dropped===1?'is':'are'} deliberately left out.</p>`:'';
    return`<div class="dt-label">${icon('bell')} Episode notifications · ON</div>
      <p class="ai-desc">${status}</p>${gaps}${dropNote}
      ${(typeof IS_NATIVE!=='undefined'&&IS_NATIVE)?'':`<button class="parse-btn" style="margin-top:0" onclick="sendTestNotify()">Send a test notification</button>`}
      <button class="imp-all" style="width:100%;margin-top:8px" onclick="disableNotify()">Turn off notifications</button>`;
  }
  return`<div class="dt-label">${icon('bell')} Episode notifications · OFF</div>
    <p class="ai-desc">Get notified when a new episode of your Watching/Plan shows airs.</p>
    <button class="parse-btn" style="margin-top:0" onclick="enableNotify()">Turn on notifications</button>`;
}
// Bell in the app header mirrors the on/off state (accent + filled bell when ON, muted when OFF).
function renderNotifyBell(){
  const b=document.getElementById('notifyBell');if(!b)return;
  const granted=(typeof IS_NATIVE!=='undefined'&&IS_NATIVE)?true:(('Notification'in window)&&Notification.permission==='granted');
  const on=notifyOn()&&granted;
  b.classList.toggle('bell-on',on);
  b.innerHTML=icon(on?'bell':'bell-off');
  b.setAttribute('aria-label',on?'Episode notifications on':'Episode notifications off');
  b.setAttribute('title',on?'Notifications on':'Turn on episode notifications');
}
// Render the same enable/disable flow into every surface that hosts it (import sheet + header sheet).
function renderNotifyUI(){
  const html=notifyUIHTML();
  ['notifyBox','notifyBoxHeader'].forEach(id=>{const el=document.getElementById(id);if(el)el.innerHTML=html;});
  renderNotifyBell();
}
function openNotifySheet(){openSheet('notifySheet');renderNotifyUI();}

// ─── THEMES ────────────────────────────────────────────────────────────────
const THEMES=[
  {id:'default', name:'Default', emoji:'🌑', bg:'#111114', accent:'#e03d55'},
  // Second, not last. The row scrolls sideways, so an eighth tile is a tile
  // nobody finds — and this is the one that looks least like the others.
  // Not a palette swap either: RETRO restyles the corners, the shadows and the
  // artwork too, in the [data-retro] block in the stylesheet. One look you
  // turn on, not a new axis to choose along.
  {id:'naruto',  name:'Naruto',  emoji:'🍥', bg:'#0e0f18', accent:'#f57800'},
  {id:'sasuke',  name:'Sasuke',  emoji:'⚡', bg:'#0b0b18', accent:'#7730e8'},
  {id:'luffy',   name:'Luffy',   emoji:'🏴‍☠️',bg:'#0b1420', accent:'#d03838'},
  {id:'sanji',   name:'Sanji',   emoji:'🔥', bg:'#170d14', accent:'#f0c92e'},
  {id:'zoro',    name:'Zoro',    emoji:'⚔️', bg:'#0a140c', accent:'#26a040'},
  {id:'chopper', name:'Chopper', emoji:'🦌', bg:'#150f1c', accent:'#d84872'},
  // Near-black and one acid green. The ground goes darker than any other theme
  // here because this accent only reads as electric against something close to
  // off; on the usual #111 it just looks like a bright green.
  {id:'acid',    name:'Acid',    emoji:'🧪', bg:'#07070a', accent:'#b4ff39'},
];
function customThemes(){try{const s=store();return JSON.parse((s&&s.getItem('custom_themes'))||'[]');}catch{return[];}}
function setCustomThemes(l){try{const s=store();if(s)s.setItem('custom_themes',JSON.stringify(l));}catch{}}
function allThemes(){return THEMES.concat(customThemes().map(t=>({...t,custom:true})));}
function hex2rgb(h){h=h.replace('#','');if(h.length===3)h=h.split('').map(c=>c+c).join('');const n=parseInt(h,16);return[n>>16&255,n>>8&255,n&255];}
function mix(h1,h2,w){const a=hex2rgb(h1),b=hex2rgb(h2);return'#'+a.map((v,i)=>Math.round(v*(1-w)+b[i]*w).toString(16).padStart(2,'0')).join('');}
function relLum(h){const [r,g,b]=hex2rgb(h).map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);});return 0.2126*r+0.7152*g+0.0722*b;}
// Text on the accent: white on deep colours, near-black on bright ones. Picking
// whichever actually contrasts is what keeps a yellow theme legible.
function accentFg(h){const l=relLum(h);const w=1.05/(l+0.05),d=(l+0.05)/(relLum('#140b06')+0.05);return w>=d?'#ffffff':'#140b06';}
// A fixed muted-grey only has contrast headroom against the background it was
// picked for. Custom themes let the user choose any background, so lift the tint
// until it actually clears AA against that theme's own lightest surface.
function ensureAA(fg,bg,target=4.5){
  const ratio=(a,b)=>{const l1=Math.max(relLum(a),relLum(b)),l2=Math.min(relLum(a),relLum(b));return (l1+0.05)/(l2+0.05);};
  let out=fg;
  for(let i=0;i<60 && ratio(out,bg)<target;i++) out=mix(out,'#ffffff',0.04);
  return out;
}
// The whole app is a DARK theme — white sheet text, surfaces built by mixing the
// background toward white. So a custom background must actually be dark, or a
// bright pick (e.g. lavender #7b79e8) makes white text 3:1 and every surface wash
// into one flat colour. Keep the hue the user chose, but force it dark and not
// over-saturated so it reads as a background, not a wall of colour.
function darkenBg(h){
  const [r,g,b]=hex2rgb(h), mx=Math.max(r,g,b)/255, mn=Math.min(r,g,b)/255;
  let H=0,S=0,Li=(mx+mn)/2;
  if(mx!==mn){const d=mx-mn; S=Li>0.5?d/(2-mx-mn):d/(mx+mn);
    const R=r/255,G=g/255,B=b/255;
    H=mx===R?((G-B)/d+(G<B?6:0)):mx===G?((B-R)/d+2):((R-G)/d+4); H/=6;}
  if(Li<=0.12) return h;                 // already a dark background — leave it be
  S=Math.min(S,0.55); Li=0.09;           // preserve the tint, clamp to a dark base
  const f=(p,q,t)=>{if(t<0)t+=1;if(t>1)t-=1;if(t<1/6)return p+(q-p)*6*t;if(t<1/2)return q;if(t<2/3)return p+(q-p)*(2/3-t)*6;return p;};
  let R,G,B; if(S===0){R=G=B=Li;} else {const q=Li<0.5?Li*(1+S):Li+S-Li*S,p=2*Li-q; R=f(p,q,H+1/3);G=f(p,q,H);B=f(p,q,H-1/3);}
  return '#'+[R,G,B].map(x=>Math.round(x*255).toString(16).padStart(2,'0')).join('');
}
function rgba(h,al){const[r,g,b]=hex2rgb(h);return`rgba(${r},${g},${b},${al})`;}
// Cover-art colours arrive all over the map — washed-out pastels, near-greys,
// muddy darks — and many look awful as a UI accent (e.g. The Angel Next Door's
// pale pink). Keep the hue the art suggests, but pin saturation and lightness
// into a vivid, dark-theme-friendly band so EVERY derived accent reads as a
// deliberate colour, never muddy and never washed out.
function conditionAccent(h){
  if(!h||!/^#[0-9a-fA-F]{3,6}$/.test(h))return'';
  const [r,g,b]=hex2rgb(h),R=r/255,G=g/255,B=b/255;
  const mx=Math.max(R,G,B),mn=Math.min(R,G,B),d=mx-mn;
  let H=0,S=0,L=(mx+mn)/2;
  if(d){S=L>0.5?d/(2-mx-mn):d/(mx+mn);
    H=mx===R?((G-B)/d+(G<B?6:0)):mx===G?((B-R)/d+2):((R-G)/d+4);H/=6;}
  S=Math.min(Math.max(S,0.58),0.9);        // never muddy, never neon
  L=Math.min(Math.max(L,0.5),0.62);        // never washed-out, never too dark
  const f=(p,q,t)=>{if(t<0)t+=1;if(t>1)t-=1;if(t<1/6)return p+(q-p)*6*t;if(t<1/2)return q;if(t<2/3)return p+(q-p)*(2/3-t)*6;return p;};
  const q=L<0.5?L*(1+S):L+S-L*S,p=2*L-q;
  return '#'+[f(p,q,H+1/3),f(p,q,H),f(p,q,H-1/3)].map(x=>Math.round(x*255).toString(16).padStart(2,'0')).join('');
}
// Lightweight canvas dominant-color extractor for USER-uploaded backgrounds (local data URLs → no CORS taint).
// Downscales to 32×32, averages the vivid mid-tone pixels (skips near-black/white/gray) → a representative hex.
function dominantColor(src,cb){
  try{
    const im=new Image();
    im.onload=()=>{
      try{
        const c=document.createElement('canvas');c.width=32;c.height=32;
        const ctx=c.getContext('2d');ctx.drawImage(im,0,0,32,32);
        const d=ctx.getImageData(0,0,32,32).data;
        let r=0,g=0,b=0,n=0;
        for(let i=0;i<d.length;i+=4){
          if(d[i+3]<125)continue;
          const rr=d[i],gg=d[i+1],bb=d[i+2],mx=Math.max(rr,gg,bb),mn=Math.min(rr,gg,bb);
          if(mx<30||mn>228||mx-mn<16)continue; // too dark / too light / too gray to be a good accent
          r+=rr;g+=gg;b+=bb;n++;
        }
        if(!n){for(let i=0;i<d.length;i+=4){if(d[i+3]<125)continue;r+=d[i];g+=d[i+1];b+=d[i+2];n++;}} // fallback: plain average
        if(!n){cb('');return;}
        cb('#'+[r,g,b].map(v=>Math.round(v/n).toString(16).padStart(2,'0')).join(''));
      }catch{cb('');}
    };
    im.onerror=()=>cb('');
    im.src=src;
  }catch{cb('');}
}
const CUSTOM_VARS=['--bg','--bg2','--bg3','--bg4','--bg5','--b1','--b2','--b3','--t1','--t2','--t3','--a','--aFg','--a2','--ag','--glow','--topgrad'];
function applyCustomVars(t){
  const st=document.documentElement.style;
  const darken=t.darken!==false;
  // Darken off + a light pick -> a genuine LIGHT theme: keep the bright bg, flip text dark,
  // and stack surfaces darker (not lighter) so cards read against the page.
  if(!darken && relLum(t.bg)>0.5){
    const bg=t.bg;
    const v={
      '--bg':bg,'--bg2':mix(bg,'#000000',0.035),'--bg3':mix(bg,'#000000',0.07),'--bg4':mix(bg,'#000000',0.11),'--bg5':mix(bg,'#000000',0.15),
      '--b1':rgba(t.accent,0.12),'--b2':rgba(t.accent,0.20),'--b3':rgba(t.accent,0.32),
      '--t1':ensureAA(mix('#15151a',t.accent,0.12),bg,7),'--t2':ensureAA(mix('#45454f',t.accent,0.18),bg,4.5),'--t3':ensureAA(mix('#6c6a76',t.accent,0.14),bg,3),
      '--a':t.accent,'--aFg':accentFg(t.accent),'--a2':mix(t.accent,'#000000',0.16),'--ag':rgba(t.accent,0.16),'--glow':rgba(t.accent,0.24),
      '--topgrad':`linear-gradient(180deg,${mix(t.accent,'#ffffff',0.72)} 0%,${bg} 100%)`
    };
    CUSTOM_VARS.forEach(k=>st.setProperty(k,v[k]));
    return;
  }
  const bg=darken?darkenBg(t.bg):t.bg;   // darken off + a dark pick -> use it raw
  const bg5=mix(bg,'#ffffff',0.16);
  const v={
    '--bg':bg,'--bg2':mix(bg,'#ffffff',0.04),'--bg3':mix(bg,'#ffffff',0.08),'--bg4':mix(bg,'#ffffff',0.12),'--bg5':bg5,
    '--b1':rgba(t.accent,0.07),'--b2':rgba(t.accent,0.14),'--b3':rgba(t.accent,0.25),
    '--t1':mix('#ffffff',t.accent,0.06),'--t2':ensureAA(mix('#b3b0bb',t.accent,0.3),bg5),'--t3':ensureAA(mix('#8a8792',t.accent,0.25),bg5),
    '--a':t.accent,'--aFg':accentFg(t.accent),'--a2':mix(t.accent,'#ffffff',0.25),'--ag':rgba(t.accent,0.14),'--glow':rgba(t.accent,0.22),
    '--topgrad':`linear-gradient(180deg,${mix(t.accent,'#000000',0.82)} 0%,${bg} 100%)`
  };
  CUSTOM_VARS.forEach(k=>st.setProperty(k,v[k]));
}
function clearCustomVars(){const st=document.documentElement.style;CUSTOM_VARS.forEach(k=>st.removeProperty(k));}
// Retro left the Looks grid when it became a mode, so anyone standing on that
// theme has to be carried across rather than silently dropped onto the default
// with the treatment switched off: the mode goes on (unless they had already
// said otherwise) and the theme falls back. Runs once — after this their stored
// theme is no longer 'retro', so the branch never fires again.
// Ratings were out of five and are now out of ten. Doubling is the only honest
// automatic answer — it preserves the order and the relative distance, and it
// never invents precision — but a four was never necessarily an eight, so every
// converted rating is MARKED. The show says where its number came from and
// invites a real one, and `restar` in the search box lists every one still
// waiting. Nothing is lost either way: an untouched conversion is still a
// reasonable rating.
// Kept as the name the boot path calls, but it is no longer a one-shot: the work
// lives in normalizeRatings, which every list passes through on the way in. This
// exists so a list already sitting in memory gets the same treatment, and running
// it twice is a no-op because the mark is on the rating, not on the browser.
//
// The old localStorage flag is deliberately gone rather than checked. It could
// only ever say "this browser has done it", which stops being true the moment a
// list arrives from anywhere else — and while it was set, nothing would ever look
// again.
function migrateRatings10(){
  try{
    if(typeof appLocked!=='undefined'&&appLocked)return;
    if(typeof listUntrusted!=='undefined'&&listUntrusted)return;
    const before=(anime||[]).filter(a=>a&&a.r10from5).length;
    normalizeRatings(anime||[]);
    if((anime||[]).filter(a=>a&&a.r10from5).length!==before){try{save();}catch(e){}}
  }catch(e){}
}
function migrateRetroTheme(){
  try{
    const s=store(); if(!s)return;
    if(s.getItem('animetheme')!=='retro')return;
    if(s.getItem(RETRO_KEY)==null)s.setItem(RETRO_KEY,'1');
    s.setItem('animetheme','default');
  }catch(e){}
}
function loadTheme(){try{migrateRetroTheme();}catch(e){}try{const s=store();curTheme=(s&&s.getItem('animetheme'))||'default';}catch{curTheme='default';}applyTheme(curTheme,false);applyBright();}
// Background brightness (0–100). Lifts the dark backdrop toward light; the ambient
// glow brightens with it (see #brightVeil). Persisted per-user.
function bgBright(){try{const s=store();return parseInt((s&&s.getItem('bg_bright'))||'0',10)||0;}catch{return 0;}}
function setBgBright(v){v=Math.max(0,Math.min(100,parseInt(v,10)||0));try{const s=store();if(s)s.setItem('bg_bright',String(v));}catch{}applyBright();}
function applyBright(){
  const v=bgBright()/100*0.62;   // 0 → 0.62 max
  // set opacity directly (var() inside opacity/calc-alpha doesn't resolve reliably)
  try{const veil=document.getElementById('brightVeil');if(veil)veil.style.opacity=v.toFixed(3);}catch{}
  try{document.body.classList.toggle('bright',bgBright()>=22);}catch{}   // deepen text shadows when lifted
}
// Choosing a theme from the grid, as opposed to restoring one at boot. A theme
// is a ground AND an accent, so picking one drops the accent and tint you had
// picked over the last theme — otherwise Sasuke is red, and there is no way to
// tell from looking at the screen why.
function pickTheme(id){
  try{localStorage.removeItem(ACCENT_KEY);localStorage.removeItem(TINT_KEY);}catch(e){}
  applyTheme(id);
}
function applyTheme(id,persist=true){
  const t=allThemes().find(x=>x.id===id)||THEMES[0];
  forgetAccent();
  curTheme=t.id;
  clearCustomVars();
  document.documentElement.setAttribute('data-theme',(t.custom||t.id==='default')?'':t.id);
  if(t.custom)applyCustomVars(t);
  if(persist){try{const s=store();if(s)s.setItem('animetheme',t.id);}catch{}}
  try{applyRetroMode();}catch(e){}   // the mode, and its edge, before anything reads them
  try{applyAccent();}catch(e){}      // a chosen accent survives a theme change
  try{applyTint();}catch(e){}        // and the tint re-mixes into the new theme's greys
  try{applyAmbient();}catch(e){}
  try{nativeWidget();}catch(e){}   // the widget wears the theme too
  renderThemeGrid();
}
// ─── YOUR OWN ACCENT ────────────────────────────────────────────────────────
// A theme bundles a ground and an accent, so liking one has always meant taking
// the other. This unpicks them: keep any theme's surfaces and give it whatever
// accent you want. It writes the same four tokens a theme does, so every button,
// chip, bar and glow follows without a single component knowing about it.
//
// --aFg is computed, not chosen. It is the text that sits ON the accent, and
// getting it wrong is unreadable rather than ugly — so it is picked by contrast:
// near-black on a light accent, white on a dark one, whichever wins by measure.
// ─── ARCHIVE ────────────────────────────────────────────────────────────────
// Where Natural selection puts things. Removing a title outright is a decision
// you cannot review later — and the whole point of going through 122 of them
// quickly is that some of those calls will be wrong. So they move here, and this
// is the only screen in the app that deletes anything for good.
//
// Kept in its own key rather than as a flag on the list, so nothing that reads
// `anime` has to learn about archived items — a flag would mean auditing every
// count, filter, row and export for a case they have never had to consider.
const ARCHIVE_KEY='wl_archive';
function archiveList(){try{const a=JSON.parse(localStorage.getItem(ARCHIVE_KEY)||'[]');return Array.isArray(a)?a:[];}catch(e){return [];}}
function setArchive(l){try{localStorage.setItem(ARCHIVE_KEY,JSON.stringify(l||[]));}catch(e){}}
let _arSel=new Set();
function openArchive(){ _arSel=new Set(); openSheet('archiveSheet'); renderArchive(); }
function renderArchive(){
  const box=document.getElementById('archiveBody'), cnt=document.getElementById('arCount');
  if(!box)return;
  const list=archiveList();
  if(cnt)cnt.textContent=list.length?String(list.length):'';
  if(!list.length){
    box.innerHTML=`<p class="ai-desc">Nothing archived. Titles you set aside in Natural selection land here, and you can bring them back or clear them out.</p>`;
    return;
  }
  const sel=_arSel.size;
  box.innerHTML=`<p class="ai-desc">Tap to select. Nothing here counts toward your list or your stats.</p>
    ${list.map(a=>`<div class="ar-row${_arSel.has(a.id)?' on':''}" onclick="arToggle('${escH(a.id)}')">
        ${a.img?`<img src="${escH(a.img)}" alt="">`:`<div class="ar-ph">${escH(((a.title||'?').trim()[0]||'?').toUpperCase())}</div>`}
        <div style="flex:1;min-width:0">
          <div class="ar-t">${escH(a.title)}</div>
          <div class="ar-sub">${escH(a.status||'plan')}${a.epTotal?' · '+a.epTotal+' eps':''}</div>
        </div>
        <span class="ar-tick">${_arSel.has(a.id)?icon('check'):''}</span>
      </div>`).join('')}
    <div class="ar-bar">
      <button class="ns-act" onclick="arAll()">${icon('check')} ${sel===list.length?'None':'All'}</button>
      <button class="ns-act keep" onclick="arRestore()"${sel?'':' disabled'}>${icon('refresh')} Bring back${sel?' '+sel:''}</button>
      <button class="ns-act drop" onclick="arDelete()"${sel?'':' disabled'}>${icon('trash')} Delete${sel?' '+sel:''}</button>
    </div>`;
  try{hydrateIcons(document.getElementById('archiveSheet'));}catch(e){}
}
function arToggle(id){ if(_arSel.has(id))_arSel.delete(id); else _arSel.add(id); renderArchive(); }
function arAll(){ const l=archiveList(); _arSel = (_arSel.size===l.length) ? new Set() : new Set(l.map(a=>a.id)); renderArchive(); }
function arRestore(){
  if(!_arSel.size)return;
  const l=archiveList(), back=l.filter(a=>_arSel.has(a.id));
  setArchive(l.filter(a=>!_arSel.has(a.id)));
  // A NEW id, deliberately. Archiving writes a tombstone so the title leaves your
  // other devices, and tombstones merge as the UNION across devices — so clearing
  // one here would simply have it come back on the next sync and delete the item
  // again. Returning it as a fresh entry sidesteps that entirely; everything that
  // matters (title, status, progress, rating, art) rides along unchanged.
  back.forEach(a=>{ anime.unshift(Object.assign({},a,{id:uid(),upd:Date.now()})); });
  try{dedupeAnime();}catch(e){}          // it may have been re-added while archived
  _arSel=new Set();
  save();render();renderArchive();
  toast(`Brought back ${back.length}`);
}
function arDelete(){
  if(!_arSel.size)return;
  const n=_arSel.size;
  if(!confirm(`Delete ${n} ${n===1?'title':'titles'} for good?\n\nThis is the one place that removes them permanently \u2014 they cannot be brought back afterwards.`))return;
  setArchive(archiveList().filter(a=>!_arSel.has(a.id)));
  _arSel=new Set(); renderArchive();
  toast(`Deleted ${n}`);
}
// ─── NATURAL SELECTION (owner only) ─────────────────────────────────────────
// Shown only on a device holding the admin token, the same test the Admin row
// uses — so it follows the owner across their devices and appears for nobody
// else on the network.
//
// A plan list only ever grows: adding is one tap and removing never comes up on
// its own. This walks it one show at a time and asks a single question, with
// enough on screen to answer it — the art, what it is about, and what it would
// cost you in hours.
//
// "Remove" means REMOVE — off the list. It deliberately does not set the Dropped
// status, which means "I started this and gave up"; nothing here was ever
// started. The button is worded that way because the two would otherwise be read
// as the same thing.
//
// NOTHING IS DELETED WHILE YOU SWIPE. Drops are collected and confirmed at the
// end. A gesture that removes a title the instant it lands is a gesture that
// removes a title you meant to keep, and this list is the one thing in the app
// that must not be lost. Leaving early keeps everything.
let _nsQueue=[], _nsDrop=[], _nsIdx=0, _nsExclude=new Set();
// Two ways through the same list. One at a time asks "do you want this?", which
// is the honest question but a slow one on a hundred titles. Head to head asks
// "which of these two?", which is easier to answer — a comparison needs no
// standard, where a yes/no needs one — and it clears the list twice as fast.
const NS_MODE_KEY='ns_mode';
function nsMode(){try{return localStorage.getItem(NS_MODE_KEY)==='vs'?'vs':'solo';}catch(e){return 'solo';}}
function setNsMode(m){
  try{localStorage.setItem(NS_MODE_KEY,m==='vs'?'vs':'solo');}catch(e){}
  renderNatural();
}
function openNatural(){
  // Owner-only, like the Admin row: the entry chip is hidden for everyone else,
  // and this repeats the check so the function is not a way around that.
  if(!isAdminDevice())return;
  const pool=anime.filter(a=>a.status==='plan'&&secOf(a)===viewKind);
  if(pool.length<2){toast('Nothing in Plan to sort through');return;}
  // Slop first. On a plan list of a hundred-plus, most of what you want gone is
  // the stuff that never linked to anything: no database match, no cover, no
  // episode count. Sorting those to the front means the easy "no" decisions come
  // first and the list is visibly shorter within a minute, rather than the junk
  // being spread evenly through a long session.
  const slop=a=>(a.aniId?0:4)+(a.img?0:2)+(a.epTotal?0:1);
  _nsQueue=pool.slice().sort((x,y)=>slop(y)-slop(x));
  _nsDrop=[]; _nsIdx=0; _nsExclude=new Set();
  try{document.removeEventListener('keydown',nsKeys);document.addEventListener('keydown',nsKeys);}catch(e){}
  openSheet('nsSheet');
  renderNatural();
}
// Every card has art, even the ones that never matched a database: the poster if
// there is one, and a tinted plate with the title's initial if there isn't. The
// image sits ON TOP of the plate and removes itself if it fails to load, so a
// dead cover URL falls back instead of leaving a hole.
function nsArt(a,cls){
  const read=kindOf(a)==='read';
  const ini=escH(String(a.title||'?').trim().charAt(0).toUpperCase()||'?');
  return `<div class="${cls}"><span class="ns-ph">${icon(read?'book':'film')}<b>${ini}</b></span>`
    +(a.img?`<img src="${escH(a.img)}" alt="" onerror="this.remove()">`:'')+`</div>`;
}
// What it costs to keep, each fact carrying the icon for what it measures —
// rather than one grey run of middots that wrapped to three lines.
function nsFacts(a,tight){
  const read=kindOf(a)==='read', out=[];
  const n=a.epTotal||0;
  if(n)out.push(`<span class="ns-fact">${icon(read?'book':'film')}${n} ${read?'ch':'eps'}</span>`);
  // "~0h to watch" is what an hour-rounded number says about anything under half
  // an hour, and on the junk entries this screen shows first that was most of them.
  const mins=read?0:totalWatchMins(a);
  if(mins>=60)out.push(`<span class="ns-fact">${icon('clock')}~${Math.round(mins/60)}h</span>`);
  else if(mins>0)out.push(`<span class="ns-fact">${icon('clock')}~${Math.round(mins)} min</span>`);
  if(a.genre)String(a.genre).split(',').slice(0,tight?1:2).map(g=>g.trim()).filter(Boolean)
    .forEach(g=>out.push(`<span class="ns-fact">${escH(g)}</span>`));
  if(!a.aniId)out.push(`<span class="ns-fact warn">${icon('search')}never matched</span>`);
  return `<div class="ns-facts">${out.join('')}</div>`;
}
function nsPaintModes(){
  const el=document.getElementById('nsModes'); if(!el)return;
  const m=nsMode(), done=_nsIdx>=_nsQueue.length;
  el.style.display=done?'none':'';
  if(done){el.innerHTML='';return;}
  el.innerHTML=`<button class="ns-mode${m==='solo'?' on':''}" onclick="setNsMode('solo')">${icon('layers')}One at a time</button>`
    +`<button class="ns-mode${m==='vs'?' on':''}" onclick="setNsMode('vs')">${icon('copy')}Head to head</button>`;
}
function renderNatural(){
  const box=document.getElementById('nsBody'), cnt=document.getElementById('nsCount');
  if(!box)return;
  nsPaintModes();
  if(_nsIdx>=_nsQueue.length){ renderNaturalDone(); return; }
  if(nsMode()==='vs'&&_nsQueue.length-_nsIdx>=2){ renderNaturalVs(); return; }
  const a=_nsQueue[_nsIdx];
  if(cnt)cnt.textContent=(_nsIdx+1)+' of '+_nsQueue.length+(_nsDrop.length?' · '+_nsDrop.length+' to drop':'');
  box.innerHTML=`<div class="ns-stage" id="nsStage">
      <div class="ns-card" id="nsCard">
        <span class="ns-stamp keep" id="nsKeepStamp">Keep</span>
        <span class="ns-stamp drop" id="nsDropStamp">Remove</span>
        ${nsArt(a,'ns-art')}
        <div class="ns-body">
          <div class="ns-title">${escH(a.title)}</div>
          ${nsFacts(a)}
          <p class="ns-syn" id="nsSyn">Loading what it's about\u2026</p>
        </div>
      </div>
    </div>
    <div class="ns-acts">
      <button class="ns-act drop" onclick="nsFly(false)">${icon('trash')} Remove</button>
      <button class="ns-act keep" onclick="nsFly(true)">${icon('check')} Keep</button>
    </div>
    <p class="ai-desc" style="margin-top:8px">Swipe the card, use the buttons, or press \u2190 and \u2192. Remove sets it aside in the Archive, where you can bring it back. Nothing moves until you confirm at the end.</p>`;
  try{hydrateIcons(document.getElementById('nsSheet'));}catch(e){}
  nsArmSwipe();
  nsLoadSyn(a);
  // Fetch what is coming, so the next card is already written when it arrives.
  // Waiting a beat per title is what makes going through a hundred of them feel
  // slow — it is the same request either way, just made earlier.
  for(let i=1;i<=2;i++){ const nx=_nsQueue[_nsIdx+i]; if(nx)nsLoadSyn(nx,true); }
}
// The synopsis is the reason this can be answered at all, so it is fetched per
// card — reusing the same cache the title page fills, so anything you have
// already opened costs nothing here.
// One fetch, one cache, two callers — the single-card view and each side of a
// head-to-head round. Splitting the FETCH from the WRITING is what lets a
// prefetch fill the cache without touching a card that is on screen.
async function nsSynText(a){
  if(!a)return '';
  if(!a.aniId)return 'No description linked to this one yet.';
  const strip=d=>String(d||'').replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,'').trim();
  const cached=(typeof _richCache!=='undefined')&&_richCache[a.aniId];
  if(cached&&cached.description!==undefined)return strip(cached.description)||'No description for this one.';
  try{
    const type=kindOf(a)==='read'?'MANGA':'ANIME';
    const q=`query($id:Int){Media(id:$id,type:${type}){description(asHtml:false)}}`;
    const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},
      body:JSON.stringify({query:q,variables:{id:a.aniId}})});
    if(!r.ok)throw 0;
    const d=((await r.json()).data||{}).Media||{};
    try{if(typeof _richCache!=='undefined')_richCache[a.aniId]=Object.assign(_richCache[a.aniId]||{},d);}catch(e){}
    return strip(d.description)||'No description for this one.';
  }catch(e){ return 'Could not load the description.'; }
}
// Same fetch, addressed to a specific element — a head-to-head round has two.
async function nsLoadSynInto(a,elId){
  const put=t=>{const e=document.getElementById(elId); if(e)e.textContent=t;};
  put('Loading\u2026');
  put(await nsSynText(a));
}
async function nsLoadSyn(a,quiet){
  const txt=await nsSynText(a);
  if(quiet)return;                       // prefetch: fill the cache, say nothing
  const e=document.getElementById('nsSyn');
  if(e&&_nsQueue[_nsIdx]===a)e.textContent=txt;
}
// A card deck on a desktop should answer to the arrow keys; reaching for the
// mouse for each of 122 titles is the difference between doing this and not.
// Bound while the sheet is open only, and released when it closes, so the keys
// never act on a screen that is not in front of you.
function nsKeys(e){
  const sh=document.getElementById('nsSheet');
  if(!sh||!sh.classList.contains('on'))return;
  if(_nsIdx>=_nsQueue.length)return;                       // on the confirm step
  if(e.key==='ArrowLeft'){e.preventDefault();nsFly(false);}
  else if(e.key==='ArrowRight'){e.preventDefault();nsFly(true);}
}
// Send the card off the way a swipe would, so a keypress and a drag look alike.
function nsFly(keep){
  const card=document.getElementById('nsCard');
  const st=document.getElementById(keep?'nsKeepStamp':'nsDropStamp');
  if(!card){nsDecide(keep);return;}
  if(st)st.style.opacity='1';
  card.style.transition='transform .22s cubic-bezier(.32,.72,.28,1),opacity .22s';
  card.style.transform=`translateX(${keep?520:-520}px) rotate(${keep?18:-18}deg)`;
  card.style.opacity='0';
  setTimeout(()=>nsDecide(keep),170);
}
function nsDecide(keep,silent){
  const a=_nsQueue[_nsIdx];
  if(!keep&&a)_nsDrop.push(a);
  _nsIdx++;
  renderNatural();
}
// A round is two titles. Picking one archives the other; both can be kept, or
// neither. The pair consumes two entries either way, which is why this gets
// through a long list in half the decisions.
function renderNaturalVs(){
  const box=document.getElementById('nsBody'), cnt=document.getElementById('nsCount');
  const a=_nsQueue[_nsIdx], b=_nsQueue[_nsIdx+1];
  if(!a||!b){ renderNaturalDone(); return; }
  const left=_nsQueue.length-_nsIdx;
  if(cnt)cnt.textContent=left+' left'+(_nsDrop.length?' \u00b7 '+_nsDrop.length+' to archive':'');
  const card=(x,side)=>`<div class="ns-vs-card" onclick="nsPick('${safeId(side)}')">
      ${nsArt(x,'ns-vs-art')}
      <div class="ns-vs-body">
        <div class="ns-vs-title">${escH(x.title)}</div>
        ${nsFacts(x,1)}
        <p class="ns-vs-syn" id="nsSyn${side}">\u2026</p>
        <div class="ns-vs-pick">${icon('check')}Keep this one</div>
      </div>
    </div>`;
  box.innerHTML=`<div class="ns-vs">${card(a,'L')}${card(b,'R')}</div>
    <div class="ns-acts" style="margin-top:8px">
      <button class="ns-act drop" onclick="nsPick('none')">${icon('trash')} Neither</button>
      <button class="ns-act keep" onclick="nsPick('both')">${icon('check')} Keep both</button>
    </div>
    <p class="ai-desc" style="margin-top:8px">Tap the one you want \u2014 the other is set aside. Nothing moves until you confirm at the end.</p>`;
  try{hydrateIcons(document.getElementById('nsSheet'));}catch(e){}
  nsLoadSynInto(a,'nsSynL'); nsLoadSynInto(b,'nsSynR');
  for(let i=2;i<=3;i++){ const nx=_nsQueue[_nsIdx+i]; if(nx)nsLoadSyn(nx,true); }
}
function nsPick(which){
  const a=_nsQueue[_nsIdx], b=_nsQueue[_nsIdx+1];
  if(!a||!b)return;
  if(which==='L')_nsDrop.push(b);
  else if(which==='R')_nsDrop.push(a);
  else if(which==='none'){_nsDrop.push(a);_nsDrop.push(b);}
  _nsIdx+=2;
  renderNatural();
}
function nsArmSwipe(){
  const card=document.getElementById('nsCard'); if(!card||card._ns)return; card._ns=1;
  let x0=0,y0=0,dx=0,dy=0,live=false;
  const keepSt=document.getElementById('nsKeepStamp'), dropSt=document.getElementById('nsDropStamp');
  const move=()=>{
    card.style.transform=`translateX(${dx}px) rotate(${dx/26}deg)`;
    if(keepSt)keepSt.style.opacity=String(Math.max(0,Math.min(1,dx/90)));
    if(dropSt)dropSt.style.opacity=String(Math.max(0,Math.min(1,-dx/90)));
  };
  const end=()=>{
    if(!live)return; live=false;
    card.style.transition='transform .24s cubic-bezier(.32,.72,.28,1),opacity .24s';
    if(Math.abs(dx)>90){
      const keep=dx>0;
      card.style.transform=`translateX(${keep?520:-520}px) rotate(${keep?18:-18}deg)`;
      card.style.opacity='0';
      setTimeout(()=>nsDecide(keep),180);
    }else{ card.style.transform=''; if(keepSt)keepSt.style.opacity='0'; if(dropSt)dropSt.style.opacity='0'; }
    dx=0;dy=0;
  };
  card.addEventListener('touchstart',e=>{
    if(e.touches.length!==1)return;
    x0=e.touches[0].clientX;y0=e.touches[0].clientY;live=true;dx=0;dy=0;card.style.transition='none';
  },{passive:true});
  card.addEventListener('touchmove',e=>{
    if(!live)return;
    dx=e.touches[0].clientX-x0; dy=e.touches[0].clientY-y0;
    if(Math.abs(dy)>Math.abs(dx)){live=false;card.style.transform='';return;}   // let the sheet scroll
    move();
  },{passive:true});
  card.addEventListener('touchend',end,{passive:true});
  card.addEventListener('touchcancel',end,{passive:true});
  // A pointer can drag it too, so this is not a phone-only feature.
  card.addEventListener('pointerdown',e=>{ if(e.pointerType==='touch')return;
    x0=e.clientX;live=true;dx=0;card.style.transition='none';card.setPointerCapture&&card.setPointerCapture(e.pointerId); });
  card.addEventListener('pointermove',e=>{ if(!live||e.pointerType==='touch')return; dx=e.clientX-x0; move(); });
  card.addEventListener('pointerup',e=>{ if(e.pointerType==='touch')return; end(); });
  card.addEventListener('pointercancel',e=>{ if(e.pointerType==='touch')return; end(); });
}
function renderNaturalDone(){
  const box=document.getElementById('nsBody'), cnt=document.getElementById('nsCount');
  if(cnt)cnt.textContent='';
  if(!box)return;
  if(!_nsDrop.length){
    box.innerHTML=`<div class="ns-done"><div class="ns-title">Kept everything</div>
      <p class="ai-desc" style="margin-top:6px">You went through ${_nsQueue.length}. Nothing to remove.</p>
      <button class="dt-watch" style="margin-top:12px" onclick="closeAll()">Done</button></div>`;
    return;
  }
  // Every row here is a title you set aside, but a fast pass makes wrong calls \u2014
  // so each one is a toggle. Tap it to keep it after all; it stays visible, struck
  // through, and the count and the Archive button track what's still selected.
  const active=_nsDrop.filter(a=>!_nsExclude.has(a.id));
  const n=active.length;
  box.innerHTML=`<div class="ns-done" style="text-align:left">
      <div class="ns-title">${n?`Archive ${n} ${n===1?'title':'titles'}?`:'Nothing to archive'}</div>
      <p class="ai-desc" style="margin-top:6px">${n?'They move to the Archive, not the bin \u2014 you can bring any of them back later. Tap one to keep it instead. Nothing has moved yet.':'You kept all of them \u2014 nothing will move.'}</p>
      <div class="ns-list">${_nsDrop.map((a,i)=>{const off=_nsExclude.has(a.id);return `<button type="button" class="ns-row${off?' off':''}" onclick="nsToggleDrop(${i})" aria-pressed="${off?'false':'true'}">${a.img?`<img src="${escH(a.img)}" alt="">`:''}<span class="t">${escH(a.title)}</span><span class="ns-row-x">${icon(off?'rotate-ccw':'x')}</span></button>`;}).join('')}</div>
      <div class="ns-acts" style="margin-top:12px">
        <button class="ns-act" onclick="closeAll()">${icon('x')} Keep all</button>
        ${n?`<button class="ns-act drop" onclick="nsApply()">${icon('layers')} Archive ${n}</button>`:''}
      </div></div>`;
  try{hydrateIcons(document.getElementById('nsSheet'));}catch(e){}
}
// Tap a row in the confirm list to spare that title, or tap it again to put it back.
function nsToggleDrop(i){
  const a=_nsDrop[i]; if(!a)return;
  if(_nsExclude.has(a.id))_nsExclude.delete(a.id); else _nsExclude.add(a.id);
  renderNaturalDone();
}
function nsApply(){
  const ids=new Set(_nsDrop.filter(a=>!_nsExclude.has(a.id)).map(a=>a.id));
  const n=ids.size;
  if(!n){ closeAll(); try{document.removeEventListener('keydown',nsKeys);}catch(e){} _nsQueue=[];_nsDrop=[];_nsIdx=0;_nsExclude=new Set(); return; }
  // Set aside, not destroyed. Going through a hundred titles quickly means some
  // of these calls are wrong, and the Archive is where that gets corrected.
  const moved=anime.filter(a=>ids.has(a.id));
  setArchive(archiveList().concat(moved));
  anime=anime.filter(a=>!ids.has(a.id));
  try{setTimeout(()=>sweepImages(true),1200);}catch(e){}   // their artwork goes with them
  try{ids.forEach(id=>{try{tombstone(id);}catch(e){}});}catch(e){}
  save();render();closeAll();
  try{document.removeEventListener('keydown',nsKeys);}catch(e){}
  toast(`Moved ${n} to Archive`);
  _nsQueue=[];_nsDrop=[];_nsIdx=0;_nsExclude=new Set();
}
// ─── COVERS AS PIXELS — REMOVED ─────────────────────────────────────────────
// The effect is gone. It cost more than it was worth: every image the page had
// (characters, episode thumbnails, "more like this", the popular shelf) went
// through a canvas, a stuck cover could hold a requestAnimationFrame loop open
// indefinitely, and the progress bar it needed was itself a thing that could go
// wrong — and did, running overnight at "45396 / 45400".
//
// What stays is the cleanup: a device that ran the old code has canvases in the
// DOM and pixel data URLs sitting in img.src, and nothing else would put the
// real covers back. refreshPixels() is kept as the name its three call sites
// already use, and now only undoes.
function unpixelateCovers(){
  try{
    document.querySelectorAll('canvas.pxc').forEach(c=>c.remove());
    document.querySelectorAll('img.pxc-src').forEach(i=>{i.classList.remove('pxc-src');});
    // Put the real picture back. The image now CARRIES the pixel version as its
    // src, so leaving it would keep the effect after the mode is off.
    document.querySelectorAll('img[data-px-orig]').forEach(i=>{
      const o=i.dataset.pxOrig; if(o&&i.getAttribute('src')!==o)i.src=o;
      delete i.dataset.pxDone; delete i.dataset.pxObs; delete i.dataset.pxOrig; delete i.dataset.pxCors;
    });
  }catch(e){}
}
function refreshPixels(){ unpixelateCovers(); }
// ─── RETRO MODE ─────────────────────────────────────────────────────────────
// Retro used to be a theme, which forced a choice it had no business forcing:
// take the treatment and lose your colours. Almost nothing that makes it Retro
// IS colour — it is geometry (square, bevelled, raised and sunk), texture
// (scanlines, dither, a coarse screen), type, and behaviour (marching ants, a
// cursor that points). Those are orthogonal to a palette, so they are a mode now
// and they sit on any theme, including one you built yourself.
//
// The Retro PALETTE survives as a theme, so nobody loses the violet ground they
// picked — the two are simply no longer welded together.
const RETRO_KEY='retro_mode';
// HOW MANY BITS. The pane is the whole look, and "retro" is not one look — the
// distance between a 1988 console and a 1996 one is mostly how coarse the screen
// was and how much colour it could hold. Three settings rather than an argument
// about which one "retro" means:
//   8   coarse cells, hard scanline, no subtlety. A CRT you sat too close to.
//   16  the middle, and what this shipped as.
//   64  a fine grid and a soft bloom instead of a screen door. Reads as the
//       N64/PS1 era: still obviously a screen, but a good one.
const RETRO_BITS_KEY='retro_bits';
// This returned a constant, so setRetroBits wrote a value nothing read: the pane
// offered three looks and every one of them rendered as 8 — the coarsest, the one
// described up there as a screen you sat too close to. Reading the setting again,
// and defaulting to the middle the notes call what this shipped as.
function retroBits(){
  try{const v=localStorage.getItem(RETRO_BITS_KEY);
    if(v==='8'||v==='16'||v==='64'||v==='off')return v;}catch(e){}
  return '16';
}
function setRetroBits(v){
  try{localStorage.setItem(RETRO_BITS_KEY,String(v));}catch(e){}
  // Changing the block size invalidates every image already resampled at the old
  // one, so they all go back to the original and are done again from scratch.
  try{pxRestore();}catch(e){}
  applyRetroMode();
  try{renderRetroRow();}catch(e){}
}
function retroMode(){
  try{
    const v=localStorage.getItem(RETRO_KEY);
    if(v==='1')return true;
    if(v==='0')return false;
    return false;   // off unless asked for; migrateRetroTheme() turns it on for anyone who was using it
  }catch(e){return false;}
}
function applyRetroMode(){
  try{
    const el=document.documentElement;
    if(retroMode()){el.setAttribute('data-retro','1');el.setAttribute('data-bits',retroBits());}
    else {el.removeAttribute('data-retro');el.removeAttribute('data-bits');}
    try{placeRetroPx();}catch(e){}      // the pane starts at the search bar, measured
    try{render();}catch(e){}            // covers point at a different file per mode
    try{pixelateCovers();}catch(e){}
  }catch(e){}
  try{applyRetroEdge();}catch(e){}
  try{refreshPixels();}catch(e){}
}
function setRetroMode(on){
  try{localStorage.setItem(RETRO_KEY,on?'1':'0');}catch(e){}
  applyRetroMode();
  try{renderRetroRow();}catch(e){}
  try{renderThemeGrid();}catch(e){}
}
// The lit edge. 'accent' is the default because that is what makes the mode
// belong to whatever theme it is sitting on; the other two are Retro's own pair,
// kept because they were asked for and they are the look people picture.
const EDGE_KEY='retro_edge';
const EDGES={cyan:'#22e8ff',pink:'#ff1e8e'};
function retroEdge(){try{const v=localStorage.getItem(EDGE_KEY);return (v==='cyan'||v==='pink'||/^#/.test(v||''))?v:'accent';}catch(e){return 'accent';}}
// Resolve a stored edge value to a concrete colour: a hex is itself, a named
// preset maps through EDGES, and 'accent' returns null so it falls back to the
// theme's own accent (the CSS default of --edge:var(--a)).
function _edgeHex(v){return /^#/.test(v||'')?v:(EDGES[v]||null);}
function applyRetroEdge(){
  try{
    const el=document.documentElement;
    const h1=retroMode()?_edgeHex(retroEdge()):null;
    const h2=retroMode()?_edgeHex(retroEdge2()):null;
    h1?el.style.setProperty('--edge',h1):el.style.removeProperty('--edge');    // fall back to the theme's own accent
    h2?el.style.setProperty('--edge2',h2):el.style.removeProperty('--edge2');
  }catch(e){}
}
function setRetroEdge(v,redraw){
  try{localStorage.setItem(EDGE_KEY,v);}catch(e){}
  applyRetroEdge();
  // redraw:false keeps a live colour-picker open on iOS (see setAccent's note).
  if(redraw!==false){try{renderRetroRow();}catch(e){}}
  else{const sw=document.querySelector('#retroRow2 .acc-custom');if(sw)sw.style.setProperty('--sw',v);}
}
const EDGE2_KEY='retro_edge2';
function retroEdge2(){try{const v=localStorage.getItem(EDGE2_KEY);return (v==='cyan'||v==='pink'||/^#/.test(v||''))?v:'accent';}catch(e){return 'accent';}}
function setRetroEdge2(v,redraw){
  try{localStorage.setItem(EDGE2_KEY,v);}catch(e){}
  applyRetroEdge();
  if(redraw!==false){try{renderRetroRow();}catch(e){}}
  else{const sw=document.querySelector('#retroRow3 .acc-custom');if(sw)sw.style.setProperty('--sw',v);}
}
function renderRetroRow(){
  const lb=document.getElementById('retroLb'),row=document.getElementById('retroRow');
  if(!lb||!row)return;
  const on=retroMode(),edge=retroEdge(),edge2=retroEdge2();
  // Row one is only the On/Off switch now; the colours moved to their own
  // labelled rows below so it reads as three plain choices.
  row.innerHTML=`<button class="acc-sw acc-none${on?' on':''}" onclick="setRetroMode(${on?'false':'true'})" title="Square bevels, pixel type, scanlines — on any theme"><span>${on?'On':'Off'}</span></button>`;
  // Presets (theme accent + Retro's own cyan/pink) plus a pick-any-colour swatch,
  // matching the Background/Accent pickers.
  const picks=(cur,fn)=>{
    const isHex=/^#/.test(cur||'');
    return `<button class="acc-sw${cur==='accent'?' on':''}" style="--sw:var(--a)" onclick="${fn}('accent')" aria-label="Follows the theme accent"></button>`
      +Object.keys(EDGES).map(k=>`<button class="acc-sw${cur===k?' on':''}" style="--sw:${EDGES[k]}" onclick="${fn}('${k}')" aria-label="${k}"></button>`).join('')
      +`<label class="acc-sw acc-custom${isHex?' on':''}" style="--sw:${isHex?cur:'#888'}" title="Any colour"><input type="color" value="${isHex?cur:'#22e8ff'}" oninput="${fn}(this.value,false)" onchange="${fn}(this.value)"></label>`;
  };
  // Two colours, two decisions: the lit top edge, and the shadow it drops below.
  const lb2=document.getElementById('retroLb2'),row2=document.getElementById('retroRow2');
  const lb3=document.getElementById('retroLb3'),row3=document.getElementById('retroRow3');
  if(lb2&&row2){ lb2.style.display=on?'':'none'; row2.style.display=on?'':'none'; row2.innerHTML=on?picks(edge,'setRetroEdge'):''; }
  if(lb3&&row3){ lb3.style.display=on?'':'none'; row3.style.display=on?'':'none'; row3.innerHTML=on?picks(edge2,'setRetroEdge2'):''; }
  // Not a colour, so not a swatch: three named settings, because the difference
  // between them is coarseness and that is a word, not a hue.
  // No picker: there is one retro, and this is it.
  const lb4=document.getElementById('retroLb4'),row4=document.getElementById('retroRow4');
  if(lb4&&row4){
    lb4.style.display='none'; row4.style.display='none'; row4.innerHTML='';
  }
}
const ACCENT_KEY='accent_override';
function accentOverride(){try{return localStorage.getItem(ACCENT_KEY)||'';}catch(e){return '';}}
function _hex2rgb(h){h=String(h||'').replace('#','');if(h.length===3)h=h.split('').map(c=>c+c).join('');
  return [0,2,4].map(i=>parseInt(h.slice(i,i+2),16)||0);}
function _rel(c){c/=255;return c<=0.03928?c/12.92:Math.pow((c+0.055)/1.055,2.4);}
function _lum(hex){const[r,g,b]=_hex2rgb(hex);return 0.2126*_rel(r)+0.7152*_rel(g)+0.0722*_rel(b);}
function _contrast(a,b){const x=_lum(a),y=_lum(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);}
function _lighten(hex,amt){const[r,g,b]=_hex2rgb(hex);
  const f=v=>Math.round(v+(255-v)*amt);
  return '#'+[f(r),f(g),f(b)].map(v=>v.toString(16).padStart(2,'0')).join('');}
// YOU PICK THE HUE; THE APP PICKS HOW FAR TO TAKE IT.
//
// A free colour picker over a dark UI can produce a navy nobody can read, a
// neon that buzzes against the artwork, or a brown that just looks like a
// mistake — and the person choosing has no way to tell which of those they got
// until their app is ugly. Hue is the part worth choosing and the part people
// actually mean when they say they want a different colour. Saturation and
// lightness are a craft judgement with a narrow right answer on a dark ground,
// so they are clamped into that band, and then the result is measured against
// the darkest surface it has to be legible on and lifted until it clears AA.
//
// The tamed colour is what gets STORED, not just what gets painted, so the
// swatch shows what you will actually see and every other device inherits the
// same good value rather than re-deriving it.
// Uses the app's own _rgb2hsl / _hsl2hex, which take RGB numbers and degrees.
// The first version of this declared a second pair with the same names and a
// different signature; the later declaration won at runtime, every call got a
// string where it wanted three numbers, and the accent came out as the literal
// text "#nannannan". Two functions with one name is not a near miss, it is a
// coin toss decided by source order.
function tameAccent(hex){
  if(!/^#?[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(hex||'')))return '';
  const [h,sat,l]=_rgb2hsl(..._hex2rgb(hex));
  // Below .40 a colour reads as grey and the app looks broken rather than
  // themed; above .74 it buzzes next to artwork. Lightness under .46 cannot
  // carry dark text on a fill, over .70 it washes out on the pale surfaces.
  let S=Math.min(0.74,Math.max(0.40,sat));
  let L=Math.min(0.70,Math.max(0.46,l));
  let out=_hsl2hex(h,S,L);
  for(let i=0;i<16&&_contrast(out,'#0b0b0d')<4.5;i++){L=Math.min(0.88,L+0.03);out=_hsl2hex(h,S,L);}
  return out;
}
function applyAccent(){
  forgetAccent();
  const el=document.documentElement, hex=accentOverride();
  ['--a','--a2','--ag','--glow','--aFg'].forEach(k=>el.style.removeProperty(k));
  // A custom theme carries its own accent in these same five vars, and picking a
  // theme deliberately drops any accent override — so clearing them here handed
  // the look back the DEFAULT accent. Saving a theme, wandering off and returning
  // to it gave you something you never picked. Put the theme's own accent back.
  if(!hex){
    try{const t=allThemes().find(x=>x.id===curTheme);if(t&&t.custom)applyCustomVars(t);}catch(e){}
    return;
  }
  const [r,g,b]=_hex2rgb(hex);
  el.style.setProperty('--a',hex);
  el.style.setProperty('--a2',_lighten(hex,0.28));
  el.style.setProperty('--ag',`rgba(${r},${g},${b},0.14)`);
  el.style.setProperty('--glow',`rgba(${r},${g},${b},0.26)`);
  el.style.setProperty('--aFg',_contrast('#111014',hex)>=_contrast('#ffffff',hex)?'#111014':'#ffffff');
}
// `redraw` is the whole difference between a colour picker that works and one
// that shuts in your face. While the native picker is OPEN it fires input on
// every drag; re-rendering the row there replaces the very <input> the picker is
// attached to, and iOS closes it. So: apply live, redraw only when the picker
// closes. The glow picker already carried this fix — I wrote three more pickers
// without it.
function setAccent(hex,redraw){
  if(hex){const t=tameAccent(hex);if(t)hex=t;}
  try{hex?localStorage.setItem(ACCENT_KEY,hex):localStorage.removeItem(ACCENT_KEY);}catch(e){}
  applyAccent();try{applyAmbient();}catch(e){}
  if(redraw!==false)renderAccentRow();
  else{const sw=document.querySelector('#accentRow .acc-custom');if(sw)sw.style.setProperty('--sw',hex||'#888');}
}
