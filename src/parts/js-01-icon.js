// ─── ICONS — inline monochrome line icons (Feather/Lucide style, currentColor) ──
const ICONS={
// A raised hand, and a speech bubble for whoever is talking. Drawn in the same
// 24-grid, single-weight stroke as the rest so they sit beside Feather's without
// looking borrowed.
hand:'<path d="M18 11V6a1.5 1.5 0 0 0-3 0"/><path d="M15 6V4.5a1.5 1.5 0 0 0-3 0V6"/><path d="M12 6V5.5a1.5 1.5 0 0 0-3 0V12"/><path d="M9 9.5a1.5 1.5 0 0 0-3 0v4a7 7 0 0 0 7 7h1a7 7 0 0 0 7-7v-3"/>',
speech:'<path d="M21 12a8 8 0 0 1-8 8H8l-5 3 1.4-4.2A8 8 0 1 1 21 12z"/>',
textsize:'<path d="M3 19 8.5 5 14 19"/><path d="M5 14h7"/><path d="M15.5 19l2.75-7 2.75 7"/><path d="M16.6 16.5h3.3"/>',
volume:'<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>',
maximize:'<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/>',
minimize:'<path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/>',
mic:'<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v4M8 23h8"/>',
calendar:'<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
'bell-off':'<path d="M8.7 3A6 6 0 0 1 18 8c0 3 .5 5 1.3 6.5"/><path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="M2 2l20 20"/>',
palette:'<circle cx="13.5" cy="6.5" r=".9"/><circle cx="17" cy="12" r=".9"/><circle cx="6" cy="12" r=".9"/><circle cx="8.5" cy="7.5" r=".9"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10a2 2 0 0 0 2-2 1.9 1.9 0 0 0-.5-1.3 1.9 1.9 0 0 1-.5-1.3 2 2 0 0 1 2-2h1.6a4.4 4.4 0 0 0 4.4-4.4C21.4 6 17.2 2 12 2z"/>',
search:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
home:'<path d="M3 9.5 12 3l9 6.5"/><path d="M5 10v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V10"/><path d="M9 21v-6h6v6"/>',
chart:'<path d="M6 20v-6M12 20V4M18 20v-9"/>',
clipboard:'<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
sparkles:'<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 14l.7 1.9 1.8.6-1.8.7L19 19l-.7-1.8-1.8-.7 1.8-.6z"/>',
play:'<path d="M7 4v16l13-8z"/>',
book:'<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
check:'<path d="M20 6 9 17l-5-5"/>',
x:'<path d="M18 6 6 18M6 6l12 12"/>',
camera:'<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
image:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
bulb:'<path d="M9 18h6M10 22h4"/><path d="M15.1 14c.2-1 .6-1.7 1.4-2.5A4.6 4.6 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.8.8 1.2 1.5 1.4 2.5"/>',
message:'<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z"/>',
trophy:'<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16"/><path d="M10 14.7V17c0 .6-.5 1-1 1.2C7.9 18.8 7 20.2 7 22M14 14.7V17c0 .6.5 1 1 1.2 1.1.6 2 2 2 3.8"/><path d="M18 2H6v7a6 6 0 0 0 12 0z"/>',
cloud:'<path d="M18 10h-1.3A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>',
upload:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
star:'<path d="M12 2.5l2.9 6.1 6.6.9-4.8 4.6 1.2 6.6L12 18.6 6.1 21.3l1.2-6.6L2.5 9.5l6.6-.9z"/>',
heart:'<path d="M20.8 5.6a5.5 5.5 0 0 0-7.8 0L12 6.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21.2l7.8-6.8 1-1a5.5 5.5 0 0 0 0-7.8z"/>',
edit:'<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
trash:'<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6"/>',
film:'<rect x="2.5" y="3" width="19" height="18" rx="2"/><path d="M7 3v18M17 3v18M2.5 8h4.5M2.5 16h4.5M17 8h4.5M17 16h4.5M2.5 12h19"/>',
clock:'<circle cx="12" cy="12" r="9.5"/><path d="M12 7v5l3.5 2"/>',
'chevron-left':'<path d="m15 18-6-6 6-6"/>',
'chevron-right':'<path d="m9 18 6-6-6-6"/>',
loader:'<path d="M12 3a9 9 0 1 0 9 9"/>',
refresh:'<path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.5 9a9 9 0 0 1 14.8-3.4L23 10M1 14l4.7 4.4A9 9 0 0 0 20.5 15"/>',
users:'<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
copy:'<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
inbox:'<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z"/>',
plus:'<path d="M12 5v14M5 12h14"/>',
minus:'<path d="M5 12h14"/>',
compass:'<circle cx="12" cy="12" r="9.5"/><path d="m16 8-2 6-6 2 2-6z"/>',
layers:'<path d="M12 2 2 7l10 5 10-5z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/>',
  send:'<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/>',
  lock:'<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  key:'<path d="M12.6 11.4a5.5 5.5 0 1 0-7.8 7.8 5.5 5.5 0 0 0 7.8-7.8zM12.6 11.4 22 2"/><path d="m17 7 3 3"/>',
  settings:'<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  external:'<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14 21 3"/>',
  'chevron-down':'<path d="m6 9 6 6 6-6"/>','chevron-up':'<path d="m18 15-6-6-6 6"/>',
'video':'<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>',
'video-off':'<path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2m5.66 0H14a2 2 0 0 1 2 2v3.34l1 1L23 7v10"/><line x1="1" y1="1" x2="23" y2="23"/>',
'mic-off':'<line x1="1" y1="1" x2="23" y2="23"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6"/><path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23"/><path d="M12 19v4M8 23h8"/>',
  'share-2':'<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>',
  sort:'<path d="M11 5h10M11 9h6M11 13h3M3 17l3 3 3-3M6 4v16"/>'
};
function icon(name,cls){const p=ICONS[name];if(!p)return'';return `<svg class="ico${cls?' '+cls:''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;}
function hydrateIcons(root){(root||document).querySelectorAll('[data-ic]').forEach(el=>{const s=icon(el.getAttribute('data-ic'));if(s)el.outerHTML=s;});}

// ─── DATA ──────────────────────────────────────────────────────────────────
const DEFAULT_DATA=[];   // new users start with their own empty list, not a demo

// ─── STATE ─────────────────────────────────────────────────────────────────
let anime=[],sortMode='recent',filterStatus='all',detailId=null,editingId=null,curStatus='plan',deleteId=null,importItems=[],curAITab='rec',curTheme='default',viewKind='watch',curKind='watch';
function kindOf(a){return (a&&a.kind)==='read'?'read':'watch';}
// THREE SECTIONS, TWO KINDS. Anime, manga and comics, and movies and TV that are
// not anime (he asked for the third as its own tab, 2026-12-09). A film or a
// live-action series is still something you WATCH: it has episodes, progress, a
// Watch button. So it stays kind 'watch' and carries `live`, and only the things
// that decide which tab a title is on ask secOf(). Everything that asks "is this
// watched or read" keeps asking kindOf() and needs no third answer.
function isLive(a){return !!(a&&a.live)&&kindOf(a)==='watch';}
// There is no Movies & TV section any more. A title saved with a live-action tag (one added from a
// TV-database result) is an ordinary title in the watch list, so nothing already saved goes missing.
function secOf(a){return kindOf(a)==='read'?'read':'watch';}
// The detail sheet had its own local stLabel(), so anything OUTSIDE that function
// referencing it threw ReferenceError — which is exactly what silently killed the
// selection menu: every entry in it is built from a status label, so the whole
// menu failed to render and right-click appeared to do nothing at all. One
// definition, in scope everywhere, next to the data it labels.
function statusLabel(st,read){
  return read
    ? (st==='plan'?'To read':st==='watching'?'Reading':st==='finished'?'Read':'Dropped')
    : (st==='plan'?'Plan':st==='watching'?'Watch':st==='finished'?'Done':'Drop');
}
const STATUS_META={
  watching:{label:'Watching',tag:'Watching',icon:icon('play'),color:'var(--wat)'},
  plan:{label:'Plan to watch',tag:'Plan',icon:icon('clipboard'),color:'var(--pln)'},
  finished:{label:'Finished',tag:'Done',icon:icon('check'),color:'var(--fin)'},
  dropped:{label:'Dropped',tag:'Dropped',icon:icon('x'),color:'var(--drp)'},
};

// ─── STORAGE ───────────────────────────────────────────────────────────────
// The state a cover badge announces, said the way that kind of thing is talked
// about: a manga is Reading, not Watching.
// One tap, from wherever the show is on screen. applyWatched does the rest of
// the bookkeeping — resume points, status, AniList — so this only has to decide
// that there IS a next one, and be undoable, because a mis-tap on a grid of
// posters is a certainty rather than a risk.
function cardBump(id,ev){
  try{ev.stopPropagation();ev.preventDefault();}catch(e){}
  const a=anime.find(x=>x.id===id); if(!a)return;
  const read=kindOf(a)==='read', word=read?'Ch ':'Ep ';
  const before=a.ep||0, beforeStatus=a.status;
  if(a.epTotal&&before>=a.epTotal){
    // Every one is already counted, yet the show still says "watching" (a count that arrived by
    // sync or import, or a rewatch that ended). The tap that means "I watched the next one" has
    // nothing left to count, so it does the one thing still undone: it finishes the show.
    if(a.status==='watching'){
      const wasFin=a.finAt;
      a.status='finished';a.ep=a.epTotal;a.finAt=Date.now();
      try{tap('done');}catch(e){}
      try{touch(a);}catch(e){}
      save();render();
      try{alPushItem(a);}catch(e){}
      if(detailId===id)try{renderDetail();}catch(e){}
      toast(word+a.epTotal+' \u00b7 finished',5000,()=>{
        const b=anime.find(x=>x.id===id); if(!b)return;
        b.status=beforeStatus; if(wasFin===undefined)delete b.finAt;else b.finAt=wasFin;
        try{touch(b);}catch(e){}
        save();render();
        try{alPushItem(b);}catch(e){}
        if(detailId===id)try{renderDetail();}catch(e){}
      });
      return;
    }
    toast(read?'That\u2019s the last chapter':'That\u2019s the last episode');return;
  }
  applyWatched(id,before+1);
  const now=anime.find(x=>x.id===id);
  const done=(now&&now.status==='finished')?' \u00b7 finished':'';
  toast(word+(before+1)+done,5000,()=>{
    const b=anime.find(x=>x.id===id); if(!b)return;
    b.ep=before; b.status=beforeStatus;
    try{touch(b);}catch(e){}
    save();render();
    try{alPushItem(b);}catch(e){}
    if(detailId===id)try{renderDetail();}catch(e){}
  });
}
function statusTag(a){
  const st=(a&&a.status)||'plan';
  if(a&&kindOf(a)==='read')
    return st==='plan'?'To read':st==='watching'?'Reading':st==='finished'?'Read':'Dropped';
  return (STATUS_META[st]||{}).tag||st;
}

const LSKEY='animelist_v4';
// What this launch found, read before anything can restore or write a default:
// no list and no backup code means the browser handed over an empty origin.
// WHERE THE LIST LIVES. localStorage is about five megabytes for everything; once
// the list will not fit it moves to IndexedDB for good and this says so, so the
// small store is left for the things that have nowhere else to go (the keys, the
// settings, the sources).
const LIST_HOME_KEY='wl_list_home';
function listInIDB(){try{return localStorage.getItem(LIST_HOME_KEY)==='idb';}catch(e){return false;}}
const _BOOT={empty:(()=>{try{return !localStorage.getItem('animelist_v4')&&!localStorage.getItem('sync_animelist_v4')&&!listInIDB();}catch(e){return null;}})()};
// Respect the OS "reduce motion" setting for JS-driven scrolling too. CSS animations
// are already neutralized globally (see the prefers-reduced-motion block), but a
// scrollTo/scrollIntoView({behavior:'smooth'}) is JS and ignores that — so resolve the
// behavior at call time and fall back to an instant jump when the user asked for less motion.
const _scrollBehavior=()=>{try{return matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth';}catch(e){return 'smooth';}};
const SYNC_URL='https://watchlist-sync.muhammad-dac.workers.dev';
const SYNC_CAP=20000000; // keep in step with the worker's push cap (cloud/sync-worker.js)
// Companion Web Push worker (see enableNotify/disableNotify/notifyUpdate below).
// NOTE: this URL is a placeholder that may be corrected at deploy — it's the ONLY place it's defined.
const NOTIFY_URL='https://watchlist-notify.muhammad-dac.workers.dev';
// Stream resolution worker — resolves anime titles to playable video URLs.
// Requires ?token=STREAM_TOKEN (set via wrangler secret put).
// Stream resolution worker (Anispin-style built-in streaming)
const STREAM_URL='https://watchlist-stream.muhammad-dac.workers.dev/resolve?token=watchlist-stream-token-2026';
// ─── INVITE-ONLY NETWORK (client) ───────────────────────────────────────────
// OFF by default. Flip NETWORK_GATE to true (and deploy) ONLY after you've
// tested it and approved your own device — otherwise you wall yourself out too.
// Safety rails baked in: existing users (anyone who already has a list) are
// grandfathered straight through, an approval is cached so the app opens
// instantly next time, and a network failure NEVER locks out an already-approved
// device. The public page still opens for anyone; this gates the *experience*.
// Invite-only. Anyone new lands on the request screen and waits for approval in
// Admin → Members; the admin gets a push the moment they ask. Off until now, which
// is why people who opened the link walked straight in and never appeared in the
// roster at all — the roster could only ever show devices the gate had recorded.
//
// Everyone already using the app is grandfathered by networkGate(): a device that
// holds a list is approved on sight and registered as "(existing)", so switching
// this on never locks out an existing user.
const NETWORK_GATE=true;
const NET_KEY='wl_device', NET_STATUS='wl_net_status', NET_INVITE='wl_invite';
// Effective switch: the global flag OR a per-device test flag, so you can trial
// the whole join flow on your own phone (visit with ?gate=1) before turning it
// on for everyone. ?gate=0 clears it.
// Test flag lives in sessionStorage — it clears when the tab/app closes, so a
// preview can never permanently trap you the way a persisted flag did.
function gateTestMode(){try{return sessionStorage.getItem('wl_gate_test')||'';}catch{return '';}}
function gateOn(){const m=gateTestMode();return NETWORK_GATE||m==='1'||m==='force';}
// ?gate=1 normal test · ?gate=force previews the join screen even on a device
// that already has a list (no incognito, list untouched) · ?gate=0 turns it off.
function captureGateTest(){try{
  // one-time cleanup of the old persisted flag that could get stuck
  try{localStorage.removeItem('wl_gate_test');}catch{}
  const u=new URL(location.href);
  if(u.searchParams.has('gate')){const v=u.searchParams.get('gate');
    if(v==='0')sessionStorage.removeItem('wl_gate_test');else sessionStorage.setItem('wl_gate_test',v==='force'?'force':'1');
    u.searchParams.delete('gate');history.replaceState(null,'',u.pathname+u.search+u.hash);}
}catch{}}
// Minted on first read — which at boot is a race the mirror loses, because the
// mirror is IndexedDB and IndexedDB is async. A device that had been approved
// came back with a BRAND NEW id and had to ask the owner for permission all over
// again. Anything invented during this session is noted, so restoreCreds is
// allowed to put the real one back over it (and only over it).
const _mintedNow=new Set();
function wlDevice(){try{let d=localStorage.getItem(NET_KEY);if(!d){d='d'+Math.random().toString(36).slice(2)+Date.now().toString(36);localStorage.setItem(NET_KEY,d);_mintedNow.add(NET_KEY);}return d;}catch{return 'd'+Date.now();}}
// Devices that were already members before any of this existed hold their
// identity only in localStorage. One call on launch copies it somewhere durable,
// so the protection applies to them too rather than only to devices set up after.
try{setTimeout(()=>{try{saveIdentityNative();}catch(e){}},1500);}catch(e){}
function netStatus(){try{return localStorage.getItem(NET_STATUS)||'';}catch{return '';}}
function setNetStatus(s){try{s?localStorage.setItem(NET_STATUS,s):localStorage.removeItem(NET_STATUS);}catch{}}
// Capture ?invite=CODE from a shared link, remember it, and clean the URL.
// ─── SETUP KITS ─────────────────────────────────────────────────────────────
// A link prepared for one person that leaves their app already set up: the
// look, where Watch goes, you as a friend, notifications armed, AI working.
//
// An ALLOW-LIST, never a deny-list. collectExtra() exists and is tempting —
// it is exactly this bag of settings — but it is built for your own backup,
// where carrying your cloud code is harmless. In a kit that would hand the
// recipient the key to your list. So a kit travels only what is named here,
// and a setting added to the app later has to be added here on purpose
// rather than leaking by default.
const KIT_KEYS=[
  // where Watch goes, and what it offers
  'my_services','stream_src','read_src','site_pref','no_source','admin_sources',
];
// The LOOK deliberately does not travel. A kit used to carry the theme, retro,
// the accent, density and the home layout, and handing those over means the
// first thing somebody sees of their own app is somebody else's taste —
// arriving as a setting they did not choose and may never find the switch for.
// The setup that is worth inheriting is the part that is tedious and has one
// right answer: where Watch opens, who you already know, being let in. Choosing
// how it looks is the fun part, and it is theirs.
// Deliberately NOT in that list, and each for its own reason: sync_* and
// syncat_* (your list), anthropic_key (see the AI proxy in the worker),
// friends (yours to know, not theirs to inherit), wl_device / friend_code /
// wl_admin_token (identity — a kit that cloned those would make two devices
// the same device), party_* and chat_hist (conversations), al_* (your AniList
// account), LSKEY and its backup (your titles).
function kitCollect(opts){
  opts=opts||{};
  const look={};
  for(const k of KIT_KEYS){
    try{const v=localStorage.getItem(k); if(v!=null)look[k]=v;}catch(e){}
  }
  const p={v:1,look};
  // A friend code is an address rather than a secret, so it is the one thing
  // of the sender's that belongs in here — it is what makes the app social on
  // first open instead of empty.
  if(opts.friend!==false){
    try{p.fromCode=myFriendCode();}catch(e){}
    try{p.fromName=(localStorage.getItem('friend_name')||localStorage.getItem('party_name')||'').slice(0,40);}catch(e){}
  }
  if(opts.onboard!==false)p.onboard=true;
  if(opts.notify!==false)p.notify=true;
  if(opts.note)p.note=String(opts.note).slice(0,200);
  return p;
}
// What a kit will do, in words, so the person making one can see it before
// anybody else gets it. A summary generated from the payload rather than
// written by hand cannot drift from what actually travels.
function kitSummary(p){
  const out=[];
  const look=(p&&p.look)||{};
  const srcs=(()=>{try{return JSON.parse(look.my_services||'[]').length;}catch(e){return 0;}})();
  if(srcs)out.push(srcs+' source'+(srcs===1?'':'s')+' already set up');
  if(look.admin_sources)out.push('your recommended sites');
  if(p.fromCode)out.push('you added as a friend');
  if(p.notify)out.push('notifications offered on first open');
  if(p.onboard)out.push('setup steps skipped');
  return out;
}
const KIT_PEND='wl_kit_pending';
function captureKit(){
  try{
    const u=new URL(location.href),k=u.searchParams.get('kit');
    if(k&&/^[a-z0-9]{8,24}$/.test(k)){
      localStorage.setItem(KIT_PEND,k);
      // Out of the address bar immediately. A setup link sitting in history is
      // one back-button away from being handed to the next person on the
      // machine, and it is the kind of thing people paste without reading.
      u.searchParams.delete('kit');history.replaceState(null,'',u.pathname+u.search+u.hash);
    }
  }catch(e){}
}
function pendingKit(){try{return localStorage.getItem(KIT_PEND)||'';}catch{return '';}}
function clearPendingKit(){try{localStorage.removeItem(KIT_PEND);}catch(e){}}

async function kitPost(path,body){
  const r=await fetch(NOTIFY_URL+path,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(Object.assign({dev:wlDevice()},body||{}))});
  return await r.json();
}
// Applying is deliberately not "write everything and hope". Each group is
// tried on its own so one bad value cannot cost the rest of the setup.
function kitApply(p){
  if(!p||typeof p!=='object')return;
  const look=p.look||{};
  for(const k of KIT_KEYS){
    if(!(k in look))continue;
    try{if(typeof look[k]==='string')localStorage.setItem(k,look[k]);}catch(e){}
  }
  if(p.fromCode){
    try{
      const have=friendsList();
      if(!have.some(f=>f&&f.code===p.fromCode))
        saveFriends([{code:p.fromCode,name:p.fromName||'Friend',at:Date.now()}].concat(have));
    }catch(e){}
  }
  if(p.onboard){
    // Marks the EXPLAINING as done, not the setup. Three cards describing what
    // the app is are exactly what somebody who was handed it by a friend does
    // not need. The checklist is a different thing: two of its rows are jobs a
    // link physically cannot do — adding to the Home Screen, which the browser
    // owns and which on iPhone is the only way an alert ever arrives, and the
    // notification permission, which needs their own tap. Skipping those in
    // the name of "everything is set up" would mean no alerts, in a tab.
    try{localStorage.setItem('tut_seen_'+LSKEY,'1');}catch(e){}
    try{localStorage.setItem(CODE_SEEN,'1');}catch(e){}
  }
  try{_applyExtraRepaint();}catch(e){}
}
// The welcome. Shown before anything is claimed, because a link that changes
// your app the instant you tap it is a link nobody can decline.
async function kitWelcome(){
  const id=pendingKit();if(!id)return false;
  let info=null;
  try{info=await kitPost('/kit-peek',{id});}catch(e){info=null;}
  if(!info||!info.ok){clearPendingKit();return false;}
  if(info.expired||info.used){
    // Say which of the two it was. "Doesn't work" sends somebody back to the
    // person who sent it with nothing useful to report.
    kitScreen({title:info.expired?'This invite has expired':'This invite has already been used',
      body:info.expired
        ?'Links are set to run out so an old one cannot be used by someone you did not mean to invite. Ask '+(info.from||'whoever sent it')+' for a new one.'
        :'It was set up for one device and another has already opened it. If that was not you, ask '+(info.from||'whoever sent it')+' for one of your own.',
      cta:'Set it up myself',onCta:'kitDecline()'});
    clearPendingKit();return true;
  }
  const who=info.from?escH(info.from):'Someone';
  kitScreen({
    title:who+' set WatchList up for you',
    body:'The fiddly part is done — where Watch opens, '+who+' added as a friend, and you are already let in. How it looks is still yours to pick. Nothing is on your phone until you tap below, and it works on this device only.',
    cta:'Set up my app',onCta:'kitAccept()',
    alt:'No thanks, I will set it up myself',onAlt:'kitDecline()'});
  return true;
}
function kitScreen(o){
  const el=document.getElementById('kitGate');if(!el)return;
  el.innerHTML=`<div class="kit-card">
    <div class="kit-mark">${icon('send')}</div>
    <div class="kit-title">${o.title}</div>
    <p class="kit-body">${o.body}</p>
    <button class="kit-go" onclick="${o.onCta}">${o.cta}</button>
    ${o.alt?`<button class="kit-alt" onclick="${o.onAlt}">${o.alt}</button>`:''}
    <div class="kit-note" id="kitNote"></div>
  </div>`;
  el.classList.add('on');
}
function kitClose(){const el=document.getElementById('kitGate');if(el)el.classList.remove('on');}
function kitDecline(){
  clearPendingKit();kitClose();
  try{render();}catch(e){}
  // They said they would rather set it up themselves, and this is a fresh
  // install, so give them the thing that does that instead of an empty app.
  try{setTimeout(()=>{try{maybeShowTutorial();}catch(e){}},300);}catch(e){}
}
async function kitAccept(){
  const id=pendingKit();if(!id){kitClose();return;}
  const note=document.getElementById('kitNote');
  if(note)note.textContent='Setting up…';
  let res=null;
  try{res=await kitPost('/kit-claim',{id,name:(localStorage.getItem('friend_name')||'').slice(0,40)});}catch(e){res=null;}
  if(!res||!res.ok){
    if(note)note.textContent=res&&res.error==='used'?'Another device claimed this one first.':'Could not reach the network. Try again in a moment.';
    return;
  }
  clearPendingKit();
  kitApply(res.payload);
  if(res.aiCap>0){try{localStorage.setItem('wl_ai_borrowed','1');}catch(e){}}
  // Approved by the claim itself, so the gate this device would otherwise sit
  // behind is already open.
  if(res.joined==='approved'){try{setNetStatus('approved');}catch(e){}}
  kitClose();
  try{render();renderSyncUI&&renderSyncUI();}catch(e){}
  // Straight to the last card — the two things left are theirs to do.
  if((res.payload||{}).onboard){
    try{onbIdx=ONB.length-1;setTimeout(()=>{try{showOnb();}catch(e){}},420);}catch(e){}
  }
  // Notifications need a tap of their own — a permission prompt cannot be
  // carried in a link, and should not be.
  if((res.payload||{}).notify){
    try{toast('You are set up. Turn on episode alerts in Settings whenever you like');}catch(e){}
  }else{try{toast('You are set up');}catch(e){}}
}

// ── making one ──────────────────────────────────────────────────────────────
let _kitLast='';
function kitLinkFor(id){try{return location.origin+location.pathname+'?kit='+id;}catch(e){return '?kit='+id;}}
async function kitCreate(){
  const label=((document.getElementById('kitLabel')||{}).value||'').trim();
  const cap=parseInt(((document.getElementById('kitAi')||{}).value||'0'),10)||0;
  const days=parseInt(((document.getElementById('kitDays')||{}).value||'30'),10)||30;
  const out=document.getElementById('kitOut');
  if(out)out.innerHTML='<p class="ai-desc">Making it…</p>';
  const payload=kitCollect({});
  let res=null;
  try{res=await kitPost('/kit-new',{token:adminToken(),label,payload,aiCap:cap,days});}catch(e){res=null;}
  if(!res||!res.ok){if(out)out.innerHTML='<p class="ai-desc">'+escH((res&&res.error)||'Could not reach the network')+'</p>';return;}
  _kitLast=kitLinkFor(res.id);
  if(out)out.innerHTML=`<div class="lnk-url">${escH(_kitLast)}</div>
    <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
      <button class="src-chip" onclick="kitCopy()">Copy link</button>
      <button class="src-chip" onclick="kitLoad()">See all invites</button>
    </div>
    <p class="ai-desc" style="font-size:calc(12px*var(--tx,1));margin-top:8px">One device only. Whoever opens it first keeps it, and everyone else is turned away. Runs out in ${days} day${days===1?'':'s'} if nobody uses it.</p>`;
  kitLoad();
}
function kitCopy(){
  if(!_kitLast)return;
  const done=()=>toast('Invite link copied');
  if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(_kitLast).then(done).catch(()=>{try{prompt('Copy this:',_kitLast);}catch(e){}});
  else{try{prompt('Copy this:',_kitLast);}catch(e){}}
}
async function kitLoad(){
  const box=document.getElementById('kitList');if(!box)return;
  box.innerHTML='<p class="ai-desc">Reading…</p>';
  let res=null;
  try{res=await kitPost('/kit-list',{token:adminToken()});}catch(e){res=null;}
  if(!res||!res.ok){box.innerHTML='<p class="ai-desc">Could not reach the network.</p>';return;}
  const ks=res.kits||[];
  if(!ks.length){box.innerHTML='<p class="ai-desc">No invites yet.</p>';return;}
  box.innerHTML=ks.map(k=>{
    const when=k.claimed?('used '+relTime(k.claimedAt)):'not used yet';
    const gone=Date.now()>k.expiresAt;
    return `<div class="dev-row">
      <div class="dev-id"><b>${escH(k.label||'Invite')}</b>
        <span>${gone?'expired':escH(when)}${k.aiCap?' · '+k.aiCap+' AI requests':''}</span></div>
      ${k.claimed||gone?'':`<button class="dev-pick" onclick="kitRevoke('${escH(k.id)}')">Cancel</button>`}
    </div>`;}).join('');
}
async function kitRevoke(id){
  try{await kitPost('/kit-revoke',{token:adminToken(),id});}catch(e){}
  toast('Invite cancelled');kitLoad();
}
function captureInvite(){
  try{const u=new URL(location.href),c=u.searchParams.get('invite');
    if(c){localStorage.setItem(NET_INVITE,c.slice(0,40));u.searchParams.delete('invite');history.replaceState(null,'',u.pathname+u.search+u.hash);}
  }catch{}
}
async function netCall(path,body){
  const r=await fetch(NOTIFY_URL+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body||{})});
  return r.json();
}
// Any name this person has already told the app — their party display name, or the
// name they use with friends. Asking again for something we already know is how you
// end up with a roster full of "(unnamed)".
// The device id lives in localStorage, which iOS is free to throw away — and
// when it does, this app looks like a stranger to the network. The sync code and
// friend code are the same kind of token but people keep them: they're shared,
// written down, restored from a backup. Sending them lets the server recognise a
// returning member instead of filing another anonymous request.
function joinIdentity(){
  const out={};
  try{const sc=(typeof syncCode==='function'&&syncCode())||'';if(sc)out.sync=sc;}catch(e){}
  try{const fc=(typeof myFriendCode==='function'&&myFriendCode())||'';if(fc)out.fcode=fc;}catch(e){}
  return out;
}
function knownName(){
  try{
    const n=(typeof myFriendName==='function'&&myFriendName())||localStorage.getItem('party_name')||localStorage.getItem('friend_name')||'';
    return String(n).trim().slice(0,40);
  }catch(e){return '';}
}
// The gate. Returns true if the app should stay HIDDEN behind the join screen.
async function networkGate(){
  if(typeof IS_NATIVE!=='undefined'&&IS_NATIVE)return false;   // official app: always open, no cap/gate
  if(!gateOn())return false;                              // feature off → open to all
  const force=gateTestMode()==='force';                   // preview mode ignores the shortcuts below
  // "revalidate below" was the intent and there was no below: this returned and
  // nothing else ran, so an approved device never called /join again. That is
  // what broke Use my key. The server indexes your cloud code from the /join
  // body, and the only moments it saw one were the first probe and the join
  // form — both of which happen BEFORE anyone turns on cloud backup, because
  // backup lives inside the app you have not been let into yet. So the index was
  // written for nobody, adoptByIdentity found nothing for everybody, and every
  // returning device was told its own key was "not on this network yet".
  //
  // Checking in keeps the code that restores your list attached to your name.
  // Once a day is plenty — the server skips the write when nothing changed, so
  // this costs a read, not one of the thousand daily writes.
  if(!force&&netStatus()==='approved'){ try{identityCheckIn();}catch(e){} return false; }
  // Having a list on this device used to be enough to walk straight in, and the
  // app filed the person as "(existing)" — which is precisely how the roster
  // became a column of rows nobody could identify. It now only skips the gate
  // when the app already knows a real name to send; anyone else is asked for one
  // like everybody else, so no row ever arrives anonymous.
  const nm0=knownName();
  if(!force&&nm0&&(hasStoredList()||(Array.isArray(anime)&&anime.length))){setNetStatus('approved');
    try{netCall('/join',{deviceId:wlDevice(),name:nm0,...joinIdentity()});}catch{}
    return false;}
  // ASK, don't register. This call used to file a join request the moment the
  // app opened — with an empty name, because nobody had been asked for one yet —
  // so anyone who closed the app at the join screen left a "(tap to name)" row
  // behind and pinged the admin about it. probe:1 means "tell me my status";
  // the record is only created when they actually submit the form, with a name.
  let st='unknown';
  try{const inv=localStorage.getItem(NET_INVITE)||'';const j=await netCall('/join',{deviceId:wlDevice(),name:nm0,invite:inv,probe:1,...joinIdentity()});st=j.status||'unknown';}
  catch{ // can't reach the server: don't trap a brand-new user in a dead wall — let them in as a local-only guest.
    return false; }
  if(st==='approved'){setNetStatus('approved');return false;}
  showJoinGate(st); return true;
}
// Under a sync_ key so writing it cannot schedule a cloud push (syncSkip drops
// that prefix) — the whole point here is to spend less, not more.
const IDCHK='sync_idchk_'+LSKEY;
function identityCheckIn(){
  const id=joinIdentity();
  if(!id.sync)return;                       // nothing worth indexing yet
  let last=0; try{last=+localStorage.getItem(IDCHK)||0;}catch(e){}
  if(Date.now()-last<20*3600*1000)return;   // once a day, not once a launch
  try{localStorage.setItem(IDCHK,String(Date.now()));}catch(e){}
  // Fire and forget: this is bookkeeping, and it must never delay opening the app.
  try{netCall('/join',{deviceId:wlDevice(),name:knownName(),...id});}catch(e){}
}
let _joinSource='';
function pickSource(el,val){_joinSource=val;const p=document.getElementById('joinSourceChips');if(p)p.querySelectorAll('.src-chip').forEach(c=>c.classList.remove('on'));if(el)el.classList.add('on');}
// Self-approval for the owner. Same endpoint the Admin panel uses, with the same
// token — this adds no new power, it just stops the one person who can approve
// devices from being unable to approve their own.
function showOwnerUnlock(){
  const b=document.getElementById('ownerUnlock'), a=document.getElementById('joinOwner');
  if(b)b.style.display='';
  if(a)a.style.display='none';
  const i=document.getElementById('ownerTok'); if(i)i.focus();
}
function showKeyUnlock(){
  const b=document.getElementById('keyUnlock'), a=document.getElementById('joinHaveKey');
  if(b)b.style.display='';
  if(a)a.style.display='none';
  const i=document.getElementById('joinSyncIn'); if(i)try{i.focus({preventScroll:true});}catch(e){}
}
// The key IS the proof. The worker files every sync code against the device that
// used it (idn:<code>), and adoptByIdentity lets a device presenting a known one
// straight through — that is how a returning device is recognised at all. All
// this does is put the code in place BEFORE the join call, so the identity the
// server already trusts is included in it.
async function keyUnlock(){
  const i=document.getElementById('joinSyncIn'), err=document.getElementById('joinErr');
  // Written down, pasted out of a message, read aloud: separators come with it.
  let code=((i&&i.value)||'').replace(/[\s-]/g,'').trim().toUpperCase();
  // A setup key works here too, rather than telling somebody holding one that it
  // is the wrong sort of key.
  const setup=parseSetupKey(code);
  if(setup&&setup.sync)code=setup.sync;
  if(!/^[A-Z0-9]{16,32}$/.test(code)){if(err)err.textContent='That does not look like a cloud key';return;}
  if(err)err.textContent='Checking\u2026';
  try{
    setSyncCode(code); setSyncAt(0);
    const nm=(document.getElementById('joinName')||{}).value||knownName()||'';
    const r=await netCall('/join',{deviceId:wlDevice(),name:String(nm).trim()||'Returning device',...joinIdentity()});
    const st=(r&&r.status)||'';
    if(st!=='approved'){
      // The code is not one this network knows, so it proves nothing. Put things
      // back rather than leaving a wrong code wired up to push over their list.
      try{setSyncCode('');}catch(e){}
      if(err)err.textContent=st==='pending'
        ? 'Sent as a request instead \u2014 that key is not on this network yet'
        : 'That key is not recognised here. Check it on a device you already use';
      return;
    }
    setNetStatus('approved');
    hideJoinGate();
    if(err)err.textContent='';
    // The key is the credential and always was; this is the part that makes it
    // read as signing in rather than redeeming a code. The server already sends
    // back the name on the record it just matched, so the app can say whose list
    // is coming down instead of a generic welcome.
    //
    // Deliberately NOT a second thing to get right: the name is shown, never
    // checked. One account legitimately has several rows (rejoining leaves the
    // old one in place, on purpose), so there is no single stored name to match
    // against \u2014 and matching the wrong one would lock somebody out of their own
    // library over a capital letter.
    const who=String((r&&r.name)||'').trim();
    if(who){try{if(!knownName())localStorage.setItem('party_name',who);}catch(e){}}
    toast(who?('Welcome back, '+who+' \u2014 pulling your list down'):'Welcome back \u2014 pulling your list down');
    // The same path a normal launch takes: pull, decrypt if it is locked, adopt,
    // with all the empty-cloud guards already in it. No second implementation.
    try{await syncOnOpen();}catch(e){}
    try{render();}catch(e){}
  }catch(e){
    try{setSyncCode('');}catch(_){}
    if(err)err.textContent='Could not reach the network. Try again';
  }
}
async function ownerUnlock(){
  const i=document.getElementById('ownerTok'), err=document.getElementById('joinErr');
  let tok=((i&&i.value)||'').trim();
  if(!tok){if(err)err.textContent='Paste your key';return;}
  // A setup key carries the list code alongside the token. Take the token to get
  // in, and keep the code so the list restores itself after the reload below
  // instead of asking for a second paste.
  const setup=parseSetupKey(tok);
  if(setup){
    tok=setup.admin;
    if(setup.sync)try{setSyncCode(setup.sync);setSyncAt(0);}catch(e){}
  }
  if(err)err.textContent='Unlocking\u2026';
  try{
    // Send the name and identity too: on a fresh device there is no roster row
    // yet, so the server creates one from this — without a name it files as
    // "Admin device" and the roster reads like a stranger.
    const nm=(document.getElementById('joinName')||{}).value||knownName()||'';
    const r=await netCall('/approve',{token:tok,deviceId:wlDevice(),name:String(nm).trim(),...joinIdentity()});
    if(!r||r.error||r.ok===false)throw new Error((r&&r.error)||'rejected');
    // Keep the token: this device is now an admin device, which is what makes it
    // the LAST time — the gate check itself will pass from here on.
    try{localStorage.setItem(ADMIN_TK,tok);bindAdminKey();}catch(e){}
    setNetStatus('approved');
    hideJoinGate();
    safeReload();
  }catch(e){
    const m=String((e&&e.message)||'');
    if(err)err.textContent = /unauthorized/i.test(m) ? 'That token was not accepted'
      : /capacity/i.test(m) ? m.replace(/^at /,'Roster is at ')
      : /Failed to fetch|NetworkError|load failed/i.test(m) ? 'Could not reach the server \u2014 check your connection'
      : ('Unlock failed: '+(m||'unknown error'));
  }
}
// THE WAITING ROOM SHOWS WHAT IS ON THE OTHER SIDE. A request can sit for a
// while, so while it does the page plays the tour of the app. Nothing is fetched
// until it is pressed (preload none), and the official app, which has no copy of
// the file, never offers it.
function joinTrailer(on){
  const h=document.getElementById('joinTrailer');if(!h)return;
  if(!on||(typeof IS_NATIVE!=='undefined'&&IS_NATIVE)){h.hidden=true;h.innerHTML='';return;}
  if(!h.firstChild)h.innerHTML='<video controls playsinline preload="none" poster="trailer/poster.jpg" aria-label="A tour of WatchList"><source src="trailer/watchlist-trailer.mp4" type="video/mp4"></video><div class="join-hint">A five-minute look at what you can do in WatchList.</div>';
  h.hidden=false;
}
function showJoinGate(st){
  const el=document.getElementById('joinScreen');if(!el)return;
  try{joinTrailer(st==='pending');}catch(e){}
  try{const pl=document.getElementById('joinPasskey');if(pl)pl.style.display=pkSyncPossible()?'':'none';}catch(e){}
  const t=document.getElementById('joinTitle'),s=document.getElementById('joinSub'),b=document.getElementById('joinBtn'),r=document.getElementById('joinRetry'),ic=document.getElementById('joinIco');
  const f=document.getElementById('joinFields'),setIco=n=>{if(ic)ic.innerHTML=icon(n);};
  // THE FIRST THING ANYBODY SEES. It stays invite-only -- that is the app's, not
  // this screen's, to decide -- but a gate can still say what is on the other
  // side of it. It used to open with the restriction and name the person who
  // enforces it ("so Admin knows who you are"), which reads like a doorman and
  // tells a newcomer nothing about what they are joining. Same fields, same
  // button, same policy: it just leads with the app instead of the rule.
  if(st==='denied'){setIco('x');if(t)t.textContent='Not approved yet';if(s)s.textContent='This request hasn’t been approved. Ask whoever shared the link with you.';if(f)f.style.display='none';if(b)b.style.display='none';if(r)r.style.display='';}
  else if(st==='pending'){setIco('clock');if(t)t.textContent='You’re in the queue';if(s)s.textContent='Your request is in. You’ll be let in as soon as it’s approved — this page notices on its own, so you can leave it open.';if(f)f.style.display='none';if(b)b.style.display='none';if(r)r.style.display='';pollJoin();}
  else{setIco('users');if(t)t.textContent='Join WatchList';if(s)s.textContent='Everything you\u2019ve watched, are watching, and still mean to \u2014 in one place that stays yours. It\u2019s invite-only, so leave your name and you\u2019ll be let in.';if(f)f.style.display='';if(b)b.style.display='';if(r)r.style.display='none';
    // Prefill whatever the app already knows them as, and put the cursor there —
    // the name is the whole point of this screen now.
    const n=document.getElementById('joinName');
    if(n){if(!n.value)n.value=knownName();setTimeout(()=>{try{n.focus();}catch(e){}},80);}
  }
  el.classList.add('on');
}
function hideJoinGate(){const el=document.getElementById('joinScreen');if(el)el.classList.remove('on');}
async function requestJoin(){
  const el=document.getElementById('joinName');
  const nm=String((el||{}).value||'').trim();
  const src=_joinSource||'';
  const err=document.getElementById('joinErr');if(err)err.textContent='';
  // No nameless requests. An unnamed row is one the admin has to guess at later,
  // and guessing is the thing this is meant to stop.
  if(nm.length<2){
    if(err)err.textContent='Put your name in first — Admin needs to know who this is.';
    if(el)try{el.focus();}catch(e){}
    return;
  }
  try{const inv=localStorage.getItem(NET_INVITE)||'';const j=await netCall('/join',{deviceId:wlDevice(),name:nm,source:src,invite:inv,...joinIdentity()});
    if(j.status==='approved'){setNetStatus('approved');hideJoinGate();safeReload();return;}
    showJoinGate('pending');
  }catch{if(err)err.textContent='Couldn’t reach the network — try again.';}
}
// ─── ADMIN ON-SCREEN CARD (client) ──────────────────────────────────────────
// Everyone's app fetches the current admin card and shows it once (until they
// dismiss that specific card). Themed, non-blocking, floats above the nav.
let _curMsgId='';
function seenMsg(){try{return localStorage.getItem('seen_msg')||'';}catch{return '';}}
function dismissAdminCard(){const c=document.getElementById('adminCard');if(c)c.style.display='none';try{if(_curMsgId)localStorage.setItem('seen_msg',_curMsgId);}catch{}}
async function fetchAdminCard(){
  try{
    // Ask for THIS platform's card ('ios' in the native app, else 'web'); the worker
    // keeps them independent, so a web-only card never reaches the iOS app and vice-versa.
    const r=await netCall('/message',{p:wlPlatform()}); const m=r&&r.message;
    const c=document.getElementById('adminCard'); if(!c)return;
    if(!m||m.id===seenMsg()){c.style.display='none';return;}
    _curMsgId=m.id;
    c.innerHTML=`<button class="admin-card-x" onclick="dismissAdminCard()">${icon('x')}</button>`
      +(m.title?`<div class="admin-card-t">${escH(m.title)}</div>`:'')
      +(m.body?`<div class="admin-card-b">${escH(m.body)}</div>`:'')
      +(m.ctaUrl?`<button class="admin-card-cta" onclick="openExternal('${escH(m.ctaUrl).replace(/'/g,"\\'")}')">${escH(m.ctaLabel||'Open')}</button>`:'');
    c.style.display='block';
  }catch{}
}
// ─── ADMIN-RECOMMENDED SOURCES (client) ─────────────────────────────────────
// The admin curates a set of streaming services for the whole network. Since
// every device starts with the built-ins hidden, this is what puts working
// sources in front of members without each of them setting one up. We store the
// list locally (so Watch/Sources can read it offline) and, once per push-id,
// unhide exactly these names so they surface through the clean-slate default.
// A member can still hide any of them afterward — their choice sticks until the
// admin pushes a NEW set.
const ADMIN_SRC_KEY='admin_sources', ADMIN_SRC_SEEN='admin_sources_seen';
function adminSources(){try{const v=JSON.parse(localStorage.getItem(ADMIN_SRC_KEY)||'[]');return Array.isArray(v)?v.filter(s=>s&&s.name&&s.url):[];}catch{return[];}}
async function fetchAdminSources(){
  try{
    const r=await netCall('/sources'); const set=r&&r.sources;
    if(!set||!Array.isArray(set.list)){return;}
    localStorage.setItem(ADMIN_SRC_KEY,JSON.stringify(set.list));
    // Apply once per id: unhide these names so the admin's picks show through the
    // default-hidden seed, without overriding a member's later manual hides.
    let seen='';try{seen=localStorage.getItem(ADMIN_SRC_SEEN)||'';}catch{}
    if(set.id&&set.id!==seen){
      const keys=set.list.map(s=>srcKey(s.name));
      const hid=hiddenSrc().filter(k=>!keys.includes(k));
      try{localStorage.setItem(HIDE_KEY,JSON.stringify(hid));localStorage.setItem(ADMIN_SRC_SEEN,set.id);}catch{}
    }
    // If a source-related sheet is open, refresh it so the picks appear live.
    try{if(document.getElementById('sourceSheet')&&document.getElementById('sourceSheet').classList.contains('on'))renderSource();}catch{}
    try{if(document.getElementById('watchSheet')&&document.getElementById('watchSheet').classList.contains('on')&&watchTarget)renderWatch();}catch{}
  }catch{}
}
// ─── ADMIN CONTROL CENTER ───────────────────────────────────────────────────
// Reached via ?admin=1 (or openAdmin()). The panel is harmless to see — every
// action is verified server-side against ADMIN_TOKEN, so without the token it
// does nothing. The token is stored locally once entered, for convenience.
// ─── ONE KEY TO CARRY ───────────────────────────────────────────────────────
// There are two secrets and they are not the same kind of thing. The sync code
// is where your list lives, and you HAND IT TO FRIENDS so they can read it. The
// admin token approves anyone onto the whole service. Merging them into one
// string would make every friend you shared your list with an admin, so they
// stay separate on the wire and in storage.
//
// What was actually painful is being made to paste twice on every new device.
// A setup key is both of them in one line, for one person — you — to keep in
// one place. Anywhere that takes either will take this and pull out the part it
// needs. Sharing it is sharing your admin token, which is why it is never shown
// unless the device already has one.
const SETUP_PREFIX='WL1';
function makeSetupKey(){
  const sync=syncCode(), adm=adminToken();
  if(!adm)return '';
  return [SETUP_PREFIX,sync||'-',adm].join('.');
}
function parseSetupKey(raw){
  const t=String(raw||'').trim();
  if(!t)return null;
  const p=t.split('.');
  if(p.length!==3||p[0]!==SETUP_PREFIX)return null;
  const sync=p[1]==='-'?'':p[1].replace(/[^A-Za-z0-9]/g,'').toUpperCase();
  const admin=p[2].replace(/[^A-Za-z0-9]/g,'');
  if(!admin)return null;
  return {sync,admin};
}
const ADMIN_TK='wl_admin_token';
function adminToken(){try{return localStorage.getItem(ADMIN_TK)||'';}catch{return '';}}
const ADMIN_CK='wl_admin_ck';
// Admin = this device's token OR a cloud key that matches yours (so admin follows your key).
function isAdminDevice(){try{return !!adminToken()||(!!syncCode()&&syncCode()===localStorage.getItem(ADMIN_CK));}catch{return !!adminToken();}}
function bindAdminKey(){try{if(adminToken()){const c=syncCode();if(c)localStorage.setItem(ADMIN_CK,c);}}catch{}}
function setAdminToken(t){try{t?localStorage.setItem(ADMIN_TK,t):localStorage.removeItem(ADMIN_TK);}catch{}}
// Which build this is. The Android APK is a Trusted Web Activity around the same
// site, and it announces itself in the user-agent — so it can be targeted (and
// counted) separately instead of being lumped in with desktop browsers.
function wlPlatform(){
  try{
    if(typeof IS_NATIVE!=='undefined'&&IS_NATIVE)return 'ios';
    const ua=navigator.userAgent||'';
    if(/Android/i.test(ua))return 'android';
  }catch(e){}
  return 'web';
}
// ─── EVERYTHING ON THIS DEVICE, WITH NO EXCEPTIONS ──────────────────────────
// The cloud deliberately does NOT carry everything: syncSkip() refuses the keys
// that are facts about one machine, and that refusal is what stopped the list
// reverting. So a cloud copy is not a copy of this device — it is a copy of the
// things that belong on every device.
//
// This is the other thing. It takes the lot: every localStorage key without a
// single exception, including the ones sync refuses, plus the artwork offloaded
// into IndexedDB. Put it back on an empty install and the device returns as it
// was, down to its own identity and which decisions it had already applied.
//
// Admin-gated because it writes the cloud key and the admin token into a file
// on disk, in the clear. That is correct for a copy of everything and wrong for
// anything shared, so the panel it lives in is the one nobody else can open.
const FULL_KIND='watchlist-everything';
const FULL_V=1;
let _fullPending=null;
async function fullCopyRead(){
  const local={};let n=0;
  try{
    // Snapshot the names first. Reading by index while anything writes would
    // renumber the rest, and a copy that silently skips a key is worse than no
    // copy at all.
    const names=[];
    for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k!==null)names.push(k);}
    for(const k of names){const v=localStorage.getItem(k);if(v!==null){local[k]=v;n++;}}
  }catch(e){}
  const media={};let m=0,mb=0;
  try{
    const keys=await idbKeys();
    for(const k of keys){const v=await idbGet(k);if(typeof v==='string'&&v){media[String(k)]=v;m++;mb+=v.length;}}
  }catch(e){}   // artwork is the one part that can be refetched, so never fail the copy for it
  const safe=(f,d)=>{try{const v=f();return v===undefined||v===null?d:v;}catch(e){return d;}};
  return {kind:FULL_KIND,v:FULL_V,at:Date.now(),
    app:safe(()=>RELEASE.v,''),
    origin:safe(()=>location.origin,''),
    device:safe(()=>String(wlDevice()||''),''),
    deviceName:safe(()=>String(deviceLabel()||''),''),
    counts:{keys:n,images:m,imageBytes:mb,titles:safe(()=>realList().length,-1)},
    local:local,media:media};
}
function fullCopyStamp(d){const p=x=>String(x).padStart(2,'0');
  return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'-'+p(d.getHours())+p(d.getMinutes());}
