// Unit tests for the PartyRoom "Up next" queue — run: node cloud/sync-worker.test.mjs
// Drives webSocketMessage() directly with a mocked DO state + sockets (no wrangler needed).
import assert from 'node:assert';
import { PartyRoom } from './sync-worker.js';

function mkRoom() {
  const state = {
    storage: {
      map: new Map(),
      async get(k) { return this.map.get(k); },
      async put(k, v) { this.map.set(k, v); },
      async deleteAll() { this.map.clear(); },
    },
    getWebSockets() { return []; },
  };
  const pr = new PartyRoom(state, {});
  pr.room = { code: 'ABCD', host: 'h1', title: '', animeId: '', ep: 0, img: '', playAt: 0, paused: false, sharing: '', members: { h1: { name: 'Hana' }, v1: { name: 'Vik' } }, chat: [], reacts: [], queue: [], rev: 1 };
  const ws = uid => ({ deserializeAttachment: () => ({ uid, name: pr.room.members[uid].name }) });
  return { pr, send: (uid, msg) => pr.webSocketMessage(ws(uid), JSON.stringify(msg)) };
}

// ── queue-add appends (anyone, not just the host) ───────────────────────────
{
  const { pr, send } = mkRoom();
  await send('v1', { t: 'queue-add', title: 'Frieren', animeId: 'a1', ep: 5, img: 'x.jpg' });
  await send('h1', { t: 'queue-add', title: 'Mushishi', animeId: 'a2', ep: 1, img: '' });
  assert.equal(pr.room.queue.length, 2);
  assert.equal(pr.room.queue[0].title, 'Frieren');
  assert.equal(pr.room.queue[0].by, 'Vik');
  assert.equal(pr.room.queue[0].ep, 5);
  assert.ok(pr.room.queue[0].id.startsWith('v1-'));
  assert.equal(pr.room.queue[1].title, 'Mushishi');
  await send('v1', { t: 'queue-add', title: '', animeId: 'a9', ep: 1, img: '' });   // no title → ignored
  assert.equal(pr.room.queue.length, 2);
  assert.deepEqual(pr.view().queue, pr.room.queue);                                 // queue is in the client view
  assert.deepEqual((await pr.state.storage.get('room')).queue, pr.room.queue);      // and persisted
  console.log('ok  queue-add appends (any member), validates, persists, in view()');
}

// ── queue-add caps at 30 ────────────────────────────────────────────────────
{
  const { pr, send } = mkRoom();
  for (let i = 0; i < 40; i++) await send('v1', { t: 'queue-add', title: 'T' + i, animeId: 'a' + i, ep: 1, img: '' });
  assert.equal(pr.room.queue.length, 30);
  assert.equal(pr.room.queue[0].title, 'T0');   // full queue refuses new adds — the head is untouched
  console.log('ok  queue-add caps at 30, keeps the head');
}

// ── queue-remove deletes by id ──────────────────────────────────────────────
{
  const { pr, send } = mkRoom();
  await send('v1', { t: 'queue-add', title: 'A', animeId: 'a1', ep: 1, img: '' });
  await send('h1', { t: 'queue-add', title: 'B', animeId: 'a2', ep: 2, img: '' });
  await send('h1', { t: 'queue-remove', qid: pr.room.queue[0].id });                // host removes anyone's
  assert.equal(pr.room.queue.length, 1);
  assert.equal(pr.room.queue[0].title, 'B');
  await send('v1', { t: 'queue-remove', qid: pr.room.queue[0].id });                // viewer can't remove others'
  assert.equal(pr.room.queue.length, 1);
  await send('v1', { t: 'queue-add', title: 'C', animeId: 'a3', ep: 3, img: '' });
  await send('v1', { t: 'queue-remove', qid: pr.room.queue[1].id });                // …but can remove their own
  assert.equal(pr.room.queue.length, 1);
  assert.equal(pr.room.queue[0].title, 'B');
  await send('h1', { t: 'queue-remove', qid: 'nope' });                             // unknown id → no-op
  assert.equal(pr.room.queue.length, 1);
  console.log('ok  queue-remove deletes by id (host: any; member: own only)');
}

