import { test } from 'node:test';
import assert from 'node:assert/strict';
import { figure } from '../../src/world/people-mesh.js';
import { PART, ROLE, OPT, HEAD, BODY, worn } from '../../src/shared/people-look.js';

const LIMIT = [1100, 350, 100];
const figures = [0, 1, 2].map(figure);
const values = (geo, name) => [...geo.getAttribute(name).array];
const triangles = (geo) => (geo.index ? geo.index.count : geo.getAttribute('position').count) / 3;
const corners = (geo) => (geo.index ? [...geo.index.array] : [...Array(geo.getAttribute('position').count).keys()]);

test("triangles within each level's limit, and fewer further off", () => {
  figures.forEach((geo, level) => assert.ok(triangles(geo) <= LIMIT[level], `level ${level}: ${triangles(geo)}`));
  assert.ok(triangles(figures[0]) > triangles(figures[1]) && triangles(figures[1]) > triangles(figures[2]));
});

test('every role and part present', () => {
  figures.forEach((geo, level) => {
    const roles = new Set(values(geo, 'aRole')), parts = new Set(values(geo, 'aPart')), opts = new Set(values(geo, 'aOpt'));
    for (const [name, role] of Object.entries(ROLE)) {
      assert.equal(roles.has(role), name !== 'eyes' || level === 0, `level ${level}: ${name}`);
    }
    for (const [name, part] of Object.entries(PART)) assert.ok(parts.has(part), `level ${level}: ${name}`);
    for (const head of Object.values(HEAD)) assert.ok(opts.has(OPT.head + head), `level ${level}: head ${head}`);
    assert.ok(opts.has(OPT.backpack));
  });
});

test('feet at 0, height 1, facing -z, whole and sound', () => {
  figures.forEach((geo, level) => {
    const pos = geo.getAttribute('position'), nor = geo.getAttribute('normal');
    for (const name of ['position', 'normal', 'aPart', 'aRole', 'aOpt']) {
      assert.ok(geo.getAttribute(name).array instanceof Float32Array, name);
      assert.ok(values(geo, name).every(Number.isFinite), name);
    }
    for (const head of Object.values(HEAD)) {
      const look = [0, 0, head, 0, 0, 0];
      let low = 9, high = -9, front = 0, back = 0;
      for (let i = 0; i < pos.count; i++) {
        if (!worn(geo.getAttribute('aOpt').getX(i), look)) continue;
        low = Math.min(low, pos.getY(i)); high = Math.max(high, pos.getY(i));
        front = Math.min(front, pos.getZ(i)); back = Math.max(back, pos.getZ(i));
      }
      assert.ok(Math.abs(low) < 1e-6, `level ${level}: feet at ${low}`);
      assert.ok(high > 0.985 && high < 1.035, `level ${level}, head ${head}: top at ${high}`);
      assert.ok(front <= BODY.toeZ + 1e-6 && front > BODY.toeZ - 0.02 && back < 0.14, `${front} ${back}`);
    }
    for (let i = 0; i < nor.count; i++) assert.ok(Math.abs(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i)) - 1) < 1e-3);
  });
});

test('every face is wound to be seen from outside', () => {
  // the torso's front faces point forward and the back ones back: enough to catch a part turned inside out
  figures.forEach((geo, level) => {
    const pos = geo.getAttribute('position'), nor = geo.getAttribute('normal'), at = corners(geo);
    for (let t = 0; t < at.length; t += 3) {
      const [a, b, c] = [at[t], at[t + 1], at[t + 2]].map((i) => [pos.getX(i), pos.getY(i), pos.getZ(i)]);
      const u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]);
      const face = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const size = Math.hypot(...face);
      assert.ok(size > 1e-9, `level ${level}: a face with no area at ${a}`);
      const dot = [0, 1, 2].reduce((sum, k) => { const i = at[t + k]; return sum + face[0] * nor.getX(i) + face[1] * nor.getY(i) + face[2] * nor.getZ(i); }, 0);
      assert.ok(dot > 0, `level ${level}: a face turned from its normal at ${a.map((v) => v.toFixed(3))}`);
    }
  });
});

