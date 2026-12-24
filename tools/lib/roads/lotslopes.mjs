// lotslopes.mjs: the ways down from a road to ground that is walked and driven on. A short slope of asphalt wherever a
// road or a junction ends at a car park and still stands over it: the ground of a car park is the asphalt that carries on,
// but its 4 m lattice has to lie under every road near by, and so cannot come up to each of them. And a landing at a
// crosswalk slopes down to the path it leads to. Bake only.
import { latticeHeight } from '../../../src/shared/heightfield.js';
import { ringArea } from '../../../src/shared/poly.js';
import { FLAG, SURFACE, edgeRuns, netToRoads, offsetPoint, roadSurface, sample, skirtWidth } from '../../../src/shared/road.js';

const STEP = 4;       // metres between the lattice's nodes
const LIP = 0.06;     // asphalt this little over the car park needs no slope
const LOOK = 0.1;     // metres past the end where that is asked
const FACING = 0.3;   // and where it is asked whether a car park lies there
const SECTION = 2;     // metres between the corners of its foot: the ground bends between them
const STEP_MOST = 0.3; // metres of height between a landing and the walk it leads to
const LEAST = 0.5, MOST = 4; // metres a slope may run out
const GRADE = 1 / 3;  // what a car takes at a kerb; steeper only where there is no room
const FOOT = 0.03;    // its foot goes this far under what it comes down to
const BURIED = 0.04;  // ground this far over a slope shows through it
const LAP = 0.07;     // metres a slope reaches in under a ribbon's end, and
const UNDER = 0.01;   // this far below it, so that rounding leaves no crack and the two never flicker
const FAN = [40, 80].map((a) => (a * Math.PI) / 180); // the ways out at a slope's side, from straight on
const SHORT = 0.3;    // metres: an end shorter than this is left
const ON_PATH = 0.02; // a landing's far end stays this far over the ground of the path
const BESIDE = 0.12;  // a surface this close beside a side closes it

// how far the ground stands over a polygon's surface at most
function groundOver({ p, y, t }, lattice) {
  const { minX, minZ, nx, nz } = lattice;
  let most = 0;
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = t.slice(i, i + 3).map((v) => [p[2 * v], p[2 * v + 1], y[v]]);
    for (let u = 0; u <= 6; u++) {
      for (let v = 0; u + v <= 6; v++) {
        const [px, pz, py] = [0, 1, 2].map((k) => a[k] + ((b[k] - a[k]) * u + (c[k] - a[k]) * v) / 6);
        most = Math.max(most, latticeHeight(lattice, nx, STEP, px - minX, pz - minZ, nz) - py);
      }
    }
  }
  return most;
}

// The far end of a landing that leads to no raised walk comes down to the ground, as far as no ground shows through it.
// Before the skirts, which follow it. -> how many
export function lowerLandings(junctions, walks, lattice) {
  const { minX, minZ, nx, nz } = lattice, raised = roadSurface({ edges: [], polys: [], walks: netToRoads({ edges: [] }, null, walks).walks });
  let count = 0;
  for (const j of junctions.list) {
    if (j.kind !== 'landing') continue;
    for (const p of j.polys) {
      const n = p.y.length, mouth = p.y.findIndex((_, v) => !p.free.includes(v));
      if (n !== 4 || mouth < 0) continue;
      const far = [(mouth + 2) % n, (mouth + 3) % n], was = far.map((v) => p.y[v]);
      if (far.some((v, i) => Math.abs(raised.heightAt(p.p[2 * v], p.p[2 * v + 1]) - was[i]) < STEP_MOST)) continue;
      const down = far.map((v, i) => Math.max(was[i] - latticeHeight(lattice, nx, STEP, p.p[2 * v] - minX, p.p[2 * v + 1] - minZ, nz) - ON_PATH, 0));
      for (let share = 1; share > 0.05; share -= 0.1) {
        far.forEach((v, i) => { p.y[v] = Math.round((was[i] - down[i] * share) * 100) / 100; });
        if (groundOver(p, lattice) <= 0) { count++; break; }
        far.forEach((v, i) => { p.y[v] = was[i]; });
      }
    }
  }
  return count;
}

// A ring and its triangles, turned the way every polygon of the roads is wound.
function wound(p, y, t) {
  if (ringArea(p) > 0) {
    const n = y.length, back = Array.from({ length: n }, (_, i) => n - 1 - i);
    p = back.flatMap((i) => [p[2 * i], p[2 * i + 1]]);
    y = back.map((i) => y[i]);
    t = t.map((i) => n - 1 - i);
  }
  const tris = [];
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = t.slice(i, i + 3), area = ringArea([a, b, c].flatMap((v) => [p[2 * v], p[2 * v + 1]]));
    if (Math.abs(area) > 1e-6) tris.push(...(area < 0 ? [a, b, c] : [a, c, b]));
  }
  return { p, y, t: tris };
}

