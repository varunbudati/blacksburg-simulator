// The shipped walk graph against the shipped tiles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { decodeWalk, WALK_FLAG_BITS as F } from '../../src/shared/walk-graph.js';
import { ceilingAt, decodeBuildings } from '../../src/shared/tiledata.js';
import { pointInRing, pointInRings } from '../../src/shared/poly.js';
import { walkInputs } from '../../tools/lib/walk.mjs';

const root = new URL('../../', import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const config = read('world.config.json'), manifest = read('public/data/manifest.json');
const g = decodeWalk(read('public/data/walk.graph.json'));
const DOORS = F.DOOR_A | F.DOOR_B;

const buildings = new Map(); // "tx_tz" -> the records that reach into that tile
for (const key of Object.keys(manifest.tiles)) {
  const [tx, tz] = key.split('_').map(Number);
  for (const b of decodeBuildings(read(`public/data/t/${key}.json`), tx, tz)) {
    const xs = b.rings[0].filter((_, i) => !(i % 2)), zs = b.rings[0].filter((_, i) => i % 2);
    const [i0, i1, j0, j1] = [Math.min(...xs) - 1, Math.max(...xs) + 1, Math.min(...zs) - 1, Math.max(...zs) + 1].map((v) => Math.floor(v / config.tileSize));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) (buildings.get(`${i}_${j}`) ?? buildings.set(`${i}_${j}`, []).get(`${i}_${j}`)).push(b);
  }
}
const at = (x, z) => buildings.get(`${Math.floor(x / config.tileSize)}_${Math.floor(z / config.tileSize)}`) ?? [];
function toOutline(ring, x, z) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const dx = ring[i] - ring[j], dz = ring[i + 1] - ring[j + 1], t = Math.max(0, Math.min(1, ((x - ring[j]) * dx + (z - ring[j + 1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ring[j] - dx * t, z - ring[j + 1] - dz * t));
  }
  return best;
}
// every half metre of an edge
function along(e, see) {
  for (let i = 3; i < e.pts.length; i += 3) {
    const ax = e.pts[i - 3], az = e.pts[i - 1], dx = e.pts[i] - ax, dz = e.pts[i + 2] - az, n = Math.max(1, Math.ceil(Math.hypot(dx, dz) * 2));
    for (let k = 0; k <= n; k++) see(ax + (dx * k) / n, az + (dz * k) / n);
  }
}
const middle = (e) => { const i = 3 * (e.pts.length / 6 | 0); return [(e.pts[i] + e.pts[i + 3]) / 2, (e.pts[i + 2] + e.pts[i + 5]) / 2]; };

test('under 1.5 MB, edges of 100 m at most and points 8 m apart at most', () => {
  assert.ok(statSync(new URL('public/data/walk.graph.json', root)).size < 1.5 * 1024 * 1024);
  assert.ok(g.edges.length > 5000);
  for (const e of g.edges) {
    assert.ok(e.len <= 100 && e.weight > 0 && e.weight <= 1 && e.width > 0);
    for (let i = 3; i < e.pts.length; i += 3) assert.ok(Math.hypot(e.pts[i] - e.pts[i - 3], e.pts[i + 2] - e.pts[i - 1]) <= 8 + 1e-4);
  }
});

test('the heights are those of what is stood on, all along', () => {
  const { standAt, deckAt } = walkInputs();
  let all = 0, off = 0;
  const bad = [];
  g.edges.forEach((e, id) => {
    for (let i = 3; i < e.pts.length; i += 3) {
      const ax = e.pts[i - 3], ay = e.pts[i - 2], az = e.pts[i - 1], dx = e.pts[i] - ax, dy = e.pts[i + 1] - ay, dz = e.pts[i + 2] - az;
      const n = Math.max(2, Math.ceil(Math.hypot(dx, dz) * 2));
      for (let k = 0; k <= n; k++) {
        const x = ax + (dx * k) / n, y = ay + (dy * k) / n, z = az + (dz * k) / n;
        // a bridge is on its deck where one is drawn under or just over it
        const deck = e.flags & F.BRIDGE ? deckAt(x, z, y + 3.5) : -Infinity;
        const d = Math.abs(y - (deck >= y - 3.5 ? deck : standAt(x, z, y)));
        all++;
        if (d > 0.35) off++;
        // the crowd stands a walker on the ground only within 1 m of these heights
        if (d > 1) bad.push(`edge ${id} at ${x.toFixed(1)}, ${z.toFixed(1)}: ${d.toFixed(2)} m`);
      }
    }
  });
  // what is left over 0.35 m is at the lips of decks and terraces
  assert.ok(off / all < 0.002, `${off} of ${all}`);
  assert.ok(bad.length <= 10, `${bad.length}: ${bad.slice(0, 10).join('; ')}`);
});

test('nothing inside a building but a passage', () => {
  const bad = [];
  for (const e of g.edges) {
    along(e, (x, z) => {
      for (const b of at(x, z)) {
        // 0.2 m: the file rounds to 0.1 m and a line is simplified by 0.15 m
        if (!pointInRings(b.rings, x, z) || b.rings.some((r) => toOutline(r, x, z) <= 0.2)) continue;
        if (!(b.gaps.length && ceilingAt(b.gaps.map((p) => ({ ...p, ceil: 0 })), x, z) !== null)) bad.push(`${b.id} ${x.toFixed(1)}, ${z.toFixed(1)}`);
      }
    });
  }
  assert.deepEqual(bad.slice(0, 10), []);
});

test('no point on ground kept plain, and nobody stands or steps off near it', () => {
  for (const e of g.edges) {
    along(e, (x, z) => {
      for (const ring of config.plainGround) {
        assert.ok(!pointInRing(ring, x, z), `${x.toFixed(1)}, ${z.toFixed(1)}`);
        const d = toOutline(ring, x, z);
        if (d < 7.8) assert.ok(e.flags & F.NOSTAND, `NOSTAND at ${x.toFixed(1)}, ${z.toFixed(1)}`);
        if (d < 14.8) assert.ok(e.flags & F.KEEP, `KEEP at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      }
    });
  }
});

test('every crossing is under 25 m and ends on a kerb, none in the road', () => {
  const seen = new Set();
  g.edges.forEach((first, i) => {
    if (!(first.flags & F.CROSSING) || seen.has(i)) return;
    const run = [i];
    let len = 0;
    seen.add(i);
    for (let k = 0; k < run.length; k++) {
      const e = g.edges[run[k]];
      len += e.len;
      for (const n of [e.a, e.b]) {
        assert.ok(g.at(n).length > 1, `a crossing that stops in the road at node ${n}`);
        if (g.at(n).length !== 2) continue;
        for (const j of g.at(n)) if (!seen.has(j) && g.edges[j].flags & F.CROSSING) { seen.add(j); run.push(j); }
      }
    }
    assert.ok(len <= 25.5, `${len} m`);
  });
  assert.ok(seen.size > 1000);
});

test('the largest campus piece holds 85% or more, downtown 90%', () => {
  const root = new Int32Array(g.nodes.length / 3).map((_, i) => i);
  const of = (n) => { while (root[n] !== n) n = root[n] = root[root[n]]; return n; };
  for (const e of g.edges) root[of(e.a)] = of(e.b);
  const { at: centre, r } = config.walkers.zones.downtown;
  for (const [name, here, least] of [
    ['campus', (x, z) => pointInRing(config.campus, x, z), 0.85],
    ['downtown', (x, z) => Math.hypot(x - centre[0], z - centre[1]) <= r, 0.9],
  ]) {
    const by = new Map();
    let all = 0;
    for (const e of g.edges) if (here(...middle(e))) { by.set(of(e.a), (by.get(of(e.a)) ?? 0) + e.len); all += e.len; }
    assert.ok(Math.max(...by.values()) / all >= least, `${name}: ${Math.max(...by.values()) / all}`);
  }
});

test('a door is at a wall, and only a campus one is a hall', () => {
  let doors = 0;
  for (const e of g.edges) {
    for (const [bit, i, n] of [[F.DOOR_A, 0, e.a], [F.DOOR_B, e.pts.length - 3, e.b]]) {
      if (!(e.flags & bit)) continue;
      doors++;
      const x = e.pts[i], z = e.pts[i + 2];
      assert.equal(g.at(n).length, 1);
      // at a wall, or where a way leaves a passage for the inside of its building
      assert.ok(at(x, z).some((b) => b.rings.some((r) => toOutline(r, x, z) <= 0.6) || pointInRings(b.rings, x, z)), `no wall at ${x}, ${z}`);
    }
    if (e.flags & F.HALL) assert.ok(e.flags & DOORS && !(e.flags & F.NOSTAND));
  }
  assert.ok(doors > 300);
});
