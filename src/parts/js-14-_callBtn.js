// The call sits inside the party sheet, which is right for talking THROUGH a
// show — but that panel is small on a phone, and useless when the call is the
// thing you're actually looking at. This lets it take the screen and hand it
// back, without tearing down and rejoining (which would drop you from the call).
// The host's screen is the thing you're actually watching, and it had no way to
// fill the display — the tap-to-fill hint only changes how the video is cropped.
// Uses the real Fullscreen API where it exists (desktop, Android) and falls back
// to a CSS takeover on iOS, which doesn't allow it outside a <video> element.
// Jitsi's own toolbar is buried inside the iframe, in its styling, at its size.
// Driving it through the external API means the controls live in OUR bar, match
// the app, and stay reachable when the call is a small panel beside the chat.
let _callMic=true,_callCam=false,_callShare=false;
function _callBtn(id,on){const b=document.getElementById(id);if(b)b.classList.toggle('on',!!on);}
function callToggleMic(){
  if(nativeCallOn()){
    const a=(_nat.tracks||[]).find(t=>t.getType()==='audio');
    if(a){try{_callMic?a.mute():a.unmute();}catch(e){}}
    _callMic=!_callMic;
    const b=document.getElementById('callMicBtn');
    if(b){b.innerHTML=icon(_callMic?'mic':'mic-off');b.classList.toggle('off',!_callMic);}
    return;
  }
  if(!_jitsiApi)return;
  try{_jitsiApi.executeCommand('toggleAudio');}catch(e){}
  _callMic=!_callMic;
  const b=document.getElementById('callMicBtn');
  if(b){b.innerHTML=icon(_callMic?'mic':'mic-off');b.classList.toggle('off',!_callMic);b.title=_callMic?'Mute':'Unmute';b.setAttribute('aria-label',b.title);}
}
// lib-jitsi-meet's desktop capture runs its own capability checks and its own
// wrapper, and it can refuse on browsers that CAN capture — it threw a bare
// "Error" on a phone rather than anything meaningful. So when it refuses, ask the
// browser directly with getDisplayMedia and wrap whatever we get back. If the
// platform really can't do it, THAT call is the one that fails, and its error is
// the truthful one.
// THE ORDER MATTERS. Safari only allows getDisplayMedia when it is called
// directly inside the tap that triggered it — any await beforehand spends the
// user gesture, and the call is then rejected however capable the device is.
// Trying Jitsi's own capture first (which awaits) is what made this fail on a
// phone that had already screen-shared through the embed. So: capture first,
// synchronously, then hand the stream to the call.
// Every screen-capture route any engine has ever shipped, tried in order inside
// the tap. Checking one property and giving up is how you tell someone their
// device can't do a thing they have already done — so this asks the device
// instead of asking my assumptions. Nothing here is expensive: each failure is
// immediate, and the first that works wins.
function grabDisplayStream(){
  const md=navigator.mediaDevices||{};
  const attempts=[
    // 1. The standard.
    ()=>md.getDisplayMedia&&md.getDisplayMedia({video:{frameRate:30},audio:true}),
    // 2. Standard, video only — some engines reject the audio constraint outright.
    ()=>md.getDisplayMedia&&md.getDisplayMedia({video:true}),
    // 3. Older WebKit/Gecko exposed capture through getUserMedia with a source hint.
    ()=>md.getUserMedia&&md.getUserMedia({video:{mediaSource:'screen'}}),
    ()=>md.getUserMedia&&md.getUserMedia({video:{mozMediaSource:'window',mediaSource:'window'}}),
    // 4. The pre-promise vendor form, wrapped.
    ()=>{
      const legacy=navigator.webkitGetUserMedia||navigator.mozGetUserMedia||navigator.getUserMedia;
      if(!legacy)return null;
      return new Promise((res,rej)=>legacy.call(navigator,{video:{mediaSource:'screen'}},res,rej));
    },
    // 5. Whatever the page-level API offers, if the above are all absent.
    ()=>window.getDisplayMedia&&window.getDisplayMedia({video:true}),
  ];
  const run=i=>{
    if(i>=attempts.length)return Promise.reject(Object.assign(new Error('NotSupported'),{name:'NotSupported'}));
    let p;
    try{p=attempts[i]();}catch(e){p=null;}
    if(!p)return run(i+1);
    return Promise.resolve(p).catch(e=>{
      // A refusal is the user's answer and must not be retried as a capability
      // problem — only a missing/failed API moves us down the list.
      if(/NotAllowed|Permission|Abort/i.test(String(e&&e.name)))throw e;
      try{console.warn('[WatchList] capture route',i,'failed:',e&&(e.name||e.message));}catch(_){}
      return run(i+1);
    });
  };
  return run(0);
}
async function natAddDisplayStream(stream){
  const specs=[{stream,sourceType:'screen',mediaType:'video',videoType:'desktop'}];
  if(stream.getAudioTracks&&stream.getAudioTracks().length)specs.push({stream,sourceType:'screen',mediaType:'audio'});
  let made=[];
  try{made=JitsiMeetJS.createLocalTracksFromMediaStreams(specs);}catch(e){
    made=JitsiMeetJS.createLocalTracksFromMediaStreams([specs[0]]);   // some builds reject the audio spec
  }
  made=Array.isArray(made)?made:[made];
  made.forEach(t=>{_nat.tracks.push(t);_nat.room.addTrack(t);if(t.getType()==='video')natAttach(t);});
  // Ending the share from the browser's own "Stop sharing" bar must return the
  // button to its off state, or it lies about what's happening.
  try{stream.getVideoTracks()[0].addEventListener('ended',()=>{_callShare=false;_callBtn('callShareBtn',false);renderNativeTiles();});}catch(e){}
  return true;
}
async function natStopDisplay(){
  const gone=(_nat.tracks||[]).filter(t=>t.getType()==='video'?t.getVideoType()==='desktop':t.getOriginalStream&&false);
  gone.forEach(t=>{try{_nat.room.removeTrack(t);}catch(e){}try{t.dispose();}catch(e){}});
  _nat.tracks=(_nat.tracks||[]).filter(t=>gone.indexOf(t)<0);
  renderNativeTiles();
  return false;
}
async function natToggleTrack(kind){
  const have=(_nat.tracks||[]).find(t=>t.getType()==='video'&&(kind==='desktop'?t.getVideoType()==='desktop':t.getVideoType()!=='desktop'));
  if(have){
    try{_nat.room.removeTrack(have);}catch(e){}
    try{have.dispose();}catch(e){}
    _nat.tracks=_nat.tracks.filter(t=>t!==have);
    renderNativeTiles(); return false;
  }
  const ts=await JitsiMeetJS.createLocalTracks({devices:[kind]});
  ts.forEach(t=>{_nat.tracks.push(t);_nat.room.addTrack(t);if(t.getType()==='video')natAttach(t);});
  return true;
}
function callToggleCam(){
  if(nativeCallOn()){
    natToggleTrack('video').then(on=>{_callCam=on;_callBtn('callCamBtn',on);}).catch(()=>toast('Couldn\u2019t start the camera'));
    return;
  }
  if(!_jitsiApi)return;
  try{_jitsiApi.executeCommand('toggleVideo');}catch(e){}
  _callCam=!_callCam; _callBtn('callCamBtn',_callCam);
}
// Grid vs speaker was the one Jitsi button worth keeping, so removing their
// toolbar entirely means providing it — same command, our bar.
// Flip is shared, not local. Mirroring only your own preview is the usual
// convention, but it leaves the case that actually matters unsolved: when your
// camera hands out a mirrored image, everyone else sees your text backwards and
// you have no way to correct it. Re-encoding a flipped stream would cost battery
// and bandwidth for something that is purely a display transform — so instead the
// preference travels as a participant property and every viewer flips your tile
// on their side. What you see is what they see.
let _callMirror=false;
let _mirrorOf={};                 // participant id → flipped?
function applyMirrorClasses(){
  document.querySelectorAll('#callTiles .call-tile').forEach(t=>{
    const pid=t.dataset.pid;
    t.classList.toggle('mirrored',pid==='local'?_callMirror:!!_mirrorOf[pid]);
  });
}
function callToggleMirror(){
  _callMirror=!_callMirror;
  _callBtn('callMirrorBtn',_callMirror);
  applyMirrorClasses();
  try{localStorage.setItem('call_mirror',_callMirror?'1':'0');}catch(e){}
  // Costs one tiny property broadcast — no media is re-sent.
  // Silent on purpose: the button lighting up already says it happened, and the
  // others' view just flips. Announcing it would be narrating a toggle.
  try{if(nativeCallOn())_nat.room.setLocalParticipantProperty('wlMirror',_callMirror?'1':'0');}catch(e){}
}
try{_callMirror=(localStorage.getItem('call_mirror')||'0')==='1';}catch(e){}
let _callGrid=false;
// Rebuild this call on the embed, keeping the party intact. Used when our own
// renderer can't capture the screen but the embedded one can — losing screen
// sharing is a worse outcome than losing custom tiles.
// What this environment actually exposes. Written out so a screenshot answers the
// question instead of another round of me guessing at iOS behaviour.
// window.open does nothing from a home-screen app — iOS keeps it inside the app,
// which is why the button appeared to do nothing at all. The x-safari- scheme is
// the documented way to hand a URL to Safari proper; the anchor click is the
// fallback for anywhere that scheme isn't honoured.
function openInSafari(){
  const url=location.origin+location.pathname;
  try{
    const t=setTimeout(()=>{
      try{
        const a=document.createElement('a');
        a.href=url;a.target='_blank';a.rel='noopener';
        document.body.appendChild(a);a.click();a.remove();
      }catch(e){}
      toast('If Safari didn’t open, paste the address there yourself');
    },700);
    // If this navigates, the timeout never fires because the page is gone.
    location.href='x-safari-'+url;
    void t;
  }catch(e){toast('Open Safari and go to the same address');}
}
function captureFacts(){
  const md=navigator.mediaDevices||{};
  const standalone=(window.matchMedia&&matchMedia('(display-mode: standalone)').matches)||navigator.standalone===true;
  return {
    getDisplayMedia:!!md.getDisplayMedia,
    getUserMedia:!!md.getUserMedia,
    standalone:!!standalone,
    native:(typeof IS_NATIVE!=='undefined'&&IS_NATIVE),
    ua:(navigator.userAgent||'').slice(0,90),
  };
}
// When no route can capture, streaming pixels is off the table — but watching
// together is not. The party can start the same episode on everyone's own device
// at the same moment, which is what the 3·2·1 countdown was built for. It is
// better than a shared screen anyway: full quality, no upload, no battery drain.
function offerSyncWatch(){
  const box=document.getElementById('callPeople'); if(!box)return;
  document.querySelectorAll('.call-fallback').forEach(el=>el.remove());
  const f=captureFacts();
  const bar=document.createElement('div');
  bar.className='call-fallback';
  bar.innerHTML=`<span><b>This device won’t hand over its screen.</b> You can still watch together — everyone opens the same episode at the same moment, in full quality.</span>
    ${partyIsHost?`<button class="src-chip on" onclick="document.querySelectorAll('.call-fallback').forEach(e=>e.remove());closeAll();setTimeout(()=>openSheet('partySheet'),200);">Pick what to watch</button>
    <button class="src-chip" onclick="partyResync();this.closest('.call-fallback').remove();">Count us in together</button>`:''}
    ${(f.standalone&&/iPhone|iPad|iPod/i.test(navigator.userAgent||''))?`<button class="src-chip" onclick="openInSafari()">Try in Safari</button>`:''}
    <button class="src-chip" onclick="this.closest('.call-fallback').querySelector('.cf-why').style.display='block'">Why?</button>
    <button class="src-chip" onclick="this.closest('.call-fallback').remove()">Dismiss</button>
    <div class="cf-why" style="display:none;flex:1 0 100%;margin-top:6px;font:calc(11px*var(--tx,1))/1.5 ui-monospace,Menlo,monospace;color:var(--t3);word-break:break-all">
      tried: getDisplayMedia, getUserMedia(mediaSource), legacy vendor capture — none available<br>${escH(f.ua)}
    </div>`;
  box.parentNode.insertBefore(bar,box.nextSibling);
}
function offerEmbedForSharing(why){
  const box=document.getElementById('callPeople');
  toast(why);
  if(!box)return;
  document.querySelectorAll('.call-fallback').forEach(el=>el.remove());
  const f=captureFacts();
  const bar=document.createElement('div');
  bar.className='call-fallback';
  // On a device with no capture API, the embedded call is no better — it runs in
  // the same engine. Offering it would be theatre. The routes that genuinely
  // capture an iPhone screen are the installed app's broadcast, or a computer.
  const canEmbedHelp=f.getDisplayMedia;
  // A standalone (home-screen) app and a Safari tab are not the same environment
  // on iOS, and WebKit withholds capabilities from the former that it grants the
  // latter. Worth saying, because from the outside they look identical — same
  // site, same icon — and it is the difference nobody thinks to test.
  const iosish=/iPhone|iPad|iPod/i.test(navigator.userAgent||'');
  const hint=f.getDisplayMedia?''
    :(iosish&&f.standalone
      ?' — this is the home-screen app, which iOS gives no screen recording. Try opening the same site in <b>Safari</b> instead; if that fails too, the WatchList app’s <b>Broadcast your screen</b> is the way on iPhone.'
      :' — this browser gives web apps no way to record the screen. On iPhone use the WatchList app’s <b>Broadcast your screen</b>; a computer can share directly.');
  bar.innerHTML=`<span><b>${escH(why)}</b>${hint}</span>
    ${(!f.getDisplayMedia&&iosish&&f.standalone)?`<button class="src-chip on" onclick="openInSafari()">Open in Safari</button>`:''}
    ${canEmbedHelp?`<button class="src-chip on" onclick="switchToEmbedCall()">Use the call that can share</button>`:''}
    <button class="src-chip" onclick="this.closest('.call-fallback').querySelector('.cf-why').style.display='block'">Why?</button>
    <button class="src-chip" onclick="this.closest('.call-fallback').remove()">Dismiss</button>
    <div class="cf-why" style="display:none;flex:1 0 100%;margin-top:6px;font:calc(11px*var(--tx,1))/1.5 ui-monospace,Menlo,monospace;color:var(--t3);word-break:break-all">
      getDisplayMedia: ${f.getDisplayMedia} · installed app: ${f.standalone} · native: ${f.native}<br>${escH(f.ua)}
    </div>`;
  box.parentNode.insertBefore(bar,box.nextSibling);
}
function switchToEmbedCall(){
  document.querySelectorAll('.call-fallback').forEach(el=>el.remove());
  try{closeNativeCall();}catch(e){}
  _natTried=true;                     // this call stays on the embed
  toast('Reconnecting on the classic call…');
  setTimeout(()=>{try{openEmbedCall();}catch(e){}},250);
}
// Raise hand. In a watch party the point isn't etiquette, it's not talking over
// the thing everyone is watching — a hand says "pause, I have something" without
// putting your voice into the room to say it.
let _handUp=false,_jitsiMyId='';
function callToggleHand(){
  // There are two calls behind this toolbar — Jitsi and the native one — and
  // this only ever asked about Jitsi. In the native call it told you to join a
  // call you were already in, which is how a working feature reads as broken.
  if(!_jitsiApi&&nativeCallOn()){
    _handUp=!_handUp;
    const b=document.getElementById('callHandBtn'); if(b)b.classList.toggle('on',_handUp);
    // A reaction flies past and is gone, which is the wrong shape for "pause, I
    // have something". The room holds the hand up until it comes down, so it
    // shows on your chip for everyone until you lower it.
    try{wsSend({t:'hand',on:_handUp});}catch(e){}
    toast(_handUp?'Hand raised':'Hand lowered');
    return;
  }
  if(!_jitsiApi){toast('Join the call first');return;}
  _handUp=!_handUp;
  try{_jitsiApi.executeCommand('toggleRaiseHand');}catch(e){}
  try{wsSend({t:'hand',on:_handUp});}catch(e){}   // and on the party's own chips
  const b=document.getElementById('callHandBtn'); if(b)b.classList.toggle('on',_handUp);
  toast(_handUp?'Hand raised':'Hand lowered');
}
// Background blur. Jitsi owns the picker because it owns the video pipeline;
// doing it ourselves would mean running a segmentation model on every frame in
// the main thread, which is a lot of battery to spend on hiding a room.
// The call and the party keep separate id spaces — Jitsi hands out its own, and
// the party keys members by uid — so there is no id to join on. The display name
// is the one thing both sides carry, and it is what everyone in the room is
// looking at anyway.
function talkingNow(name){
  try{
    if(!name||!_callSpeaker)return false;
    const who=_callNames&&_callNames[_callSpeaker];
    if(!who)return false;
    return String(who).trim().toLowerCase()===String(name).trim().toLowerCase();
  }catch(e){return false;}
}
function callToggleBlur(){
  // Blur belongs to whoever owns the video pipeline, and in the native call that
  // is us — we do not run a segmentation model per frame. Say which call has it
  // rather than claiming they are not in one.
  if(!_jitsiApi&&nativeCallOn()){toast('Background blur is only in the reliable call');return;}
  if(!_jitsiApi){toast('Join the call first');return;}
  try{_jitsiApi.executeCommand('toggleVirtualBackgroundDialog');}
  catch(e){toast('This call server doesn\u2019t offer background blur');}
}
function callToggleGrid(){
  if(nativeCallOn()){_callGrid=!_callGrid;_callBtn('callGridBtn',_callGrid);renderNativeTiles();return;}
  if(!_jitsiApi)return;
  try{_jitsiApi.executeCommand('toggleTileView');}catch(e){}
  _callGrid=!_callGrid; _callBtn('callGridBtn',_callGrid);
}
// iOS Safari has no getDisplayMedia at all — a web page on an iPhone simply
// cannot capture the screen. Failing with "blocked" implied the user had denied
// something they were never asked. Say what's true, and point at the one thing
// that does work there: the official app's native broadcast.
function canShareScreen(){
  try{return !!(navigator.mediaDevices&&navigator.mediaDevices.getDisplayMedia);}catch(e){return false;}
}
// Deliberately NOT pre-disabled. Support here is genuinely inconsistent — it
// varies by iOS version, by browser, and between a tab and an installed app —
// and refusing to try means someone whose device CAN do it never finds out.
// So: always attempt, and report what actually came back.
function syncShareBtn(){
  const b=document.getElementById('callShareBtn'); if(!b)return;
  b.classList.remove('unavailable');
  b.title='Share your screen';
  b.setAttribute('aria-label',b.title);
}
function shareFailMsg(e){
  const n=String((e&&(e.name||e.message))||'');
  if(/NotAllowed|Permission/i.test(n))return 'Screen sharing was declined';
  if(/NotFound|NotReadable|Abort/i.test(n))return 'Couldn’t capture the screen — try again';
  // getDisplayMedia missing entirely → the browser has no such capability.
  if(/undefined is not a function|not a function|NotSupported|TypeError/i.test(n))
    return (typeof IS_NATIVE!=='undefined'&&IS_NATIVE)?'This app can’t capture the screen — use Broadcast your screen':'This browser can’t share a screen';
  if(/NotSupported/i.test(n))return (typeof IS_NATIVE!=='undefined'&&IS_NATIVE)?'This app can’t capture the screen — use Broadcast your screen':'This browser can’t share a screen';
  const detail=String((e&&e.message)||'').slice(0,40);
  return 'Screen sharing didn’t start'+(detail&&detail!=='Error'?' — '+detail:'');
}
function callToggleShare(){
  if(nativeCallOn()){
    if(_callShare){natStopDisplay().then(()=>{_callShare=false;_callBtn('callShareBtn',false);});return;}
    // No pre-check. Ask the device, in the tap, and believe what it answers.
    grabDisplayStream()
      .then(stream=>natAddDisplayStream(stream))
      .then(()=>{_callShare=true;_callBtn('callShareBtn',true);})
      .catch(e=>{
        try{console.error('[WatchList] screen share failed',e);}catch(_){}
        // The embedded call CAN share screen and audio on this phone — that was
        // working before our own renderer existed. So a capture failure here is
        // never the end of the road: offer the call that is known to manage it,
        // rather than reporting defeat on a device that has already done it.
        if(/NotSupported/i.test(String(e&&e.name))) offerSyncWatch();
        else offerEmbedForSharing(shareFailMsg(e));
      });
    return;
  }
  if(!_jitsiApi)return;
  try{_jitsiApi.executeCommand('toggleShareScreen');}catch(e){}
  _callShare=!_callShare; _callBtn('callShareBtn',_callShare);
}
// "Live · voice & screen" said nothing you couldn't already see. Who is actually
// in the call, and who is talking right now, is the part you can't.
let _callNames={},_callSpeaker='';
function renderCallStatus(){
  const el=document.getElementById('callStatus');
  const n=Object.keys(_callNames).length+1;                 // +1 = you
  const who=_callSpeaker&&_callNames[_callSpeaker];
  if(el)el.innerHTML=who?`<b>${escH(who)}</b> is talking`:`${n} in the call`;
  // The video tiles live in a cross-origin frame, so they can't be styled from
  // here — no border, no tint, nothing. This is the part we DO own: one chip per
  // person in their own colour, lit while they're the one speaking. The colour is
  // derived from the name, so it's the same for everyone in the room.
  const strip=document.getElementById('callPeople'); if(!strip)return;
  const me={id:'__me',name:(partyName()||'You')};
  const all=[me].concat(Object.keys(_callNames).map(id=>({id,name:_callNames[id]})));
  strip.innerHTML=all.map(p=>{
    const c=friendColor(p.name||p.id), live=(_callSpeaker&&_callSpeaker===p.id);
    return `<span class="call-person${live?' talking':''}" style="--who:${c}">
      <span class="call-person-dot"></span>${escH(p.name||'Someone')}</span>`;
  }).join('');
}
function toggleShareFull(){
  const stage=document.querySelector('#shareView .sh-stage')||document.getElementById('shareView');
  const btn=document.getElementById('shFsBtn');
  const set=on=>{if(btn)btn.innerHTML=icon(on?'minimize':'maximize');};
  const fsEl=document.fullscreenElement||document.webkitFullscreenElement;
  if(fsEl){ (document.exitFullscreen||document.webkitExitFullscreen||function(){}).call(document); set(false); return; }
  const req=stage.requestFullscreen||stage.webkitRequestFullscreen;
  if(req){ try{ req.call(stage); set(true); return; }catch(e){} }
  // iOS Safari: no element fullscreen — take the viewport instead.
  const v=document.getElementById('shareVideo');
  if(v&&v.webkitEnterFullscreen){ try{ v.webkitEnterFullscreen(); return; }catch(e){} }
  const on=document.getElementById('shareView').classList.toggle('sh-max');
  set(on);
}
try{document.addEventListener('fullscreenchange',()=>{const b=document.getElementById('shFsBtn');if(b)b.innerHTML=icon(document.fullscreenElement?'minimize':'maximize');});}catch(e){}
function toggleCallFull(){
  const mount=document.getElementById('partyCallMount'); if(!mount)return;
  const on=mount.classList.toggle('full');
  const b=document.getElementById('callFsBtn');
  if(b){b.innerHTML=icon(on?'minimize':'maximize');b.setAttribute('aria-label',on?'Exit full screen':'Full screen');b.title=b.getAttribute('aria-label');}
  try{document.body.classList.toggle('call-full',on);}catch(e){}
  try{if(_jitsiApi&&_jitsiApi.resize)_jitsiApi.resize();}catch(e){}   // nudge Jitsi to re-lay out
}
function leaveJitsi(){
  const mount=document.getElementById('partyCallMount');
  if(mount){mount.style.display='none';mount.classList.remove('full');}
  try{document.body.classList.remove('call-full');}catch(e){}
  try{closeNativeCall();}catch(e){}
  if(_jitsiApi){try{_jitsiApi.dispose();}catch(e){}_jitsiApi=null;}
  const frame=document.getElementById('jitsiFrame');if(frame)frame.innerHTML='';
  try{if(document.getElementById('partySheet').classList.contains('on'))renderParty();}catch(e){}   // restore normal chat position
}
function renderParty(){ try{ renderPartyInner(); }catch(e){
  try{console.error('renderParty',e);}catch(_){}
  const box=document.getElementById('partyBody');
  if(box)box.innerHTML=`<div class="pt-now pt-now-empty"><div class="pt-now-b">
    <div class="pt-now-k">Party</div>
    <div class="pt-now-t">This panel hit a snag</div>
    <div class="pt-now-s">You're still connected. Reopen it, or leave below.</div></div></div>
    <button class="src-opt" style="margin-top:12px" onclick="partyEnd()"  /* direct on purpose: the panel has already failed, do not make leaving depend on more of it */><div class="src-name" style="color:var(--t2)">${partyIsHost?'End the party':'Leave the party'}</div></button>`;
}}
function renderPartyInner(){
  const box=document.getElementById('partyBody');if(!box)return;
  if(!partyActive()){
    const nm=partyName();
    // Two things you can do, and ONE fact both of them need.
    //
    // The name field used to live inside the "Start a party" panel, and partyJoin()
    // read it anyway. So on a device that had never set a name -- which is every
    // device somebody has just been sent a code on -- typing the code and pressing
    // Join answered "Enter a name first", with the only name box sitting in the
    // other panel under a heading about starting. The code was right, the party was
    // up, and there was no way to get in that the screen admitted to. Asking once,
    // above both, is the fix and there is no second place to look.
    //
    // The panels went with it. They were two cards of different weight for two
    // choices of equal standing, one of them washed in 10% accent, separated by an
    // OR rule -- decoration doing the work that order and one accented button
    // should do. Start is the accented thing because it is the action; joining sits
    // under it with its own field, and nothing is tinted to say so.
    box.innerHTML=`
      <label class="pt-field">
        <span class="pt-field-h">Your name</span>
        <input class="pt-name" id="ptName" placeholder="What should everyone call you?" value="${nm?nm.replace(/"/g,'&quot;'):''}" maxlength="24" autocomplete="off" spellcheck="false">
      </label>
      <p class="pt-start-p">${IS_NATIVE
        ?'Broadcast your screen so everyone sees exactly what you see, and talk it through as it plays.'
        :'You share your screen, everyone watches in sync, and the chat runs alongside it.'}</p>
      <button class="pt-go" onclick="partyCreate()">${icon('play')} Start a party</button>
      <div class="pt-or"><span>or join one</span></div>
      <div class="pt-join-row">
        <input class="pt-joincode${partyJoinErr?' bad':''}" id="ptJoin" placeholder="Party code" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" inputmode="text"
               value="${partyJoinErr?escH(partyTriedCode):''}"
               onkeydown="if(event.key==='Enter')partyJoin()"
               oninput="this.value=this.value.toUpperCase();if(this.classList.contains('bad')){this.classList.remove('bad');const w=document.getElementById('ptJoinErr');if(w)w.remove();}">
        <button class="pt-joinbtn" onclick="partyJoin()">Join</button>
      </div>
      ${partyJoinErr?`<p class="pt-joinerr" id="ptJoinErr">${escH(partyJoinErr)}</p>`:''}`;
    return;
  }
  // The fallback only covered partyRoom being missing entirely. A room that
  // ARRIVES without one of these — a trimmed state, an older worker, a resync
  // that crossed with a member leaving — threw on .map and left the panel dead
  // for the rest of the party, with nothing on screen explaining why. Every list
  // the render walks is guaranteed to be a list here.
  const r=partyRoom||{};
  if(!Array.isArray(r.members))r.members=[];
  if(!Array.isArray(r.chat))r.chat=[];
  if(!Array.isArray(r.queue))r.queue=[];
  if(!Array.isArray(r.reacts))r.reacts=[];
  if(!r.voice)r.voice=[];
  const meUid=partyUid();
  const mAct=m=>(partyIsHost&&m.uid!==meUid&&m.uid!==r.host)?`<button class="pt-mact" onclick="partyMakeHost('${safeId(m.uid)}',this.dataset.n)" data-n="${escH(m.name)}" aria-label="Make host" title="Make host">${icon('star')}</button><button class="pt-mact pt-mact-x" onclick="partyKick('${safeId(m.uid)}',this.dataset.n)" data-n="${escH(m.name)}" aria-label="Remove" title="Remove">${icon('x')}</button>`:'';
  const vset=new Set(r.voice||[]);
  const members=r.members.map(m=>`<span class="pt-chip${m.uid===r.host?' host':''}${m.wait?' waiting':''}${m.ready?' ready':''}"><span class="dot"></span><span class="pt-chip-n">${schEsc(m.name)}</span>${m.wait?`<span class="pt-flag wait" title="Needs a moment">${icon('clock')}</span>`:m.ready?`<span class="pt-flag ok" title="Ready">${icon('check')}</span>`:''}${m.hand?`<span class="pt-flag hand" title="${schEsc(m.name)} has a hand up">${icon('hand')}</span>`:''}${talkingNow(m.name)?`<span class="pt-flag talk" title="${schEsc(m.name)} is talking">${icon('speech')}</span>`:''}${m.uid===r.host?`<span class="pt-host">${icon('star')}</span>`:''}${vset.has(m.uid)?`<span class="pt-vmic" title="In voice chat">${icon('mic')}</span>`:''}${mAct(m)}</span>`).join('');
  const voiceUI=`<div class="pt-voice">
    <button class="pt-voicebtn${voiceOn?' on':''}" onclick="toggleVoice()">${icon(voiceOn?'x':'video')}<span>${voiceOn?'Leave the call':'Join the call'}</span>${vset.size?`<span class="pt-voice-n">${vset.size}</span>`:''}</button>
    ${voiceOn?`<button class="pt-mutebtn${voiceMuted?' muted':''}" onclick="toggleMute()">${icon(voiceMuted?'mic-off':'mic')}<span>${voiceMuted?'Muted':'Mute'}</span></button><button class="pt-mutebtn${camOn?'':' muted'}" onclick="toggleCam()">${icon(camOn?'video':'video-off')}<span>${camOn?'Camera':'Camera off'}</span></button>`:''}
  </div>`;
  // Reliable cross-network A/V (Jitsi): the recommended path — talk + share your
  // screen with audio, connects anywhere. The custom voice above is the P2P fallback.
  const sharing=!!r.sharing, iShare=r.sharing===meUid;
  const jitsiBtn=`<button class="pt-jitsi${_jitsiApi?' on':''}" onclick="openJitsi()">${icon('users')}<span>${_jitsiApi?'Back to voice &amp; screen':'Voice &amp; screen share'}</span><span class="pt-jitsi-tag">${_jitsiApi?'live':'works anywhere'}</span></button>`;
  const now=r.title?`<div class="pt-now">${r.img?`<img src="${safeImg(r.img)}" alt="">`:`<div class="pt-now-ph">${((r.title||'?')[0]||'?').toUpperCase()}</div>`}
    <div class="pt-now-b"><div class="pt-now-k">${sharing?'On screen now':'Up now'}</div>
    <div class="pt-now-t">${schEsc(r.title)}</div>
    <div class="pt-now-s">${r.ep?`Episode ${r.ep}`:'Ready'} · ${r.members.length} watching</div></div>
    ${sharing?`<span class="pt-live">live</span>`:''}</div>`:'';
  // An empty top is the worst version of this screen: it opens on nothing and
  // reads as a party that has not started. When no show is picked the hero says
  // so and points at the picker, which is directly below.
  const hero=r.title?now:`<div class="pt-now pt-now-empty">
      <div class="pt-now-ph">${icon('play')}</div>
      <div class="pt-now-b"><div class="pt-now-k">Nothing playing yet</div>
      <div class="pt-now-t">${partyIsHost?'Pick something below':'Waiting for the host'}</div>
      <div class="pt-now-s">${r.members.length} ${r.members.length===1?'person':'people'} here</div></div></div>`;
  let shareCtl='',shareHint='';
  let hostCtl='';
  // Shared "Up next" queue — visible to everyone; the host can remove items and pull the head.
  const qlist=r.queue||[];
  const qActs=(q,i)=>{
    const votes=(q.votes||[]).length, mine=(q.votes||[]).includes(meUid);
    const vote=`<button class="pt-qvote${mine?' on':''}" onclick="partyQueueVote('${safeId(q.id)}')" aria-label="Vote for this">${mine?icon('heart','fill'):icon('heart')}${votes?`<span>${votes}</span>`:''}</button>`;
    const move=partyIsHost?`<button class="pt-qmove" onclick="partyQueueMove('${safeId(q.id)}','up')" aria-label="Move up"${i===0?' disabled':''}>${icon('chevron-up')}</button><button class="pt-qmove" onclick="partyQueueMove('${safeId(q.id)}','down')" aria-label="Move down"${i===qlist.length-1?' disabled':''}>${icon('chevron-down')}</button>`:'';
    const rm=partyIsHost?`<button class="pt-qx" onclick="partyQueueRemoveAt(${i})" aria-label="Remove from queue">${icon('x')}</button>`:'';
    const jump=(partyIsHost&&i>0)?`<button class="pt-qx" onclick="partyQueuePlayAt(${i})" aria-label="Play this next" title="Play this now">${icon('play')}</button>`:'';
    return `<div class="pt-qacts">${vote}${move}${jump}${rm}</div>`;
  };
  const queueBlock=qlist.length?`<div class="dt-label" style="margin-top:12px">Up next · ${qlist.length}${partyIsHost?'':' · vote for what’s next'}</div>
    <div class="pt-picklist">${qlist.map((q,i)=>`<div class="pt-pick pt-qitem">
      ${q.img?`<img src="${safeImg(q.img)}" alt="">`:`<div class="ph">${((q.title||'?')[0]||'?').toUpperCase()}</div>`}
      <div class="pt-pick-info"><div class="pt-pick-t">${schEsc(q.title)}</div><div class="pt-pick-s">${q.ep?`Ep ${q.ep} · `:''}${schEsc(q.by||'?')}</div></div>
      ${qActs(q,i)}</div>`).join('')}</div>`:'';
  if(iShare){
    // Real WebRTC connection count, not just who's in the room — a viewer can be present
    // but still negotiating (or blocked by their network), and the host should see that.
    const viewers=Math.max(0,r.members.length-1), conn=partyConnectedCount();
    const status=viewers===0?'Waiting for friends to join…'
      :conn>=viewers?`Friends are watching your screen — perfectly in sync. ${conn} connected.`
      :`${conn} of ${viewers} connected — the rest are still linking up…`;
    hostCtl=`<button class="pt-share live" onclick="stopShare()">${icon('x')} Stop screen share</button>
      <div class="pt-hint">${status}</div>`;
  }else if(partyIsHost){
    // Watching first (most likely pick), then the rest; a scannable vertical list.
    const watchable=anime.filter(a=>kindOf(a)==='watch'&&a.aniId)
      .sort((x,y)=>(y.status==='watching')-(x.status==='watching')||(y.upd||0)-(x.upd||0));
    const row=a=>{const cov=titleBg(a)||a.img,ep=Math.min((a.ep||0)+1,a.epTotal||((a.ep||0)+1)),on=r.animeId===a.id;
      return `<button class="pt-pick${on?' on':''}" onclick="partyPick('${a.id}')">
        ${cov?`<img src="${escH(cov)}" alt="">`:`<div class="ph">${escH(((a.title||'?')[0]||'?').toUpperCase())}</div>`}
        <div class="pt-pick-info"><div class="pt-pick-t">${schEsc(a.title)}</div><div class="pt-pick-s">Episode ${ep}${a.epTotal?` · ${a.epTotal} eps`:''}</div></div>
        <span class="pt-pick-q" onclick="event.stopPropagation();partyQueueAdd('${a.id}')">+ Queue</span>
        <span class="pt-pick-go">${icon('play')}</span></button>`;};
    const picker=watchable.length
      ?`<div class="dt-label" style="margin-top:12px">Pick what to watch</div><div class="pt-picklist">${watchable.map(row).join('')}</div>`
      :`<p class="ai-desc" style="margin-top:12px">Add some anime to your watch list to pick from here.</p>`;
    if(IS_NATIVE){
      // One host broadcasts their iPhone screen; everyone in the party watches it live.
      hostCtl=picker; shareCtl=`<button class="pt-share" onclick="nativeBroadcast()">${icon('users')} Broadcast your screen</button><div class="pt-hint">Streams your iPhone screen to everyone in this party. No computer needed.</div>`;
    }else{
      hostCtl=picker;
    }
  }else if(sharing){
    hostCtl='';
  }else{
    hostCtl=`<p class="ai-desc" style="text-align:center">${r.title?'Waiting for the host to start…':'Waiting for the host to pick something…'}<br><span style="opacity:.7;font-size:calc(12px*var(--tx,1))">You’re watching along — the host picks and controls playback. To host, start a party from a computer or the WatchList app.</span></p>`;
  }
  if(!partyIsHost){   // viewers can't pick, but they can suggest — tap to add to the queue
    const mine=anime.filter(a=>kindOf(a)==='watch'&&a.aniId)
      .sort((x,y)=>(y.status==='watching')-(x.status==='watching')||(y.upd||0)-(x.upd||0));
    if(mine.length)hostCtl+=`<div class="dt-label" style="margin-top:12px">Add to the queue</div><div class="pt-picklist">${mine.map(a=>{const cov=titleBg(a)||a.img,ep=Math.min((a.ep||0)+1,a.epTotal||((a.ep||0)+1));
      return `<button class="pt-pick" onclick="partyQueueAdd('${a.id}')">
        ${cov?`<img src="${escH(cov)}" alt="">`:`<div class="ph">${escH(((a.title||'?')[0]||'?').toUpperCase())}</div>`}
        <div class="pt-pick-info"><div class="pt-pick-t">${schEsc(a.title)}</div><div class="pt-pick-s">Episode ${ep}${a.epTotal?` · ${a.epTotal} eps`:''}</div></div>
        <span class="pt-pick-q">+ Queue</span></button>`;}).join('')}</div>`;
  }
  const chat=r.chat.map(m=>m.sys?`<div class="pt-sys">${schEsc(m.msg)}</div>`:`<div class="pt-msg${m.uid===meUid?' me':''}"><span class="who">${schEsc(m.name)}</span>${schEsc(m.msg)}<span class="pt-time">${partyTime(m.t)}</span></div>`).join('');
  const _friends=friendsList();
  const inviteBlock=_friends.length?`<div class="dt-label" style="margin-top:12px">${icon('users')} Invite friends</div><div class="pt-invite">${_friends.map(f=>`<button class="pt-invite-btn" onclick="partyInviteFriend('${escH(f.code)}')"><span class="fr-dot" style="background:${friendColor(f.code)}"></span>${escH(f.name)}</button>`).join('')}</div>`:'';
  const _reactbar=`<div class="pt-reactbar">${PARTY_EMOJI.map(e=>`<button class="pt-react" onclick="partyReact('${e}')">${e}</button>`).join('')}</div>`;
  const _chatBlock=_reactbar+`<div class="pt-chat" id="ptChat">${chat||'<div class="pt-sys">Say hi</div>'}</div><div class="pt-typing" id="ptTyping" style="display:none"></div><div class="pt-chatbar"><input id="ptMsg" placeholder="Message…" maxlength="300" oninput="partyTypingPing()" onkeydown="if(event.key==='Enter')partySend()"><button class="pt-send" onclick="partySend()">${icon('send')}</button></div>`;
  // ARE WE ALL HERE YET.
  // The room cannot see anyone's player, so "ready" is the one thing only each
  // person can answer. Without it the host counts down into silence and finds out
  // afterwards that two people were still loading.
  const _me=(r.members||[]).find(m=>m.uid===partyUid())||{};
  const _n=(r.members||[]).length, _rdy=(r.members||[]).filter(m=>m.ready).length;
  const _wait=(r.members||[]).filter(m=>m.wait);
  const readyBar=`<div class="pt-ready">
      <button class="pt-ready-me${_me.ready?' on':''}" onclick="partyReady(${_me.ready?'false':'true'})">
        ${icon(_me.ready?'check':'clock')} ${_me.ready?'You are ready':'I am ready'}
      </button>
      <span class="pt-ready-n">${_rdy} of ${_n} ready${_wait.length?` \u00b7 ${schEsc(_wait.map(m=>m.name).join(', '))} needs a moment`:''}</span>
    </div>`
    // The switch for following the host. setPartyFollow() has existed the whole time
    // with nothing able to reach it, so the setting it writes could never be changed:
    // partyFollow() answered true for everybody, for good. Shown only to people who
    // can follow somebody -- a host follows nobody.
    +(partyIsHost?'':`<label class="pt-follow"><input type="checkbox" ${partyFollow()?'checked':''}
        onchange="setPartyFollow(this.checked)"><span>Follow the host \u2014 jump when they change episode</span></label>`);
  // ONE WAY TO TALK, AND IT IS THE ONE THAT WORKS.
  //
  // These were three full-width buttons of equal weight, stacked: "Share your
  // screen" (peer-to-peer), "Voice & screen share" (Jitsi) and "Join voice chat"
  // (peer-to-peer again). The comment above jitsiBtn has always called Jitsi "the
  // recommended path" and the custom voice "the P2P fallback", and the screen gave
  // no sign of it -- the recommended one sat in the middle, looking like the second
  // of three equal choices, while a fallback came first.
  //
  // Same three capabilities, said in the right order: the one that connects
  // anywhere, then the two that are there for when it does not. And the picker is
  // out in front of all of them, because choosing what to watch is what a party is
  // for; it used to be printed underneath the screen-share button.
  // THE SCREEN, ONE PERSON AT A TIME. Anyone can share; a second person who asks
  // joins a line, and the next in line is told when it is their turn.
  const _sq=(r.shareQueue||[]),_nm=u=>{const m=(r.members||[]).find(x=>x.uid===u);return m?m.name:'Someone';};
  const _myPos=_sq.indexOf(meUid),_myTurn=!sharing&&_sq[0]===meUid;
  let screenUI='';
  if(IS_NATIVE&&partyIsHost){screenUI=shareCtl;}
  else if(iShare){screenUI='';}   // the host-of-the-moment panel above already has Stop
  else{
    const who=sharing?_nm(r.sharing):'';
    const watch=sharing?`<button class="pt-play" onclick="reopenShareView()">${icon('play')} Watch ${schEsc(who)}’s screen</button>`:'';
    let act='';
    if(!canScreenShare()){act=`<div class="pt-hint">${sharing?'':'Phones can watch a shared screen but not share one. '}Sharing needs a computer.</div>`;}
    else if(_myTurn)act=`<button class="pt-play" onclick="startShare()">${icon('users')} Your turn. Share your screen</button>`;
    else if(_myPos>=0)act=`<button class="pt-share" onclick="shareLeaveLine()">${icon('x')} Leave the line</button><div class="pt-hint">You are ${_myPos===0?'next':'number '+(_myPos+1)+' in line'}.</div>`;
    else if(sharing||_sq.length)act=`<button class="pt-share" onclick="startShare()">${icon('users')} Get in line to share</button>`;
    else act=`<button class="pt-share" onclick="startShare()">${icon('users')} Share your screen</button><div class="pt-hint">Everyone watches your screen. On a Mac, share a <b>Chrome tab</b> and tick “Also share tab audio” to include sound.</div>`;
    const line=_sq.length?`<div class="pt-sline">${_sq.map((u,i)=>`<span class="pt-sl"><b>${i+1}</b> ${schEsc(_nm(u))}${partyIsHost?`<button onclick="shareSkip('${safeId(u)}')" aria-label="Take ${escH(_nm(u))} out of the line">${icon('x')}</button>`:''}</span>`).join('')}</div>`:'';
    screenUI=watch+act+line;
  }
  const avBlock=`<div class="dt-label" style="margin-top:16px">Call</div>
    <div class="pt-av-alt">${voiceUI}</div>
    <div class="dt-label" style="margin-top:16px">Screen</div>
    <div class="pt-av-alt">${screenUI}</div>`;
  const _controls=`${queueBlock}${hostCtl}${avBlock}${inviteBlock}`;
  // In a call: float the chat right under the call panel (no scrolling past the queue).
  // Otherwise: normal order with controls first, chat at the bottom.
  // The room code was the first thing in the panel and the thing being watched
  // was the fourth. A watch party is not an administrative record — the show is
  // the subject, and the code is plumbing you need once, at the start. So: what
  // is on, who is here, then the controls, and the code down with the actions.
  // THE CODE COMES FIRST WHILE THERE IS NOBODY TO TALK TO.
  //
  // Order was hero, ready, members, controls, chat, invite, leave -- so the moment
  // you started a party, the one thing you needed was at the bottom of a long
  // scroll, underneath a chat with nobody in it and a row of controls for things
  // you cannot do alone. A party of one has exactly one job.
  //
  // Once somebody else is here it goes back where it was, because then the screen
  // is about watching rather than about getting in.
  const _alone=(r.members||[]).length<=1;
  const inviteBlk=`<div class="pt-invite">
      <div class="pt-invite-k">Invite</div>
          <div class="pt-code"><div class="pt-code-val">${schEsc(r.code||partyCode)}</div><button class="pt-code-cta" onclick="sharePartyLink()" aria-label="Share invite link">${icon('send')}</button><button class="pt-code-cta" onclick="partyCopyCode()" aria-label="Copy code">${icon('copy')}</button></div>
    </div>`;
  box.innerHTML=`
    ${hero}
    ${_alone?`<p class="pt-alone">Nobody else is here yet. Send them this code and they are in.</p>`+inviteBlk:''}
    ${readyBar}
    <div class="pt-members">${members}</div>
    ${_jitsiApi?_chatBlock+_controls:_controls+_chatBlock}
    ${_alone?'':inviteBlk}
    <button class="src-opt pt-leave${partyIsHost?' host':''}" style="margin-top:12px" onclick="partyLeaveOrEnd()"><div class="src-name">${partyIsHost?'End the party':'Leave the party'}</div></button>`;
  const cc=document.getElementById('ptChat');if(cc)cc.scrollTop=cc.scrollHeight;
  _chatUnread=0;_lastChatLen=((partyRoom&&partyRoom.chat)||[]).length;updatePartyPill();   // viewing the sheet clears the unread badge
  renderTyping();
}

