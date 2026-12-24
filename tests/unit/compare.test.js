import { test } from 'node:test';
import assert from 'node:assert/strict';
import { differences } from '../../tools/lib/compare.mjs';

const building = { id: 'w1', h: 5, y: 1, y0: 0.5, k: 'house', r: [[0, 0, 100, 0, 100, 100]] };
const tile = {
  v: 1, b: [building], p: [{ id: 'w2', k: 'road', w: 7, pts: [0, 0, 100, 0] }],
  a: [{ id: 'w3', k: 'grass', r: [[0, 0, 100, 0, 100, 100]] }], t: [10, 10, 80, 0],
};
const after = change => { const t = structuredClone(tile); change(t); return differences(tile, t).join('\n'); };

test('two tiles that are the same give no line', () => assert.equal(after(() => {}), ''));

test('every field of a building is compared, and named', () => {
  assert.match(after(t => { t.b[0].h = 6; }), /^h: w1 5 -> 6$/);
  assert.match(after(t => { t.b[0].y = 2; }), /^y: w1 1 -> 2$/);
  assert.match(after(t => { t.b[0].n = 'A Hall'; }), /^n: w1$/);
  assert.match(after(t => { t.b[0].m = [400, 1]; }), /^m: w1$/);
  assert.match(after(t => { t.b[0].f = { v: [], f: [] }; }), /^f: w1$/);
  assert.match(after(t => { t.b = []; }), /^buildings removed: w1$/);
});

test('a path or an area that moved without changing its length, and a tree that moved, are reported', () => {
  assert.match(after(t => { t.p[0].pts = [0, 10, 100, 10]; }), /^paths changed: w2$/);
  assert.match(after(t => { t.p[0].w = 8; }), /^paths changed: w2$/);
  assert.match(after(t => { t.a[0].k = 'wood'; }), /areas: grass \d+ -> 0 m2/);
  assert.match(after(t => { t.t[0] = 20; }), /^trees moved or changed: 1 gone, 1 new$/);
  assert.match(after(t => { t.t.push(30, 30, 80, 0); }), /^trees: 1 -> 2$/m);
});
