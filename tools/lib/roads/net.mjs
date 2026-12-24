// net.mjs: the map's ways as a road network: which ways are driven, their widths, lanes and curves. Bake only.
import { CLASSES, CONTROL, FLAG, makeLine, project, sample } from '../../../src/shared/road.js';
import { pointInRings } from '../../../src/shared/poly.js';
import { metres } from '../classify.mjs';

const DRIVEN = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service']);
const PATHS = new Set(['footway', 'path', 'cycleway', 'pedestrian', 'steps', 'track']);
const SERVICE_KIND = { alley: 'alley', parking_aisle: 'aisle', driveway: 'driveway', 'drive-through': 'driveway' };
// metres: a lane of each class, and what is paved beyond the lanes on each side
const LANE = { motorway: 3.6, trunk: 3.5, primary: 3.5, secondary: 3.4, tertiary: 3.3, unclassified: 3.1, residential: 3, living_street: 3, service: 3 };
const EDGE = { motorway: 2.1, trunk: 1, primary: 0.3, secondary: 0.3, tertiary: 0.5, unclassified: 0.2, residential: 0.6 };
const SPEED = { motorway: 65, trunk: 55, primary: 35, secondary: 25, tertiary: 25, unclassified: 25, residential: 25, living_street: 15, service: 15, alley: 15, aisle: 10, driveway: 15 };
const LINK_SPEED = 35; // mph
// which road carries on through a junction; a link ranks half a step under its class
const RANK = { motorway: 9, trunk: 8, primary: 7, secondary: 6, tertiary: 5, unclassified: 4, residential: 4, living_street: 4, service: 2, alley: 1.5, aisle: 1, driveway: 1 };
const LINED_RANK = 5; // this class and above have lines unless the map says no
const STREET = 4;     // the rank from which a road is a street
const THROUGH_ANGLE = 145; // degrees between two arms that carry on as one road

const STEP = 2, MAX_STEP = 2.5; // metres between the points of a line
const LONG = 12, LEAD = 6;      // a segment longer than LONG gets a point LEAD from each end, so a straight stays straight
const SHARP = Math.PI / 4, HAIRPIN = 2.8; // radians: corners between these become arcs
const EASE_SPARE = 0.3, EASE_MOST = 2, EASE_PASSES = 60; // m, m and rounds: a bend is eased to the half width and a little
const TAPER = 10;               // where two widths meet, each reaches the mean over this (the lines ease over as much)
const CONTROL_REACH = 25;       // metres: how far down an arm a stop line or signal belongs to the junction
const PARK_WIDTH = 2.2, PARK_TAPER = 3, PARK_CLEAR = 8;
const BESIDE_GAP = 2, BESIDE_RUN = 10, BESIDE_DEPTH = 6.5; // a strip of parking that belongs to the street
// a bay: sampled every BAY_STEP, worth joining from BAY_PIECE on one edge and BESIDE_RUN in all; an area mostly under the
// widened road (BAY_COVER) is the road from then on
const BAY_STEP = 0.5, BAY_PIECE = 5, BAY_MIN = 1, BAY_COVER = 0.75;
const LOT_STEP = 0.5, LOT_MIN = 2, LOT_STREET_MIN = 10; // a street gets no short notch where an outline is loose
const SERVICE = ['service', 'alley', 'aisle', 'driveway'];
// buildings: a way less than CLIP deep in one only clips it, and is moved or narrowed by at most GIVE
const CLIP = 1.5, GIVE = 1.5, NARROWEST = 1;
const TURNING = 9; // metres: the radius of the disc at a turning circle
// the control a tagged node on the way gives by itself
const ON_THE_WAY = { crossing: CONTROL.NONE, stop: CONTROL.STOP, give_way: CONTROL.GIVE_WAY, traffic_signals: CONTROL.SIGNAL };
const OVERRIDE_KEYS = new Set(['width', 'lanes', 'lines', 'surface', 'lift', 'dipBelow', 'atGrade', 'walk', 'source']);

// tools/roads.json is edited by hand: a wrong key or an entry nobody can check stops the bake.
export function checkOverrides(overrides) {
  if (overrides?.v !== 1 || typeof overrides.ways !== 'object') throw new Error('tools/roads.json: unknown version (expected { "v": 1, "ways": {} })');
  for (const [key, entry] of Object.entries(overrides.ways)) {
    if (!/^w\d+$/.test(key)) throw new Error(`tools/roads.json: "${key}" is not a way id like w123`);
    for (const k of Object.keys(entry)) if (!OVERRIDE_KEYS.has(k)) throw new Error(`tools/roads.json: ${key} has an unknown key "${k}"`);
    if (typeof entry.source !== 'string' || !entry.source.trim()) throw new Error(`tools/roads.json: ${key} has no source`);
  }
  return overrides;
}

// -- tags -----------------------------------------------------------------------------------

const count = (v) => { const n = Math.round(parseFloat(v)); return n > 0 ? n : 0; };
const yes = (v) => v !== undefined && v !== 'no';
const parks = (v) => v === 'lane' || v === 'street_side';
// loose stone and earth are one surface
const surfaceFlag = (s = '') => (/^concrete/.test(s) ? FLAG.CONCRETE : /brick|paving_stones/.test(s) ? FLAG.BRICK : /^(unpaved|gravel|fine_gravel|compacted|dirt|ground|grass)$/.test(s) ? FLAG.GRAVEL : 0);

function speedOf(tag, cls, link) {
  const v = parseFloat(tag);
  if (v > 0) return Math.round(/mph/.test(tag) ? v : v * 0.621371); // the map means km/h unless it says mph
  return link ? LINK_SPEED : SPEED[cls];
}

