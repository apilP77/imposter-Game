// Room logic tests: RoomCore is plain JS, so these run in Node with no Cloudflare and no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomCore, PROTOCOL } from '../server/room.js';
import { startGame, viewFor } from '../server/game.js';
import { ROOM_TTL, IDLE_TTL, EMPTY_TTL, HOST_GRACE, VOTE_MS } from '../server/game.js';
import { newRoomCode } from '../public/js/core.js';

/** A fake network: collects what the server sends to each connection, and fakes storage, alarms and the clock. */
function harness(code = 'ABCD', saved = null) {
  const t = { now: Date.now(), saved: saved && JSON.parse(saved), alarm: null, closed: new Set(), bound: new Map() };
  const inbox = new Map();
  const io = {
    send: (cid, m) => (inbox.get(cid) ?? inbox.set(cid, []).get(cid)).push(m),
    bind: (cid, pid) => t.bound.set(cid, pid),
    close: (cid) => t.closed.add(cid),
    save: (room) => (t.saved = room && JSON.parse(JSON.stringify(room))),
    alarm: (ms) => (t.alarm = ms),
    now: () => t.now,
  };
  const core = new RoomCore(io, { room: t.saved, code });
  let seq = 0;
  const conn = (name, ip = '1.1.1.1') => {
    const cid = name;
    core.addConn(cid, ip);
    return {
      cid,
      msgs: () => inbox.get(cid) || [],
      state: () => [...(inbox.get(cid) || [])].reverse().find((m) => m.t === 'state')?.d,
      send(ev, d = {}) {
        const i = ++seq;
        core.message(cid, JSON.stringify({ t: ev, d, i }));
        return [...inbox.get(cid)].reverse().find((m) => m.t === 'ack' && m.i === i).d;
      },
      drop: () => core.closeConn(cid),
    };
  };
  return { core, t, conn };
}

function lobby3() {
  const h = harness();
  const [a, b, c] = ['a', 'b', 'c'].map((x) => h.conn(x));
  const ra = a.send('create', { name: 'Ann' });
  const rb = b.send('join', { code: 'ABCD', name: 'Bob' });
  const rc = c.send('join', { code: 'ABCD', name: 'Cy' });
  return { h, a, b, c, ra, rb, rc };
}

test('hello carries the protocol version', () => {
  const h = harness();
  const a = h.conn('a');
  assert.deepEqual(a.msgs()[0], { t: 'hello', d: { protocol: PROTOCOL } });
});

test('room codes: 4 characters from the safe alphabet', () => {
  for (let i = 0; i < 200; i++) assert.match(newRoomCode(), /^[A-HJKMNP-Z2-9]{4}$/);
});

test('create, join, duplicate names, only the host starts', () => {
  const { h, a, b, c, ra, rb, rc } = lobby3();
  assert.ok(ra.ok && ra.code === 'ABCD' && ra.token.length === 48);
  assert.ok(rb.ok && rc.ok);
  assert.equal(c.send('join', { code: 'ABCD', name: 'bob' }).ok, false);
  assert.equal(h.conn('d').send('join', { code: 'ABCD', name: 'BOB' }).ok, false); // same name, still connected
  assert.equal(b.send('start', { cats: ['food'] }).ok, false);
  assert.equal(a.state().players.length, 3);
  assert.equal(a.state().isHost, true);
  assert.equal(b.state().isHost, false);
});

test('create on a taken code says so; join on a missing room fails', () => {
  const { h } = lobby3();
  const r = h.conn('x').send('create', { name: 'Zed' });
  assert.equal(r.ok, false);
  assert.equal(r.taken, true);
  const empty = harness('WXYZ');
  assert.equal(empty.conn('y').send('join', { code: 'WXYZ', name: 'Yo' }).error, 'No room with that code.');
  assert.equal(empty.conn('z').send('resume', { code: 'WXYZ', token: 'x'.repeat(48) }).ok, false);
});

