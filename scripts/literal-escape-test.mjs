// A — typed into the HTML itself is not parsed by anything: it shows on the
// screen as the six characters. Only JavaScript strings turn it into a dash.
// This reads the page without its <script> and <style> bodies and fails on any.
// run: node scripts/literal-escape-test.mjs
import fs from 'node:fs';
const s=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const t=s.replace(/(<(script|style)\b[^>]*>)([\s\S]*?)(<\/\2>)/gi,(m,a,_,b,c)=>a+b.replace(/[^\n]/g,' ')+c);
const bad=[...t.matchAll(/\\u[0-9a-fA-F]{4}|\\x[0-9a-fA-F]{2}/g)].map(m=>'line '+(t.slice(0,m.index).split('\n').length)+' '+m[0]);
const doubled=[...s.matchAll(/\\\\u[0-9a-fA-F]{4}/g)].length;
console.log(bad.length?'FAIL  literal escapes in the markup: '+bad.join(', '):'ok    no literal escapes in the markup');
console.log(doubled?'FAIL  doubled \\\\u escapes in scripts: '+doubled:'ok    no doubled \\\\u escapes in scripts');
const f=(bad.length?1:0)+(doubled?1:0);
console.log(`\n${2-f} passed, ${f} failed`);process.exit(f?1:0);
