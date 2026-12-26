// The screen code is never imported by the other tests, so check that every browser file at least parses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

test('every file in public/js parses', () => {
  const dir = new URL('../public/js/', import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'theme-boot.js')) {
    const r = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: readFileSync(new URL(file, dir)), encoding: 'utf8' });
    assert.equal(r.status, 0, `${file}: ${r.stderr}`);
  }
});
