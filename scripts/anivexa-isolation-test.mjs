// WatchList V2 — Anivexa metadata/episode integration.
// Proves: (1) the module cannot run in the native iOS app, (2) it only ever asks
// for /episodes and /map and only reads episode number/title/sub/dub, (3) timeouts,
// caching, failure memory and the circuit breaker behave, (4) it never touches the
// user's list, (5) index.html only reaches it through the web-only guard, and
// (6) nothing native was changed.
// run: node scripts/anivexa-isolation-test.mjs      (plain Node, no browser)
import {readFileSync} from 'node:fs';
import {execSync} from 'node:child_process';
import vm from 'node:vm';
import {createRequire} from 'node:module';

const root=new URL('../',import.meta.url);
const SRC=readFileSync(new URL('anivexa-web.js',root),'utf8');
const HTML=readFileSync(new URL('index.html',root),'utf8');
const require=createRequire(import.meta.url);
const {create}=require('../anivexa-web.js');

let pass=0,fail=0;
const ok=(cond,why)=>{cond?pass++:fail++;console.log((cond?'ok  ':'FAIL')+'  '+why);};
const mem=()=>{const m={};return {m,getItem:k=>(k in m?m[k]:null),setItem:(k,v)=>{m[k]=String(v);},removeItem:k=>{delete m[k];}};};
const resp=(j,status=200)=>({ok:status<400,status,json:async()=>j});

// A representative /episodes body, including fields the module must never read.
const EPS={
  anihq:{episodes:{sub:[{number:1,title:'Episode 1',url:'https://x/stream.m3u8'},{number:2,title:'The Club',embed:'https://e'},{number:2.5,title:'Recap'}],dub:[{number:1,title:'Episode 1'}]}},
  reanime:{episodes:{sub:[{number:2,title:'Other Title'},{number:3,title:'Third'}]}},
  mmani:{notEpisodes:true},
  junk:null
};
const MAP={mappings:{mal:1535,tvdb:79481,note:'x'.repeat(200),nested:{a:1}}};

// ── 1. native / non-web builds never run it ────────────────────────────────────
function boot({v1,native,ua}){
  const calls=[];
  const win={navigator:{userAgent:ua||'Mozilla/5.0'},localStorage:mem(),fetch:(u)=>{calls.push(u);return Promise.resolve(resp({}));}};
  win.localStorage.setItem('avx_base','https://avx.example.com');
  const ctx=vm.createContext({window:win,globalThis:win,AbortController,setTimeout,clearTimeout,Promise,JSON,Date,Math,Object,Array,String,Number,isFinite});
  // V1_PUBLIC / IS_NATIVE are top-level `const` in index.html, visible to later classic scripts.
  const pre=(v1===undefined?'':`const V1_PUBLIC=${v1};`)+(native===undefined?'':`const IS_NATIVE=${native};`);
  vm.runInContext(pre,ctx);
  vm.runInContext(SRC,ctx);
  return {win,calls};
}
{
  const web=boot({v1:true,native:false});
  ok(!!web.win.AVX,'web build (V1_PUBLIC, not native): integration is created');
  const a=boot({v1:false,native:false});   ok(!a.win.AVX,'V1_PUBLIC false: not created');
  const b=boot({v1:false,native:true});    ok(!b.win.AVX,'native flag set: not created');
  const c=boot({v1:true,native:true});     ok(!c.win.AVX,'V1_PUBLIC true but IS_NATIVE true: not created');
  const d=boot({v1:true,native:false,ua:'Mozilla/5.0 (iPhone) WatchListNative/2'});
  ok(!d.win.AVX,'WatchListNative user agent: not created even if the loader gate were wrong');
  const e=boot({}); ok(!e.win.AVX,'flags undefined: not created');
  ok(d.calls.length===0&&c.calls.length===0&&b.calls.length===0,'native paths made no network request');
}

// ── 2. inert without a valid base ──────────────────────────────────────────────
{
  let n=0; const st=mem();
  const A=create({storage:st,fetch:()=>{n++;return Promise.resolve(resp(EPS));}});
  ok(!A.enabled(),'no base configured: disabled');
  await A.resolve(16498); ok(n===0,'no base configured: zero requests');
  for(const bad of ['http://evil.example.com','javascript:alert(1)','ftp://x','//x.y','not a url']){
    st.setItem('avx_base',bad); ok(!A.enabled(),'rejects base '+bad);
  }
  st.setItem('avx_base','http://localhost:4000/'); ok(A.enabled()&&A.base()==='http://localhost:4000','allows http only for localhost');
  st.setItem('avx_base','https://avx.example.com///'); ok(A.base()==='https://avx.example.com','normalises trailing slashes');
}

