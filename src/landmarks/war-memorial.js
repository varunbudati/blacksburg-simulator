// war-memorial.js: the Pylons, the Memorial Court and the War Memorial Chapel under it, at the east end of the
// Drillfield. A memorial to people who died in service, modelled plainly: no names, words, dates, seals or lettering,
// and the carved figures are only simple stepped blocks. An original low-poly model, one vertex-coloured mesh in the
// shared material, with colours that are palette roles or mixes of them.
//
// It is modelled in its own frame, in world heights:
//   a  from the chapel door (the middle of the face that looks over the Drillfield) toward the road
//   b  to the south-east: on the left of someone at the road who looks in
// The court is a flat deck on a slope the ground cannot hold a wall in, so everything that stands at its edge runs down
// below the ground, and every deck lies above the ground under it. What could not be seen is kept plain.

import { lerp, low, hash, Mesh3, hokieStone, HOKIE_MIX } from './shared.js';

const OX = 141.15, OZ = -128.25, COS = 0.775, SIN = 0.632; // the axis runs 51 degrees off north
export const toWorld = (a, b) => [OX + COS * a + SIN * b, OZ - SIN * a + COS * b];
export const toLocal = (x, z) => [(COS * (x - OX) - SIN * (z - OZ)) / (COS * COS + SIN * SIN), (SIN * (x - OX) + COS * (z - OZ)) / (COS * COS + SIN * SIN)];

// ---- Levels, in world metres ----------------------------------------------------------------------------------------
export const COURT = 9.4;                    // the Memorial Court: three steps above the ground at the road end
export const TERRACE = COURT - 0.6;          // the lower terrace on the chapel roof: four steps down
export const FORECOURT = 4.06;               // the chapel floor and the paving in front of its door
const PARAPET = COURT - 0.1;                 // the top of the coping round the lower terrace

// ---- The plan --------------------------------------------------------------------------------------------------------
// The pylons of one row, from the road end: a, and the b of the end toward the court and of the outer end. The other
// row is the same at -b.
const PYLONS = [[20.4, 8, 10.8], [15.75, 7.25, 10.05], [11.1, 6.45, 9.3], [6.45, 5.75, 8.6]];
const PYLON_TOP = 8.65, TOP_FALL = 0.15, BATTER = 0.2;
// The low walls between the pylons stand on this line.
const wallB = a => 7 + ((9.6 - 7) * (a - 6)) / 14;
const WALL = 0.45;                           // how thick the low walls are
// The chapel block, which the lower terrace is the roof of: its half width at a.
const blockHalf = a => 6.3 + (0.7 * a) / 6;
// The front steps are arcs of circles about (ARC.a, 0); the court ends on the first. Each step goes FRONT.tread further
// out and FRONT.end further round the sides. Three risers lead up across the whole front: two treads, then the apron.
// The steps at the ends of the terrace go on down until they meet the ground.
const ARC = { a: -9, r: 35 }, FRONT = { treads: 2, tread: 0.7, end: 0.3, rise: 0.15, half: 13.6 }, END_STEPS = 11;
const END_FROM = 20;                         // the terrace is wider than the rows from here
const FRONT_EDGE = 33;                       // the gravel apron runs out to here
// The side stairs: the middle of each, as |b|, along a; their half width and the width of the kerb walls; their height.
const STAIR_PATH = [[-5, 10.4], [15.3, 12.9], [20, 12.25], [21, 12.25]];
const STAIR_HALF = 1.2, KERB = 0.25;
const STAIR_LEVELS = [[-5, FORECOURT], [-3.2, 4.75], [-1.4, 4.75], [0.4, 5.44], [2.6, 5.44], [6.2, 6.7], [8.4, 6.7], [11.9, 7.85], [15.3, 7.85], [20, COURT]];
const DOOR = { half: 1.1, high: 3, surround: 2.05, spring: 3.2, apex: 3.5, deep: 0.35 };

const between = (table, a) => {
  if (a <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [a0, v0] = table[i - 1], [a1, v1] = table[i];
    if (a <= a1) return lerp(v0, v1, (a - a0) / (a1 - a0));
  }
  return table[table.length - 1][1];
};
const stairB = a => between(STAIR_PATH, a);

// Plan points [a, b] as a world ring.
const ringOf = plan => plan.flatMap(([a, b]) => toWorld(a, b));

// ---- What follows the ground ----------------------------------------------------------------------------------------

