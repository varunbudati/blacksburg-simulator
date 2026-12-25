// walk.mjs: the graph of the mapped walks for walk.graph.json (format: src/shared/walk-graph.js). Bake only.
// walksStage() makes the file from the raw map and the baked tiles; it needs no more of the bake.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { buildTileWalls } from '../../src/shared/collide.js';
import { makeProjector } from '../../src/shared/geo.js';
import { latticeHeight } from '../../src/shared/heightfield.js';
import { groundAt, MOVE } from '../../src/shared/move.js';
import { pointInRing, pointInRings, ringArea, ringCentroid, simplifyDP } from '../../src/shared/poly.js';
import { decodeRoads, FLAG, WALK_FLAG, roadSurface } from '../../src/shared/road.js';
import { ceilingAt, decodeBuildings } from '../../src/shared/tiledata.js';
import { tileKey } from '../../src/shared/tilegrid.js';
import { decodeWalk, WALK_FLAG_BITS as F } from '../../src/shared/walk-graph.js';
import { landmarksLayer } from '../../src/landmarks/index.js';
import { metres, pathKind } from './classify.mjs';
import { loadOsm } from './overpass.mjs';
import { DATA, config } from './terrain.mjs';
import { indexElements } from './world.mjs';
import { lanesOf, signalWalks } from './roads/traffic.mjs';

const HIGHWAYS = new Set(['footway', 'path', 'pedestrian', 'steps', 'cycleway']);
const SNAP = 3;            // metres a sidewalk may lie from the drawn walk it moves onto
const SAMPLE = 0.5;        // metres between the places a way is judged at
const SHORT_OF_WALL = 0.1; // metres a way stops before the wall it runs into
const TRUNK = 0.7;         // metres from a trunk's middle: 0.5 m from its bark
const GRAZE = 1.5;         // metres on a carriageway that is no crossing: a path along the kerb
const LONGEST = 25;        // metres of carriageway that can be a crossing
const SPUR = 30;           // metres: a shorter dead end goes
const PIECE = 300;         // metres: a smaller piece goes
const EDGE = 99;           // metres, an edge at most
const STUB = 4;            // metres: a shorter link takes on its neighbour's width
const APART = 7.8;         // metres between an edge's points at most (the file rounds to 0.1 m)
const NOSTAND = 8, KEEP = 15; // metres from ground kept plain (and, NOSTAND, the other rings)
const HALL_AREA = 500;     // square metres
const SOUND = 1;           // metres between the places the ground is read along an edge
const LEVEL = 0.15;        // metres the ground may leave the straight line between two points of an edge
const UP = 0.6;            // metres over the last place that feet may step onto
const DECK_NEAR = 3.5;     // metres a drawn deck may lie from a bridge's straight line and still be its own

function walkable(tags) {
  if (!tags || !HIGHWAYS.has(tags.highway)) return false;
  if (tags.foot === 'no' || tags.foot === 'private') return false;
  if ((tags.access === 'private' || tags.access === 'no') && !['yes', 'designated', 'permissive'].includes(tags.foot)) return false;
  if ((tags.indoor && tags.indoor !== 'no') || tags.footway === 'corridor') return false;
  return !tags.tunnel || tags.tunnel === 'no' || tags.tunnel === 'building_passage';
}

// items by the cells their box touches
function gridOf(size = 32) {
  const cells = new Map(), key = (i, j) => i * 100003 + j;
  return {
    add(x0, z0, x1, z1, item) {
      for (let i = Math.floor(x0 / size); i <= Math.floor(x1 / size); i++) {
        for (let j = Math.floor(z0 / size); j <= Math.floor(z1 / size); j++) {
          const list = cells.get(key(i, j));
          if (list) list.push(item); else cells.set(key(i, j), [item]);
        }
      }
    },
    at: (x, z) => cells.get(key(Math.floor(x / size), Math.floor(z / size))) ?? [],
  };
}
function boxed(grid, ring, pad, item) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]);
    z0 = Math.min(z0, ring[i + 1]); z1 = Math.max(z1, ring[i + 1]);
  }
  grid.add(x0 - pad, z0 - pad, x1 + pad, z1 + pad, item);
}