function fullCopySave(obj,name){
  const blob=new Blob([JSON.stringify(obj)],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=name||('watchlist-everything-'+fullCopyStamp(new Date())+'.json');
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>{try{URL.revokeObjectURL(url);}catch(e){}},20000);
  return a.download;
}
function fullCopyNote(html){const o=document.getElementById('fullCopyOut');if(o)o.innerHTML=html;}
async function fullCopyExport(){
  try{
    const o=await fullCopyRead();
    const name=fullCopySave(o);
    const kb=Math.max(1,Math.round(JSON.stringify(o).length/1024));
    fullCopyNote('<p class="ai-desc">Saved <b>'+escH(name)+'</b> \u2014 '+
      o.counts.titles+' titles, '+o.counts.keys+' keys, '+o.counts.images+' images, '+kb+' KB. '+
      'Keep it somewhere only you can read: the cloud key is inside it.</p>');
    toast('Everything on this device is in that file');
  }catch(e){ fullCopyNote('<p class="ai-desc">The copy could not be made. Nothing was changed.</p>'); }
}
function fullCopyPick(){const i=document.getElementById('fullCopyFile');if(i){i.value='';i.click();}}
async function fullCopyChosen(input){
  const f=input&&input.files&&input.files[0];if(input)input.value='';
  if(!f)return;
  let o=null;
  try{o=JSON.parse(await f.text());}catch(e){fullCopyNote('<p class="ai-desc">That file could not be read.</p>');return;}
  if(!o||o.kind!==FULL_KIND||!o.local||typeof o.local!=='object'||!Object.keys(o.local).length){
    fullCopyNote('<p class="ai-desc">That is not a copy of a WatchList device.</p>');return;}
  _fullPending=o;
  const c=o.counts||{},when=o.at?new Date(o.at).toLocaleString():'an unknown time';
  askConfirm({danger:true,title:'Put this copy back?',
    yes:'Replace everything',
    msg:'Everything on this device is replaced by the copy taken on '+when+
        ' \u2014 '+(c.titles>=0?c.titles:'?')+' titles, '+(c.keys||0)+' keys, '+(c.images||0)+' images'+
        (o.deviceName?' from '+o.deviceName:'')+'. A copy of what is here right now is saved first.',
    onYes:()=>{fullCopyApply();}});
}
// The writing half on its own, so a test can exercise the real restore rather
// than a second copy of it written in the test. Everything above it is deciding
// whether to restore; this is the restoring.
async function fullCopyWrite(o){
  // The one thing in the file that must NOT come back: wl_device, this copy's
  // device identity. It rides in twice — as a plain key, and inside the
  // __creds__ bundle in media — and restoring it makes the machine doing the
  // restoring claim to BE the machine the file came from.
  //
  // That is not a cosmetic duplicate in the device list. The list itself is
  // stored per CODE (the worker's key is list:<code>), so this does not cost
  // anybody their titles — but every mechanism that has to tell two machines
  // apart is keyed by device id, and they all now see one machine. The roster
  // collapses to a single row, so "which device is right?" offers a choice
  // between a machine and itself and prints the other one's title count beside
  // it; pull_dev serves one device's snapshot as the other's; and the adopt
  // protocol, whose whole job is to fire once per device, cannot tell which
  // device it has already fired for. Deciding whose copy to keep while reading
  // a roster that merges the two candidates is how a good list gets replaced by
  // a worse one on purpose.
  //
  // So the identity is dropped and a new one is minted on the next wlDevice()
  // call. The honest cost is that restoring onto a replacement machine leaves
  // the dead machine's row in the picker until it is cleared — a stale row
  // somebody can read and ignore, against a live list quietly fighting itself.
  // That trade is not close.
  const local=Object.assign({},o.local||{});
  delete local[NET_KEY];
  const media=Object.assign({},o.media||{});
  if(typeof media[IDB_CRED_KEY]==='string'){
    try{
      const c=JSON.parse(media[IDB_CRED_KEY]);
      if(c&&c.v&&typeof c.v==='object'){ delete c.v[NET_KEY]; media[IDB_CRED_KEY]=JSON.stringify(c); }
    }catch(e){ delete media[IDB_CRED_KEY]; }   // unreadable: drop it rather than restore an identity blind
  }
  // Writing a key schedules a push. Restoring a few hundred would queue a few
  // hundred, each one racing the reload with a half-restored device.
  withoutPush(()=>{
    try{localStorage.clear();}catch(e){}
    for(const k in local){ if(typeof local[k]==='string'){try{localStorage.setItem(k,local[k]);}catch(e){}} }
  });
  if(media&&typeof media==='object'){
    for(const k in media){ if(typeof media[k]==='string'){try{await idbSet(k,media[k]);}catch(e){}} }
  }
  return true;
}
async function fullCopyApply(){
  const o=_fullPending;if(!o)return;
  _fullPending=null;
  // Never replace a device without leaving it a way back. If this cannot be
  // written there is nothing to fall back TO, so it is the one step allowed to
  // stop the restore.
  try{ fullCopySave(await fullCopyRead(),'watchlist-before-putting-a-copy-back-'+fullCopyStamp(new Date())+'.json'); }
  catch(e){ fullCopyNote('<p class="ai-desc">A copy of what is here now could not be saved, so nothing was replaced.</p>'); return; }
  try{ await fullCopyWrite(o); }catch(e){}
  fullCopyNote('<p class="ai-desc">Put back. Reloading\u2026</p>');
  setTimeout(()=>{try{location.reload();}catch(e){}},400);
}

