import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MeshBasicMaterial } from 'three';
import { roadArrays } from '../../src/shared/road-mesh.js';
import { roadsLayer } from '../../src/world/roads.js';
import { roadMaterial } from '../../src/world/road-material.js';
import classic from '../../src/styles/classic.js';
import { FLAG, MARK, WALK_FLAG, makeLine, encodeRoads, decodeRoads, netToRoads, roadSurface, roadRails } from '../../src/shared/road.js';
import { skirts } from '../../tools/lib/roads/ground.mjs';
import { handRoads, handNet } from './hand-roads.js';

const flat = () => 0;
// what the layer makes ready of a tile, in one go
const ready = (layer, tile) => { for (const _ of layer.preparing(tile)); };
function run(decoded, heightAt = flat) {
  const g = roadArrays(decoded, heightAt);
  let step = g.next();
  while (!step.done) step = g.next();
  return step.value;
}

// the triangles of a part, each with its corners, paint, info and face normal
function tris(part) {
  const out = [];
  if (!part) return out;
  for (let i = 0; i < part.index.length; i += 3) {
    const v = [0, 1, 2].map((k) => part.index[i + k]);
    const p = v.map((j) => [...part.position.slice(3 * j, 3 * j + 3)]);
    const a = p[1].map((c, k) => c - p[0][k]), b = p[2].map((c, k) => c - p[0][k]);
    const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const L = Math.hypot(...n);
    out.push({ p, n: n.map((c) => c / L), paint: v.map((j) => [...part.paint.slice(4 * j, 4 * j + 4)]), info: [...part.info.slice(4 * v[0], 4 * v[0] + 4)] });
  }
  return out;
}
const role = (t) => t.paint[0][3];
const near = (a, b, tol = 1e-3) => Math.abs(a - b) <= tol;

const edge = (over = {}) => {
  const x = over.x ?? [0, 5, 10];
  const same = (v) => x.map(() => v);
  return {
    id: 0, o: [x[0], x.at(-1)], cls: 6, flags: 0, lanes: [1, 1], nom: 3,
    line: makeLine(x, same(0), over.y ?? same(0), same(3), same(3), x[0]),
    ends: [x[0], x.at(-1)], parking: [], gaps: [], lot: [], marks: [], piers: [], skirt: [], ...over,
  };
};
const roads = (edges = [], walks = [], polys = []) => ({ edges, walks, polys });

// a walk south of a road that runs east: the road is on its left
const walk = (over = {}) => ({
  o: [0, 10], c: 1, width: 1.8, flags: 0, road: -1,
  line: makeLine([0, 10], [5, 5], [0.15, 0.15], [0.9, 0.9], [0.9, 0.9], 0),
  strip: [[0, 1.2, 0]], pave: [], drops: [], skirt: [], ...over,
});

test('a straight road is two triangles a section, flat at its heights', () => {
  // an even climb needs no section in the middle, a bend in it does
  assert.equal(tris(run(roads([edge({ y: [1, 1.5, 2] })])).ground).length, 2);
  assert.equal(tris(run(roads([edge({ y: [1, 1.53, 2] })])).ground).length, 4);
  const t = tris(run(roads([edge({ y: [1, 1.5, 2] })])).ground);
  for (const tri of t) {
    assert.ok(tri.n[1] > 0.9, 'faces up');
    for (const [x, y, z] of tri.p) { assert.ok(near(y, 1 + x / 10)); assert.ok(near(Math.abs(z), 3)); }
    tri.p.forEach(([x, , z], i) => {
      const [u, s, nom, r] = tri.paint[i];
      assert.ok(near(u, z) && near(s, x) && nom === 3 && r === 0);
    });
  }
});

test('no section is longer than 12 m', () => {
  for (const tri of tris(run(roads([edge({ x: [0, 100] })])).ground)) {
    const xs = tri.p.map((p) => p[0]);
    assert.ok(Math.max(...xs) - Math.min(...xs) <= 12 + 1e-6);
  }
});

