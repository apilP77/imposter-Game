import test from 'node:test';
import assert from 'node:assert/strict';
import { PACKS, dailyPack } from '../public/js/daily.js';
import { CATEGORIES } from '../public/js/words.js';
import { THEMES, loadTheme, nextTheme, themeLabel } from '../public/js/theme.js';

const DAY = 86_400_000;

test('today\'s pack: every pack is big enough and uses words found nowhere else', () => {
  const normal = new Set(CATEGORIES.filter((c) => c.id !== 'daily').flatMap((c) => c.pairs.map((p) => p[0].toLowerCase())));
  const seen = new Set();
  for (const pack of PACKS) {
    assert.ok(pack.pairs.length >= 25, `${pack.name} has ${pack.pairs.length}`);
    for (const [word, hint] of pack.pairs) {
      assert.ok(word && hint && word.toLowerCase() !== hint.toLowerCase(), `${pack.name}: ${word}`);
      const key = word.toLowerCase();
      assert.ok(!normal.has(key), `${word} is also in a normal category`);
      assert.ok(!seen.has(key), `${word} is in two packs`);
      seen.add(key);
    }
  }
});

test('today\'s pack: same all day, a new one the next day, and every pack gets its turn', () => {
  const start = 20_000 * DAY; // any midnight (UTC)
  assert.equal(dailyPack(start), dailyPack(start + DAY - 1));
  assert.notEqual(dailyPack(start), dailyPack(start + DAY));
  assert.equal(new Set(PACKS.map((_, i) => dailyPack(start + i * DAY))).size, PACKS.length);
  assert.equal(dailyPack(start), dailyPack(start + PACKS.length * DAY));
});

test('today\'s pack is a category the game can deal from', () => {
  const c = CATEGORIES.find((k) => k.id === 'daily');
  assert.ok(c.name.startsWith('Today: '));
  assert.equal(c.pairs, dailyPack().pairs);
});

test('theme: only light, dark or auto are accepted, and the button cycles through them', () => {
  for (const bad of [null, undefined, '', 'blue', '{}']) assert.equal(loadTheme(bad), 'auto');
  for (const t of THEMES) assert.equal(loadTheme(t), t);
  assert.deepEqual([nextTheme('auto'), nextTheme('light'), nextTheme('dark')], ['light', 'dark', 'auto']);
  assert.equal(themeLabel('dark'), 'Theme: Dark');
});
