// The row outlives the room unless we take it down, and a Join button that
// leads nowhere is worse than no button. Best-effort: the server ages rows out
// anyway, this just makes it immediate.
function partyUntellFriends(){
  const code=myFriendCode(); if(!code)return;
  _ptToldRoom='';_ptToldTitle='';
  fetch(SYNC_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    op:'party_untell',from:{code}})}).catch(()=>{});
}
function partyCreate(){
  const n=(document.getElementById('ptName')?document.getElementById('ptName').value.trim():'')||partyName();
  // Say which name, and put the cursor in it. The old message named no field, and
  // until this screen was rebuilt there was no field on this half of it to name.
  if(!n){toast('Add your name first \u2014 everyone in the party sees it');
    try{const el=document.getElementById('ptName');if(el){el.focus();el.scrollIntoView({block:'center'});}}catch(e){}
    return;}
  setPartyName(n);
  const CH='ABCDEFGHJKMNPQRSTUVWXYZ23456789';let code='';for(let i=0;i<6;i++)code+=CH[crypto.getRandomValues(new Uint32Array(1))[0]%CH.length];
  partyConnect(code,true);
  try{localStorage.setItem('party_active',code);}catch{}
  renderParty();toast('Party created. Share the code');
}
function partyJoin(codeArg){
  const n=(document.getElementById('ptName')?document.getElementById('ptName').value.trim():'')||partyName();
  const code=(codeArg||(document.getElementById('ptJoin')?document.getElementById('ptJoin').value:'')||'').trim().toUpperCase();
  // Say which name, and put the cursor in it. The old message named no field, and
  // until this screen was rebuilt there was no field on this half of it to name.
  if(!n){toast('Add your name first \u2014 everyone in the party sees it');
    try{const el=document.getElementById('ptName');if(el){el.focus();el.scrollIntoView({block:'center'});}}catch(e){}
    return;}
  if(!/^[A-Z0-9]{5,8}$/.test(code)){toast('That doesn’t look like a party code');return;}
  setPartyName(n);
  partyJoinErr='';
  partyConnect(code,false);
  try{localStorage.setItem('party_active',code);}catch{}
  renderParty();
}
// Leaving and ENDING are not the same act, and one button did both without asking.
//
// A guest pressing it leaves: the party carries on, the code still works, and they
// can walk straight back in. Nothing is lost, so nothing is asked.
//
// A host pressing it ends the party for everyone in it and kills the code. That ran
// on a single tap from a row styled like any other option -- the one irreversible
// thing on the screen was also the quietest. DESIGN.md keeps red for "you are about
// to lose something", and this is the case it is kept for.
function partyLeaveOrEnd(){
  if(!partyIsHost){partyEnd();return;}
  const n=((partyRoom&&partyRoom.members)||[]).length;
  askConfirm({danger:true,title:'End the party?',
    msg:n>1
      ? (n-1)+' other '+(n===2?'person is':'people are')+' watching with you. Ending it closes the party for them too, and the code stops working.'
      : 'The code stops working, so anyone you have sent it to will not be able to get in.',
    yes:'End it',onYes:()=>partyEnd()});
}
function partyEnd(silent){
  const ws=partyWS;partyWS=null;   // null first so onclose won't reconnect
  if(localStream){localStream.getTracks().forEach(t=>t.stop());localStream=null;}
  voiceOn=false;camOn=false;voiceMuted=false;Object.keys(vpcs).forEach(vpcClose);if(voiceStream){voiceStream.getTracks().forEach(t=>t.stop());voiceStream=null;}
  try{renderCallDock();}catch(e){}
  try{leaveJitsi();}catch(e){}   // drop the reliable-A/V call too
  Object.keys(pcs).forEach(pcClose);hideShareView();partySeenSig=new Set();partyPrevSharing='';
  try{localStorage.removeItem('party_active');}catch{}
  if(ws){try{ws.close();}catch{}}   // DO removes us + tells the others
  if(partyIsHost&&partyCode)partyUntellFriends();
  partyCode='';partyIsHost=false;partyRoom=null;partyInSession=false;partyReconnecting=false;_partyPrevMembers=null;_chatUnread=0;_lastChatLen=0;_typers={};updatePartyPill();nativeNotifyCode();
  if(document.getElementById('partySheet').classList.contains('on'))renderParty();
  if(silent)toast('The party ended');
}
function partySend(){
  const inp=document.getElementById('ptMsg');if(!inp)return;const msg=inp.value.trim();if(!msg)return;
  inp.value='';wsSend({t:'chat',msg});
}
// Short local time shown beside each chat message.
function partyTime(t){try{return t?new Date(t).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):'';}catch(e){return '';}}
// "typing…" — a throttled ping while you type; peers show it and it self-expires.
let _typingSentAt=0,_typers={},_typingTimer=0;
function partyTypingPing(){const now=Date.now();if(now-_typingSentAt>1800){_typingSentAt=now;try{wsSend({t:'typing'});}catch(e){}}}
function partyShowTyping(name,uid){if(uid===partyUid())return;_typers[uid]={name:name||'Someone',until:Date.now()+3500};renderTyping();}
function renderTyping(){
  const el=document.getElementById('ptTyping');if(!el)return;
  const now=Date.now();
  Object.keys(_typers).forEach(u=>{if(_typers[u].until<=now)delete _typers[u];});
  const names=Object.values(_typers).map(x=>x.name);
  if(!names.length){el.style.display='none';el.textContent='';clearTimeout(_typingTimer);return;}
  el.style.display='';
  el.textContent=names.length===1?`${names[0]} is typing…`:names.length===2?`${names[0]} and ${names[1]} are typing…`:'Several people are typing…';
  clearTimeout(_typingTimer);_typingTimer=setTimeout(renderTyping,1000);
}
function partyPlay(){if(!partyIsHost)return;if(!partyRoom||!partyRoom.title){toast('Pick what to watch first');return;}wsSend({t:'play'});}
function partyPause(){if(!partyIsHost)return;wsSend({t:'pause'});}
function partyNext(){
  if(!partyIsHost||!partyRoom||!partyRoom.title)return;
  const ep=(partyRoom.ep||0)+1;
  wsSend({t:'set',title:partyRoom.title,animeId:partyRoom.animeId,ep,img:partyRoom.img});wsSend({t:'play'});
}
// An overlay saying "paused" while the episode plays on underneath is worse than
// nothing — you can still hear it. So pause the actual video wherever the browser
// lets us: any <video> we own, and YouTube embeds through their postMessage API
// (which is why enablejsapi is set on those URLs).
//
// A third-party streaming site in an iframe is the one case we cannot touch —
// cross-origin means no access to its player, by the same rule that stops it
// touching us. There, the overlay is the honest fallback, and it now says so
// rather than implying the video stopped.
function partyMediaCommand(cmd){
  let reached=0;
  document.querySelectorAll('video').forEach(v=>{
    try{if(cmd==='pause'){if(!v.paused){v.pause();reached++;}}else{v.play&&v.play().catch(()=>{});reached++;}}catch(e){}
  });
  document.querySelectorAll('iframe').forEach(f=>{
    let src=''; try{src=f.src||'';}catch(e){}
    if(!/youtube(-nocookie)?\.com/.test(src))return;
    try{
      f.contentWindow.postMessage(JSON.stringify({event:'command',func:cmd==='pause'?'pauseVideo':'playVideo',args:[]}),'*');
      reached++;
    }catch(e){}
  });
  return reached;
}
function showPauseOverlay(){
  const stopped=partyMediaCommand('pause');
  try{partyBroadcastPlayback(false);}catch(e){}
  const el=document.getElementById('pvPause');
  if(el&&document.getElementById('playerView').classList.contains('on')){
    const sub=el.querySelector('.pv-pause-s');
    if(sub)sub.textContent=stopped?'Paused for everyone — it resumes together':'This site’s player can’t be paused from here — pause it yourself';
    el.classList.add('on');
  }
}
function hidePauseOverlay(){
  const el=document.getElementById('pvPause');if(el)el.classList.remove('on');
  partyMediaCommand('play');
  try{partyBroadcastPlayback(true);}catch(e){}
}
// A viewer follows the host's remote: auto-jump on episode change, show the pause
// veil on pause. (The embed is cross-origin so we can't literally pause its video —
// the veil covers it and the resume 3·2·1 re-aligns everyone.)
// Nothing called this. The episode jump and the pause veil below are the whole of
// following a host mid-party, and both were dead: showPauseOverlay() had exactly two
// mentions in the file, its own definition and the line here. A host pausing reached
// nobody. partyCue covers the FIRST play of a party; everything after it landed here,
// and here was never reached.
//
// Only while you are actually watching along (partyInSession), so it cannot pull
// somebody who is sitting in the panel into a video they did not open.
//
// ACTS ON CHANGE ONLY. applyRoom runs on every state message -- a chat line, an
// emoji, somebody joining -- and hidePauseOverlay() issues a play command and a
// playback broadcast each time it is called. Wired in without this guard it would
// re-issue those on every message in the room.
let _followPaused=null;
function followHost(room){
  if(partyIsHost||!room||!partyInSession){_followPaused=null;return;}
  if(room.title&&room.ep&&room.ep!==partyCurEp){partyCurEp=room.ep;_followPaused=!!room.paused;
    toast('Host switched to Ep '+room.ep);watchParty(room.title,room.ep);return;}
  const paused=!!room.paused;
  if(paused===_followPaused)return;
  _followPaused=paused;
  if(paused)showPauseOverlay();else hidePauseOverlay();
}
// The host's remote, in the player itself — pause/next everyone without leaving the video.
function renderPvHostBar(){
  const bar=document.getElementById('pvHostBar');if(!bar)return;
  // Everyone in the party gets this bar, not just the host. A viewer needs the
  // re-sync more than the host does — the host is the reference — and needing it
  // while the video is playing is exactly when leaving the player to find a
  // button is the worst thing to ask.
  const show=partyInSession&&document.getElementById('playerView').classList.contains('on');
  bar.style.display=show?'':'none';
  if(!show)return;
  const pb=document.getElementById('pvHostPause'), nx=document.getElementById('pvHostNext');
  const rs=document.getElementById('pvPartyResync');
  // What only the host can do stays the host's.
  if(pb)pb.style.display=partyIsHost?'':'none';
  if(nx)nx.style.display=partyIsHost?'':'none';
  // And the one thing a viewer actually needs says what it is for.
  if(rs){rs.textContent=partyIsHost?'Re-sync':'Out of sync';rs.style.flex=partyIsHost?'':'1';}
  // Buffering is the other thing only you can see, and it happens while the video
  // is in front of you — so it is answered here rather than three taps away.
  const wt=document.getElementById('pvPartyWait');
  if(wt){
    const me=((partyRoom&&partyRoom.members)||[]).find(x=>x.uid===partyUid())||{};
    wt.textContent=me.wait?'I am good':'Wait for me';
    wt.classList.toggle('on',!!me.wait);
  }
  if(!partyIsHost)return;
  const paused=!!(partyRoom&&partyRoom.paused);
  pb.textContent=paused?'Resume everyone':'Pause everyone';
  pb.classList.toggle('paused',paused);
  pb.onclick=paused?partyPlay:partyPause;
}
// WatchList's own answer to "share my screen" on a device that won't give up its
// pixels: don't move pixels at all. Everyone already has the episode; what they
// lack is a common clock. This restarts the 3·2·1 on whatever is playing, so a
// party that has drifted apart lines up again — full quality for everyone, no
// upload, no battery cost, and it works on every device including the ones that
// can't capture a screen.
// "Follow the host" — the web-app answer to screen sharing, and the only one
// that survives a cross-origin player. No pixels move: when the host opens an
// episode, everyone else's app opens the SAME episode on their OWN source, in
// their own quality, with their own audio. Better than a shared screen on every
// axis except one — you can't see their cursor — and it works on every device,
// including the iPhones that can never capture a screen.
let _followedKey='';
function partyFollowHost(room){
  if(!room||partyIsHost||!partyFollow())return;
  const key=(room.animeId||'')+':'+(room.aniId||0)+':'+(room.title||'')+':'+(room.ep||0);
  if(!key||key===_followedKey)return;
  if(!room.title)return;
  _followedKey=key;
  // Only once the host has actually started it — playAt is set by the countdown.
  if(!room.playAt)return;
  toast(`Following the host: ${room.title}${room.ep?' · Ep '+room.ep:''}`);
}
function partyFollow(){try{return localStorage.getItem('party_follow')!=='0';}catch{return true;}}
function setPartyFollow(v){try{v?localStorage.removeItem('party_follow'):localStorage.setItem('party_follow','0');}catch{}renderParty();}
// ─── SYNCED PLAYBACK ────────────────────────────────────────────────────────
// Watching together without moving a single pixel. For anything WatchList plays
// itself — the YouTube embeds, our own <video> — the host's player drives
// everyone else's: pause, play and seek all follow. Each person gets full
// quality, their own audio and their own subtitles, and it works on devices that
// can never capture a screen, because these are commands rather than video.
//
// The YouTube iframe API talks over postMessage: we ask to be told its state,
// and command it the same way. No SDK, no extra script.
let _ytPollT=0,_ytLast=0,_ytApplying=false,_ytState={at:0,playing:false};
function ytFrames(){
  return [...document.querySelectorAll('iframe')].filter(f=>{try{return /youtube(-nocookie)?\.com/.test(f.src||'');}catch(e){return false;}});
}
function ytCommand(func,args){
  ytFrames().forEach(f=>{try{f.contentWindow.postMessage(JSON.stringify({event:'command',func,args:args||[]}),'*');}catch(e){}});
}
// Ask each player to start reporting; without this it never volunteers state.
function ytStartListening(){
  ytFrames().forEach(f=>{try{f.contentWindow.postMessage(JSON.stringify({event:'listening',id:1}),'*');}catch(e){}});
}
const YT_ORIGINS=['https://www.youtube.com','https://youtube.com',
                  'https://www.youtube-nocookie.com','https://youtube-nocookie.com'];