test('a kerb face stands 0.15 and only beside a walk', () => {
  assert.ok(tris(run(roads([edge()])).ground).every((t) => Math.abs(t.n[1]) > 0.5), 'a road alone has no upright face');
  const faces = tris(run(roads([], [walk()])).ground).filter((t) => Math.abs(t.n[1]) < 0.1);
  assert.equal(faces.length, 2);
  for (const t of faces) {
    assert.equal(role(t), 3);
    assert.ok(t.n[2] < -0.99, 'looks toward the road');
    const ys = t.p.map((p) => p[1]);
    assert.ok(near(Math.max(...ys), 0.15) && near(Math.min(...ys), 0));
    assert.ok(t.p.every((p) => near(p[2], 5 - 0.9 - 1.2)));
  }
  // no strip, no road beside it, no kerb
  const bare = tris(run(roads([], [walk({ strip: [[0, 0, 1]] })])).ground);
  assert.ok(bare.every((t) => role(t) === 1 && t.n[1] > 0.99));
});

test('a walk is a kerb face, a grass strip of its own and one band from there to the back of its paving', () => {
  const t = tris(run(roads([], [walk({ pave: [[0, 1]] })])).ground).filter((q) => q.n[1] > 0.5);
  const span = (r) => { const z = t.filter((q) => role(q) === r).flatMap((q) => q.p.map((p) => p[2])); return [Math.min(...z), Math.max(...z)]; };
  const is = (r, a, b) => span(r).every((v, i) => near(v, [a, b][i]));
  assert.ok(is(5, 2.9, 4.1), `grass ${span(5)}`);
  assert.ok(is(1, 4.1, 6.9), `walk and paving ${span(1)}`);
  assert.equal(t.length, 4);
  // the kerb stone is paint: the strip's band says how far from the road's edge it is
  for (const q of t.filter((v) => role(v) === 5)) q.p.forEach((p, i) => assert.ok(q.paint[i][2] === -2 && near(q.paint[i][0], p[2] - 2.9)));
  assert.ok(t.filter((v) => role(v) === 1).every((q) => q.paint.every((p) => p[2] === -1)), 'a walk says it is one');
});

test('a paved walk is one band from the road, and so is one whose grass is too narrow to draw', () => {
  for (const strip of [[[0, 1.2, 1]], [[0, 0.14, 0]]]) {
    const t = tris(run(roads([], [walk({ strip })])).ground).filter((q) => q.n[1] > 0.5);
    assert.equal(t.length, 2);
    assert.ok(t.every((q) => role(q) === 1 && q.paint.every((p) => p[2] === -2)), 'with a kerb stone painted on it');
    const z = t.flatMap((q) => q.p.map((p) => p[2]));
    assert.ok(near(Math.min(...z), 5 - 0.9 - strip[0][1]) && near(Math.max(...z), 5.9));
  }
});

test('a dropped walk comes down to the road', () => {
  const t = tris(run(roads([], [walk({ drops: [[4, 6]] })])).ground);
  const atFive = t.flatMap((q) => q.p).filter((p) => p[0] >= 4 && p[0] <= 6);
  assert.ok(near(Math.max(...atFive.map((p) => p[1])), 0.02));
});

test('a skirt is drawn from the edge to its foot', () => {
  const t = tris(run(roads([edge({ skirt: [[0, 0.5, -0.22, 0, -0.22]] })])).ground).filter((q) => role(q) === 4);
  assert.equal(t.length, 2);
  for (const q of t) {
    assert.ok(q.n[1] > 0);
    q.p.forEach(([, y, z], i) => {
      const f = q.paint[i][0];
      if (f === 0) assert.ok(near(y, 0) && near(z, -3)); else assert.ok(near(y, -0.22) && near(z, -3.5));
    });
  }
});

