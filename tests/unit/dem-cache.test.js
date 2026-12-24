// A broken elevation piece costs one download, not all of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { CACHE, demImage, gridFromConfig, config } from '../../tools/lib/terrain.mjs';

test('the message for a broken cached piece says to delete that file alone', async t => {
  const piece = { ...gridFromConfig(config).demPieces[0], file: `dem-test-${process.pid}.tif` };
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(`${CACHE}${piece.file}`, 'II*\0 cut short');
  t.after(() => rmSync(`${CACHE}${piece.file}`, { force: true }));
  await assert.rejects(demImage(piece, { offline: true }), new RegExp(`delete tools/cache/${piece.file} and run the stage again`));
  assert.ok(existsSync(`${CACHE}${piece.file}`), 'it is left to be looked at');
});