// The steps, stairs and ramps, worked out once from the ground: the drawing, the walls and the walked surfaces use the
// same numbers.
function layout(heightAt) {
  const G = (a, b) => heightAt(...toWorld(a, b));
  // the highest and the lowest ground over a four-cornered patch
  const sample = (pts, pick) => {
    let out = null;
    for (let i = 0; i <= 6; i++) {
      for (let j = 0; j <= 6; j++) {
        const at = k => lerp(lerp(pts[0][k], pts[1][k], i / 6), lerp(pts[3][k], pts[2][k], i / 6), j / 6);
        const h = G(at(0), at(1));
        out = out === null ? h : pick(out, h);
      }
    }
    return out;
  };

  // Where step k ends at the side: a point on its arc; past the last tread the steps at the ends run straight out.
  const radius = k => ARC.r + FRONT.tread * k, sideB = k => FRONT.half + FRONT.end * k;
  const corner = k => [ARC.a + Math.sqrt(radius(Math.min(k, FRONT.treads)) ** 2 - sideB(Math.min(k, FRONT.treads)) ** 2), sideB(k)];
  const onArc = (k, t) => {
    const r = radius(k), most = Math.asin(sideB(k) / r), angle = lerp(-most, most, t);
    return [ARC.a + r * Math.cos(angle), r * Math.sin(angle)];
  };

  // Steps: a row of cells for each step k, each cell four plan corners [inner, inner, outer, outer] with the height
  // `from` of its inner edge, `h` of its outer, and `level`, the height each corner is drawn at. A step is drawn level;
  // where the ground is higher it lies on that. Neighbouring cells share corners, so they meet without a gap or a drop.
  const flight = (cells, count, steps, meet) => {
    const out = [];
    for (let k = 1; k <= steps; k++) {
      const height = COURT - FRONT.rise * k;
      const row = [];
      for (let j = 0; j < count; j++) {
        const pts = cells(k, j);
        const before = k > 1 ? out[k - 2][j].h : [COURT, COURT];
        // the inner edge is the outer edge of the step before
        const from = k > 1 ? [before[1], before[0]] : before;
        // the last step at the ends comes down to the ground itself
        const h = [pts[2], pts[3]].map(p => Math.min(COURT, Math.max(k === meet ? -Infinity : height, G(...p) + 0.06)));
        const ground = sample(pts, Math.max);
        // drawn as a level tread where that clears the ground, and as the walked slope where it does not
        const tread = Math.min(...h) > ground + 0.005 && Math.abs(h[0] - h[1]) < 1e-6;
        const level = tread ? [h[1], h[0], h[0], h[1]] : [from[0], from[1], h[0], h[1]];
        row.push({ pts, from, h, level, stone: height > ground + 0.01 });
      }
      out.push(row);
    }
    return out;
  };
  const FRONT_CELLS = 16;
  const frontSteps = flight((k, j) => [onArc(k - 1, j / FRONT_CELLS), onArc(k - 1, (j + 1) / FRONT_CELLS), onArc(k, (j + 1) / FRONT_CELLS), onArc(k, j / FRONT_CELLS)], FRONT_CELLS, FRONT.treads);
  const END_CELLS = 3;
  const endSteps = [1, -1].map(s => flight((k, j) => {
    const at = (i, t) => [lerp(END_FROM, corner(i)[0], t), s * sideB(i)];
    return [at(k - 1, j / END_CELLS), at(k - 1, (j + 1) / END_CELLS), at(k, (j + 1) / END_CELLS), at(k, j / END_CELLS)];
  }, END_CELLS, END_STEPS, END_STEPS));

  // The gravel apron: from the foot of the lowest front step, and from the fronts of the end steps that reach past it,
  // down to the ground at the front edge. Its inner edge takes the heights of what it meets.
  const [south, north] = endSteps, past = rows => rows.slice(FRONT.treads).map(row => row[END_CELLS - 1]);
  const foot = COURT - FRONT.rise * (FRONT.treads + 1);
  const inner = [
    ...past(north).reverse().map(c => [c.pts[2], c.pts[1], c.level[2], c.level[1]]),
    ...frontSteps[FRONT.treads - 1].map(c => [c.pts[3], c.pts[2], Math.min(c.h[1], foot), Math.min(c.h[0], foot)]),
    ...past(south).map(c => [c.pts[1], c.pts[2], c.level[1], c.level[2]]),
  ];
  const out = p => [FRONT_EDGE, p[1] * 1.006];
  const APRON_RUNS = 6;
  const apron = [];
  for (const [p, q, hp, hq] of inner) {
    const lay = (from, h, f) => {
      const pt = [lerp(from[0], out(from)[0], f), lerp(from[1], out(from)[1], f)];
      // far enough over the ground that no crease in it comes through between two corners
      return [pt, f === 0 ? h : Math.max(G(...pt) + 0.085, lerp(h, G(...out(from)) + 0.05, f))];
    };
    for (let i = 1; i <= APRON_RUNS; i++) {
      const corners = [lay(p, hp, (i - 1) / APRON_RUNS), lay(q, hq, (i - 1) / APRON_RUNS), lay(q, hq, i / APRON_RUNS), lay(p, hp, i / APRON_RUNS)];
      apron.push({ pts: corners.map(c => c[0]), level: corners.map(c => c[1]) });
    }
  }

  // The side stairs: points along each, with a height that never falls on the way up and stays above the ground.
  const stairs = [1, -1].map(s => {
    const at = [];
    for (let i = 1; i < STAIR_LEVELS.length; i++) {
      const [a0, h0] = STAIR_LEVELS[i - 1], [a1, h1] = STAIR_LEVELS[i];
      const rising = h1 - h0 > 0.01, pieces = Math.max(1, Math.ceil((a1 - a0) / 1.9));
      for (let j = i === 1 ? 0 : 1; j <= pieces; j++) {
        const a = lerp(a0, a1, j / pieces);
        at.push({ a, h: lerp(h0, h1, j / pieces), flat: !rising && j > 0 });
      }
    }
    for (let i = 0; i < at.length; i++) {
      const p = at[i];
      let ground = -Infinity;
      for (let t = -1; t <= 1; t += 0.25) ground = Math.max(ground, G(p.a, s * (stairB(p.a) + t * (STAIR_HALF + KERB))));
      p.h = Math.min(COURT, Math.max(p.h, ground + 0.04, i ? at[i - 1].h : p.h));
    }
    return { s, at };
  });

  // At the foot of each stair a level landing as wide as the stair, and a ramp from it down to the mapped walk.
  const ramps = [1, -1].map(s => {
    const [a0, a1] = [LANDING.ramp, LANDING.from];
    const g = b => Math.min(FORECOURT, G(a0, s * b) + 0.02);
    return { s, pts: [[a1, s * LANDING.in], [a1, s * LANDING.out], [a0, s * LANDING.out], [a0, s * LANDING.in]], level: [FORECOURT, FORECOURT, g(LANDING.out), g(LANDING.in)] };
  });

  // The low walls out toward the road corners, on the lawn, each a run of pieces with a top over its own ground.
  const corners = [1, -1].flatMap(s => {
    const inner = [[26.5, 17.4], [29.2, 18], [31.4, 19.2]], outer = [[26.35, 17.85], [29, 18.45], [31.1, 19.6]];
    return [0, 1].map(i => {
      const plan = [inner[i], inner[i + 1], outer[i + 1], outer[i]].map(([a, b]) => [a, s * b]);
      return { plan, top: sample(plan, Math.max) + 0.9 };
    });
  });

  return { G, sample, frontSteps, endSteps, apron, stairs, ramps, corners };
}

// The quads of the stair's kerb walls: for each side of each stair, piece by piece, with the height at both ends.
function kerbs({ stairs }) {
  const out = [];
  for (const { s, at } of stairs) {
    for (const way of [-1, 1]) {
      for (let i = 1; i < at.length; i++) {
        const p = at[i - 1], q = at[i];
        const edge = (a, more) => [a, s * (stairB(a) + way * (STAIR_HALF + more))];
        out.push({ s, way, p, q, plan: [edge(p.a, 0), edge(q.a, 0), edge(q.a, KERB), edge(p.a, KERB)] });
      }
    }
  }
  return out;
}

// The beds against the chapel on both sides of the way to its door, out to the stair. The ground rises above the paving
// toward the north-west corner, so the bed on that side comes further out than the other.
const BED_FRONT = [-3.7, -4.8]; // south-east, north-west
const bed = s => {
  const front = BED_FRONT[s > 0 ? 0 : 1], out = a => stairB(Math.max(a, -5)) - STAIR_HALF - KERB - 0.02;
  return [[front, s * 3.2], [front, s * out(front)], [-5 > front ? -5 : front, s * out(-5 > front ? -5 : front)], [0, s * out(0)], [0, s * 3.2]];
};
const rect = (a0, a1, b0, b1) => [[a0, b0], [a1, b0], [a1, b1], [a0, b1]];
const PLATFORM = rect(5.6, 9, -1.7, 1.7);
// The landings at the feet of the stairs: from and to along a, where their ramps reach the walk, and across |b|.
const LANDING = { ramp: -10.2, from: -7, to: -5, in: 9, out: 11.85 };
const LANDING_KERB = s => rect(-9.4, -5, s * LANDING.out, s * (LANDING.out + 0.2));
const BENCHES = [1, -1].map(s => rect(-5.2, -3.5, s * 2.55, s * 3.05));
// The returns of the front wall run back as far as the landings, between the paving and the ramps.
const WALL_HIGH = 0.45;
const FRONT_WALL = [rect(-12.4, -11.95, -9, 9), rect(-11.95, LANDING.from, 8.6, 9), rect(-11.95, LANDING.from, -9, -8.6)];
// The wall that closes the back of the steps at the end of the terrace, in three pieces that step down with them.
const END_BACK = s => {
  const from = stairB(END_FROM - 0.35) + STAIR_HALF + KERB, to = FRONT.half + FRONT.end * END_STEPS;
  return [0, 1, 2].map(i => {
    const b0 = lerp(from, to, i / 3), b1 = lerp(from, to, (i + 1) / 3);
    const step = Math.max(0, Math.floor((b0 - FRONT.half) / FRONT.end));
    return { plan: rect(END_FROM - 0.35, END_FROM, s * b0, s * b1), top: COURT - FRONT.rise * step + 0.45 };
  });
};
const pylonPlan = (s, [a, inner, outer]) => [[a - 0.5, s * inner], [a + 0.25, s * inner], [a + 0.5, s * outer], [a - 0.5, s * outer]];
// The road face of a pylon is a little out of square: its a at this b.
const roadFace = (b, [a, inner, outer]) => a + 0.25 + (0.25 * (Math.abs(b) - inner)) / (outer - inner);
// The wall between pylon i and the one before it on the road side.
const courtWall = (s, i) => {
  const near = PYLONS[i + 1], far = PYLONS[i], drill = far[0] - 0.5;
  let from = near[0] + 0.375;
  for (let k = 0; k < 3; k++) from = roadFace(wallB(from) - WALL / 2, near);
  return [[from, s * (wallB(from) - WALL)], [drill, s * (wallB(drill) - WALL)], [drill, s * wallB(drill)], [from, s * wallB(from)]];
};
// The parapet of the lower terrace: the face over the chapel door, and a return on each side as far as the pylon.
const PARAPET_WIDE = 0.35;
const faceWall = () => [[0, -blockHalf(0)], [PARAPET_WIDE, -blockHalf(PARAPET_WIDE)], [PARAPET_WIDE, blockHalf(PARAPET_WIDE)], [0, blockHalf(0)]];
const BLOCK_END = PYLONS[3][0] - 0.5;
const returnWall = s => [PARAPET_WIDE, BLOCK_END].flatMap((a, i) => (i ? [[a, s * blockHalf(a)], [a, s * (blockHalf(a) - PARAPET_WIDE)]] : [[a, s * (blockHalf(a) - PARAPET_WIDE)], [a, s * blockHalf(a)]]));

