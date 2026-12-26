import test from 'node:test';
import assert from 'node:assert/strict';
import { setupRound, randInt, shuffle, isGuessCorrect, sanitizeText, tally, cleanPairs } from '../public/js/core.js';
import { CATEGORIES } from '../public/js/words.js';

const ALL = CATEGORIES.map((c) => c.id);
const findPair = (key) => {
  const [id, words] = key.split(':');
  return CATEGORIES.find((c) => c.id === id).pairs.find((p) => `${p[0]}/${p[1]}` === words);
};

test('content: 15+ words per category, each with its own hint, no word twice in a category', () => {
  for (const c of CATEGORIES) {
    assert.ok(c.pairs.length >= 15, c.id);
    assert.equal(new Set(c.pairs.map((p) => p[0].toLowerCase())).size, c.pairs.length, c.id);
    for (const p of c.pairs) assert.ok(p.length === 2 && p[0] && p[1] && p[0].toLowerCase() !== p[1].toLowerCase(), c.id + ' ' + p);
  }
});

test('impostor seat and speaking position are uniform (5 players)', () => {
  const N = 20000, n = 5;
  const seat = Array(n).fill(0), pos = Array(n).fill(0);
  for (let i = 0; i < N; i++) {
    const r = setupRound({ count: n, categoryIds: ALL });
    seat[r.impostor]++;
    pos[r.order.indexOf(r.impostor)]++;
  }
  for (const arr of [seat, pos]) {
    const chi = arr.reduce((s, o) => s + (o - N / n) ** 2 / (N / n), 0);
    assert.ok(chi < 18.5, `chi-square ${chi} too high for ${arr}`); // df=4, p~0.001
  }
});

test('rotation order keeps seating order and varies the start', () => {
  const starts = new Set();
  for (let i = 0; i < 200; i++) {
    const { order } = setupRound({ count: 6, categoryIds: ALL, rotate: true });
    for (let k = 1; k < 6; k++) assert.equal(order[k], (order[0] + k) % 6);
    starts.add(order[0]);
  }
  assert.equal(starts.size, 6);
});

test('never the same word twice in a row; the group gets the word and the impostor the hint', () => {
  let used = [], last = null;
  const N = 4000;
  for (let i = 0; i < N; i++) {
    const r = setupRound({ count: 4, categoryIds: ['food'], used });
    used = r.used;
    assert.notEqual(r.pairKey, last);
    last = r.pairKey;
    const pair = findPair(r.pairKey);
    assert.deepEqual([r.groupWord, r.impostorWord], pair);
  }
});

test('no pair repeats until the whole pool has been played, even across restarts of the cycle', () => {
  const size = CATEGORIES.find((c) => c.id === 'food').pairs.length;
  let used = [];
  const keys = [];
  for (let i = 0; i < size * 3; i++) {
    const r = setupRound({ count: 4, categoryIds: ['food'], used });
    used = r.used;
    keys.push(r.pairKey);
  }
  assert.equal(new Set(keys.slice(0, size)).size, size);
  const gap = Math.floor(size / 4);
  keys.forEach((k, i) => assert.ok(!keys.slice(Math.max(0, i - gap), i).includes(k), 'repeated too soon: ' + k));
  assert.ok(used.length <= size);
});

test('randInt is in range and shuffle keeps elements', () => {
  for (let i = 0; i < 1000; i++) assert.ok(randInt(7) >= 0 && randInt(7) < 7);
  assert.deepEqual(shuffle([1, 2, 3, 4, 5]).sort(), [1, 2, 3, 4, 5]);
});

test('guess matching and sanitising', () => {
  assert.ok(isGuessCorrect('coffee', 'Coffee'));
  assert.ok(isGuessCorrect('lion king', 'The Lion King'));
  assert.ok(isGuessCorrect('cofee', 'Coffee'));
  assert.ok(!isGuessCorrect('tea', 'Coffee'));
  const clean = sanitizeText('  <b>Ann</b>\u0000  "x"  ', 40);
  assert.ok(!/[<>"&]/.test(clean) && !clean.includes('\u0000'));
  assert.equal(sanitizeText('a'.repeat(99), 14).length, 14);
});

test('Mr. White mode and custom words', () => {
  assert.equal(setupRound({ count: 4, categoryIds: ALL, noWord: true }).impostorWord, '');
  const r = setupRound({ count: 3, categoryIds: ['custom'], custom: [['Samosa', 'Triangle']] });
  assert.equal(r.category, 'Your words');
  assert.deepEqual([r.groupWord, r.impostorWord], ['Samosa', 'Triangle']);
  assert.deepEqual(cleanPairs([['a', 'A'], ['x<b>', 'y'], 'bad', ['', 'z']]), [['xb', 'y']]);
});

test('tally finds ties', () => {
  assert.deepEqual(tally({ a: 'x', b: 'y', c: 'x' }, ['x', 'y']).top, ['x']);
  assert.deepEqual(tally({ a: 'x', b: 'y' }, ['x', 'y']).top, ['x', 'y']);
});

test('content: 45+ words per category and no secret word in two categories', () => {
  const seen = new Map();
  for (const c of CATEGORIES.filter((k) => k.id !== 'daily')) {
    assert.ok(c.pairs.length >= 45, `${c.id} has ${c.pairs.length}`);
    for (const [word] of c.pairs) {
      const key = word.toLowerCase();
      assert.ok(!seen.has(key), `${word} is in both ${seen.get(key)} and ${c.id}`);
      seen.set(key, c.id);
    }
  }
});