// What a way's tags and its override say, seen along the direction of travel; null when it is not driven.
function specOf(tags, override = {}) {
  const hw = tags.highway ?? '';
  const link = hw.endsWith('_link'), type = hw.replace(/_link$/, '');
  if (!DRIVEN.has(type) || tags.area === 'yes') return null;
  if (yes(tags.tunnel) && tags.tunnel !== 'building_passage') return null;
  const cls = type === 'service' ? SERVICE_KIND[tags.service] ?? 'service' : type;
  const ring = tags.junction === 'roundabout';
  const against = tags.oneway === '-1' || tags.oneway === 'reverse';
  const oneway = against || ring || ['yes', 'true', '1'].includes(tags.oneway) || (type === 'motorway' && tags.oneway !== 'no');
  const narrow = cls === 'driveway' || cls === 'alley';

  const tagged = count(override.lanes) || count(tags.lanes);
  const n = tagged || (narrow ? 1 : type === 'motorway' ? (link ? 1 : 2) : link || ring || (oneway && type !== 'primary') ? 1 : 2);
  let forward = n, back = 0;
  if (!oneway) {
    const f = override.lanes ? 0 : count(tags['lanes:forward']), b = override.lanes ? 0 : count(tags['lanes:backward']);
    back = b || (f ? Math.max(n - f, 0) : Math.floor(n / 2));
    forward = f || Math.max(n - back, 0);
  }

  let width = n * (link && n === 1 ? 4.8 : LANE[type]) + 2 * (link || type === 'service' ? 0 : EDGE[type] ?? 0);
  if (ring && n === 1) width = 5.5;
  if (oneway && n === 1 && !link && !ring && !narrow) width = Math.max(width, type === 'service' ? 4 : 4.8);
  const measured = metres(tags.width), real = measured >= 2.4 && measured <= 30;
  if (real) width = measured;
  else if (narrow) width = n > 1 ? 6 : cls === 'alley' ? 3.6 : 3;
  width = Math.max(override.width ?? width, 3);

  const lines = override.lines !== undefined ? override.lines !== false && override.lines !== 'no'
    : tags.lane_markings === 'yes' || (tags.lane_markings !== 'no' && RANK[type] >= LINED_RANK);
  const side = (name) => parks(tags[`parking:${name}`] ?? tags['parking:both']);
  const right = side('right'), left = side('left');
  const turn = oneway
    ? [tags['turn:lanes'] ?? tags[against ? 'turn:lanes:backward' : 'turn:lanes:forward'] ?? '', '']
    : [tags['turn:lanes:forward'] ?? '', tags['turn:lanes:backward'] ?? ''];
  const bridge = yes(tags.bridge);
  return {
    cls, link, ring, oneway, against, lanes: [forward, back], nom: width / 2, speed: speedOf(tags.maxspeed, cls, link),
    layer: parseInt(tags.layer, 10) || (bridge ? 1 : 0), name: tags.name ?? '', bridge, passage: tags.tunnel === 'building_passage',
    surface: surfaceFlag(override.surface ?? tags.surface), lines, turn,
    // a way against its traffic is turned round, and its sides change places with it
    right: against ? left : right, left: against ? right : left,
  };
}

// -- chains ---------------------------------------------------------------------------------

// The same stretch of way, walked the other way. Only two-way pieces are ever turned.
const turned = (part) => ({
  ...part, ids: part.ids.slice().reverse(),
  spec: { ...part.spec, lanes: part.spec.oneway ? part.spec.lanes : [part.spec.lanes[1], part.spec.lanes[0]], turn: part.spec.oneway ? part.spec.turn : [part.spec.turn[1], part.spec.turn[0]], right: part.spec.left, left: part.spec.right },
});

// Pieces that agree on all of this are one edge; parking and turn lanes may change along it.
const likeness = ({ spec: s, own }) => [s.cls, s.link, s.ring, s.oneway, s.lanes, s.nom, s.bridge, s.passage, s.layer, s.name, s.surface, s.lines, s.speed, own].join('|');

// Cuts the ways where three or more meet and joins the pieces of two that carry on alike. Each chain is a list of
// pieces in order.
function chainsOf(list) {
  const degree = new Map();
  for (const w of list) w.ids.forEach((id, i) => degree.set(id, (degree.get(id) ?? 0) + (i === 0 || i === w.ids.length - 1 ? 1 : 2)));
  const pieces = [];
  for (const w of list) {
    let from = 0;
    for (let i = 1; i < w.ids.length; i++) {
      if (i < w.ids.length - 1 && degree.get(w.ids[i]) < 3) continue;
      pieces.push({ ...w, ids: w.ids.slice(from, i + 1) });
      from = i;
    }
  }
  const ends = new Map();
  for (const p of pieces) {
    for (const [end, id] of [p.ids[0], p.ids[p.ids.length - 1]].entries()) {
      if (!ends.has(id)) ends.set(id, []);
      ends.get(id).push({ p, end });
    }
  }
  const used = new Set();
  // the piece that carries on beyond the given end of a chain, turned to run the same way
  const next = (part, end) => {
    const id = end ? part.ids[part.ids.length - 1] : part.ids[0];
    if (degree.get(id) !== 2) return null;
    const other = ends.get(id).find((o) => !used.has(o.p));
    if (!other) return null;
    const flip = other.end === end; // it starts where this one starts, or ends where it ends
    if (flip && part.spec.oneway) return null;
    const found = flip ? turned(other.p) : other.p;
    if (likeness(found) !== likeness(part)) return null;
    used.add(other.p);
    return found;
  };
  const chains = [];
  for (const p of pieces) {
    if (used.has(p)) continue;
    used.add(p);
    const chain = [p];
    for (let q = next(p, 1); q; q = next(q, 1)) chain.push(q);
    for (let q = next(p, 0); q; q = next(q, 0)) chain.unshift(q);
    chains.push(chain);
  }
  return chains;
}

// -- outlines -------------------------------------------------------------------------------

// Outlines by the 32 m squares their boxes touch.
function outlineGrid(items, cell = 32) {
  const cells = new Map();
  const range = (x0, z0, x1, z1, visit) => {
    for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) for (let j = Math.floor(z0 / cell); j <= Math.floor(z1 / cell); j++) visit(`${i},${j}`);
  };
  for (const item of items) {
    const ring = item.rings[0];
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); z0 = Math.min(z0, ring[i + 1]); z1 = Math.max(z1, ring[i + 1]);
    }
    range(x0, z0, x1, z1, (k) => { if (!cells.has(k)) cells.set(k, []); cells.get(k).push(item); });
  }
  return {
    near(x0, z0, x1, z1) {
      const out = new Set();
      range(x0, z0, x1, z1, (k) => { for (const item of cells.get(k) ?? []) out.add(item); });
      return out;
    },
    at(x, z) {
      return (cells.get(`${Math.floor(x / cell)},${Math.floor(z / cell)}`) ?? []).find((item) => pointInRings(item.rings, x, z));
    },
  };
}

// Where the segment a-b crosses the rings, as fractions of it, in order.
function cuts(rings, ax, az, bx, bz) {
  const out = [], rx = bx - ax, rz = bz - az;
  for (const f of rings) {
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
      const sx = f[i] - f[j], sz = f[i + 1] - f[j + 1], den = rx * sz - rz * sx;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((f[j] - ax) * sz - (f[j + 1] - az) * sx) / den, u = ((f[j] - ax) * rz - (f[j + 1] - az) * rx) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u < 1) out.push(t);
    }
  }
  return out.sort((a, b) => a - b);
}

// metres from a point to the nearest wall of a building
function toWalls(rings, x, z) {
  let best = Infinity, px = x, pz = z;
  for (const f of rings) {
    for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
      const dx = f[i] - f[j], dz = f[i + 1] - f[j + 1], L2 = dx * dx + dz * dz;
      const t = L2 > 0 ? Math.min(1, Math.max(0, ((x - f[j]) * dx + (z - f[j + 1]) * dz) / L2)) : 0;
      const d = Math.hypot(x - f[j] - dx * t, z - f[j + 1] - dz * t);
      if (d < best) { best = d; px = f[j] + dx * t; pz = f[j + 1] + dz * t; }
    }
  }
  return { d: best, x: px, z: pz };
}