// ---- Walls, surfaces and the arrival --------------------------------------------------------------------------------

function collision({ heightAt }) {
  const L = layout(heightAt), rings = [];
  for (const s of [1, -1]) {
    for (const p of PYLONS) rings.push(ringOf(pylonPlan(s, p)));
    for (let i = 0; i < 3; i++) rings.push(low(ringOf(courtWall(s, i)), COURT + 0.8, COURT - 1.2));
    rings.push(low(ringOf(returnWall(s)), PARAPET, TERRACE - 1));
    rings.push(low(ringOf(bed(s)), FORECOURT + 1.3));
    for (const { plan, top } of END_BACK(s)) rings.push(low(ringOf(plan), top, top - 2.4));
    rings.push(low(ringOf(LANDING_KERB(s)), FORECOURT + 0.3));
  }
  rings.push(low(ringOf(faceWall()), PARAPET, TERRACE - 1));
  rings.push(low(ringOf(PLATFORM), COURT + 1.25, TERRACE - 1));
  for (const plan of BENCHES) rings.push(low(ringOf(plan), FORECOURT + 0.45));
  for (const plan of FRONT_WALL) rings.push(low(ringOf(plan), FORECOURT + WALL_HIGH + 0.08));
  for (const { plan, top } of L.corners) rings.push(low(ringOf(plan), top));
  for (const { plan, p, q } of kerbs(L)) rings.push(low(ringOf(plan), q.h + 0.98, p.h - 1));
  return rings;
}

// The plane through three points [a, b, h], as [px, pz, c] with the height px * x + pz * z + c.
function planeOf(p, q, r) {
  const [x0, z0] = toWorld(p[0], p[1]), [x1, z1] = toWorld(q[0], q[1]), [x2, z2] = toWorld(r[0], r[1]);
  const ux = x1 - x0, uz = z1 - z0, uh = q[2] - p[2], vx = x2 - x0, vz = z2 - z0, vh = r[2] - p[2];
  const det = ux * vz - uz * vx;
  const px = (uh * vz - uz * vh) / det, pz = (ux * vh - uh * vx) / det;
  return [px, pz, p[2] - px * x0 - pz * z0];
}
const deck = (plan, plane) => ({ ring: ringOf(plan), plane });
const flat = (plan, h) => deck(plan, [0, 0, h]);
// A surface over [a, b, h] corners, flat or not: cut into triangles.
const sheet = corners => corners.slice(2).flatMap((r, i) => {
  const p = corners[0], q = corners[i + 1];
  const area = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return Math.abs(area) < 1e-6 ? [] : [deck([p, q, r].map(([a, b]) => [a, b]), planeOf(p, q, r))];
});

// The outline of the court deck: between the walls to where the terrace widens, then round the front edge.
function courtPlan({ frontSteps }) {
  const edge = [frontSteps[0][0].pts[0], ...frontSteps[0].map(c => c.pts[1])];
  return [[6, -wallB(6)], [END_FROM, -wallB(END_FROM)], [END_FROM, -FRONT.half], ...edge, [END_FROM, FRONT.half], [END_FROM, wallB(END_FROM)], [6, wallB(6)]];
}

function surfaces({ heightAt }) {
  const L = layout(heightAt), out = [];
  out.push(flat(courtPlan(L), COURT));
  out.push(flat([[0, -blockHalf(0)], [5.1, -blockHalf(5.1)], [5.1, blockHalf(5.1)], [0, blockHalf(0)]], TERRACE));
  out.push(...sheet([[5.1, -blockHalf(5.1), TERRACE], [6, -blockHalf(6), COURT], [6, blockHalf(6), COURT], [5.1, blockHalf(5.1), TERRACE]]));
  for (const rows of [L.frontSteps, ...L.endSteps]) {
    for (const row of rows) for (const { pts: [p, q, r, t], from, h } of row) out.push(...sheet([[...p, from[0]], [...q, from[1]], [...r, h[0]], [...t, h[1]]]));
  }
  for (const { pts, level } of L.apron) out.push(...sheet(pts.map((p, i) => [...p, level[i]])));
  for (const { s, at } of L.stairs) {
    for (let i = 1; i < at.length; i++) {
      const p = at[i - 1], q = at[i];
      const edge = (e, way) => [e.a, s * (stairB(e.a) + way * (STAIR_HALF + KERB / 2)), e.h];
      out.push(...sheet([edge(p, -1), edge(q, -1), edge(q, 1), edge(p, 1)]));
    }
  }
  out.push(flat(rect(-11.95, 0, -9, 9), FORECOURT));
  for (const s of [1, -1]) out.push(flat(rect(LANDING.from, LANDING.to, s * LANDING.in, s * LANDING.out), FORECOURT));
  for (const { pts, level } of L.ramps) out.push(...sheet(pts.map((p, i) => [...p, level[i]])));
  return out;
}

// At the road end, a little to one side of the axis so that the figure does not stand before the cenotaph, looking
// along it toward the Drillfield: just out from the foot of the front steps, where all eight carved faces are in the view.
// A narrow screen sees much less to the sides, so the arrival there is further back, on the walk along the road.
const ARRIVE = { wide: [28.4, 2.5], narrow: [34.6, 2.8] };
const spawn = ({ aspect = 16 / 9 } = {}) => {
  const [x, z] = toWorld(...ARRIVE[aspect < 1 ? 'narrow' : 'wide']);
  return { x, z, yaw: Math.atan2(-COS, -SIN) };
};

// ---- The mesh --------------------------------------------------------------------------------------------------------

// The frame of shared.js has u along the front and d back into it: here u is a and d is -b.
const FRAME = { ox: OX, oz: OZ, cos: COS, sin: SIN, y0: 0 };
const at = ([a, b], h) => [a, h, -b];
const UP = [0, 1, 0];
// A direction [a, b] in the plan, and up, as the mesh wants it.
const way = (a, b, up = 0) => { const l = Math.hypot(a, b, up) || 1; return [a / l, up / l, -b / l]; };
const middle = plan => plan.reduce(([a, b], p) => [a + p[0] / plan.length, b + p[1] / plan.length], [0, 0]);