test('each player is dealt only their own card; names are sanitised', () => {
  const h = harness();
  const [a, b, c] = ['a', 'b', 'c'].map((x) => h.conn(x));
  a.send('create', { name: 'Ann' });
  b.send('join', { code: 'ABCD', name: 'Bob' });
  c.send('join', { code: 'ABCD', name: 'Cy<script>' });
  assert.ok(a.send('start', { cats: ['food'] }).ok);
  const st = [a, b, c].map((x) => x.state());
  assert.ok(st.every((s) => s.phase === 'play'));
  assert.ok(st[2].players.some((p) => p.name === 'Cyscript'));
  for (const s of st) {
    const text = JSON.stringify(s);
    for (const k of ['secret', 'groupWord', 'impostorWord', 'impostorId', 'token']) assert.ok(!text.includes(k), k);
  }
  const words = st.map((s) => s.word);
  const odd = words.findIndex((w) => words.filter((x) => x === w).length === 1);
  assert.ok(odd >= 0, 'exactly one player has the different word');
  assert.deepEqual(st.map((s) => s.role === 'impostor'), [0, 1, 2].map((i) => i === odd));
});

test('Mr. White mode, own words, redeal and back to lobby (host only)', () => {
  const { a, b, c } = lobby3();
  assert.ok(a.send('start', { cats: ['custom'], noWord: true, custom: [['Samosa', 'Triangle'], ['bad']] }).ok);
  const st = [a, b, c].map((x) => x.state());
  const imps = st.filter((s) => s.role === 'impostor');
  assert.equal(imps.length, 1);
  assert.equal(imps[0].word, '');
  assert.ok(st.filter((s) => s.role === 'group').every((s) => s.word === 'Samosa'));
  assert.equal(b.send('again').ok, false);
  assert.ok(a.send('again').ok);
  assert.ok([a, b, c].every((x) => x.state().phase === 'play'));
  assert.equal(b.send('lobby').ok, false);
  assert.ok(a.send('lobby').ok);
  assert.ok([a, b, c].every((x) => x.state().phase === 'lobby' && !('word' in x.state())));
});

test('leaving hands the host on at once; a dropped connection only after a while', () => {
  const { h, a, b, c } = lobby3();
  assert.ok(a.send('leave').ok); // leaves the lobby for good
  assert.equal(b.state().players.length, 2);
  assert.equal(b.state().isHost, true);
  assert.equal(c.state().isHost, false);
  b.drop(); // the host's phone locks
  assert.equal(c.state().isHost, false);
  assert.equal(h.t.alarm, h.t.now + HOST_GRACE + 1);
  const back = h.conn('b2');
  back.send('join', { code: 'ABCD', name: 'Bob' });
  assert.equal(back.state().isHost, true); // still the host after coming back
  back.drop();
  h.t.now += HOST_GRACE + 1;
  h.core.alarm();
  assert.equal(c.state().isHost, true);
});

test('everyone sees the same speaking order, with each player in it once', () => {
  const { a, b, c } = lobby3();
  a.send('start', { cats: ['food'] });
  const order = a.state().order;
  assert.deepEqual(order.map((p) => p.name).sort(), ['Ann', 'Bob', 'Cy']);
  assert.deepEqual(b.state().order, order);
  assert.deepEqual(c.state().order, order);
});

test('reconnect: resume with the token, or rejoin by exact name; a second tab replaces the first', () => {
  const h = harness();
  const [a, b, c] = ['a', 'b', 'c'].map((x) => h.conn(x));
  a.send('create', { name: 'Ann' });
  const rb = b.send('join', { code: 'ABCD', name: 'Bob' });
  c.send('join', { code: 'ABCD', name: 'Cy' });
  a.send('start', { cats: ['food'] });
  const before = b.state();
  b.drop();
  assert.equal(a.state().players.find((p) => p.name === 'Bob').connected, false);
  const b2 = h.conn('b2');
  assert.equal(b2.send('resume', { code: 'ABCD', token: 'nope' }).ok, false);
  assert.ok(b2.send('resume', { code: 'ABCD', token: rb.token }).ok);
  assert.equal(b2.state().word, before.word);
  assert.equal(b2.state().role, before.role);
  assert.equal(a.state().players.find((p) => p.name === 'Bob').connected, true);
  const b3 = h.conn('b3'); // same token from another tab
  assert.ok(b3.send('resume', { code: 'ABCD', token: rb.token }).ok);
  assert.ok(b2.msgs().some((m) => m.t === 'replaced'));
  b2.drop(); // the replaced tab closing must not mark Bob away
  assert.equal(a.state().players.find((p) => p.name === 'Bob').connected, true);
  b3.drop();
  const b4 = h.conn('b4'); // by name, mid-game
  assert.ok(b4.send('join', { code: 'ABCD', name: 'bob' }).ok);
  assert.equal(b4.state().word, before.word);
  assert.equal(h.conn('x').send('join', { code: 'ABCD', name: 'Newbie' }).ok, false); // game already started
});

