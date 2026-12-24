// check.mjs: what the baked records and height files say about walking and seeing the roads. It reads only what the
// browser reads, and counts rather than judges: the data check holds each count under a ceiling. (An edge of the graph
// that the records leave out is the exception: there may be none.)
import { latticeHeight } from '../../../src/shared/heightfield.js';
import { tileKey } from '../../../src/shared/tilegrid.js';
import { ringArea } from '../../../src/shared/poly.js';
import {
  FLAG, WALK_FLAG, edgeRuns, edgeSkirts, offsetPoint, polySkirts, roadSurface, sample, walkSection, walkSkirts,
} from '../../../src/shared/road.js';

const EVERY = 2;       // metres between samples along a road or walk
const OVER_POLY = 0.05; // ground this far over a junction's surface shows through it
const FOOT_GAP = 0.02; // a skirt's foot this far over the ground shows a gap
const STEP_UP = 0.45;  // what a walker can step up
const OUT = 0.3;       // metres beyond an edge that the step is taken from
const WALL_DROP = 3.99;  // a skirt that drops this far is a tall wall
const ALONG = 0.25;    // metres between samples along the centre of a road
const BARE = 1;        // a stretch longer than this with nothing under it is a hole
const BUMP = 0.15;     // a step along the road higher than this is felt
const AT_LOT = 1;      // a step this near a car park's stretch is at its end
const NEAR_END = 0.5;  // metres of an edge that two records may leave between them
const AREA_EDGE = 3;   // a record that stops this near a tile that is not baked stops at the area's edge

// decoded: every tile's { edges, polys, walks } together. tiles: Map(key -> Int16Array of the tile's own lattice).
// -> { polys, feet, road, walk, junction, wide, bare, roadSteps, lotSteps }, each a list of { x, z, by }.
export function measureRoads(decoded, tiles, { tileSize, nearStep }) {
  const side = tileSize / nearStep + 1;
  const ground = (x, z) => {
    const tx = Math.floor(x / tileSize), tz = Math.floor(z / tileSize), h = tiles.get(tileKey(tx, tz));
    return h ? latticeHeight(h, side, nearStep, x - tx * tileSize, z - tz * tileSize, side) : null;
  };
  const surface = roadSurface(decoded);
  const out = { polys: [], feet: [], road: [], walk: [], junction: [], wide: [], bare: [], roadSteps: [], lotSteps: [] };
  const note = (list, x, z, by) => list.push({ x, z, by });
  // a walker coming from beside an edge must not have to climb more than a step
  const step = (list, x, z, ox, oz, y) => {
    const px = x + ox * OUT, pz = z + oz * OUT, under = ground(px, pz);
    if (under === null) return;
    const rise = y - Math.max(under, surface.heightAt(px, pz, y + STEP_UP));
    if (rise > STEP_UP) note(list, x, z, rise);
  };
  const skirt = (quads) => {
    for (const q of quads) {
      for (const [inner, foot] of [[q.p[0], q.p[3]], [q.p[1], q.p[2]]]) {
        const under = ground(foot[0], foot[2]);
        if (under === null) continue;
        if (foot[1] - under > FOOT_GAP) note(out.feet, foot[0], foot[2], foot[1] - under);
        if (inner[1] - foot[1] >= WALL_DROP) note(out.wide, foot[0], foot[2], inner[1] - foot[1]);
      }
    }
  };
  const at = {};
  for (const e of decoded.edges) {
    if (e.flags & FLAG.BRIDGE) continue;
    for (const [from, to] of edgeRuns(e)) {
      const a = Math.max(from, e.o[0]), b = Math.min(to, e.o[1]);
      if (b - a <= 0.01) continue;
      skirt(edgeSkirts(e, a, b));
      for (let s = a + EVERY; s < b - 1; s += EVERY) {
        sample(e.line, s, at);
        for (const sign of [-1, 1]) {
          const [x, z] = offsetPoint(at, sign * (sign < 0 ? at.hl : at.hr));
          step(out.road, x, z, -at.tz * sign, at.tx * sign, at.y);
        }
      }
    }
  }
  for (const w of decoded.walks) {
    if (w.flags & WALK_FLAG.DECK) continue;
    const a = Math.max(w.line.s[0], w.o[0]), b = Math.min(w.line.s[w.line.n - 1], w.o[1]);
    if (b <= a) continue;
    skirt(walkSkirts(w, a, b));
    for (let s = a; s <= b; s += EVERY) {
      const c = walkSection(w, s), [x, z] = offsetPoint(c, c.back);
      step(out.walk, x, z, c.tz * w.road, -c.tx * w.road, c.y);
    }
  }
  for (const p of decoded.polys) {
    skirt(polySkirts(p));
    // every side, with a skirt or without: one that lost its skirt is where the step is. A bridge has parapets.
    const corners = p.deck ? 0 : p.p.length / 2, turn = ringArea(p.p) <= 0 ? 1 : -1;
    for (let v = 0; v < corners; v++) {
      const w = (v + 1) % corners, ax = p.p[2 * v], az = p.p[2 * v + 1], dx = p.p[2 * w] - ax, dz = p.p[2 * w + 1] - az;
      const long = Math.hypot(dx, dz), n = long > 0 ? Math.ceil(long / EVERY) : 0;
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        step(out.junction, ax + dx * t, az + dz * t, (-dz / long) * turn, (dx / long) * turn, p.y[v] + (p.y[w] - p.y[v]) * t);
      }
    }
    for (let i = 0; i < p.t.length; i += 3) {
      const [a, b, c] = [p.t[i], p.t[i + 1], p.t[i + 2]].map((v) => [p.p[2 * v], p.y[v], p.p[2 * v + 1]]);
      // about one sample a square metre
      const n = Math.max(1, Math.ceil(Math.sqrt(Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) / 2)));
      for (let u = 0; u < n; u++) {
        for (let v = 0; u + v < n; v++) {
          const s = (u + 1 / 3) / n, t = (v + 1 / 3) / n;
          const [x, y, z] = [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * s + (c[k] - a[k]) * t);
          const h = ground(x, z);
          if (h !== null && h - y > OVER_POLY) note(out.polys, x, z, h - y);
        }
      }
    }
  }
  alongRoads(decoded, surface, ground, out);
  return out;
}

