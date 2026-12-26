// The browser's connection code, with a fake WebSocket and a fake server.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.addEventListener = () => {};
globalThis.document = { addEventListener: () => {}, visibilityState: 'visible' };
globalThis.location = { origin: 'http://localhost' };
let replies = [];
globalThis.WebSocket = class {
  readyState = 1;
  constructor() {
    queueMicrotask(() => this.onopen?.());
  }
  send(raw) {
    if (raw === 'ping') return;
    const m = JSON.parse(raw);
    queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ t: 'ack', i: m.i, d: replies.shift() }) }));
  }
  close() {}
};
const { Net } = await import('../public/js/net.js');

async function reconnect(answers, t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  replies = [...answers];
  let cleared = false;
  const ready = [];
  const net = new Net({ session: { get: () => ({ code: 'ABCD', token: 'x' }), clear: () => (cleared = true) } });
  net.on('ready', (r) => ready.push(r));
  await net.open('ABCD');
  const settle = () => new Promise((r) => setImmediate(r));
  await settle();
  t.mock.timers.tick(3000);
  await settle();
  net.close();
  return { cleared, ready };
}

test('a passing error while rejoining keeps the seat and tries again', async (t) => {
  const { cleared, ready } = await reconnect([{ ok: false, error: 'Slow down a little.' }, { ok: true }], t);
  assert.equal(cleared, false);
  assert.deepEqual(ready, [{ ok: true }]);
});

test('the seat is forgotten only when the room says it is gone', async (t) => {
  const { cleared, ready } = await reconnect([{ ok: false, gone: true, error: 'Session expired.' }], t);
  assert.equal(cleared, true);
  assert.equal(ready.length, 1);
});