function toSegment(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}
function toOutline(ring, x, z) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) best = Math.min(best, toSegment(x, z, ring[j], ring[j + 1], ring[i], ring[i + 1]));
  return best;
}
const within = (rings, x, z, d) => rings.some((r) => pointInRing(r, x, z) || toOutline(r, x, z) <= d);

// the drawn road walk a sidewalk's point lies by: { x, z, y, width } on its line, or null. (tx, tz): the way's direction
// there, which the walk must run along; without it (a node) any walk will do.
function snapper(walks) {
  const grid = gridOf(16);
  for (const w of walks) {
    const { x, z, y, n } = w.line, deck = !!(w.flags & WALK_FLAG.DECK);
    for (let i = 0; i + 1 < n; i++) {
      grid.add(Math.min(x[i], x[i + 1]) - SNAP, Math.min(z[i], z[i + 1]) - SNAP, Math.max(x[i], x[i + 1]) + SNAP, Math.max(z[i], z[i + 1]) + SNAP,
        { ax: x[i], az: z[i], ay: y[i], bx: x[i + 1], bz: z[i + 1], by: y[i + 1], width: w.width, deck });
    }
  }
  return (px, pz, deck, tx, tz) => {
    let best = null, d = SNAP;
    for (const g of grid.at(px, pz)) {
      if (g.deck !== deck) continue;
      const dx = g.bx - g.ax, dz = g.bz - g.az, l2 = dx * dx + dz * dz;
      if (!l2) continue;
      const L = Math.sqrt(l2), raw = ((px - g.ax) * dx + (pz - g.az) * dz) / l2, t = Math.max(0, Math.min(1, raw));
      if (Math.abs(raw - t) * L > 0.5) continue; // beside it, not off its end
      if (tx !== undefined && Math.abs(dx * tx + dz * tz) / L < 0.7) continue;
      const x = g.ax + dx * t, z = g.az + dz * t, far = Math.hypot(px - x, pz - z);
      if (far < d) { d = far; best = { x, z, y: g.ay + (g.by - g.ay) * t, width: g.width }; }
    }
    return best;
  };
}

// What the map holds at a point: why nobody walks there, or the flags of a walk there.
function judge({ onRoad, deckAt, buildings, areas, trunks, plain, still, covered }) {
  const houses = gridOf(), ground = gridOf(), posts = gridOf(8);
  buildings.forEach((b, i) => boxed(houses, b.rings[0], 1, i));
  for (const a of areas) if (a.k === 'water' || a.k === 'wood') boxed(ground, a.rings[0], 0, a);
  for (let i = 0; i < trunks.length; i += 2) posts.add(trunks[i] - TRUNK, trunks[i + 1] - TRUNK, trunks[i] + TRUNK, trunks[i + 1] + TRUNK, i);
  const quiet = [...plain, ...still];
  const passable = (gaps, x, z) => gaps.length && ceilingAt(gaps.map((g) => ({ ...g, ceil: 0 })), x, z) !== null;
  return (x, z, link) => {
    if (!covered(x, z)) return 'outside';
    if (plain.some((r) => pointInRing(r, x, z))) return 'plain';
    let flags = link.flags;
    for (const i of houses.at(x, z)) {
      if (!pointInRings(buildings[i].rings, x, z)) continue;
      if (!passable(buildings[i].gaps, x, z)) return { why: 'building', building: i };
      flags |= F.PASSAGE;
    }
    if (!(flags & F.BRIDGE)) {
      for (const a of ground.at(x, z)) if (pointInRings(a.rings, x, z)) return a.k;
    }
    for (const i of posts.at(x, z)) if (Math.hypot(x - trunks[i], z - trunks[i + 1]) < TRUNK) return 'trunk';
    // a bridge with no deck drawn there is walked on whatever lies under it
    if (onRoad(x, z, !!(flags & F.BRIDGE) && deckAt(x, z, Infinity) > -Infinity)) flags |= F.CROSSING;
    if (within(quiet, x, z, NOSTAND)) flags |= F.NOSTAND;
    if (within(plain, x, z, KEEP)) flags |= F.KEEP;
    return flags;
  };
}

// -- a graph of links { a, b, pts: [[x, z, y?]], flags, width } between the keys of `nodes` ---------------------------