// The service ways that run into buildings. A run inside that comes out again is a way through, and the building gets an
// opening; one that does not, or that is in a parking structure, is left out, and the way ends at the wall.
// -> { list: the pieces that are roads, openings: [{ way, pts: [x0, z0, x1, z1], w, only }], opened: Set(building id) }
function intoBuildings(list, map, walls) {
  const inner = []; // the runs of each way that lie in a building
  const split = list.map((w) => {
    const s = w.spec;
    if (s.passage || s.bridge || !SERVICE.includes(s.cls)) return null;
    // the way's points, its nodes and every crossing of a wall
    const pts = [];
    for (let i = 0; i < w.ids.length; i++) {
      const p = map.get(w.ids[i]);
      pts.push({ id: w.ids[i], x: p.x, z: p.z });
      if (i + 1 === w.ids.length) break;
      const q = map.get(w.ids[i + 1]);
      const at = [];
      for (const b of walls.near(Math.min(p.x, q.x), Math.min(p.z, q.z), Math.max(p.x, q.x), Math.max(p.z, q.z))) at.push(...cuts(b.rings, p.x, p.z, q.x, q.z));
      for (const t of at.sort((u, v) => u - v)) if (t > 1e-6 && t < 1 - 1e-6) pts.push({ id: null, x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t });
    }
    const where = pts.slice(1).map((q, i) => walls.at((pts[i].x + q.x) / 2, (pts[i].z + q.z) / 2) ?? null);
    where.forEach((b, i) => {
      if (!b) return;
      const a = pts[i], c = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(c.x - a.x, c.z - a.z)));
      let deep = 0;
      for (let k = 0; k <= n; k++) deep = Math.max(deep, toWalls(b.rings, a.x + ((c.x - a.x) * k) / n, a.z + ((c.z - a.z) * k) / n).d);
      // a node on a wall is a way out, not a place where two runs inside meet
      inner.push({ w, i, b, deep, ends: [a, c].map((v) => (v.id !== null && toWalls(b.rings, v.x, v.z).d > 0.05 ? v.id : null)) });
    });
    return { pts, where };
  });

  // runs that meet at a node inside are one; its exits are the ends that stay on or outside the walls
  const root = inner.map((_, i) => i);
  const find = (i) => (root[i] === i ? i : (root[i] = find(root[i])));
  const seen = new Map();
  inner.forEach((r, n) => r.ends.forEach((id) => {
    if (id === null) return;
    if (seen.has(id)) root[find(n)] = find(seen.get(id)); else seen.set(id, n);
  }));
  const groups = new Map();
  inner.forEach((r, n) => { const k = find(n); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
  const openings = [], opened = new Set(), cut = new Map(); // way piece -> the runs that are no road
  for (const runs of groups.values()) {
    if (Math.max(...runs.map((r) => r.deep)) < CLIP) continue; // a corner: the road keeps clear of it below
    // an end inside that is the end of the map's way goes no further
    const exits = runs.flatMap((r) => r.ends).filter((id) => id === null).length;
    if (exits >= 2 && !runs.some((r) => r.b.parking)) {
      for (const w of new Set(runs.map((r) => r.w))) {
        // one for each straight piece of the way, a metre longer at both ends: an opening is straight, a way may bend
        const only = new Set(runs.map((r) => r.b.id));
        for (let i = 1; i < w.ids.length; i++) {
          const a = map.get(w.ids[i - 1]), c = map.get(w.ids[i]), L = Math.hypot(c.x - a.x, c.z - a.z) || 1;
          const ux = (c.x - a.x) / L, uz = (c.z - a.z) / L;
          openings.push({ way: w.way, pts: [a.x - ux, a.z - uz, c.x + ux, c.z + uz], w: 2 * w.spec.nom, only });
        }
      }
      for (const r of runs) opened.add(r.b.id);
    } else {
      for (const r of runs) { if (!cut.has(r.w)) cut.set(r.w, new Set()); cut.get(r.w).add(r.i); }
    }
  }

  let made = 0;
  const out = [];
  list.forEach((w, n) => {
    const gone = cut.get(w);
    if (!gone) { out.push(w); return; }
    const { pts } = split[n];
    let run = [];
    // an end on a wall is a node of its own
    const flush = () => {
      if (run.length > 1) {
        const ids = run.map((p) => {
          if (p.id !== null) return p.id;
          const id = -(++made);
          map.set(id, { x: p.x, z: p.z });
          return id;
        });
        out.push({ ...w, ids });
      }
      run = [];
    };
    for (let i = 0; i + 1 < pts.length; i++) {
      if (gone.has(i)) { flush(); continue; }
      if (!run.length) run.push(pts[i]);
      run.push(pts[i + 1]);
    }
    flush();
  });
  return { list: out, openings, opened };
}

// A line that the curve or the map takes against a building is moved off it, by GIVE at most.
function keptOff(pts, half, mapped, walls, open) {
  const nearest = new Map(); // building -> how close the map's own line comes; under 0, how deep it goes in
  const clear = (b) => {
    if (!nearest.has(b)) {
      let best = Infinity;
      for (let i = 0; i + 1 < mapped.length; i++) {
        const [ax, az] = mapped[i], [bx, bz] = mapped[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.5));
        for (let k = 0; k <= n; k++) {
          const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n;
          const d = toWalls(b.rings, x, z).d;
          best = Math.min(best, pointInRings(b.rings, x, z) ? -d : d);
        }
      }
      nearest.set(b, best);
    }
    return nearest.get(b);
  };
  return pts.map((p, i) => {
    if (i === 0 || i === pts.length - 1) return p;
    let [x, z] = p;
    for (const b of walls.near(x - half, z - half, x + half, z + half)) {
      if (open.has(b.id) || clear(b) < -CLIP) continue;
      const to = toWalls(b.rings, x, z), inside = pointInRings(b.rings, x, z), signed = inside ? -to.d : to.d;
      // no nearer than the map had it, and never so near that narrowing alone could not clear the wall
      const need = Math.max(Math.min(half, clear(b)), half - GIVE, 0.2);
      if (signed >= need || to.d < 1e-6) continue;
      const by = Math.min(need - signed, GIVE), ux = ((x - to.x) / to.d) * (inside ? -1 : 1), uz = ((z - to.z) / to.d) * (inside ? -1 : 1);
      x += ux * by; z += uz * by;
    }
    return [x, z];
  });
}

// Takes each side of a line back to the wall it would reach past, by GIVE under its nominal width at most.
function narrowed(line, nom, walls, open) {
  const q = {}, least = Math.max(nom - GIVE, NARROWEST);
  for (const [side, half] of [[-1, line.hl], [1, line.hr]]) {
    const room = new Float64Array(line.n).fill(Infinity);
    for (let i = 0; i < line.n; i++) {
      // at the point, and on the way to the next, since the edge runs straight from one to the other
      for (let k = 0; k < 4 && (i + 1 < line.n || !k); k++) {
        const s = i + 1 < line.n ? line.s[i] + ((line.s[i + 1] - line.s[i]) * k) / 4 : line.s[i];
        sample(line, s, q);
        const reach = side < 0 ? q.hl : q.hr, x = q.x - q.tz * side * reach, z = q.z + q.tx * side * reach;
        for (const b of walls.near(Math.min(q.x, x), Math.min(q.z, z), Math.max(q.x, x), Math.max(q.z, z))) {
          if (open.has(b.id) || pointInRings(b.rings, q.x, q.z)) continue;
          const t = cuts(b.rings, q.x, q.z, x, z)[0];
          if (t === undefined) continue;
          room[i] = Math.min(room[i], t * reach);
          if (k) room[i + 1] = Math.min(room[i + 1], t * reach);
        }
      }
    }
    for (let i = 0; i < line.n; i++) if (room[i] < half[i]) half[i] = Math.max(room[i], Math.min(half[i], least));
  }
}

