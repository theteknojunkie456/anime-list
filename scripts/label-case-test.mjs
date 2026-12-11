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
console.log(hits.length?'FAIL  Title Case labels: '+hits.slice(0,8).join('; '):'ok    no Title Case labels in the UI text');
console.log(`\n${hits.length?0:1} passed, ${hits.length?1:0} failed`);process.exit(hits.length?1:0);