// ── queue-next: host-only, advances current + removes head + fires the cue ──
{
  const { pr, send } = mkRoom();
  await send('v1', { t: 'queue-add', title: 'Frieren', animeId: 'a1', ep: 5, img: 'x.jpg' });
  await send('v1', { t: 'queue-add', title: 'Mushishi', animeId: 'a2', ep: 1, img: '' });
  await send('v1', { t: 'queue-next' });                                            // not host → ignored
  assert.equal(pr.room.title, '');
  assert.equal(pr.room.queue.length, 2);
  pr.room.paused = true;
  const before = Date.now();
  await send('h1', { t: 'queue-next' });
  assert.equal(pr.room.title, 'Frieren');
  assert.equal(pr.room.animeId, 'a1');
  assert.equal(pr.room.ep, 5);
  assert.equal(pr.room.img, 'x.jpg');
  assert.equal(pr.room.paused, false);
  assert.ok(pr.room.playAt >= before + 3600);                                       // 3·2·1 cue fired
  assert.equal(pr.room.queue.length, 1);
  assert.equal(pr.room.queue[0].title, 'Mushishi');
  assert.ok(pr.room.chat.some(c => c.sys && c.msg === 'Now watching Frieren · Ep 5'));
  await send('h1', { t: 'queue-next' });
  assert.equal(pr.room.title, 'Mushishi');
  assert.equal(pr.room.queue.length, 0);
  const t = pr.room.title;
  await send('h1', { t: 'queue-next' });                                            // empty queue → no-op
  assert.equal(pr.room.title, t);
  console.log('ok  queue-next is host-only, sets current title/ep, pops the head, starts 3·2·1');
}

// ── rooms persisted before the queue existed don't crash ────────────────────
{
  const { pr, send } = mkRoom();
  delete pr.room.queue;                                                             // legacy room shape
  assert.deepEqual(pr.view().queue, []);
  await send('h1', { t: 'queue-next' });                                            // no-op, no throw
  await send('v1', { t: 'queue-add', title: 'A', animeId: 'a1', ep: 1, img: '' });
  assert.equal(pr.room.queue.length, 1);
  console.log('ok  legacy rooms without a queue are handled');
}

// ── screen share: anyone, one at a time, with a line ────────────────────────
{
  const { pr, send } = mkRoom();
  await send('v1', { t: 'share', on: true });                                       // a guest, not the host
  assert.equal(pr.room.sharing, 'v1');
  await send('h1', { t: 'share', on: true });                                       // busy → goes in line
  assert.equal(pr.room.sharing, 'v1');
  assert.deepEqual(pr.view().shareQueue, ['h1']);
  await send('h1', { t: 'share', on: true });                                       // asking twice does not double up
  assert.deepEqual(pr.view().shareQueue, ['h1']);
  await send('v1', { t: 'share', on: false });                                      // current sharer stops
  assert.equal(pr.room.sharing, '');                                                // turn is reserved, not auto-started
  assert.deepEqual(pr.view().shareQueue, ['h1']);
  await send('v1', { t: 'share', on: true });                                       // someone else cannot jump the line
  assert.equal(pr.room.sharing, '');
  assert.deepEqual(pr.view().shareQueue, ['h1', 'v1']);
  await send('h1', { t: 'share', on: true });                                       // head of the line takes the turn
  assert.equal(pr.room.sharing, 'h1');
  assert.deepEqual(pr.view().shareQueue, ['v1']);
  await send('v1', { t: 'share', on: false });                                      // stepping out of the line
  assert.deepEqual(pr.view().shareQueue, []);
  console.log('ok  screen share: any member, one at a time, a line that reserves the next turn');
}
{
  const { pr, send } = mkRoom();
  await send('v1', { t: 'share', on: true });
  await send('h1', { t: 'share', on: true });
  await send('v1', { t: 'share-skip', uid: 'h1' });                                 // not host → ignored
  assert.deepEqual(pr.view().shareQueue, ['h1']);
  await send('h1', { t: 'share-skip', uid: 'h1' });
  assert.deepEqual(pr.view().shareQueue, []);
  await send('v1', { t: 'voice', on: true, cam: true });
  assert.deepEqual(pr.view().cams, ['v1']);
  await send('v1', { t: 'voice', on: true, cam: false });
  assert.deepEqual(pr.view().cams, []);
  assert.deepEqual(pr.view().voice, ['v1']);
  console.log('ok  host can skip a person in line; camera state rides on the voice entry');
}

console.log('\nAll PartyRoom queue tests passed.');