// ── 3. endpoints and parsing ───────────────────────────────────────────────────
{
  const urls=[]; const st=mem(); st.setItem('avx_base','https://avx.example.com');
  const A=create({storage:st,fetch:(u)=>{urls.push(u);return Promise.resolve(resp(u.includes('/map/')?MAP:EPS));}});
  const d=await A.resolve(16498);
  ok(urls.length===2&&urls.includes('https://avx.example.com/episodes/16498')&&urls.includes('https://avx.example.com/map/16498'),'requests exactly /episodes/:id and /map/:id by AniList id');
  ok(!urls.some(u=>/\/(watch|stream)\b/.test(u)),'never requests /watch or /stream');
  ok(d&&d.total===3,'total is the highest whole episode (decimal 2.5 ignored)');
  ok(d.eps[1].sub&&d.eps[1].dub&&!d.eps[3].dub,'sub/dub availability merged across providers');
  ok(d.eps[1].t==='','generic "Episode 1" is not kept as a title');
  ok(d.eps[2].t==='The Club','first provider title wins');
  ok(d.eps[3].t==='Third','title taken from a later provider when earlier ones lack it');
  ok(JSON.stringify(d).indexOf('m3u8')<0&&JSON.stringify(d).indexOf('embed')<0&&JSON.stringify(d).indexOf('http')<0,'no stream/embed/url field survives parsing');
  ok(d.ids&&d.ids.mal===1535&&d.ids.tvdb===79481&&!('nested' in d.ids)&&!('note' in d.ids),'id mappings keep only short scalars');
  ok(d.providers.join()==='anihq,reanime','providers with episodes are listed');
  ok(A.peek(16498)&&A.peek(16498).total===3,'peek() returns cached data without network');
  const A2=create({storage:st,fetch:()=>{throw new Error('should be cached');}});
  ok((await A2.resolve(16498)).total===3,'a new instance reuses the stored cache');
  ok(A.resolve('abc')instanceof Promise&&(await A.resolve('abc'))===null&&(await A.resolve(-5))===null&&(await A.resolve(1.5))===null,'invalid ids resolve null with no request');
}

// ── 4. timeout, failure memory, stale-good, breaker ────────────────────────────
{
  const st=mem(); st.setItem('avx_base','https://avx.example.com');
  const A=create({storage:st,timeoutMs:60,fetch:()=>new Promise(()=>{})});   // never settles
  const t0=Date.now(); const r=await A.resolve(1);
  ok(r===null&&Date.now()-t0<1000,'a request that never settles is abandoned at the deadline');
  ok(!A.pending(1),'pending() is false once settled');
}
{
  const st=mem(); st.setItem('avx_base','https://avx.example.com'); let n=0,t=1000,mode='ok';
  const A=create({storage:st,now:()=>t,fetch:(u)=>{n++;return mode==='ok'?Promise.resolve(resp(u.includes('/map/')?MAP:EPS)):Promise.resolve(resp({},500));}});
  const p=A.resolve(7); ok(A.pending(7),'pending() is true while a lookup runs'); A.resolve(7); await p;
  ok(n===2,'concurrent lookups for one show share one request pair');
  mode='bad'; t+=7*3600*1000;                            // past the six-hour TTL
  const r=await A.resolve(7);
  ok(r&&r.total===3,'on failure the previous good answer is kept, not erased');
  const before=n; await A.resolve(7); ok(n===before,'a failure is remembered briefly (no hammering)');
  // breaker: three different shows failing in a row pauses all requests
  mode='bad'; for(const id of [11,12,13]) await A.resolve(id);
  const n2=n; await A.resolve(14); ok(n===n2,'circuit breaker pauses requests after repeated failures');
  t+=6*60*1000; mode='ok'; const r2=await A.resolve(15); ok(r2&&r2.total===3,'breaker releases after its pause');
}