// net.paved: { at(x, z) }, whether a car park or a paved area lies there. Adds the slopes to the junctions' list, as
// landings are, and takes away the skirts they replace. -> how many
export function slopeToLots(net, junctions, walks, lattice) {
  const { minX, minZ, nx, nz } = lattice, paved = net.paved;
  if (!paved) return 0;
  const surface = roadSurface(netToRoads(net, junctions, walks));
  // what a slope comes down to at (x, z): the ground, or what is built on it, below y
  const floor = (x, z, y) => Math.max(latticeHeight(lattice, nx, STEP, x - minX, z - minZ, nz), surface.heightAt(x, z, y - LIP));
  const facing = (x, z) => !!paved.at(x, z) && !(surface.heightAt(x, z, y0 + LIP) >= y0 - LIP);
  let y0 = 0;

  // how far the slope from (x, z, y) runs out along (ox, oz)
  const reach = (x, z, y, ox, oz) => {
    const down = (w) => y - floor(x + ox * w, z + oz * w, y) + FOOT;
    const buried = (w) => [0.2, 0.4, 0.6, 0.8].some((t) => floor(x + ox * w * t, z + oz * w * t, y) > y - down(w) * t + BURIED);
    for (const grade of [GRADE, 1, 3]) {
      for (let n = LEAST * 10; n <= MOST * 10; n++) if (down(n / 10) <= (n / 10) * grade && !buried(n / 10)) return n / 10;
    }
    return LEAST;
  };

  // The slope below one end of the asphalt: from a to b, each [x, z, y], and (ox, oz) the way out.
  const slope = (a, b, ox, oz, c) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < SHORT) return null;
    const at = (t) => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t);
    // where the end faces a car park, and how far it stands over it
    let stands = 0, faces = 0;
    const looks = Math.max(2, Math.ceil(L));
    for (let i = 0; i < looks; i++) {
      const [x, z, y] = at((i + 0.5) / looks);
      y0 = y;
      if (!facing(x + ox * FACING, z + oz * FACING)) continue;
      faces++;
      stands = Math.max(stands, y - floor(x + ox * LOOK, z + oz * LOOK, y));
    }
    if (2 * faces < looks || stands <= LIP) return null;
    // its foot: round the side at a, straight on from each part, and round the side at b
    const onGrid = (v) => Math.round(v * 10) / 10; // a record holds whole decimetres
    const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, parts = Math.max(1, Math.round(L / SECTION));
    const out = (turn) => [ox * Math.cos(turn) + ux * Math.sin(turn), oz * Math.cos(turn) + uz * Math.sin(turn)];
    const foot = (from, turn, w = null) => {
      const [dx, dz] = out(turn);
      w ??= reach(...from, dx, dz);
      const x = onGrid(from[0] + dx * w), z = onGrid(from[1] + dz * w);
      return [x, z, floor(x, z, from[2]) - FOOT];
    };
    // its head, let in under the asphalt between the two ends
    const head = Array.from({ length: parts + 1 }, (_, i) => {
      const [x, z, y] = at(i / parts), hx = x - ox * LAP, hz = z - oz * LAP;
      return i % parts ? [hx, hz, Math.max(Math.min(surface.heightAt(hx, hz, y + LIP), y), y - LIP) - UNDER] : [x, z, y];
    });
    // round a side only as far as the car park goes there
    const round = ([x, z], sign) => FAN.filter((f) => { const [dx, dz] = out(sign * f); return paved.at(x + dx * LEAST, z + dz * LEAST); });
    const atA = round(a, -1), atB = round(b, 1);
    const t = [], n = 2 * (parts + 1) + atA.length + atB.length, opposite = (i) => 2 * parts + 1 + atB.length - i;
    for (let i = 0; i < parts; i++) t.push(i, opposite(i), opposite(i + 1), i, opposite(i + 1), i + 1);
    for (let i = 0; i < atB.length; i++) t.push(parts, parts + 1 + i, parts + 2 + i);
    for (let i = 0; i < atA.length; i++) t.push(0, n - 1 - i, n - 2 - i);
    // each part as far as it needs, or if the ground shows through that, all as far: what it shows through least
    let best = null, least = Infinity;
    for (const w of [null, LEAST, 1, 2, 3, MOST]) {
      const across = head.map((_, i) => foot(at(i / parts), 0, w));
      const ring = [...head, ...atB.toReversed().map((f) => foot(b, f, w)), ...across.toReversed(), ...atA.map((f) => foot(a, -f, w))];
      const poly = wound(ring.flatMap((r) => [onGrid(r[0]), onGrid(r[1])]), ring.map((r) => r[2]), t);
      const shown = groundOver(poly, lattice);
      if (shown < least - 0.01) { best = poly; least = shown; }
      if (shown <= BURIED) break;
    }
    return { id: 0, c, ...best, free: [], skirt: [], fill: 'slope' };
  };

  const made = [];
  for (const j of junctions.list) {
    for (const p of j.polys) {
      if (p.deck || p.fill || j.kind === 'landing') continue;
      const n = p.p.length / 2, turn = ringArea(p.p) <= 0 ? 1 : -1, gone = new Set();
      for (let v = 0; v < n; v++) {
        const w = (v + 1) % n, a = [p.p[2 * v], p.p[2 * v + 1], p.y[v]], b = [p.p[2 * w], p.p[2 * w + 1], p.y[w]], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const poly = slope(a, b, (-(b[1] - a[1]) / L) * turn, ((b[0] - a[0]) / L) * turn, p.c);
        if (poly) { made.push(poly); gone.add(v); }
      }
      p.skirt = p.skirt.filter(([v]) => !gone.has(v));
    }
  }
  for (const e of netToRoads(net, junctions, walks).edges) {
    if (e.flags & FLAG.BRIDGE) continue;
    for (const run of edgeRuns(e)) {
      for (const [s, way] of [[run[0], -1], [run[1], 1]]) {
        if (!e.lot.some(([p, q]) => s + way * 0.1 >= p && s + way * 0.1 <= q)) continue;
        const q = sample(e.line, s), ox = q.tx * way, oz = q.tz * way;
        const [a, b] = [-q.hl, q.hr].map((off) => { const [x, z] = offsetPoint(q, off); return [x - ox * LAP, z - oz * LAP, q.y - UNDER]; });
        const poly = slope(a, b, ox, oz, e.flags & FLAG.GRAVEL ? SURFACE.GRAVEL : SURFACE.ASPHALT);
        if (poly) made.push(poly);
      }
    }
  }
  let id = Math.max(-1, ...junctions.list.flatMap((j) => j.polys.map((p) => p.id)));
  for (const poly of made) junctions.list.push({ id: junctions.list.length, kind: 'slope', nodes: [], arms: [], polys: [{ ...poly, id: ++id }] });
  return made.length;
}