// A dead end that runs into a building stops at its wall: `pts` starts at the connected end. Returns the index of the
// first point beyond the wall and the point on the wall, or null.
function wallAlong(pts, buildings, open) {
  if (buildings.at(pts[0][0], pts[0][1])) return null;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    let best = Infinity;
    for (const b of buildings.near(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz))) {
      if (open.has(b.id)) continue;
      const t = cuts(b.rings, ax, az, bx, bz)[0];
      if (t !== undefined && t < best) best = t;
    }
    if (best <= 1) return { i: i + 1, point: [ax + (bx - ax) * best, az + (bz - az) * best] };
  }
  return null;
}

// -- curves ---------------------------------------------------------------------------------

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const towards = (a, b, d) => { const L = dist(a, b) || 1; return [a[0] + ((b[0] - a[0]) * d) / L, a[1] + ((b[1] - a[1]) * d) / L]; };
// the turn at b on the way from a to c, radians
const turnAt = (a, b, c) => {
  const ux = b[0] - a[0], uz = b[1] - a[1], vx = c[0] - b[0], vz = c[1] - b[1];
  return Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz));
};
const distinct = (pts) => pts.filter((p, i) => !i || dist(p, pts[i - 1]) > 0.05);
const lengthOf = (pts) => pts.reduce((L, p, i) => L + (i ? dist(p, pts[i - 1]) : 0), 0);

// A sharp corner becomes an arc of the given radius, so the road can be driven round it.
function filleted(p, radius) {
  const out = [p[0]];
  for (let i = 1; i + 1 < p.length; i++) {
    const turn = turnAt(p[i - 1], p[i], p[i + 1]);
    if (turn < SHARP || turn > HAIRPIN) { out.push(p[i]); continue; }
    const t = Math.min(radius * Math.tan(turn / 2), 0.48 * dist(p[i - 1], p[i]), 0.48 * dist(p[i], p[i + 1]));
    const u = towards(p[i], p[i - 1], t), v = towards(p[i], p[i + 1], t);
    for (let k = 0; k <= 6; k++) {
      const q = k / 6, m = 1 - q;
      out.push([m * m * u[0] + 2 * m * q * p[i][0] + q * q * v[0], m * m * u[1] + 2 * m * q * p[i][1] + q * q * v[1]]);
    }
  }
  out.push(p[p.length - 1]);
  return distinct(out);
}

// The points the curve is drawn through.
function controls(p) {
  const out = [p[0]];
  for (let i = 0; i + 1 < p.length; i++) {
    const L = dist(p[i], p[i + 1]);
    if (L > LONG) out.push(towards(p[i], p[i + 1], Math.min(LEAD, L / 3)), towards(p[i + 1], p[i], Math.min(LEAD, L / 3)));
    out.push(p[i + 1]);
  }
  return out;
}

const mirrored = (p, q) => [2 * p[0] - q[0], 2 * p[1] - q[1]];
// centripetal parameters of the four points round a segment
const knots = (p0, p1, p2, p3) => {
  const t1 = Math.sqrt(dist(p0, p1)) || 1e-3, t2 = t1 + (Math.sqrt(dist(p1, p2)) || 1e-3);
  return [t1, t2, t2 + (Math.sqrt(dist(p2, p3)) || 1e-3)];
};

// The direction of the curve at p1, towards p2.
function tangent(p0, p1, p2) {
  const [t1, t2] = knots(p0, p1, p2, p2);
  return [0, 1].map((k) => (p1[k] - p0[k]) / t1 - (p2[k] - p0[k]) / t2 + (p2[k] - p1[k]) / (t2 - t1));
}

// Centripetal Catmull-Rom through q; `before` and `after` are the points beyond its ends, where the road carries on.
function smoothed(q, before, after) {
  const out = [q[0]];
  const push = (p) => {
    const last = out[out.length - 1], L = dist(last, p), n = Math.ceil(L / MAX_STEP);
    if (L < 0.05) return;
    for (let k = 1; k < n; k++) out.push([last[0] + ((p[0] - last[0]) * k) / n, last[1] + ((p[1] - last[1]) * k) / n]);
    out.push(p);
  };
  const sharp = (i) => i > 0 && i + 1 < q.length && turnAt(q[i - 1], q[i], q[i + 1]) > SHARP;
  for (let i = 0; i + 1 < q.length; i++) {
    const p1 = q[i], p2 = q[i + 1];
    const p0 = i === 0 ? before ?? mirrored(p1, p2) : sharp(i) ? mirrored(p1, p2) : q[i - 1];
    const p3 = i + 2 === q.length ? after ?? mirrored(p2, p1) : sharp(i + 1) ? mirrored(p2, p1) : q[i + 2];
    const [t1, t2, t3] = knots(p0, p1, p2, p3), n = Math.max(1, Math.ceil(dist(p1, p2) / STEP));
    const lerp = (a, b, ta, tb, t) => [(a[0] * (tb - t) + b[0] * (t - ta)) / (tb - ta), (a[1] * (tb - t) + b[1] * (t - ta)) / (tb - ta)];
    for (let k = 1; k <= n; k++) {
      if (k === n) { push(p2); break; }
      const t = t1 + ((t2 - t1) * k) / n;
      const a1 = lerp(p0, p1, 0, t1, t), a2 = lerp(p1, p2, t1, t2, t), a3 = lerp(p2, p3, t2, t3, t);
      push(lerp(lerp(a1, a2, 0, t2, t), lerp(a2, a3, t1, t3, t), t1, t2, t));
    }
  }
  if (out.length < 2) out.push(q[q.length - 1]);
  out[out.length - 1] = q[q.length - 1];
  return out;
}

// A bend tighter than the road is wide pinches its inner side to a notch of grass. There the points are drawn toward
// their neighbours until the radius is the half width, none further than EASE_MOST from where the map has it, and the
// ends and the points next to them, which carry the headings, not at all.
function eased(pts, half) {
  const out = pts.map((p) => p.slice());
  const radius = (a, b, c) => {
    const twice = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    const along = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
    if (twice < 1e-9) return along < 0 ? 0 : Infinity;
    return (dist(a, b) * dist(b, c) * dist(a, c)) / (2 * twice);
  };
  for (let pass = 0, moved = true; pass < EASE_PASSES && moved; pass++) {
    moved = false;
    for (let i = 2; i + 2 < out.length; i++) {
      // over the neighbours two away, so that short uneven steps do not count as bends of their own
      if (Math.min(radius(out[i - 1], out[i], out[i + 1]), radius(out[i - 2], out[i], out[i + 2])) >= half + EASE_SPARE) continue;
      const to = [(out[i - 1][0] + out[i + 1][0]) / 2, (out[i - 1][1] + out[i + 1][1]) / 2];
      const next = [(out[i][0] + to[0]) / 2, (out[i][1] + to[1]) / 2];
      if (dist(next, pts[i]) > EASE_MOST || dist(next, out[i]) < 0.005) continue;
      out[i] = next;
      moved = true;
    }
  }
  return out;
}