// edge id -> the records that draw some of it, in order of s
function byEdge(edges) {
  const out = new Map();
  for (const e of edges) {
    if (!(e.o[1] > e.o[0])) continue;
    if (out.has(e.id)) out.get(e.id).push(e); else out.set(e.id, [e]);
  }
  for (const list of out.values()) list.sort((a, b) => a.o[0] - b.o[0]);
  return out;
}

// Along the centre of every edge, as a walker or a car goes: stretches with no road, junction, deck, walk or car park
// under them (`bare`, by: metres), and steps from one surface to the next (`roadSteps`, `lotSteps`, by: metres high).
// A car park's surface is its ground.
function alongRoads(decoded, surface, ground, out) {
  const at = {};
  for (const pieces of byEdge(decoded.edges).values()) {
    let prev = null, wasLot = false, drawn = -Infinity, hole = null, step = null, stepped = 0, foot = 0;
    const close = () => {
      if (hole && hole.long > BARE) out.bare.push({ x: (hole.x0 + hole.x1) / 2, z: (hole.z0 + hole.z1) / 2, by: hole.long });
      hole = null;
    };
    for (const e of pieces) {
      const [a, b] = e.o, joined = a - drawn < NEAR_END;
      if (!joined) { close(); prev = null; }
      drawn = b;
      const n = Math.ceil((b - a) / ALONG), ds = (b - a) / n;
      for (let i = joined ? 1 : 0; i <= n; i++) {
        const s = a + ds * i;
        sample(e.line, s, at);
        const g = ground(at.x, at.z);
        if (g === null) { close(); prev = null; continue; }
        const max = Math.max(prev ?? at.y, at.y) + STEP_UP;
        let hit = surface.at(at.x, at.z, max);
        const h = Math.max(g, hit ? hit.h : -Infinity);
        const inLot = e.lot.some(([p, q]) => s >= p - 1e-6 && s <= q + 1e-6);
        const nearLot = e.lot.some(([p, q]) => s >= p - AT_LOT && s <= q + AT_LOT);
        const rise = prev === null ? 0 : Math.abs(h - prev);
        if (rise > BUMP + 1e-6) {
          // a steep face is one place, however many samples it takes, and as high as all of it
          if (step && s - stepped <= 2 * ALONG) step.by = Math.max(step.by, Math.abs(h - foot));
          else { (nearLot || wasLot ? out.lotSteps : out.roadSteps).push(step = { x: at.x, z: at.z, by: rise }); foot = prev; }
          stepped = s;
        }
        prev = h; wasLot = nearLot;
        // a skirt is grass: what counts is a surface under it
        while (hit?.kind === 'skirt') hit = surface.at(at.x, at.z, hit.h - 0.001);
        // neither under the grass nor far below the road, as the road beneath a bridge is
        if (inLot || (hit && hit.h >= Math.max(g - OVER_POLY, at.y - STEP_UP))) close();
        else {
          hole ??= { x0: at.x, z0: at.z, long: 0 };
          hole.x1 = at.x; hole.z1 = at.z; hole.long += ds;
        }
      }
    }
    close();
  }
}

// Every edge of the graph with an end in a baked tile must be in the records, over all its length that lies in baked
// tiles. graph: roads.graph.json. keys: Set of baked tile keys. -> [{ edge, x, z, by: metres missing }]
export function coverRoads(decoded, graph, keys, tileSize) {
  const baked = (x, z) => keys.has(tileKey(Math.floor(x / tileSize), Math.floor(z / tileSize)));
  const within = (x, z, m) => [[-m, -m], [m, -m], [-m, m], [m, m]].every(([dx, dz]) => baked(x + dx, z + dz));
  const pieces = byEdge(decoded.edges), out = [];
  for (let id = 0; 9 * id < graph.e.length; id++) {
    const [a, b, len] = graph.e.slice(9 * id, 9 * id + 3), L = len / 10;
    const ends = [a, b].map((v) => [graph.n[4 * v] / 10, graph.n[4 * v + 1] / 10]);
    // an end on the very edge of the area may belong to the tile beyond
    const inside = ends.map(([x, z]) => within(x, z, 1));
    if (!inside[0] && !inside[1]) continue;
    const holes = [];
    let to = 0, last = null;
    for (const e of pieces.get(id) ?? []) {
      if (e.o[0] - to > NEAR_END) holes.push([to, e.o[0], last, e]);
      if (e.o[1] > to) { to = e.o[1]; last = e; }
    }
    if (L - to > NEAR_END) holes.push([to, L, last, null]);
    let missing = 0;
    for (const [from, till, before, after] of holes) {
      // it may only be a stretch outside the area: not at a baked end, and the records beside it stop at the edge
      const atEnd = (from <= NEAR_END && inside[0]) || (till >= L - NEAR_END && inside[1]);
      const deep = (e, s) => { if (!e) return false; const q = sample(e.line, s); return within(q.x, q.z, AREA_EDGE); };
      if (atEnd || deep(before, from) || deep(after, till)) missing += till - from;
    }
    if (missing > 0) { const [x, z] = ends[inside[0] ? 0 : 1]; out.push({ edge: id, x, z, by: missing }); }
  }
  return out;
}