test('room survives hibernation: reload from saved state and resume', () => {
  const h = harness();
  const [a, b, c] = ['a', 'b', 'c'].map((x) => h.conn(x));
  const ra = a.send('create', { name: 'Ann' });
  b.send('join', { code: 'ABCD', name: 'Bob' });
  c.send('join', { code: 'ABCD', name: 'Cy' });
  a.send('start', { cats: ['food'] });
  const word = a.state().word;
  // the object is evicted and reloaded; the sockets are found again from their attachments
  const h2 = harness('ABCD', JSON.stringify(h.t.saved));
  assert.equal(h2.core.room.players.every((p) => !p.connected), true);
  h2.core.addConn('a', '1.1.1.1', h.t.bound.get('a'), { fresh: false });
  h2.core.addConn('b', '1.1.1.1', h.t.bound.get('b'), { fresh: false });
  assert.equal(h2.core.room.players.filter((p) => p.connected).length, 2);
  const a2 = h2.conn('a-new');
  assert.ok(a2.send('resume', { code: 'ABCD', token: ra.token }).ok);
  assert.equal(a2.state().word, word);
});

test('rate limits: too many joins from one address', () => {
  const h = harness();
  h.conn('a').send('create', { name: 'Ann' });
  let blocked = 0;
  for (let i = 0; i < 20; i++) if (h.conn('j' + i, '9.9.9.9').send('join', { code: 'ABCD', name: 'P' + i }).error === 'Slow down a little.') blocked++;
  assert.ok(blocked > 0);
});

test('garbage input is ignored, never crashes', () => {
  const h = harness();
  const a = h.conn('a');
  for (const raw of ['', 'x', '[]', '{"t":5}', '{"t":"nope"}', '{"t":"join","d":[1]}', 'x'.repeat(5000), null]) h.core.message('a', raw);
  assert.equal(a.send('join', { code: 'ABCD', name: 'Hi' }).ok, false); // no such room, but a clean error
});

test('expiry: alarm is set, idle/empty/hard limits delete the room and tell everyone', () => {
  const { h, a, b } = lobby3();
  assert.equal(h.t.alarm, h.t.saved.touched + IDLE_TTL + 1);
  assert.ok(h.t.saved);
  // idle limit
  h.t.now += IDLE_TTL + 5;
  h.core.alarm();
  assert.equal(h.t.saved, null);
  assert.ok(a.msgs().some((m) => m.t === 'closed') && b.msgs().some((m) => m.t === 'closed'));
  assert.equal(h.conn('n').send('join', { code: 'ABCD', name: 'Late' }).ok, false);
  assert.ok(h.conn('m').send('create', { name: 'Again' }).ok); // the code can be used again
});

test('nobody connected for 30 minutes deletes the room; someone returning cancels it', () => {
  const { h, a, b, c, ra } = lobby3();
  [a, b, c].forEach((x) => x.drop());
  assert.equal(h.t.alarm, h.t.saved.emptySince + EMPTY_TTL + 1);
  h.t.now += EMPTY_TTL - 1000;
  h.core.alarm();
  assert.ok(h.t.saved, 'still there just before 30 minutes');
  const back = h.conn('back');
  assert.ok(back.send('resume', { code: 'ABCD', token: ra.token }).ok);
  assert.equal(h.t.saved.emptySince, null);
  back.drop();
  h.t.now += EMPTY_TTL + 10;
  h.core.alarm();
  assert.equal(h.t.saved, null);
});

