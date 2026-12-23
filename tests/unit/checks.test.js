// Each check script must fail on the damage it is there to catch. The scripts work on the files beside them, so they
// run here on a copy of the repository.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPack, writePack } from '../../src/shared/binpack.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const copy = mkdtempSync(join(tmpdir(), 'bs-checks-'));
after(() => rmSync(copy, { recursive: true, force: true }));
for (const p of ['tools/lib', 'tools/check-data.mjs', 'tools/check-budget.mjs', 'tools/check-dist.mjs', 'tools/overrides.json',
  'src/shared', 'world.config.json', 'package.json', 'public/data']) cpSync(join(root, p), join(copy, p), { recursive: true });
cpSync(join(root, 'public/data'), join(copy, 'dist/data'), { recursive: true });
writeFileSync(join(copy, 'dist/index.html'), '<!doctype html>');
writeFileSync(join(copy, 'dist/licenses.txt'), 'notices');

const run = (script) => spawnSync(process.execPath, [join(copy, 'tools', script)], { encoding: 'utf8' });

// Damages some files of the copy, runs the check, and puts them back.
function fails(script, files, damage, message) {
  const paths = files.map((f) => join(copy, f));
  const saved = paths.map((p) => (existsSync(p) ? readFileSync(p) : null));
  try {
    damage(...paths);
    const r = run(script);
    assert.equal(r.status, 1, `${script} passed:\n${r.stdout}`);
    assert.match(r.stderr, message);
  } finally {
    paths.forEach((p, i) => (saved[i] ? writeFileSync(p, saved[i]) : rmSync(p, { force: true })));
  }
}

const json = (path, change) => {
  const value = JSON.parse(readFileSync(path, 'utf8'));
  change(value);
  writeFileSync(path, JSON.stringify(value));
};
const pack = (path, change) => {
  const { meta, arrays } = readPack(readFileSync(path));
  change(arrays);
  writeFileSync(path, new Uint8Array(writePack(meta, arrays)));
};
const MANIFEST = 'public/data/manifest.json', OVERVIEW = 'public/data/overview.json', FAR = 'public/data/far.bin';

test('the checks pass on undamaged copies', () => {
  for (const script of ['check-data.mjs', 'check-budget.mjs', 'check-dist.mjs']) {
    const r = run(script);
    assert.equal(r.status, 0, `${script}: ${r.stderr}`);
  }
});

test('check:data fails when the tiles lose their paths and areas', () => {
  const manifest = JSON.parse(readFileSync(join(copy, MANIFEST), 'utf8'));
  const keys = Object.keys(manifest.tiles);
  fails('check-data.mjs', [MANIFEST, ...keys.map((k) => `public/data/t/${k}.json`)], (m, ...tiles) => {
    json(m, (v) => { for (const t of Object.values(v.tiles)) { t.p = 0; t.a = 0; } });
    for (const f of tiles) json(f, (t) => { t.p = []; t.a = []; });
  }, /path pieces, expected at least[\s\S]*area pieces, expected at least/);
});

test('check:data fails when overview.json loses its paths and areas', () => {
  fails('check-data.mjs', [OVERVIEW], (f) => json(f, (v) => { v.p = []; v.a = []; }), /overview\.json has 0 paths[\s\S]*overview\.json has 0 areas/);
});

test('check:data fails when the manifest grid differs from world.config.json or bakedAt is gone', () => {
  const cases = [
    [(m) => { m.v = 2; }, /manifest\.json v is 2/],
    [(m) => { m.tileSize = 128; }, /manifest\.json tileSize/],
    [(m) => { m.nearStep = 2; }, /manifest\.json nearStep/],
    [(m) => { m.farStep = 8; }, /manifest\.json farStep/],
    [(m) => { m.origin.e += 100; }, /manifest\.json origin/],
    [(m) => { delete m.bakedAt; }, /bakedAt/],
  ];
  for (const [change, message] of cases) fails('check-data.mjs', [MANIFEST], (f) => json(f, change), message);
});

test('check:data fails when the far boxes lose their angle or the cover is one class', () => {
  fails('check-data.mjs', [FAR], (f) => pack(f, (a) => { for (let i = 4; i < a.boxes.length; i += 7) a.boxes[i] = 0; }), /far\.bin boxes/);
  fails('check-data.mjs', [FAR], (f) => pack(f, (a) => a.cover.fill(0)), /cover is all one class/);
});

test('check:data fails when far.bin has another width or depth than the area', () => {
  for (const key of ['nx', 'nz']) {
    fails('check-data.mjs', [FAR], (f) => {
      const { meta, arrays } = readPack(readFileSync(f));
      writeFileSync(f, new Uint8Array(writePack({ ...meta, [key]: meta[key] - 1 }, arrays)));
    }, /far\.bin h has the wrong size/);
  }
});

test('check:data takes its expected ranges from world.config.json', () => {
  const cases = [
    [(e) => { e.buildings = [1, 2]; }, /buildings, expected 1 to 2/],
    [(e) => { e.named = 1e6; }, /named buildings, expected at least/],
    [(e) => { e.heights = [-1, 1]; }, /heights outside -1 m to 1 m/],
    [(e) => { e.paths = 1e6; }, /path pieces, expected at least/],
    [(e) => { e.areas = 1e6; }, /area pieces, expected at least/],
    [(e) => { e.trees = [1, 2]; }, /trees, expected 1 to 2/],
    [(e) => { e.overviewPaths = 1e6; }, /overview\.json has \d+ paths/],
    [(e) => { e.overviewAreas = 1e6; }, /overview\.json has \d+ areas/],
  ];
  for (const [change, message] of cases) fails('check-data.mjs', ['world.config.json'], (f) => json(f, (c) => change(c.expect)), message);
});

test('check:data fails on a path that is not a list of points', () => {
  for (const pts of ['abcd', [1, 2], [1, 2, 3], [1, 2, null, 4]]) {
    fails('check-data.mjs', ['public/data/t/0_0.json'], (f) => json(f, (t) => { t.p[0].pts = pts; }), /0_0\.json path 0/);
  }
  fails('check-data.mjs', [OVERVIEW], (f) => json(f, (v) => { v.p[0].pts = 'abcd'; }), /overview\.json path 0/);
});

test('check:data fails when a path is put back on the plain lawn', () => {
  // tile -1_-1, a few metres of walk well inside the lawn in front of Burruss Hall
  fails('check-data.mjs', ['public/data/t/-1_-1.json'], (f) => json(f, (t) => { t.p.push({ k: 'walk', w: 1.8, pts: [1900, 1800, 1920, 1820] }); }), /-1_-1\.json path \d+ is on the plain ground/);
});

test('check:data fails on a stray tile file', () => {
  fails('check-data.mjs', ['public/data/t/9_9.json'], (f) => writeFileSync(f, '{}'), /stray file t\/9_9\.json/);
});

test('check:budget fails when a file of the first load is missing from the build', () => {
  for (const f of ['index.html', 'data/manifest.json', 'data/far.bin', 'data/overview.json', 'data/t/0_0.json', 'data/t/2_2.h.bin']) {
    fails('check-budget.mjs', [`dist/${f}`], (p) => rmSync(p), new RegExp(`missing.*${f.split('/').pop().replace('.', '\\.')}`));
  }
});

test('check:dist fails when licenses.txt is missing from the build', () => {
  fails('check-dist.mjs', ['dist/licenses.txt'], (p) => rmSync(p), /licenses\.txt/);
});
