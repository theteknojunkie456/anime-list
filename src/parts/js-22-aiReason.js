// Say which of these it actually is. "Check your key" is right for exactly one
// of them and useless for the rest.
function aiReason(e){
  if(e===NO_KEY)return '';
  if(e&&e.unknownKey)return 'That key isn\u2019t one this app recognises. Google AI Studio keys start AIza, Groq gsk_, OpenRouter sk-or-, Claude sk-ant-.';
  const st=e&&e.status, d=String((e&&(e.detail||e.message))||'');
  if(st===401||st===403)return 'Your AI key was rejected — it may have been revoked or copied incompletely.';
  if(st===429){
    const p=aiProvider();
    // Groq and OpenRouter meter words per minute, and the chat sends the whole
    // list every time — on a long list that is a 429 every other question, which
    // looks like a broken app rather than a small allowance.
    return 'Rate limited by the AI provider. Wait a minute and try again.'+
      ((p==='groq'||p==='openrouter')?' If it keeps happening, a free Google AI Studio key (AIza\u2026) has far more room for a list this size.':'');
  }
  if(st===402||/quota|credit|billing/i.test(d))return 'That key is out of credit or quota.';
  if(modelRejected(e))return 'The AI model was retired and no fallback worked. Nothing you did wrong.';
  if(st>=500)return 'The AI provider is having problems. Try again shortly.';
  if(!st)return 'Couldn\u2019t reach the AI provider — check your connection.';
  return d?('AI provider said: '+d.slice(0,140)):('AI error '+st);
}
function aiErrorHTML(e){
  return e===NO_KEY
    ?'This needs a free AI key. Tap the <b>AI</b> tab (bottom bar) → <b>Add a free key</b> — it walks you through getting one from Google AI Studio in about two minutes. The key stays on this device only.'
    :escH(aiReason(e));
}
// Every provider explains itself in the response BODY; throwing away everything
// but the status is how "your model was retired" and "you're rate limited" both
// became "check your key" — advice that fixes neither and sends you hunting for
// a problem you don't have.
async function aiFail(res){
  let detail='';
  try{
    const t=(await res.text()).slice(0,600);
    try{const j=JSON.parse(t);detail=(j.error&&(j.error.message||j.error.code))||j.message||'';}
    catch(e){detail=t;}
  }catch(e){}
  const err=new Error(detail||('API '+res.status));
  err.status=res.status; err.detail=detail;
  return err;
}
// Providers retire models on their own schedule, and a hardcoded name turns into
// a dead app the day they do. If the model is the thing being rejected, try the
// next one instead of blaming the key.
// Gemini and Claude had no chain at all — the fallback only ever covered the two
// OpenAI-compatible hosts. That was survivable while Groq was the recommendation;
// it is not now that Gemini is, because one retirement at Google would take the
// AI features out for everyone we sent there.
const AI_EXTRA={
  groq:['llama-3.3-70b-versatile','llama-3.1-8b-instant'],
  openrouter:['meta-llama/llama-3.1-8b-instruct:free'],
  gemini:['gemini-2.5-flash-lite'],
  claude:['claude-haiku-4-5-20251001'],
};
// Whatever they picked comes first, then the rest of that provider's list, then
// the spares. Picking a model in Settings used to change the chat and nothing
// else: recommendations, ranking, Insight and autofill all ran on a hardcoded
// name regardless of the choice.
function modelChain(prov){
  const seen=new Set(),out=[];
  for(const m of [getModel()].concat(AI_MODELS[prov]||[],AI_EXTRA[prov]||[]))
    if(m&&!seen.has(m)){seen.add(m);out.push(m);}
  // Your own endpoint has no fallbacks to fall back to. An empty chain would
  // loop zero times and throw `null`, which reads as nothing happening at all.
  if(!out.length&&prov==='custom'){
    const e=new Error('no model set');e.detail='Set a model name for your endpoint in the AI Key sheet.';throw e;
  }
  return out;
}
function modelRejected(err){
  const d=String(err&&err.detail||'').toLowerCase();
  return (err&&(err.status===404||err.status===400))&&
    /model|decommission|deprecat|not found|does not exist|unsupported/.test(d);
}
// People paste the root ("https://api.manifest.build"), the version prefix
// (".../v1") or the whole endpoint (".../v1/chat/completions"). All three mean
// the same thing, so all three work.
function aiChatURL(){
  let u=aiBaseURL().replace(/\/+$/,'');
  if(!u)return '';
  if(/\/chat\/completions$/.test(u))return u;
  if(/\/v\d+$/.test(u))return u+'/chat/completions';
  return u+'/v1/chat/completions';
}
async function callOpenAICompat(url,key,models,prompt){
  const chain=Array.isArray(models)?models:[models];
  let last=null;
  for(const m of chain){
    const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+key},body:JSON.stringify({model:m,max_tokens:1000,messages:[{role:'user',content:prompt}]})});
    if(res.ok){
      const data=await res.json();
      return data.choices?.[0]?.message?.content||'No response.';
    }
    last=await aiFail(res);
    if(!modelRejected(last))throw last;      // a real failure — don't burn the other models on it
  }
  throw last;
}
function unknownKeyErr(){
  const e=new Error('unrecognised key');e.unknownKey=true;return e;
}
// A borrowed budget, spent where the key is. Someone who arrived through a
// setup kit has AI working without ever having been given a key — the prompt
// goes to the worker, the worker holds the sender's key and the count, and the
// moment the budget is gone this falls through to the normal path and asks for
// a key of their own. Their OWN key always wins: once they have one, this is
// never consulted again and the call goes straight to the provider as before.
function aiBorrowed(){try{return localStorage.getItem('wl_ai_borrowed')==='1';}catch{return false;}}
function aiBorrowStop(){try{localStorage.removeItem('wl_ai_borrowed');}catch(e){}}
async function callAIBorrowed(prompt){
  const r=await fetch(NOTIFY_URL+'/ai',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({dev:wlDevice(),prompt})});
  const d=await r.json().catch(()=>null);
  if(d&&d.ok)return d.text||'No response.';
  // Out of requests is not an error to retry — it is the end of the loan, and
  // the app should stop pretending it has AI until they bring a key.
  if(d&&(d.error==='spent'||d.error==='no budget')){aiBorrowStop();throw NO_KEY;}
  throw new Error((d&&d.error)||'The shared AI is not answering right now.');
}
async function callAI(prompt){
  const key=getKey();
  if(!key&&aiBorrowed())return callAIBorrowed(prompt);
  if(!key)throw NO_KEY;
  const prov=aiProvider();
  if(!prov)throw unknownKeyErr();
  const chain=modelChain(prov);
  if(prov==='custom')     return callOpenAICompat(aiChatURL(),key,chain,prompt);
  if(prov==='groq')       return callOpenAICompat('https://api.groq.com/openai/v1/chat/completions',key,chain,prompt);
  if(prov==='openrouter') return callOpenAICompat('https://openrouter.ai/api/v1/chat/completions',key,chain,prompt);
  let last=null;
  for(const m of chain){
    let res,text;
    if(prov==='gemini'){
      res=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+m+':generateContent',{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{maxOutputTokens:1000}})});
      if(res.ok){const d=await res.json();text=d.candidates?.[0]?.content?.parts?.[0]?.text;}
    }else{
      res=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'Content-Type':'application/json','x-api-key':key,'anthropic-version':'2023-06-01','anthropic-dangerous-direct-browser-access':'true'},body:JSON.stringify({model:m,max_tokens:1000,messages:[{role:'user',content:prompt}]})});
      if(res.ok){const d=await res.json();text=d.content?.[0]?.text;}
    }
    if(res.ok)return text||'No response.';
    last=await aiFail(res);
    if(!modelRejected(last))throw last;   // a real failure — don't burn the other models on it
  }
  throw last;
}
function setLoading(btnId,respId,on){
  const btn=document.getElementById(btnId),resp=document.getElementById(respId);
  btn.classList.toggle('loading',on);
  if(on){resp.className='ai-resp on';resp.innerHTML=`Thinking<span class="dots"><span>.</span><span>.</span><span>.</span></span>`;}
}
async function runRecommend(){
  const pref=document.getElementById('recPrompt').value.trim();
  setLoading('recBtn','recResp',true);
  try{
    // Follow the side they're on. Recommending anime to someone looking at
    // their manga list was the old behaviour, and no amount of prompt polish
    // fixes an answer that's about the wrong medium.
    const isRead=viewKind==='read';
    const noun=isRead?'manga / manhwa / webtoons':'shows';
    const text=await callAI(`${listSummary({kind:isRead?'read':'watch'})}

Recommend 4-5 ${noun} I should ${isRead?'read':'watch'} next${pref?` (preference: ${pref})`:''}.

Use the detail you've been given, not just the titles: my own ratings are the strongest signal, favourites next, then the genres I keep returning to. Say why each fits MY list specifically — name the title of mine it follows from. Skip anything already listed above, and don't recommend ${isRead?'anime adaptations of things I already read':'manga; these are shows to watch'}.

Format each as:
**[Title]** — [one or two sentences, referencing a specific title of mine]`);
    const r=document.getElementById('recResp');r.className='ai-resp on';
    r.innerHTML=`<div class="ai-badge">${icon('sparkles')} Recommendations</div>${text.replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>').replace(/\n/g,'<br>')}`;
  }catch(e){const r=document.getElementById('recResp');r.className='ai-resp on';r.innerHTML=aiErrorHTML(e);}
  document.getElementById('recBtn').classList.remove('loading');
}
let chatHistory=[];
try{chatHistory=JSON.parse(localStorage.getItem('chat_hist')||'[]');if(!Array.isArray(chatHistory))chatHistory=[];}catch{chatHistory=[];}
// 40 messages was ~20 exchanges — long enough to feel continuous, short enough
// that a long session quietly forgets its own beginning. Doubled.
function saveChat(){try{localStorage.setItem('chat_hist',JSON.stringify(chatHistory.slice(-80)));}catch{}}
// What the assistant knows and how it should behave. The old version handed it a
// flat list of titles and told it to be concise — which is exactly how you get
// something that answers like a search box. A conversation needs three things it
// didn't have: specifics worth reacting to, permission to have opinions, and a
// reason to ask something back.
// ─── TASTE — what the list already knows about you ──────────────────────────
// Everything downstream of this used to run on assumptions that were true of
// people in general and possibly false of you: that short shows are easier to
// finish, that a high community score is a recommendation. Your own history says
// which of those hold. Finished vs dropped is a real verdict on a real title,
// and there are years of them sitting in the list unread.
//
// Every figure here is gated on a sample size. A profile built from four titles
// is a horoscope, so below the threshold the fields simply aren't there and the
// callers fall back to the generic behaviour rather than acting confidently on
// noise.
const TASTE_MIN=6;          // finished + dropped, before any of this is claimed
const TASTE_GENRE_MIN=3;    // titles carrying a genre before it's characterised
function _lenBucket(n){return n<=13?'short':n<=26?'standard':n<=60?'long':'very long';}
function tasteProfile(){
  const w=anime.filter(a=>kindOf(a)==='watch');
  const fin=w.filter(a=>a.status==='finished'), drop=w.filter(a=>a.status==='dropped');
  const decided=fin.length+drop.length;
  const out={n:decided,confident:decided>=TASTE_MIN};
  if(!out.confident)return out;

  out.completion=Math.round(fin.length/decided*100);

  // Which lengths actually get finished — not which ones are shorter.
  const len={};
  const add=(a,k)=>{const n=a.epTotal||0;if(!n)return;const b=_lenBucket(n);(len[b]=len[b]||{fin:0,drop:0})[k]++;};
  fin.forEach(a=>add(a,'fin'));drop.forEach(a=>add(a,'drop'));
  out.byLength={};
  Object.keys(len).forEach(b=>{const t=len[b].fin+len[b].drop;if(t>=3)out.byLength[b]=Math.round(len[b].fin/t*100);});

  // Where the bail happens, when it happens at all.
  const pts=drop.map(a=>a.epTotal?(a.ep||0)/a.epTotal:null).filter(x=>x!=null&&x>0).sort((x,y)=>x-y);
  if(pts.length>=3)out.bailsAt=Math.round(pts[Math.floor(pts.length/2)]*100);
  const eps=drop.map(a=>a.ep||0).filter(n=>n>0).sort((x,y)=>x-y);
  if(eps.length>=3)out.bailsByEp=eps[Math.floor(eps.length/2)];

  // Genre affinity from outcomes, not from what's most numerous.
  const score={},count={};
  w.forEach(a=>{
    let wt=a.status==='finished'?2:a.status==='watching'?1:a.status==='dropped'?-2:0;
    if(a.fav)wt+=1.5;
    if(a.rating)wt+=(a.rating-3)*0.5;      // ratings are out of 5; 3 is neutral
    genresOf(a).forEach(k=>{
      score[k]=(score[k]||0)+wt;count[k]=(count[k]||0)+1;
    });
  });
  const rated=Object.keys(score).filter(k=>count[k]>=TASTE_GENRE_MIN)
    .map(k=>({k,v:score[k]/count[k]})).sort((x,y)=>y.v-x.v);
  out.genreScores={};rated.forEach(r=>{out.genreScores[r.k]=+r.v.toFixed(2);});
  out.loves=rated.filter(r=>r.v>0.6).slice(0,4).map(r=>r.k);
  out.avoids=rated.filter(r=>r.v<-0.4).slice(-3).map(r=>r.k).reverse();

  // Do they agree with the crowd, or not?
  const pairs=w.filter(a=>a.rating&&a.aniScore);
  if(pairs.length>=5){
    const d=pairs.reduce((t,a)=>t+(a.rating*20-a.aniScore),0)/pairs.length;
    if(Math.abs(d)>=6)out.crowd=d>0?'rates things higher than AniList does':'rates things lower than AniList does';
  }
  return out;
}
// One short paragraph, because it rides in the system prompt of every message.
function tasteLine(){
  const t=tasteProfile();
  if(!t.confident)return '';
  const bits=[];
  bits.push(`finishes ${t.completion}% of what they decide on (${t.n} decided)`);
  const best=Object.keys(t.byLength||{}).sort((a,b)=>t.byLength[b]-t.byLength[a]);
  if(best.length)bits.push('by length: '+best.map(b=>`${b} ${t.byLength[b]}%`).join(', '));
  if(t.bailsByEp)bits.push(`when they drop something it's usually around episode ${t.bailsByEp}`);
  if(t.loves&&t.loves.length)bits.push('sticks with: '+t.loves.join(', '));
  if(t.avoids&&t.avoids.length)bits.push('tends to abandon: '+t.avoids.join(', '));
  if(t.crowd)bits.push(t.crowd);
  return 'TASTE (measured from their own finished/dropped history, not stated preferences): '+bits.join('; ')+'.';
}
// How well a candidate fits the measured profile. Returns 0 when there isn't
// enough history to say — the generic scoring stands on its own.
function tasteFit(a){
  const t=tasteProfile();
  if(!t.confident)return 0;
  let sc=0;
  const gs=t.genreScores||{};
  const gl=genresOf(a);
  if(gl.length){
    const vals=gl.map(k=>gs[k]).filter(v=>typeof v==='number');
    if(vals.length)sc+=Math.max(-1.2,Math.min(1.2,vals.reduce((x,y)=>x+y,0)/vals.length));
  }
  const n=a.epTotal||0;
  if(n&&t.byLength){
    const r=t.byLength[_lenBucket(n)];
    if(typeof r==='number')sc+=(r-50)/60;      // 80% finished → +0.5; 20% → -0.5
  }
  return sc;
}
function chatContext(){
  const line=a=>a.title+(a.genre?' ['+a.genre+']':'')+(a.rating?' — rated '+a.rating+'/5':'');
  const g=(kind,st)=>anime.filter(a=>kindOf(a)===kind&&a.status===st);
  // Bounded. This goes in the system prompt of EVERY chat message, so an
  // unbounded finished list meant a long-time user paid for their whole history
  // on each turn — slow on a free key, and refused outright once it exceeded the
  // context. Rated and favourite titles carry the taste, so they survive first.
  const names=l=>{
    if(!l.length)return 'nothing yet';
    const ranked=l.slice().sort((x,y)=>((y.fav?2:0)+(y.rating||0))-((x.fav?2:0)+(x.rating||0))||(y.upd||0)-(x.upd||0));
    const shown=ranked.slice(0,40), extra=l.length-shown.length;
    return shown.map(line).join('; ')+(extra>0?`; … and ${extra} more`:'');
  };

  // Mid-watch progress is the most conversational fact there is — "you're four
  // episodes from the end of X" is something a friend would know and a bot wouldn't.
  const inProgress=g('watch','watching').filter(a=>a.epTotal).map(a=>{
    const left=Math.max(0,(a.epTotal||0)-(a.ep||0));
    return `${a.title}: episode ${a.ep||0} of ${a.epTotal}${left?` (${left} left)`:' (finale next)'}`;
  }).join('; ');

  // Recently touched, so it can pick up where the last conversation left off.
  const recent=[...anime].filter(a=>a.upd).sort((x,y)=>y.upd-x.upd).slice(0,6)
    .map(a=>`${a.title} (${(STATUS_META[a.status]||{}).label||a.status})`).join('; ');

  // Taste, derived rather than asked for.
  const loved=anime.filter(a=>(a.rating||0)>=4).map(a=>a.title);
  const dropped=g('watch','dropped').map(a=>a.title);
  const genreCount={};
  anime.forEach(a=>{if((a.rating||0)>=4)String(a.genre||'').split(/[,/]/).forEach(x=>{x=x.trim();if(x)genreCount[x]=(genreCount[x]||0)+1;});});
  const favGenres=Object.entries(genreCount).sort((a,b)=>b[1]-a[1]).slice(0,4).map(e=>e[0]).join(', ');

  // Airing this week, so "what's out" needs no lookup.
  const now=Date.now(),wk=now+7*86400000;
  const airing=anime.filter(a=>a.airAt&&a.airAt*1000>now&&a.airAt*1000<wk)
    .sort((x,y)=>x.airAt-y.airAt)
    .map(a=>`${a.title} ep ${a.airEp||'?'} on ${new Date(a.airAt*1000).toLocaleDateString([],{weekday:'long'})}`).join('; ');

  const hour=new Date().getHours();
  const partOfDay=hour<5?'the middle of the night':hour<12?'morning':hour<17?'afternoon':hour<22?'evening':'late night';
  const me=(typeof myFriendName==='function'&&myFriendName())||'';

  return [
`You are the user's anime and manga companion, living inside their own WatchList app. You are not a search engine and not a customer-service bot — you are the friend who has actually seen this stuff and remembers what they thought of it.`,
`How to talk:`,
`• Have opinions. If something they loved is overrated, or something they dropped deserves a second chance, say so and say why. Hedging on everything is what makes an assistant feel hollow.`,
`• Match their length. A one-line question gets a one-line answer. A real question gets a real answer. Never pad, never bullet-point something that wants a sentence.`,
`• React to specifics before answering. They are four episodes from a finale; they rated something 2/5. Notice it.`,
`• Ask something back when you genuinely want to know — not as a habit, and never more than one question at a time.`,
`• Remember this conversation. Earlier messages are yours to build on; don't reintroduce yourself or restate what they just told you.`,
`• No spoilers past where they've actually got to, unless they ask.`,
`• Light markdown only where it earns its place. Prose by default.`,
`• If they just want to chat about something and not be recommended anything, do that.`,
me?`You are talking to ${me}.`:'',
`It is currently ${partOfDay} on ${new Date().toLocaleDateString([],{weekday:'long',month:'long',day:'numeric'})}.`,
``,
inProgress?`PART-WAY THROUGH: ${inProgress}`:'',
recent?`LAST TOUCHED: ${recent}`:'',
airing?`AIRING THIS WEEK: ${airing}`:'',
favGenres?`GENRES THEY RATE HIGHEST: ${favGenres}`:'',
tasteLine(),
loved.length?`RATED 4+ : ${loved.join('; ')}`:'',
dropped.length?`DROPPED (do not recommend these): ${dropped.join('; ')}`:'',
`WATCHING: ${names(g('watch','watching'))}`,
`PLAN TO WATCH: ${names(g('watch','plan'))}`,
`FINISHED: ${names(g('watch','finished'))}`,
`READING: ${names(g('read','watching'))}`,
`PLAN TO READ: ${names(g('read','plan'))}`,
`FINISHED READING: ${names(g('read','finished'))}`,
`When suggesting something new, prefer what they haven't got, lean on the patterns above, and never suggest anything on the dropped list.`,
  ].filter(Boolean).join('\n');
}
function mdToHtml(t){
  let s=schEsc(t);
  s=s.replace(/```([\s\S]*?)```/g,(m,c)=>'<pre class="chat-pre">'+c.trim()+'</pre>');
  s=s.replace(/`([^`]+)`/g,'<code>$1</code>');
  s=s.replace(/^#{1,4}\s+(.+)$/gm,'<strong>$1</strong>');
  s=s.replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>');
  s=s.replace(/(^|[^*])\*(?!\*)([^*\n]+?)\*/g,'$1<em>$2</em>');
  s=s.replace(/(?:^|\n)((?:\s*[-*]\s.+(?:\n|$))+)/g,(m,blk)=>'\n<ul class="chat-ul">'+blk.trim().split(/\n/).map(l=>'<li>'+l.replace(/^\s*[-*]\s/,'').trim()+'</li>').join('')+'</ul>');
  s=s.replace(/(?:^|\n)((?:\s*\d+\.\s.+(?:\n|$))+)/g,(m,blk)=>'\n<ol class="chat-ul">'+blk.trim().split(/\n/).map(l=>'<li>'+l.replace(/^\s*\d+\.\s/,'').trim()+'</li>').join('')+'</ol>');
  return s.replace(/\n{2,}/g,'<br><br>').replace(/\n/g,'<br>');
}
// Openers built from THEIR list. Four generic prompts trained people to treat this
// like a vending machine — the first thing you see sets what you think it's for.
function chatChips(){
  const chips=[];
  const watching=anime.filter(a=>kindOf(a)==='watch'&&a.status==='watching');
  const near=watching.filter(a=>a.epTotal&&(a.epTotal-(a.ep||0))<=3&&(a.ep||0)>0)[0];
  const mid=watching.filter(a=>(a.ep||0)>0)[0];
  const loved=anime.filter(a=>(a.rating||0)>=4)[0];
  const dropped=anime.filter(a=>a.status==='dropped')[0];
  const plan=anime.filter(a=>kindOf(a)==='watch'&&a.status==='plan');

  if(near)chips.push(`Should I finish ${near.title} tonight?`);
  else if(mid)chips.push(`Remind me what's happening in ${mid.title}`);
  if(loved)chips.push(`Why do I like ${loved.title} so much?`);
  if(dropped)chips.push(`Was I wrong to drop ${dropped.title}?`);
  if(plan.length>1)chips.push('What should I start next, and why that one?');
  chips.push('Talk me out of starting something new');
  // Personalised openers need a list to be personal about. A brand-new user has
  // none, and would have been left with a single prompt — a worse first
  // impression than the generic four these replaced. Top up to three.
  const fallback=['What are you into?','Sell me on something I would never pick','What is worth watching this season?'];
  for(const f of fallback){if(chips.length>=3)break;if(!chips.includes(f))chips.push(f);}
  return chips.slice(0,5);
}
function renderChatThread(typing){
  const th=document.getElementById('chatThread');if(!th)return;
  if(!chatHistory.length&&!typing){
    th.innerHTML='<div class="chat-empty">'+icon('sparkles')+'<p>Hey — I know your whole list. Ask me what to watch next, hidden gems, what fits your mood, or the best viewing order.</p><div class="chat-chips">'+
      chatChips().map(c=>'<button class="chat-chip" onclick="chatChip(this)">'+schEsc(c)+'</button>').join('')+'</div></div>';
    return;
  }
  let html=chatHistory.map((m,i)=>{
    if(m.role==='user')return '<div class="chat-msg me">'+schEsc(m.content).replace(/\n/g,'<br>')+'</div>';
    const copy=m.content?'<button class="chat-copy" onclick="copyMsg('+i+')" aria-label="Copy">'+icon('clipboard')+'</button>':'';
    return '<div class="chat-msg ai">'+mdToHtml(m.content)+copy+'</div>';
  }).join('');
  if(typing)html+='<div class="chat-msg ai chat-typing"><span></span><span></span><span></span></div>';
  th.innerHTML=html;
  th.scrollTop=th.scrollHeight;
}
function chatChip(btn){document.getElementById('chatPrompt').value=btn.textContent;sendChat();}
function clearChat(){chatHistory=[];saveChat();renderChatThread(false);const inp=document.getElementById('chatPrompt');if(inp)inp.value='';}
function copyMsg(i){const m=chatHistory[i];if(!m)return;try{navigator.clipboard.writeText(m.content);toast('Copied');}catch{toast('Copy failed');}}
// ─── AI LIST COMMANDS ───────────────────────────────────────────────────────
// Natural-language edits handled locally BEFORE the AI — instant, reliable on
// every provider, and they work even with no API key. "add seven deadly sins",
// "mark naruto as dropped", "remove bleach", "set frieren to episode 12",
// "rate one piece 5".
const _RANK={watching:0,plan:1,finished:2,dropped:3};
function _findShow(q){
  const n=normTitle(q); if(!n)return null;
  let list=anime.filter(a=>normTitle(a.title)===n);
  if(!list.length)list=anime.filter(a=>normTitle(a.title).startsWith(n));
  if(!list.length)list=anime.filter(a=>{const t=normTitle(a.title);return t.includes(n)||n.includes(t);});
  if(!list.length)return null;
  list.sort((a,b)=>(_RANK[a.status]??9)-(_RANK[b.status]??9));   // prefer an active one
  return list[0];
}
async function _aiAdd(title){
  const t=title.trim().replace(/[.!?]+$/,''); if(!t)return 'What should I add?';
  const keys=dupeKeys({title:t,kind:'watch'});
  if(anime.some(a=>dupeKeys(a).some(k=>keys.includes(k))))return `“${t}” is already on your list.`;
  anime.unshift({id:uid(),title:t,status:'plan',kind:'watch',ep:0,rating:0,fav:false,eps:'',epTotal:0,time:'',genre:'',order:[],notes:'',img:'',upd:Date.now()});
  dedupeAnime();save();render();
  setTimeout(fetchCovers,300);   // AniList fills the real title, art + adult gate
  return `Added “${t}” to your Plan list. It’ll fill in the cover and details in a moment.`;
}
function _aiStatus(title,status){
  const a=_findShow(title); if(!a)return `I couldn’t find “${title}” on your list.`;
  a.status=status; if(status==='finished'&&a.epTotal)a.ep=a.epTotal; try{touch(a);}catch{a.upd=Date.now();} save(); render(); if(typeof detailId!=='undefined'&&detailId===a.id)renderDetail();
  return `Marked “${a.title}” as ${status}.`;
}
function _aiRemove(title){
  const a=_findShow(title); if(!a)return `I couldn’t find “${title}”.`;
  tombstone(a.id);
  anime=anime.filter(x=>x.id!==a.id); save(); render();
  return `Removed “${a.title}” from your list.`;
}
function _aiEp(title,ep){
  const a=_findShow(title); if(!a)return `I couldn’t find “${title}”.`;
  a.ep=a.epTotal?Math.min(ep,a.epTotal):ep; if(a.status==='plan')a.status='watching'; try{touch(a);}catch{a.upd=Date.now();} save(); render();
  return `“${a.title}” is now at episode ${a.ep}.`;
}
function _aiRate(title,n){
  const a=_findShow(title); if(!a)return `I couldn’t find “${title}”.`;
  a.rating=Math.max(0,Math.min(5,n)); try{touch(a);}catch{a.upd=Date.now();} save(); render();
  return `Rated “${a.title}” ${a.rating}/5.`;
}
async function aiListCommand(text){
  const s=text.trim(); let m;
  if(m=s.match(/^(?:can you |could you |please |pls )?(?:mark|set|move|change|make)\s+(.+?)\s+(?:as|to)\s+(watch\w*|current\w*|ongoing|plan\w*|finish\w*|complet\w*|done|watched|drop\w*|quit|abandon\w*)\b/i))
    return _aiStatus(m[1],matchStatus(m[2]));
  if(m=s.match(/^(?:can you |could you |please )?(?:set|mark|update|put|move)\s+(.+?)\s+(?:to\s+|at\s+|on\s+)?(?:episode|ep|e)\s*(\d+)/i))
    return _aiEp(m[1],parseInt(m[2],10));
  if(m=s.match(/^(?:can you |could you |please )?(?:rate|give)\s+(.+?)\s+(\d)(?:\s*(?:\/\s*5|stars?|out of 5))?\b/i))
    return _aiRate(m[1],parseInt(m[2],10));
  if(m=s.match(/^(?:can you |could you |please )?(?:remove|delete|take off|get rid of)\s+(.+?)(?:\s+from\s+(?:my\s+)?(?:list|watchlist))?[.!]?$/i))
    return _aiRemove(m[1]);
  if(m=s.match(/^(?:can you |could you |please |pls |i want to |i wanna |i(?:'| a)?d like to |lemme |let me )?(?:add|put|track|start watching)\s+(.+?)(?:\s+(?:to|on|in)\s+(?:my\s+)?(?:list|watchlist|plan(?:\s*list)?))?[.!]?$/i))
    return await _aiAdd(m[1]);
  return null;
}
function sendChat(){
  const inp=document.getElementById('chatPrompt');const q=(inp.value||'').trim();
  if(!q)return;
  inp.value='';
  chatHistory.push({role:'user',content:q});
  renderChatThread(true);
  // Try a local list command first — works with no key, instant, reliable.
  (async()=>{
    let res=null; try{res=await aiListCommand(q);}catch(e){}
    if(res!=null){chatHistory.push({role:'assistant',content:res});renderChatThread(false);saveChat();return;}
    if(!getKey()){chatHistory.push({role:'assistant',content:'Add an AI key below to chat — though I can add or update shows on your list without one (e.g. “add Frieren”, “mark Naruto as dropped”).'});renderChatThread(false);saveChat();return;}
    _streamChat();
  })();
}
function _streamChat(){
  const snapshot=chatHistory.slice();
  let added=false,idx=-1;
  const onTok=t=>{if(!added){chatHistory.push({role:'assistant',content:''});idx=chatHistory.length-1;added=true;}chatHistory[idx].content+=t;renderChatThread(false);};
  callAIChatStream(snapshot,onTok).then(full=>{
    if(!added)chatHistory.push({role:'assistant',content:full||'…'});else if(full)chatHistory[idx].content=full;
    renderChatThread(false);saveChat();
  }).catch(e=>{
    const msg=e===NO_KEY?'Add an AI key below and I\'m all yours.':'Hmm, that didn\'t go through — check your key or connection and try again.';
    if(!added)chatHistory.push({role:'assistant',content:msg});else chatHistory[idx].content=msg;
    renderChatThread(false);saveChat();
  });
}
const AI_MODELS={groq:['openai/gpt-oss-120b','openai/gpt-oss-20b'],openrouter:['meta-llama/llama-3.3-70b-instruct:free','google/gemini-2.0-flash-exp:free'],gemini:['gemini-2.5-flash','gemini-2.5-pro'],claude:['claude-sonnet-5','claude-haiku-4-5-20251001'],
  // Nothing to guess at: a router routes on the model name you give it, and
  // guessing one would send every request to something that isn't there.
  custom:[]};
// Only sk-ant- keys are Claude — a random non-empty string is NOT a key. (The old
// `if(k)return'claude'` sent junk to the Claude endpoint and failed cryptically.)
// YOUR OWN ENDPOINT.
//
// The four providers are recognised by the shape of their key, which works right
// up until you put a router in front of them — a Manifest key (or a self-hosted
// proxy, or LiteLLM) starts with none of those prefixes and was rejected as "not
// a key". Setting a base URL says "send it here instead", and then the key can be
// anything, because the thing on the other end decides what it means.
//
// It has to be checked FIRST: the whole point is that the key's shape no longer
// tells you where the request goes.
function aiBaseURL(){try{return (localStorage.getItem('ai_base_url')||'').trim();}catch{return'';}}
function setAiBaseURL(u){try{u?localStorage.setItem('ai_base_url',u):localStorage.removeItem('ai_base_url');}catch{}}
function aiProvider(){
  if(aiBaseURL())return'custom';
  const k=getKey();
  if(k.startsWith('gsk_'))return'groq';
  if(k.startsWith('sk-or-'))return'openrouter';
  if(k.startsWith('AIza'))return'gemini';
  if(k.startsWith('sk-ant-'))return'claude';
  return'';
}
function getModel(){const p=aiProvider();if(!p)return'';try{return localStorage.getItem('ai_model_'+p)||AI_MODELS[p][0]||'';}catch{return (AI_MODELS[p]||[])[0]||'';}}
function setModelSel(v){const p=aiProvider();if(p){try{localStorage.setItem('ai_model_'+p,v);}catch{}}}
function updateKeyBtn(){
  const b=document.getElementById('keyBtn');if(!b)return;
  const k=getKey();
  if(k){b.innerHTML=icon('key')+' Change AI key ('+(keyProvider(k)||'custom')+')';b.classList.remove('key-cta');}
  else {b.innerHTML=icon('key')+' Add a free key to enable AI';b.classList.add('key-cta');}   // highlight when missing so it's not scrolled past
}
function saveAiEndpoint(){
  const u=(document.getElementById('aiBaseIn').value||'').trim();
  const m=(document.getElementById('aiModelIn').value||'').trim();
  if(u&&!/^https:\/\//i.test(u)){toast('The address has to start with https://');return;}
  setAiBaseURL(u);
  try{m?localStorage.setItem('ai_model_custom',m):localStorage.removeItem('ai_model_custom');}catch(e){}
  renderModelPicker();updateKeyBtn();
  toast(u?(m?'Endpoint saved':'Endpoint saved \u2014 add a model name'):'Endpoint cleared');
}
function clearAiEndpoint(){
  setAiBaseURL('');
  try{localStorage.removeItem('ai_model_custom');}catch(e){}
  const a=document.getElementById('aiBaseIn'),b=document.getElementById('aiModelIn');
  if(a)a.value='';if(b)b.value='';
  renderModelPicker();updateKeyBtn();
  toast('Back to the built-in providers');
}
function openKeySheet(){
  const inp=document.getElementById('apiKeyIn');if(inp)inp.value=getKey();
  const b=document.getElementById('aiBaseIn');if(b)b.value=aiBaseURL();
  const m=document.getElementById('aiModelIn');
  if(m){try{m.value=localStorage.getItem('ai_model_custom')||'';}catch(e){m.value='';}}
  openSheet('keySheet');
}
// One tap to the exact page where the key is created — signing up lands you
// straight there, so there's no menu to hunt. Open the how-to too, in case they
// want the steps.
function getFreeKey(){
  openExternal('https://aistudio.google.com/apikey');
  const d=document.querySelector('#keySheet .keyhow');if(d)d.open=true;
  toast('Sign up, create a key, copy it, then come back and paste');
}
// Paste the key without fiddling with the keyboard's paste menu. Clipboard read
// is permission-gated and can fail silently (older Safari, denied permission) —
// on failure we just focus the field so they can paste by hand.
async function pasteKey(){
  const inp=document.getElementById('apiKeyIn');if(!inp)return;
  try{
    const t=(await navigator.clipboard.readText()||'').trim();
    if(t){inp.value=t;toast(keyProvider(t)?'Key pasted — tap Save':'Pasted — tap Save');}
    else{inp.focus();}
  }catch(e){inp.focus();toast('Tap the box and paste your key');}
}
function closeKeySheet(){openSheet('aiSheet');setAITab('chat');}
function saveKeyAndClose(){saveKey();closeKeySheet();}
function removeKey(){try{localStorage.removeItem('anthropic_key');}catch{}const inp=document.getElementById('apiKeyIn');if(inp)inp.value='';renderModelPicker();updateKeyBtn();toast('Key removed');}
function renderModelPicker(){
  const sel=document.getElementById('modelSel');if(!sel)return;
  const p=aiProvider();
  if(!p){sel.style.display='none';return;}
  // Your own endpoint has no menu of models to offer — the name you typed in the
  // AI Key sheet IS the choice. Rendering an empty <select> here would show a
  // blank control that silently clears the model when touched.
  const list=AI_MODELS[p]||[];
  if(!list.length){sel.style.display='none';return;}
  sel.style.display='';const cur=getModel();
  sel.innerHTML=list.map(m=>'<option value="'+m+'"'+(m===cur?' selected':'')+'>'+m.split('/').pop()+'</option>').join('');
}
async function readSSE(resp,onData){
  const reader=resp.body.getReader(),dec=new TextDecoder();let buf='';
  while(true){const {done,value}=await reader.read();if(done)break;buf+=dec.decode(value,{stream:true});const parts=buf.split('\n');buf=parts.pop();for(let p of parts){p=p.replace(/\r$/,'');if(p.startsWith('data:'))onData(p.slice(p[5]===' '?6:5));}}
}
// The chat walks the same chain as everything else. A model is only ever swapped
// before a single token has been emitted — once the stream is running, a failure
// is a real one and is raised.
async function callAIChatStream(history,onToken){
  const key=getKey();if(!key)throw NO_KEY;
  const prov=aiProvider();
  if(!prov)throw unknownKeyErr();
  const system=chatContext();
  let last=null;
  for(const model of modelChain(prov)){
    let resp;
    if(prov==='groq'||prov==='openrouter'||prov==='custom'){
      const url=prov==='custom'?aiChatURL()
        :prov==='groq'?'https://api.groq.com/openai/v1/chat/completions'
        :'https://openrouter.ai/api/v1/chat/completions';
      resp=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+key},body:JSON.stringify({model,messages:[{role:'system',content:system}].concat(history),stream:true,max_tokens:2000})});
      if(resp.ok){let full='';await readSSE(resp,d=>{d=d.trim();if(d==='[DONE]'||!d)return;try{const j=JSON.parse(d);const t=j.choices?.[0]?.delta?.content;if(t){full+=t;onToken(t);}}catch(e){}});return full;}
    }else if(prov==='gemini'){
      resp=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':streamGenerateContent?alt=sse',{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},body:JSON.stringify({systemInstruction:{parts:[{text:system}]},contents:history.map(m=>({role:m.role==='assistant'?'model':'user',parts:[{text:m.content}]})),generationConfig:{maxOutputTokens:2000}})});
      if(resp.ok){let full='';await readSSE(resp,d=>{d=d.trim();if(!d)return;try{const j=JSON.parse(d);const t=j.candidates?.[0]?.content?.parts?.[0]?.text;if(t){full+=t;onToken(t);}}catch(e){}});return full;}
    }else{
      resp=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'Content-Type':'application/json','x-api-key':key,'anthropic-version':'2023-06-01','anthropic-dangerous-direct-browser-access':'true'},body:JSON.stringify({model,max_tokens:2000,system,messages:history,stream:true})});
      if(resp.ok){let full='';await readSSE(resp,d=>{d=d.trim();if(!d)return;try{const j=JSON.parse(d);if(j.type==='content_block_delta'&&j.delta&&j.delta.text){full+=j.delta.text;onToken(j.delta.text);}}catch(e){}});return full;}
    }
    last=await aiFail(resp);
    if(!modelRejected(last))throw last;
  }
  throw last;
}
async function runRank(){
  const pref=document.getElementById('rankPrompt').value.trim();
  setLoading('rankBtn','rankResp',true);
  try{
    const pln=anime.filter(a=>a.status==='plan').map(a=>a.title);
    if(!pln.length){document.getElementById('rankResp').innerHTML='Nothing in Plan to watch yet!';document.getElementById('rankBtn').classList.remove('loading');return;}
    const _r=viewKind==='read';
    const text=await callAI(`${listSummary({kind:_r?'read':'watch'})}

Rank my ${_r?'Plan to Read':'Plan to Watch'} list in the best order${pref?` (priority: ${pref})`:''}. Consider variety, length and mood progression, and use my ratings and genres to judge what I'll actually enjoy. Numbered list, one sentence of reasoning each.`);
    const r=document.getElementById('rankResp');r.className='ai-resp on';
    r.innerHTML=`<div class="ai-badge">${icon('sparkles')} Ranked Order</div>${text.replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>').replace(/\n/g,'<br>')}`;
  }catch(e){const r=document.getElementById('rankResp');r.className='ai-resp on';r.innerHTML=aiErrorHTML(e);}
  document.getElementById('rankBtn').classList.remove('loading');
}
async function aiCardInsight(id){
  const a=anime.find(x=>x.id===id);if(!a)return;
  const box=document.getElementById('ai-box-detail');if(!box)return;
  box.innerHTML=`<div class="ai-insight-box"><div class="ai-badge">${icon('sparkles')} AI Insight</div><div class="dots"><span>.</span><span>.</span><span>.</span></div></div>`;
  try{
    const text=await callAI(`${listSummary({kind:kindOf(a)})}

I'm looking at "${a.title}" (${a.genre||'no genre listed'}, ${a.eps||'unknown length'}${a.aniScore?`, community ${Math.round(a.aniScore)}%`:''}).

Give one short insight, 2-3 sentences. Why I'd love it given what I've rated highly, what mood it suits, or the one thing worth knowing going in. Reference a specific title from my list rather than speaking generally.`);
    box.innerHTML=`<div class="ai-insight-box"><div class="ai-badge">${icon('sparkles')} AI Insight</div>${text}</div>`;
  }catch(e){box.innerHTML=`<div class="ai-insight-box"><div class="ai-badge">${icon('sparkles')} AI Insight</div>${aiErrorHTML(e)}</div>`;}
}