function colours(THREE, palette) {
  const c = v => new THREE.Color(v);
  const mix = (a, b, t) => c(a).lerp(c(b), t);
  const dim = (v, k) => c(v).multiplyScalar(k);
  const lime = mix(palette.trim, palette.wallAlt, 0.42);    // warm, pale limestone
  const rock = hokieStone(THREE, palette);                  // the campus's grey stone, rock-faced
  const slate = t => mix(palette.base, palette.roof, t).lerp(c(palette.skyMid), 0.1);
  const gold = mix(palette.accent2, palette.leaf[0], 0.45); // golden-brown wood
  return {
    lime, rock, dark: rock.map(v => v.clone().multiplyScalar(0.8)), // the low walls: the same stone, a shade darker
    coping: mix(palette.trim, palette.wall, 0.18), granite: mix(palette.trim, palette.base, 0.2), riser: mix(palette.trim, palette.base, 0.62),
    flags: [slate(0.22), slate(0.02).multiplyScalar(1.08), slate(0.45)],
    apron: mix(palette.steps, palette.trunk, 0.5), concrete: mix(palette.paving, palette.base, 0.32), concreteDim: mix(palette.paving, palette.base, 0.55), stairRiser: mix(palette.base, palette.roof, 0.2),
    cenotaph: dim(mix(palette.roof, palette.trunk, 0.15), 0.42), vein: mix(palette.roof, palette.wallRose, 0.5),
    door: gold.clone().multiplyScalar(0.76), panel: gold.clone().multiplyScalar(0.95), doorShade: gold.clone().multiplyScalar(0.5),
    figure: lime.clone().multiplyScalar(1.13),
    black: dim(palette.roof, 0.3), metal: dim(palette.roof, 0.55), hedge: dim(palette.needle, 0.62), soil: dim(palette.trunk, 0.6), plants: mix(palette.needle, palette.grass, 0.35),
  };
}
const shaded = (colour, spread, n) => colour.clone().multiplyScalar(1 - spread / 2 + spread * n);

// A flat face in courses of blocks. point(t, h) is the mesh point a share t across it at height h; `top(t)` closes the
// last course where the face's top slopes.
function courses(M, point, out, h0, h1, { width, course, length, tones, key, spread = 0.1, mix = HOKIE_MIX, top = null }) {
  const n = Math.max(1, Math.round((h1 - h0) / course));
  for (let j = 0; j < n; j++) {
    const lo = lerp(h0, h1, j / n), hi = lerp(h0, h1, (j + 1) / n), last = j === n - 1 && top;
    const count = Math.max(1, Math.round(width / length));
    let t = 0;
    for (let i = 0; i < count; i++) {
      const next = i === count - 1 ? 1 : (i + 0.7 + 0.6 * hash(i, j, key)) / count;
      let pick = hash(j, i, key + 11), which = 0;
      while (which < tones.length - 1 && pick >= mix[which]) pick -= mix[which++];
      const tone = shaded(tones[which], spread, hash(i + 3, j, key));
      M.poly([point(t, lo), point(next, lo), point(next, last ? top(next) : hi), point(t, last ? top(t) : hi)], out, tone);
      t = next;
    }
  }
}

// An upright solid over a convex plan, from h0 to h1: its sides in courses and a flat top in `cap`.
function solid(M, plan, h0, h1, { tones, course = 0.5, length = 1, spread, cap, key = 1 }) {
  const [ca, cb] = middle(plan);
  for (let i = 0; i < plan.length; i++) {
    const p = plan[i], q = plan[(i + 1) % plan.length], da = q[0] - p[0], db = q[1] - p[1], width = Math.hypot(da, db);
    if (width < 0.02) continue;
    let na = db, nb = -da;
    if (na * (p[0] + da / 2 - ca) + nb * (p[1] + db / 2 - cb) < 0) { na = -na; nb = -nb; }
    courses(M, (t, h) => at([p[0] + da * t, p[1] + db * t], h), way(na, nb), h0, h1,
      { width, course, length, tones, spread, key: key + i + Math.round(p[0] * 7 + p[1] * 13) });
  }
  if (cap) M.poly(plan.map(p => at(p, h1)), UP, cap);
}
const block = (M, plan, h0, h1, colour) => solid(M, plan, h0, h1, { tones: [colour], course: h1 - h0, length: 99, spread: 0, cap: colour });
// A plan pushed out by `by` all round, for a coping that overhangs.
const grown = (plan, by) => {
  const [ca, cb] = middle(plan);
  return plan.map(([a, b]) => [a + Math.sign(a - ca) * by, b + Math.sign(b - cb) * by]);
};
// A low wall from under the ground up to `top`, the coping included.
function wall(M, C, plan, h0, top, tones, over = 0.06) {
  solid(M, plan, h0, top - 0.14, { tones, course: 0.36, length: 0.7, spread: 0.14 });
  const wide = grown(plan, over);
  block(M, wide, top - 0.14, top, C.coping);
  M.poly(wide.map(p => at(p, top - 0.14)), [0, -1, 0], C.coping);
}

// One pylon: a tall plain slab, square to the axis where it looks at the Drillfield, its outer end leaning in a little
// and its top falling a little toward that end.
function pylon(M, C, s, spec, foot, number) {
  const [a, inner, outer] = spec, drill = a - 0.5;
  const top = COURT + PYLON_TOP;
  const end = h => outer - (h > COURT ? (BATTER * (h - COURT)) / PYLON_TOP : 0); // the outer end at height h
  const outTop = end(top - TOP_FALL), outFace = h => roadFace(end(h), spec);
  const style = { course: 0.62, length: 1.25, tones: [C.lime], spread: 0.11 };
  for (const [face, key] of [[b => drill, 1], [b => roadFace(b, spec), 2]]) {
    const b = (t, h) => lerp(inner, end(h), t);
    const point = (t, h) => at([face(b(t, h)), s * b(t, h)], h);
    const out = key === 1 ? way(-1, 0) : way(outer - inner, -0.25 * s);
    const shared = { ...style, width: outer - inner, key: number * 10 + key };
    courses(M, point, out, foot, COURT, shared);
    courses(M, point, out, COURT, top - TOP_FALL, shared);
    M.poly([point(0, top - TOP_FALL), point(1, top - TOP_FALL), point(0, top)], out, C.lime);
  }
  // the end toward the court, plumb, and the outer end
  const innerPoint = (t, h) => at([lerp(drill, a + 0.25, t), s * inner], h);
  courses(M, innerPoint, way(0, -s), foot, top, { ...style, width: 0.75, key: number * 10 + 3 });
  const outerPoint = (t, h) => at([lerp(drill, outFace(h), t), s * end(h)], h);
  courses(M, outerPoint, way(0, s), foot, COURT, { ...style, width: 1, key: number * 10 + 4 });
  courses(M, outerPoint, way(0, s, BATTER / PYLON_TOP), COURT, top - TOP_FALL, { ...style, width: 1, key: number * 10 + 4 });
  M.poly([at([drill, s * inner], top), at([a + 0.25, s * inner], top), at([outFace(top - TOP_FALL), s * outTop], top - TOP_FALL), at([drill, s * outTop], top - TOP_FALL)], way(0, s * TOP_FALL, outTop - inner), shaded(C.lime, 0, 0));
}

