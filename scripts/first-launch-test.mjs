// FIRST LAUNCH: A fresh profile should see the onboarding, then an empty list.
//
// Seeds nothing — a truly new install has no data at all. Checks that the app
// shows its first-run screen, has no uncaught errors, and after dismissing the
// tutorial shows an add-a-show prompt rather than a blank page.
//   run: node scripts/first-launch-test.mjs

import {spawn} from 'node:child_process';
import {rmSync, existsSync} from 'node:fs';

const PORT=9662, DBG=9664;
const CHS=process.env.CHS||`${process.env.HOME}/Apps/chrome-headless-shell/chrome-headless-shell/mac_arm-158.0.8127.88/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
if(!existsSync(CHS)){console.log('  skipped: no chrome-headless-shell at '+CHS);process.exit(0);}

const wait=ms=>new Promise(r=>setTimeout(r,ms));
let pass=0,fail=0;
const t=(n,ok,why)=>{ok?pass++:fail++;console.log((ok?'ok  ':'FAIL')+'  '+n+(ok?'':' -> '+why));};

async function withBrowser(name,fn){
  const PROFILE=`${process.env.TMPDIR||'/tmp'}/wl-first-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),stdio:'ignore'});
  const ch=spawn(CHS,['--remote-debugging-port='+DBG,`--user-data-dir=${PROFILE}`,'--remote-allow-origins=*',
    '--mute-audio','--no-first-run','about:blank'],{stdio:'ignore'});
  try{
    let tabs=null;
    for(let i=0;i<120;i++){await wait(250);try{tabs=await (await fetch(`http://127.0.0.1:${DBG}/json/list`)).json();if(tabs?.length)break;}catch(e){}}
    const page=tabs?.find(x=>x.type==='page'); if(!page)throw new Error('could not reach the test browser');
    const ws=new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r,j)=>{ws.onopen=r;ws.onerror=()=>j(new Error('devtools refused'));});
    let id=0;const w={};ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&w[m.id]){w[m.id](m);delete w[m.id];}};
    const cmd=(m,p={})=>new Promise(r=>{const i=++id;w[i]=r;ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(w[i]){delete w[i];r({});}},45000);});
    const ev=async x=>{const r=await cmd('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});
      if(r.result?.exceptionDetails)throw new Error((r.result.exceptionDetails.exception?.description||'page error').split('\n')[0]);
      return r.result?.result?.value;};
    const until=async(expr,ms=30000)=>{const t0=Date.now();for(;;){try{if(await ev(expr))return true;}catch(e){}if(Date.now()-t0>ms)return false;await wait(300);}};
    const go=async url=>{await cmd('Page.navigate',{url});await wait(400);};
    await cmd('Page.enable');
    // Block network so the app doesn't reach the cloud for a list.
    await cmd('Page.addScriptToEvaluateOnNewDocument',{source:'if(location.pathname.endsWith("index.html"))window.fetch=()=>new Promise(()=>{});'});
    await fn({ev,until,go});
    try{ws.close();}catch(e){}
  }catch(e){t(name,false,e.message);}
  finally{try{ch.kill();}catch(e){}try{srv.kill();}catch(e){}for(let i=0;i<40&&ch.exitCode===null&&ch.signalCode===null;i++)await wait(50);try{rmSync(PROFILE,{recursive:true,force:true});}catch(e){}}
}

const ORIGIN=`http://localhost:${PORT}`;
const APP=`${ORIGIN}/index.html`;

console.log('first-launch (browser):');

await withBrowser('fresh profile shows onboarding',async({ev,until,go})=>{
  await go(APP);
  // The onboarding screen should appear for a new user.
  const onbShown=await until(`document.getElementById('onb')?.classList.contains('on')`,30000);
  t('fresh profile: onboarding screen is shown',onbShown,'onb element never got .on class');

  // No uncaught errors should have fired.
  const errCount=await ev(`window.__err_count||0`);
  t('fresh profile: no uncaught errors',errCount===0,`${errCount} errors`);

  // Dismiss the onboarding by calling finishOnb().
  await ev(`finishOnb()`);
  // Wait for it to close.
  const onbClosed=await until(`!document.getElementById('onb')?.classList.contains('on')`,10000);
  t('fresh profile: onboarding can be dismissed',onbClosed,'onb never closed after finishOnb()');

  // After dismissing, the empty list should show a welcome/add prompt.
  const hasWelcome=await until(`document.querySelector('.empty-welcome')||document.querySelector('.empty .hero-cta')`,15000);
  t('fresh profile: empty list shows add-a-show prompt',hasWelcome,'no empty state or welcome message');

  // The prompt should contain actionable text.
  const promptText=await ev(`(document.querySelector('.empty p')||{}).textContent||''`);
  t('fresh profile: prompt has visible text',promptText.length>10,'prompt text too short: '+promptText.slice(0,40));
});

console.log('');
console.log(fail?`${fail} failed, ${pass} passed`:`${pass} checks passed`);
process.exit(fail?1:0);