// ─── AUTOFILL — free public databases, works for everyone, no key ────────────
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function jikan(path){const r=await fetch('https://api.jikan.moe/v4'+path);if(!r.ok)throw new Error('jikan '+r.status);return(await r.json()).data;}
function typeTag(t){return{TV:'TV',Movie:'MOVIE',OVA:'OVA',ONA:'ONA',Special:'SPECIAL','TV Special':'SPECIAL'}[t]||'TV';}
function relEntry(full,kind){const r=(full.relations||[]).find(x=>x.relation===kind);return r&&r.entry.find(e=>e.type==='anime')||null;}
// Franchise watch order, from a MAL id the user already picked on AniList.
// This used to also *choose* the show by searching Jikan by title — which is how a
// Jikan outage turned "One Piece" into the Netflix live-action. Identification now
// happens on AniList; Jikan is only asked for the one thing it uniquely has (the
// relation graph), and is allowed to fail without consequence.
async function malWatchOrder(malId){
  const seen=new Set([malId]);
  let cur;try{cur=await jikan(`/anime/${malId}/full`);}catch{return [];}
  if(!cur)return [];
  const before=[];let node=cur;
  for(let i=0;i<3;i++){
    const p=relEntry(node,'Prequel');if(!p||seen.has(p.mal_id))break;
    seen.add(p.mal_id);await pause(450);
    try{node=await jikan(`/anime/${p.mal_id}/full`);}catch{break;}
    before.unshift(node);
  }
  const after=[];node=cur;
  for(let i=0;i<5;i++){
    const s=relEntry(node,'Sequel');if(!s||seen.has(s.mal_id))break;
    seen.add(s.mal_id);await pause(450);
    try{node=await jikan(`/anime/${s.mal_id}/full`);}catch{break;}
    after.push(node);
  }
  const chain=[...before,cur,...after];
  const exSeen=new Set(),films=[],ovas=[],recaps=[];
  chain.forEach(n=>(n.relations||[]).forEach(r=>{
    r.entry.forEach(e=>{
      if(e.type!=='anime'||seen.has(e.mal_id)||exSeen.has(e.mal_id)||/picture drama/i.test(e.name))return;
      if(r.relation==='Side Story'||r.relation==='Spin-Off'){exSeen.add(e.mal_id);(/movie|film/i.test(e.name)?films:ovas).push(e.name);}
      else if(r.relation==='Summary'){exSeen.add(e.mal_id);recaps.push(e.name);}
    });
  }));
  const order=[];
  if(chain.length>1||films.length||ovas.length)chain.forEach(n=>order.push(`${typeTag(n.type)}: ${n.title_english||n.title} — ${n.type==='Movie'?'movie':(n.episodes?n.episodes+' eps':'TBA')}`));
  const short=n=>n.length>44?n.slice(0,42).replace(/\s+\S*$/,'')+'…':n;
  films.slice(0,15).forEach(n=>order.push(`MOVIE: ${short(n)} — side film`));
  if(films.length>15)order.push(`MOVIE: …plus ${films.length-15} more — side film`);
  ovas.slice(0,3).forEach(n=>order.push(`OVA: ${short(n)} — optional`));
  recaps.slice(0,2).forEach(n=>order.push(`SKIP: ${short(n)} — recap`));
  return order;
}
// A live-action pick, resolved by id — no fuzzy re-search, so what you chose is
// exactly what you get.
async function lookupShowById(id){
  const r=await fetch(`https://api.tvmaze.com/shows/${id}?embed=episodes`);
  if(!r.ok)return null;
  const d=await r.json();
  const eps=(d._embedded&&d._embedded.episodes)||[];
  const seasons={};eps.forEach(e=>{seasons[e.season]=(seasons[e.season]||0)+1;});
  const sNums=Object.keys(seasons);
  return{
    eps:eps.length?`${eps.length} eps`:'TBA',
    time:d.averageRuntime&&eps.length?`~${Math.round(d.averageRuntime*eps.length/60)} hrs`:'',
    genre:(d.genres||[]).slice(0,3).join(', '),
    order:sNums.length>1?sNums.map(s=>`TV: Season ${s} — ${seasons[s]} eps`):[],
    // TVMaze is mostly live-action television, so this asserted "Live action" on
    // everything it returned — but it also carries anime and donghua, and a
    // Chinese animation matched here came back labelled as live action on its
    // own card. TVMaze states the answer itself: `type` is "Animation" for
    // animated shows, and the genre list carries "Anime". When it says so, the
    // label is simply left off rather than replaced with another guess.
    notes:[(String(d.type||'').toLowerCase()==='animation'||(d.genres||[]).some(g=>/^anime$/i.test(String(g))))?'':'Live action',
           d.status,(d.premiered||'').slice(0,4)].filter(Boolean).join(' · '),
    img:d.image?(d.image.original||d.image.medium||''):''
  };
}
// ── COVER + DETAILS FETCHER — batched via AniList (≈25 titles per request) ──
let coverRunning=false;
// watch anime whose next-airing cache is missing/stale (aired already, or not checked in 6h)
function airingNeedy(a){
  if(kindOf(a)!=='watch')return false;
  if(a.status!=='watching'&&a.status!=='plan')return false;
  const now=Date.now();
  if(a.airAt&&a.airAt*1000>now)return false; // still holding a valid upcoming-episode time
  return !a.airChk||(now-a.airChk>6*3600*1000);
}
// !a.adultChk forces a one-time isAdult verification of EVERY title — even ones
// already fully enriched — so adult content imported before this gate gets swept.
// Second pass for titles AniList didn't recognise: cheap spelling variants
// first, and only what's still missing goes to the AI — the key is the user's
// and the punctuation cases don't need it. One request for the whole batch.
async function fixUnmatchedTitles(){
  const stuck=anime.filter(a=>a&&a.nameFix&&!a.aniId&&!a.idTried);
  if(!stuck.length)return;
  const search=async (t,type)=>{
    const q=`{a:Page(perPage:1){media(search:${JSON.stringify(t)},type:${type}){id title{romaji english native}}}}`;
    try{
      const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:q})});
      const d=await r.json();
      const m=(d&&d.data&&d.data.a&&d.data.a.media||[])[0];
      return m||null;
    }catch(e){return null;}
  };
  const accept=(a,m,typed)=>{
    const names=[m.title&&m.title.english,m.title&&m.title.romaji,m.title&&m.title.native].filter(Boolean);
    if(!names.some(n=>titleLooksRight(n,typed)))return false;
    a.aniId=m.id; delete a.nameFix;
    rememberNames(a,names);
    return true;
  };
  // 1) spelling variants — free, and covers the apostrophe cases
  for(const a of stuck){
    const type=kindOf(a)==='read'?'MANGA':'ANIME';
    for(const v of titleVariants(a.title).slice(1)){    // [0] is what already failed
      const m=await search(v,type);
      await pause(700);
      if(m&&accept(a,m,a.title))break;
    }
  }
  const left=stuck.filter(a=>!a.aniId);
  if(!left.length){try{save();renderHome();}catch(e){}return;}

  // 2) the AI, only for what's genuinely spelled differently — a romanisation,
  //    an official English title, a series known by another name entirely.
  const key=getKey();
  if(!key){left.forEach(a=>{a.idTried=1;});try{save();}catch(e){}return;}
  const list=left.slice(0,20).map((a,i)=>`${i+1}. ${a.title} (${kindOf(a)==='read'?'manga/manhwa/novel':'anime'})`).join('\n');
  const prompt=`These titles were not found on AniList, probably because of spelling, romanisation, or the user typing a fan translation.\nFor each, give the title AniList itself uses (its English or romaji entry). If you don't know the series, give an empty string — a wrong guess is worse than none.\n\n${list}\n\nReply with ONLY a JSON array of strings, one per numbered item, in order.`;
  let names=[];
  // This posted straight to Anthropic with a hardcoded Claude model, whatever
  // provider was actually set up — so on a Google or Groq key it sent that key to
  // a service that would never accept it, failed, and swallowed the failure. It
  // goes through callAI like everything else, which knows where this person's
  // requests are supposed to go.
  try{
    const txt=await callAI(prompt);
    const mm=String(txt||'').match(/\[[\s\S]*\]/);
    if(mm)names=JSON.parse(mm[0]);
  }catch(e){}
  for(let i=0;i<left.length;i++){
    const a=left[i], guess=String(names[i]||'').trim();
    if(!guess){a.idTried=1;continue;}
    const m=await search(guess,kindOf(a)==='read'?'MANGA':'ANIME');
    await pause(700);
    // The AI's answer is a lead, not an authority: it still has to look like the
    // series that was asked about, or the id is refused.
    if(!(m&&(accept(a,m,a.title)||accept(a,m,guess))))a.idTried=1;
  }
  try{save();renderHome();}catch(e){}
}
// ─── WHEN ANILIST CAN'T FIND A TITLE ────────────────────────────────────────
// AniList's search is fussy about punctuation. "The Extras Academy Survival
// Guide" finds nothing; the entry is "The Extra's Academy Survival Guide" with a
// curly apostrophe, and dropping the possessive s finds it. Korean and Chinese
// titles hit this constantly, and a title that never matches gets no AniList id,
// which silently costs it chapter alerts, the chapter list and airing dates.
//
// Truncating words is NOT safe: "Academy Survival Guide" confidently returns an
// unrelated series. So every candidate is checked against what was typed before
// it's accepted — a wrong match is worse than none, because it's invisible.
function titleVariants(t){
  const base=String(t||'').trim(); if(!base)return [];
  const out=[base];
  const straight=base.replace(/[\u2018\u2019\u02bc]/g,"'");
  const curly=base.replace(/'/g,'\u2019');
  const none=base.replace(/[\u2018\u2019\u02bc']/g,'');
  out.push(straight,curly,none);
  // "Extras" is usually "Extra's" typed without the apostrophe.
  out.push(none.replace(/\b(\w{3,})s\b/g,'$1'));
  out.push(base.replace(/\b(\w{3,})s\b/g,"$1's"));
  return [...new Set(out.map(x=>x.trim()).filter(x=>x&&x.length>2))];
}
const _flatT=t=>String(t||'').toLowerCase().replace(/[^a-z0-9]/g,'');
// Same guard the MangaUpdates matcher uses: it has to actually resemble the ask.
// What a sibling adds: a format, a season, or a number. Flattened, so "Season 2"
// arrives as "season2" and "II" as "ii".
const _SIBLING_MARK=/^(specials?|movies?|film|ova|ona|recap|season\d*|s\d+|part\d+|cour\d+|\d+|ii|iii|iv|vi{0,3}|ix|x|final|thefinalseason)$/;
function titleLooksRight(candidate,typed){
  const c=_flatT(candidate), f=_flatT(typed);
  if(!c||f.length<4)return false;
  if(c===f)return true;
  // Containment is how a typo survives, and it is also how a show gets bound to
  // its own Specials. "The Quintessential Quintuplets" is contained in "The
  // Quintessential Quintuplets Specials", so the match was accepted and somebody's
  // finished series ended up pointing at a two-episode special — twelve of two
  // watched, the real series listed as "not on your list", and the seasons drawer
  // confidently wrong about which row was theirs.
  //
  // The leftover decides it. If what one title adds to the other is a season or
  // format word, they are siblings in a franchise, not two spellings of one
  // thing. Anything else — a subtitle, a missing article — is still the same show.
  if(c.length>=6&&f.length>=6&&(c.includes(f)||f.includes(c))){
    const extra=(c.length>f.length?c.slice(f.length):f.slice(c.length))
      ||(c.length>f.length?c.slice(0,c.length-f.length):f.slice(0,f.length-c.length));
    return !_SIBLING_MARK.test(extra);
  }
  // "extraacademysurvivalguide" vs "extrasacademysurvivalguide" — one edit apart.
  if(Math.abs(c.length-f.length)<=2){
    let i=0,j=0,diff=0;
    while(i<c.length&&j<f.length){
      if(c[i]===f[j]){i++;j++;continue;}
      if(++diff>2)return false;
      if(c.length>f.length)i++; else if(f.length>c.length)j++; else {i++;j++;}
    }
    return diff+Math.abs((c.length-i)-(f.length-j))<=2;
  }
  return false;
}
function coverNeedy(){return anime.filter(a=>!isLive(a)&&(!a.adultChk||(!a.img&&!a.imgTried)||(!a.imgXL&&!a.xlTried)||(!a.eps&&!a.detTried)||(!a.banner&&!a.bannerTried)||(!a.aniScore&&!a.scoreTried)||(!a.aniId&&!a.idTried)||airingNeedy(a)));}
// Sequels get their OWN pass, deliberately, and a much smaller batch.
//
// `relations` is expensive: AniList scores a query for complexity and caps it at
// 500. One title with relations costs ~36 against ~20 without, so folding it
// into the 25-wide enrichment batch took that request to 900 and AniList
// rejected the WHOLE thing — covers, scores and air times included, for every
// list longer than about thirteen titles. Measured, not guessed: the batch
// returned "Max query complexity should be 500 but got 900".
//
// Ten at a time lands around 360. It runs after covers, so nothing visible waits
// on it, and a failure costs a marker rather than the artwork.
// Ten at a time meant twenty-eight passes over his library, and each pass slept
// 700ms, wrote the whole list to disk and redrew every card on screen. The
// sleeping alone was twenty seconds; the redraws were the part you could feel.
// AniList answers twenty-five aliases in one query as happily as ten, and the
// halving below still isolates a bad id when one turns up.
const SEQ_BATCH=25;
function seqNeedy(){return anime.filter(a=>kindOf(a)!=='read'&&a.aniId&&
  (!a.seqTried||(a.nextUp&&+a.nextUp.from!==(+a.aniId||0))));}
let seqRunning=false;
async function fetchSequels(){
  if(seqRunning)return; seqRunning=true;
  try{
    let fails=0,size=SEQ_BATCH,passes=0;
    while(true){
      const batch=seqNeedy().slice(0,size);
      if(!batch.length)break;
      const q='{'+batch.map((a,i)=>`s${i}:Media(id:${a.aniId},type:ANIME){relations{edges{relationType node{id type isAdult genres format status episodes seasonYear title{romaji english} coverImage{large}}}}}`).join(' ')+'}';
      let data=null,allNull=false;
      try{
        const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query:q})});
        if(r.status===429){await pause(4000);continue;}
        const body=await r.json().catch(()=>null);
        data=body&&body.data;
        if(data&&!Object.values(data).some(v=>v!=null)){allNull=true;data=null;}
      }catch(e){}
      // Same all-or-nothing behaviour the covers pass already handles: ONE id
      // AniList doesn't recognise — a hand-added title, a deleted entry — 404s
      // the entire request with every alias null. Without this, a single bad id
      // stamped its nine innocent neighbours as "has no sequel" and they were
      // never asked about again. Halve until the bad one is alone, stamp it,
      // carry on.
      if(allNull){
        if(size>1){size=Math.max(1,Math.floor(size/2));await pause(400);continue;}
        if(batch[0])batch[0].seqTried=1;
        size=SEQ_BATCH;save();await pause(400);continue;
      }
      if(!data){ if(++fails>=3)break; await pause(2500); continue; }
      fails=0;size=SEQ_BATCH;
      batch.forEach((a,i)=>{
        const m=data['s'+i];
        a.seqTried=1;                       // stamp either way, or this retries forever
        if(!m)return;
        try{
          const eds=(m.relations&&m.relations.edges)||[];
          const e=eds.find(x=>x&&x.relationType==='SEQUEL'&&x.node&&x.node.type==='ANIME'&&!isAdultMedia(x.node));
          if(e){const n=e.node;
            a.nextUp={id:n.id,title:(n.title&&(n.title.english||n.title.romaji))||'Next season',
              img:(n.coverImage&&n.coverImage.large)||'',soon:n.status==='NOT_YET_RELEASED',
              eps:n.episodes||0,year:n.seasonYear||0,from:+a.aniId||0};
          }else if(a.nextUp)delete a.nextUp;  // AniList no longer lists one
        }catch(e){}
      });
      // SAVING AND REDRAWING ON EVERY PASS WAS THE COST, NOT THE QUERY. Each
      // save() writes the entire list and schedules a cloud push, and each
      // render() rebuilds every card -- twenty-eight times, for a background
      // sweep whose only visible effect is a small "next season" marker. The
      // results are still written as they arrive, just not on every single pass,
      // and the screen catches up at the end.
      if(++passes%4===0){save();render();}
      await pause(250);
    }
    save();render();
  }finally{seqRunning=false;}
}
// The sibling rule governs matches made from here on, which does nothing for a
// link that was already wrong when it was stored — and a wrong link is the kind
// of bug that never announces itself. It shows up as "not on your list" about a
// show you have finished, or twelve episodes out of two, and there is no reason a
// person should have to notice that themselves.
//
// So this walks every stored link once, asks the database what each id actually
// is, and re-runs the same check against the answer. It only ever sets doubt: the
// features that cannot survive a wrong id already sit out when idWeak is set, and
// nothing here edits a title, a status or a progress number. The repair is a
// person choosing the right entry — this only tells them where to look.
async function auditLinks(onProgress){
  const out={checked:0,flagged:0,cleared:0,unknown:0,failed:false};
  if(typeof appLocked!=='undefined'&&appLocked)return out;
  if(typeof listUntrusted!=='undefined'&&listUntrusted)return out;
  const items=(anime||[]).filter(a=>a&&+a.aniId>0);
  if(!items.length)return out;
  const byId=new Map();
  items.forEach(a=>{const k=+a.aniId;if(!byId.has(k))byId.set(k,[]);byId.get(k).push(a);});
  const ids=[...byId.keys()];
  const Q=`query($ids:[Int]){Page(perPage:50){media(id_in:$ids,type:ANIME){id title{english romaji native}}}}`;
  for(let i=0;i<ids.length;i+=50){
    const slice=ids.slice(i,i+50);
    let media=null;
    try{
      const r=await fetch('https://graphql.anilist.co',{method:'POST',
        headers:{'Content-Type':'application/json','Accept':'application/json'},
        body:JSON.stringify({query:Q,variables:{ids:slice}})});
      if(r.ok){const j=await r.json();media=j&&j.data&&j.data.Page&&j.data.Page.media;}
    }catch(e){}
    // A batch that did not come back is unknown, not wrong. Leaving those alone is
    // the whole point: a flaky network must never be able to mark a list doubtful.
    if(!Array.isArray(media)){out.failed=true;out.unknown+=slice.length;
      if(onProgress)onProgress(Math.min(i+50,ids.length),ids.length);
      continue;}
    const got=new Map(media.map(m=>[+m.id,m]));
    slice.forEach(id=>{
      const rows=byId.get(id)||[];
      const m=got.get(id);
      rows.forEach(a=>{
        out.checked++;
        if(!m){                       // the id resolves to nothing at all any more
          if(!a.idWeak){a.idWeak=1;out.flagged++;}
          return;
        }
        const vs=[m.title&&m.title.english,m.title&&m.title.romaji,m.title&&m.title.native].filter(Boolean);
        // Checked against every name this item is known by, not just the current
        // one, so an abbreviation somebody typed and a title they later edited
        // both still count as a match.
        const mine=[a.title].concat(Array.isArray(a.alt)?a.alt:[]).filter(Boolean);
        const ok=vs.length&&vs.some(n=>mine.some(t=>titleLooksRight(n,t)));
        if(ok){ if(a.idWeak){delete a.idWeak;out.cleared++;} }
        else if(!a.idWeak){a.idWeak=1;out.flagged++;}
      });
    });
    if(onProgress)onProgress(Math.min(i+50,ids.length),ids.length);
    if(i+50<ids.length)await new Promise(r=>setTimeout(r,700));   // AniList is rate limited
  }
  try{save();}catch(e){}
  return out;
}
// The button around it: says what it is doing while it runs, and what it found
// when it stops. A count of zero is a real answer and gets said plainly.
async function runLinkAudit(btn){
  if(btn&&btn.dataset.busy)return; if(btn){btn.dataset.busy='1';}
  const label=btn?btn.innerHTML:'';
  const set=t=>{if(btn)btn.textContent=t;};
  set('Checking\u2026');
  let r;
  try{ r=await auditLinks((done,total)=>set(`Checking ${done} of ${total}\u2026`)); }
  catch(e){ r=null; }
  if(btn){btn.innerHTML=label;delete btn.dataset.busy;try{drawIcons();}catch(e){}}
  if(!r){toast('Could not check right now');return;}
  if(!r.checked&&!r.unknown){toast('Nothing on your list is linked to the database yet');return;}
  const bits=[];
  if(r.flagged)bits.push(`${r.flagged} look wrong`);
  if(r.cleared)bits.push(`${r.cleared} cleared`);
  if(r.unknown)bits.push(`${r.unknown} could not be checked`);
  if(r.flagged){
    toast(`${bits.join(' \u00b7 ')} \u2014 search "weak" to see them`);
  }else if(r.failed){
    toast(bits.length?bits.join(' \u00b7 '):'Could not check right now');
  }else{
    toast(`Checked ${r.checked} \u2014 all matched`+(r.cleared?`, ${r.cleared} cleared`:''));
  }
  try{render();}catch(e){}
}