// The carving on a pylon's road face: a shallow ledge, and on it one calm standing form, or two side by side. Each is
// one continuous shape with chamfered edges that narrows upward, in the pylon's own stone and only a little lighter.
// [height above the court, half width, depth] from the feet to the crown.
const FORM = [[1.07, 0.29, 0.17], [1.5, 0.27, 0.18], [2.05, 0.26, 0.17], [2.42, 0.31, 0.19], [2.62, 0.25, 0.16], [2.74, 0.12, 0.13], [2.9, 0.15, 0.16], [3.06, 0.11, 0.13], [3.12, 0.05, 0.08]];
function relief(M, C, s, spec, pair) {
  const [a, inner, outer] = spec, length = Math.hypot(0.25, outer - inner);
  const face = { // as in shared.js: s along it, h up, p out of it
    at: (t, h, p = 0) => {
      const u = a + 0.25 + (0.25 * t + (outer - inner) * p) / length;
      const b = s * (inner + ((outer - inner) * t - 0.25 * p) / length);
      return at([u, b], h);
    },
    out: way(outer - inner, -0.25 * s), along: way(0.25, (outer - inner) * s),
  };
  const wide = pair ? 1.12 : 0.6, from = 0.24, mid = from + wide / 2;
  M.block(face, from - 0.06, from + wide + 0.06, COURT + 0.95, COURT + 1.07, 0, 0.28, C.figure);
  M.block(face, from - 0.03, from + wide + 0.03, COURT + 0.9, COURT + 0.95, 0, 0.2, C.lime.clone().multiplyScalar(0.72)); // the shadow under it
  const towards = (x, y) => face.along.map((v, i) => v * x + face.out[i] * y);
  const figure = (c, scale) => {
    // the section at one height, round the front from one side to the other: [across, out]
    const ring = ([h, half, deep]) => [[-half, 0], [-half, deep * 0.5], [-half * 0.5, deep], [half * 0.5, deep], [half, deep * 0.5], [half, 0]]
      .map(([x, p]) => face.at(c + x * scale, COURT + h, p));
    const sides = [towards(-1, 0), towards(-0.6, 0.8), face.out, towards(0.6, 0.8), towards(1, 0)];
    const tones = [0.8, 0.9, 1, 0.9, 0.8];
    for (let i = 1; i < FORM.length; i++) {
      const lower = ring(FORM[i - 1]), upper = ring(FORM[i]);
      sides.forEach((out, k) => M.poly([lower[k], lower[k + 1], upper[k + 1], upper[k]], out, C.figure.clone().multiplyScalar(tones[k])));
    }
    M.poly(ring(FORM[0]), [0, -1, 0], C.figure);
    M.poly(ring(FORM[FORM.length - 1]), [0, 1, 0], C.figure);
  };
  if (pair) { figure(mid - 0.29, 0.92); figure(mid + 0.29, 0.92); }
  else figure(mid, 1);
}

// The two small square openings high on the Drillfield face of the three pylons nearest the road.
function openings(M, C, s, [a, inner]) {
  const b = inner + 1.15, drill = a - 0.5 - 0.02;
  const square = (h, half, proud, colour) => M.poly([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => at([drill - proud, s * (b + i * half)], COURT + h + j * half)), way(-1, 0), colour);
  square(7.6, 0.15, 0, C.metal);
  square(7.6, 0.1, 0.01, C.granite);
  square(4.6, 0.13, 0, C.black);
}

function pylons(M, C, L) {
  for (const s of [1, -1]) {
    PYLONS.forEach((spec, i) => {
      const foot = L.sample(pylonPlan(s, spec), Math.min) - 0.3;
      pylon(M, C, s, spec, foot, i + (s > 0 ? 1 : 5));
      relief(M, C, s, spec, i === 0); // the two figures are on the pylon at the road end of each row
      if (i < 3) openings(M, C, s, spec);
    });
  }
}

// Flags in a square grid along the axis. The court's sides follow the walls, its front the first step.
function paving(M, C, from, to, halfAt, endAt, h, cuts = []) {
  const SIZE = 0.7, breaks = [...cuts];
  for (let b = -19.5 * SIZE; b < 15; b += SIZE) breaks.push(b);
  breaks.sort((p, q) => p - q);
  // lines closer together than a centimetre are one, or a sliver is left open between them
  for (let i = breaks.length - 1; i > 0; i--) if (breaks[i] - breaks[i - 1] < 0.01) breaks.splice(i, 1);
  for (let a0 = from, row = 0; a0 < to - 1e-6; row++) {
    let a1 = Math.min(to, a0 + SIZE);
    if (a0 < END_FROM && a1 > END_FROM) a1 = END_FROM; // the step out in the court's side
    const h0 = halfAt(a0 + 1e-6), h1 = halfAt(a1 - 1e-6), widest = Math.max(h0, h1);
    for (let i = 1; i < breaks.length; i++) {
      const b0 = Math.max(breaks[i - 1], -widest), b1 = Math.min(breaks[i], widest);
      if (b1 - b0 < 1e-6) continue;
      const clip = (b, half) => Math.max(-half, Math.min(half, b));
      const far = b => Math.min(a1, endAt(b)), near = b => Math.min(a0, endAt(b));
      const pts = [[near(clip(b0, h0)), clip(b0, h0)], [near(clip(b1, h0)), clip(b1, h0)], [far(clip(b1, h1)), clip(b1, h1)], [far(clip(b0, h1)), clip(b0, h1)]];
      const k = Math.round((b0 + 30) / SIZE), t = hash(row, k, 5);
      M.poly(pts.map(p => at(p, h)), UP, shaded(C.flags[t < 0.45 ? 0 : t < 0.75 ? 1 : 2], 0.08, hash(k, row, 9)));
    }
    a0 = a1;
  }
}

function court(M, C, L) {
  const edge = [L.frontSteps[0][0].pts[0], ...L.frontSteps[0].map(c => c.pts[1])];
  const endAt = b => between(edge.map(([a, at_]) => [at_, a]), b);
  const widest = Math.max(...edge.map(p => p[0]));
  paving(M, C, 6, widest, a => (a < END_FROM ? wallB(a) : FRONT.half), endAt, COURT, edge.map(p => p[1]));
  paving(M, C, 0, 5.1, blockHalf, () => Infinity, TERRACE);
  // the four steps between the lower terrace and the court, either side of the cenotaph's platform
  for (let k = 0; k < 4; k++) {
    const a0 = 5.1 + 0.225 * k, a1 = a0 + 0.225, h = TERRACE + 0.15 * (k + 1), h0 = h - 0.15;
    const half0 = blockHalf(a0), half1 = blockHalf(a1);
    M.poly([at([a0, -half0], h), at([a0, half0], h), at([a1, half1], h), at([a1, -half1], h)], UP, shaded(C.granite, 0.08, k % 2));
    M.poly([at([a0, -half0], h0), at([a0, half0], h0), at([a0, half0], h), at([a0, -half0], h)], way(-1, 0), C.riser);
    // their ends stand over the coping of the parapet
    for (const s of [-1, 1]) M.poly([at([a0, s * half0], TERRACE - 0.1), at([a1, s * half1], TERRACE - 0.1), at([a1, s * half1], h), at([a0, s * half0], h)], way(-0.7 / 6, s), C.riser);
  }
  // the low walls between the pylons
  for (const s of [1, -1]) {
    for (let i = 0; i < 3; i++) {
      const plan = courtWall(s, i);
      // no overhang along the run: the ends meet the pylons
      const h0 = L.sample(plan, Math.min) - 0.3, top = COURT + 0.8;
      solid(M, plan, h0, top - 0.12, { tones: C.dark, course: 0.36, length: 0.7, spread: 0.14 });
      const cap = [[plan[0][0], plan[0][1] + s * -0.05], [plan[1][0], plan[1][1] + s * -0.05], [plan[2][0], plan[2][1] + s * 0.05], [plan[3][0], plan[3][1] + s * 0.05]];
      block(M, cap, top - 0.12, top, C.coping);
      M.poly(cap.map(p => at(p, top - 0.12)), [0, -1, 0], C.coping);
    }
  }
}

