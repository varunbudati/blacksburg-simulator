import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { utmForward, utmInverse, makeProjector } from '../../src/shared/geo.js';

const config = JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url), 'utf8'));
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('utmForward matches known points', () => {
  for (const [lat, lon, e, n] of [
    [37.227617, -80.422195, 551257.40, 4120279.51],
    [37.2175, -80.4310, 550483.04, 4119152.42],
    [37.2340, -80.4130, 552068.71, 4120992.65],
  ]) {
    const r = utmForward(lat, lon, 17);
    near(r.e, e, 0.02, `easting at ${lat},${lon}`);
    near(r.n, n, 0.02, `northing at ${lat},${lon}`);
  }
});

test('toWorld puts Burruss Hall where the plan says', () => {
  const p = makeProjector(config);
  const [x, z] = p.toWorld(37.229047, -80.423743);
  near(x, -138.9, 0.1, 'x');
  near(z, -157.3, 0.1, 'z');
});

test('toLatLon undoes toWorld', () => {
  const p = makeProjector(config);
  for (const [lat, lon] of [[37.229047, -80.423743], [37.2175, -80.431], [37.234, -80.413]]) {
    const [la, lo] = p.toLatLon(...p.toWorld(lat, lon));
    near(la, lat, 1e-7, 'lat');
    near(lo, lon, 1e-7, 'lon');
  }
});

test('utmInverse undoes utmForward', () => {
  const f = utmForward(37.2, -80.4, 17);
  const r = utmInverse(f.e, f.n, 17);
  near(r.lat, 37.2, 1e-8, 'lat');
  near(r.lon, -80.4, 1e-8, 'lon');
});