// What a straight ray sees first: the role of the nearest face turned towards it, on a walker standing with the head style
// and bag given, or -1 for the sky. az is where it looks from, in degrees from in front; it aims at the point (x, y, z).
function seen(geo, head, [x, y, z], az, el = 0, bits = 0, skip = []) {
  const a = az * Math.PI / 180, e = el * Math.PI / 180;
  const to = [-Math.sin(a) * Math.cos(e), -Math.sin(e), Math.cos(a) * Math.cos(e)];
  const from = [x - to[0], y - to[1], z - to[2]];
  const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
  const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const pos = geo.getAttribute('position'), at = corners(geo);
  let nearest = Infinity, role = -1;
  for (let t = 0; t < at.length; t += 3) {
    if (!worn(geo.getAttribute('aOpt').getX(at[t]), [0, 0, head, 0, 0, bits]) || skip.includes(geo.getAttribute('aPart').getX(at[t]))) continue;
    const [p, q, r] = [at[t], at[t + 1], at[t + 2]].map((i) => [pos.getX(i), pos.getY(i), pos.getZ(i)]);
    const u = sub(q, p), v = sub(r, p), h = cross(to, v), det = dot(u, h);
    if (det < 1e-12) continue; // turned away
    const s = sub(from, p), b = dot(s, h) / det, k = cross(s, u), c = dot(to, k) / det, far = dot(v, k) / det;
    if (b >= -1e-9 && c >= -1e-9 && b + c <= 1 + 1e-9 && far > 0 && far < nearest) { nearest = far; role = geo.getAttribute('aRole').getX(at[t]); }
  }
  return role;
}
const range = (from, to, step) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
// every look of a list of rays that shows what it should not, told in words
const faults = (list) => assert.deepEqual(list.slice(0, 5), [], `${list.length} rays`);
const ARMS = [PART.upperArmL, PART.foreArmL, PART.upperArmR, PART.foreArmR];

test('no scalp shows through hair or a hat, seen from behind', () => {
  const bad = [];
  for (const level of [0, 1]) {
    for (const head of Object.values(HEAD)) {
      for (const az of range(140, 220, 10)) {
        for (const el of [0, 15, 30, 45]) {
          for (const y of range(0.920, 0.990, 0.004)) {
            for (const x of range(-0.016, 0.016, 0.008)) {
              if (seen(figures[level], head, [x, y, 0.03], az, el) === ROLE.skin) bad.push(`level ${level} head ${head} az ${az} el ${el} at ${x.toFixed(3)} ${y.toFixed(3)}`);
            }
          }
        }
      }
    }
  }
  faults(bad);
});

test('there is a neck under the head, as wide at the jaw as a neck', () => {
  for (const level of [0, 1]) {
    for (const y of [0.854, 0.866]) {
      for (const [az, x, z] of [[0, -0.016, 0], [0, 0.016, 0], [180, -0.016, 0], [180, 0.016, 0], [90, 0, -0.004], [90, 0, 0.018]]) {
        const role = seen(figures[level], HEAD.short, [x, y, z], az);
        assert.ok(role === ROLE.skin || (role === ROLE.top && y < 0.86), `level ${level}, az ${az}, at ${x} ${y} ${z}: ${role}`);
      }
    }
  }
});