// The cenotaph: one plain block of dark, veined, polished stone, alone on a low pale platform at the back of the court.
function cenotaph(M, C) {
  block(M, PLATFORM, TERRACE - 0.1, COURT + 0.15, C.granite);
  const [a0, a1, half, h0, h1] = [6.5, 8.1, 0.8, COURT + 0.15, COURT + 1.25];
  // each face is cut along two thin, faint veins that wander across it; the pieces between are one dark tone
  const faces = [
    [(t, v) => [a0, lerp(-half, half, t), v], way(-1, 0)], [(t, v) => [a1, lerp(-half, half, t), v], way(1, 0)],
    [(t, v) => [lerp(a0, a1, t), -half, v], way(0, -1)], [(t, v) => [lerp(a0, a1, t), half, v], way(0, 1)],
    [(t, v) => [lerp(a0, a1, t), lerp(-half, half, (v - h0) / (h1 - h0)), h1], UP],
  ];
  const vein = C.cenotaph.clone().lerp(C.vein, 0.25);
  faces.forEach(([p, out], k) => {
    const q = (t, v) => { const [a, b, h] = p(t, lerp(h0, h1, v)); return at([a, b], h); };
    const PIECES = 6;
    // the lines across the face, bottom to top: its edge, two veins of a centimetre or so, its other edge
    const line = (n, t) => {
      if (n === 0) return 0;
      if (n === 5) return 1;
      const which = n < 3 ? 0 : 1, start = [0.22, 0.62][which] + 0.12 * hash(k, which, 7), rise = 0.2 * (hash(k, which, 8) - 0.4);
      return start + rise * t + 0.035 * Math.sin(7 * t + 2 * k + 3 * which) + (n % 2 ? 0 : 0.012 + 0.006 * Math.sin(11 * t + k));
    };
    for (let i = 0; i < PIECES; i++) {
      const t0 = i / PIECES, t1 = (i + 1) / PIECES;
      for (let n = 0; n < 5; n++) M.poly([q(t0, line(n, t0)), q(t1, line(n, t1)), q(t1, line(n + 1, t1)), q(t0, line(n + 1, t0))], out, n % 2 ? vein : C.cenotaph);
    }
  });
}

// ---- The chapel ------------------------------------------------------------------------------------------------------

const doorHead = (x, half, spring, apex) => spring + (apex - spring) * (1 - (x / half) ** 2);

function chapel(M, C, L) {
  const F = FORECOURT, COPE = PARAPET - 0.18;
  const rock = { tones: C.rock, course: 0.3, length: 0.55, spread: 0.16 };
  const foot = L.sample([[0, -7], [0, 7], [6, 7], [6, -7]], Math.min) - 0.3;
  const S = DOOR.surround, rise = (x, half = S, spring = DOOR.spring, apex = DOOR.apex) => F + doorHead(x, half, spring, apex);

  // the face over the Drillfield, around the doorway
  const front = (b0, b1, h0, h1) => courses(M, (t, h) => at([0, lerp(b0, b1, t)], h), way(-1, 0), h0, h1, { ...rock, width: b1 - b0, key: Math.round(b0 * 9 + h0 * 5) });
  front(-blockHalf(0), -S, foot, COPE);
  front(S, blockHalf(0), foot, COPE);
  const HEAD = F + DOOR.apex + 0.25;
  front(-S, S, HEAD, COPE);
  front(-S, S, foot, F - 0.02);
  const N = 10;
  for (let i = 0; i < N; i++) {
    const x0 = lerp(-S, S, i / N), x1 = lerp(-S, S, (i + 1) / N);
    // the stone between the arch and the course above it
    M.poly([at([0, x0], rise(x0)), at([0, x1], rise(x1)), at([0, x1], HEAD), at([0, x0], HEAD)], way(-1, 0), C.rock[i % 4 === 1 ? 1 : 0]);
    // the pale surround: a band round the arch, standing a little proud, and the splayed reveal behind it
    const y = x => x * (DOOR.half + 0.15) / S;
    M.poly([at([-0.05, x0], rise(x0) - 0.02), at([-0.05, x1], rise(x1) - 0.02), at([-0.05, x1], rise(x1) + 0.22), at([-0.05, x0], rise(x0) + 0.22)], way(-1, 0), C.coping);
    M.poly([at([-0.05, x0], rise(x0) - 0.02), at([-0.05, x1], rise(x1) - 0.02), at([0, x1], rise(x1) - 0.02), at([0, x0], rise(x0) - 0.02)], [0, -1, 0], C.coping);
    M.poly([at([-0.05, x0], rise(x0) + 0.22), at([-0.05, x1], rise(x1) + 0.22), at([0, x1], rise(x1) + 0.22), at([0, x0], rise(x0) + 0.22)], UP, C.coping);
    const inner = x => rise(y(x), DOOR.half + 0.15, DOOR.high + 0.02, DOOR.high + 0.22);
    M.poly([at([-0.02, x0], rise(x0)), at([-0.02, x1], rise(x1)), at([DOOR.deep, y(x1)], inner(x1)), at([DOOR.deep, y(x0)], inner(x0))], [-0.5, -0.87, 0], C.granite);
    // the stone over the door leaves
    M.poly([at([DOOR.deep, y(x0)], F + DOOR.high), at([DOOR.deep, y(x1)], F + DOOR.high), at([DOOR.deep, y(x1)], inner(x1)), at([DOOR.deep, y(x0)], inner(x0))], way(-1, 0), C.coping);
  }
  for (const s of [-1, 1]) {
    const jamb = DOOR.half + 0.15;
    M.poly([at([-0.02, s * S], F - 0.05), at([DOOR.deep, s * jamb], F - 0.05), at([DOOR.deep, s * jamb], rise(jamb, jamb, DOOR.high + 0.02, DOOR.high + 0.22)), at([-0.02, s * S], rise(S))], way(-0.5, -s * 0.87), C.coping);
    M.poly([at([DOOR.deep, s * DOOR.half], F - 0.05), at([DOOR.deep, s * jamb], F - 0.05), at([DOOR.deep, s * jamb], F + DOOR.high), at([DOOR.deep, s * DOOR.half], F + DOOR.high)], way(-1, 0), C.coping);
    M.poly([at([-0.05, s * S], F - 0.05), at([-0.05, s * (S + 0.22)], F - 0.05), at([-0.05, s * (S + 0.22)], rise(S) + 0.22), at([-0.05, s * S], rise(S) + 0.22)], way(-1, 0), C.coping);
    for (const b of [s * S, s * (S + 0.22)]) M.poly([at([-0.05, b], F - 0.05), at([0, b], F - 0.05), at([0, b], rise(S) + 0.22), at([-0.05, b], rise(S) + 0.22)], way(0, b === s * S ? -s : s), C.coping);
    M.poly([at([-0.05, s * S], rise(S) + 0.22), at([-0.05, s * (S + 0.22)], rise(S) + 0.22), at([0, s * (S + 0.22)], rise(S) + 0.22), at([0, s * S], rise(S) + 0.22)], UP, C.coping);
  }

  // the closed double door: golden-brown wood with square raised panels and two small dark lights
  const door = (a, b0, b1, h0, h1, colour) => M.poly([at([a, b0], h0), at([a, b1], h0), at([a, b1], h1), at([a, b0], h1)], way(-1, 0), colour);
  const D = DOOR.deep;
  door(D, -DOOR.half, DOOR.half, F - 0.05, F + DOOR.high, C.door);
  for (const s of [-1, 1]) {
    for (let col = 0; col < 2; col++) {
      for (let row = 0; row < 5; row++) {
        const b = s * (0.3 + 0.5 * col), h = F + 0.32 + 0.56 * row;
        door(D - 0.02, b - 0.19, b + 0.19, h - 0.2, h + 0.2, C.doorShade);
        door(D - 0.04, b - 0.14, b + 0.14, h - 0.15, h + 0.15, C.panel);
      }
    }
    door(D - 0.06, s * 0.3 - 0.08, s * 0.3 + 0.08, F + 1.36, F + 1.52, C.black);
  }
  door(D - 0.07, -0.02, 0.02, F, F + DOOR.high, C.doorShade);
  M.poly([at([0, -S], F), at([D, -DOOR.half - 0.15], F), at([D, DOOR.half + 0.15], F), at([0, S], F)], UP, C.granite); // the sill

  // the sides, to the pylons; a narrow two-light window low on the north-west one
  for (const s of [-1, 1]) {
    const b = t => s * blockHalf(lerp(0, BLOCK_END, t));
    courses(M, (t, h) => at([lerp(0, BLOCK_END, t), b(t)], h), way(-0.7 / 6, s), foot, COPE, { ...rock, width: BLOCK_END, key: s + 40 });
  }
  for (const a of [1.7, 2.15]) {
    const p = (aa, h) => at([aa, -blockHalf(aa) - 0.03], h);
    M.poly([p(a - 0.06, F + 0.55), p(a + 0.36, F + 0.55), p(a + 0.36, F + 1.85), p(a - 0.06, F + 1.85)], way(-0.7 / 6, -1), C.coping);
    const q = (aa, h) => at([aa, -blockHalf(aa) - 0.05], h);
    M.poly([q(a, F + 0.62), q(a + 0.3, F + 0.62), q(a + 0.3, F + 1.78), q(a, F + 1.78)], way(-0.7 / 6, -1), C.black);
  }

  // the parapet round the lower terrace: its inner face over the flags, and a pale coping that overhangs a little
  const inside = (p, q, out) => M.poly([at(p, TERRACE - 0.1), at(q, TERRACE - 0.1), at(q, COPE), at(p, COPE)], out, C.rock[1]);
  const W = PARAPET_WIDE;
  inside([W, -blockHalf(W) + W], [W, blockHalf(W) - W], way(1, 0));
  for (const s of [-1, 1]) inside([W, s * (blockHalf(W) - W)], [BLOCK_END, s * (blockHalf(BLOCK_END) - W)], way(0.7 / 6, -s));
  const cap = [[[-0.12, -blockHalf(0) - 0.12], [W + 0.06, -blockHalf(W) - 0.12], [W + 0.06, blockHalf(W) + 0.12], [-0.12, blockHalf(0) + 0.12]]];
  for (const s of [-1, 1]) cap.push([[W + 0.06, s * (blockHalf(W) - W - 0.06)], [BLOCK_END, s * (blockHalf(BLOCK_END) - W - 0.06)], [BLOCK_END, s * (blockHalf(BLOCK_END) + 0.12)], [W + 0.06, s * (blockHalf(W) + 0.12)]]);
  for (const plan of cap) {
    block(M, plan, COPE, PARAPET, C.coping);
    M.poly(plan.map(p => at(p, COPE)), [0, -1, 0], C.coping);
  }
}