const lengthOf = (pts) => pts.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
function atNodes(links) {
  const at = new Map();
  for (const l of links) for (const n of [l.a, l.b]) (at.get(n) ?? at.set(n, []).get(n)).push(l);
  return at;
}
// the links joined end to end through nodes where only two meet, as far as `same` holds: [[link, ...], ...]
function runs(links, same = () => true, at = atNodes(links)) {
  const seen = new Set(), out = [];
  for (const first of links) {
    if (seen.has(first)) continue;
    const run = [first];
    seen.add(first);
    for (let i = 0; i < run.length; i++) {
      for (const n of [run[i].a, run[i].b]) {
        const list = at.get(n);
        if (list.length !== 2) continue;
        for (const l of list) if (!seen.has(l) && same(run[i], l)) { seen.add(l); run.push(l); }
      }
    }
    out.push(run);
  }
  return out;
}
const total = (run) => run.reduce((sum, l) => sum + l.len, 0);

// the pieces that hang together, the longest first
function piecesOf(links) {
  const of = new Map();
  const root = (n) => {
    let r = n;
    while (of.has(r)) r = of.get(r);
    if (r !== n) of.set(n, r);
    return r;
  };
  for (const l of links) { const a = root(l.a), b = root(l.b); if (a !== b) of.set(a, b); }
  const by = new Map();
  for (const l of links) { const r = root(l.a); (by.get(r) ?? by.set(r, []).get(r)).push(l); }
  return [...by.values()].sort((p, q) => total(q) - total(p));
}
// pieces in all, and the share of the walks inside `here` that the largest of them there holds
function shares(links, areas) {
  const pieces = piecesOf(links);
  const out = { pieces: pieces.length };
  for (const [name, here] of Object.entries(areas)) {
    const held = pieces.map((p) => total(p.filter((l) => here(...l.pts[l.pts.length >> 1])))).filter((m) => m > 0);
    out[name] = { pieces: held.length, km: held.reduce((s, m) => s + m, 0) / 1000, largest: Math.max(0, ...held) / held.reduce((s, m) => s + m, 0) };
  }
  return out;
}

// One link of a run's links, in order. `meets` is atNodes of all the links: a ring of them that hangs
// from a junction starts there, so that the junction stays one.
function joined(run, meets) {
  if (run.length === 1) return run[0];
  const at = atNodes(run);
  const ends = [...at.keys()];
  const end = ends.find((n) => at.get(n).length === 1) ?? ends.find((n) => meets.get(n).length !== 2) ?? run[0].a;
  const used = new Set(), pts = [];
  let node = end, width = 0, len = 0;
  for (;;) {
    const l = at.get(node).find((x) => !used.has(x));
    if (!l) break;
    used.add(l);
    const forward = l.a === node, line = forward ? l.pts : l.pts.slice().reverse();
    pts.push(...(pts.length ? line.slice(1) : line));
    node = forward ? l.b : l.a;
    width += l.width * l.len;
    len += l.len;
  }
  return { a: end, b: node, pts, flags: run[0].flags, width: width / len, len };
}

// A line of points [x, z, y] cut into `EDGE` metres at most, with its points `APART` metres at most.
function cutUp(pts) {
  const whole = lengthOf(pts), parts = Math.max(1, Math.ceil(whole / EDGE)), each = whole / parts;
  const out = [[pts[0]]];
  let s = 0;
  const push = (p) => {
    const line = out[out.length - 1], q = line[line.length - 1];
    const n = Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / APART);
    for (let j = 1; j <= n; j++) line.push(q.map((v, k) => v + ((p[k] - v) * j) / n));
  };
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i], d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    while (out.length < parts && s + d >= out.length * each - 1e-9) {
      const t = d ? (out.length * each - s) / d : 0;
      const cut = p.map((v, k) => v + (q[k] - v) * t);
      push(cut);
      out.push([cut]);
    }
    push(q);
    s += d;
  }
  return out.filter((line) => line.length > 1);
}

// The places [s, y] a profile keeps so that it stays within LEVEL of every one of them; the two ends always.
function level(at) {
  const keep = new Set([0, at.length - 1]), todo = [[0, at.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(), [s0, y0] = at[a], [s1, y1] = at[b];
    let far = -1, most = LEVEL;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(at[i][1] - y0 - ((y1 - y0) * (at[i][0] - s0)) / (s1 - s0 || 1));
      if (d > most) { most = d; far = i; }
    }
    if (far >= 0) { keep.add(far); todo.push([a, far], [far, b]); }
  }
  return keep;
}

