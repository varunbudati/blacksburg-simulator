// signs.mjs: where the names of local places hang. tools/signs.json says which places, and downtown on which front and
// unit; the map says what each is called today; the boards are measured on the buildings as the Realistic look draws
// them. Run `npm run signs` again after a re-bake or a change of a front.
import * as THREE from 'three';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fetchWithRetry } from './http.mjs';
import { OVERPASS_URL } from './overpass.mjs';
import { CACHE, DATA, config } from './terrain.mjs';
import { loadGround, loadFronts, buildingOf, arrive, areaOf, lettering } from './food.mjs';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { tileKey } from '../../src/shared/tilegrid.js';
import { pointInRings } from '../../src/shared/poly.js';
import { makeProjector } from '../../src/shared/geo.js';
import { buildRealisticTile } from '../../src/realistic/index.js';
import { frontsById } from '../../src/realistic/fronts.js';
import { wallTop } from '../../src/realistic/parts.js';
import { rgb } from '../../src/world/batch.js';
import { landmarkSkipIds } from '../../src/landmarks/index.js';
import { colourOf } from '../../src/realistic/signs.js';
import style from '../../src/styles/realistic.js';

const SPEC = fileURLToPath(new URL('../signs.json', import.meta.url));
const CLOSED = fileURLToPath(new URL('../food-overrides.json', import.meta.url));
const OUT_FILE = fileURLToPath(new URL('../../src/realistic/signs-data.js', import.meta.url));
const FILE = `${CACHE}signs.json`;
const POLICY = { attempts: 8, firstPauseMs: 5000, maxPauseMs: 60000, timeoutMs: 100000 };
const BARRED = /^(tattoo|tobacco|e-cigarette|cannabis|erotic|hairdresser|beauty|massage|car|car_repair|laundry|dry_cleaning|storage_rental|bank)$/;

const PROUD = 0.012;       // m a board lies off what it is painted or hung on
const BESIDE = 0.1;        // m kept inside a unit's ends
const CORNER = 0.3;        // m kept from the end of a wall on a building without a front
const SLIM = [0.5, 0.42], TALL = [0.66, 0.5, 0.42]; // m: a board's height, and of one for a long name
const NARROW = 1.2, WIDEST = 5;                     // m: how wide a slim board may be
const PLAIN_KEEP = 3;      // m: nothing this close to ground kept plain
const EYE = 1.65, VIEW = 6; // m: where a person stands to read a name
const DEEP = [0.62, 0.52];  // m: a board deeper than a front's band, for capitals of 0.35 m

const round = (v, k = 100) => Math.round(v * k) / k + 0;

// -- the map's answer -----------------------------------------------------------------------

export function signsQuery(ids) {
  const of = (t) => ids.filter((id) => id[0] === t[0]).map((id) => id.slice(1));
  return `[out:json][timeout:90];
(
${['node', 'way', 'relation'].filter((t) => of(t).length).map((t) => `  ${t}(id:${of(t).join(',')});`).join('\n')}
);
out center tags;`;
}

