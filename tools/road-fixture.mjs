// road-fixture.mjs: cuts small pieces of real places out of the cached map download into tests/fixtures/roads/, so that
// road rules can be tried on them where tools/cache/ is missing. Only what the road network reads is kept: the ways and
// their nodes with a few tags, building and paving outlines, and the 2 m ground.
//
//   node tools/road-fixture.mjs [--cache=<folder>] [--extra=<file>]
// --cache holds osm.json, heights-2m.f32 and heights-2m.box.json (tools/cache/); --extra is the download of tagged
// nodes and turn restrictions (osm-roads.json in that folder).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { makeProjector } from '../src/shared/geo.js';
import { areaKind, skipBuilding } from './lib/classify.mjs';
import { assignHoles, stitchRings } from './lib/rings.mjs';
import { CACHE, ROOT, config } from './lib/terrain.mjs';

const OUT = `${ROOT}tests/fixtures/roads/`;
const SIZE = 200; // metres a side

// `bare` cuts keep only the ways, and the ground right beside them
const PLACES = [
  ['college-main', 613, -331],
  ['prices-fork-460', -1640, 102],
  ['southgate-roundabout', -236, 1626],
  ['drillfield-west-campus', -262, 222],
  ['drillfield-east', 195, -110, { bare: true }],
  ['highland-circle', 2940, 808],
  ['southgate-bridges', -465, 2012],
  ['crossing-polygon', -71, -510],
  ['overlap', -414, -56],
  ['tight-curve', 651, 209],
];
const BESIDE = 14; // metres from a driven way: how near a footway of a bare cut must be
const GROUND = 20; // metres from a kept way: how far a bare cut's ground reaches

const WAY_TAGS = ['highway', 'area', 'tunnel', 'bridge', 'layer', 'junction', 'oneway', 'lanes', 'lanes:forward', 'lanes:backward', 'width', 'service',
  'lane_markings', 'turn:lanes', 'turn:lanes:forward', 'turn:lanes:backward', 'maxspeed', 'sidewalk', 'sidewalk:both', 'sidewalk:left', 'sidewalk:right',
  'parking:left', 'parking:right', 'parking:both', 'surface', 'footway', 'crossing', 'crossing:markings'];
const NODE_TAGS = ['highway', 'stop', 'crossing', 'crossing:markings', 'crossing_ref', 'direction', 'traffic_signals', 'traffic_signals:direction'];
const DRIVEN = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service)(_link)?$/;

const only = (tags, keys) => Object.fromEntries(keys.filter((k) => tags?.[k] !== undefined).map((k) => [k, tags[k]]));
const round = (v) => Math.round(v * 1e7) / 1e7;
const opt = (name) => process.argv.slice(2).find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

const cache = opt('cache') ? `${opt('cache').replace(/[\\/]$/, '')}/` : CACHE;
const extra = opt('extra') ?? `${cache}osm-roads.json`;
const { toWorld } = makeProjector(config);

const nodes = new Map(), ways = new Map(), rels = [];
for (const file of [`${cache}osm.json`, extra]) {
  if (!existsSync(file)) throw new Error(`${file} is missing`);
  for (const e of JSON.parse(readFileSync(file, 'utf8')).elements) {
    if (e.type === 'node') {
      const old = nodes.get(e.id);
      nodes.set(e.id, { lat: e.lat, lon: e.lon, p: toWorld(e.lat, e.lon), tags: { ...old?.tags, ...e.tags } });
    } else if (e.type === 'way') { if (e.tags || !ways.has(e.id)) ways.set(e.id, e); }
    else if (e.type === 'relation') rels.push(e);
  }
}

const box = JSON.parse(readFileSync(`${cache}heights-2m.box.json`, 'utf8'));
const raw = readFileSync(`${cache}heights-2m.f32`);
const heights = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
const originElevM = Math.round(heights[(-box.minZ / 2) * box.width + -box.minX / 2] * 100) / 100;
const groundCm = (x, z) => Math.round((heights[((z - box.minZ) / 2) * box.width + (x - box.minX) / 2] - originElevM) * 100);

function segmentDistance(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
  const t = l2 ? Math.min(Math.max(((x - a[0]) * dx + (z - a[1]) * dz) / l2, 0), 1) : 0;
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}
const nearAny = (x, z, segments, reach) => segments.some(([a, b]) => segmentDistance(x, z, a, b) <= reach);
const segmentsOf = (ids) => ids.slice(1).map((id, i) => [nodes.get(ids[i]).p, nodes.get(id).p]);

// the closed outlines a way or a multipolygon draws, as flat [lat, lon, ...] rings, outer first
function outlines(element) {
  const flat = (w) => w.nodes.flatMap((id) => (nodes.has(id) ? [nodes.get(id).lat, nodes.get(id).lon] : []));
  if (element.type === 'way') {
    const n = element.nodes;
    return n.length >= 4 && n[0] === n[n.length - 1] ? [[flat(element).slice(0, -2)]] : [];
  }
  const members = element.members.filter((m) => m.type === 'way' && ways.has(m.ref)).map((m) => ({ role: m.role === 'inner' ? 'inner' : 'outer', pts: flat(ways.get(m.ref)) }));
  const { outers, inners } = stitchRings(members);
  return assignHoles(outers, inners);
}

