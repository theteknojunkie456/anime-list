// Comments on an episode, between friends: one key per person per show, readable by whoever holds
// the friend code, writable only by the person it belongs to.
// Run: node cloud/comments.test.mjs
import assert from 'node:assert';
import worker from './sync-worker.js';

const mkEnv = () => { const map = new Map(); return { LISTS: {
  async get(k){ return map.has(k) ? map.get(k) : null; },
  async put(k,v){ map.set(k,v); },
  async delete(k){ map.delete(k); },
}, _map: map }; };
const call = (env, body) => worker.fetch(new Request('https://s/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env, { waitUntil(){} }).then(r => r.json().then(j => ({ status: r.status, ...j })));
let pass = 0; const ok = m => { pass++; console.log('ok  ' + m); };
const sleepPast = env => { for (const [k, v] of env._map) if (k.startsWith('cm:')) { const j = JSON.parse(v); j.list.forEach(m => m.at -= 10000); env._map.set(k, JSON.stringify(j)); } };

const env = mkEnv(), ME = 'mycode1234567', PAL = 'palcode7654321', K = 'k'.repeat(24), K2 = 'z'.repeat(24);
const mine = { op:'cm_send', code:ME, key:K, name:'Sam', show:'16498', ep:4, text:'  that  ending!\u0000\n ', t:1290 };
const a = await call(env, mine);
assert.equal(a.ok, true); assert.equal(a.comment.text, 'that ending!'); assert.equal(a.comment.t, 1290); ok('a comment is stored as tidy plain text with its place in the episode');
assert.ok(![...env._map.values()].some(v => v.includes(K))); ok('the write key itself is never stored, only its hash');
assert.equal((await call(env, { ...mine, text:'again' })).status, 429); ok('a second comment straight away is refused');
sleepPast(env);
assert.equal((await call(env, { ...mine, key:K2, text:'not me' })).status, 403); ok('someone holding only the friend code cannot write as that person');
assert.equal((await call(env, { ...mine, key:'', text:'not me' })).status, 403); ok('...nor with no key at all');
assert.equal((await call(env, { ...mine, text:'' })).status, 400); ok('an empty comment is refused');
assert.equal((await call(env, { ...mine, show:'Attack on Titan' })).status, 400); ok('a title in place of a show number is refused');
assert.equal((await call(env, { ...mine, ep:5, text:'x'.repeat(900) })).comment.text.length, 500); ok('a long comment is cut at 500 characters');
await call(env, { op:'cm_send', code:PAL, key:K2, name:'Pal', show:'16498', ep:4, text:'agreed' });
await call(env, { op:'cm_send', code:PAL, key:K2, name:'Pal', show:'20', ep:1, text:'other show' });

const l = await call(env, { op:'cm_list', show:'16498', codes:[ME, PAL, 'nobodyhere12345', 'bad code'] });
assert.deepEqual(l.comments.map(c => c.name + ':' + c.ep + ':' + c.text.slice(0, 6)), ['Sam:4:that e', 'Sam:5:xxxxxx', 'Pal:4:agreed']); ok('reading returns the comments of the codes asked for, for that show only, oldest first');
assert.equal((await call(env, { op:'cm_list', show:'16498', codes:[PAL] })).comments.length, 1); ok('...and nothing from a code that was not asked for');

assert.equal((await call(env, { op:'cm_del', code:ME, key:K2, show:'16498', id:a.comment.id })).status, 403); ok('nobody else can delete it');
assert.equal((await call(env, { op:'cm_del', code:ME, key:K, show:'16498', id:a.comment.id })).ok, true);
assert.deepEqual((await call(env, { op:'cm_list', show:'16498', codes:[ME] })).comments.map(c => c.ep), [5]); ok('its writer can');

// A second device of the same person has no write key yet, but holds the private sync code.
env._map.set('list:syncsecret12345', JSON.stringify({ data: { extra: { friend_code: ME } } }));
sleepPast(env);
assert.equal((await call(env, { ...mine, key:K2, sync:'syncsecret12345', text:'from my other device' })).ok, true); ok('the private sync code also proves a comment is yours');
assert.equal((await call(env, { ...mine, key:K2, sync:'wrongsync1234567', text:'nope' })).status, 403); ok('...and a wrong one does not');

// Spoiler mark and pictures
sleepPast(env);
const JPG = '/9j/' + 'A'.repeat(400);
const pic = await call(env, { ...mine, text:'', sp:true, img:JPG });
assert.equal(pic.ok, true); assert.equal(pic.comment.sp, 1); assert.equal(pic.comment.img, 1); assert.equal(pic.comment.text, ''); ok('a picture alone, marked a spoiler, is accepted');
assert.ok(!env._map.get('cm:' + ME + ':16498').includes(JPG)); ok('the picture is kept beside the comment, not inside the list friends download');
const lp = (await call(env, { op:'cm_list', show:'16498', codes:[ME] })).comments.find(c => c.id === pic.comment.id);
assert.equal(lp.sp, 1); assert.equal(lp.img, 1); ok('the list says a comment is a spoiler and has a picture');
assert.equal((await call(env, { op:'cm_img', code:ME, id:pic.comment.id })).img, 'data:image/jpeg;base64,' + JPG); ok('the picture is fetched by the writer\'s code and the comment id');
assert.equal((await call(env, { op:'cm_img', code:PAL, id:pic.comment.id })).status, 404); ok('...and not under anyone else\'s code');
sleepPast(env);
assert.equal((await call(env, { ...mine, img:'PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+' })).status, 400); ok('anything that is not a JPEG is refused');
assert.equal((await call(env, { ...mine, img:'/9j/' + 'A'.repeat(500000) })).status, 400); ok('an oversized picture is refused');
await call(env, { op:'cm_del', code:ME, key:K, show:'16498', id:pic.comment.id });
assert.equal((await call(env, { op:'cm_img', code:ME, id:pic.comment.id })).status, 404); ok('deleting the comment deletes its picture');

// With the Durable Object bound (as deployed), comments never spend a KV write.
{
  const e2 = mkEnv(), boxes = new Map(); let kvWrites = 0;
  const put = e2.LISTS.put; e2.LISTS.put = async (k, v) => { kvWrites++; return put(k, v); };
  e2.LISTBOX = { idFromName: n => n, get: n => ({ fetch: async (u, o) => { const p = new URL(u).pathname; if (p === '/put') boxes.set(n, o.body); else if (p === '/drop') boxes.delete(n); return new Response(p === '/get' ? (boxes.get(n) || '') : 'ok'); } }) };
  const c = await call(e2, { ...mine, img: JPG });
  assert.equal(c.ok, true); assert.equal((await call(e2, { op:'cm_list', show:'16498', codes:[ME] })).comments.length, 1);
  assert.equal(kvWrites, 0); ok('with Durable Objects bound, a comment and its picture use no KV writes');
  await call(e2, { op:'cm_del', code:ME, key:K, show:'16498', id:c.comment.id });
  assert.equal((await call(e2, { op:'cm_img', code:ME, id:c.comment.id })).status, 404); assert.equal((await call(e2, { op:'cm_list', show:'16498', codes:[ME] })).comments.length, 0); ok('...and deleting removes both there');
}
console.log(`\n${pass} passed`);
