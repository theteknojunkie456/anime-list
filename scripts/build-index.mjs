// index.html is BUILT from src/parts/* in the order listed in src/manifest.json. The parts are
// verbatim slices of the old single file, so the output is byte-identical to it (the check
// below proves that, and CI runs it). Edit a part, run `node scripts/build-index.mjs`, commit
// both. `--check` builds in memory and fails if index.html is out of step with src/.
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const parts=JSON.parse(readFileSync(join(root,'src/manifest.json'),'utf8')).parts;
const built=parts.map(p=>readFileSync(join(root,'src/parts',p),'utf8')).join('');
if(process.argv.includes('--check')){
  const cur=readFileSync(join(root,'index.html'),'utf8');
  if(cur!==built){console.error('index.html is out of step with src/parts. Edit the part, not index.html: run `node scripts/build-index.mjs`. If you edited index.html directly, port the change into the matching src/parts file first.');process.exit(1);}
  console.log('build-index: index.html matches src/parts ('+parts.length+' parts)');
}else{writeFileSync(join(root,'index.html'),built);console.log('build-index: wrote index.html from '+parts.length+' parts');}
