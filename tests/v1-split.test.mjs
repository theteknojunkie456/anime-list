// The public v1 is the tracker. This checks the wiring that makes it so, in the
// one file that ships: index.html.  Run: node tests/v1-split.test.mjs
//
// It cannot prove what a browser draws -- it proves that every gate is still
// there. Each one was added because the feature behind it is NOT in the public
// build, and a gate removed by accident ships that feature to everybody.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = readFileSync(join(dirname(dirname(fileURLToPath(import.meta.url))), 'index.html'), 'utf8');
let pass = 0;
const ok = m => { pass++; console.log('ok  ' + m); };
const has = (needle, msg) => { assert.ok(src.includes(needle), msg + '\n   missing: ' + needle.slice(0, 90)); ok(msg); };

// ── which build is this ─────────────────────────────────────────────────────
has("const V1_PUBLIC=!IS_NATIVE&&!isPrivateHost(location.hostname)",
  'the public build is decided once: not the native app, not a private host');
has("document.body.classList.add('v1public')", 'and says so on the body, for the CSS to key off');
has('body.v1public .v1-cut{display:none!important;}', 'the stylesheet hides every way in');

// ── the ways in are marked ──────────────────────────────────────────────────
for (const [mark, what] of [
  ['class="nbtn v1-cut" id="nav-sources"', 'the Sources button in the nav bar'],
  ['class="set-tile v1-cut" onclick="openSources(0)"', 'the Sources tile in settings'],
  ['class="aitab v1-cut" id="at-chat"', 'the AI Chat tab'],
]) has(mark, what + ' is hidden in the public build');

// ── and the handlers refuse anyway ──────────────────────────────────────────
has("V1_PUBLIC&&(id==='sourceSheet'||id==='srcOfferSheet'||id==='keySheet'||id==='partySheet'))return;",
  'openSheet refuses the cut sheets whatever opened them');
has('class="hub-card party party-only"',
  'the Watch party card carries party-only, which is what the stylesheet hides');
has("V1_PUBLIC&&t==='chat')t='rec';", 'asking for the chat tab lands on Suggest instead');
has("V1_PUBLIC)?[]:customServices()", 'where-to-watch offers no custom sites');
has("(IS_NATIVE||(typeof V1_PUBLIC!=='undefined'&&V1_PUBLIC))?[]:adminSources()",
  'and no admin-recommended sources');
has("(typeof V1_PUBLIC!=='undefined'&&V1_PUBLIC))){ openExternal(target); return true; }",
  'nothing is framed: the public build hands off to whoever holds the licence');

has('body.v1public [onclick*="readManga"]{display:none!important;}',
  'every Read now button is hidden, wherever it was generated');
has("V1_PUBLIC)return;", 'and readManga itself refuses, silently');
has("V1_PUBLIC){ try{ routeFree(a); }catch(e){} return; }",
  'Watch goes straight to the official links instead of asking for a source');

// ── feedback: in both builds, and carrying nothing of the list ──────────────
has('id="fbSheet"', 'the feedback sheet is there');
has('onclick="closeAll();setTimeout(openFeedback,240)"', 'and a way into it from settings');
assert.ok(!/id="fbSheet"[\s\S]{0,400}v1-cut/.test(src), 'feedback must NOT be cut from the public build');
ok('feedback is in the public build too -- it is the whole point of testing');
assert.ok(/op:'fb_send'[\s\S]{0,400}ua:/.test(src) && !/op:'fb_send'[\s\S]{0,400}anime/.test(src),
  'the feedback POST must not carry the list');
ok('a note carries the message and the build, not what they are watching');

// ── what v1 KEEPS must not have been cut by mistake ─────────────────────────
for (const [needle, what] of [
  ['WATCH_PRESETS', 'the free-to-watch presets'],
  ["sec(availShown.length?'Available now — official':''", 'the official "available now" links'],
  ['id="at-rec"', 'the Suggest tab, which For You runs on'],
  ['id="at-rank"', 'the Rank tab'],
  ['openFriends', 'Friends'],
  ["id=\"notifySheet\"", 'notifications'],
  ['id="importSheet"', 'import'],
]) has(needle, what + ' is still here');

// the gates must not have been written so they fire in the official app too
assert.ok(!/V1_PUBLIC\s*=\s*true/.test(src), 'V1_PUBLIC must be decided at runtime, never pinned on');
ok('the flag is never hard-coded on');

console.log(`\n${pass} checks passed`);