function doImport(){
  const have=new Set();anime.forEach(a=>dupeKeys(a).forEach(k=>have.add(k)));
  const toAdd=[];
  for(const x of importItems){
    if(!x.selected)continue;
    const keys=dupeKeys({title:x.title,kind:x.kind||viewKind});   // paste has no ids → match on normalized title
    if(keys.some(k=>have.has(k)))continue;
    keys.forEach(k=>have.add(k));toAdd.push(x);
  }
  toAdd.forEach(item=>anime.unshift({id:uid(),title:item.title,status:item.status,kind:item.kind||viewKind,ep:item.ep||0,rating:item.rating||0,fav:false,eps:'',epTotal:0,time:'',genre:'',order:[],notes:'',img:'',upd:Date.now()}));
  dedupeAnime();save();closeAll();render();
  const dupes=importItems.filter(x=>x.selected).length-toAdd.length;
  toast(`Added ${toAdd.length}${dupes?` · ${dupes} already had`:''}`);
  setTimeout(fetchCovers,500);
}
// ─── SCRAPE SOURCE ADAPTER ──────────────────────────────────────────────────
// Normalizes a scraped catalogue row into a library item. The scrape is a
// DISCOVERY source only — it supplies a title and nothing we trust. Everything
// that matters (real genres, art, episode counts, aniId, and therefore the
// streaming links behind routeFree) comes from AniList via
// fetchCovers, exactly like every other add path.
//
// The row's watch URL is deliberately dropped rather than stored: §6 keeps every
// external source keyless and coming from the services themselves. Playback stays
// on routeFree — which lands on the exact official page anyway.
// Recognizes a scraped catalogue paste: a JSON object or array carrying the
// scraper's field names. Returns rows, or null so plain-text paste falls through
// to the normal line parser untouched.
function parseScrapedPaste(raw){
  if(!/^[\[{]/.test(raw))return null;
  let v; try{v=JSON.parse(raw);}catch{return null;}
  const rows=Array.isArray(v)?v:[v];
  const looksScraped=rows.some(r=>r&&typeof r==='object'&&
    ('Title' in r)&&(('Title_URL' in r)||('nvbadgenew' in r)||('nvstatbadge' in r)));
  return looksScraped?rows:null;
}
function scrapeItem(r){
  const title=String(r.Title||'').trim(); if(!title)return null;
  // "Movie" is a one-shot; series report their count via nvstatbadge ("CC 12").
  const movie=/movie/i.test(r.nvbadgenew||'');
  const cc=parseInt(String(r.nvstatbadge||'').replace(/[^0-9]/g,''),10);
  // Genres arrive as fixed-arity padded slots (nvanimegenres, ...1, ...2) — the
  // scraper pads to three, so a 5-genre title would be truncated. Collapse to a
  // variable-length list and let AniList overwrite it with the real set.
  const genres=Object.keys(r).filter(k=>/^nvanimegenres/.test(k))
    .sort().map(k=>String(r[k]||'').trim()).filter(Boolean);
  return {title, img:String(r.Image||''), epTotal:movie?1:(cc>0?cc:0),
          genre:genres.join(', ')};
}
// Adds scraped rows to the watch list. Funnels through the same dedup + enrich
// pipeline as doImport, so the adult gate (§7) and "no duplicates, ever" hold.
function importScraped(rows){
  const have=new Set();anime.forEach(a=>dupeKeys(a).forEach(k=>have.add(k)));
  const parsed=(rows||[]).map(scrapeItem).filter(Boolean);
  let added=0;
  for(const it of parsed){
    const keys=dupeKeys({title:it.title,kind:'watch'});   // no ids → normalized title
    if(keys.some(k=>have.has(k)))continue;
    keys.forEach(k=>have.add(k));
    anime.unshift({id:uid(),title:it.title,status:'plan',kind:'watch',ep:0,
      rating:0,fav:false,eps:'',epTotal:it.epTotal,time:'',genre:it.genre,
      order:[],notes:'',img:it.img,upd:Date.now()});
    added++;
  }
  dedupeAnime();save();render();
  const dupes=parsed.length-added;
  toast(`Added ${added}${dupes?` · ${dupes} already had`:''}`);
  setTimeout(fetchCovers,500);
  return added;
}
function exportList(){
  if(!anime.length){toast('Nothing to export yet');return;}
  const lines=anime.map(a=>{
    let l=a.title+' | '+a.status;
    if(a.ep)l+=` | ep ${a.ep}${a.epTotal?'/'+a.epTotal:''}`;
    if(a.rating)l+=` | ${a.rating}/10`;
    return l;
  }).join('\n');
  const done=()=>toast('List copied. Paste it anywhere');
  if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(lines).then(done).catch(()=>fallbackCopy(lines,done));}
  else fallbackCopy(lines,done);
}
// Every Moment across the list as plain text, one title at a time, in the order
// you saved them: the title, then each line with where you were.
function exportMoments(){
  const have=anime.filter(a=>Array.isArray(a.hl)&&a.hl.length);
  if(!have.length){toast('No moments saved yet');return;}
  const text=have.map(a=>{
    const unit=kindOf(a)==='read'?'Ch ':'Ep ';
    const rows=[...a.hl].sort((x,y)=>(x.at||0)-(y.at||0)).map(m=>{
      const d=new Date(m.at||0), when=isNaN(d)?'':d.toISOString().slice(0,10);
      return '- '+[m.ch>0?unit+m.ch:'',when].filter(Boolean).join(', ')+': '+m.t;
    });
    return a.title+'\n'+rows.join('\n');
  }).join('\n\n');
  const done=()=>toast('Moments copied. Paste them anywhere');
  if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(text).then(done).catch(()=>fallbackCopy(text,done));}
  else fallbackCopy(text,done);
}
function fallbackCopy(text,done){
  const ta=document.createElement('textarea');ta.value=text;ta.style.position='fixed';ta.style.opacity='0';
  document.body.appendChild(ta);ta.focus();ta.select();
  try{document.execCommand('copy');done();}catch{toast('Could not copy');}
  ta.remove();
}

