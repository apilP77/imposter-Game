import test from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import { createServer } from '../server/index.js';

const emit = (s, ev, data) => new Promise((res) => s.emit(ev, data, res));
const settle = () => new Promise((r) => setTimeout(r, 60));

test('online: server deals each player only their own card; host can redeal', async () => {
  const { server, io } = createServer();
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}`;
  const mk = () => connect(url, { transports: ['websocket'], forceNew: true });
  const clients = [mk(), mk(), mk()];
  const st = [null, null, null];
  clients.forEach((c, i) => c.on('state', (v) => (st[i] = v)));
  const [a, b, c] = clients;

  const created = await emit(a, 'create', { name: 'Ann' });
  assert.ok(created.ok && /^[A-Z2-9]{4}$/.test(created.code));
  assert.ok((await emit(b, 'join', { code: created.code, name: 'Bob' })).ok);
  assert.ok((await emit(c, 'join', { code: created.code, name: 'Cy<script>' })).ok);
  assert.equal((await emit(c, 'join', { code: created.code, name: 'bob' })).ok, false); // duplicate name
  assert.equal((await emit(b, 'start', { cats: ['food'] })).ok, false); // not the host

  assert.ok((await emit(a, 'start', { cats: ['food'] })).ok);
  await settle();
  assert.ok(st.every((s) => s.phase === 'play'));
  assert.ok(st[2].players.some((p) => p.name === 'Cyscript')); // sanitised

  for (const s of st) {
    const text = JSON.stringify(s);
    for (const k of ['secret', 'groupWord', 'impostorWord', 'impostorId', 'votes']) assert.ok(!text.includes(k), k);
  }
  const words = st.map((s) => s.word);
  const odd = words.findIndex((w) => words.filter((x) => x === w).length === 1);
  assert.ok(odd >= 0, 'exactly one player has the different word');
  assert.deepEqual(st.map((s) => s.role === 'impostor'), [0, 1, 2].map((i) => i === odd));

  // host options: Mr. White mode and own words
  assert.ok((await emit(a, 'lobby', {})).ok);
  await settle();
  assert.ok((await emit(a, 'start', { cats: ['custom'], noWord: true, difficulty: 'bogus', custom: [['Samosa', 'Pakora'], ['bad']] })).ok);
  await settle();
  const imps = st.filter((s) => s.role === 'impostor');
  assert.equal(imps.length, 1);
  assert.equal(imps[0].word, '');
  assert.ok(st.filter((s) => s.role === 'group').every((s) => ['Samosa', 'Pakora'].includes(s.word)));
  assert.equal((await emit(b, 'again', {})).ok, false); // only the host redeals
  assert.ok((await emit(a, 'again', {})).ok);
  await settle();
  assert.ok(st.every((s) => s.phase === 'play' && 'word' in s));
  assert.ok((await emit(a, 'lobby', {})).ok);
  await settle();
  assert.ok(st.every((s) => s.phase === 'lobby' && !('word' in s)));

  clients.forEach((s) => s.close());
  io.close();
  server.close();
});