// walkGraph({ ways, nodes, walks, onRoad, buildings, areas, trunks, heightAt, standAt, deckAt, plain, still, campus, zones }) -> { graph, report }
//   ways, nodes   the map's ways, and Map(id -> { x, z }) in world metres
//   walks         the drawn road walks as decodeRoads gives them, for sidewalks to move onto
//   onRoad        (x, z, deck) whether a point is on a carriageway, on a deck or on the ground
//   buildings     [{ rings, gaps }], gaps the passages through them
//   areas         [{ k, rings }]: water, wood and parking count here
//   trunks        x, z, x, z ... of every tree
//   heightAt      (x, z) the ground
//   standAt       (x, z, y) what feet at y stand on there: the ground, or a drawn road, walk or deck no more than a step up
//   deckAt        (x, z, y) the highest drawn deck there at or under y, else -Infinity
//   plain, still  rings: ground kept plain, and the other rings nobody stands by
//   campus, zones the campus ring and world.config.json's walkers.zones, for the weights
//   covered       (x, z) whether the point is in the baked area
//   graph         walk.graph.json's object; report: what was cut and kept, for the build log
export function walkGraph({ ways, nodes, walks, onRoad, buildings, areas, trunks, heightAt, standAt = heightAt, deckAt = () => -Infinity, plain, still, campus, zones, covered = () => true }) {
  const chosen = ways.filter((w) => walkable(w.tags)).sort((a, b) => a.id - b.id);
  const snap = snapper(walks), at = judge({ onRoad, deckAt, buildings, areas, trunks, plain, still, covered });
  const isBridge = (t) => !!t.bridge && t.bridge !== 'no';

  // the nodes, those of a sidewalk on its drawn walk
  const places = new Map(); // key -> [x, z, y or NaN]
  const sidewalks = chosen.filter((w) => w.tags.footway === 'sidewalk');
  for (const list of [sidewalks, chosen]) {
    for (const w of list) {
      for (const id of w.nodes) {
        const n = nodes.get(id);
        if (!n || places.has(id)) continue;
        const on = list === sidewalks ? snap(n.x, n.z, isBridge(w.tags)) : null;
        places.set(id, on ? [on.x, on.z, on.y] : [n.x, n.z, NaN]);
      }
    }
  }

  // every stretch between two nodes of a way, judged along its length and cut where the answer changes
  let links = [];
  const cut = { outside: 0, plain: 0, building: 0, water: 0, wood: 0, trunk: 0 };
  const doors = new Map(); // key -> the building a way was cut at
  let made = 0;
  for (const w of chosen) {
    const tags = w.tags;
    const flags = (tags.highway === 'steps' ? F.STEPS : 0) | (isBridge(tags) ? F.BRIDGE : 0) | (tags.tunnel === 'building_passage' ? F.PASSAGE : 0);
    const tagged = metres(tags.width), own = tagged > 0 ? tagged : tags.footway === 'crossing' ? 3 : tags.highway === 'pedestrian' ? 2 : pathKind({ ...tags, area: undefined })?.w ?? 2;
    for (let i = 0; i + 1 < w.nodes.length; i++) {
      const a = w.nodes[i], b = w.nodes[i + 1], p = places.get(a), q = places.get(b);
      if (!p || !q || a === b) continue;
      let line = [p], width = own;
      if (tags.footway === 'sidewalk') {
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.ceil(d / 2), tx = (q[0] - p[0]) / d, tz = (q[1] - p[1]) / d;
        let moved = 0, wide = 0;
        for (let j = 1; j < n; j++) {
          const x = p[0] + ((q[0] - p[0]) * j) / n, z = p[1] + ((q[1] - p[1]) * j) / n;
          const on = snap(x, z, !!(flags & F.BRIDGE), tx, tz);
          if (on) { moved++; wide += on.width; }
          line.push(on ? [on.x, on.z, on.y] : [x, z, NaN]);
        }
        if (moved * 2 >= n - 1 && moved) width = wide / moved;
      }
      line.push(q);
      // simplified in plan; the points that stay keep their heights
      const kept = simplifyDP(line.flatMap((v) => [v[0], v[1]]), 0.15, false);
      let from = 0;
      line = Array.from({ length: kept.length / 2 }, (_, k) => {
        while (line[from][0] !== kept[2 * k] || line[from][1] !== kept[2 * k + 1]) from++;
        return line[from];
      });
      split(a, b, line, flags, width);
    }
  }

  function split(a, b, line, flags, width) {
    const s = [0];
    for (let i = 1; i < line.length; i++) s.push(s[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
    const L = s[s.length - 1];
    if (L < 1e-3) return;
    const point = (d) => {
      let i = 0;
      while (i + 2 < s.length && s[i + 1] < d) i++;
      const t = s[i + 1] > s[i] ? (d - s[i]) / (s[i + 1] - s[i]) : 0, p = line[i], q = line[i + 1];
      return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
    };
    const answer = (d) => { const [x, z] = point(d); return at(x, z, { flags }); };
    const key = (v) => (typeof v === 'object' ? v.why : v);
    const marks = [{ d: 0, v: answer(0) }];
    let last = marks[0].v, before = 0;
    const n = Math.ceil(L / SAMPLE);
    for (let j = 1; j <= n; j++) {
      const d = (L * j) / n, v = answer(d);
      if (key(v) !== key(last)) {
        let lo = before, hi = d;
        for (let k = 0; k < 8; k++) { const mid = (lo + hi) / 2; if (key(answer(mid)) === key(last)) lo = mid; else hi = mid; }
        marks.push({ d: hi, v });
        last = v;
      }
      before = d;
    }
    const ends = marks.map((m, i) => ({ d: m.d, key: i ? `x${made++}` : a }));
    ends.push({ d: L, key: b });
    marks.forEach((m, i) => {
      let from = ends[i].d, to = ends[i + 1].d;
      if (typeof m.v !== 'number') { cut[key(m.v)] += to - from; return; }
      // short of a wall
      const wall = (j) => (typeof marks[j]?.v === 'object' ? marks[j].v.building : undefined);
      if (wall(i - 1) !== undefined) { from += SHORT_OF_WALL; doors.set(ends[i].key, wall(i - 1)); }
      if (wall(i + 1) !== undefined) { to -= SHORT_OF_WALL; doors.set(ends[i + 1].key, wall(i + 1)); }
      if (to - from < 0.02) return;
      const pts = [point(from), ...line.filter((_, k) => s[k] > from + 0.01 && s[k] < to - 0.01), point(to)];
      links.push({ a: ends[i].key, b: ends[i + 1].key, pts, flags: m.v, width, len: to - from });
    });
  }

  const inCampus = (x, z) => pointInRing(campus, x, z);
  const { at: centre, r } = zones.downtown;
  const inTown = (x, z) => Math.hypot(x - centre[0], z - centre[1]) <= r;
  const zoned = { campus: inCampus, downtown: inTown };

  // crossings: no grazes of the kerb and no gaps of a seam; then what is too long for one goes
  const crossing = (l, m) => (l.flags & F.CROSSING) === (m.flags & F.CROSSING);
  for (const run of runs(links, crossing)) if (run[0].flags & F.CROSSING && total(run) < GRAZE) for (const l of run) l.flags &= ~F.CROSSING;
  const on = atNodes(links);
  for (const run of runs(links, crossing, on)) {
    if (run[0].flags & F.CROSSING || total(run) >= 0.5) continue;
    const between = run.flatMap((l) => [l.a, l.b]).filter((n) => on.get(n).some((m) => m.flags & F.CROSSING));
    if (new Set(between).size > 1) for (const l of run) l.flags |= F.CROSSING;
  }
  const whole = shares(links, zoned);
  const long = runs(links, crossing).filter((run) => run[0].flags & F.CROSSING && total(run) > LONGEST);
  const road = { count: long.length, m: long.reduce((sum, run) => sum + total(run), 0), before: whole };
  let gone = new Set(long.flat());
  links = links.filter((l) => !gone.has(l));
  road.after = shares(links, zoned);

  // dead ends: a crossing that stops in the road, a short spur to nowhere
  const houses = gridOf();
  buildings.forEach((b, i) => boxed(houses, b.rings[0], 1, i));
  const doorAt = (key, pts, end) => {
    if (doors.has(key)) return doors.get(key);
    const [x, z] = pts[end ? pts.length - 1 : 0];
    return houses.at(x, z).find((i) => toOutline(buildings[i].rings[0], x, z) <= 0.5);
  };
  for (;;) {
    const meets = atNodes(links);
    const loose = (n) => meets.get(n).length === 1;
    gone = new Set();
    for (const run of runs(links, crossing, meets)) {
      if (run[0].flags & F.CROSSING && run.some((l) => loose(l.a) || loose(l.b))) for (const l of run) gone.add(l);
    }
    if (!gone.size) {
      for (const run of runs(links, undefined, meets)) {
        if (total(run) >= SPUR) continue;
        const ends = run.flatMap((l) => [[l, l.a, 0], [l, l.b, 1]]).filter(([, n]) => loose(n));
        if (ends.length && !ends.some(([l, n, end]) => doorAt(n, l.pts, end) !== undefined)) for (const l of run) gone.add(l);
      }
    }
    if (!gone.size) break;
    links = links.filter((l) => !gone.has(l));
  }
  links = piecesOf(links).filter((p) => total(p) >= PIECE).flat();

  // one link between two places where something changes
  const before = atNodes(links);
  links = runs(links, (l, m) => l.flags === m.flags && (Math.abs(l.width - m.width) < 0.3 || Math.min(l.len, m.len) < STUB), before)
    .map((run) => joined(run, before));

  // heights: the walk a point was moved onto, else what is stood on there; a bridge is on its deck
  const meets = atNodes(links);
  const height = new Map(), place = new Map();
  for (const l of links) {
    for (const [n, p] of [[l.a, l.pts[0]], [l.b, l.pts[l.pts.length - 1]]]) {
      if (!height.has(n) || !Number.isNaN(p[2])) height.set(n, Number.isNaN(p[2]) ? standAt(p[0], p[1], heightAt(p[0], p[1])) : p[2]);
      place.set(n, p);
    }
  }
  const spans = links.filter((l) => l.flags & F.BRIDGE);
  const onSpans = [...new Set(spans.flatMap((l) => [l.a, l.b]))];
  const free = onSpans.filter((n) => meets.get(n).length > 1 && meets.get(n).every((l) => l.flags & F.BRIDGE));
  for (let k = 0; k < 500; k++) {
    for (const n of free) {
      let sum = 0, weight = 0;
      for (const l of meets.get(n)) { sum += height.get(l.a === n ? l.b : l.a) / l.len; weight += 1 / l.len; }
      height.set(n, sum / weight);
    }
  }
  // where a bridge is at (x, z), if a straight run would have it at y: on the deck drawn there, else down on what is
  // drawn that feet at `from` reach, since nothing holds a walker up
  const onBridge = (x, z, y, from = heightAt(x, z)) => {
    const deck = deckAt(x, z, y + DECK_NEAR);
    return deck >= y - DECK_NEAR ? deck : standAt(x, z, from);
  };
  for (const n of onSpans) { const [x, z] = place.get(n); height.set(n, onBridge(x, z, height.get(n))); }

  // the drawn walk a sidewalk runs on has its height there
  const onWalk = (x, z) => {
    const on = snap(x, z, false);
    return on && Math.hypot(on.x - x, on.z - z) < 0.5 ? on.y : undefined;
  };

  // the points of a link with their heights: the ground is read every SOUND metres, and a point is added wherever a
  // straight line between the others would leave it
  const profile = (l) => {
    const h0 = height.get(l.a), h1 = height.get(l.b), bridge = !!(l.flags & F.BRIDGE);
    const read = [], fixed = [0];
    let s = 0, y = h0;
    l.pts.forEach((q, i) => {
      if (!i) { read.push([0, h0, q[0], q[1]]); return; }
      const p = l.pts[i - 1], d = Math.hypot(q[0] - p[0], q[1] - p[1]), m = Math.max(1, Math.ceil(d / SOUND));
      for (let j = 1; j <= m; j++) {
        const x = p[0] + ((q[0] - p[0]) * j) / m, z = p[1] + ((q[1] - p[1]) * j) / m, at = s + (d * j) / m;
        if (i === l.pts.length - 1 && j === m) y = h1;
        else if (bridge) y = onBridge(x, z, h0 + ((h1 - h0) * at) / l.len, y);
        else if (j === m && !Number.isNaN(q[2])) y = q[2];
        else y = (!Number.isNaN(p[2]) && !Number.isNaN(q[2]) ? onWalk(x, z) : undefined) ?? standAt(x, z, y);
        read.push([at, y, x, z]);
      }
      s += d;
      fixed.push(read.length - 1);
    });
    // between the points the line had, only those the ground asks for
    const keep = new Set(fixed);
    for (let i = 1; i < fixed.length; i++) for (const k of level(read.slice(fixed[i - 1], fixed[i] + 1))) keep.add(fixed[i - 1] + k);
    return [...keep].sort((a, b) => a - b).map((k) => [read[k][2], read[k][3], read[k][1]]);
  };

  const car = gridOf();
  for (const a of areas) if (a.k === 'parking') boxed(car, a.rings[0], 0, a);
  const nearCampus = (x, z) => toOutline(campus, x, z) <= zones.near.within || Math.hypot(x - centre[0], z - centre[1]) <= r + zones.near.within;
  const weightAt = (x, z) => {
    if (car.at(x, z).some((a) => pointInRings(a.rings, x, z))) return zones.parking;
    if (inCampus(x, z)) return zones.campus;
    if (inTown(x, z)) return zones.downtown.weight;
    return nearCampus(x, z) ? zones.near.weight : zones.rest;
  };
  const hall = (i) => Math.abs(ringArea(buildings[i].rings[0])) > HALL_AREA && inCampus(...ringCentroid(buildings[i].rings[0]));

  const n = [], e = [], p = [], placed = new Map();
  const units = ([x, z, y]) => [Math.round(x * 10), Math.round(z * 10), Math.round(y * 100)];
  const node = (key, pt) => {
    if (!placed.has(key)) { placed.set(key, placed.size); n.push(...units(pt)); }
    return placed.get(key);
  };
  const report = { doors: 0, halls: 0 };
  for (const l of links) {
    const parts = cutUp(profile(l));
    parts.forEach((part, k) => {
      let flags = l.flags;
      const keys = [k ? `${l.a}>${l.b}#${e.length}` : l.a, k === parts.length - 1 ? l.b : `${l.a}>${l.b}#${e.length + 7}`];
      for (const [end, bit] of [[0, F.DOOR_A], [1, F.DOOR_B]]) {
        if ((end ? k < parts.length - 1 : k > 0) || meets.get(keys[end]).length !== 1) continue;
        const building = doorAt(keys[end], l.pts, end);
        if (building === undefined) continue;
        flags |= bit;
        report.doors++;
        if (!(flags & F.NOSTAND) && hall(building)) { flags |= F.HALL; report.halls++; }
      }
      // the middle of the part stands for it
      const mid = part[part.length >> 1], before = part[(part.length >> 1) - 1];
      const weight = weightAt((mid[0] + before[0]) / 2, (mid[1] + before[1]) / 2);
      const between = part.slice(1, -1);
      e.push(node(keys[0], part[0]), node(keys[1], part[part.length - 1]), Math.round(l.width * 10), flags, Math.round(weight * 100), p.length / 3, between.length);
      for (const v of between) p.push(...units(v));
    });
  }

  const graph = { v: 1, n, e, p };
  Object.assign(report, {
    ways: chosen.length, nodes: n.length / 3, edges: e.length / 7, km: total(links) / 1000, cut, road,
    crossings: runs(links, crossing).filter((run) => run[0].flags & F.CROSSING).length,
    ...shares(links, zoned),
  });
  return { graph, report };
}

// -- from the baked tiles --------------------------------------------------------------------------------------------

// What walkGraph needs of the baked tiles in `data`.
export function walkInputs(data = DATA) {
  const manifest = JSON.parse(readFileSync(`${data}manifest.json`, 'utf8'));
  const loaded = [];
  const { tileSize: size, nearStep } = config, side = size / nearStep + 1;
  const tiles = new Map(), buildings = [], areas = [], trunks = [], walks = [];
  const ground = { edges: [], polys: [], walks: [] }, decks = { edges: [], polys: [], walks: [] };
  for (const key of Object.keys(manifest.tiles)) {
    const [tx, tz] = key.split('_').map(Number), ox = tx * size, oz = tz * size;
    const tile = JSON.parse(readFileSync(`${data}t/${key}.json`, 'utf8'));
    const h = readFileSync(`${data}t/${key}.h.bin`);
    tiles.set(key, new Int16Array(h.buffer.slice(h.byteOffset, h.byteOffset + h.length)));
    loaded.push({ key, tx, tz, json: tile });
    buildings.push(...decodeBuildings(tile, tx, tz));
    for (const a of tile.a) areas.push({ k: a.k, rings: a.r.map((ring) => ring.map((v, i) => v / 10 + (i % 2 ? oz : ox))) });
    for (let i = 0; i < tile.t.length; i += 4) trunks.push(ox + tile.t[i] / 10, oz + tile.t[i + 1] / 10);
    if (!tile.r) continue;
    const roads = decodeRoads(tile.r, tx, tz);
    for (const edge of roads.edges) (edge.flags & FLAG.BRIDGE ? decks : ground).edges.push({ ...edge, skirt: [] });
    // a landing at a crosswalk is walked on, not driven on
    for (const poly of roads.polys) if (!poly.walk) (poly.deck ? decks : ground).polys.push({ ...poly, skirt: [] });
    walks.push(...roads.walks);
  }
  const surface = roadSurface(ground), deck = roadSurface(decks);
  // what is stood on: the roads and decks with their walks
  const drawn = roadSurface({ edges: [...ground.edges, ...decks.edges], polys: [...ground.polys, ...decks.polys], walks: walks.map((w) => ({ ...w, skirt: [] })) });
  const bridges = roadSurface({ ...decks, walks: walks.filter((w) => w.flags & WALK_FLAG.DECK).map((w) => ({ ...w, skirt: [] })) });
  const heightAt = (x, z) => {
    const h = tiles.get(keyAt(x, z));
    return h ? latticeHeight(h, side, nearStep, x - Math.floor(x / size) * size, z - Math.floor(z / size) * size) : 0;
  };
  const keyAt = (x, z) => tileKey(Math.floor(x / size), Math.floor(z / size));
  // the terraces and steps of the hand-built landmarks are stood on too
  const landmarks = landmarksLayer({ heightAt }), surfaces = new Map();
  for (const t of loaded) {
    t.records = decodeBuildings(t.json, t.tx, t.tz, heightAt);
    t.walls = buildTileWalls(t.records, t.json, t.tx, t.tz);
    landmarks.prepare(t);
    if (t.surfaces.length) surfaces.set(t.key, t.surfaces);
  }
  const terraces = (x, z) => {
    const out = [], tx = Math.floor(x / size), tz = Math.floor(z / size);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) out.push(...(surfaces.get(tileKey(tx + a, tz + b)) ?? []));
    return out;
  };
  return {
    walks, buildings, areas, trunks,
    onRoad: (x, z, onDeck) => (onDeck ? deck : surface).heightAt(x, z) > -Infinity,
    covered: (x, z) => tiles.has(keyAt(x, z)),
    heightAt,
    standAt: (x, z, y) => Math.max(groundAt(x, z, y + UP - MOVE.STEP_UP, heightAt, terraces(x, z)), drawn.heightAt(x, z, y + UP)),
    deckAt: (x, z, y) => bridges.heightAt(x, z, y),
  };
}

// Makes public/data/walk.graph.json from the raw map and the baked tiles.
export function walksStage({ still = config.noDrive ?? [] } = {}) {
  const { toWorld } = makeProjector(config);
  const { nodes, ways } = indexElements(loadOsm().elements, toWorld);
  const { graph, report } = walkGraph({
    ...walkInputs(), ways: [...ways.values()], nodes: new Map([...nodes].map(([id, v]) => [id, { x: v.p[0], z: v.p[1] }])),
    plain: config.plainGround ?? [], still, campus: config.campus, zones: config.walkers.zones,
  });
  const text = JSON.stringify(graph);
  writeFileSync(`${DATA}walk.graph.json`, text);
  // the lights of the signal crossings are timed by the walks over them
  if (existsSync(`${DATA}traffic.json`)) {
    const read = (name) => JSON.parse(readFileSync(`${DATA}${name}`, 'utf8'));
    const traffic = read('traffic.json'), roads = read('roads.graph.json');
    writeFileSync(`${DATA}traffic.json`, JSON.stringify(signalWalks(traffic, roads, decodeWalk(graph), lanesOf(roads, traffic, pathToFileURL(DATA)))));
  }
  console.log(`walks: walk.graph.json ${text.length} bytes; ${JSON.stringify(report, (k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v))}`);
  return report;
}