test('behind a walk the skirt says how wide it is, for the concrete lip it starts with', () => {
  const t = tris(run(roads([], [walk({ skirt: [[0, 0.5, -0.2]] })])).ground).filter((q) => role(q) === 4);
  assert.equal(t.length, 2);
  for (const q of t) {
    q.p.forEach(([, y, z], i) => {
      const [f, , wide] = q.paint[i];
      assert.ok(near(wide, -10.5), `${wide}`);
      if (f === 0) assert.ok(near(y, 0.15) && near(z, 5.9)); else assert.ok(near(y, -0.2) && near(z, 6.4));
    });
  }
});

test('a lot stretch draws nothing', () => {
  const t = tris(run(roads([edge({ lot: [[0, 4]], skirt: [[0, 0.5, -0.2, 0.5, -0.2]] })])).ground);
  assert.ok(t.length > 0 && t.every((q) => q.p.every((p) => p[0] >= 4 - 1e-4)));
  assert.equal(tris(run(roads([edge({ lot: [[0, 10]] })])).ground).length, 0);
});

test('a mark splits the ribbon and carries its kind', () => {
  const t = tris(run(roads([edge({ x: [0, 20], marks: [[10, MARK.STOP, 1, 0]] })])).ground);
  const marked = t.filter((q) => q.info[3] !== 0);
  assert.ok(marked.length >= 2);
  for (const q of marked) {
    assert.equal(q.info[2], 10);
    assert.equal(q.info[3] % 8, MARK.STOP);
    assert.equal(Math.floor(q.info[3] / 32768) - 1, 1);
    assert.ok(q.p.every((p) => Math.abs(p[0] - 10) < 1), 'only round the mark');
  }
  const arrows = tris(run(roads([edge({ x: [0, 20], marks: [[10, MARK.ARROW, -1, 5]] })])).ground).filter((q) => q.info[3]);
  assert.ok(arrows.every((q) => Math.floor(q.info[3] / 8) % 4096 === 5 && Math.floor(q.info[3] / 32768) === 0));
});

test('marks for both directions at one place each keep their half', () => {
  const t = tris(run(roads([edge({ x: [0, 20], marks: [[10, MARK.ARROW, 1, 2], [10, MARK.ARROW, -1, 1]] })])).ground).filter((q) => q.info[3]);
  for (const q of t) {
    const side = Math.floor(q.info[3] / 32768) - 1;
    assert.ok(q.p.every((p) => side * p[2] >= -1e-6));
  }
  assert.equal(new Set(t.map((q) => q.info[3])).size, 2);
});

test('there are no lines in a gap', () => {
  const lines = FLAG.CENTRE | FLAG.DASHES | FLAG.EDGES;
  const t = tris(run(roads([edge({ x: [0, 20], flags: lines, gaps: [[8, 12]] })])).ground);
  for (const q of t) {
    const x = q.p.reduce((a, p) => a + p[0], 0) / 3;
    assert.equal(q.info[0], x > 8 && x < 12 ? 0 : lines);
  }
});

test('a oneway carries its flag to the paint, for the yellow left edge', () => {
  const t = tris(run(roads([edge({ flags: FLAG.ONEWAY | FLAG.EDGES, lanes: [2, 0] })])).ground);
  assert.ok(t.every((q) => q.info[0] === (FLAG.ONEWAY | FLAG.EDGES) && q.info[1] === 16));
});

test('only the owned stretch is drawn', () => {
  const out = run(roads([edge({ o: [3, 7] })], [walk({ o: [3, 7], skirt: [[0, 0.5, -0.2]] })]));
  const xs = tris(out.ground).flatMap((q) => q.p.map((p) => p[0]));
  assert.ok(near(Math.min(...xs), 3) && near(Math.max(...xs), 7));
  assert.equal(tris(run(roads([edge({ o: [4, 4] })])).ground).length, 0);
});