// The paving before the door, the beds beside it, the two benches and the low wall toward the Drillfield.
function forecourt(M, C, L) {
  const F = FORECOURT, SIZE = 1.5;
  for (let a = -11.95, row = 0; a < -0.01; a += SIZE, row++) {
    for (let b = -9, k = 0; b < 8.99; b += SIZE, k++) {
      const plan = rect(a, Math.min(0, a + SIZE), b, Math.min(9, b + SIZE));
      M.poly(plan.map(p => at(p, F)), UP, shaded(C.concrete, 0.08, hash(row, k, 21)));
    }
  }
  // the landings at the feet of the stairs, their ramps down to the walk, the sides of both, and a low kerb outside
  for (const { s, pts, level } of L.ramps) {
    M.poly(rect(LANDING.from, LANDING.to, s * LANDING.in, s * LANDING.out).map(p => at(p, F)), UP, C.concrete);
    M.poly(pts.map((p, i) => at(p, level[i])), UP, shaded(C.concrete, 0.06, 0.8));
    for (const b of [LANDING.in, LANDING.out]) {
      const low_ = Math.min(L.G(LANDING.ramp, s * b), L.G(LANDING.from, s * b), L.G(LANDING.to, s * b)) - 0.3;
      const top = b === LANDING.in ? level[3] : level[2];
      M.poly([at([LANDING.ramp, s * b], low_), at([LANDING.to, s * b], low_), at([LANDING.to, s * b], F), at([LANDING.from, s * b], F), at([LANDING.ramp, s * b], top)], way(0, s * (b === LANDING.out ? 1 : -1)), C.concreteDim);
    }
    M.poly([at(pts[2], level[2] - 0.3), at(pts[3], level[3] - 0.3), at(pts[3], level[3]), at(pts[2], level[2])], way(-1, 0), C.concreteDim);
    const kerb = LANDING_KERB(s);
    wall(M, C, kerb, L.sample(kerb, Math.min) - 0.3, F + 0.3, C.dark, 0);
  }
  // the beds against the chapel: earth held by a low edge, and clipped dark hedges against the block
  for (const s of [-1, 1]) {
    const plan = bed(s), front = plan[0][0];
    const quad = [plan[0], plan[1], plan[3], plan[4]];
    const h0 = L.sample(quad, Math.min) - 0.2, soil = Math.max(F, L.sample(quad, Math.max)) + 0.12;
    // clipped low: its sides are dark hedge, not a wall
    solid(M, plan, h0, soil, { tones: [C.hedge], course: 0.4, length: 0.8, spread: 0.22, cap: C.soil });
    block(M, rect(-1.5, -0.1, s * 3.35, s * 8.9), soil, soil + 0.75, C.hedge);
    block(M, rect(front + 0.25, -1.7, s * 3.45, s * 8.5), soil, soil + 0.2, C.hedge);
  }
  for (const plan of BENCHES) {
    const [a, b] = middle(plan);
    for (const end of [-0.6, 0.6]) block(M, rect(a + end - 0.1, a + end + 0.1, b - 0.18, b + 0.18), F, F + 0.33, C.granite);
    block(M, plan, F + 0.33, F + 0.45, C.coping);
    M.poly(plan.map(p => at(p, F + 0.33)), [0, -1, 0], C.coping);
  }
  for (const plan of FRONT_WALL) wall(M, C, plan, 3, F + WALL_HIGH, C.rock, 0.05);
  // low planting along its foot, lying on the lawn
  for (let b = -8.6; b < 8.5; b += 1.43) {
    const plan = rect(-13.3, -12.45, b, b + 1.43);
    M.poly(plan.map(p => at(p, L.G(p[0], p[1]) + 0.04)), UP, shaded(C.plants, 0.2, hash(Math.round(b * 10), 3, 1)));
  }
}

// ---- Steps and stairs ------------------------------------------------------------------------------------------------