mkdirSync(OUT, { recursive: true });
let total = 0;
for (const [name, cx, cz, options = {}] of PLACES) {
  const minX = Math.floor((cx - SIZE / 2) / 4) * 4, minZ = Math.floor((cz - SIZE / 2) / 4) * 4, maxX = minX + SIZE, maxZ = minZ + SIZE;
  const inside = ([x, z]) => x >= minX && x <= maxX && z >= minZ && z <= maxZ;

  let found = [];
  for (const w of [...ways.values()].sort((a, b) => a.id - b.id)) {
    const highway = w.tags?.highway;
    if (!highway || highway === 'proposed' || highway === 'construction') continue;
    const ids = w.nodes.filter((id) => nodes.has(id));
    const first = ids.findIndex((id) => inside(nodes.get(id).p));
    if (first < 0) continue;
    const last = ids.findLastIndex((id) => inside(nodes.get(id).p));
    const tags = only(w.tags, WAY_TAGS);
    if (DRIVEN.test(highway) && w.tags.name) tags.name = w.tags.name; // street names only
    found.push({ id: w.id, nodes: ids.slice(Math.max(first - 1, 0), last + 2), tags });
  }
  if (options.bare) {
    const driven = found.filter((w) => DRIVEN.test(w.tags.highway)).flatMap((w) => segmentsOf(w.nodes));
    found = found.flatMap((w) => {
      if (DRIVEN.test(w.tags.highway)) return [w];
      // the longest run of a path that stays beside a driven way
      let run = [], best = [];
      for (const id of w.nodes) {
        if (nearAny(...nodes.get(id).p, driven, BESIDE)) run.push(id); else run = [];
        if (run.length > best.length) best = run.slice();
      }
      return best.length > 1 ? [{ ...w, nodes: best }] : [];
    });
  }

  const used = new Set(found.flatMap((w) => w.nodes));
  const sorted = [...used].sort((a, b) => a - b);
  const cutNodes = Object.fromEntries(sorted.map((id) => [id, [round(nodes.get(id).lat), round(nodes.get(id).lon)]]));
  const tagged = Object.fromEntries(sorted.map((id) => [id, only(nodes.get(id).tags, NODE_TAGS)]).filter(([, t]) => Object.keys(t).length));
  const restrictions = rels.filter((r) => r.tags?.type === 'restriction' && r.members.some((m) => m.type === 'node' && used.has(m.ref)))
    .map((r) => ({ id: r.id, tags: only(r.tags, ['type', 'restriction']), members: r.members.map((m) => ({ type: m.type, ref: m.ref, role: m.role })) }));

  const buildings = [], areas = [];
  if (!options.bare) {
    for (const e of [...ways.values(), ...rels]) {
      const tags = e.tags ?? {};
      const building = tags.building && !skipBuilding(tags);
      const kind = areaKind(tags);
      if (!building && kind !== 'parking' && kind !== 'paving') continue;
      for (const [i, rings] of outlines(e).entries()) {
        const outer = rings[0];
        if (!outer.some((_, k) => k % 2 === 0 && inside(toWorld(outer[k], outer[k + 1])))) continue;
        const id = `${e.type === 'way' ? 'w' : 'r'}${e.id}${i ? `_${i}` : ''}`;
        (building ? buildings : areas).push({ id, k: building ? 'building' : kind, rings: rings.map((r) => r.map(round)) });
      }
    }
  }

  // the ground at every second metre; a bare cut has it only near its ways
  const kept = options.bare ? found.flatMap((w) => segmentsOf(w.nodes)) : null;
  const d = [];
  let previous = 0;
  for (let z = minZ; z <= maxZ; z += 2) {
    for (let x = minX; x <= maxX; x += 2) {
      if (kept && !nearAny(x, z, kept, GROUND)) { d.push(null); continue; }
      const v = groundCm(x, z);
      d.push(v - previous);
      previous = v;
    }
  }

  const text = `${JSON.stringify({
    v: 1, name, source: 'Map data (c) OpenStreetMap contributors, ODbL 1.0. Heights: USGS 3DEP, public domain.',
    originElevM, ways: found, nodes: cutNodes, tagged, restrictions, buildings, areas,
    heights: { minX, minZ, width: SIZE / 2 + 1, height: SIZE / 2 + 1, step: 2, d },
  })}\n`;
  writeFileSync(`${OUT}${name}.json`, text);
  total += text.length;
  console.log(`${name}: ${found.length} ways, ${used.size} nodes, ${Object.keys(tagged).length} tagged, ${buildings.length} buildings, ${areas.length} areas, ${Math.round(text.length / 1024)} KB`);
}
console.log(`${PLACES.length} cuts, ${Math.round(total / 1024)} KB`);
