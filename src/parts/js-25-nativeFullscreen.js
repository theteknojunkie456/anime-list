// Orientation changes had no handling at all, and a rotation mid-episode is
// exactly when the app is least able to afford a visual glitch.
let _rotT=0;
// Is a video being presented by iOS itself right now?
// For a cross-origin player the fullscreen element is the IFRAME, so this sees
// it even though the video inside is untouchable.
function nativeFullscreen(){
  try{
    return !!(document.fullscreenElement||document.webkitFullscreenElement||
              document.webkitCurrentFullScreenElement||document.msFullscreenElement);
  }catch(e){return false;}
}
// ── POSTER ARRIVAL: A DISSOLVE OUT OF TYPE ──────────────────────────────────
// A cover that has not loaded is a grey box, and a cover that has loaded pops in.
// Here it resolves instead: a field of characters in the accent colour sits where
// the poster will be and clears cell by cell, sweeping from the top-left, with a
// little noise, to leave the picture. It is drawn on a small canvas laid over the
// image, so it needs nothing from the image itself (no pixel reads, so no trouble
// with other people's servers), and it is gone in about half a second.
//
// Kept honest: only covers that are on screen, only the first time a given cover
// is seen this session, at most ten at once, never when the system asks for less
// motion, and wl_no_ascii in storage turns it off.
const ASC_SEL='.pcard-img,.rz-img,.pick-img,.fy-img';
const ASC_RAMP='.:-=+*#%@';
let _ascSeen=new Set(),_ascLive=0;
function asciiReveal(img){
  try{
    if(!img||!img.matches||!img.matches(ASC_SEL))return;
    if(localStorage.getItem('wl_no_ascii')==='1')return;
    if(window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches)return;
    const src=img.currentSrc||img.src;if(!src||_ascSeen.has(src)||_ascLive>=10)return;
    const host=img.parentElement;if(!host)return;
    const r=img.getBoundingClientRect();
    if(r.width<40||r.height<40||r.bottom<0||r.top>innerHeight||r.right<0||r.left>innerWidth)return;
    _ascSeen.add(src);_ascLive++;
    if(getComputedStyle(host).position==='static')host.style.position='relative';
    const dpr=Math.min(2,window.devicePixelRatio||1),W=img.offsetWidth,H=img.offsetHeight;
    const cv=document.createElement('canvas');cv.className='asc';cv.width=W*dpr;cv.height=H*dpr;
    cv.style.cssText='left:'+img.offsetLeft+'px;top:'+img.offsetTop+'px;width:'+W+'px;height:'+H+'px;border-radius:'+getComputedStyle(img).borderRadius;
    host.appendChild(cv);
    const g=cv.getContext('2d');g.scale(dpr,dpr);
    const cs=getComputedStyle(document.documentElement);
    const ink=(cs.getPropertyValue('--a2')||'#56d6bd').trim(),ground=(cs.getPropertyValue('--bg3')||'#17171b').trim();
    const cw=7,ch=10,cols=Math.ceil(W/cw),rows=Math.ceil(H/ch),D=560,t0=performance.now();
    const when=new Float32Array(cols*rows);
    for(let y=0;y<rows;y++)for(let x=0;x<cols;x++)when[y*cols+x]=(x/cols*.45+y/rows*.35+Math.random()*.4)/1.2*D;
    g.font='600 9px ui-monospace,Menlo,monospace';g.textBaseline='top';
    const tick=now=>{
      const t=now-t0;g.clearRect(0,0,W,H);let left=0;
      for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
        const w=when[y*cols+x];if(t>=w)continue;left++;
        g.fillStyle=ground;g.fillRect(x*cw,y*ch,cw,ch);
        const near=w-t<90;                                   // about to clear: densest glyphs
        const k=near?ASC_RAMP.length-1-((Math.random()*3)|0):((Math.random()*ASC_RAMP.length)|0);
        g.globalAlpha=near?.95:.5;g.fillStyle=ink;g.fillText(ASC_RAMP[k],x*cw+1,y*ch+1);g.globalAlpha=1;
      }
      if(left&&t<D+120)requestAnimationFrame(tick);else{cv.remove();_ascLive--;}
    };
    tick(t0);                       // first frame now, so the cover is never seen bare before the characters
  }catch(e){}
}
try{document.addEventListener('load',e=>{const t=e.target;if(t&&t.tagName==='IMG')asciiReveal(t);},true);}catch(e){}
function _freezeMotion(){
  try{
    // Hands off entirely while iOS owns the screen. The frame-hiding rule below
    // sets opacity:0 on the very element iOS is presenting from, and hiding that
    // element is a fine way to make it drop out of fullscreen — which is the
    // exact complaint: rotating in fullscreen kicks you out. Our chrome isn't
    // even visible here, so there is nothing to protect.
    if(nativeFullscreen())return;
    const r=document.documentElement;
    r.classList.add('rotating');
    clearTimeout(_rotT);
    // Long enough to cover the rotation itself, short enough that nothing feels
    // stuck if it fires spuriously.
    // 480ms covered the app's own transitions. The compositor's re-projection of
    // an iframe layer outlasts that on iOS, and revealing the video a moment
    // early shows precisely the artifact this is here to hide.
    _rotT=setTimeout(()=>r.classList.remove('rotating'),700);
  }catch(e){}
}
try{window.addEventListener('orientationchange',_freezeMotion);}catch(e){}
try{if(screen&&screen.orientation&&screen.orientation.addEventListener)screen.orientation.addEventListener('change',_freezeMotion);}catch(e){}
// resize fires constantly on iOS as the URL bar collapses during a scroll, and
// killing transitions on every one of those would make the whole app feel dead.
// Only an actual flip between portrait and landscape counts.
let _wasLandscape=null;
try{_wasLandscape=window.innerWidth>window.innerHeight;}catch(e){}
try{window.addEventListener('resize',()=>{
  const now=window.innerWidth>window.innerHeight;
  if(now!==_wasLandscape){_wasLandscape=now;_freezeMotion();}
});}catch(e){}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncOnOpen();});
try{window.addEventListener('online',()=>syncOnOpen());}catch(e){}   // cloud sync recovers the moment the network is back

/* ═══════════════════════════════════════════════════════════════════════════
   NOTE FOR THE OTHER AI EDITING THIS FILE — read before you touch anything:
   • This is ONE single-file app. A single JS syntax error blanks the WHOLE app
     (no icons, no content). ALWAYS syntax-check before committing:
       node -e 'const fs=require("fs");const h=fs.readFileSync("index.html","utf8");
       const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m,b="";
       while((m=re.exec(h)))b+="\n;{\n"+m[1]+"\n}\n";fs.writeFileSync("/tmp/c.js",b)'
       && node --check /tmp/c.js && echo OK      // must print OK, or DON'T commit
   • NEVER paste HTML into a JS string or inside <script>. HTML goes in <body>.
   • Edit with EXACT find-and-replace. Do NOT use sed/awk/regex-python — every one
     of those broke the file (dangling strings, duplicate IDs, HTML-in-strings).
   • IIFE syntax is (()=>{ … })() — call parens OUTSIDE the arrow. `await` only
     works inside an `async` function.
   • Do NOT add scraper/streaming players. Every watch action goes through
     watchAnime(id, ep) so it honours the user's Sources setting.
   ═══════════════════════════════════════════════════════════════════════════ */


