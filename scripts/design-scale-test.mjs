// THE SCALES HOLD. The design pass (docs/DESIGN_PASS.md, group A) put spacing, motion,
// shadows, line-height and hover rules on one scale each. This reads the stylesheet and
// fails when a new rule goes off them, so the next change picks from the list.
// No browser.   run: node scripts/design-scale-test.mjs
import {readFileSync} from 'node:fs';
const src=readFileSync('index.html','utf8');
const a=src.indexOf('<style'), css=src.slice(src.indexOf('>',a)+1, src.indexOf('</style>',a)).replace(/\/\*[\s\S]*?\*\//g,'');
let pass=0,fail=0;
const t=(name,bad)=>{ if(!bad.length){pass++;console.log('ok    '+name);} else {fail++;console.log('FAIL  '+name+'  ('+bad.length+')  '+bad.slice(0,6).join('  |  '));} };
const rules=[]; // {sel, body, media[]}
{ const stack=[]; let last=0; const re=/[{}]/g; let m;
  while((m=re.exec(css))){ if(m[0]==='{'){ stack.push({pre:css.slice(last,m.index).trim(),at:m.index}); last=m.index+1; }
    else{ const top=stack.pop(); const body=css.slice(top.at+1,m.index);
      if(!top.pre.startsWith('@')&&!body.includes('{'))rules.push({sel:top.pre,body,media:stack.map(s=>s.pre)});
      last=m.index+1; } } }
const SCALE=new Set([0,1,2,4,6,8,12,16,20,24,28,32]);
const plain=v=>!/calc|var\(|env\(|%|em\b/.test(v);
const offScale=(prop)=>{ const bad=[]; const re=new RegExp('(?<![-\\w])'+prop+':([^;}]+)','g');
  for(const r of rules){ let m; while((m=re.exec(r.body))){ const v=m[1]; if(!plain(v))continue;
    for(const x of v.matchAll(/(?<![\d.\w-])(\d+)px/g)){ const k=+x[1]; if(k<34&&!SCALE.has(k))bad.push(r.sel.slice(-40)+' '+prop.replace(/\(.*/,'')+':'+v.trim()); } } }
  return bad; };
t('every gap is on the spacing scale', offScale('(?:row-|column-)?gap'));
t('every margin is on the spacing scale', offScale('margin(?:-(?:top|right|bottom|left))?'));
{ const bad=[]; for(const r of rules){ if(/retro/.test(r.sel))continue;
    for(const m of r.body.matchAll(/box-shadow:([^;}]+)/g)){ if(/^0 \d+px \d+px(?: -?\d+px)? rgba\(0,\s*0,\s*0,\s*[\d.]+\)$/.test(m[1].trim()))bad.push(r.sel.slice(-40)+' '+m[1].trim()); } }
  t('a plain drop shadow is one of the three elevation tokens', bad); }
{ const bad=[]; for(const r of rules){ for(const m of r.body.matchAll(/(?<![-\w])transition(?:-duration)?:([^;}]+)/g)){
      for(const part of m[1].replace(/\([^()]*\)/g,'').split(',')){ const x=part.match(/(?<![\w.-])(\d*\.\d+|\d+)(m?s)\b/); if(!x)continue;
        const ms=x[2]==='ms'?+x[1]:+x[1]*1000; if(ms>0&&ms<=450)bad.push(r.sel.slice(-40)+' '+part.trim()); } } }
  t('a transition under half a second uses --dur-press, --dur-move or --dur-sheet', bad); }
{ const bad=[]; for(const r of rules){ if(r.sel.includes(':hover')&&!r.media.some(q=>q.replace(/\s/g,'').includes('hover:hover')))bad.push(r.sel.slice(-60)); }
  t('every :hover rule is inside a hover-capable media block', bad); }
{ const OK=new Set(['0','.92','1','1.02','1.2','1.35','1.5']); const bad=[];
  for(const r of rules)for(const m of r.body.matchAll(/line-height:\s*([^;}]+)/g)){ const v=m[1].trim(); if(/^[\d.]+$/.test(v)&&!OK.has(v))bad.push(r.sel.slice(-40)+' '+v); }
  t('line-height is 1.2, 1.35 or 1.5 (1 and below for display)', bad); }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
