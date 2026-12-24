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
import { ringArea } from '../../src/shared/poly.js';
import { bakedKeys } from '../../tools/lib/area.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const copy = mkdtempSync(join(tmpdir(), 'bs-checks-'));
after(() => rmSync(copy, { recursive: true, force: true }));
for (const p of ['tools/lib', 'tools/check-data.mjs', 'tools/check-budget.mjs', 'tools/check-dist.mjs', 'tools/overrides.json',
  'src/shared', 'tools/boundary.json', 'world.config.json', 'package.json', 'public/data', 'tools/roofs.json']
  .filter((f) => existsSync(join(root, f)))) cpSync(join(root, p), join(copy, p), { recursive: true });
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
  fails('check-data.mjs', ['public/data/t/99_99.json'], (f) => writeFileSync(f, '{}'), /stray file t\/99_99\.json/);
});

test('check:data fails on an area on the plain ground', () => {
  // the same spot as the path above
  for (const k of ['paving', 'parking', 'pitch', 'water']) {
    fails('check-data.mjs', ['public/data/t/-1_-1.json', MANIFEST], (f, m) => {
      json(f, (t) => { t.a.push({ k, r: [[1850, 1750, 1950, 1750, 1950, 1850, 1850, 1850]] }); });
      json(m, (v) => { v.tiles['-1_-1'].a++; });
    }, new RegExp(`-1_-1\\.json ${k} area \\d+ is on the plain ground`));
  }
});

test('check:data takes the number of tiles from world.config.json when it says one', () => {
  const n = bakedKeys(JSON.parse(readFileSync(join(copy, 'world.config.json'), 'utf8'))).length;
  const message = new RegExp(`${n} tiles, expected ${(n - 1).toLocaleString('en-US')}`);
  fails('check-data.mjs', ['world.config.json'], (f) => json(f, (c) => { c.expect.tiles = n - 1; }), message);
});

test('check:budget fails when a file of the first load is missing from the build', () => {
  for (const f of ['index.html', 'data/manifest.json', 'data/far.bin', 'data/overview.json', 'data/t/0_0.json', 'data/t/2_2.h.bin']) {
    fails('check-budget.mjs', [`dist/${f}`], (p) => rmSync(p), new RegExp(`missing.*${f.split('/').pop().replace('.', '\\.')}`));
  }
});

test('check:dist fails when licenses.txt is missing from the build', () => {
  fails('check-dist.mjs', ['dist/licenses.txt'], (p) => rmSync(p), /licenses\.txt/);
});

// -- roofs ----------------------------------------------------------------------------------

const TILE = 'public/data/t/-1_-1.json';

// A building of tile -1_-1 with four corners and no dent, and where its box is in far.bin.
function quad() {
  const t = JSON.parse(readFileSync(join(copy, TILE), 'utf8'));
  const convex = (r) => [0, 2, 4, 6].every((i) => ringArea([0, 2, 4].flatMap((k) => [r[(i + k) % 8], r[(i + k) % 8 + 1]])) > 0);
  const index = t.b.findIndex((b) => b.r.length === 1 && b.r[0].length === 8 && convex(b.r[0]) && b.y0 <= b.y);
  assert.ok(index >= 0, 'the tile has a plain four-cornered building');
  const { meta, arrays } = readPack(readFileSync(join(copy, FAR)));
  const { tx0, tz0, tx1 } = meta.tileRange;
  return { index, roofed: Boolean(t.b[index].f), box: arrays.tileStart[(-1 - tz0) * (tx1 - tx0 + 1) + (-1 - tx0)] + index };
}

// Gives that building a roof in two flat halves, cut corner to corner: the first at 6 m, the second at 4 m. The far box
// ends at the mean of the two, or at `top` metres above the pad.
function roofed(tileFile, farFile, change = () => {}, top) {
  const { index, box } = quad();
  let end;
  json(tileFile, (t) => {
    const b = t.b[index], r = b.r[0];
    const corner = (i, y) => [r[2 * i], r[2 * i + 1], y];
    const halves = [[0, 1, 2], [0, 2, 3]];
    b.f = { v: halves.flatMap((h, n) => h.flatMap((i) => corner(i, n ? 400 : 600))), f: [[0, 1, 2], [3, 4, 5]] };
    b.h = 6;
    const [a0, a1] = halves.map((h) => ringArea(h.flatMap((i) => [r[2 * i], r[2 * i + 1]])));
    end = b.y + (top ?? (6 * a0 + 4 * a1) / (a0 + a1));
    change(b);
  });
  pack(farFile, (a) => { a.boxes[box * 7 + 6] = end; });
}

