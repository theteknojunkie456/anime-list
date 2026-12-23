// A playback problem report has to arrive, carry nothing free-form, and be readable only by the owner.
// Run: node cloud/playback-report.test.mjs
import assert from 'node:assert';
import worker from './sync-worker.js';

const mkEnv = (tok) => { const map = new Map(); return { LISTS: {
  async get(k){ return map.has(k) ? map.get(k) : null; },
  async put(k,v){ map.set(k,v); },
  async delete(k){ map.delete(k); },
  async list({ prefix, limit }){ return { keys: [...map.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(name => ({ name })) }; },
}, ...(tok ? { ADMIN_TOKEN: tok } : {}), _map: map }; };
const call = (env, body, headers = {}) => worker.fetch(new Request('https://s/', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
}), env, { waitUntil(){} }).then(r => r.json().then(j => ({ status: r.status, ...j })));
let pass = 0; const ok = m => { pass++; console.log('ok  ' + m); };

const env = mkEnv('s3cret');
const good = { op:'pf_send', src:'animepapa', show:'16498', ep:4, lang:'dub', why:'low', q:480, to:'vidrift', on:'anisrc,animepapa,vidrift', ua:'iOS Safari', v:'' };
assert.equal((await call(env, good, { 'CF-Connecting-IP': '203.0.113.9' })).ok, true); ok('a report is accepted');
assert.equal((await call(env, { ...good, show:'imdb:tt1375666' })).ok, true); ok('a film is keyed by its IMDb id');
assert.equal((await call(env, { op:'pf_send', src:'animepapa', show:'Attack on Titan', why:'low' })).status, 400); ok('a title in place of a show number is refused');
assert.equal((await call(env, { op:'pf_send', src:'x', show:'1', why:'because I said so' })).status, 400); ok('a reason that is not one of the known ones is refused');

await call(env, { ...good, show:'7', ua:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)', extra:'sync-code-123', text:'hello', lang:'klingon' });
const stored = [...env._map.entries()].filter(([k]) => k.startsWith('pf:')).map(([,v]) => JSON.parse(v));
assert.equal(stored.length, 3);
const odd = stored.find(r => r.show === '7');
assert.equal(odd.ua, ''); assert.equal(odd.lang, ''); assert.ok(!('extra' in odd) && !('text' in odd));
ok('a full user agent, an unknown language and extra fields are dropped, not stored');
assert.ok(stored.every(r => Object.keys(r).sort().join() === 'at,ep,lang,on,q,show,src,to,ua,v,why')); ok('only the listed fields are ever stored');
assert.ok(![...env._map.values()].some(v => /203\.0\.113\.9/.test(v))); ok('the sender\'s address is not stored');

assert.equal((await call(env, { op:'pf_list', token:'wrong' })).status, 403); ok('reading them needs the token');
assert.equal((await call(mkEnv(null), { op:'pf_list', token:'' })).status, 403); ok('with no token configured, nobody can read them');
const got = await call(env, { op:'pf_list', token:'s3cret' });
assert.equal(got.reports.length, 3); assert.equal(got.reports.filter(r => r.src === 'animepapa').length, 3); ok('the owner can read them back');
assert.equal((await call(env, { op:'fb_list', token:'s3cret' })).feedback.length, 0); ok('they are kept apart from feedback notes');
console.log(`\n${pass} passed`);