// -- joints ---------------------------------------------------------------------------------

const rankOf = (edge) => RANK[CLASSES[edge.cls]] - (edge.flags & FLAG.LINK ? 0.5 : 0);
const fromEnd = (list, end) => (end ? list.slice().reverse() : list);

// The two arms of a node that are one road carrying on, or null.
function throughPair(arms, ctrl) {
  if (arms.length === 2) return arms;
  if (arms.length < 3) return null;
  const rings = arms.filter((a) => a.edge.flags & FLAG.RING);
  if (rings.length === 2) return rings;
  const heading = (a) => {
    const q = fromEnd(ctrl.get(a.edge), a.end), p = q[Math.min(1, q.length - 1)];
    return Math.atan2(p[1] - q[0][1], p[0] - q[0][0]);
  };
  let best = null;
  for (const [i, a] of arms.entries()) {
    for (const b of arms.slice(i + 1)) {
      const low = Math.min(rankOf(a.edge), rankOf(b.edge));
      const named = a.edge.name && a.edge.name === b.edge.name;
      // it outranks every other arm, or only drives and alleys of its own rank leave it. A link never holds up the
      // street it leaves, whatever its class (as junctions.mjs has it).
      const road = !((a.edge.flags | b.edge.flags) & FLAG.LINK) && low >= STREET;
      if (!arms.every((x) => x === a || x === b || rankOf(x.edge) < low || (road && x.edge.flags & FLAG.LINK) || (named && x.edge.name !== a.edge.name && rankOf(x.edge) <= low && rankOf(x.edge) <= 2))) continue;
      let angle = (Math.abs(heading(a) - heading(b)) * 180) / Math.PI % 360;
      if (angle > 180) angle = 360 - angle;
      if (angle > THROUGH_ANGLE && (!best || angle > best.angle)) best = { pair: [a, b], angle };
    }
  }
  return best?.pair ?? null;
}

// -- widths ---------------------------------------------------------------------------------

const clamp01 = (v) => Math.min(Math.max(v, 0), 1);

// Parking tagged along an edge, as [s0, s1, side], from the nodes each of its pieces runs between.
function taggedParking(edge, chain, nodeS) {
  const out = [];
  for (const side of [1, -1]) {
    let first = 0;
    for (const part of chain) {
      const last = first + part.ids.length - 1;
      if (side > 0 ? part.spec.right : part.spec.left) {
        const a = nodeS[Math.min(first, nodeS.length - 1)], b = nodeS[Math.min(last, nodeS.length - 1)];
        const open = out[out.length - 1];
        if (b - a > 0.05) {
          if (open && open[2] === side && a - open[1] < 0.05) open[1] = b;
          else out.push([a, b, side]);
        }
      }
      first = last;
    }
  }
  return out;
}

// How far beyond the carriageway's edge the strip `area` reaches beside the line at s, or 0 when it is none.
function bayAt(line, s, side, area, q) {
  sample(line, s, q);
  const half = side > 0 ? q.hr : q.hl, nx = -q.tz * side, nz = q.tx * side;
  // from the centre line out, so that an area the road runs through is not taken for one beside it
  const from = -half, to = BESIDE_GAP + BESIDE_DEPTH + 0.5;
  const ax = q.x + nx * (half + from), az = q.z + nz * (half + from), bx = q.x + nx * (half + to), bz = q.z + nz * (half + to);
  if (pointInRings(area.rings, ax, az)) return 0;
  const t = cuts(area.rings, ax, az, bx, bz);
  if (t.length < 2) return 0; // none, or deeper than a strip
  const enter = from + t[0] * (to - from), leave = from + t[1] * (to - from);
  return enter >= -1.5 && enter <= BESIDE_GAP && leave - enter <= BESIDE_DEPTH && leave > 0 ? leave : 0;
}

// The stretches of one side of a line that a parking area lies along: [{ area, s0, s1, depth, full: [s, s], far(s) }].
// A bay has one depth, the middle one of its samples, so that its outer edge runs along the street; only towards its
// ends does it follow the area's own slant.
function baysBeside(line, side, from, to, parking) {
  const q = {}, out = [];
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < line.n; i++) { x0 = Math.min(x0, line.x[i]); x1 = Math.max(x1, line.x[i]); z0 = Math.min(z0, line.z[i]); z1 = Math.max(z1, line.z[i]); }
  const R = BESIDE_GAP + BESIDE_DEPTH + 16;
  const n = Math.floor((to - from) / BAY_STEP + 1e-9);
  for (const area of parking.near(x0 - R, z0 - R, x1 + R, z1 + R)) {
    const far = [];
    for (let i = 0; i <= n; i++) far.push(bayAt(line, from + i * BAY_STEP, side, area, q));
    for (let i = 0; i <= n; i++) {
      if (!far[i]) continue;
      let last = i;
      for (let j = i + 1; j <= n && j - last <= 2 / BAY_STEP; j++) if (far[j]) last = j;
      if ((last - i) * BAY_STEP >= BAY_PIECE) {
        const inside = far.slice(i, last + 1).filter(Boolean).sort((a, b) => a - b);
        const depth = inside[inside.length >> 1];
        if (depth >= BAY_MIN) {
          let a = i, b = last;
          while (far[a] < depth - 0.5) a++;
          while (far[b] < depth - 0.5) b--;
          const first = i;
          out.push({
            area, depth, s0: from + i * BAY_STEP, s1: from + last * BAY_STEP, full: [from + a * BAY_STEP, from + b * BAY_STEP],
            far: (s) => far[Math.min(Math.max(Math.round((s - from) / BAY_STEP), first), last)],
          });
        }
      }
      i = last;
    }
  }
  return out;
}

// The width a bay adds at each point of the line. Beside kept-plain ground it never reaches past the area itself: an end
// point whose neighbour is off the bay stays at the edge, so that the slant to it lies inside.
function bayWidths(line, bay, within, out) {
  const on = (i) => i >= 0 && i < line.n && line.s[i] >= bay.s0 - 1e-6 && line.s[i] <= bay.s1 + 1e-6;
  for (let i = 0; i < line.n; i++) {
    if (!on(i) || (within && !(on(i - 1) && on(i + 1)))) continue;
    const s = line.s[i];
    const w = !within && s >= bay.full[0] && s <= bay.full[1] ? bay.depth : Math.min(bay.depth, bay.far(s));
    out[i] = Math.max(out[i], w);
  }
}

