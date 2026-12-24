// The box of the map download is worked out from world.config.json, and a cached download is only used for an area it
// covers. Nothing here reads tools/cache/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeProjector } from '../../src/shared/geo.js';
import { farRange } from '../../tools/lib/area.mjs';
import { boxCovers, checkCachedBox, checkDates, checkLand, checkOverpass, checkRoads, landBox, landQuery, loadLand, overpassBox, roadsQuery } from '../../tools/lib/overpass.mjs';

const config = JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8'));
const TOWN = {
  ...config,
  tileRange: { tx0: -22, tz0: -23, tx1: 16, tz1: 20 },
  farMargin: 8,
};

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'bs-land-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('the box holds the corners of the area and its margin, rounded outward to 4 decimals', () => {
  const { toLatLon } = makeProjector(config);
  const { tx0, tz0, tx1, tz1 } = config.tileRange;
  const { tileSize: size, osmMargin: m } = config;
  const [s, w, n, e] = overpassBox(config);
  const lats = [], lons = [];
  for (const x of [tx0 * size - m, (tx1 + 1) * size + m]) {
    for (const z of [tz0 * size - m, (tz1 + 1) * size + m]) {
      const [lat, lon] = toLatLon(x, z);
      lats.push(lat); lons.push(lon);
    }
  }
  for (const [edge, extreme, side] of [[s, Math.min(...lats), -1], [w, Math.min(...lons), -1], [n, Math.max(...lats), 1], [e, Math.max(...lons), 1]]) {
    const out = (edge - extreme) * side;
    assert.ok(out >= 0 && out < 1e-4, `${edge} is ${out} beyond ${extreme}`);
    assert.equal(edge, Number(edge.toFixed(4)));
  }
});

test('the box grows with the tile range, on the side that grew', () => {
  const [s, w, n, e] = overpassBox(config);
  const r = config.tileRange;
  const east = overpassBox({ ...config, tileRange: { ...r, tx1: r.tx1 + 4 } });
  assert.ok(east[3] > e && east[1] === w);
  const south = overpassBox({ ...config, tileRange: { ...r, tz1: r.tz1 + 4 } });
  assert.ok(south[0] < s && south[2] === n);
});

test('a box covers another only when no side is short', () => {
  const inner = [10, 20, 30, 40];
  assert.equal(boxCovers(inner, inner), true);
  assert.equal(boxCovers([9, 19, 31, 41], inner), true);
  for (const short of [[11, 20, 30, 40], [10, 21, 30, 40], [10, 20, 29, 40], [10, 20, 30, 39]]) assert.equal(boxCovers(short, inner), false, `${short}`);
});

test('a cached download is refused without a record that it covers the area', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bs-box-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'osm.box.json');
  const refused = /--stage=osm --refresh/;
  assert.throws(() => checkCachedBox(file, config), refused); // no file
  const [s, w, n, e] = overpassBox(config);
  for (const text of ['not JSON', 'null', '{}', JSON.stringify([s, w, n, e - 0.001])]) {
    writeFileSync(file, text);
    assert.throws(() => checkCachedBox(file, config), refused, text);
  }
  writeFileSync(file, JSON.stringify([s, w, n, e]));
  assert.doesNotThrow(() => checkCachedBox(file, config));
});

test('the number of buildings a download must have comes from the config', () => {
  const answer = Buffer.from(JSON.stringify({ elements: [{ type: 'way', tags: { building: 'yes' } }] }));
  assert.throws(() => checkOverpass(answer, { expect: { osmBuildings: 2 } }), /only 1 building ways \(expected at least 2\)/);
  assert.doesNotThrow(() => checkOverpass(answer, { expect: { osmBuildings: 1 } }));
});