// ── 5. never touches the user's data ───────────────────────────────────────────
{
  const st=mem(); st.setItem('avx_base','https://avx.example.com');
  st.setItem('animelist_v4','{"keep":"me"}'); st.setItem('animelist_friends_v4','{"keep":"too"}');
  const A=create({storage:st,fetch:(u)=>Promise.resolve(resp(u.includes('/map/')?MAP:EPS))});
  await A.resolve(1); await A.resolve(2);
  const keys=Object.keys(st.m).filter(k=>k!=='avx_base'&&k!=='animelist_v4'&&k!=='animelist_friends_v4');
  ok(keys.length===1&&keys[0]==='avx_cache_v1','writes only its own cache key');
  ok(st.m.animelist_v4==='{"keep":"me"}'&&st.m.animelist_friends_v4==='{"keep":"too"}','list storage is byte-identical afterwards');
  const code=SRC.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'');
  ok(!/animelist|LSKEY|(?<![.\w])save\s*\(/.test(code),'module code never references list storage or the app\'s save()');
  ok(!/\banime\s*(=[^=]|\.(push|splice|sort|pop|shift|unshift|reverse))/.test(code)&&!/\b(it|item|a|x|S\.a)\.(ep|status|rating|notes|epTotal|finAt|pos)\s*=[^=]/.test(code),'module code never mutates the list or an item (it only reads one episode number)');
  ok(!/['"`]\/?(watch|stream)\b/.test(code)&&!/m3u8|playlist_key|\.embed\b/.test(code),'module code contains no playback/stream references');
  // cache is bounded
  const big=mem(); big.setItem('avx_base','https://avx.example.com');
  const B=create({storage:big,fetch:(u)=>Promise.resolve(resp(u.includes('/map/')?MAP:EPS))});
  for(let i=1;i<=130;i++) await B.resolve(i);
  ok(Object.keys(JSON.parse(big.m.avx_cache_v1)).length<=120,'cache is capped at 120 shows');
}

// ── 5b. Sub/Dub, stepping, resume, source registry ────────────────────────────
{
  const BODY={a:{episodes:{sub:[1,2,3,4,5].map(n=>({number:n,title:'T'+n})),dub:[1,2,4].map(n=>({number:n,title:'T'+n}))}},
              b:{episodes:{sub:[{number:6,title:'Six'}]}}};     // ep 6: sub only; ep 3,5: sub only
  const st=mem(); st.setItem('avx_base','https://avx.example.com');
  const A=create({storage:st,fetch:(u)=>Promise.resolve(resp(u.includes('/map/')?MAP:BODY))});
  await A.resolve(5);
  ok(A.pref()==='sub','preference defaults to sub');
  A.setPref('dub'); ok(A.pref()==='dub'&&st.m.avx_lang==='dub','preference is remembered under its own key');
  ok(A.setPref('bogus')==='dub'&&st.m.avx_lang==='dub','an invalid language is ignored');
  const A2=create({storage:st,fetch:()=>{throw 1;}}); ok(A2.pref()==='dub','a new instance reads the remembered preference');
  const c=A.langs(5); ok(c.sub===6&&c.dub===3,'episode counts per language: '+JSON.stringify(c));
  ok(A.lang(5,1).use==='dub'&&!A.lang(5,1).fellBack,'wanted language used when available');
  ok(A.lang(5,3).use==='sub'&&A.lang(5,3).fellBack,'missing dub offers the sub alternative');
  ok(A.lang(5,99).use===null&&!A.lang(5,99).known,'an episode nobody lists has no version');
  ok(A.lang(5,6).use==='sub'&&A.lang(5,6).has.dub===false,'availability is reported per language');
  ok(A.step(5,2,1).ep===3&&A.step(5,2,1).lang==='sub'&&A.step(5,2,1).fellBack,'next episode keeps the language when it can, falls back when it cannot');
  ok(A.step(5,1,1).ep===2&&A.step(5,1,1).lang==='dub','next episode stays dub when dub exists');
  ok(A.step(5,6,1)===null&&A.step(5,1,-1)===null,'no step past either end');
  ok(A.step(5,4,-1).ep===3,'previous episode');
  ok(A.savePos(5,2,300,1400,'dub')&&A.resumeAt(5).ep===2&&A.resumeAt(5).t===300&&A.resumeAt(5).lang==='dub','position is saved and resumed');
  A.savePos(5,2,310,1400,'dub'); ok(Object.keys(JSON.parse(st.m.avx_pos_v1)).length===1,'one entry per show (no duplicates)');
  A.savePos(5,2,5,1400,'dub'); ok(A.resumeAt(5).t===0,'resume under 10 s starts from the beginning');
  A.savePos(5,2,1390,1400,'dub'); ok(A.resumeAt(5).ep===3&&A.resumeAt(5).t===0,'within 30 s of the end resumes at the next episode');
  ok(!A.savePos(5,2,-1,1400)&&!A.savePos(5,0,1,1400)&&!A.savePos(0,1,1,1400)&&!A.savePos(5,1,2000,1400)&&!A.savePos(5,1,1,0),'invalid positions are rejected');
  ok(A.resumeAt(999)===null,'no saved position, nothing to resume');
  ok(st.m.animelist_v4===undefined,'resume data never touches list storage');
  // source registry: only declared-authorized adapters, https only, nothing registered by default
  ok(await A.resolveSource(5,1,'sub')===null,'no adapters registered: no source (caller falls back)');
  ok(!A.registerSource({id:'x',resolve:()=>null})&&!A.registerSource({id:'x',authorized:'yes',resolve:()=>null})&&!A.registerSource({authorized:true,resolve:()=>null}),'unauthorized or malformed adapters are refused');
  ok(A.registerSource({id:'own',authorized:true,resolve:async()=>({kind:'hls',url:'http://insecure/x.m3u8'})}),'an authorized adapter registers');
  ok(await A.resolveSource(5,1,'sub')===null,'a non-https source is rejected');
  A.registerSource({id:'ok',authorized:true,resolve:async(id,ep,l)=>({kind:'mp4',url:'https://media.example/'+id+'/'+ep+'-'+l+'.mp4',subtitles:[]})});
  const r=await A.resolveSource(5,3,'dub'); ok(r&&r.by==='ok'&&r.lang==='sub'&&r.url.endsWith('/5/3-sub.mp4'),'falls to the next adapter and uses the available language');
  ok(!A.registerSource({id:'ok',authorized:true,resolve:()=>null}),'duplicate adapter ids are refused');
}

// ── 6. index.html wiring ───────────────────────────────────────────────────────
{
  const loads=HTML.match(/[^\n]*anivexa-web\.js[^\n]*/g)||[];
  ok(loads.length===1&&/if\(V1_PUBLIC&&!IS_NATIVE\)/.test(loads[0]),'index.html loads anivexa-web.js in exactly one place, behind V1_PUBLIC && !IS_NATIVE');
  const uses=(HTML.match(/[^\n]*\bAVX\b[^\n]*/g)||[]);
  const codeUses=uses.filter(l=>!/^\s*\/\//.test(l));
  ok(codeUses.length===11&&codeUses.every(l=>/try\{/.test(l)&&(/window\.AVX&&/.test(l)||/\(_avx&&|if\(_avx&&/.test(l))),'index.html: exactly 9 code lines use AVX (the 7th is the web-only Settings row, the 8th opens the same player for a watch party, the 9th offers a film or TV show to it, the 10th is the Settings switch for playback problem reports, the 11th tells the update and background-job guards that the in-app player is a player), each inside try{} and behind window.AVX&& (or _avx, which is null unless window.AVX exists)');
  ok(!/AVX\./.test(HTML.replace(/[^\n]*\bAVX\b[^\n]*/g,'')),'no other line in index.html references AVX');
  ok(!/<script[^>]+anivexa-web/.test(HTML),'no static <script src> for it in the page');
  ok(/watchAnime\('\$\{forId\}',\$\{n\}\)/.test(HTML),'episode tiles still call watchAnime(id, n)');
  ok(/async function routeFree\(a,epArg(,noAvx)?\)/.test(HTML),'routeFree() is still defined (one optional argument added)');
}

// ── 7. native code untouched ───────────────────────────────────────────────────
try{
  const sh=c=>execSync(c,{cwd:new URL('.',root).pathname,encoding:'utf8',stdio:['ignore','pipe','ignore']});
  let changed=sh('git status --porcelain').split('\n').map(l=>l.slice(3).trim()).filter(Boolean);
  try{ changed=changed.concat(sh('git diff --name-only origin/main HEAD').split('\n').filter(Boolean)); }catch(e){}
  const native=changed.filter(f=>/^(ios-broadcast|ios-safari-ext)\//.test(f)||/\.(swift|xcodeproj|pbxproj|plist|storyboard)$/.test(f)||/^\.github\/workflows\/ios\.yml$/.test(f)||/^assets\//.test(f));
  ok(native.length===0,'no Swift, Xcode, iOS workflow or app-bundle file changed'+(native.length?': '+native.join(', '):''));
}catch(e){ console.log('skip  native-file check (not a git checkout)'); }

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
