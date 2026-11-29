// A tester's note has to arrive, and nobody but him may read it back.
// Run: node cloud/feedback.test.mjs
import assert from 'node:assert';
import worker from './sync-worker.js';

const mkEnv = (tok) => { const map = new Map(); return { LISTS: {
  async get(k){ return map.has(k) ? map.get(k) : null; },
  async put(k,v){ map.set(k,v); },
  async delete(k){ map.delete(k); },
  async list({ prefix, limit }){ return { keys: [...map.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(name => ({ name })) }; },
}, ...(tok ? { ADMIN_TOKEN: tok } : {}), _map: map }; };
const call = (env, body) => worker.fetch(new Request('https://s/', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}), env, { waitUntil(){} }).then(r => r.json().then(j => ({ status: r.status, ...j })));
let pass = 0; const ok = m => { pass++; console.log('ok  ' + m); };

{
  const env = mkEnv('s3cret');
  const r = await call(env, { op:'fb_send', text:'the schedule is a day behind for me', v:'1.0', ua:'iPhone', where:'schedule' });
  assert.equal(r.ok, true);
  ok('a note is accepted');

  const empty = await call(env, { op:'fb_send', text:'  ' });
  assert.equal(empty.status, 400);
  ok('an empty one is not');

  const denied = await call(env, { op:'fb_list', token:'wrong' });
  assert.equal(denied.status, 403);
  ok('reading them needs the token');

  const open = await call(mkEnv(null), { op:'fb_list', token:'' });
  assert.equal(open.status, 403);
  ok('and with no token configured, nobody can read them at all');

  const got = await call(env, { op:'fb_list', token:'s3cret' });
  assert.equal(got.feedback.length, 1);
  assert.equal(got.feedback[0].text, 'the schedule is a day behind for me');
  ok('he can read it back');

  // two notes in the same millisecond must not land on the same key
  const e2 = mkEnv('s3cret');
  await Promise.all([call(e2, { op:'fb_send', text:'one' }), call(e2, { op:'fb_send', text:'two' })]);
  const both = await call(e2, { op:'fb_list', token:'s3cret' });
  assert.equal(both.feedback.length, 2, 'both notes must survive');
  ok('two notes at once do not overwrite each other');

  // nothing about the list may ride along
  const sent = JSON.parse(e2._map.get([...e2._map.keys()].find(k => k.startsWith('fb:'))));
  for (const k of Object.keys(sent)) assert.ok(['at','text','v','ua','where'].includes(k), 'unexpected field: ' + k);
  ok('a note carries the message and the build, and nothing of the list');
}
console.log(`\n${pass} checks passed`);