// ─── TUTORIAL ───────────────────────────────────────────────────────────────
const TUT_FLAG='tut_seen_'+LSKEY;   // namespaced like sync_/enc_: index + friends share an origin
function tutSeen(){try{return localStorage.getItem(TUT_FLAG)==='1';}catch{return true;}}
function markTutSeen(){try{localStorage.setItem(TUT_FLAG,'1');}catch{}}
function openTutorial(){closeAll();const v=document.getElementById('tutView');if(v){v.scrollTop=0;v.classList.add('on');}markTutSeen();}
function closeTutorial(){const v=document.getElementById('tutView');if(v)v.classList.remove('on');markTutSeen();}
function tutGo(id){closeTutorial();setTimeout(()=>openSheet(id),280);}
// Only greet a genuinely new install — someone with a stored list has been here
// before and shouldn't get an onboarding screen thrown at them.
// A brand-new install should open ON the tutorial — not watch the app for a beat
// and then get covered by it. Runs before the first paint and suppresses the
// slide-up, so there's no flash of a list they haven't got yet.
// Anyone with a stored list has been here before and is never interrupted.
function maybeShowTutorial(){
  if(tutSeen()||appLocked)return;
  // Someone arriving on a setup link is a brand-new install by every test here,
  // so without this they get card one of the welcome opening underneath the
  // invite — two first-run screens stacked, in the wrong order. The invite
  // answers first; it brings the welcome back itself, at the card that still
  // has something left to do.
  try{if(pendingKit())return;}catch(e){}
  let fresh=false;try{fresh=!store()||(!store().getItem(LSKEY)&&!listInIDB());}catch{}
  if(!fresh){markTutSeen();return;}
  showOnb();   // brand-new install → the swipeable welcome + setup flow
}
// ─── ONBOARDING (swipeable welcome + setup) ─────────────────────────────────
const _iOS=/iP(hone|ad|od)/.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
// Eight screens, six of them chores, every one a paragraph — asked before anybody
// had seen a single title. Nobody reads a manual to try an app, and a setup task
// means nothing until you know what it protects.
//
// Three cards that SHOW the app rather than describe it, then one card that holds
// every setup task together as a checklist which reports its own state. The
// checklist is the part worth keeping: it stays truthful afterwards (Settings
// opens the same thing), so "did I ever turn backup on?" has an answer.
const ONB=[
  {ic:'layers',oc:'#c084fc',title:'Everything you\'re watching, in one place',
   body:'Anime and manga, what you\'ve finished, what you dropped, and exactly where you left off.',
   art:'grid'},
  {ic:'clock',oc:'#4dabf7',title:'Know what you\'re in for',
   body:'Every series carries the time it takes to finish — and what\'s left of it once you\'ve started.',
   art:'time'},
  {ic:'users',oc:'#f783ac',title:'Swap picks with friends',
   body:'Send someone a show with a note. You\'ll see when they add it, start it, and finish it.',
   art:'rec'},
  {ic:'check',oc:'#51cf66',title:'Worth two minutes',
   body:'All optional, all changeable later in Settings.',
   list:true,primary:'Start watching'},
];
// Each row says what it is FOR, not what it is called, and reports its own state.
function onbTasks(){
  const standalone=(window.matchMedia&&matchMedia('(display-mode: standalone)').matches)||navigator.standalone===true;
  const notifOn=(typeof IS_NATIVE!=='undefined'&&IS_NATIVE)||(('Notification'in window)&&Notification.permission==='granted');
  let backup=false; try{backup=!!syncCode();}catch(e){}
  let locked=false; try{locked=!!(typeof encEnabled==='function'&&encEnabled());}catch(e){}
  return [
    {k:'install',ic:'upload',t:'Add to your Home Screen',
     s:_iOS?'Share → Add to Home Screen. On iPhone, the only way alerts can arrive.'
           :'Browser menu → Install app. Full-screen, and alerts work.',
     done:standalone,doneLabel:'Installed',act:null},
    {k:'backup',ic:'cloud',t:'Never lose your list',
     s:'A key that restores it anywhere. Save the key — it is the only way back.',
     done:backup,doneLabel:'On',act:'backupSheet',label:'Turn on'},
    {k:'alerts',ic:'bell',t:'Know when an episode lands',
     s:'Only the shows you follow.',
     done:notifOn,doneLabel:'On',act:'notifySheet',label:'Turn on'},
    {k:'lock',ic:'lock',t:'Lock it with a password',
     s:'Encrypted here and in the cloud. Comes with a recovery key.',
     done:locked,doneLabel:'On',act:'securitySheet',label:'Set up'},
  ];
}
function onbTasksHTML(){
  return `<div class="onb-list">`+onbTasks().map(t=>{
    const k=t.act||'';        // a sheet id from the list above, never anyone's typing
    return `<div class="onb-task${t.done?' done':''}">
      <span class="onb-task-ic">${icon(t.done?'check':t.ic)}</span>
      <div class="onb-task-txt"><div class="onb-task-t">${escH(t.t)}</div><div class="onb-task-s">${escH(t.s)}</div></div>
      ${t.done?`<span class="onb-task-done">${escH(t.doneLabel)}</span>`
              :(k?`<button class="onb-task-go" onclick="onbCTA('${k}')">${escH(t.label)}</button>`:'')}
    </div>`;}).join('')+`</div>`;
}
// Small, honest pictures of the real thing, drawn from the same tokens the app
// uses — so what you are shown on day one is what you get on day two.
function onbArt(kind){
  if(kind==='grid'){
    const card=(h,pct,st)=>`<span class="oa-card"><span class="oa-poster" style="--h:${h}px"><span class="oa-badge ${st}"></span></span><span class="oa-line"></span><span class="oa-bar"><i style="width:${pct}%"></i></span></span>`;
    return `<div class="onb-art oa-grid">${card(58,70,'w')+card(58,100,'f')+card(58,25,'w')+card(58,0,'p')+card(58,45,'w')+card(58,100,'f')}</div>`;
  }
  if(kind==='time'){
    return `<div class="onb-art oa-time">
      <span class="oa-row"><span class="oa-poster" style="--h:74px"></span>
        <span class="oa-meta"><span class="oa-title"></span><span class="oa-pill">~41h to finish</span>
        <span class="oa-bar big"><i style="width:62%"></i></span><span class="oa-sub">Episode 15 of 24</span></span></span></div>`;
  }
  return `<div class="onb-art oa-rec">
    <span class="oa-msg them"><b>Yasso</b> sent you <b>Frieren</b><em>“trust me on this one”</em></span>
    <span class="oa-msg you"><b>You</b> finished it<em>“that ending though”</em></span></div>`;
}
let onbIdx=0;
function renderOnb(){
  const track=document.getElementById('onbTrack'); if(!track)return;
  track.innerHTML=ONB.map(c=>`<div class="onb-card${c.list?' wide':''}" style="--oc:${c.oc}">
    ${c.art?onbArt(c.art):`<div class="onb-ico">${icon(c.ic)}</div>`}
    <div class="onb-title">${c.title}</div>
    <div class="onb-body">${c.body}</div>
    ${c.list?onbTasksHTML():''}
  </div>`).join('');
  const keep=onbIdx; onbIdx=0; updOnbDots();
  if(keep){onbIdx=keep;track.scrollLeft=keep*track.clientWidth;updOnbDots();}
}
function updOnbDots(){
  const dots=document.getElementById('onbDots'); if(dots)dots.innerHTML=ONB.map((_,i)=>`<span class="onb-dot${i===onbIdx?' on':''}"></span>`).join('');
  const nb=document.getElementById('onbNextBtn'); if(nb)nb.textContent=onbIdx>=ONB.length-1?(ONB[ONB.length-1].primary||'Done'):'Next';
  const sk=document.querySelector('.onb-skip'); if(sk)sk.style.display=onbIdx>=ONB.length-1?'none':'';
}
function onbScroll(){
  const track=document.getElementById('onbTrack'); if(!track||!track.clientWidth)return;
  const i=Math.round(track.scrollLeft/track.clientWidth);
  if(i!==onbIdx){onbIdx=i;updOnbDots();}
}
function onbNext(){
  const track=document.getElementById('onbTrack'); if(!track)return;
  if(onbIdx>=ONB.length-1){finishOnb();return;}
  onbIdx++; track.scrollTo({left:onbIdx*track.clientWidth,behavior:_scrollBehavior()}); updOnbDots();
}
// A checklist where every row opens a sheet is a checklist that sends you
// somewhere else four times, and each trip is a chance to not come back. Two
// of these rows contain no decision at all — turn backup on, allow alerts — so
// they happen where you tapped, and the row ticks itself.
//
// The other two still open something, on purpose: choosing a password is a
// real decision and deserves its own screen, and Add to Home Screen belongs to
// the browser, which will not be talked into it from here.
async function onbCTA(sheet){
  if(sheet==='backupSheet'){
    try{if(!syncCode())syncEnableNew();}catch(e){}
    try{toast('Backup on \u2014 your code is in Settings, save it');}catch(e){}
    refreshOnbTasks();return;
  }
  if(sheet==='notifySheet'){
    // The tap IS the gesture a permission prompt requires, which is why this
    // can be asked here and could not be asked a second later on a timer.
    try{await enableNotify();}catch(e){}
    refreshOnbTasks();return;
  }
  openSheet(sheet);
}
// Coming back from a setup sheet has to tick the box you just ticked, or the
// checklist is a picture of a checklist.
function refreshOnbTasks(){
  try{
    const v=document.getElementById('onb'); if(!v||!v.classList.contains('on'))return;
    const box=v.querySelector('.onb-list'); if(!box)return;
    const tmp=document.createElement('div'); tmp.innerHTML=onbTasksHTML();
    box.replaceWith(tmp.firstElementChild);
  }catch(e){}
}
function showOnb(){
  renderOnb();
  const v=document.getElementById('onb'); if(v)v.classList.add('on');
  markTutSeen();   // don't also pop the old text tutorial
  // 'onboarded_'+LSKEY used to be written here and was read by nothing — one
  // writer, no readers, in a key named clearly enough that seeds and tests
  // kept setting it believing it decided something. tutSeen() is the gate.
}
function finishOnb(){
  const v=document.getElementById('onb'); if(v)v.classList.remove('on');
  markTutSeen();
  // The intro cards say what this is; the walkthrough says where everything is.
  // Running it straight after is what replaces the phone call.
  try{ if(!wtSeen())setTimeout(()=>{try{wtStart();}catch(e){}},420); }catch(e){}
}

