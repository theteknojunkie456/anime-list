// BUTTONS AND HEADINGS ARE IN SENTENCE CASE. "Continue Watching" next to "Watch
// together" was the same kind of label written two ways. This lists the labels the
// app uses and fails if one comes back in Title Case outside a comment.
// Proper names (WatchList, AniList, Home Screen, Safari) are not in the list.
// run: node scripts/label-case-test.mjs
import fs from 'node:fs';
const s=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8').split('\n');
const BAD=['Continue Watching','Continue Reading','Start Watching','Start Reading','Plan to Watch','Plan to Read','Add to List','Your Stats','From Friends','Edit Entry','Save Changes','Preview Import','Toggle All','Import Selected','My Services'];
const hits=[];
s.forEach((l,i)=>{const t=l.trimStart();if(/^(\/\/|\/\*|\*|<!--)/.test(t)||l.includes('Rank my')||i>=30700)return;
  const code=l.split(' // ')[0];BAD.forEach(b=>{if(code.includes(b))hits.push(`line ${i+1}: ${b}`);});});
// The small captions under Stats numbers and on the title page are read, not
// stamped: sentence case, 12px, no tracking.
const css=s.join('\n');
const CAPS=['.sv-mini span','.sv-ring-l','.dt-fk','.dt-eps-tag','.dt-next-k'];
const upper=CAPS.filter(sel=>{const i=css.indexOf('\n'+sel+'{');if(i<0)return true;const body=css.slice(i,css.indexOf('}',i));return /text-transform:\s*uppercase/.test(body)||!/font-size:(12px|calc\(12px\*var\(--tx,1\)\))/.test(body);});
console.log(upper.length?'FAIL  still stamped in capitals or under 12px: '+upper.join(', '):'ok    Stats and title-page captions are sentence case at 12px');
const bad=hits.length+upper.length;
console.log(hits.length?'FAIL  Title Case labels: '+hits.slice(0,8).join('; '):'ok    no Title Case labels in the UI text');
console.log(`\n${2-(hits.length?1:0)-(upper.length?1:0)} passed, ${(hits.length?1:0)+(upper.length?1:0)} failed`);process.exit(bad?1:0);