test('the land box covers the far range and the query asks for wood and water in it', () => {
  assert.deepEqual(landBox(TOWN), [37.1598, -80.5098, 37.3, -80.3488]);
  const { toLatLon } = makeProjector(TOWN);
  const far = farRange(TOWN), [s, w, n, e] = landBox(TOWN);
  for (const tx of [far.tx0, far.tx1 + 1]) for (const tz of [far.tz0, far.tz1 + 1]) {
    const [lat, lon] = toLatLon(tx * 256, tz * 256);
    assert.ok(lat >= s && lat <= n && lon >= w && lon <= e);
  }
  assert.deepEqual(overpassBox(TOWN), [37.1784, -80.4866, 37.2815, -80.3721]);
  const q = landQuery(TOWN);
  assert.ok(q.includes(`[bbox:${landBox(TOWN).join(',')}]`));
  for (const part of ['way["natural"~"^(wood|water)$"]', 'relation["natural"~"^(wood|water)$"]', 'way["landuse"="forest"]', 'out body; >; out skel qt;']) {
    assert.ok(q.includes(part), part);
  }
});

const answer = (o) => Buffer.from(JSON.stringify(o));
const WOOD = { elements: [{ type: 'way', id: 1, nodes: [], tags: { natural: 'wood' } }] };

test('a land answer must be whole and hold a wood', () => {
  assert.doesNotThrow(() => checkLand(answer(WOOD)));
  assert.doesNotThrow(() => checkLand(answer({ elements: [{ type: 'way', id: 1, tags: { landuse: 'forest' } }] })));
  assert.throws(() => checkLand(Buffer.from('<html>')), /not JSON/);
  assert.throws(() => checkLand(answer({ ...WOOD, remark: 'runtime error: out of memory' })), /remark/);
  assert.throws(() => checkLand(answer({ elements: [{ type: 'way', id: 1, tags: { natural: 'water' } }] })), /no wood/);
});

test('the far stage is refused without a land download that covers the far range', (t) => {
  const dir = temp(t);
  const file = join(dir, 'osm-land.json'), box = join(dir, 'osm-land.box.json');
  const refused = /--stage=osm --refresh/;
  assert.throws(() => loadLand(TOWN, file, box), refused);
  writeFileSync(file, JSON.stringify(WOOD));
  assert.throws(() => loadLand(TOWN, file, box), refused); // no record of its box
  writeFileSync(box, JSON.stringify(overpassBox(TOWN)));
  assert.throws(() => loadLand(TOWN, file, box), refused); // the baked box is too small
  writeFileSync(box, JSON.stringify(landBox(TOWN)));
  assert.equal(loadLand(TOWN, file, box).elements.length, 1);
});

test('the road query asks for the tagged nodes and turn restrictions of the same box', () => {
  const q = roadsQuery(TOWN);
  assert.ok(q.includes(`[bbox:${overpassBox(TOWN).join(',')}]`));
  for (const part of ['node["highway"~"^(traffic_signals|stop|give_way|crossing|turning_circle|mini_roundabout)$"];', 'relation["type"="restriction"];', 'out body;']) {
    assert.ok(q.includes(part), part);
  }
  assert.ok(!q.includes('out skel'));
});

test('a road answer must be whole and hold the crossings the config asks for', () => {
  const crossing = { type: 'node', id: 1, lat: 0, lon: 0, tags: { highway: 'crossing' } };
  const stop = { type: 'node', id: 2, lat: 0, lon: 0, tags: { highway: 'stop' } };
  const two = { expect: { crossingNodes: 2 } };
  assert.doesNotThrow(() => checkRoads(answer({ elements: [crossing, { ...crossing, id: 3 }] }), two));
  assert.throws(() => checkRoads(answer({ elements: [crossing, stop] }), two), /only 1 crossing nodes \(expected at least 2\)/);
  assert.throws(() => checkRoads(answer({ elements: [crossing, crossing], remark: 'runtime error' }), two), /remark/);
  assert.equal(config.expect.crossingNodes, 1000);
});

test('two map downloads more than a day apart are warned of', () => {
  const of = (date) => ({ osm3s: { timestamp_osm_base: date } });
  assert.equal(checkDates(of('2026-12-20T10:00:00Z'), of('2026-12-21T09:00:00Z')), null);
  assert.match(checkDates(of('2026-12-01T10:00:00Z'), of('2026-12-21T10:00:00Z')), /2026-12-01.*2026-12-21.*--refresh/);
  assert.match(checkDates(of('2026-12-21T10:00:00Z'), of('2026-12-01T10:00:00Z')), /--refresh/);
  assert.equal(checkDates(of('2026-12-21T10:00:00Z'), {}), null); // nothing to compare
});