// How much of a parking area lies under the widened roads, of the points of a metre raster inside it.
function covered(area, edges) {
  const ring = area.rings[0], q = {};
  const xs = ring.filter((_, i) => !(i & 1)), zs = ring.filter((_, i) => i & 1);
  let all = 0, under = 0;
  for (let z = Math.min(...zs) + 0.5; z < Math.max(...zs); z += 1) {
    for (let x = Math.min(...xs) + 0.5; x < Math.max(...xs); x += 1) {
      if (!pointInRings(area.rings, x, z)) continue;
      all++;
      under += edges.some(({ line }) => {
        const at = project(line, x, z, q), s = at.s, off = at.off, d = at.dist;
        const i = sample(line, s, {});
        return d <= (off > 0 ? i.hr : i.hl) + 0.4;
      }) ? 1 : 0;
    }
  }
  return all ? under / all : 0;
}

// Where a road carries on, whatever widened one piece alone (parking, a bay, a wall) ends over TAPER metres before the
// joint: both pieces reach the mean of the two there, side for side. A corner between two pieces is left as it is.
function levelJoints(nodes, joint) {
  const sides = ({ edge: { line }, end }) => (end ? [line.hr, line.hl] : [line.hl, line.hr]); // left and right, seen leaving the node
  const want = [];
  for (const node of nodes.values()) {
    for (const arm of node.arms) {
      const mate = joint.get(arm.edge)[arm.end]?.mate;
      if (!mate || mate.edge === arm.edge) continue;
      const away = ({ edge: { line }, end }) => (end ? [-line.tx[line.n - 1], -line.tz[line.n - 1]] : [line.tx[0], line.tz[0]]);
      const [ux, uz] = away(arm), [vx, vz] = away(mate);
      if (ux * vx + uz * vz > -0.8) continue;
      const i = arm.end ? arm.edge.line.n - 1 : 0, k = mate.end ? mate.edge.line.n - 1 : 0;
      const mine = sides(arm), theirs = sides(mate);
      // the mate leaves the other way, so its right is this one's left
      want.push({ arm, by: [0, 1].map((side) => (theirs[1 - side][k] - mine[side][i]) / 2) });
    }
  }
  for (const { arm: { edge: { line }, end }, by } of want) {
    const L = line.s[line.n - 1], run = Math.min(TAPER, L / 2);
    const half = end ? [line.hr, line.hl] : [line.hl, line.hr];
    for (let i = 0; i < line.n; i++) {
      const f = clamp01(1 - (end ? L - line.s[i] : line.s[i]) / run);
      if (f > 0) for (const side of [0, 1]) half[side][i] += by[side] * f;
    }
  }
}

// Holds back the inner side of a tight curve so that it never runs backwards. Returns how many sides were held.
function unfold(line) {
  let folded = 0;
  for (const [side, half] of [[-1, line.hl], [1, line.hr]]) {
    let held = false;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i + 1 < line.n; i++) {
        const L = line.s[i + 1] - line.s[i];
        if (L <= 0) continue;
        const dx = (line.x[i + 1] - line.x[i]) / L, dz = (line.z[i + 1] - line.z[i]) / L;
        const a = side * (-line.tz[i] * dx + line.tx[i] * dz) * half[i], b = side * (-line.tz[i + 1] * dx + line.tx[i + 1] * dz) * half[i + 1];
        const back = Math.max(a, 0) + Math.max(-b, 0), room = L + Math.max(b, 0) + Math.max(-a, 0);
        if (back <= room + 1e-9) continue;
        const k = (0.999 * room) / back;
        if (a > 0) half[i] *= k;
        if (b < 0) half[i + 1] *= k;
        held = true;
      }
    }
    if (held) folded++;
  }
  return folded;
}

// The stretches of a line inside car parks and paved ground: its centre, and with `half` both sides that far out too.
function lotStretches(line, ground, half, least) {
  const q = {}, L = line.s[line.n - 1], n = Math.max(1, Math.ceil(L / LOT_STEP)), runs = [];
  let open = null;
  for (let i = 0; i <= n; i++) {
    const s = (L * i) / n;
    sample(line, s, q);
    if (!(half ? [0, -half, half] : [0]).every((off) => ground.at(q.x - q.tz * off, q.z + q.tx * off))) { open = null; continue; }
    if (open) open[1] = s;
    else {
      const last = runs[runs.length - 1];
      if (last && s - last[1] < LOT_MIN) { last[1] = s; open = last; }
      else runs.push((open = [s, s]));
    }
  }
  return runs.filter(([a, b]) => b - a >= least);
}

// -- the network ----------------------------------------------------------------------------