test('a junction polygon is drawn with its surface, facing up, with its skirts', () => {
  const d = handRoads('cross');
  d.edges = [];
  const t = tris(run(d).ground);
  const top = t.filter((q) => role(q) === 0);
  assert.equal(top.length, d.polys[0].t.length / 3);
  assert.ok(top.every((q) => q.n[1] > 0.99 && q.paint[0][2] === 0));
  assert.ok(t.some((q) => role(q) === 4) && t.filter((q) => role(q) === 4).every((q) => q.n[1] > 0));
});

test('deck parts are in the deck mesh', () => {
  assert.equal(run(roads([edge()])).deck, null);
  const out = run(roads([edge({ flags: FLAG.BRIDGE, y: [6, 6, 6], piers: [5] })]), () => 1);
  assert.ok(tris(out.ground).every((q) => role(q) === 0), 'the deck is driven on in the ground mesh');
  const t = tris(out.deck);
  assert.ok(t.every((q) => role(q) === 6 || role(q) === 7));
  const ys = (r) => t.filter((q) => role(q) === r).flatMap((q) => q.p.map((p) => p[1]));
  assert.ok(near(Math.max(...ys(6)), 6.9), 'parapets 0.9 high');
  assert.ok(near(Math.min(...ys(6)), 5), 'a deck 1 m thick');
  assert.ok(near(Math.max(...ys(7)), 5) && near(Math.min(...ys(7)), 0.7), 'a pier from the ground to the deck');
  const up = t.filter((q) => q.p.every((p) => near(p[1], 5)) && q.n[1] < -0.99);
  assert.ok(up.length >= 2, 'an underside');
  // every upright face of the parapets and sides looks away from the solid
  for (const q of t.filter((v) => role(v) === 6 && Math.abs(v.n[2]) > 0.99)) {
    const z = q.p[0][2];
    assert.equal(Math.sign(q.n[2]), Math.abs(z) > 3.1 ? Math.sign(z) : -Math.sign(z));
  }
});

test('a walk on a deck moves the parapet out to its far side', () => {
  const bridge = edge({ flags: FLAG.BRIDGE });
  const deckWalk = walk({ flags: WALK_FLAG.DECK, strip: [[0, 0.15, 1]], line: makeLine([0, 10], [4.05, 4.05], [0.15, 0.15], [0.9, 0.9], [0.9, 0.9], 0) });
  const t = tris(run(roads([bridge], [deckWalk])).deck);
  const high = t.flatMap((q) => q.p).filter((p) => p[1] > 0.5);
  assert.ok(high.some((p) => near(p[2], -3)) && high.some((p) => near(p[2], 4.95)));
  assert.ok(!high.some((p) => near(p[2], 3)), 'no wall between road and walk');
  assert.ok(near(Math.min(...t.flatMap((q) => q.p.map((p) => p[1]))), -1));
});

test('two carriageways side by side have no parapet between them, as the walls have none', () => {
  const deck = (z) => edge({ flags: FLAG.BRIDGE, line: makeLine([0, 5, 10], [z, z, z], [5, 5, 5], [3, 3, 3], [3, 3, 3], 0) });
  const mesh = tris(run(roads([deck(0), deck(6)])).deck);
  // a parapet's faces stand above the deck
  const rails = mesh.filter((t) => Math.abs(t.n[1]) < 0.1 && Math.max(...t.p.map((p) => p[1])) > 5.5 && t.p.every((p) => Math.abs(p[0] - 0) > 1e-3 || Math.abs(p[0] - 10) > 1e-3));
  assert.ok(rails.length > 0);
  assert.equal(rails.filter((t) => t.p.every((p) => p[2] > 2.5 && p[2] < 3.5) && Math.max(...t.p.map((p) => p[0])) - Math.min(...t.p.map((p) => p[0])) > 1).length, 0);
});