function openAdmin(){_msgTarget='all';renderAdmin();openSheet('adminSheet');}   // segment re-renders with All active
// Secret unlock: tap the WatchList logo 5× fast to bring up admin the first time
// (to enter your token). After that, a nav button appears — see injectAdminNav.
let _adminTaps=0,_adminTapT=null;
function adminTap(){
  clearTimeout(_adminTapT);_adminTaps++;
  // On a device that already holds the token this is my door: two taps. Five
  // taps stays as the one-time unlock for a device that has never been admin —
  // invisible to anyone who is not deliberately doing it.
  if(_adminTaps>=2&&isAdminDevice()){_adminTaps=0;openAdmin();return;}
  if(_adminTaps>=5){_adminTaps=0;openAdmin();return;}
  _adminTapT=setTimeout(()=>{_adminTaps=0;},1400);
}
// Adds an Admin button to the bottom nav — but ONLY on a device where your token
// is stored, so it's your row and nobody else's.
function injectAdminNav(){
  // Admin no longer lives in the bottom bar — keeps it at 5 tabs with the + centered.
  // Open admin by PRESS-AND-HOLDING the WatchList logo (see the hold handler below).
  const ex=document.getElementById('nav-admin'); if(ex)ex.remove();
}
async function adminCall(path,extra){return netCall(path,Object.assign({token:adminToken()},extra||{}));}
function renderAdmin(){
  const box=document.getElementById('adminBody');if(!box)return;
  if(!adminToken()){
    box.innerHTML=`<p class="ai-desc">Enter your admin token to manage the network.</p>
      <input class="ai-prompt-in" id="adminTkIn" type="password" placeholder="admin token" autocomplete="off">
      <button class="parse-btn" style="margin-top:8px" onclick="adminSaveToken()">Unlock admin</button>`;
    return;
  }
  box.innerHTML=`
    <div class="dt-label">${icon('users')} Members <span id="adminCount" class="src-tag"></span></div>
    <div style="display:flex;gap:8px;align-items:center;margin:6px 0 8px">
      <span class="ai-desc" style="margin:0">Cap</span>
      <input class="ai-prompt-in" id="capIn" inputmode="numeric" style="flex:0 0 74px;text-align:center;padding:8px" placeholder="50">
      <button class="src-chip" onclick="adminSetCap()">Set</button>
    </div>
    <div id="adminMembers"><p class="ai-desc">Loading…</p></div>

    <details class="src-fold" style="margin-top:16px">
      <summary>${icon('copy')} Everything on this device</summary>
      <p class="ai-desc" style="margin-top:8px">One file holding every single thing this device has \u2014 titles and progress, friends, recommendations, sources, your look, every setting, the cloud key, and the artwork. Nothing is left out, including the things the cloud deliberately keeps to one device. Put it back on an empty install and this device comes back exactly as it is now.</p>
      <p class="ai-desc" style="font-size:calc(12px*var(--tx,1))">The cloud key is inside the file in plain text. It opens your list from any device, so the file is for you and nobody else.</p>
      <button class="parse-btn" style="margin-top:8px" onclick="fullCopyExport()">Save everything to a file</button>
      <input type="file" id="fullCopyFile" accept="application/json,.json" style="display:none" onchange="fullCopyChosen(this)">
      <button class="src-chip" style="margin-top:8px" onclick="fullCopyPick()">Put a copy back</button>
      <div id="fullCopyOut" style="margin-top:8px"></div>
    </details>

    <details class="src-fold" style="margin-top:16px">
      <summary>${icon('send')} Set someone up</summary>
      <p class="ai-desc" style="margin-top:8px">Sends a link that sets their app up for you. It carries your sources, you as a friend, and a way in that needs no approval. It does not carry your look. Good for one device \u2014 anyone after that is turned away.</p>
      <div class="kit-mirror">${kitSummary(kitCollect({})).map(x=>`<span>${escH(x)}</span>`).join('')}</div>
      <input class="ai-prompt-in" id="kitLabel" placeholder="Who is it for?" style="margin-bottom:8px">
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">
        <span class="ai-desc" style="margin:0;flex:1">AI requests on your key</span>
        <input class="ai-prompt-in" id="kitAi" inputmode="numeric" value="200" style="flex:0 0 80px;text-align:center;padding:8px">
      </div>
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">
        <span class="ai-desc" style="margin:0;flex:1">Runs out after (days)</span>
        <input class="ai-prompt-in" id="kitDays" inputmode="numeric" value="30" style="flex:0 0 80px;text-align:center;padding:8px">
      </div>
      <p class="ai-desc" style="font-size:calc(12px*var(--tx,1))">Your key stays on the server. Their device never sees it, and it cannot go past this number. After that they are asked for a key of their own.</p>
      <button class="parse-btn" style="margin-top:8px" onclick="kitCreate()">Make the link</button>
      <div id="kitOut" style="margin-top:8px"></div>
      <div id="kitList" style="margin-top:12px"></div>
    </details>

    <details class="src-fold" style="margin-top:16px">
      <summary>${icon('bell')} Broadcast a notification</summary>
      <p class="ai-desc" style="margin-top:8px">A push notification to everyone.</p>
      <input class="ai-prompt-in" id="bcTitle" placeholder="Title" style="margin-bottom:8px">
      <input class="ai-prompt-in" id="bcBody" placeholder="Message">
      <button class="parse-btn" style="margin-top:8px" onclick="adminBroadcast()">Send to all</button>
    </details>

    <details class="src-fold">
      <summary>${icon('layers')} On-screen card</summary>
      <p class="ai-desc" style="margin-top:8px">A card shown inside everyone’s app.</p>
      <input class="ai-prompt-in" id="msgTitle" placeholder="Card title (e.g. Watch anime on…)" style="margin-bottom:8px">
      <input class="ai-prompt-in" id="msgBody" placeholder="Message" style="margin-bottom:8px">
      <input class="ai-prompt-in" id="msgCta" placeholder="Button text (optional)" style="margin-bottom:8px">
      <textarea class="ai-prompt-in urlin" rows="2" id="msgUrl" placeholder="Button link (optional)" inputmode="url" onkeydown="if(event.key==='Enter')event.preventDefault();"></textarea>
      <div class="ai-desc" style="margin:8px 0 6px">Who sees it</div>
      <div class="msg-tgt-seg" id="msgTargetSeg">
        <button type="button" class="msg-tgt on" onclick="pickMsgTarget('all',this)">All</button>
        <button type="button" class="msg-tgt" onclick="pickMsgTarget('web',this)">Web</button>
        <button type="button" class="msg-tgt" onclick="pickMsgTarget('ios',this)">iOS</button>
        <button type="button" class="msg-tgt" onclick="pickMsgTarget('android',this)">Android</button>
      </div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="parse-btn" style="flex:1" onclick="adminSetMessage()">Show card</button>
        <button class="parse-btn" style="flex:0 0 auto;width:auto;padding:0 16px" onclick="adminClearMessage()">Clear</button>
      </div>
    </details>

    <details class="src-fold">
      <summary>${icon('play')} Recommended sources</summary>
      <p class="ai-desc" style="margin-top:8px">Services that appear under <b>Recommended</b> in everyone’s Watch. They set up nothing.</p>
      <div id="adminSrcList"><p class="ai-desc">Loading…</p></div>
      <textarea class="ai-prompt-in urlin" rows="2" id="asURL" placeholder="paste a service’s search page (or a {query} link)" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="url" style="margin-top:8px" oninput="asHintName()" onkeydown="if(event.key==='Enter')event.preventDefault();"></textarea>
      <input class="ai-prompt-in" id="asName" placeholder="name" autocomplete="off" spellcheck="false" style="margin-top:8px">
      <button class="src-chip" style="margin-top:8px" onclick="adminSrcAddRow()">Add source</button>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="parse-btn" style="flex:1" onclick="adminSrcPush()">Push to everyone</button>
        <button class="parse-btn" style="flex:0 0 auto;width:auto;padding:0 16px" onclick="adminSrcClear()">Clear</button>
      </div>
    </details>

    <details class="src-fold">
      <summary>${icon('edit')} Rename someone's titles</summary>
      <p class="ai-desc" style="margin-top:8px">Changes what one person’s list <i>says</i>. Their real titles stay saved and their shows still open normally. Undo it any time. It clears itself after 12 hours.</p>
      <div id="messList"><p class="ai-desc">Loading members…</p></div>
    </details>

    <details class="src-fold" ontoggle="if(this.open)loadFunTargets()">
      <summary>${icon('sparkles')} Fun</summary>
      <p class="ai-desc" style="margin-top:8px">Whatever one person presses opens a show and episode you pick. It ends on its own after the time you set or a number of presses, and Stop ends it at once.</p>
      <div id="funList"><p class="ai-desc">Open to load…</p></div>
    </details>

    <details class="src-fold" ontoggle="if(this.open)loadUpdates()">
      <summary>${icon('clock')} Updates <span class="src-tag" id="updCount"></span></summary>
      <p class="ai-desc" style="margin-top:8px">Every change since day one.</p>
      <div id="updList"><p class="ai-desc">Open to load…</p></div>
    </details>

    <details class="src-fold">
      <summary>${icon('external')} Invite links</summary>
      <p class="ai-desc" style="margin-top:8px"><b>Request</b> — you approve each one. <b>Auto</b> — approved on use.</p>
      <div style="display:flex;gap:8px">
        <button class="parse-btn" style="flex:1" onclick="adminInvite('request')">Request link</button>
        <button class="parse-btn" style="flex:1" onclick="adminInvite('auto')">Auto link</button>
      </div>
      <div id="adminInviteOut" style="display:none;margin-top:8px;padding:8px 12px;border-radius:10px;background:var(--bg2);color:var(--t1);font:calc(12px*var(--tx,1))/1.45 ui-monospace,Menlo,monospace;word-break:break-all"></div>
    </details>

    <button class="chat-clear" style="margin-top:16px" onclick="setAdminToken('');renderAdmin()">${icon('trash')} Sign out of admin</button>`;
  loadMembers();
  loadAdminSources();
  try{loadRenameTargets();}catch(e){}
  // Register this device's push endpoint as the admin's, so join requests ping you.
  try{getPushSub().then(sub=>{if(sub)adminCall('/admin-register',{subscription:sub});});}catch{}
}
function adminSaveToken(){const v=(document.getElementById('adminTkIn')||{}).value||'';if(!v.trim())return;setAdminToken(v.trim());renderAdmin();injectAdminNav();}