test('from the side the face shows past the hood, and from in front there is no sky inside it', () => {
  for (const level of [0, 1]) {
    for (const az of [90, 270]) {
      for (const y of [0.915, 0.930, 0.945]) assert.equal(seen(figures[level], HEAD.hood, [0, y, -0.046], az), ROLE.skin, `level ${level}, az ${az}, y ${y}`);
    }
    const bad = [];
    for (const az of [-20, 0, 20]) {
      for (const y of range(0.900, 0.960, 0.005)) {
        for (const x of range(-0.048, 0.048, 0.002)) if (seen(figures[level], HEAD.hood, [x, y, -0.02], az) === -1) bad.push(`level ${level} az ${az} at ${x.toFixed(3)} ${y.toFixed(3)}`);
      }
    }
    faults(bad);
  }
});

test('a hood is round on top and comes down to the shoulders', () => {
  for (const level of [0, 1]) {
    const pos = figures[level].getAttribute('position'), opt = figures[level].getAttribute('aOpt');
    const ys = [];
    for (let i = 0; i < pos.count; i++) if (opt.getX(i) === OPT.head + HEAD.hood) ys.push(pos.getY(i));
    assert.ok(Math.min(...ys) < 0.85 && Math.max(...ys) < 1.02, `level ${level}: ${Math.min(...ys)} to ${Math.max(...ys)}`);
  }
});

test('bob and long hair cover the ears', () => {
  const bad = [];
  for (const head of [HEAD.bob, HEAD.long]) {
    for (const az of [90, 270, 100, 260]) {
      for (const y of range(0.914, 0.944, 0.003)) {
        for (const z of range(0.001, 0.011, 0.002)) if (seen(figures[0], head, [0, y, z], az) === ROLE.skin) bad.push(`head ${head} az ${az} at y ${y.toFixed(3)} z ${z.toFixed(3)}`);
      }
    }
  }
  faults(bad);
});

test('long hair lies over the back, a hood lying under it', () => {
  const bad = [];
  for (const az of [150, 180, 210]) {
    for (const y of range(0.770, 0.820, 0.005)) {
      for (const x of range(-0.014, 0.014, 0.004)) {
        if (seen(figures[0], HEAD.long, [x, y, 0.07], az, 12) !== ROLE.hair) bad.push(`az ${az} at ${x.toFixed(3)} ${y.toFixed(3)}`);
      }
    }
  }
  faults(bad);
});

test('the trousers stay inside the hem of the top', () => {
  const bad = [];
  for (const level of [0, 1, 2]) {
    for (const az of range(0, 350, 10)) {
      for (const y of [0.497, 0.505, 0.513]) {
        for (const off of range(-0.096, 0.096, 0.004)) {
          const a = az * Math.PI / 180;
          if (seen(figures[level], HEAD.short, [off * Math.cos(a), y, off * Math.sin(a)], az, 0, 0, ARMS) === ROLE.trousers) bad.push(`level ${level} az ${az} y ${y} off ${off.toFixed(3)}`);
        }
      }
    }
  }
  faults(bad);
});

test('the sleeves grow out of the shoulders, not over them', () => {
  figures.forEach((geo, level) => {
    const pos = geo.getAttribute('position'), part = geo.getAttribute('aPart');
    for (let i = 0; i < pos.count; i++) {
      if (part.getX(i) !== PART.upperArmL && part.getX(i) !== PART.upperArmR) continue;
      if (pos.getY(i) > BODY.shoulderY - 0.012) assert.ok(Math.abs(pos.getX(i)) <= 0.122, `level ${level}: ${pos.getX(i)} at ${pos.getY(i)}`);
    }
  });
});

test('far off, hair shows on the brow and a hood frames the face', () => {
  for (const head of Object.values(HEAD)) {
    assert.notEqual(seen(figures[2], head, [0, 0.962, 0], 0), ROLE.skin, `head ${head}`);
  }
  for (const [head, role, y] of [[HEAD.hood, ROLE.top, 0.93], [HEAD.long, ROLE.hair, 0.88], [HEAD.bob, ROLE.hair, 0.91]]) {
    for (const x of [-0.047, 0.047]) assert.equal(seen(figures[2], head, [x, y, 0], 0), role, `head ${head} at ${x}`);
  }
});