test('the same record gives the same bytes', () => {
  const r = encodeRoads(handRoads('walk'), 0, 0);
  const a = run(decodeRoads(r, 0, 0)), b = run(decodeRoads(r, 0, 0));
  for (const name of ['position', 'paint', 'info', 'index']) assert.deepEqual(Buffer.from(a.ground[name].buffer), Buffer.from(b.ground[name].buffer));
  assert.ok(a.ground.index.length > 0);
});

// 300 pieces, far more than any tile of the map holds
function busiest() {
  const made = ['straight', 'walk', 'cross', 'bridge', 'tee'].map((n) => handRoads(n));
  const all = roads();
  for (let i = 0; all.edges.length + all.walks.length + all.polys.length < 300; i++) {
    const d = made[i % made.length];
    for (const k of ['edges', 'walks', 'polys']) all[k].push(...d[k]);
  }
  return all;
}

test('the made-up busiest tile keeps to its share of triangles', () => {
  const { ground, deck } = run(busiest());
  const near = (ground.index.length + deck.index.length) / 3, far = (ground.far + deck.index.length) / 3;
  assert.ok(near < 16000, `${near} close by`);
  assert.ok(far < 6500, `${far} from afar`);
});

// Counted, not timed, so that a busy or a slow computer cannot fail it: what is held is the share of the triangles that
// the largest slice makes.
test('no slice makes more than a fiftieth of the triangles of the made-up busiest tile (300 pieces)', () => {
  const count = { triangles: 0 }, made = [];
  const g = roadArrays(busiest(), flat, count);
  let step, before = 0;
  do { step = g.next(); made.push(count.triangles - before); before = count.triangles; } while (!step.done);
  const share = Math.max(...made) / count.triangles;
  assert.ok(made.length > 300, `${made.length} slices`);
  assert.ok(share < 0.02, `${share} of the triangles in one slice`);
});

// The triangles whose paint says they are a junction's or a walk's: the third number, 0 for carriageway, -1 for walk.
test('a landing at a crosswalk is drawn as a walk, and keeps that through the record', () => {
  const poly = { id: 0, c: 1, p: [0, 0, 0, 3, 3, 3, 3, 0], y: [0, 0, 0, 0], t: [0, 1, 2, 0, 2, 3], skirt: [] };
  const net = { edges: [] };
  const third = (kind) => {
    const whole = netToRoads(net, { list: [{ id: 0, kind, polys: [{ ...poly }] }] });
    const back = decodeRoads(encodeRoads(whole, 0, 0), 0, 0);
    return [...new Set(tris(run(back).ground).flatMap((t) => t.paint.map((a) => a[2])))];
  };
  assert.deepEqual(third('landing'), [-1]);
  assert.deepEqual(third('area'), [0]);
});

test('the layer readies a tile for walking, draws two meshes and says when a shadow caster leaves', () => {
  let redraws = 0;
  const material = new MeshBasicMaterial();
  const layer = roadsLayer({ heightAt: flat, material, dirty: () => redraws++ });
  const water = { k: 'water', r: [[0, 0, 100, 0, 100, 100]] };
  const tile = { tx: 0, tz: 0, json: { r: encodeRoads(handRoads('bridge'), 0, 0), a: [water] } };
  ready(layer, tile);
  assert.ok(tile.roads.edges.length && Array.isArray(tile.ranged));
  assert.ok(tile.roadSurface.heightAt(0, -30) > -1);
  const g = layer.pieces(tile);
  let step = g.next();
  while (!step.done) step = g.next();
  const [ground, deck] = step.value.children;
  assert.deepEqual([ground.name, deck.name, !!ground.userData.cast, deck.userData.cast], ['ground', 'deck', false, true]);
  assert.ok(ground.material === material && ground.geometry.boundingSphere.radius > 1);
  layer.dispose(step.value);
  assert.equal(redraws, 1);
  const bare = { tx: 0, tz: 0, json: {} };
  ready(layer, bare);
  const empty = layer.pieces(bare).next();
  assert.ok(empty.done && empty.value.children.length === 0 && !('roadSurface' in bare));
});

