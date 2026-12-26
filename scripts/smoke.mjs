// Live check against a running `npm run dev` (or a deployed URL). Needs Node 22+ (built-in WebSocket).
// Usage: node scripts/smoke.mjs [baseUrl=http://localhost:3000]
import assert from 'node:assert/strict';
import { newRoomCode } from '../public/js/core.js';

const base = process.argv[2] || 'http://localhost:3000';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function player(code) {
  const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws/${code}`);
  const p = { ws, state: null, got: [], acks: new Map(), seq: 0 };
  p.ready = new Promise((res, rej) => ((ws.onopen = res), (ws.onerror = rej)));
  ws.onmessage = (e) => {
    if (e.data === 'pong') return p.got.push('pong');
    const m = JSON.parse(e.data);
    if (m.t === 'ack') return p.acks.get(m.i)?.(m.d);
    if (m.t === 'state') p.state = m.d;
    p.got.push(m.t);
  };
  p.emit = (t, d = {}) => new Promise((res) => ((p.acks.set(++p.seq, res), ws.send(JSON.stringify({ t, d, i: p.seq })))));
  return p;
}

assert.equal(await (await fetch(`${base}/healthz`)).text(), 'ok');
assert.equal((await fetch(`${base}/.well-known/assetlinks.json`)).status, 200);
assert.match(await (await fetch(`${base}/?room=ABCD`)).text(), /<title>/);

const code = newRoomCode();
const a = player(code);
await a.ready;
assert.ok(a.got.includes('hello') || (await wait(100), a.got.includes('hello')));
a.ws.send('ping');
await wait(200);
assert.ok(a.got.includes('pong'), 'ping is answered');
const ra = await a.emit('create', { name: 'Ann' });
assert.ok(ra.ok && ra.code === code, JSON.stringify(ra));

const b = player(code), c = player(code);
await Promise.all([b.ready, c.ready]);
const rb = await b.emit('join', { code, name: 'Bob' });
assert.ok(rb.ok, JSON.stringify(rb));
assert.ok((await c.emit('join', { code, name: 'Cy' })).ok);
assert.equal((await player(code).ready.then(() => 0)), 0);
assert.ok((await a.emit('start', { cats: ['food'] })).ok);
await wait(200);
assert.ok([a, b, c].every((p) => p.state.phase === 'play'));
const bWord = b.state.word;

// refresh Bob mid-game: close the socket, reconnect, resume with the saved token
b.ws.close();
await wait(300);
assert.equal(a.state.players.find((p) => p.name === 'Bob').connected, false);
const b2 = player(code);
await b2.ready;
assert.ok((await b2.emit('resume', { code, token: rb.token })).ok);
await wait(200);
assert.equal(b2.state.word, bWord);
assert.equal(a.state.players.find((p) => p.name === 'Bob').connected, true);

// host leaves: host moves to someone else
assert.equal(a.state.isHost, true);
assert.ok((await a.emit('leave')).ok);
await wait(200);
assert.ok(b2.state.isHost || c.state.isHost, 'host moved');
assert.equal(b2.state.isHost && c.state.isHost, false);

// a brand-new room code that nobody made
const x = player('ZZZZ');
await x.ready;
assert.equal((await x.emit('join', { code: 'ZZZZ', name: 'Who' })).error, 'No room with that code.');
console.log('smoke test passed (room', code + ')');
process.exit(0);