// { ways, nodes, tagged, restrictions, overrides, buildings, areas }
//   -> { edges, nodes, paths, brickCrossings, under: [{ way, building }], folds, joined: Set(area id),
//        paved: { at(x, z) } the car park or paved area there }
// Turn restrictions belong to the graph, not to the shape of a road, so they are not read here.
export function buildNet({ ways, nodes: given, tagged = new Map(), overrides = { v: 1, ways: {} }, buildings = [], areas = [], plain = [] }) {
  checkOverrides(overrides);
  let map = given;
  const sorted = ways.slice().sort((a, b) => a.id - b.id);

  let list = [];
  const paths = [];
  for (const w of sorted) {
    const tags = w.tags ?? {};
    const ids = w.nodes.filter((id, i) => map.has(id) && id !== w.nodes[i - 1]);
    if (ids.length < 2) continue;
    if (PATHS.has(tags.highway) && !yes(tags.bridge) && tags.area !== 'yes') paths.push({ id: w.id, pts: ids.flatMap((id) => [map.get(id).x, map.get(id).z]) });
    const override = overrides.ways[`w${w.id}`];
    const spec = specOf(tags, override);
    if (!spec) continue;
    // an overridden way stays an edge of its own, so that its override reaches that stretch and no further
    list.push({ way: w.id, ids: spec.against ? ids.slice().reverse() : ids, spec, own: override ? w.id : '' });
  }

  // drives, aisles and service lanes go through the buildings they run into, or end at the wall
  const walls = outlineGrid(buildings);
  map = new Map(map); // the ends at walls get nodes of their own
  const into = intoBuildings(list, map, walls);
  list = into.list;
  const chains = chainsOf(list);
  const arms = new Map();
  const raw = chains.map((chain) => {
    const ids = chain.flatMap((part, i) => (i ? part.ids.slice(1) : part.ids));
    for (const id of [ids[0], ids[ids.length - 1]]) arms.set(id, (arms.get(id) ?? 0) + 1);
    return { chain, ids, pts: ids.map((id) => [map.get(id).x, map.get(id).z]) };
  });
  const moved = new Map(); // end node -> where the wall stops the road
  for (const e of raw) {
    const s = e.chain[0].spec;
    if (s.passage || s.bridge || !SERVICE.includes(s.cls)) continue;
    const dead = [arms.get(e.ids[0]) === 1, arms.get(e.ids[e.ids.length - 1]) === 1];
    for (const end of [1, 0]) {
      if (!dead[end]) continue;
      // walked from the other end, which is turned back afterwards
      const forward = end === 1;
      const hit = wallAlong(forward ? e.pts : e.pts.slice().reverse(), walls, into.opened);
      if (!hit) continue;
      const pts = (forward ? e.pts : e.pts.slice().reverse()).slice(0, hit.i).concat([hit.point]);
      const ids = (forward ? e.ids : e.ids.slice().reverse()).slice(0, hit.i).concat([e.ids[end ? e.ids.length - 1 : 0]]);
      e.pts = forward ? pts : pts.reverse();
      e.ids = forward ? ids : ids.reverse();
      moved.set(e.ids[end ? e.ids.length - 1 : 0], hit.point);
      // cut at its start, the chain no longer counts its nodes as the pieces do: the first piece stands for all of it
      if (!forward) e.chain = [{ ...e.chain[0], ids: e.ids }];
      break;
    }
  }

  const edges = [], chainOf = new Map(), ctrl = new Map(), mapped = new Map();
  for (const e of raw) {
    let pts = distinct(e.pts);
    if (pts.length < 2 || lengthOf(pts) < ([e.ids[0], e.ids[e.ids.length - 1]].some((id) => moved.has(id)) ? 1 : 0.05)) continue; // nothing is left outside the wall
    const s = e.chain[0].spec;
    const flags = (s.oneway ? FLAG.ONEWAY : 0) | (s.ring ? FLAG.RING : 0) | (s.link ? FLAG.LINK : 0) | (s.bridge ? FLAG.BRIDGE : 0) | (s.passage ? FLAG.PASSAGE : 0) | s.surface;
    const edge = {
      id: edges.length, way: e.chain[0].way, a: e.ids[0], b: e.ids[e.ids.length - 1], ids: e.ids,
      cls: CLASSES.indexOf(s.cls), flags, lanes: s.lanes, nom: s.nom, speed: s.speed, layer: s.layer, name: s.name, line: null,
      trim: [0, 0], lot: [], parking: [], gaps: [], marks: [], piers: [], skirt: [],
      // for the markings: whether it is lined, and the turn lanes where it arrives at b and at a
      lines: s.lines, turn: [e.chain[e.chain.length - 1].spec.turn[0], e.chain[0].spec.turn[1]],
    };
    edges.push(edge);
    chainOf.set(edge, e.chain);
    mapped.set(edge, pts);
    ctrl.set(edge, controls(filleted(pts, edge.nom + 1.5)));
  }

  // nodes, and what controls them
  const nodes = new Map();
  for (const edge of edges) {
    for (const [end, id] of [edge.a, edge.b].entries()) {
      if (!nodes.has(id)) {
        const at = moved.get(id) ?? [map.get(id).x, map.get(id).z];
        nodes.set(id, { id, x: at[0], z: at[1], control: CONTROL.NONE, arms: [] });
        // no disc of paving where it would lie in a house
        if (tagged.get(id)?.highway === 'turning_circle') {
          nodes.get(id).circle = ![...walls.near(at[0] - TURNING, at[1] - TURNING, at[0] + TURNING, at[1] + TURNING)]
            .some((b) => pointInRings(b.rings, ...at) || toWalls(b.rings, ...at).d < TURNING);
        }
      }
      nodes.get(id).arms.push({ edge, end });
    }
  }

  // joints: where a road carries on, both sides are drawn through each other and share the heading and the width
  const joint = new Map(edges.map((e) => [e, [null, null]]));
  for (const node of nodes.values()) {
    const pair = throughPair(node.arms, ctrl);
    if (!pair) continue;
    const [u, v] = pair;
    for (const [mine, other] of [[u, v], [v, u]]) {
      const q = fromEnd(ctrl.get(mine.edge), mine.end), o = fromEnd(ctrl.get(other.edge), other.end);
      const m = tangent(o[1], q[0], q[1]);
      joint.get(mine.edge)[mine.end] = { beyond: o[1], head: Math.atan2(mine.end ? -m[1] : m[1], mine.end ? -m[0] : m[0]), mate: other };
    }
  }
  for (const edge of edges) {
    const [start, end] = joint.get(edge);
    let pts = eased(smoothed(ctrl.get(edge), start?.beyond, end?.beyond), edge.nom);
    if (!(edge.flags & (FLAG.BRIDGE | FLAG.PASSAGE))) pts = keptOff(pts, edge.nom, mapped.get(edge), walls, into.opened);
    const zeros = pts.map(() => 0), half = pts.map(() => edge.nom);
    const line = makeLine(pts.map((p) => p[0]), pts.map((p) => p[1]), zeros, half, half, 0, start?.head, end?.head);
    const L = line.s[line.n - 1];
    const targets = [start, end].map((j) => (j ? (edge.nom + j.mate.edge.nom) / 2 - edge.nom : 0));
    const taper = Math.min(TAPER, L / 2);
    for (let i = 0; i < line.n; i++) {
      const w = edge.nom + targets[0] * clamp01(1 - line.s[i] / taper) + targets[1] * clamp01(1 - (L - line.s[i]) / taper);
      line.hl[i] = w; line.hr[i] = w;
    }
    edge.line = line;
  }

  // parking: tagged on the street, then strips of parking ground beside it
  const q = {};
  const junction = (id) => nodes.get(id).arms.length > 2;
  const bays = outlineGrid(areas.filter((a) => a.k === 'parking'));
  for (const edge of edges) {
    const line = edge.line, L = line.s[line.n - 1];
    let s = 0;
    const nodeS = edge.ids.map((id, i) => {
      if (i === 0) return 0;
      if (i === edge.ids.length - 1) return L;
      const p = map.get(id);
      s = Math.max(s, project(line, p.x, p.z, q).s);
      return s;
    });
    edge.parking = taggedParking(edge, chainOf.get(edge), nodeS);
  }
  // strips of parking ground beside a street become bays of it
  const beside = []; // { edge, side, bay }
  for (const edge of edges) {
    const line = edge.line, L = line.s[line.n - 1];
    const from = junction(edge.a) ? PARK_CLEAR : 0, to = L - (junction(edge.b) ? PARK_CLEAR : 0);
    const street = edge.cls >= CLASSES.indexOf('trunk') && edge.cls <= CLASSES.indexOf('living_street') && !(edge.flags & (FLAG.BRIDGE | FLAG.RING | FLAG.LINK));
    if (!street || to - from < BAY_PIECE) continue;
    for (const side of [-1, 1]) for (const bay of baysBeside(line, side, from, to, bays)) beside.push({ edge, side, bay });
  }
  const run = new Map(); // area -> metres of street it lies along
  for (const { bay } of beside) run.set(bay.area, (run.get(bay.area) ?? 0) + bay.s1 - bay.s0);
  const onPlain = (area) => plain.some((ring) => area.rings[0].some((x, i) => !(i & 1) && pointInRings([ring], x, area.rings[0][i + 1])));
  const joined = new Set(); // ids of the areas that are road now, not ground beside it
  const taken = beside.filter((b) => run.get(b.bay.area) >= BESIDE_RUN);
  const wide = new Map(); // edge -> its line as it will be, to see what of each area it covers
  for (const { edge, side, bay } of taken) {
    if (!wide.has(edge)) wide.set(edge, { line: { ...edge.line, hl: edge.line.hl.slice(), hr: edge.line.hr.slice() }, add: [new Float64Array(edge.line.n), new Float64Array(edge.line.n)] });
    bayWidths(edge.line, bay, onPlain(bay.area), wide.get(edge).add[side < 0 ? 0 : 1]);
  }
  for (const [edge, w] of wide) for (let i = 0; i < edge.line.n; i++) { w.line.hl[i] += w.add[0][i]; w.line.hr[i] += w.add[1][i]; }
  const full = new Set();
  for (const area of new Set(taken.map((b) => b.bay.area))) {
    if (covered(area, [...new Set(taken.filter((b) => b.bay.area === area).map((b) => wide.get(b.edge)))]) >= BAY_COVER) { full.add(area); joined.add(area.id); }
  }

  const widen = []; // [edge, extra left, extra right], applied when every edge has been looked at
  for (const edge of edges) {
    const line = edge.line, L = line.s[line.n - 1];
    const from = junction(edge.a) ? PARK_CLEAR : 0, to = L - (junction(edge.b) ? PARK_CLEAR : 0);
    const extra = [-1, 1].map((side) => {
      const out = new Float64Array(line.n);
      const stretches = edge.parking.filter((p) => p[2] === side).map(([a, b]) => ({ s0: a, s1: b, at: () => PARK_WIDTH, tagged: true }));
      for (const stretch of stretches) {
        const a = Math.max(stretch.s0, from), b = Math.min(stretch.s1, to);
        // at a joint the widening runs straight on when the road beyond has parking on the same side
        const carries = (end) => {
          const j = joint.get(edge)[end];
          if (!j || !stretch.tagged || (end ? b < L - 0.05 : a > 0.05)) return false;
          const mate = j.mate, theirs = mate.end === end ? -side : side, at = mate.end ? mate.edge.line.s[mate.edge.line.n - 1] : 0;
          return mate.edge.parking.some((p) => p[2] === theirs && p[0] <= at + 0.05 && p[1] >= at - 0.05);
        };
        const open = [carries(0), carries(1)];
        for (let i = 0; i < line.n; i++) {
          const v = line.s[i];
          if (v < a - 1e-6 || v > b + 1e-6) continue;
          const f = Math.min(open[0] ? 1 : clamp01((v - a) / PARK_TAPER), open[1] ? 1 : clamp01((b - v) / PARK_TAPER));
          out[i] = Math.max(out[i], f * stretch.at(v));
        }
      }
      for (const b of taken) if (b.edge === edge && b.side === side && full.has(b.bay.area)) bayWidths(line, b.bay, onPlain(b.bay.area), out);
      return out;
    });
    widen.push([edge, ...extra]);
  }
  let folds = 0;
  for (const [edge, left, right] of widen) {
    for (let i = 0; i < edge.line.n; i++) { edge.line.hl[i] += left[i]; edge.line.hr[i] += right[i]; }
    folds += unfold(edge.line);
    if (!(edge.flags & (FLAG.BRIDGE | FLAG.PASSAGE))) narrowed(edge.line, edge.nom, walls, into.opened);
  }

  levelJoints(nodes, joint);

  // a road inside a car park or a paved area is part of that ground; a street has to be inside over its whole width
  const paved = outlineGrid(areas.filter((a) => (a.k === 'parking' || a.k === 'paving') && !joined.has(a.id)));
  for (const edge of edges) {
    if (edge.flags & (FLAG.BRIDGE | FLAG.PASSAGE)) continue;
    const lane = edge.cls >= CLASSES.indexOf('service');
    edge.lot = lotStretches(edge.line, paved, lane ? 0 : edge.nom - 0.5, lane ? LOT_MIN : LOT_STREET_MIN);
  }

  // controls: the node's own, and at a junction also a stop line or signal a little way down an arm
  for (const node of nodes.values()) {
    const found = [tagged.get(node.id)];
    let stopped = 0;
    if (node.arms.length > 2) {
      for (const { edge, end } of node.arms) {
        const ids = fromEnd(edge.ids, end), L = edge.line.s[edge.line.n - 1];
        const other = junction(end ? edge.a : edge.b);
        let along = 0, stop = false;
        for (let i = 1; i < ids.length - (other ? 1 : 0); i++) {
          const a = map.get(ids[i - 1]), b = map.get(ids[i]);
          along += Math.hypot(b.x - a.x, b.z - a.z);
          // between two junctions a sign belongs to the nearer one
          if (along > CONTROL_REACH || (other && along > L / 2)) break;
          const t = tagged.get(ids[i]);
          found.push(t);
          stop ||= t?.highway === 'stop';
        }
        if (stop) stopped++;
      }
    }
    const has = (test) => found.some((t) => t && test(t));
    node.control = has((t) => t.highway === 'traffic_signals') ? CONTROL.SIGNAL
      : has((t) => t.highway === 'stop' && t.stop === 'all') || (node.arms.length > 2 && stopped === node.arms.length) ? CONTROL.ALL_WAY
        : has((t) => t.highway === 'stop') ? CONTROL.STOP
          : has((t) => t.highway === 'give_way') ? CONTROL.GIVE_WAY : CONTROL.NONE;
  }

  // the tagged nodes along the edges have their place here too: crossings, signs and signals are found by it
  const onRoad = new Set(edges.flatMap((e) => e.ids));
  for (const id of onRoad) {
    const control = ON_THE_WAY[tagged.get(id)?.highway];
    if (control !== undefined && !nodes.has(id)) nodes.set(id, { id, x: map.get(id).x, z: map.get(id).z, control, arms: [] });
  }

  const brickCrossings = new Set();
  for (const w of sorted) {
    if (w.tags?.footway !== 'crossing' || !(surfaceFlag(w.tags.surface) & FLAG.BRICK)) continue;
    for (const id of w.nodes) if (onRoad.has(id)) brickCrossings.add(id);
  }

  // roads whose centre line runs under a building, for the bake to list
  const under = [];
  for (const edge of edges) {
    if (edge.flags & (FLAG.BRIDGE | FLAG.PASSAGE)) continue;
    const L = edge.line.s[edge.line.n - 1], seen = new Set();
    for (let s = 1; s < L - 0.5; s += 2) {
      sample(edge.line, s, q);
      const b = walls.at(q.x, q.z);
      if (b && !into.opened.has(b.id) && !seen.has(b.id)) { seen.add(b.id); under.push({ way: edge.way, building: b.id }); }
    }
  }

  // the buildings a road may not be paved over: not those it passes through, by an opening or as the map has it
  const passed = new Set([...into.opened, ...under.map((u) => u.building)]);
  const solid = outlineGrid(buildings.filter((b) => !passed.has(b.id)));

  return { edges, nodes, paths, brickCrossings, under, folds, joined, paved, openings: into.openings, solid };
}
