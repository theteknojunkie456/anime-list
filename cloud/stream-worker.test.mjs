// The stream worker's access rules, with no network and no scraping: every request that is
// not allowed must be refused before the worker looks anything up. (The old file here
// imported a package that does not exist and asserted `true` -- it never tested anything.)
import assert from 'node:assert/strict';
import worker from './stream-worker.js';

const env = { STREAM_TOKEN: 'test-token-123' };
const BASE = 'https://stream.example/resolve';
const post = (q, body) => new Request(BASE + q, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
let passed = 0, failed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '  ' + e.message); }
}

await t('no token is refused (401)', async () => {
  const r = await worker.fetch(post('', { title: 'x', episode: 1 }), env);
  assert.equal(r.status, 401);
});
await t('a wrong token is refused (401)', async () => {
  const r = await worker.fetch(post('?token=nope', { title: 'x', episode: 1 }), env);
  assert.equal(r.status, 401);
});
await t('an unset STREAM_TOKEN never accepts an empty token', async () => {
  const r = await worker.fetch(post('?token=', { title: 'x', episode: 1 }), {});
  assert.equal(r.status, 401);
});
await t('GET is refused (405)', async () => {
  const r = await worker.fetch(new Request(BASE + '?token=test-token-123'), env);
  assert.equal(r.status, 405);
});
await t('a bad episode with the right token is a 400, before any lookup', async () => {
  const r = await worker.fetch(post('?token=test-token-123', { title: 'x', episode: 0 }), env);
  assert.equal(r.status, 400);
});
await t('CORS preflight allows only the app origins', async () => {
  const ok = await worker.fetch(new Request(BASE, { method: 'OPTIONS', headers: { Origin: 'https://theteknojunkie456.github.io' } }), env);
  const bad = await worker.fetch(new Request(BASE, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), env);
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), 'https://theteknojunkie456.github.io');
  assert.equal(bad.headers.get('Access-Control-Allow-Origin'), '');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
