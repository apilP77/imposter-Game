import test from 'node:test';
import assert from 'node:assert/strict';
import { setupRound, randInt, shuffle, isGuessCorrect, sanitizeText, tally, cleanPairs } from '../public/js/core.js';
import { CATEGORIES } from '../public/js/words.js';

const ALL = CATEGORIES.map((c) => c.id);

test('content: 5+ categories, 15+ unique pairs each', () => {
  assert.ok(CATEGORIES.length >= 5);
  for (const c of CATEGORIES) {
    assert.ok(c.pairs.length >= 15, c.id);
    assert.equal(new Set(c.pairs.map((p) => p.join('|'))).size, c.pairs.length);
    c.pairs.forEach((p) => assert.equal(p.length, 3));
    assert.ok(c.pairs.some((p) => p[2] === 1) && c.pairs.some((p) => p[2] === 2), c.id + ' needs easy and hard pairs');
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

test('never the same pair twice in a row; word sides flip about half the time', () => {
  let last = null, flips = 0;
  const N = 4000;
  for (let i = 0; i < N; i++) {
    const r = setupRound({ count: 4, categoryIds: ['food'], lastKey: last });
    assert.notEqual(r.pairKey, last);
    last = r.pairKey;
    const pair = CATEGORIES[0].pairs[Number(r.pairKey.split(':')[1])];
    if (r.groupWord === pair[0]) flips++;
  }
  assert.ok(Math.abs(flips / N - 0.5) < 0.05);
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

test('difficulty, Mr. White mode and custom pairs', () => {
  for (let i = 0; i < 300; i++) {
    const hard = setupRound({ count: 4, categoryIds: ALL, difficulty: 'hard' });
    const [cat, idx] = hard.pairKey.split(':');
    assert.equal(CATEGORIES.find((c) => c.id === cat).pairs[idx][2], 2);
    const easy = setupRound({ count: 4, categoryIds: ALL, difficulty: 'easy' });
    const [c2, i2] = easy.pairKey.split(':');
    assert.equal(CATEGORIES.find((c) => c.id === c2).pairs[i2][2], 1);
    assert.equal(setupRound({ count: 4, categoryIds: ALL, noWord: true }).impostorWord, '');
  }
  const mine = [['Samosa', 'Pakora']];
  const r = setupRound({ count: 3, categoryIds: ['custom'], custom: mine });
  assert.equal(r.category, 'Your words');
  assert.deepEqual([r.groupWord, r.impostorWord].sort(), ['Pakora', 'Samosa']);
  assert.deepEqual(cleanPairs([['a', 'A'], ['x<b>', 'y'], 'bad', ['', 'z']]), [['xb', 'y', 1]]);
});

test('tally finds ties', () => {
  assert.deepEqual(tally({ a: 'x', b: 'y', c: 'x' }, ['x', 'y']).top, ['x']);
  assert.deepEqual(tally({ a: 'x', b: 'y' }, ['x', 'y']).top, ['x', 'y']);
});