test('hard expiry is 3 hours even if people stay', () => {
  const { h } = lobby3();
  h.t.now += ROOM_TTL + 10;
  h.core.alarm();
  assert.equal(h.t.saved, null);
});

function dealt() {
  const room = { phase: 'lobby', host: 'a', used: [], players: ['a', 'b', 'c'].map((id) => ({ pid: id, name: id, color: 0, connected: true })) };
  startGame(room, room.players[0], { cats: ['custom'], custom: [['Pizza', 'Oven']] });
  const imp = room.players.find((p) => p.pid === room.secret.impostor);
  const other = room.players.find((p) => p !== imp);
  return { room, imp, other };
}

test('the impostor gets the hint, the group gets the word, and nothing else is sent', () => {
  const { room, imp, other } = dealt();
  assert.equal(viewFor(room, imp).word, 'Oven');
  assert.equal(viewFor(room, other).word, 'Pizza');
  assert.ok(!JSON.stringify(viewFor(room, imp)).includes('Pizza'));
});

/** A started 3-player room, with helpers to find the impostor. */
function started() {
  const t = lobby3();
  assert.ok(t.a.send('start', { cats: ['custom'], custom: [['Pizza', 'Oven']], minutes: 2 }).ok);
  const all = [t.a, t.b, t.c];
  const imp = all.find((x) => x.state().role === 'impostor');
  const others = all.filter((x) => x !== imp);
  const vote = (who, target) => who.send('vote', { id: target.state().you });
  return { ...t, all, imp, others, vote };
}

test('the vote opens by itself when the talking time ends', () => {
  const { h, a, b } = started();
  assert.equal(h.t.alarm, h.core.room.secret.voteAt);
  assert.equal(b.send('vote', { id: a.state().you }).ok, false); // still talking
  h.t.now += 2 * 60_000 + 50;
  h.core.alarm();
  assert.equal(a.state().stage, 'vote');
  assert.equal(h.t.saved.secret.stage, 'vote');
});

test('the vote opens early only when more than half ask, and nobody can vote for themselves', () => {
  const { a, b } = started();
  assert.ok(b.send('callvote').ok);
  assert.ok(b.send('callvote').ok); // asking twice still counts once
  assert.equal(a.state().stage, 'clues');
  assert.deepEqual([a.state().ready, a.state().needed, a.state().asked, b.state().asked], [1, 2, false, true]);
  assert.ok(a.send('callvote').ok);
  assert.equal(a.state().stage, 'vote');
  assert.equal(b.send('vote', { id: b.state().you }).ok, false);
  assert.ok(b.send('vote', { id: a.state().you }).ok);
  assert.equal(b.send('vote', { id: a.state().you }).ok, false); // once only
});

test('a caught impostor guesses, then the host can play again', () => {
  for (const [text, winner] of [['pizza', 'impostor'], ['burger', 'group']]) {
    const { a, b, all, imp, others, vote } = started();
    [a, b].forEach((x) => x.send('callvote'));
    vote(imp, others[0]);
    others.forEach((x) => vote(x, imp));
    assert.ok(all.every((x) => x.state().stage === 'guess' && x.state().result === null));
    assert.equal(others[0].send('guess', { text }).ok, false);
    assert.ok(imp.send('guess', { text }).ok);
    assert.equal(others[1].state().result.winner, winner);
    assert.ok(a.send('again').ok);
    assert.ok(all.every((x) => x.state().stage === 'clues' && x.state().result === null));
  }
});

test('voting out the wrong player: the impostor wins', () => {
  const { a, b, imp, others, vote } = started();
  [a, b].forEach((x) => x.send('callvote'));
  vote(others[0], others[1]);
  vote(imp, others[1]);
  vote(others[1], others[0]);
  assert.equal(a.state().result.winner, 'impostor');
  assert.equal(a.state().result.reason, 'wrong');
});

