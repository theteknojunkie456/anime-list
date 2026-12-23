// ONE-TIME: cut the single-file index.html into src/parts. Kept so the cut is reproducible.
import {readFileSync, writeFileSync, mkdirSync, rmSync} from 'node:fs';
const lines=readFileSync('index.html','utf8').split('\n'); // join('\n') restores it exactly
const find=(re,from=0)=>{for(let i=from;i<lines.length;i++)if(re.test(lines[i]))return i;return -1;};
const styleOpen=find(/^<style/), styleClose=find(/^<\/style>/,styleOpen);
const jsOpen=find(/^<script>$/,styleClose), jsClose=lines.map((l,i)=>/^<\/script>/.test(l)?i:-1).filter(i=>i>jsOpen)[0];
const TARGET=1000;
// A cut goes before a column-0 declaration (with its leading comment block), never mid-block.
function cuts(a,b,isStart){ // a..b-1 is the body; returns start indices of each chunk
  const out=[a]; let last=a;
  for(let i=a+1;i<b;i++){
    if(i-last<TARGET||!isStart(lines[i])||lines[i-1].trim()!=='' && !/^\s*(\/\/|\/\*|\*)/.test(lines[i-1]))continue;
    let j=i; while(j>last+1&&/^\s*(\/\/|\/\*|\*)/.test(lines[j-1]))j--;
    out.push(j); last=j;
  }
  return out;
}
const cssStart=l=>/^(\.|#|@|[a-z]|\*|:)/.test(l)||/^\/\*/.test(l);
const jsStart=l=>/^(async function |function |const |let |var |class )/.test(l);
const segs=[]; // [name, from, toExclusive]
segs.push(['00-head.html',0,styleOpen+1]);
const c=cuts(styleOpen+1,styleClose,cssStart); c.push(styleClose);
c.slice(0,-1).forEach((s,k)=>segs.push([`css-${String(k+1).padStart(2,'0')}.css`,s,c[k+1]]));
segs.push(['markup.html',styleClose,jsOpen+1]);
const j=cuts(jsOpen+1,jsClose,jsStart); j.push(jsClose);
j.slice(0,-1).forEach((s,k)=>{
  const names=[];for(let i=s;i<j[k+1]&&names.length<3;i++){const m=lines[i].match(/^(?:async )?function ([A-Za-z_$][\w$]*)/);if(m)names.push(m[1]);}
  segs.push([`js-${String(k+1).padStart(2,'0')}-${(names[0]||'misc').replace(/[^\w]/g,'')}.js`,s,j[k+1]]);
});
segs.push(['zz-tail.html',jsClose,lines.length]);
rmSync('src/parts',{recursive:true,force:true}); mkdirSync('src/parts',{recursive:true});
segs.forEach(([n,a,b],k)=>writeFileSync('src/parts/'+n,lines.slice(a,b).join('\n')+(k<segs.length-1?'\n':'')));
writeFileSync('src/manifest.json',JSON.stringify({note:'Order matters. Built into index.html by scripts/build-index.mjs.',parts:segs.map(s=>s[0])},null,1)+'\n');
console.log(segs.length+' parts');