// The steps at the front and the ends of the terrace: level treads, each with its riser, and where they run into the
// ground the gravel of the apron.
function steps(M, C, L) {
  // Every edge of every cell, by its two ends: where two cells meet at different heights (a riser, or a level tread
  // beside one lying on the ground) a face closes the gap, and an edge with no neighbour closes down into the ground.
  const edges = new Map();
  const name = p => `${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)}`;
  const face = (p, q, hp, hq, lp, lq, toward, colour) => {
    const na = q[1] - p[1], nb = p[0] - q[0];
    const sign = na * (toward[0] - (p[0] + q[0]) / 2) + nb * (toward[1] - (p[1] + q[1]) / 2) < 0 ? -1 : 1;
    M.poly([at(p, lp), at(q, lq), at(q, hq), at(p, hp)], way(sign * na, sign * nb), colour);
  };
  const edge = (p, q, hp, hq, centre, colour) => {
    const flip = name(p) > name(q), key = flip ? `${name(q)} ${name(p)}` : `${name(p)} ${name(q)}`;
    const [a, b, ha, hb] = flip ? [q, p, hq, hp] : [p, q, hp, hq];
    const other = edges.get(key);
    if (!other) { edges.set(key, { a, b, ha, hb, centre, colour }); return; }
    edges.delete(key);
    if (Math.abs(ha - other.ha) < 1e-4 && Math.abs(hb - other.hb) < 1e-4) return;
    // it looks over the lower of the two
    const lower = ha + hb < other.ha + other.hb ? centre : other.centre;
    face(a, b, Math.max(ha, other.ha), Math.max(hb, other.hb), Math.min(ha, other.ha), Math.min(hb, other.hb), lower, colour);
  };
  for (const rows of [L.frontSteps, ...L.endSteps]) {
    rows.forEach((row, k) => {
      row.forEach(({ pts, level, stone }, j) => {
        const colour = stone ? shaded(C.granite, 0.06, hash(j, k, 3)) : shaded(C.apron, 0.1, hash(j, k, 4));
        const side = stone ? C.riser : C.apron;
        M.poly(pts.map((p, i) => at(p, level[i])), UP, colour);
        const centre = middle(pts);
        // the court behind the first step
        if (rows === L.frontSteps && k === 0) edge(pts[0], pts[1], COURT, COURT, [2 * pts[0][0] - pts[3][0], 2 * pts[0][1] - pts[3][1]], side);
        for (let i = 0; i < 4; i++) {
          const n = (i + 1) % 4;
          edge(pts[i], pts[n], level[i], level[n], centre, side);
        }
      });
    });
  }
  // the court's edge behind the first step at each end of the terrace
  for (const rows of L.endSteps) for (const { pts } of rows[0]) edge(pts[0], pts[1], COURT, COURT, [2 * pts[0][0] - pts[3][0], 2 * pts[0][1] - pts[3][1]], C.riser);
  // the apron, its cells stitched to the steps and to one another
  L.apron.forEach(({ pts, level }, j) => {
    M.poly(pts.map((p, i) => at(p, level[i])), UP, shaded(C.apron, 0.08, hash((j / 12) | 0, ((j % 6) / 2) | 0, 8)));
    const centre = middle(pts);
    for (let i = 0; i < 4; i++) {
      const n = (i + 1) % 4;
      if (Math.hypot(pts[i][0] - pts[n][0], pts[i][1] - pts[n][1]) > 1e-6) edge(pts[i], pts[n], level[i], level[n], centre, C.apron);
    }
  });
  for (const { a, b, ha, hb, centre, colour } of edges.values()) {
    const beyond = [a[0] + b[0] - centre[0], a[1] + b[1] - centre[1]];
    face(a, b, ha, hb, Math.min(ha, L.G(...a)) - 0.25, Math.min(hb, L.G(...b)) - 0.25, beyond, colour);
  }
}

// The side stairs: flights and landings, stepped stone kerbs with rock-faced sides down to the ground, and a dark pipe
// handrail on each.
function stairs(M, C, L) {
  const RISER = 0.16;
  for (const { s, at: points } of L.stairs) {
    const inner = a => s * (stairB(a) - STAIR_HALF), outer = a => s * (stairB(a) + STAIR_HALF);
    let level = points[0].h;
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1], q = points[i], n = Math.max(1, Math.round((q.h - p.h) / RISER));
      for (let k = 0; k < n; k++) {
        const a0 = lerp(p.a, q.a, k / n), a1 = lerp(p.a, q.a, (k + 1) / n);
        let h = lerp(p.h, q.h, (k + 0.5) / n);
        for (const a of [a0, a1]) for (const t of [-1, -0.5, 0, 0.5, 1]) h = Math.max(h, L.G(a, s * (stairB(a) + t * STAIR_HALF)) + 0.02);
        h = Math.min(COURT, h);
        M.poly([at([a0, inner(a0)], h), at([a0, outer(a0)], h), at([a1, outer(a1)], h), at([a1, inner(a1)], h)], UP, shaded(C.concrete, 0.1, (k % 2) * 0.7 + 0.15));
        const under = Math.min(level, h) - (i === 1 && k === 0 ? 0.3 : 0.05);
        M.poly([at([a0, inner(a0)], under), at([a0, outer(a0)], under), at([a0, outer(a0)], h), at([a0, inner(a0)], h)], way(-1, 0), C.stairRiser);
        if (level > h) M.poly([at([a0, inner(a0)], h - 0.05), at([a0, outer(a0)], h - 0.05), at([a0, outer(a0)], level), at([a0, inner(a0)], level)], way(1, 0), C.concreteDim);
        level = h;
      }
    }
    // up to the court
    const last = points[points.length - 1];
    M.poly([at([last.a, inner(last.a)], level), at([last.a, outer(last.a)], level), at([last.a, outer(last.a)], COURT), at([last.a, inner(last.a)], COURT)], way(-1, 0), C.concreteDim);
    M.poly([at([END_FROM, inner(END_FROM)], COURT), at([END_FROM, outer(END_FROM)], COURT), at([21, outer(21)], COURT), at([21, inner(21)], COURT)], UP, C.concrete);
  }
  for (const { plan, p, q, s, way: sideWay } of kerbs(L)) {
    const top = q.h + 0.3, h0 = L.sample(plan, Math.min) - 0.3;
    solid(M, plan, h0, top, { tones: C.dark, course: 0.36, length: 0.7, spread: 0.14 });
    block(M, plan, top, top + 0.08, C.coping);
    // the handrail: a rail that follows the slope, on a post at its upper end
    const b = a => s * (stairB(a) + sideWay * (STAIR_HALF + KERB / 2));
    const rail = (a, h, db, dh) => at([a, b(a) + db], h + 0.9 + dh);
    for (const [db, dh, out] of [[0, 0.04, UP], [0, -0.04, [0, -1, 0]]]) M.poly([rail(p.a, p.h, -0.035, dh), rail(p.a, p.h, 0.035, dh), rail(q.a, q.h, 0.035, dh), rail(q.a, q.h, -0.035, dh)], out, C.metal);
    for (const db of [-0.035, 0.035]) M.poly([rail(p.a, p.h, db, -0.04), rail(q.a, q.h, db, -0.04), rail(q.a, q.h, db, 0.04), rail(p.a, p.h, db, 0.04)], way(0, Math.sign(db)), C.metal);
    for (const [e, out] of [[p, way(-1, 0)], [q, way(1, 0)]]) M.poly([rail(e.a, e.h, -0.035, -0.04), rail(e.a, e.h, 0.035, -0.04), rail(e.a, e.h, 0.035, 0.04), rail(e.a, e.h, -0.035, 0.04)], out, C.metal);
    block(M, rect(q.a - 0.06, q.a - 0.01, b(q.a) - 0.025, b(q.a) + 0.025), top + 0.08, q.h + 0.9, C.metal);
  }
  // the low wall that closes the back of the steps at each end of the terrace
  for (const s of [-1, 1]) for (const { plan, top } of END_BACK(s)) wall(M, C, plan, L.sample(plan, Math.min) - 0.3, top, C.dark, 0);
  for (const { plan, top } of L.corners) wall(M, C, plan, L.sample(plan, Math.min) - 0.3, top, C.dark, 0);
}

// ---- The module ------------------------------------------------------------------------------------------------------

// The geometry is kept, as for the other hand-built models: a tile that is loaded again only uploads it again.
let kept = null;

function geometryFor(THREE, heightAt, palette) {
  if (kept && kept.heightAt === heightAt && kept.palette === palette) return kept.geometry;
  const M = new Mesh3(FRAME), C = colours(THREE, palette), L = layout(heightAt);
  pylons(M, C, L);
  court(M, C, L);
  cenotaph(M, C);
  chapel(M, C, L);
  forecourt(M, C, L);
  steps(M, C, L);
  stairs(M, C, L);
  kept = { heightAt, palette, geometry: M.geometry(THREE) };
  return kept.geometry;
}

function build({ THREE, heightAt, palette, material }) {
  const mesh = new THREE.Mesh(geometryFor(THREE, heightAt, palette), material);
  mesh.matrixAutoUpdate = false; // built in world coordinates
  return mesh;
}

export default { id: 'war-memorial', name: 'War Memorial', osmIds: ['w49151374'], build, collision, surfaces, spawn };