// ─── SETTINGS HUB ───────────────────────────────────────────────────────────
// Each row states its own status, so "backup is off" is visible at a glance
// instead of buried inside a panel nobody opens.
// ─── WHAT WENT WRONG ────────────────────────────────────────────────────────
// There are hundreds of `catch{}` blocks in here, and until now a failed
// promise vanished without trace — nothing listened for unhandledrejection at
// all. So "it bugged out" was unanswerable: the only evidence a tester could
// give was a video, and the only diagnosis was guesswork.
//
// This keeps the last 25 problems on the DEVICE. Nothing is transmitted:
// crash reports are the kind of thing that quietly turns into telemetry, and
// this app doesn't send anything anywhere without being asked.
const ERR_KEY='wl_errs';
function openFeedback(){ openSheet('fbSheet'); setTimeout(()=>{try{document.getElementById('fbText').focus();}catch(e){}},250); }
// Sends the note and nothing else of theirs: the message, which build it came
// from, and roughly which browser. Not the list, not a title, not the sync code
// -- somebody reporting that the app forgot their place should not be handing
// over what they are watching to say so.
async function sendFeedback(){
  const el=document.getElementById('fbText'), btn=document.getElementById('fbSend');
  const text=(el&&el.value||'').trim();
  if(text.length<2){toast('Write a line first');return;}
  if(btn){btn.disabled=true;btn.textContent='Sending…';}
  let sent=false;
  try{
    const r=await fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      op:'fb_send', text,
      v:(typeof RELEASE!=='undefined'&&RELEASE&&RELEASE.v)||'',
      ua:(navigator.userAgent||'').slice(0,200),
      where:(function(){try{const o=document.querySelector('.sheet.on,.screen.on');return o&&o.id||'';}catch(e){return '';}})()
    })});
    const d=await r.json().catch(()=>null);
    sent=!!(d&&d.ok);
  }catch(e){}
  if(btn){btn.disabled=false;btn.textContent='Send';}
  if(sent){ if(el)el.value=''; closeAll(); toast('Sent. Thank you.'); }
  // Keeps what they wrote. Losing somebody's paragraph because the network
  // blinked is a worse bug than the one they were writing about.
  else toast('Could not send that. Your note is still here. Try again in a moment.');
}
function logProblem(kind,msg,extra){
  try{
    const list=allProblems();
    // Stamp the build. An error from a version that no longer exists is history,
    // not a fault — and without this there is no way to tell the two apart.
    const e={t:Date.now(),k:kind,m:String(msg||'').slice(0,300),v:(typeof RELEASE!=='undefined'&&RELEASE&&RELEASE.v)||''};
    if(extra)e.x=String(extra).slice(0,200);
    // Identical error repeating (a loop) shouldn't push everything else out.
    const last=list[list.length-1];
    if(last&&last.m===e.m&&last.k===e.k){last.n=(last.n||1)+1;last.t=e.t;}
    else list.push(e);
    localStorage.setItem(ERR_KEY,JSON.stringify(list.slice(-25)));
  }catch(e){}
}
// What's wrong NOW. Anything recorded by an older build is dropped: shipping a
// fix does not clear the log, so a bug that was fixed a week ago goes on being
// reported as though it were live — which is how "7 x stLabel is not defined"
// survived its own fix and made the app look broken when it wasn't. Anything
// older than a fortnight goes too, fixed or not.
const ERR_MAX_AGE=14*86400000;
function allProblems(){
  try{const v=JSON.parse(localStorage.getItem(ERR_KEY)||'[]');return Array.isArray(v)?v:[];}catch(e){return [];}
}
function recentProblems(){
  const now=Date.now(), ver=(typeof RELEASE!=='undefined'&&RELEASE&&RELEASE.v)||'';
  return allProblems().filter(e=>e&&(now-(e.t||0))<ERR_MAX_AGE&&(!ver||!e.v||e.v===ver));
}
try{
  window.addEventListener('error',ev=>{
    // Failed images/scripts fire here too and are noise, not faults.
    if(ev&&ev.target&&ev.target!==window&&ev.target.tagName)return;
    logProblem('error',ev&&ev.message,ev&&ev.filename?((ev.filename||'').split('/').pop()+':'+ev.lineno):'');
  },true);
  window.addEventListener('unhandledrejection',ev=>{
    const r=ev&&ev.reason;
    logProblem('promise',(r&&(r.message||r))||'rejected',(r&&r.status)?('HTTP '+r.status):'');
  });
}catch(e){}
function problemsText(){
  const list=recentProblems();
  if(!list.length)return 'No problems recorded.';
  const ver=(typeof RELEASE!=='undefined'&&RELEASE&&RELEASE.v)||'';
  return `WatchList ${ver} · ${navigator.userAgent}\n`+list.map(e=>{
    const when=new Date(e.t).toISOString().replace('T',' ').slice(0,19);
    return `${when}  [${e.k}] ${e.m}${e.x?'  ('+e.x+')':''}${e.n>1?'  x'+e.n:''}`;
  }).join('\n');
}
function copyProblems(){
  const t=problemsText();
  try{navigator.clipboard.writeText(t);toast('Copied. Paste it to whoever asked');}
  catch(e){try{prompt('Copy this:',t);}catch(e2){}}
}
function clearProblems(){try{localStorage.removeItem(ERR_KEY);}catch(e){}renderSettings();toast('Cleared');}