try{window.addEventListener('message',e=>{
  // An exact list, not a pattern. /youtube\.com/ is a SUBSTRING test, so
  // https://youtube.com.example.net and https://evil-youtube.com both satisfied
  // it and could feed this handler. It only moves a playback position, but an
  // origin check that any attacker can satisfy is not an origin check.
  if(YT_ORIGINS.indexOf(String(e.origin||''))<0)return;
  let d; try{d=typeof e.data==='string'?JSON.parse(e.data):e.data;}catch(_){return;}
  const info=d&&d.info;
  if(!info)return;
  if(typeof info.currentTime==='number')_ytState.at=info.currentTime;
  if(typeof info.playerState==='number')_ytState.playing=(info.playerState===1);
});}catch(e){}
// Host: report position on a slow tick. 2.5s is often enough to stay together
// without turning the channel into a firehose.
function avxVideo(){try{return document.querySelector('.avx-pl .avx-stage video');}catch(e){return null;}}
let _avxHooked=null;
// Host: press play, pause or seek on the player and everyone follows at once,
// not on the next 2.5 s tick.
function avxHookHost(){
  const v=avxVideo();if(!v||_avxHooked===v)return;_avxHooked=v;
  const send=()=>{if(!partyIsHost||!partyActive())return;wsSend({t:'ytsync',at:v.currentTime||0,playing:!v.paused});};
  ['play','pause','seeked'].forEach(ev=>v.addEventListener(ev,send));
}
function ytSyncTick(){
  if(!partyIsHost||!partyActive())return;
  const av=avxVideo();
  if(av&&!ytFrames().length){avxHookHost();_ytState.at=av.currentTime||0;_ytState.playing=!av.paused;}
  ytStartListening();
  const at=_ytState.at||0;
  if(at&&Math.abs(at-_ytLast)>0.4){
    _ytLast=at;
    wsSend({t:'ytsync',at,playing:!!_ytState.playing});
  }
}
function startYtSync(){
  clearInterval(_ytPollT);
  _ytPollT=setInterval(ytSyncTick,2500);
  ytStartListening();
}
function stopYtSync(){clearInterval(_ytPollT);_ytPollT=0;}
// Viewer: match the host, allowing for the hop between us. Only correct on real
// drift — nudging constantly would stutter the picture for no benefit.
// ── WATCHING TOGETHER, ON THE SITES PEOPLE ACTUALLY USE ─────────────────────
// Party sync has only ever worked for YouTube, because a page cannot read — let
// alone move — a <video> on another origin. In the app it can: the shell already
// injects a probe into every frame to measure progress, so the host's real
// position is known, and the same channel can move a viewer's video to match.
//
// Rules, all of them there to make it feel like nothing is happening:
//   · only in the app, only in a party, only while the player is open
//   · only when you are on the SAME episode as the host
//   · only when you have drifted more than 4 seconds, so ordinary jitter and a
//     deliberate pause are left alone
//   · a correction at most every 6 seconds, so a slow buffer isn't fought
const PSYNC_DRIFT=4, PSYNC_GAP=6000;
let _psyncAt=0, _psyncOut=0;
function applyPlaybackSync(m){
  try{
    if(!IS_NATIVE||!partyActive()||partyIsHost)return;
    if(!m||!(m.t2>=0))return;
    if(!pvReturnId||!realPlaybackLive())return;                 // not watching anything
    if(m.ep&&pvWatchEp&&m.ep!==pvWatchEp)return;                // different episode entirely
    const now=Date.now();
    if(now-_psyncAt<PSYNC_GAP)return;
    // Where the host would be NOW, allowing for the hop across the network.
    const target=m.t2+(m.paused?0:Math.max(0,(now-(m.sent||now))/1000));
    if(Math.abs((_rp.t||0)-target)<PSYNC_DRIFT)return;
    _psyncAt=now;
    window.webkit.messageHandlers.wl.postMessage({type:'seekto',t:Math.max(0,target)});
  }catch(e){}
}
// The host publishes where it is. Rate-limited to one message every few seconds:
// the probe reports every five, and a party is not a control surface.
function publishPlaybackSync(t,paused){
  try{
    if(!IS_NATIVE||!partyActive()||!partyIsHost)return;
    const now=Date.now();
    if(now-_psyncOut<5000)return;
    _psyncOut=now;
    wsSend({t:'psync',t2:Math.round(t),ep:pvWatchEp||0,paused:!!paused,sent:now});
  }catch(e){}
}
function applyYtSync(m){
  if(partyIsHost||_ytApplying)return;
  const frames=ytFrames();
  if(!frames.length){
    const av=avxVideo();if(!av)return;
    const lag0=Math.max(0,(Date.now()-(m.sentAt||Date.now()))/1000);
    const to=(m.at||0)+(m.playing?lag0:0);
    try{
      if(Math.abs((av.currentTime||0)-to)>1.5)av.currentTime=to;
      if(m.playing){const q=av.play();if(q&&q.catch)q.catch(()=>{});}else av.pause();
    }catch(e){}
    return;
  }
  const lag=Math.max(0,(Date.now()-(m.sentAt||Date.now()))/1000);
  const target=(m.at||0)+(m.playing?lag:0);
  const drift=Math.abs((_ytState.at||0)-target);
  _ytApplying=true;
  try{
    if(drift>1.5)ytCommand('seekTo',[target,true]);
    if(m.playing)ytCommand('playVideo');else ytCommand('pauseVideo');
  }catch(e){}
  setTimeout(()=>{_ytApplying=false;},600);
}
function partyBroadcastPlayback(playing){
  if(!partyIsHost)return;
  try{wsSend({t:'ytsync',at:_ytState.at||0,playing:!!playing});}catch(e){}
}
// How far this device's clock is from the room's. Measured off the same message
// that carries the countdown deadline, so there is no extra round trip and no
// assumption that anybody's clock is right.
let _partySkew=0;
function notePartyClock(m){
  try{ if(m&&typeof m.now==='number')_partySkew=m.now-Date.now(); }catch(e){}
}
// The room's clock, not this device's.
function partyNow(){ return Date.now()+_partySkew; }
// Being out of sync is the one problem only the person suffering it can see, so
// gating the fix behind the host meant saying so out loud and hoping they were
// listening. Everyone restarts together either way; a viewer asking costs the
// room the same three seconds a host does.
// Said by the person, because nobody else can see it.
function partyReady(on){ if(!partyActive())return; wsSend({t:'ready',on:!!on}); }
function partyWaitToggle(){
  const me=((partyRoom&&partyRoom.members)||[]).find(x=>x.uid===partyUid())||{};
  partyWait(!me.wait);
}
function partyWait(on){
  if(!partyActive())return;
  wsSend({t:'wait',on:!!on});
  toast(on?'Everyone can see you need a moment':'Told everyone you are good');
}
function partyResync(){
  if(!partyActive()){toast('You are not in a party');return;}
  wsSend({t:'resync'});
  toast(partyIsHost?'Counting everyone back in…':'Asked everyone to count back in…');
}
// WATCH TOGETHER, FROM THE SHOW.
// The party lived behind an icon, inside a hub, two taps from anywhere and
// invisible unless you already knew it existed. But the moment you want it is
// the moment you are looking at something and thinking "they'd like this" — so
// it belongs on the card, next to Watch.
//
// One tap does the whole setup: makes the room if there isn't one, points it at
// this show and episode, and opens the invite. Already in a party, it just aims
// the party here.
function watchTogether(id){
  const a=anime.find(x=>x.id===id); if(!a)return;
  if(partyActive()){
    partyPick(id);
    closeAll(); openSheet('partySheet');
    return;
  }
  // A party needs a name to show the others. If there isn't one yet, the sheet
  // is where that gets typed, so send them there rather than failing quietly.
  if(!partyName()){
    closeAll(); openSheet('partySheet');
    toast('Put your name in, then start the party');
    return;
  }
  _ptPending=id;                        // aim it as soon as the room is live
  partyCreate();
  closeAll(); openSheet('partySheet');
}
// The socket takes a moment to come up, and 'set' before it is open goes
// nowhere. Rather than guessing at a delay, the pick is held and applied by the
// first room update that arrives.
let _ptPending='';
function partyApplyPending(){
  if(!_ptPending)return;
  if(!partyActive()||!partyIsHost)return;
  const id=_ptPending; _ptPending='';
  try{partyPick(id);}catch(e){}
}
function partyPick(id){
  const a=anime.find(x=>x.id===id);if(!a)return;
  const ep=Math.min((a.ep||0)+1,a.epTotal||((a.ep||0)+1));
  wsSend({t:'set',title:a.title,animeId:a.id,aniId:a.aniId||0,ep,img:titleBg(a)||a.img||''});toast(`Set to ${a.title} · Ep ${ep}`);
}
function partyQueueAdd(id){
  const a=anime.find(x=>x.id===id);if(!a)return;
  const ep=Math.min((a.ep||0)+1,a.epTotal||((a.ep||0)+1));
  wsSend({t:'queue-add',title:a.title,animeId:a.id,aniId:a.aniId||0,ep,img:titleBg(a)||a.img||''});toast(`Queued ${a.title} · Ep ${ep}`);
}
function partyQueueRemoveAt(i){const q=partyRoom&&partyRoom.queue&&partyRoom.queue[i];if(q)wsSend({t:'queue-remove',qid:q.id});}
function partyQueueNext(){if(!partyIsHost||!partyRoom||!(partyRoom.queue||[]).length)return;wsSend({t:'queue-next'});}
// Play something further down the list without removing everything above it —
// the host could only ever pull the head, so a vote that won from third place
// meant deleting two items by hand first.
function partyQueuePlayAt(i){
  if(!partyIsHost||!partyRoom)return;
  const q=partyRoom.queue||[],item=q[i]; if(!item)return;
  for(let n=0;n<i;n++)wsSend({t:'queue-move',qid:item.id,dir:-1});   // walk it to the front
  setTimeout(()=>wsSend({t:'queue-next'}),260);
}
function partyQueueMove(qid,dir){if(!partyIsHost)return;wsSend({t:'queue-move',qid,dir});}
function partyQueueVote(qid){wsSend({t:'queue-vote',qid});}   // anyone can vote; host reorders using the counts
function partyMakeHost(uid,name){if(!partyIsHost)return;askConfirm({title:'Make host?',msg:`Hand the party over to ${name||'this member'}? They’ll control what everyone watches.`,yes:'Make host',onYes:()=>wsSend({t:'host-set',to:uid})});}
function partyKick(uid,name){if(!partyIsHost)return;askConfirm({danger:true,title:'Remove member?',msg:`Remove ${name||'this member'} from the party?`,yes:'Remove',onYes:()=>wsSend({t:'kick',uid})});}
function partyCopyCode(){try{navigator.clipboard.writeText(partyCode);toast('Code copied');}catch{toast(partyCode);}}
// A tapped invite link — watchlist://party/CODE opened via the app, or ?party=CODE — lands here.
window.wlJoinParty=function(code){
  try{
    code=String(code||'').trim().toUpperCase();
    if(!/^[A-Z0-9]{5,8}$/.test(code))return;
    if(typeof appLocked!=='undefined'&&appLocked){_pendingPartyJoin=code;toast('Unlock WatchList to join the party');return;}   // hold until unlocked
    if(partyActive()&&partyCode===code){openSheet('partySheet');toast('You\u2019re already in this party');return;}            // already here
    if(partyActive()&&partyCode!==code){try{partyEnd(true);}catch(e){}}                                                        // switch parties cleanly
    try{closeAll();}catch(e){}
    openSheet('partySheet');
    if(partyName()){partyJoin(code);return;}
    try{renderParty();}catch(e){}
    setTimeout(()=>{try{const j=document.getElementById('ptJoin');if(j)j.value=code;const n=document.getElementById('ptName');if(n)n.focus();}catch(e){}},60);
    toast('Add your name, then tap Join');
  }catch(e){}
};
// Share a one-tap invite LINK. It opens everywhere; on the other side it bridges into the app.
function sharePartyLink(){
  if(!partyCode){toast('Start a party first');return;}
  const link=location.origin+location.pathname.replace(/[^/]*$/,'')+'?party='+partyCode;
  if(navigator.share){navigator.share({title:'WatchList watch party',text:'Join my watch party on WatchList',url:link}).catch(()=>{});return;}
  const done=()=>toast('Invite link copied');
  if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(link).then(done).catch(()=>toast(link));
  else toast(link);
}
// Opened an invite link in a browser (parties live in the app) → offer to jump straight into it.
function partyInviteBridge(code){
  var isiOS=/iP(hone|od|ad)/.test(navigator.userAgent||'')||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  if(isiOS){
    askConfirm({title:'Watch party invite',msg:'You\u2019re invited to a watch party (code '+code+'). Tap below to open it in the WatchList app.',yes:'Open WatchList',onYes:()=>{try{location.href='watchlist://party/'+code;}catch(e){}}});
  }else{
    askConfirm({title:'Watch party invite',msg:'You\u2019re invited to a watch party. Watch parties run in the WatchList app on iPhone \u2014 open this link on your iPhone to join. Party code: '+code+'.',yes:'Got it'});
  }
}