// Last of all: a side of a junction or a slope that still stands open over the ground gets a skirt, where no road lies
// just below it. (The skirts themselves leave out the mouths, which mostly meet a ribbon or a slope.) -> how many
export function closeSides(net, junctions, walks, lattice) {
  const { minX, minZ, nx, nz } = lattice, surface = roadSurface(netToRoads(net, junctions, walks));
  const ground = (x, z) => latticeHeight(lattice, nx, STEP, x - minX, z - minZ, nz);
  let count = 0;
  for (const j of junctions.list) {
    for (const p of j.polys) {
      if (p.deck) continue;
      const n = p.y.length, turn = ringArea(p.p) <= 0 ? 1 : -1, have = new Set(p.skirt.map(([v]) => v));
      const side = (v) => {
        const w = (v + 1) % n, ax = p.p[2 * v], az = p.p[2 * v + 1], dx = p.p[2 * w] - ax, dz = p.p[2 * w + 1] - az, L = Math.hypot(dx, dz) || 1;
        const ox = (-dz / L) * turn, oz = (dx / L) * turn;
        return { L, ox, oz, at: (t, out) => [ax + dx * t + ox * out, az + dz * t + oz * out, p.y[v] + (p.y[w] - p.y[v]) * t] };
      };
      const open = (v) => {
        const s = side(v), looks = Math.max(3, Math.ceil(s.L));
        let stands = 0;
        for (let i = 0; i < looks && s.L >= SHORT; i++) {
          const [x, z, y] = s.at((i + 0.5) / looks, BESIDE), [fx, fz] = s.at((i + 0.5) / looks, LEAST * 0.8);
          if (y - Math.max(ground(x, z), surface.heightAt(x, z, y + LIP)) > LIP && surface.heightAt(fx, fz, y + LIP) < ground(fx, fz)) stands++;
        }
        return 3 * stands >= looks;
      };
      const added = Array.from({ length: n }, (_, v) => v).filter((v) => !have.has(v) && open(v));
      if (!added.length) continue;
      // each corner's drop to a foot under the ground, with the sides that meet there; deeper where the ground dips between
      const all = new Set([...have, ...added]), drop = new Array(n).fill(0);
      for (const [v, , y0, , y1] of p.skirt) { drop[v] = Math.max(drop[v], p.y[v] - y0); drop[(v + 1) % n] = Math.max(drop[(v + 1) % n], p.y[(v + 1) % n] - y1); }
      for (const v of added) {
        const w = (v + 1) % n, s = side(v), foot = (t) => {
          let d = 0;
          for (let i = 0; i < 4; i++) { const [x, z, y] = s.at(t, skirtWidth(d)); d = Math.max(y - ground(x, z) + FOOT, FOOT); }
          return d;
        };
        const looks = Math.max(1, Math.ceil(s.L / SECTION)), ends = [foot(0), foot(1)];
        let dip = 0;
        for (let i = 1; i < looks; i++) dip = Math.max(dip, foot(i / looks) - ends[0] - ((ends[1] - ends[0]) * i) / looks);
        drop[v] = Math.max(drop[v], ends[0] + dip);
        drop[w] = Math.max(drop[w], ends[1] + dip);
      }
      p.skirt = [...all].sort((a, b) => a - b).map((v) => { const w = (v + 1) % n; return [v, skirtWidth(drop[v]), p.y[v] - drop[v], skirtWidth(drop[w]), p.y[w] - drop[w]]; });
      count += added.length;
    }
  }
  return count;
}