test('check:data accepts a good roof and counts it', () => {
  const saved = [TILE, FAR].map((f) => readFileSync(join(copy, f)));
  const roofs = (r) => Number(r.stdout.match(/roofs: (\d+) /)[1]);
  // the shipped data has its own roofs, perhaps on this building too
  const before = roofs(run('check-data.mjs')), more = quad().roofed ? 0 : 1;
  try {
    roofed(join(copy, TILE), join(copy, FAR));
    const r = run('check-data.mjs');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(roofs(r), before + more);
  } finally {
    [TILE, FAR].forEach((f, i) => writeFileSync(join(copy, f), saved[i]));
  }
});

test('check:data fails for a roof with a missing face, another outline or a wrong height', () => {
  const cases = [
    [(b) => { b.f.f.pop(); }, /roof: rule 3:/],
    [(b) => { b.f.v[0] += 30; }, /roof: rule \d:/],
    [(b) => { b.r[0][0] += 30; }, /roof: rule 3:/],
    [(b) => { b.h = 9; }, /has h 9 but its roof reaches 6/],
  ];
  for (const [change, message] of cases) fails('check-data.mjs', [TILE, FAR], (t, f) => roofed(t, f, change), message);
});

test('check:data fails when a far box does not end at the roof\'s mean height', () => {
  fails('check-data.mjs', [TILE, FAR], (t, f) => roofed(t, f, undefined, 6), /far\.bin boxes/);
});

test('check:data fails when there are too few roofs', () => {
  fails('check-data.mjs', ['world.config.json'], (f) => json(f, (c) => { c.expect.roofs = [20000, 30000]; }), /roofs, expected 20,000 to 30,000/);
});

// The first building of a kind in the copy's tiles, renamed.
function firstOfKind(kind) {
  for (const key of bakedKeys(JSON.parse(readFileSync(join(copy, 'world.config.json'), 'utf8')))) {
    if (JSON.parse(readFileSync(join(copy, `public/data/t/${key}.json`), 'utf8')).b.some((b) => b.k === kind)) return key;
  }
  throw new Error(`no ${kind}`);
}

test('check:data fails on a home with a name that is not listed', () => {
  const key = firstOfKind('house');
  fails('check-data.mjs', [`public/data/t/${key}.json`], (path) => json(path, (t) => { t.b.find((b) => b.k === 'house').n = 'Jane Example'; }),
    /has a name that may be a resident/);
});

test('check:data fails on an edge that leaves the plain land beside it', () => {
  const config = JSON.parse(readFileSync(join(copy, 'world.config.json'), 'utf8'));
  const keys = new Set(bakedKeys(config));
  const key = [...keys].find((k) => { const [x, z] = k.split('_').map(Number); return !keys.has(`${x}_${z - 1}`); });
  fails('check-data.mjs', [`public/data/t/${key}.h.bin`], (path) => {
    const h = readFileSync(path);
    h.writeInt16LE(h.readInt16LE(2) + 500, 2); // the second sample of the north edge
    writeFileSync(path, h);
  }, new RegExp(`edge of ${key} is [0-9.]+ m off the plain land`));
});

test('check:data fails on a tiny shed as tall as a tree', () => {
  const key = firstOfKind('shed');
  fails('check-data.mjs', [`public/data/t/${key}.json`], (path) => json(path, (t) => {
    const b = t.b.find((x) => x.k === 'shed');
    Object.assign(b, { h: 11, r: [[0, 0, 40, 0, 40, 40, 0, 40]] });
  }), /is a small shed 11 m high/);
});

test('check:data fails on a tree in the middle of a street', () => {
  const key = bakedKeys(JSON.parse(readFileSync(join(copy, 'world.config.json'), 'utf8')))
    .find((k) => JSON.parse(readFileSync(join(copy, `public/data/t/${k}.json`), 'utf8')).p.some((p) => p.k === 'road' && p.w <= 8));
  fails('check-data.mjs', [`public/data/t/${key}.json`], (path) => json(path, (t) => {
    const { pts } = t.p.find((p) => p.k === 'road' && p.w <= 8);
    t.t.splice(0, 0, Math.round((pts[0] + pts[2]) / 2), Math.round((pts[1] + pts[3]) / 2), 80, 0);
  }), /stands in a road/);
});