test('the Classic material takes its colours from the palette', () => {
  const m = roadMaterial(classic.palette);
  assert.equal(m.uniforms.uRole.value.length, 9);
  assert.equal(m.uniforms.uYellow.value.getHexString(), classic.palette.paintYellow.slice(1));
});

// the ground mesh's triangles that are drawn from afar, and those drawn only close by
const parts = (ground) => {
  const all = tris(ground);
  return [all.slice(0, ground.far / 3), all.slice(ground.far / 3)];
};

test('kerb faces, grass strips and low skirts are only in the part drawn close by', () => {
  const low = [[0, 0.5, -0.22, 0.5, -0.22]];
  const [far, close] = parts(run(roads([edge({ skirt: low })], [walk({ skirt: [[0, 0.5, -0.2]] })])).ground);
  assert.deepEqual([...new Set(far.map(role))].sort(), [0, 1], 'the road and the walk');
  assert.deepEqual([...new Set(close.map(role))].sort(), [3, 4, 5]);
  // a skirt that drops more than half a metre shows from a tile away
  const [tall] = parts(run(roads([edge({ skirt: [[0, 0.9, -0.9, 0.5, -0.22]] })])).ground);
  assert.equal(tall.filter((t) => role(t) === 4).length, 2);
});

test('a tile far from the camera draws only the far part of its ground', () => {
  const layer = roadsLayer({ heightAt: flat, material: new MeshBasicMaterial() });
  const tile = { tx: 3, tz: -2, json: { r: encodeRoads(handRoads('walk'), 3, -2) } };
  ready(layer, tile);
  const g = layer.pieces(tile);
  let step = g.next();
  while (!step.done) step = g.next();
  const [mesh] = step.value.children;
  const from = (x, z) => {
    const camera = { matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 40, z, 1] } };
    mesh.onBeforeRender(null, null, camera);
    return Math.min(mesh.geometry.drawRange.count, mesh.geometry.index.count);
  };
  const all = mesh.geometry.index.count, far = mesh.userData.far;
  assert.ok(far > 0 && far < all);
  assert.equal(from(3.5 * 256, -1.5 * 256), all, 'in the tile');
  assert.equal(from(4.9 * 256, -0.1 * 256), all, 'a tile away, both ways');
  assert.equal(from(5.1 * 256, -1.5 * 256), far);
  assert.equal(from(3.5 * 256, 0.1 * 256), far);
  layer.dispose(step.value);
});

// how far the surface is from the mesh, over every triangle of it that is walked on
function apart(decoded) {
  const surface = roadSurface(decoded), ground = run(decoded).ground;
  let worst = 0;
  for (const t of tris(ground)) {
    if (t.n[1] < 0.5 || role(t) === 4) continue;
    for (const [a, b, c] of [[1, 1, 1], [4, 1, 1], [1, 4, 1], [1, 1, 4]]) {
      const [x, y, z] = [0, 1, 2].map((k) => (a * t.p[0][k] + b * t.p[1][k] + c * t.p[2][k]) / (a + b + c));
      const h = surface.heightAt(x, z, y + 0.1);
      if (h > -Infinity) worst = Math.max(worst, Math.abs(h - y));
    }
  }
  return worst;
}

