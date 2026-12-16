import test from 'node:test';
import assert from 'node:assert/strict';
import { pickWinner, sliceAtAngle, targetRotation, easeOutQuart, randomFrac, addName, cleanNames, fitName } from '../public/js/spin-logic.js';

test('pickWinner stays in range and is roughly uniform', () => {
  const n = 5, c = Array(n).fill(0);
  for (let i = 0; i < 20000; i++) c[pickWinner(n, -1, false)]++;
  c.forEach((x) => assert.ok(x > 3500 && x < 4500, String(x)));
});

test('skip-last: previous winner never repeats, everyone else can win', () => {
  for (let last = 0; last < 4; last++) {
    const seen = new Set();
    for (let i = 0; i < 2000; i++) seen.add(pickWinner(4, last, true));
    assert.ok(!seen.has(last));
    assert.equal(seen.size, 3);
  }
});

test('skip-last is ignored with 2 players or when off', () => {
  const two = new Set(), off = new Set();
  for (let i = 0; i < 500; i++) (two.add(pickWinner(2, 0, true)), off.add(pickWinner(4, 0, false)));
  assert.equal(two.size, 2);
  assert.equal(off.size, 4);
  assert.throws(() => pickWinner(0));
});

test('sliceAtAngle maps wheel rotation to the slice under the top pointer', () => {
  assert.equal(sliceAtAngle(0, 4), 0);
  assert.equal(sliceAtAngle(90, 4), 3); // turning clockwise 90 brings the last slice to the top
  assert.equal(sliceAtAngle(-90, 4), 1);
  assert.equal(sliceAtAngle(360 * 5 + 10, 4), 3);
  assert.equal(sliceAtAngle(720, 7), 0);
});

test('targetRotation lands inside the chosen slice with enough turns', () => {
  for (const n of [2, 3, 7, 12, 20]) {
    for (let idx = 0; idx < n; idx++) {
      for (const frac of [0.12, 0.5, 0.88]) {
        const cur = 123.4 + idx * 17;
        const to = targetRotation(cur, idx, n, 5, frac);
        assert.equal(sliceAtAngle(to, n), idx, `n=${n} idx=${idx} frac=${frac}`);
        assert.ok(to - cur >= 5 * 360 && to - cur < 6 * 360);
      }
    }
  }
});

test('easing starts fast, ends at 1, never overshoots', () => {
  assert.equal(easeOutQuart(0), 0);
  assert.equal(easeOutQuart(1), 1);
  assert.equal(easeOutQuart(2), 1);
  assert.ok(easeOutQuart(0.1) > 0.3);
  let p = 0;
  for (let t = 0; t <= 1; t += 0.05) (assert.ok(easeOutQuart(t) >= p), (p = easeOutQuart(t)));
});

test('randomFrac stays away from slice edges', () => {
  for (let i = 0; i < 1000; i++) {
    const f = randomFrac();
    assert.ok(f >= 0.12 && f <= 0.88);
  }
});

test('addName trims, blocks empty and duplicates (any case), caps at 20', () => {
  assert.deepEqual(addName([], '  Sam   Lee '), { name: 'Sam Lee' });
  assert.equal(addName([], '   ').error, 'empty');
  assert.equal(addName(['Sam'], 'sAM').error, 'duplicate');
  assert.equal(addName(Array.from({ length: 20 }, (_, i) => 'p' + i), 'new').error, 'full');
  assert.equal(addName([], 'x'.repeat(40), 14).name.length, 14);
});

test('cleanNames survives junk from storage', () => {
  assert.deepEqual(cleanNames(null), []);
  assert.deepEqual(cleanNames('x'), []);
  assert.deepEqual(cleanNames(['A', 'a', 3, '', ' B ']), ['A', 'B']);
});

test('fitName cuts long names with an ellipsis', () => {
  assert.equal(fitName('Ann', 8), 'Ann');
  assert.equal(fitName('Alexandria', 6), 'Alexa…');
  assert.equal(fitName('Alexandria', 6).length, 6);
});
