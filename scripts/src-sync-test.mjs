// index.html is built from src/parts (see docs/ORGANIZE.md step 3). This fails when the two have drifted,
// which is what happens when someone edits index.html directly instead of the part.
import {spawnSync} from 'node:child_process';
const r=spawnSync(process.execPath,['scripts/build-index.mjs','--check'],{encoding:'utf8'});
const ok=r.status===0;
console.log((ok?'ok    ':'FAIL  ')+(ok?r.stdout.trim():(r.stderr||r.stdout).trim()));
console.log(`\n${ok?1:0} passed, ${ok?0:1} failed`);process.exit(ok?0:1);
