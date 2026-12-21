// Transverse Mercator (UTM) on GRS80, Krueger series to the third order, no datum shift.
const A = 6378137;
const F = 1 / 298.257222101;
const K0 = 0.9996;
const E0 = 500000;

const N = F / (2 - F);
const N2 = N * N;
const N3 = N2 * N;
const RECT = (A / (1 + N)) * (1 + N2 / 4 + (N2 * N2) / 64);
const ALPHA = [
  N / 2 - (2 * N2) / 3 + (5 * N3) / 16,
  (13 * N2) / 48 - (3 * N3) / 5,
  (61 * N3) / 240,
];
const BETA = [
  N / 2 - (2 * N2) / 3 + (37 * N3) / 96,
  N2 / 48 + N3 / 15,
  (17 * N3) / 480,
];
const DELTA = [
  2 * N - (2 * N2) / 3 - 2 * N3,
  (7 * N2) / 3 - (8 * N3) / 5,
  (56 * N3) / 15,
];
const RAD = Math.PI / 180;
const centralMeridian = (zone) => (-183 + 6 * zone) * RAD;

export function utmForward(lat, lon, zone) {
  const phi = lat * RAD;
  const dl = lon * RAD - centralMeridian(zone);
  const sq = (2 * Math.sqrt(N)) / (1 + N);
  const sinPhi = Math.sin(phi);
  const t = Math.sinh(Math.atanh(sinPhi) - sq * Math.atanh(sq * sinPhi));
  const xi0 = Math.atan2(t, Math.cos(dl));
  const eta0 = Math.atanh(Math.sin(dl) / Math.sqrt(1 + t * t));
  let xi = xi0;
  let eta = eta0;
  for (let j = 1; j <= 3; j++) {
    xi += ALPHA[j - 1] * Math.sin(2 * j * xi0) * Math.cosh(2 * j * eta0);
    eta += ALPHA[j - 1] * Math.cos(2 * j * xi0) * Math.sinh(2 * j * eta0);
  }
  return { e: E0 + K0 * RECT * eta, n: K0 * RECT * xi };
}

export function utmInverse(e, n, zone) {
  const xi = n / (K0 * RECT);
  const eta = (e - E0) / (K0 * RECT);
  let xi0 = xi;
  let eta0 = eta;
  for (let j = 1; j <= 3; j++) {
    xi0 -= BETA[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    eta0 -= BETA[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const chi = Math.asin(Math.sin(xi0) / Math.cosh(eta0));
  let phi = chi;
  for (let j = 1; j <= 3; j++) phi += DELTA[j - 1] * Math.sin(2 * j * chi);
  const lam = centralMeridian(zone) + Math.atan2(Math.sinh(eta0), Math.cos(xi0));
  return { lat: phi / RAD, lon: lam / RAD };
}

export function makeProjector(config) {
  const zone = config.utmZone;
  const { e: oe, n: on } = config.origin;
  return {
    toWorld(lat, lon) {
      const p = utmForward(lat, lon, zone);
      return [p.e - oe, on - p.n];
    },
    toLatLon(x, z) {
      const p = utmInverse(oe + x, on - z, zone);
      return [p.lat, p.lon];
    },
  };
}