async function download(ids, { offline, refresh }) {
  const check = (buffer) => {
    const json = JSON.parse(buffer.toString('utf8'));
    if (json.remark || !json.elements?.length) throw new Error('the Overpass answer is incomplete');
    return json;
  };
  const cached = existsSync(FILE) ? check(readFileSync(FILE)) : null;
  const have = new Set(cached?.elements.map((e) => `${e.type[0]}${e.id}`));
  if (cached && !refresh && ids.every((id) => have.has(id))) return cached;
  if (offline) throw new Error('--offline: tools/cache/signs.json is missing or lacks a place');
  console.log(`signs: POST ${OVERPASS_URL} (${ids.length} places)`);
  const buf = await fetchWithRetry(OVERPASS_URL,
    { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(signsQuery(ids))}` },
    { ...POLICY, validate: check });
  mkdirSync(CACHE, { recursive: true });
  rmSync(FILE, { force: true });
  writeFileSync(FILE, buf);
  return check(buf);
}

// What the map list leaves out gets no name either: closed, a chain, or no sign of life.
export const leftOut = ({ closed, chain, unseen }) => [...closed, ...chain, ...unseen];

// The place of one row of signs.json, as the map has it today. Throws where the rules leave it out.
export function placeOf(element, id, closed, projector) {
  const no = (why) => { throw new Error(`signs: ${id} ${why}`); };
  if (!element) no('is not in the map');
  const tags = element.tags ?? {}, at = element.center ?? element, name = tags.name?.trim();
  if (!name) no('has no name in the map');
  if (tags.brand || tags['brand:wikidata']) no('has a brand tag');
  if (tags.disused === 'yes' || Object.keys(tags).some((k) => /^(disused|was):(amenity|shop|craft)$/.test(k))) no('is marked closed in the map');
  if (BARRED.test(tags.shop ?? tags.amenity ?? '')) no('is of a kind that gets no name');
  if (closed.some((c) => c.id === id)) no('is left out of the map list');
  const [x, z] = projector.toWorld(at.lat, at.lon);
  return { id, name, x, z, street: tags['addr:street'] ?? '' };
}

// -- the town as the Realistic look builds it -------------------------------------------------

// Loads the tiles round the points and gives a way to build one: { ground, built(key) -> { mesh, got: id -> report } }.
export async function town(points) {
  const ground = loadGround(points);
  const fronts = frontsById(await loadFronts()), skip = landmarkSkipIds(), material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const done = new Map();
  const built = (key) => {
    if (done.has(key)) return done.get(key);
    const tile = ground.store.tile(key);
    // again, now that every tile round it is there for the heights
    tile.records = decodeBuildings(tile.json, tile.tx, tile.tz, ground.store.heightAt);
    const got = new Map();
    const mesh = buildRealisticTile(tile, skip, {
      heightAt: ground.store.heightAt, around: ground.around, campus: config.campus, plain: config.plainGround, detail: 1,
      material, fronts, report: (rec, told) => got.set(rec.id, { rec, ...told }),
    });
    mesh.updateMatrixWorld();
    done.set(key, { mesh, got });
    return done.get(key);
  };
  return { ground, built };
}

// The triangles of a tile's mesh that come within reach of a wall through (x, z) facing (nx, nz), each as three points
// [s along the wall, height, out from it].
export function nearWall(mesh, { x, z, nx, nz }, reach) {
  const P = mesh.geometry.attributes.position, I = mesh.geometry.index, near = [];
  const local = (i) => {
    const dx = P.getX(i) - x, dz = P.getZ(i) - z;
    return [dx * nz - dz * nx, P.getY(i), dx * nx + dz * nz];
  };
  for (let k = 0; k < I.count; k += 3) {
    const t = [local(I.getX(k)), local(I.getX(k + 1)), local(I.getX(k + 2))];
    if (t.every((p) => p[0] < -reach) || t.every((p) => p[0] > reach) || t.every((p) => p[2] < -1.5) || t.every((p) => p[2] > 8)) continue;
    near.push(t);
  }
  return near;
}

// How far out the surface at (s, y) stands, up to 3 m; null where there is none.
function outAt(near, s, y) {
  let out = null;
  for (const [a, b, c] of near) {
    const d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((s - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / d, v = ((b[0] - a[0]) * (y - a[1]) - (s - a[0]) * (b[1] - a[1])) / d;
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
    const o = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]);
    if (o <= 3 && o > -1.5 && (out === null || o > out)) out = o;
  }
  return out;
}

// What stands behind a board w by h whose middle is y high, at s = 0 of `near`: how far the surface is from the wall, or
// null where it is not flat over the whole board (to within `step`) or something stands before a part of it.
export function flatBehind(near, y, w, h, step = 0.025) {
  let low = Infinity, high = -Infinity;
  const along = Math.max(2, Math.ceil(w / 0.06)), up = Math.max(2, Math.ceil(h / 0.06));
  for (let j = 0; j <= up; j++) {
    for (let i = 0; i <= along; i++) {
      const out = outAt(near, (w - 0.02) * (i / along - 0.5), y + (h - 0.02) * (j / up - 0.5));
      if (out === null) return null;
      low = Math.min(low, out);
      high = Math.max(high, out);
      if (high - low > step) return null; // a window's panel stands 2 cm out, a casing 5
    }
  }
  return high;
}

// True where the straight line from p to q, both [s, y, out], meets no triangle on the way.
function clear(near, p, q) {
  const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  return near.every(([a, b, c]) => {
    const e1 = minus(b, a), e2 = minus(c, a), h = cross(d, e2), det = dot(e1, h);
    if (Math.abs(det) < 1e-9) return true;
    const s = minus(p, a), u = dot(s, h) / det, k = cross(s, e1), v = dot(d, k) / det, at = dot(e2, k) / det;
    return u < 0 || v < 0 || u + v > 1 || at < 0 || at > 0.98;
  });
}

// True when the lower edge of a board is seen whole from the pavement, VIEW m out: no awning hides a part of it.
export const seenFrom = (near, floor, y, w, h, out) => [-0.48, -0.25, 0, 0.25, 0.48]
  .every((k) => clear(near, [0, floor + EYE, VIEW], [w * k, y - h * 0.3, out + PROUD]));

// -- colours and lettering ------------------------------------------------------------------

const luminance = (hex) => { const [r, g, b] = rgb(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (hi + 0.05) / (lo + 0.05); };
const inkOn = (key) => ['dark', 'light'].sort((a, b) => contrast(colourOf(style, key), style.signs[b]) - contrast(colourOf(style, key), style.signs[a]))[0];

// A serif on what looks old: tall sash or hall windows, arches, a bracket cornice or dark wood and green trim.
const faceOfFront = (e) => (e.cornice === 'bracket' || /green|wood|frame|shingle/i.test(e.trim ?? '')
  || (e.upper ?? []).some((g) => g.type === 'sash' || g.type === 'hall' || g.arch) ? 'serif' : 'sans');

// The name of the colour a building's trim has.
function trimKey(trim) {
  const is = (hex) => rgb(hex).every((v, i) => Math.abs(v - trim[i]) < 1e-4);
  const group = Object.keys(style.materials.trim).find((k) => is(style.materials.trim[k][0][0]));
  if (group) return `trim.${group}`;
  const front = Object.keys(style.fronts).find((k) => is(style.fronts[k]));
  return front ? `fronts.${front}` : 'trim.other';
}

const about = (name, h) => 0.55 * (h > 0.55 ? 0.8 : 0.72) * h * name.length + 0.4; // m: about as wide as a name wants

// -- downtown: on a hand-made front ------------------------------------------------------------

// The board of a unit of a front: { at, n, w, h, board, ink } or null. space is what addFront told of the unit.
export function onFront(mesh, entry, space, name) {
  const middle = (space.from + space.to) / 2, F = space.face(middle), { piece } = F;
  // a board is flat: it stays on the piece of wall its middle is on
  const from = Math.max(space.from, piece.s0), to = Math.min(space.to, piece.s0 + piece.len);
  const s = (from + to) / 2, room = to - from - 2 * BESIDE;
  const [x, , z] = F.at(s - piece.s0, 0, 0), near = nearWall(mesh, { x, z, nx: piece.nx, nz: piece.nz }, room / 2 + 0.5);
  const tryAt = (y, w, h, off = 0, step) => {
    const beside = off ? near.map((t) => t.map(([a, b, c]) => [a - off, b, c])) : near;
    const out = flatBehind(beside, y, w, h, step);
    if (out === null) return null;
    const [px, , pz] = F.at(s + off - piece.s0, y, out + PROUD);
    return { at: [px, y, pz], n: [piece.nx, piece.nz], w, h, seen: seenFrom(beside, space.floor, y, w, h, out) };
  };
  if (space.board) {
    const [low, high] = space.board, got = tryAt((low + high) / 2, room, high - low);
    return got && { ...got, board: null, ink: inkOn('fronts.board') };
  }
  if (space.band) {
    const [low, high] = space.band;
    // where the wall under the windows has room, the band is made deeper for taller letters: a board in its colour that
    // lies on it, raised until no awning hides it
    const key = `fronts.${space.colour}`, top = Math.min(space.sill - 0.12, space.floor + 6);
    for (const h of DEEP) {
      const w = Math.min(room, Math.max(NARROW, lettering(name, h) / 0.9 + 0.4));
      let deep = null;
      for (let y = low + 0.02; y + h <= top; y += 0.05) {
        const got = tryAt(y + h / 2, w, h, 0, 0.12);
        if (!got) continue;
        deep = { ...got, board: key, ink: inkOn(key) };
        if (got.seen) break;
      }
      if (deep?.seen) return deep;
    }
    let hidden = null;
    // the whole band, or else its upper part, where an awning under it hides the foot of the letters
    for (const [y, h] of [[(low + high) / 2, high - low - 0.04], [high - 0.18, 0.32]]) {
      for (const w of [room, room * 0.8, room * 0.6]) {
        const got = tryAt(y, w, h);
        if (!got) continue;
        const sign = { ...got, board: null, ink: inkOn(key) };
        if (got.seen) return sign;
        hidden = sign; // the higher of the two hides less
        break;
      }
    }
    if (hidden) return hidden;
  }
  const board = `fronts.${entry.trim}`;
  // a blank stone over the door is where a name goes: the board covers it, as it is too small to take the letters
  if (space.tablet) {
    const [low, high] = space.tablet, h = high - low + 0.1, w = Math.min(room, about(name, SLIM[0]));
    const got = tryAt((low + high) / 2, w, h, 0, 0.06);
    if (got) return { ...got, board, ink: inkOn(board) };
  }
  // a slim board of the trim's colour, as low as it can go over the door and the awning, and under the windows
  // narrower, and then off the middle, only where a pier or a strip leaves no room for it there
  for (const [part, off] of [[1, 0], [0.7, 0], [0.45, 0], [0.36, 0], [0.36, -1], [0.36, 1]]) {
    for (const seen of [true, false]) {
      for (const h of TALL) {
        const w = Math.min(room - 2 * Math.abs(off), Math.max(NARROW, part * about(name, h)));
        if (w < NARROW) continue;
        for (let low = space.floor + 2.75; low + h <= Math.min(space.sill - 0.12, space.floor + 6); low += 0.05) {
          const got = tryAt(low + h / 2, w, h, off);
          if (got && (got.seen || !seen)) return { ...got, board, ink: inkOn(board) };
        }
      }
    }
  }
  return null;
}

// -- elsewhere: on the wall one arrives at ----------------------------------------------------

// The stretch of an outline that a player at (x, z) looking `yaw` faces: the edge met, with those that run on from it in
// one line, as { ax, az, nx, nz, len (from a, left to right seen from outside), s (where the look meets it) }, or null.
export function wallFaced(ring, { x, z, yaw }) {
  const dx = Math.sin(yaw), dz = -Math.cos(yaw), n = ring.length / 2;
  const edge = (i) => {
    const k = ((i % n) + n) % n, m = (k + 1) % n;
    const ax = ring[2 * k], az = ring[2 * k + 1], bx = ring[2 * m], bz = ring[2 * m + 1], len = Math.hypot(bx - ax, bz - az);
    return { ax, az, bx, bz, len, nx: (bz - az) / len, nz: (ax - bx) / len };
  };
  let best = null;
  for (let i = 0; i < n; i++) {
    const e = edge(i);
    if (!e.len || e.nx * dx + e.nz * dz > -0.7) continue;
    const t = ((e.ax - x) * e.nx + (e.az - z) * e.nz) / (dx * e.nx + dz * e.nz);
    const along = ((x + dx * t - e.ax) * (e.bx - e.ax) + (z + dz * t - e.az) * (e.bz - e.az)) / e.len;
    if (t > 0 && t < 12 && along >= -0.01 && along <= e.len + 0.01 && (!best || t < best.t)) best = { i, t, e };
  }
  if (!best) return null;
  const { nx, nz, ax, az } = best.e;
  const inLine = (e) => e.len < 0.05 || (e.nx * nx + e.nz * nz > 0.999 && Math.abs((e.bx - ax) * nx + (e.bz - az) * nz) < 0.15);
  let first = best.i, last = best.i;
  while (last - first < n - 1 && inLine(edge(first - 1))) first--;
  while (last - first < n - 1 && inLine(edge(last + 1))) last++;
  // drawn from a to b a wall faces (bz - az, ax - bx), so that a is its left end as seen from outside
  const a = edge(first), b = edge(last), len = (b.bx - a.ax) * -nz + (b.bz - a.az) * nx;
  return { ax: a.ax, az: a.az, nx, nz, len, s: (x + dx * best.t - a.ax) * -nz + (z + dz * best.t - a.az) * nx };
}

// The heights over a building's floor between `low` and `top` that the windows the shader draws leave free, as
// [from, to] pairs, lowest first (material.js has the rows).
export function freeBands(dress, low, top) {
  const type = dress.windowType, fh = dress.style[0], taken = [];
  const rows = { 1: [0.28, 0.52], 2: [0.22, 0.62], 3: [0.24, 0.56], 4: [0.28, 0.52] };
  if (type === 4) taken.push([0.3, Math.min(2.7, fh - 0.4) + 0.1]);
  if (type === 5) taken.push([0.85, Math.min(1.1 + 3.6, top) + 0.35]);
  for (let k = type === 4 ? 1 : 0; rows[type] && k * fh < top; k++) {
    const [sill, tall] = rows[type], rim = type === 2 ? 0.3 : 0.2;
    taken.push([k * fh + sill * fh - rim, k * fh + (sill + tall) * fh + rim + 0.1]);
  }
  const free = [];
  let from = low;
  for (const [a, b] of taken) {
    if (a > from) free.push([from, Math.min(a, top)]);
    from = Math.max(from, b);
  }
  if (top > from) free.push([from, top]);
  return free.filter(([a, b]) => b > a);
}

// The board on a wall without a front: over the door the look drew there, else at the middle of the stretch (or, where
// the building is shared, before the arrival). report is what the tile told of the building.
export function onWall(mesh, { rec, dress, door }, wall, name, shared, heightAt) {
  const { ax, az, nx, nz, len } = wall, tx = -nz, tz = nx;
  const at = (s) => [ax + tx * s, az + tz * s];
  const mine = door && Math.abs((door.x - ax) * nx + (door.z - az) * nz) < 0.2 && nx * door.nx + nz * door.nz > 0.99
    ? (door.x - ax) * tx + (door.z - az) * tz : null;
  const overDoor = mine !== null && (!shared || Math.abs(mine - wall.s) < 4);
  const places = [...(overDoor ? [mine] : []), shared ? wall.s : len / 2, wall.s, len / 3, (2 * len) / 3];
  const board = trimKey(dress.trim);
  for (const h of about(name, 0.5) > Math.min(WIDEST, len - 2 * CORNER) ? TALL : SLIM) {
    const w = Math.min(len - 2 * CORNER, WIDEST, Math.max(NARROW, about(name, h)));
    if (w < NARROW) continue;
    for (const place of places) {
      const s = Math.max(CORNER + w / 2, Math.min(len - CORNER - w / 2, place));
      const [x, z] = at(s);
      const ground = Math.max(...[-w / 2, 0, w / 2].map((k) => heightAt(...at(s + k).map((v, i) => v + (i ? nz : nx) * 0.3))));
      const near = nearWall(mesh, { x, z, nx, nz }, w / 2 + 0.5);
      const doorHere = mine !== null && Math.abs(mine - s) < w / 2 + door.half + 0.3;
      const low = Math.max(ground + 2.3, doorHere ? rec.base + door.high + 0.06 : -Infinity) - rec.base;
      const high = wallTop(rec, { x, z, nx, nz }, -w / 2, w / 2) - rec.base - 0.35;
      for (const [from, to] of freeBands(dress, low, Math.min(high, low + 4))) {
        for (let y = from + rec.base; y + h <= rec.base + to; y += 0.05) {
          const out = flatBehind(near, y + h / 2, w, h);
          if (out === null || out > 0.3) continue;
          return { at: [x + nx * (out + PROUD), y + h / 2, z + nz * (out + PROUD)], n: [nx, nz], w, h, board, ink: inkOn(board), over: overDoor && Math.abs(s - mine) < 0.05 };
        }
      }
    }
  }
  return null;
}

// -- the whole list ---------------------------------------------------------------------------

const onPlain = ([x, z]) => (config.plainGround ?? []).some((ring) => pointInRings([ring], x, z) || ring.some((v, i) => {
  if (i % 2) return false;
  const j = (i + 2) % ring.length, ex = ring[j] - v, ez = ring[j + 1] - ring[i + 1];
  const t = Math.max(0, Math.min(1, ((x - v) * ex + (z - ring[i + 1]) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(x - v - ex * t, z - ring[i + 1] - ez * t) < PLAIN_KEEP;
}));

const middleOf = (ring) => [0, 1].map((k) => ring.filter((_, i) => i % 2 === k).reduce((a, b) => a + b, 0) / (ring.length / 2));

const row = (place, key, board, face, of) => ({
  place: place.id, name: place.name, of, tile: key, at: [round(board.at[0]), round(board.at[1]), round(board.at[2])],
  n: [round(board.n[0], 1e4), round(board.n[1], 1e4)], w: round(board.w), h: round(board.h), board: board.board, ink: board.ink, face,
});

// Works out every sign of signs.json from the places (placeOf) and the shipped town. food is food.json's answer.
// Gives { rows, left: [{ id, name, why }] }.
export async function placeSigns(spec, places, food) {
  const all = [...spec.fronts, ...spec.walls].map((s) => places.get(s.place));
  const { ground, built } = await town(all.map((p) => [p.x, p.z]));
  const projector = makeProjector(config), fronts = await loadFronts();
  const rows = [], left = [];
  const spots = [...food.spots, ...food.shops]; // both of the map screen's lists
  const leave = (place, why) => left.push({ id: place.id, name: place.name, why });
  const taken = new Set(); // a name once on a front or building

  const keyOf = (id) => ground.records.find((r) => r.rec.id === id);
  for (const sign of spec.fronts) {
    const place = places.get(sign.place), found = keyOf(sign.front);
    if (!found) { leave(place, `front ${sign.front} is not in the tiles near it`); continue; }
    const key = tileKey(found.tx, found.tz), { mesh, got } = built(key);
    const told = got.get(sign.front)?.fronts.find((f) => f.entry.at === sign.at);
    const space = told?.spaces.find((s) => s.unit === sign.unit);
    if (!space) { leave(place, `${sign.at} has no unit ${sign.unit}`); continue; }
    const board = onFront(mesh, told.entry, { ...space, colour: told.entry.units[sign.unit].band }, place.name);
    const once = `${place.name}|${sign.front}|${sign.at}`;
    if (!board) leave(place, `no flat room on ${sign.at}, unit ${sign.unit}`);
    else if (onPlain([board.at[0], board.at[2]])) leave(place, 'on ground kept plain');
    else if (!taken.has(once)) {
      taken.add(once);
      rows.push(row(place, key, board, faceOfFront(told.entry), [sign.front, sign.at, sign.unit]));
    }
  }

  // elsewhere: the building is surely the place's where it is the place itself or the map's point lies in it
  const walls = spec.walls.map((sign) => {
    const place = places.get(sign.place), [x, z] = [place.x, place.z];
    const found = buildingOf(place, ground.records);
    if (!found || (found.rec.id !== place.id && !pointInRings([found.rec.rings[0]], x, z))) return { place, why: 'no building is surely its own' };
    if (pointInRings([config.campus], ...middleOf(found.rec.rings[0]))) return { place, why: 'on campus' };
    const listed = spots.find((s) => s[0] === place.name && Math.hypot(s[4] - x, s[5] - z) < 30);
    const spot = listed ? { x: listed[6], z: listed[7], yaw: listed[8] }
      : arrive(ground, { ...place, area: areaOf(x, z, config.campus) }, found, fronts, projector);
    return { place, found, spot, wall: wallFaced(found.rec.rings[0], spot) };
  });
  const sharing = (found) => spots.filter((s) => pointInRings([found.rec.rings[0]], s[4], s[5])).length
    + walls.filter((w) => w.found?.rec.id === found.rec.id && !spots.some((s) => s[0] === w.place.name)).length;
  for (const { place, found, wall, why } of walls) {
    if (why) { leave(place, why); continue; }
    if (!wall) { leave(place, 'its arrival spot faces no wall of its building'); continue; }
    const key = tileKey(found.tx, found.tz), { mesh, got } = built(key), told = got.get(found.rec.id);
    if (!told) { leave(place, 'its building is not drawn by rule'); continue; }
    const front = told.fronts?.some(({ entry }) => entry.walls.some(([lx, lz, rx, rz]) => {
      const len = Math.hypot(rx - lx, rz - lz), nx = (lz - rz) / len, nz = (rx - lx) / len;
      return nx * wall.nx + nz * wall.nz > 0.99 && Math.abs((wall.ax - lx) * nx + (wall.az - lz) * nz) < 0.6;
    }));
    if (front) { leave(place, 'the wall is a hand-made front, whose units are others\''); continue; }
    const board = onWall(mesh, told, wall, place.name, sharing(found) > 1, ground.store.heightAt);
    const once = `${place.name}|${found.rec.id}`;
    if (!board) { leave(place, 'no room on the wall clear of windows, door, porch and eave'); continue; }
    if (onPlain([board.at[0], board.at[2]])) { leave(place, 'on ground kept plain'); continue; }
    const clash = rows.some((r) => r.n[0] * board.n[0] + r.n[1] * board.n[1] > 0.99 && Math.abs(r.at[1] - board.at[1]) < 0.6
      && Math.hypot(r.at[0] - board.at[0], r.at[2] - board.at[2]) < (r.w + board.w) / 2 + 0.2);
    if (clash) { leave(place, 'its board would run into a neighbour\'s'); continue; }
    if (taken.has(once)) continue;
    taken.add(once);
    rows.push(row(place, key, board, told.dress.windowType === 1 || told.dress.windowType === 2 ? 'serif' : 'sans', [found.rec.id]));
  }
  return { rows, left };
}

export function fileOf(rows) {
  return `// Made by tools/signs.mjs (npm run signs) from tools/signs.json and the map data. Do not edit.
//
// A board a row: the place's map id and its name as the map has it; of: the front [map id, address, unit] or the
// building [map id]; the tile it is built with; at: its middle; n: the way it faces; w, h in m; board: the colour of a
// board of its own, or null where the letters go on the front's; ink: 'dark' or 'light'; face: 'serif' or 'sans'.
export const SIGNS = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
`;
}

// Reads signs.json, gets the places from the map (or the cache), places the signs and writes signs-data.js.
export async function makeSigns({ offline = false, refresh = false, write = true } = {}) {
  const spec = JSON.parse(readFileSync(SPEC, 'utf8')), signs = [...spec.fronts, ...spec.walls];
  const json = await download(signs.map((s) => s.place), { offline, refresh });
  const closed = leftOut(JSON.parse(readFileSync(CLOSED, 'utf8'))), projector = makeProjector(config);
  const elements = new Map(json.elements.map((e) => [`${e.type[0]}${e.id}`, e]));
  const places = new Map(signs.map((s) => [s.place, placeOf(elements.get(s.place), s.place, closed, projector)]));
  const got = await placeSigns(spec, places, JSON.parse(readFileSync(`${DATA}food.json`, 'utf8')));
  const file = fileOf(got.rows);
  if (write) writeFileSync(OUT_FILE, file.replace(/\n/g, '\r\n'));
  return { ...got, file };
}