test('with sections left out the mesh stays within 2 cm of what is walked on', () => {
  const xs = Array.from({ length: 60 }, (_, i) => i * 2);
  const z = (x, k) => 30 * Math.sin(x / 60) + k;
  const line = (k, half, y) => makeLine(xs, xs.map((x) => z(x, k)), xs.map(y), xs.map(() => half), xs.map(() => half), 0);
  const climb = (x) => 3 * Math.sin(x / 40);
  const d = roads([edge({ x: xs, o: [0, 130], ends: [0, 130], line: line(0, 3, climb) })],
    [walk({ o: [0, 130], line: line(6, 0.9, (x) => climb(x) + 0.15), drops: [[40, 43]] })]);
  const full = 2 * 2 * (xs.length - 1) * 2, ground = run(d).ground;
  assert.ok(ground.index.length / 3 < 0.75 * full, `${ground.index.length / 3} of ${full}`);
  assert.ok(apart(d) <= 0.02 + 1e-3, `${apart(d)}`);
  for (const name of ['straight', 'tee', 'cross', 'walk', 'bridge']) assert.ok(apart(handRoads(name, { slope: 0.08 })) <= 0.021, name);
});

// a junction on a bridge: the cross's polygon lifted to 6 m, its free edges the net's
function deckJunction() {
  const { net, junctions } = handNet('cross');
  const [p] = junctions.list[0].polys;
  for (const e of net.edges) for (let i = 0; i < e.line.n; i++) e.line.y[i] = 6;
  return { ...p, y: p.y.map(() => 6), deck: true, skirt: [] };
}

test('a junction on a bridge survives its record, with its free edges and no skirt', () => {
  const poly = deckJunction();
  const r = JSON.parse(JSON.stringify(encodeRoads(roads([], [], [poly]), 0, 0)));
  assert.equal(r.j[0].d, 1);
  const [back] = decodeRoads(r, 0, 0).polys;
  assert.deepEqual([back.deck, back.free, back.skirt], [true, [...poly.free].sort((a, b) => a - b), []]);
  assert.equal(roadSurface(decodeRoads(r, 0, 0)).at(0, 0).kind, 'deck');
});

test('a junction on a bridge has a deck under it and parapets along its free edges, drawn and walled alike', () => {
  const poly = deckJunction(), d = roads([], [], [poly]);
  const out = run(d);
  assert.ok(tris(out.ground).every((t) => role(t) === 0), 'no skirt');
  const t = tris(out.deck), ys = t.flatMap((q) => q.p.map((p) => p[1]));
  assert.ok(near(Math.max(...ys), 6.9) && near(Math.min(...ys), 5));
  const under = t.filter((q) => q.n[1] < -0.99 && q.p.every((p) => near(p[1], 5)));
  assert.ok(under.length >= poly.t.length / 3 + poly.free.length, 'an underside, and under every parapet');
  const walls = roadRails(d);
  assert.equal(walls.length, poly.free.length);
  assert.ok(walls.every((w) => w.y0 === 5.5 && w.y1 === 8));
  // every wall stands where a parapet's inner face does
  const faces = t.filter((q) => Math.abs(q.n[1]) < 0.1 && q.p.every((p) => p[1] > 5.99));
  for (const { walls: [ax, az, bx, bz] } of walls) {
    assert.ok(faces.some((f) => [[ax, az], [bx, bz]].every(([x, z]) => f.p.some((p) => near(p[0], x) && near(p[2], z)))), `${ax},${az}`);
  }
  // an arm that carries on as a deck keeps its mouth open
  assert.ok(!walls.some(({ walls: [ax, az, bx, bz] }) => near(az, 9.6) && near(bz, 9.6)));
});

test('no skirt is made for a junction on a bridge', () => {
  const { net, junctions, walks } = handNet('cross', { stage: 'walks' });
  junctions.list[0].polys[0].deck = true;
  const { minX, minZ, nx, nz } = { minX: -128, minZ: -128, nx: 65, nz: 65 };
  skirts(net, junctions, walks, Object.assign(new Int16Array(nx * nz).fill(-20), { minX, minZ, nx, nz }));
  assert.deepEqual(junctions.list[0].polys[0].skirt, []);
});