// ── screen share (WebRTC, peer-to-peer — no server carries the video) ──────────
// The desktop host captures a tab/window and streams it straight to each viewer;
// everyone sees the host's actual screen, so play/pause/seek are perfectly synced
// with zero effort. Signaling (offer/answer) rides on the party worker. Non-trickle
// ICE (wait for gathering, send once) keeps it robust over slow polling.
// STUN finds a direct path; TURN relays when the network won't allow one (cellular,
// strict/symmetric NAT — the usual reason a phone viewer sees nothing). openrelay is
// a free public TURN. Without a relay, ~a third of phone connections silently fail.
const RTC_CFG={iceServers:[
  {urls:['stun:stun.l.google.com:19302','stun:stun1.l.google.com:19302']},
  {urls:'turn:openrelay.metered.ca:80',username:'openrelayproject',credential:'openrelayproject'},
  {urls:'turn:openrelay.metered.ca:443',username:'openrelayproject',credential:'openrelayproject'},
  {urls:'turn:openrelay.metered.ca:443?transport=tcp',username:'openrelayproject',credential:'openrelayproject'}
]};
// Pull live relay credentials from the worker (Cloudflare TURN) — far more reliable
// across networks than the built-in free relay. Cached ~30 min; falls back to RTC_CFG
// if the endpoint or the TURN key isn't available, so media still tries to connect.
let _rtcCfg=null,_rtcCfgAt=0;
async function getRtcConfig(){
  const now=Date.now();
  if(_rtcCfg&&now-_rtcCfgAt<1800000)return _rtcCfg;
  try{
    const r=await fetch((window.SYNC_URL||SYNC_URL)+'/turn');
    const d=await r.json();
    if(d&&d.iceServers&&d.iceServers.length){_rtcCfg={iceServers:d.iceServers};_rtcCfgAt=now;return _rtcCfg;}
  }catch(e){}
  return RTC_CFG;
}
function canScreenShare(){return !!(navigator.mediaDevices&&navigator.mediaDevices.getDisplayMedia);}
function iceComplete(pc){return new Promise(res=>{if(pc.iceGatheringState==='complete')return res();const c=()=>{if(pc.iceGatheringState==='complete'){pc.removeEventListener('icegatheringstatechange',c);res();}};pc.addEventListener('icegatheringstatechange',c);setTimeout(res,2800);});}
function shareLeaveLine(){if(partyActive())wsSend({t:'share',on:false});}
function shareSkip(uid){if(partyIsHost)wsSend({t:'share-skip',uid});}
async function startShare(){
  if(!canScreenShare()){toast('Screen sharing needs a computer. iPhones can’t share a screen');return;}
  {
    // One screen at a time. Someone else on, or others ahead of me: take a place in line.
    const r=partyRoom||{},me=partyUid(),q=r.shareQueue||[];
    const mineNow=!r.sharing&&(!q.length||q[0]===me);
    if(!mineNow&&r.sharing!==me){
      if(q.includes(me)){toast('You are already in line');return;}
      wsSend({t:'share',on:true});toast('You are in line. We will tell you when it is your turn');return;
    }
  }
  // Ask for something worth watching. With only frameRate:30 the browser picks
  // its own resolution, and its own is conservative — a 1080p screen can arrive
  // as 640-wide, which is why text turns to porridge. displaySurface:'monitor'
  // puts "Entire Screen" first in the picker rather than the current tab.
  let s;try{s=await navigator.mediaDevices.getDisplayMedia({
    video:{frameRate:{ideal:30,max:60},width:{ideal:1920,max:2560},height:{ideal:1080,max:1440},displaySurface:'monitor'},
    audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false},
    systemAudio:'include'
  });}catch{toast('Screen share cancelled');return;}
  localStream=s;
  // Read back what was ACTUALLY captured. The picker is a request, not a result:
  // on macOS, Chrome without Screen Recording permission can only ever capture
  // its own windows and tabs, so choosing "Entire Screen" hands back a browser
  // surface and the party watches you use WatchList. Nothing in the API fails —
  // you get a stream, it just is not the one you asked for. Saying so is the
  // whole fix, because the setting that causes it is two clicks away and
  // impossible to guess.
  try{
    const st=s.getVideoTracks()[0].getSettings?s.getVideoTracks()[0].getSettings():{};
    const surface=st.displaySurface||'';
    const dims=(st.width&&st.height)?`${st.width}\u00d7${st.height}`:'';
    if(surface&&surface!=='monitor'){
      const what=surface==='browser'?'a browser tab':surface==='window'?'a single window':'part of your screen';
      toast(`Sharing ${what}, not the whole screen`+(surface==='browser'&&/Mac/i.test(navigator.platform||'')
        ? ' \u2014 macOS blocks full-screen capture until Chrome is ticked in Privacy & Security \u203a Screen Recording'
        : ''),9000);
      try{logProblem('share','captured '+surface+' when monitor was requested',dims);}catch(e){}
    }else if(st.width&&st.width<1200){
      toast(`Sharing at ${dims}. It may look soft.`);
    }
  }catch(e){}
  // Tell the encoder what it is looking at. Without a hint it assumes a talking
  // head and trades resolution away to keep the frame rate up, which is the
  // right call for a face and the wrong one for a screen — subtitles and UI text
  // are the first things to go. 'detail' asks it to hold resolution instead.
  try{const vt=s.getVideoTracks()[0];if('contentHint' in vt)vt.contentHint='detail';}catch(e){}
  s.getVideoTracks()[0].onended=()=>stopShare();   // browser's own "Stop sharing" bar
  // Audio rides along only if the OS/browser captured it. On macOS that means sharing a
  // Chrome TAB with "Also share tab audio" ticked — whole-screen/window audio isn't captured.
  if(!s.getAudioTracks().length)toast('Sharing video. For sound, share a Chrome tab and tick “Also share tab audio”');
  _shareAskedAt=Date.now();
  wsSend({t:'share',on:true});
  renderParty();
  // Sharing the whole screen shares WHATEVER IS ON IT — and at the moment you
  // press the button, what is on it is WatchList, full screen, because that is
  // where the button lives. Everyone then reports that the party could only see
  // WatchList, which is true and is not a bug: it is what was on the screen.
  // So say the next step out loud rather than leaving it to be discovered.
  toast('Sharing your screen. Switch to what you want everyone to watch',7000);
}
function stopShare(){
  if(localStream){localStream.getTracks().forEach(t=>t.stop());localStream=null;}
  Object.keys(pcs).forEach(pcClose);
  if(partyActive())wsSend({t:'share',on:false});
  renderParty();
}
function pcClose(uid){const pc=pcs[uid];if(pc){try{pc.close();}catch{}delete pcs[uid];}}
// The ONE place the sender's limits are decided. There were briefly two, set to
// different values, and the later one silently won — which is its own lesson:
// two functions tuning the same object is not redundancy, it is a coin toss.
//
// 2 Mbps and 'balanced' were chosen for a webcam-shaped stream. For a screen
// they are wrong in a specific way: 'balanced' sheds resolution under pressure,
// and shedding resolution on text is how a share becomes unreadable while the
// frame rate stays admirably high. Hold the resolution, drop frames instead —
// nobody notices 20fps on a video; everybody notices blurred subtitles.
async function tuneSender(pc){
  try{
    const sender=pc.getSenders().find(s=>s.track&&s.track.kind==='video');
    if(!sender)return;
    const p=sender.getParameters();
    if(!p.encodings||!p.encodings.length)p.encodings=[{}];
    p.encodings[0].maxBitrate=6000000;
    p.encodings[0].maxFramerate=30;
    delete p.encodings[0].scaleResolutionDownBy;
    try{p.degradationPreference='maintain-resolution';}catch(e){}
    await sender.setParameters(p);
  }catch(e){}
}
// How many viewers are actually WebRTC-connected right now (host side).
function partyConnectedCount(){try{return Object.values(pcs).filter(p=>p&&p.connectionState==='connected').length;}catch(e){return 0;}}
async function pcConnectToViewer(vid){                 // HOST → each viewer
  if(pcs[vid]||!localStream)return;
  const pc=new RTCPeerConnection(await getRtcConfig());pcs[vid]=pc;
  localStream.getTracks().forEach(tr=>pc.addTrack(tr,localStream));
  tuneSender(pc);
  pc.onconnectionstatechange=()=>{const st=pc.connectionState;if(['failed','closed','disconnected'].includes(st))pcClose(vid);
    try{_schedulePartyRender();}catch(e){}};   // refresh the host's "N of M connected" as links come and go
  try{const offer=await pc.createOffer();await pc.setLocalDescription(offer);await iceComplete(pc);
    wsSend({t:'signal',to:vid,kind:'offer',data:pc.localDescription});}catch{pcClose(vid);}
}
// Live status under the spinner — turns a mystery black screen into an explained one,
// and logs each WebRTC step to the console so a stuck connection is diagnosable.
function setShareStatus(txt,err){try{const el=document.getElementById('shStatus');if(el){el.textContent=txt;el.className=err?'sh-err':'';}const rb=document.getElementById('shRetry');if(rb)rb.style.display=err?'':'none';console.log('[party] '+txt);}catch(e){}}
// Open the share viewer in a "connecting" state (spinner + status), before any frame.
function showConnectingShare(){
  const sv=document.getElementById('shareView');if(!sv)return;
  document.getElementById('shareTitle').textContent=(partyRoom&&partyRoom.title)?partyRoom.title:'Watch party';
  const sw=document.getElementById('shareWait');if(sw)sw.classList.remove('gone');
  if(!sv.classList.contains('on')){closeAll();sv.classList.add('on');}
}
async function pcHandleOffer(from,offer){              // VIEWER answers the host
  pcClose(from);
  console.log('[party] offer received from '+from);
  showConnectingShare();setShareStatus('Connecting to the host’s screen…');
  const pc=new RTCPeerConnection(await getRtcConfig());pcs[from]=pc;
  pc.ontrack=e=>{console.log('[party] video track received');attachShareStream(e.streams[0]);};
  pc.oniceconnectionstatechange=()=>{const st=pc.iceConnectionState;console.log('[party] ICE '+st);
    if(st==='checking')setShareStatus('Connecting to the host’s screen…');
    else if(st==='connected'||st==='completed')setShareStatus('Connected — starting the video…');
    else if(st==='failed')setShareStatus('Couldn’t connect to the host’s screen. This usually means you or the host is on cellular data or a strict Wi-Fi. Best fix: both get on regular Wi-Fi, then tap Retry. (Voice and chat still work.)',true);
    else if(st==='disconnected')setShareStatus('Connection dropped — trying to recover…',true);};
  pc.onconnectionstatechange=()=>{console.log('[party] PC '+pc.connectionState);
    if(['failed','closed'].includes(pc.connectionState)){pcClose(from);}};   // keep the view up with its status; rtcTick tears down when the host actually stops
  try{await pc.setRemoteDescription(offer);const ans=await pc.createAnswer();await pc.setLocalDescription(ans);await iceComplete(pc);
    wsSend({t:'signal',to:from,kind:'answer',data:pc.localDescription});console.log('[party] answer sent to '+from);}
  catch(e){console.log('[party] handshake error: '+(e&&e.message));setShareStatus('Couldn’t start the connection'+(e&&e.message?' ('+e.message+')':'')+'. Try leaving and rejoining.',true);pcClose(from);}
}
async function pcHandleAnswer(from,answer){            // HOST receives the viewer's answer
  const pc=pcs[from];if(pc&&!pc.currentRemoteDescription)try{await pc.setRemoteDescription(answer);}catch{}
}
// A stream ARRIVING is not a reason to take the screen.
//
// This used to closeAll() and throw the full-screen black overlay up the instant a
// video track landed. Whatever you were doing -- reading the chat, picking the next
// episode, anywhere else in the app -- was closed under you, by somebody else's
// action, on a machine you were not touching. And the party panel has had a "Watch
// the shared screen" button the whole time, so the takeover was not even the only
// way in; it just got there first and gave you no say.
//
// Now the stream is attached and ready, the panel offers it, and the overlay opens
// when you ask for it. reopenShareView() is that ask, and it was already written.
function attachShareStream(stream){
  const v=document.getElementById('shareVideo'),sv=document.getElementById('shareView');
  document.getElementById('shareTitle').textContent=(partyRoom&&partyRoom.title)?partyRoom.title:'Watch party';
  if(v){
    v.srcObject=stream;
    const tryPlay=()=>{const p=v.play&&v.play();if(p&&p.catch)p.catch(()=>{});};
    tryPlay();
    // iOS blocks autoplay (esp. with audio) → the first tap anywhere starts it
    sv.addEventListener('click',tryPlay);
    v.addEventListener('loadedmetadata',()=>{document.getElementById('shareWait').classList.add('gone');tryPlay();try{fitShare();}catch(e){}},{once:true});
    v.addEventListener('playing',()=>{document.getElementById('shareWait').classList.add('gone');},{once:true});
  }
  // Say it once, where it does not interrupt, and redraw the panel so the button
  // that opens it is there when you look.
  try{toast('Someone is sharing their screen. Open the party to watch.');}catch(e){}
  try{renderParty();}catch(e){}
  // Already watching the overlay when a new stream arrives (the host re-shared, or
  // reconnected)? Then keep it on screen rather than dropping you out of it.
  if(sv&&sv.classList.contains('on')){const p=v&&v.play&&v.play();if(p&&p.catch)p.catch(()=>{});}
  // The fit hint and fitShare() moved to reopenShareView(): both are about the
  // overlay being on screen, and nothing here puts it there any more.
}
// Make the presenter's screen as large as the VIEWER's screen allows.
//
// contain already uses every pixel it honestly can — but when a landscape stream
// meets a portrait phone, "honestly" means about a third of the display and two
// black bands. Rotating a quarter turn swaps which axis the stream's width runs
// along, and the same picture covers roughly three times the area with nothing
// cropped. Only when it genuinely helps: a big gain, both orientations, and the
// viewer can turn it off, because a rotated picture is a trade and not everyone
// wants it.
let _shRot=false;   // opt IN to the quarter turn; upright is the default
function shareGain(){
  const v=document.getElementById('shareVideo'),st=document.querySelector('#shareView .sh-stage');
  if(!v||!st||!v.videoWidth||!v.videoHeight)return null;
  const sw=st.clientWidth,sh=st.clientHeight; if(!sw||!sh)return null;
  const ar=v.videoWidth/v.videoHeight;
  // Area the picture actually occupies when fitted into a box, normally versus
  // with the box's axes swapped. Comparing areas is the honest measure of "does
  // turning it help" — comparing widths or heights alone gets it wrong.
  const fit=(bw,bh)=>{const s=Math.min(bw/ar,bh);return (s*ar)*s;};
  const normal=fit(sw,sh), rotated=fit(sh,sw);
  return {ar,normal,rotated,gain:normal>0?rotated/normal:1,sw,sh};
}
function fitShare(){
  const v=document.getElementById('shareVideo'); if(!v)return;
  const g=shareGain();
  const wrap=document.querySelector('#shareView .sh-stage');
  let btn=document.getElementById('shRotBtn');
  // Upright, at its own aspect, unless you ask otherwise.
  //
  // This used to turn the picture a quarter turn on its own whenever the maths said
  // the area would grow by a third. The maths is right -- rotating the BOX and
  // fitting the same picture into it really does use more of a portrait screen, and
  // nothing is stretched or cropped by it. It still arrives on its side. You tilt
  // your head, or you turn the phone, to watch something that was the right way up
  // before the app improved it, and the only way back was a pill that faded after
  // seven seconds.
  //
  // So the turn is offered rather than performed. object-fit:contain does the rest,
  // which is the whole of "proper aspect": the picture keeps its own shape and the
  // stage takes the letterbox.
  const worth = !!(g && g.gain >= 1.35);
  if(!worth){ v.classList.remove('sh-rot'); v.style.removeProperty('--rot-w'); v.style.removeProperty('--rot-h');
    if(btn)btn.remove(); _shRot=false; return; }
  if(_shRot){
    // Rotated, the video's box is the stage with its axes swapped.
    v.style.setProperty('--rot-w',g.sh+'px');
    v.style.setProperty('--rot-h',g.sw+'px');
    v.classList.add('sh-rot');
  }else{
    v.classList.remove('sh-rot'); v.style.removeProperty('--rot-w'); v.style.removeProperty('--rot-h');
  }
  if(!btn&&wrap){
    btn=document.createElement('button');btn.id='shRotBtn';btn.className='sh-rot-hint';
    btn.onclick=ev=>{ev.stopPropagation();_shRot=!_shRot;fitShare();};
    wrap.appendChild(btn);
  }
  // It is a control now, not a notice, so it does not fade out from under the only
  // way back. One pill, and it says which way it will go.
  if(btn)btn.innerHTML=icon('refresh')+'<span>'+(_shRot?'Turned · tap to put it upright':'Turn it to fill your screen')+'</span>';
}
try{
  window.addEventListener('resize',()=>{
    try{fitShare();}catch(e){}
    // Drag a window narrower with the pane open and it becomes a sheet; the
    // padding that made room for it has to go with it.
    try{
      const open=document.getElementById('detailSheet').classList.contains('on');
      document.documentElement.classList.toggle('two-pane',open&&twoPaneOK());
    }catch(e){}
  });
  window.addEventListener('orientationchange',()=>{setTimeout(()=>{try{fitShare();}catch(e){}},350);});
}catch(e){}
function hideShareView(){const v=document.getElementById('shareVideo');if(v)v.srcObject=null;const sw=document.getElementById('shareWait');if(sw)sw.classList.remove('gone');document.getElementById('shareView').classList.remove('on');}
function leaveShareView(){document.getElementById('shareView').classList.remove('on');}   // hide but keep the stream
function reopenShareView(){
  const v=document.getElementById('shareVideo');
  closeAll();document.getElementById('shareView').classList.add('on');
  // fitShare() used to run when the stream arrived, because that was also when the
  // overlay appeared. Those are two different moments now, and it belongs to this
  // one: it measures the viewer's screen against the stream, which is meaningless
  // until the overlay is actually on it.
  try{fitShare();}catch(e){}
  if(v&&v.srcObject){const p=v.play&&v.play();if(p&&p.catch)p.catch(()=>{});document.getElementById('shareWait').classList.add('gone');
    const hint=document.getElementById('shFitHint');if(hint){hint.textContent='Black screen? Tap once.';hint.style.opacity='1';setTimeout(()=>{hint.style.opacity='0';},5000);}}
  else{document.getElementById('shareWait').classList.remove('gone');setShareStatus('Waiting for the host’s video…');}   // no stream yet → show the spinner, not black
}
// On each state push: keep the mesh in sync with who's present and what's shared.
let _shareAskedAt=0,_turnToldFor='';
function rtcTick(room){
  const sharing=room.sharing||'',me=partyUid();
  if(localStream&&sharing===me){                         // I am the one on screen: link every viewer that is present
    const present=new Set(room.members.map(m=>m.uid));
    room.members.forEach(m=>{if(m.uid!==me&&!pcs[m.uid])pcConnectToViewer(m.uid);});
    Object.keys(pcs).forEach(uid=>{if(!present.has(uid))pcClose(uid);});   // viewer left → drop it
  }
  // My capture is still running but the room says it is not mine (I lost the race
  // to start, or the host removed me). Give the server a moment to catch up first.
  if(localStream&&sharing!==me&&Date.now()-_shareAskedAt>5000){
    localStream.getTracks().forEach(t=>t.stop());localStream=null;Object.keys(pcs).forEach(pcClose);
    try{toast('Your screen share stopped');}catch(e){}
  }
  if(!sharing&&partyPrevSharing){                        // sharing ended → tear down + close viewer
    Object.keys(pcs).forEach(pcClose);hideShareView();partySeenSig.clear();
  }
  // The line reserves the turn but cannot start it for you: the browser only opens
  // the screen picker from a tap on your own device. So say so, once per turn.
  const q=room.shareQueue||[];
  if(!sharing&&q[0]===me){if(_turnToldFor!==me+q.length){_turnToldFor=me+q.length;try{toast('Your turn. Tap Share your screen',6000);}catch(e){}}}
  else _turnToldFor='';
  partyPrevSharing=sharing;
}
// ── VOICE CHAT (WebRTC mesh audio — everyone hears everyone) ─────────────────
// A separate mesh from the screen-share: its own peer map (vpcs) and its own signal
// kinds (voffer/vanswer), so voice and screen never collide on the shared relay. To
// avoid glare, only the peer with the smaller uid offers; the other waits. Presence
// rides on room.voice (a list of uids currently in the voice channel).
let voiceOn=false,voiceStream=null,vpcs={},voiceMuted=false,camOn=false,callStreams={};
async function toggleVoice(withCam){
  if(voiceOn){leaveVoice();return;}
  try{if(_jitsiApi)leaveJitsi();}catch(e){}   // never both voice systems at once → no echo
  if(!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia)){toast('Calls are not supported here');return;}
  const audio={echoCancellation:true,noiseSuppression:true,autoGainControl:true};
  let s=null;
  if(withCam!==false){try{s=await navigator.mediaDevices.getUserMedia({audio,video:{width:{ideal:640},height:{ideal:480},frameRate:{ideal:24,max:30},facingMode:'user'}});}catch(e){s=null;}}
  if(!s){try{s=await navigator.mediaDevices.getUserMedia({audio,video:false});}
    catch{toast('Mic access denied. Allow the mic to join');return;}}
  voiceStream=s;voiceOn=true;voiceMuted=false;
  camOn=s.getVideoTracks().length>0;
  wsSend({t:'voice',on:true,cam:camOn});
  try{if(partyRoom)vrtcTick(partyRoom);}catch(e){}
  try{renderParty();}catch(e){}renderCallDock();
  toast(camOn?'You are in the call':'You are in the call, camera off');
}
// Camera on/off is the track's own switch, so nobody has to reconnect. A call
// joined without a camera has no video track to switch: rejoin with one.
async function toggleCam(){
  if(!voiceOn){return toggleVoice(true);}
  const vt=voiceStream&&voiceStream.getVideoTracks()[0];
  if(!vt){leaveVoice();return toggleVoice(true);}
  camOn=!vt.enabled;vt.enabled=camOn;
  wsSend({t:'voice',on:true,cam:camOn});
  try{renderParty();}catch(e){}renderCallDock();
}
function leaveVoice(){
  voiceOn=false;camOn=false;
  try{const t=document.getElementById('voiceTap');if(t)t.remove();}catch(e){}
  _voiceAudios=[];
  Object.keys(vpcs).forEach(vpcClose);
  if(voiceStream){voiceStream.getTracks().forEach(t=>t.stop());voiceStream=null;}
  if(partyActive())wsSend({t:'voice',on:false});
  try{renderParty();}catch(e){}renderCallDock();
}
function toggleMute(){
  if(!voiceStream)return;
  voiceMuted=!voiceMuted;
  voiceStream.getAudioTracks().forEach(t=>t.enabled=!voiceMuted);
  try{renderParty();}catch(e){}renderCallDock();
}
function vpcClose(uid){delete callStreams[uid];try{renderCallDock();}catch(e){}const pc=vpcs[uid];if(pc){try{if(pc._audio){pc._audio.srcObject=null;pc._audio.remove();pc._audio=null;}}catch(e){}try{pc.close();}catch(e){}delete vpcs[uid];}}
// Attach the remote mic to a real (hidden) <audio> in the DOM — a detached new Audio()
// often stays silent, especially on iOS Safari.
// Every remote voice stream lands here. Two things used to go wrong silently:
// display:none can stop a media element playing at all in some WebKit builds, and
// a rejected play() — which is what iOS does to audio that starts without a tap —
// was only written to the console. Both add up to "I can't hear him" with nothing
// on screen to say why.
let _voiceAudios=[];
function vpcAttach(pc,stream){try{
  const a=document.createElement('audio');a.autoplay=true;a.setAttribute('playsinline','');
  // Rendered, but zero-sized: kept out of the layout without display:none.
  a.style.cssText='position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-9999px';
  a.srcObject=stream;document.body.appendChild(a);
  _voiceAudios.push(a);
  const p=a.play&&a.play();
  if(p&&p.catch)p.catch(err=>{console.log('[voice] play() blocked: '+(err&&err.message));voiceNeedsTap();});
  pc._audio=a;console.log('[voice] remote audio attached');
}catch(e){console.log('[voice] attach error '+(e&&e.message));}}
// iOS won't start audio that nobody asked for. A tap is all it needs, so ask for
// one instead of leaving the call mute with no explanation.
function voiceNeedsTap(){
  if(document.getElementById('voiceTap'))return;
  const b=document.createElement('button');
  b.id='voiceTap';b.className='pk-btn prim';
  b.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:calc(var(--safe-b) + 88px);z-index:210;box-shadow:0 10px 30px rgba(0,0,0,.55)';
  b.textContent='Tap to hear everyone';
  b.onclick=()=>{
    _voiceAudios.forEach(a=>{try{const q=a.play&&a.play();if(q&&q.catch)q.catch(()=>{});}catch(e){}});
    b.remove();toast('Voice on');
  };
  document.body.appendChild(b);
}
async function vpcConnect(uid){                          // I offer (I hold the smaller uid)
  if(vpcs[uid]||!voiceStream)return;
  console.log('[voice] offering to '+uid);
  const pc=new RTCPeerConnection(await getRtcConfig());vpcs[uid]=pc;
  voiceStream.getTracks().forEach(t=>pc.addTrack(t,voiceStream));
  pc.ontrack=e=>{vpcAttach(pc,e.streams[0]);callStreams[uid]=e.streams[0];renderCallDock();};
  pc.onconnectionstatechange=()=>{if(['failed','closed','disconnected'].includes(pc.connectionState))vpcClose(uid);};
  try{const offer=await pc.createOffer();await pc.setLocalDescription(offer);await iceComplete(pc);
    wsSend({t:'signal',to:uid,kind:'voffer',data:pc.localDescription});}catch{vpcClose(uid);}
}
async function vpcHandleOffer(from,offer){               // they offered; I answer (only if I'm on voice)
  console.log('[voice] offer received from '+from+(voiceStream?'':' (ignored — not in voice)'));
  if(!voiceStream)return;
  vpcClose(from);
  const pc=new RTCPeerConnection(await getRtcConfig());vpcs[from]=pc;
  voiceStream.getTracks().forEach(t=>pc.addTrack(t,voiceStream));
  pc.ontrack=e=>{vpcAttach(pc,e.streams[0]);callStreams[from]=e.streams[0];renderCallDock();};
  pc.onconnectionstatechange=()=>{if(['failed','closed','disconnected'].includes(pc.connectionState))vpcClose(from);};
  try{await pc.setRemoteDescription(offer);const ans=await pc.createAnswer();await pc.setLocalDescription(ans);await iceComplete(pc);
    wsSend({t:'signal',to:from,kind:'vanswer',data:pc.localDescription});}catch{vpcClose(from);}
}
async function vpcHandleAnswer(from,answer){const pc=vpcs[from];if(pc&&!pc.currentRemoteDescription)try{await pc.setRemoteDescription(answer);}catch{}}
// On each room state: offer to the voice peers I should (smaller uid), drop those who left.
// The call dock: one floating strip of faces that stays on screen over the
// player, the way a FaceTime or Meet call stays with you while you do something
// else. Tiles are created once per person and reused, because rebuilding a
// <video> on every room update makes it flicker and drop frames.
let _dockOpen=true;
function renderCallDock(){
  let d=document.getElementById('callDock');
  if(!voiceOn||!partyActive()){if(d)d.remove();return;}
  if(!d){
    d=document.createElement('div');d.id='callDock';d.className='call-dock';
    d.innerHTML='<div class="cd-tiles" id="cdTiles"></div><div class="cd-bar" id="cdBar"></div>';
    document.body.appendChild(d);
  }
  d.classList.toggle('closed',!_dockOpen);
  const r=partyRoom||{},me=partyUid(),cams=new Set(r.cams||[]);
  const names={};(r.members||[]).forEach(m=>{names[m.uid]=m.name;});
  const want=[me].concat((r.voice||[]).filter(u=>u!==me&&names[u]));
  const box=d.querySelector('#cdTiles');
  [...box.children].forEach(t=>{if(!want.includes(t.dataset.uid))t.remove();});
  want.forEach(uid=>{
    let t=box.querySelector('[data-uid="'+uid+'"]');
    if(!t){
      t=document.createElement('div');t.className='cd-tile';t.dataset.uid=uid;
      t.innerHTML='<video muted playsinline autoplay></video><span class="cd-av"></span><span class="cd-nm"></span>';
      box.appendChild(t);
    }
    const mine=uid===me,v=t.querySelector('video');
    const stream=mine?voiceStream:callStreams[uid];
    const on=mine?camOn:cams.has(uid);
    if(v.srcObject!==stream){v.srcObject=stream||null;try{const q=v.play();if(q&&q.catch)q.catch(()=>{});}catch(e){}}
    t.classList.toggle('mine',mine);t.classList.toggle('off',!on||!stream);
    t.querySelector('.cd-av').textContent=((names[uid]||'?')[0]||'?').toUpperCase();
    t.querySelector('.cd-nm').textContent=mine?'You':(names[uid]||'');
  });
  const bar=d.querySelector('#cdBar');
  bar.innerHTML=`<button class="cd-b${voiceMuted?' off':''}" onclick="toggleMute()" aria-label="${voiceMuted?'Unmute':'Mute'}" aria-pressed="${voiceMuted}">${icon(voiceMuted?'mic-off':'mic')}</button>
    <button class="cd-b${camOn?'':' off'}" onclick="toggleCam()" aria-label="${camOn?'Turn camera off':'Turn camera on'}" aria-pressed="${camOn}">${icon(camOn?'video':'video-off')}</button>
    <button class="cd-b" onclick="_dockOpen=!_dockOpen;renderCallDock()" aria-label="${_dockOpen?'Hide faces':'Show faces'}">${icon(_dockOpen?'chevron-up':'users')}</button>
    <button class="cd-b leave" onclick="leaveVoice()" aria-label="Leave the call">${icon('x')}</button>`;
}
function vrtcTick(room){
  const me=partyUid(),voice=new Set(room.voice||[]);
  if(voiceOn)console.log('[voice] tick — on voice: ['+[...voice].join(',')+'] me='+me);
  if(voiceOn)voice.forEach(uid=>{if(uid!==me&&!vpcs[uid]&&me<uid)vpcConnect(uid);});
  Object.keys(vpcs).forEach(uid=>{if(!voiceOn||!voice.has(uid))vpcClose(uid);});
  try{renderCallDock();}catch(e){}
}
// ── Reliable A/V via embedded Jitsi Meet ─────────────────────────────────────
// Jitsi runs its own relay + forwarding servers, so cross-network voice and
// screen-share connect reliably for free — the piece our own P2P mesh can't do
// without a paid TURN. Stripped to mic + screen-share (no camera for now; add
// 'camera' to TOOLBAR_BUTTONS when it's time). Everyone in a WatchList party
// derives the same Jitsi room from the party code, so they land together.
let _jitsiApi=null,_jitsiLoading=false;
// Instances that allow BOTH anonymous rooms AND iframe embedding are rare: meet.jit.si
// forces a Google login, meet.ffmuc.net blocks embedding. jitsi.riot.im (Element's) has
// no frame-guard, so we can embed it right inside the party. Swappable if it changes.
const JITSI_HOST='jitsi.riot.im';
function jitsiRoom(){return 'WatchListParty'+(partyCode||'lobby')+'hz7k9x';}
function loadJitsiScript(cb){
  if(window.JitsiMeetExternalAPI){cb();return;}
  if(_jitsiLoading){const t=setInterval(()=>{if(window.JitsiMeetExternalAPI){clearInterval(t);cb();}},120);setTimeout(()=>clearInterval(t),9000);return;}
  _jitsiLoading=true;
  const s=document.createElement('script');s.src='https://'+JITSI_HOST+'/external_api.js';
  s.onload=()=>{if(window.JitsiMeetExternalAPI)cb();else toast('Couldn’t load the call');};
  s.onerror=()=>{_jitsiLoading=false;toast('Couldn’t load the call. Check your connection');};
  document.head.appendChild(s);
}
// ─── NATIVE CALL RENDERER ───────────────────────────────────────────────────
// The embed hands us one opaque rectangle, so the tiles inside it can't be
// styled — no borders, no per-person colour, no layout of our own. lib-jitsi-meet
// is the same service without the UI: we join the room ourselves and create each
// <video> element, so every tile is a real element in our DOM.
//
// It is also a great deal more to go wrong than an iframe, so every failure path
// — library, connection, join timeout, tracks — falls back to the embed. A visual
// upgrade must never be the reason a call doesn't happen.
const JITSI_NATIVE={
  lib:'https://jitsi.riot.im/libs/lib-jitsi-meet.min.js',
  domain:'meet.jitsi', muc:'muc.meet.jitsi',
  ws:'wss://meet.element.io/xmpp-websocket',
};
let _nat=null;                  // {conn,room,tracks,people}
let _natTried=false;
function nativeCallOn(){return !!(_nat&&_nat.room);}
function loadJitsiLib(){
  return new Promise((res,rej)=>{
    if(window.JitsiMeetJS)return res();
    const el=document.createElement('script');el.src=JITSI_NATIVE.lib;
    el.onload=()=>window.JitsiMeetJS?res():rej(new Error('no JitsiMeetJS'));
    el.onerror=()=>rej(new Error('lib load failed'));
    document.head.appendChild(el);
  });
}
function natPersonColor(name){return friendColor(name||'?');}
function renderNativeTiles(){
  const wrap=document.getElementById('jitsiFrame'); if(!wrap||!_nat)return;
  let grid=document.getElementById('callTiles');
  if(!grid){wrap.innerHTML='<div id="callTiles" class="call-tiles"></div>';grid=document.getElementById('callTiles');}
  const want=new Map();
  want.set('local',{id:'local',name:(partyName()||'You')+' (you)',local:true});
  (_nat.people||[]).forEach(p=>want.set(p.id,p));
  // Reuse tiles rather than rebuilding: re-creating a <video> drops its stream.
  [...grid.children].forEach(el=>{if(!want.has(el.dataset.pid))el.remove();});
  want.forEach(p=>{
    let t=grid.querySelector(`[data-pid="${CSS.escape(p.id)}"]`);
    if(!t){
      t=document.createElement('div');t.className='call-tile';t.dataset.pid=p.id;
      t.innerHTML='<video autoplay playsinline'+(p.local?' muted':'')+'></video><span class="call-tile-name"></span>';
      grid.appendChild(t);
    }
    t.style.setProperty('--who',natPersonColor(p.name));
    t.classList.toggle('talking',_nat.speaker===p.id);
    t.classList.toggle('mirrored',p.local?_callMirror:!!_mirrorOf[p.id]);
    if(p.local)_callBtn('callMirrorBtn',_callMirror);
    t.classList.toggle('novideo',!t.querySelector('video').srcObject);
    const nm=t.querySelector('.call-tile-name'); if(nm)nm.textContent=p.name||'Someone';
  });
  grid.classList.toggle('speaker',!_callGrid);
}
function natAttach(track){
  if(!_nat)return;
  const pid=track.isLocal()?'local':track.getParticipantId();
  renderNativeTiles();
  const tile=document.querySelector(`#callTiles [data-pid="${CSS.escape(pid)}"]`); if(!tile)return;
  if(track.getType()==='video'){
    const v=tile.querySelector('video'); try{track.attach(v);}catch(e){}
    tile.classList.remove('novideo');
  }else if(!track.isLocal()){
    let a=tile.querySelector('audio');
    if(!a){a=document.createElement('audio');a.autoplay=true;tile.appendChild(a);}
    try{track.attach(a);}catch(e){}
  }
}
async function openNativeCall(){
  // Guards this attempt only. It used to latch for the whole page session, so
  // leaving a call and starting another silently dropped you onto the embed —
  // which is why the pre-join screen reappeared after the first call.
  if(_natTried)throw new Error('attempt already in flight');
  _natTried=true;
  await loadJitsiLib();
  const J=window.JitsiMeetJS;
  try{J.setLogLevel(J.logLevels.ERROR);}catch(e){}
  J.init({disableAudioLevels:false});
  const roomName=jitsiRoom().toLowerCase();
  const conn=new J.JitsiConnection(null,null,{
    hosts:{domain:JITSI_NATIVE.domain,muc:JITSI_NATIVE.muc},
    serviceUrl:JITSI_NATIVE.ws+'?room='+encodeURIComponent(roomName),
    clientNode:'http://jitsi.org/jitsimeet',
  });
  const E=J.events;
  await new Promise((res,rej)=>{
    const t=setTimeout(()=>rej(new Error('connect timeout')),9000);
    conn.addEventListener(E.connection.CONNECTION_ESTABLISHED,()=>{clearTimeout(t);res();});
    conn.addEventListener(E.connection.CONNECTION_FAILED,()=>{clearTimeout(t);rej(new Error('connection failed'));});
    conn.connect();
  });
  const room=conn.initJitsiConference(roomName,{p2p:{enabled:true}});
  _nat={conn,room,tracks:[],people:[],speaker:''};
  const refresh=()=>{
    _nat.people=room.getParticipants().map(p=>({id:p.getId(),name:p.getDisplayName()||'Someone'}));
    _callNames={}; _nat.people.forEach(p=>{_callNames[p.id]=p.name;});
    _callSpeaker=_nat.speaker; renderCallStatus(); renderNativeTiles();
  };
  room.on(E.conference.TRACK_ADDED,t=>{if(!t.isLocal())natAttach(t);});
  room.on(E.conference.TRACK_REMOVED,()=>renderNativeTiles());
  room.on(E.conference.USER_JOINED,refresh);
  room.on(E.conference.USER_LEFT,refresh);
  room.on(E.conference.DISPLAY_NAME_CHANGED,refresh);
  room.on(E.conference.DOMINANT_SPEAKER_CHANGED,id=>{_nat.speaker=id;refresh();});
  // Someone flipped their own camera — mirror their tile here to match.
  room.on(E.conference.PARTICIPANT_PROPERTY_CHANGED,(p,key,_old,val)=>{
    if(key!=='wlMirror')return;
    try{_mirrorOf[p.getId()]=(val==='1');}catch(e){}
    applyMirrorClasses();
  });
  room.setDisplayName(partyName()||'Guest');
  try{room.setLocalParticipantProperty('wlMirror',_callMirror?'1':'0');}catch(e){}   // so late joiners see it right
  await new Promise((res,rej)=>{
    const t=setTimeout(()=>rej(new Error('join timeout')),9000);
    room.on(E.conference.CONFERENCE_JOINED,()=>{clearTimeout(t);res();});
    room.join();
  });
  // Mic only to start, exactly like the embed did.
  try{
    const local=await J.createLocalTracks({devices:['audio']});
    local.forEach(t=>{_nat.tracks.push(t);room.addTrack(t);});
  }catch(e){}
  _callMic=true;_callCam=false;_callShare=false;
  syncShareBtn();
  refresh();
  _natTried=false;               // joined — free the guard for the next call
  return true;
}
function closeNativeCall(){
  _natTried=false;               // a new call gets a fresh attempt at our renderer
  if(!_nat)return;
  try{(_nat.tracks||[]).forEach(t=>{try{t.dispose();}catch(e){}});}catch(e){}
  try{_nat.room&&_nat.room.leave();}catch(e){}
  try{_nat.conn&&_nat.conn.disconnect();}catch(e){}
  _nat=null;
  const f=document.getElementById('jitsiFrame'); if(f)f.innerHTML='';
}
function openJitsi(){
  if(!partyActive()){toast('Start or join a party first');return;}
  try{if(voiceOn)leaveVoice();}catch(e){}   // never both voice systems at once → no echo
  try{if(!document.getElementById('partySheet').classList.contains('on'))openSheet('partySheet');}catch(e){}
  const mount=document.getElementById('partyCallMount');if(!mount)return;
  mount.style.display='';
  try{mount.scrollIntoView({block:'start',behavior:_scrollBehavior()});}catch(e){}
  if(_jitsiApi||nativeCallOn())return;   // already in the call → just make sure it's shown
  // Deliberately NOT switching to the embed when capture is missing: the embed
  // runs in the same WebKit, so it cannot capture either. Sending anyone there
  // would cost them the custom tiles and gain nothing at all.
  openNativeCall().then(()=>{
    try{if(document.getElementById('partySheet').classList.contains('on'))renderParty();}catch(e){}
  }).catch(err=>{
    try{console.warn('[WatchList] native call unavailable, using the embed:',err&&err.message);}catch(e){}
    _natTried=false;
    closeNativeCall();
    openEmbedCall();
  });
}
function openEmbedCall(){
  const mount=document.getElementById('partyCallMount');if(!mount)return;
  mount.style.display='';
  if(_jitsiApi)return;
  loadJitsiScript(()=>{
    if(_jitsiApi)return;
    const frame=document.getElementById('jitsiFrame');if(frame)frame.innerHTML='';
    try{
      _jitsiApi=new JitsiMeetExternalAPI(JITSI_HOST,{
        roomName:jitsiRoom(),parentNode:frame,width:'100%',height:'100%',
        userInfo:{displayName:partyName()||'Guest'},
        // prejoinPageEnabled was renamed; current builds read prejoinConfig, so the old
// flag alone left the "Join meeting" screen sitting inside our panel.
        // channelLastN is the whole reason a shared screen vanished the moment the
        // presenter stopped talking. Jitsi's default is to forward video only for
        // the dominant speaker and the last N people who spoke — sensible for a
        // meeting of talking heads, and exactly wrong for a watch party, where
        // the one video that must never stop belongs to whoever is silent
        // because they are watching. -1 means "everyone, always".
        //
        // Layer suspension is the same failure one level down: it drops a video
        // track that Jitsi thinks nobody is looking at. In a party the shared
        // screen IS what everybody is looking at.
        configOverwrite:{
          channelLastN:-1,
          enableLayerSuspension:false,
          // Jitsi's defaults are tuned for faces in a grid. A shared screen wants
          // resolution held and a lower frame rate, not the reverse.
          resolution:1080,
          constraints:{video:{height:{ideal:1080,max:1440,min:540}}},
          desktopSharingFrameRate:{min:15,max:30},
          videoQuality:{maxBitratesVideo:{low:300000,standard:1500000,high:5000000}},
          disableSimulcast:true,
          startWithVideoMuted:true,prejoinPageEnabled:false,prejoinConfig:{enabled:false},
          disableDeepLinking:true,disableInviteFunctions:true,requireDisplayName:false,startWithAudioMuted:false
        },
        // Our bar drives the call, so Jitsi's toolbar is redundant chrome in a
        // panel this small — keep tile view only, and drop the branding.
        interfaceConfigOverwrite:{TOOLBAR_BUTTONS:[],MOBILE_APP_PROMO:false,SHOW_JITSI_WATERMARK:false,SHOW_WATERMARK_FOR_GUESTS:false,SHOW_CHROME_EXTENSION_BANNER:false,DISABLE_JOIN_LEAVE_NOTIFICATIONS:true,HIDE_INVITE_MORE_HEADER:true,DEFAULT_BACKGROUND:'#0d0d0f',DISABLE_VIDEO_BACKGROUND:true,TILE_VIEW_MAX_COLUMNS:3}
      });
      _jitsiApi.addEventListener('readyToClose',leaveJitsi);
      // A raised hand nobody else can see is just a button. Say it out loud once,
      // for everyone, which is the whole reason to raise one.
      try{
        _jitsiApi.addEventListener('raiseHandUpdated',e=>{
          try{
            if(e&&e.handRaised&&e.id&&e.id!==_jitsiMyId)toast('Someone raised their hand',4000);
          }catch(_){}
        });
      }catch(e){}
      // And make the shared screen the big video, rather than whoever spoke last.
      // Without this the layout still follows the talking, so the screen is
      // present but relegated to a thumbnail the moment someone says something.
      try{
        _jitsiApi.addEventListener('contentSharingParticipantsChanged',e=>{
          const ids=(e&&(e.data||e.participants))||[];
          const id=Array.isArray(ids)?ids[0]:ids;
          if(!id)return;
          try{_jitsiApi.pinParticipant(id);}catch(_){}
          try{_jitsiApi.setLargeVideoParticipant(id);}catch(_){}
          try{_jitsiApi.executeCommand('setTileView',false);}catch(_){}
        });
      }catch(e){}
      // Presence and speaking state, so our own bar can say something useful.
      try{
        _callNames={};_callSpeaker='';renderCallStatus();
        _jitsiApi.addEventListener('participantJoined',e=>{_callNames[e.id]=e.displayName||'Someone';renderCallStatus();});
        _jitsiApi.addEventListener('participantLeft',e=>{delete _callNames[e.id];if(_callSpeaker===e.id)_callSpeaker='';renderCallStatus();});
        _jitsiApi.addEventListener('dominantSpeakerChanged',e=>{_callSpeaker=e.id||'';renderCallStatus();});
        // Keep our own id: raiseHandUpdated fires for everyone including us, and
        // announcing your own raised hand back to you is noise.
        _jitsiApi.addEventListener('videoConferenceJoined',e=>{_jitsiMyId=(e&&e.id)||'';_callMic=true;_callCam=false;_callShare=false;_handUp=false;syncShareBtn();renderCallStatus();});
        _jitsiApi.addEventListener('audioMuteStatusChanged',e=>{_callMic=!e.muted;const b=document.getElementById('callMicBtn');if(b){b.innerHTML=icon(_callMic?'mic':'mic-off');b.classList.toggle('off',!_callMic);}});
        _jitsiApi.addEventListener('videoMuteStatusChanged',e=>{_callCam=!e.muted;_callBtn('callCamBtn',_callCam);});
        _jitsiApi.addEventListener('screenSharingStatusChanged',e=>{_callShare=!!e.on;_callBtn('callShareBtn',_callShare);});
        _jitsiApi.addEventListener('tileViewChanged',e=>{_callGrid=!!e.enabled;_callBtn('callGridBtn',_callGrid);});
      }catch(e){}
      try{if(document.getElementById('partySheet').classList.contains('on'))renderParty();}catch(e){}   // float chat under the call
    }catch(e){toast('Call failed to start');leaveJitsi();}
  });
}
function hideJitsi(){}   // no separate view now — the call lives in the party sheet
