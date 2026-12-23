// The box of the map download is worked out from world.config.json, and a cached download is only used for an area it
// covers. Nothing here reads tools/cache/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeProjector } from '../../src/shared/geo.js';
import { boxCovers, checkCachedBox, checkOverpass, overpassBox } from '../../tools/lib/overpass.mjs';

const config = JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8'));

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