test('a parapet stops and starts again where its wall does, though the deck beside it covers part of a section', () => {
  const beside = { id: 0, c: 0, p: [13, 3, 21, 3, 21, 8, 13, 8], y: [6, 6, 6, 6], t: [0, 1, 2, 0, 2, 3], deck: true, free: [], skirt: [] };
  const d = roads([edge({ x: [0, 40], y: [6, 6], flags: FLAG.BRIDGE, piers: [] })], [], [beside]);
  const inner = tris(run(d).deck).filter((t) => Math.abs(t.n[2]) > 0.99 && t.p.every((p) => near(p[2], 3) && p[1] > 5.99));
  const walls = roadRails(d).flatMap((w) => [...Array(w.walls.length / 4).keys()].map((i) => w.walls.slice(4 * i, 4 * i + 4)))
    .filter((w) => near(w[1], 3) && near(w[3], 3));
  for (let x = 0.5; x < 40; x += 1) {
    const drawn = inner.some((t) => Math.min(...t.p.map((p) => p[0])) < x && Math.max(...t.p.map((p) => p[0])) > x);
    const walled = walls.some((w) => Math.min(w[0], w[2]) < x && Math.max(w[0], w[2]) > x);
    assert.equal(drawn, walled, `at ${x}`);
  }
  assert.ok(walls.length > 2);
});

// A main road cut by the tile edge x = 256 at a slant: it runs 45 degrees and climbs. Its record reaches past the edge.
const slanting = (cls) => {
  const d = Math.SQRT1_2, s = [0, 100 / d, 120 / d];
  return edge({
    cls, o: [0, 100 / d], ends: [0, 200],
    line: makeLine([156, 256, 276], [20, 120, 140], [0, 4, 4.8], [4, 4, 4], [4, 4, 4], 0),
    x: [0, s[1]],
  });
};

test('a main road is carried on from a tile cut as far as it lies over its own tile, a little under its height', () => {
  const list = tris(run(roads([slanting(2)])).ground);
  const heightOver = (x, z) => {
    for (const { p: [a, b, c] } of list) {
      const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
      const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) return u * a[1] + v * b[1] + (1 - u - v) * c[1];
    }
    return null;
  };
  // on one side of its line the square cut falls short of the edge: the wedge up to x = 256 is filled, on the road's climb
  const r = Math.SQRT1_2, climb = 4 / (100 / r);
  let filled = 0;
  for (let off = 0.5; off < 3.9; off += 0.4) {
    for (let along = 0.1; along < off - 0.1; along += 0.3) {
      const x = 256 + r * (along - off), z = 120 + r * (along + off), y = heightOver(x, z);
      assert.ok(y !== null && Math.abs(y - (4 + along * climb - 0.03)) < 0.02, `at ${x.toFixed(1)} ${z.toFixed(1)}: ${y}`);
      filled++;
    }
  }
  assert.ok(filled > 20);
  // at 45 degrees 3 m of the whole width past the cut, and no more past the edge than that
  assert.ok(Math.max(...list.flatMap(t => t.p.map(p => p[0]))) <= 256 + Math.max(7 * r, 4) + 1e-3, 'no further past the edge');
  assert.ok(Math.abs(heightOver(256 + r * (2.5 + 3), 120 + r * (2.5 - 3)) - (4 + 2.5 * climb - 0.03)) < 0.02, 'past the cut');
  assert.equal(tris(run(roads([slanting(6)])).ground).length < list.length, true, 'a street has no far ribbon and needs none');
});

test('a main road is laid inside a junction near the tile edge, which may be the next tile\'s', () => {
  // the run ends at its mouth, x = 244; the node, x = 262, is past the edge
  const road = (cls) => edge({ cls, line: makeLine([200, 262], [100, 100], [0, 0], [4, 4], [4, 4], 0), o: [0, 56], ends: [0, 44], x: [0, 62] });
  const reach = (cls) => Math.max(...tris(run(roads([road(cls)])).ground).flatMap(t => t.p.map(p => p[0])));
  assert.ok(near(reach(2), 260), `${reach(2)}`); // as far as the margin
  assert.ok(near(reach(6), 244), 'a street needs none');
});