test('a tie gets one revote; a second tie goes to the impostor', () => {
  const { a, b, c } = started();
  [a, b].forEach((x) => x.send('callvote'));
  const round = () => [[a, b], [b, c], [c, a]].forEach(([x, y]) => x.send('vote', { id: y.state().you }));
  round();
  assert.equal(a.state().stage, 'vote');
  assert.equal(a.state().revote, true);
  round();
  assert.equal(a.state().result.reason, 'tie');
  assert.equal(a.state().result.winner, 'impostor');
});

test('the host can count without a player who is away, and can restart mid-vote', () => {
  const { h, a, b, c, rc } = started();
  [a, b].forEach((x) => x.send('callvote'));
  assert.equal(a.send('count').ok, false); // nobody has voted
  c.drop();
  a.send('vote', { id: b.state().you });
  assert.equal(a.state().stage, 'vote'); // waits, a phone may only be locked
  assert.equal(b.send('count').ok, false);
  assert.ok(a.send('count').ok);
  assert.notEqual(a.state().stage, 'vote');
  assert.ok(h.conn('c2').send('resume', { code: 'ABCD', token: rc.token }).ok);
  assert.ok(a.send('again').ok);
  [a, b].forEach((x) => x.send('callvote'));
  assert.ok(a.send('again').ok); // restart in the middle of a vote
  assert.equal(a.state().stage, 'clues');
});

test('voting has a time limit: what is in gets counted, and no votes means nobody is caught', () => {
  const { h, a, b, c } = lobby3();
  a.send('start', { cats: ['food'] });
  [a, b].forEach((x) => x.send('callvote'));
  assert.equal(h.t.alarm, h.t.now + VOTE_MS);
  h.t.now += VOTE_MS;
  h.core.alarm();
  assert.ok([a, b, c].every((x) => x.state().result?.reason === 'novotes' && x.state().result.winner === 'impostor'));
  a.send('again');
  [a, b].forEach((x) => x.send('callvote'));
  b.send('vote', { id: a.state().you });
  h.t.now += VOTE_MS;
  h.core.alarm();
  assert.notEqual(c.state().stage, 'vote'); // one vote is enough to decide
});

test('a caught impostor who never guesses runs out of time', () => {
  const { h, a, b, c } = lobby3();
  a.send('start', { cats: ['food'] });
  [a, b].forEach((x) => x.send('callvote'));
  const all = [a, b, c];
  const imp = all.find((x) => x.state().role === 'impostor');
  const others = all.filter((x) => x !== imp);
  others.forEach((x) => x.send('vote', { id: imp.state().you }));
  imp.send('vote', { id: others[0].state().you });
  assert.equal(a.state().stage, 'guess');
  h.t.now += VOTE_MS;
  h.core.alarm();
  assert.ok(all.every((x) => x.state().result?.reason === 'skipped' && x.state().result.winner === 'group'));
});

test('a new word is dealt only when more than half ask for it', () => {
  const { a, b } = lobby3();
  a.send('start', { cats: ['food'] });
  const round = a.state().round;
  b.send('newword');
  b.send('newword');
  assert.deepEqual([a.state().round, a.state().skips, a.state().skipped, b.state().skipped], [round, 1, false, true]);
  a.send('newword');
  assert.deepEqual([a.state().round, a.state().skips, a.state().stage], [round + 1, 0, 'clues']);
  [a, b].forEach((x) => x.send('callvote'));
  assert.equal(a.send('newword').ok, false); // too late once voting starts
});

test('only the speaker passes the turn, unless their phone has dropped', () => {
  const { a, b, c } = lobby3();
  a.send('start', { cats: ['food'] });
  const all = [a, b, c];
  const at = (n) => all.find((x) => x.state().you === a.state().order[n].id);
  assert.equal(at(1).send('next', { turn: 0 }).ok, false);
  assert.ok(at(0).send('next', { turn: 0 }).ok);
  assert.ok(at(0).send('next', { turn: 0 }).ok); // an old tap changes nothing
  assert.equal(b.state().turn, 1);
  const away = at(1);
  away.drop();
  const other = all.find((x) => x !== away);
  assert.ok(other.send('next', { turn: 1 }).ok);
  assert.equal(other.state().turn, 2);
});
