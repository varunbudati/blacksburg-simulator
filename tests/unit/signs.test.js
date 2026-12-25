// The names on the shop fronts: the lettering, the layer, and every board of signs-data.js on the shipped town. The
// names themselves are read from the data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { SIGNS } from '../../src/realistic/signs-data.js';
import { colourOf, createSigns, fit, pack } from '../../src/realistic/signs.js';
import { contrast, flatBehind, freeBands, leftOut, nearWall, placeOf, placeSigns, town, wallFaced } from '../../tools/lib/signs.mjs';
import { areaOf, lettering, loadFronts, loadGround, openAt } from '../../tools/lib/food.mjs';
import { config as baked } from '../../tools/lib/terrain.mjs';
import { treePlace } from '../../src/world/trees.js';
import { makeProjector } from '../../src/shared/geo.js';
import { pointInRings } from '../../src/shared/poly.js';
import style from '../../src/styles/realistic.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const spec = JSON.parse(read('../../tools/signs.json')), config = JSON.parse(read('../../world.config.json'));
const overrides = JSON.parse(read('../../tools/food-overrides.json')), food = JSON.parse(read('../../public/data/food.json'));
const isFront = (row) => row.of.length === 3;
const em = (text) => 0.5 * text.length; // as wide as plain letters are, about

test('a short name is one line, a long one smaller or on two, and never wider than its board', () => {
  for (const [name, w, h] of [['Ab Cd', 4, 0.5], ['Abcdefgh Ijklmnop Qrstuvw', 2, 0.66], ['Abcdefghijklmnopqrstuvwxyz', 2, 0.4]]) {
    const { lines, px } = fit(em, name, w * 192, h * 192, 192);
    assert.equal(lines.join(' '), name, 'whole');
    assert.ok(Math.max(...lines.map(em)) * px <= w * 192, `${name} is wider than its board`);
    assert.ok(lines.length * px <= h * 192, `${name} is higher than its board`);
    assert.ok((px * 0.72) / 192 <= 0.401, 'no higher than 0.4 m');
  }
  assert.equal(fit(em, 'Ab Cd', 4 * 192, 0.66 * 192, 192).lines.length, 1);
  assert.equal(fit(em, 'Abcdefgh Ijklmnop Qrstuvw', 2 * 192, 0.66 * 192, 192).lines.length, 2);
});

test('the boards share one canvas without touching, half the size for a small screen', () => {
  for (const small of [false, true]) {
    const { width, height, cells } = pack(SIGNS, small);
    assert.equal(width, small ? 1024 : 2048);
    assert.ok(height <= width && Number.isInteger(Math.log2(height)), `${height} high`);
    cells.forEach(([x, y, w, h], i) => {
      assert.ok(x >= 0 && y >= 0 && x + w <= width && y + h <= height);
      for (const [a, b, c, d] of cells.slice(i + 1)) assert.ok(x + w < a || a + c < x || y + h < b || b + d < y, 'two boards touch');
    });
  }
});

test('no board is drawn stretched, however wide it is', () => {
  const rows = [...SIGNS, { w: 14.56, h: 0.41 }, { w: 30, h: 0.5 }];
  for (const small of [false, true]) {
    pack(rows, small).cells.forEach(([, , w, h], i) => {
      const off = (w / h) / (rows[i].w / rows[i].h);
      assert.ok(Math.abs(off - 1) < 0.03, `a ${rows[i].w} m board is stretched ${off.toFixed(2)}`);
    });
  }
});

// A canvas that draws nothing, or one that gives no context.
const canvas = (context = true) => () => ({
  getContext: () => (context ? { fillRect() {}, fillText() {}, measureText: (text) => ({ width: 50 * text.length }) } : null),
});

test('the layer is one mesh of two triangles a board, made with the first tile and released with it', () => {
  const scene = new THREE.Scene(), signs = createSigns({ scene, style, canvas: canvas() });
  const tile = SIGNS[0].tile, here = SIGNS.filter((s) => s.tile === tile).length;
  signs.add('999_999');
  assert.equal(scene.children.length, 0, 'nothing before a tile with a name');
  signs.add(tile);
  const [mesh] = scene.children;
  assert.equal(scene.children.length, 1);
  assert.equal(mesh.geometry.drawRange.count, 6 * here);
  assert.ok(2 * SIGNS.length <= 5000);
  signs.remove(tile);
  assert.equal(mesh.visible, false);
  signs.dispose();
  assert.equal(scene.children.length, 0);
});

test('where the canvas gives no context there are no names and no error', () => {
  const scene = new THREE.Scene(), signs = createSigns({ scene, style, canvas: canvas(false) });
  signs.add(SIGNS[0].tile);
  signs.dispose();
  assert.equal(scene.children.length, 0);
});

test('the letters stand upright and unmirrored, facing the way the board does', () => {
  const scene = new THREE.Scene(), signs = createSigns({ scene, style, canvas: canvas() });
  signs.add(SIGNS[0].tile);
  const { position, uv } = scene.children[0].geometry.attributes;
  SIGNS.filter((s) => s.tile === SIGNS[0].tile).forEach((row, k) => {
    const [a, b, c, d] = [0, 1, 2, 3].map((i) => ({ p: new THREE.Vector3().fromBufferAttribute(position, 4 * k + i), u: uv.getX(4 * k + i), v: uv.getY(4 * k + i) }));
    // the first triangle turns toward the street, the canvas runs left to right and top down as seen from there
    const out = b.p.clone().sub(a.p).cross(c.p.clone().sub(a.p)).normalize();
    assert.ok(out.x * row.n[0] + out.z * row.n[1] > 0.99, 'faces into the wall');
    assert.ok(d.p.y > a.p.y && c.p.y > b.p.y, 'the top corners are not on top');
    assert.ok(b.u > a.u && c.u > d.u, 'mirrored');
    assert.ok(d.v < a.v && c.v < b.v, 'upside down');
  });
  assert.match(scene.children[0].material.vertexShader, /\n\s*if \(distance\(aMid, cameraPosition\) > 150\.0\) gl_Position/, 'far names are drawn');
  signs.dispose();
});

test('a place on ground kept plain gets no board', async () => {
  const mine = SIGNS.find(isFront), [x, , z] = mine.at;
  const places = new Map([[mine.place, { id: mine.place, name: mine.name, x, z }]]);
  baked.plainGround.push([x - 1, z - 1, x + 1, z - 1, x + 1, z + 1, x - 1, z + 1]);
  try {
    const got = await placeSigns({ fronts: spec.fronts.filter((s) => s.place === mine.place), walls: [] }, places, { spots: [], shops: [] });
    assert.deepEqual(got.rows, []);
    assert.match(got.left[0].why, /plain/);
  } finally { baked.plainGround.pop(); }
});

test('a sign rests on a source dated 2025 or later, a map check date only on a recent one', () => {
  assert.match(spec.mapSince, /^\d{4}-\d\d-\d\d$/);
  for (const { place, open } of [...spec.fronts, ...spec.walls]) {
    assert.match(open, /202[5-9]/, `${place}: undated`);
    const survey = /^map survey (\S+)/.exec(open);
    if (survey) assert.ok(survey[1] >= spec.mapSince, `${place}: a map check of ${survey[1]} is too old`);
  }
});

test('every listed shop has a dated source that shows it open, or is its university\'s own page', () => {
  for (const [name] of food.shops) {
    const seen = overrides.seen.find((s) => s.name === name);
    assert.ok(seen, `${name} is listed with no source`);
    assert.match(seen.source, /202[4-9]|vt\.edu/, name);
  }
});

test('the downtown block of South Main is all downtown', () => {
  assert.equal(areaOf(979.9, 72.8, config.campus), 'downtown');
});

test('choosing a row arrives in front of its board, facing it', () => {
  const rows = [...food.spots, ...food.shops];
  for (const sign of SIGNS) {
    const [x, , z] = sign.at, [nx, nz] = sign.n;
    const [row] = rows.filter((r) => r[0] === sign.name && Math.hypot(r[4] - x, r[5] - z) < 40);
    const front = (row[6] - x) * nx + (row[7] - z) * nz, along = (row[6] - x) * nz - (row[7] - z) * nx;
    assert.ok(front >= 1.4 && front <= 16, `${sign.place}: ${front.toFixed(1)} m before its board`);
    assert.ok(Math.abs(along) <= 1.2, `${sign.place}: ${along.toFixed(1)} m to the side`);
    const turn = row[8] - Math.atan2(-nx, nz);
    assert.ok(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < 0.03, `${sign.place}: not facing it`);
  }
});

test('the camera behind an arrival sees the whole name, on a phone too', () => {
  const rows = [...food.spots, ...food.shops], ground = loadGround(SIGNS.map((s) => [s.at[0], s.at[2]]));
  for (const sign of SIGNS) {
    const [x, , z] = sign.at, [nx, nz] = sign.n;
    const [row] = rows.filter((r) => r[0] === sign.name && Math.hypot(r[4] - x, r[5] - z) < 40);
    const cx = row[6] + nx * 4.5, cz = row[7] + nz * 4.5;
    // the letters are a little narrower than lettering() reckons, and a phone held upright takes 0.65 m a metre off
    const wide = 0.82 * Math.min(sign.w, lettering(sign.name, sign.h));
    const narrow = (row[6] - x) * nx + (row[7] - z) * nz < 2; // where the road leaves only the foot of the wall
    assert.ok(narrow || 0.65 * Math.hypot(cx - x, cz - z) >= wide, `${sign.place}: too close to take in ${wide.toFixed(1)} m`);
    for (const end of [-wide / 2, wide / 2]) {
      const ex = x + nz * end, ez = z - nx * end;
      for (let k = 0; k <= 0.85; k += 0.02) assert.ok(openAt(ground, cx + (ex - cx) * k, cz + (ez - cz) * k), `${sign.place}: a wall or trunk before the name`);
    }
  }
});

test('no trunk stands between a board and the pavement before it', () => {
  for (const sign of SIGNS) {
    const [x, , z] = sign.at, [nx, nz] = sign.n, [tx, tz] = sign.tile.split('_').map(Number);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      let list;
      try { list = JSON.parse(read(`../../public/data/t/${tx + dx}_${tz + dz}.json`)).t; } catch { continue; }
      for (let i = 0; i < list.length; i += 4) {
        const t = treePlace(list, i, (tx + dx) * config.tileSize, (tz + dz) * config.tileSize);
        const front = (t.x - x) * nx + (t.z - z) * nz, along = (t.x - x) * nz - (t.z - z) * nx;
        assert.ok(!(front > 0 && front < 4 && Math.abs(along) < sign.w / 2 + 1.5), `${sign.place}: a tree ${front.toFixed(1)} m out, ${along.toFixed(1)} along`);
      }
    }
  }
});

test('every board is of a place of the hand-made list, seen open, not closed, and once on a front', () => {
  const listed = new Map([...spec.fronts, ...spec.walls].map((s) => [s.place, s]));
  const once = new Set();
  for (const row of SIGNS) {
    assert.ok(listed.get(row.place)?.open, `${row.place} has no source that shows it open`);
    assert.ok(!leftOut(overrides).some((c) => c.id === row.place), `${row.place} is left out of the map list`);
    const key = `${row.name}|${row.of[0]}|${row.of[1] ?? ''}`;
    assert.ok(!once.has(key), `${row.place} is named twice on one front`);
    once.add(key);
    assert.ok(!pointInRings([config.campus], row.at[0], row.at[2]), `${row.place} is on campus`);
    for (const ring of config.plainGround) assert.ok(!pointInRings([ring], row.at[0], row.at[2]), `${row.place} is on plain ground`);
    // a place to eat is called what the map screen calls it
    const at = food.spots.filter((s) => Math.hypot(s[4] - row.at[0], s[5] - row.at[2]) < 40);
    if (at.some((s) => s[0].toLowerCase() === row.name.toLowerCase())) assert.ok(at.some((s) => s[0] === row.name), row.place);
  }
});

test('a place the map list leaves out gets no name either', () => {
  const lists = { closed: [{ id: 'n1' }], chain: [{ id: 'n2' }], unseen: [{ id: 'n3' }] };
  assert.deepEqual(leftOut(lists).map((c) => c.id), ['n1', 'n2', 'n3']);
});

test('every board has a row of its name in the map list, and faces the spot one arrives at', () => {
  const rows = [...food.spots, ...food.shops];
  for (const sign of SIGNS) {
    const [x, , z] = sign.at, [nx, nz] = sign.n;
    const near = rows.filter((r) => r[0] === sign.name && Math.hypot(r[4] - x, r[5] - z) < 40);
    assert.ok(near.length > 0, `${sign.place} has no row of its name`);
    if (!isFront(sign)) assert.ok(near.some((r) => (r[6] - x) * nx + (r[7] - z) * nz > 0), `${sign.place} faces away from where one arrives`);
  }
});

test('a place the rules leave out is refused', () => {
  const projector = makeProjector(config), lat = 37.23, lon = -80.42;
  const of = (tags) => () => placeOf({ lat, lon, tags }, 'n1', [{ id: 'n2' }], projector);
  assert.equal(of({ name: 'A', shop: 'books' })().name, 'A');
  assert.throws(of({ name: 'A', shop: 'books', brand: 'B' }), /brand/);
  assert.throws(of({ name: 'A', shop: 'tobacco' }), /kind/);
  assert.throws(of({ name: 'A', 'disused:shop': 'books' }), /closed/);
  assert.throws(of({ shop: 'books' }), /no name/);
  assert.throws(() => placeOf({ lat, lon, tags: { name: 'A' } }, 'n2', [{ id: 'n2' }], projector), /left out/);
});

test('the wall faced is the whole straight stretch, and the free heights leave the windows out', () => {
  const ring = [0, 0, 4, 0, 10, 0, 10, 8, 0, 8];
  const wall = wallFaced(ring, { x: 7, z: -3, yaw: Math.PI });
  assert.ok(wall, 'no wall met');
  assert.equal(Math.round(wall.len), 10);
  const free = freeBands({ windowType: 1, style: [3.5] }, 2.3, 7);
  assert.ok(free.length > 0 && free.every(([a, b]) => b <= 0.28 * 3.5 || a >= 0.8 * 3.5));
});

test('every board lies flat on its building, inside its unit, over the door and clear of the windows', async () => {
  const { built, ground } = await town(SIGNS.map((s) => [s.at[0], s.at[2]]));
  for (const row of SIGNS) {
    const { mesh, got } = built(row.tile), told = got.get(row.of[0]);
    assert.ok(told, `${row.place}: its building is not in its tile`);
    const [x, y, z] = row.at, [nx, nz] = row.n;
    // over a stone tablet the board lies on the stone, a step proud of the wall round it
    const unit = isFront(row) ? told.fronts.find((f) => f.entry.at === row.of[1]).entry.units[row.of[2]] : null;
    // a board deeper than the front's band lies on the band, proud of the wall over it
    const step = unit?.plaque ? 0.06 : unit?.band && row.board ? 0.12 : undefined;
    const out = flatBehind(nearWall(mesh, { x, z, nx, nz }, row.w / 2 + 0.5), y, row.w, row.h, step);
    assert.ok(out !== null && Math.abs(out + 0.012) < 0.03, `${row.place}: not flat behind, ${out}`);
    const bottom = y - row.h / 2, top = y + row.h / 2;
    if (isFront(row)) {
      const front = told.fronts.find((f) => f.entry.at === row.of[1]);
      const space = front.spaces.find((s) => s.unit === row.of[2]);
      const mid = (space.from + space.to) / 2, F = space.face(mid), [px, , pz] = F.at(mid - F.piece.s0, 0, 0);
      const s = mid + (x - px) * F.piece.nz - (z - pz) * F.piece.nx;
      assert.ok(s - row.w / 2 >= space.from + 0.09 && s + row.w / 2 <= space.to - 0.09, `${row.place}: outside its unit`);
      // a marquee's own board, or over the head of a shop's door
      if (space.board) assert.ok(bottom >= space.board[0] - 0.01 && top <= space.board[1] + 0.01, `${row.place}: off the board`);
      else assert.ok(bottom >= space.floor + 2.7, `${row.place}: ${bottom - space.floor} m over the floor`);
      // capitals of 0.35 m or so wherever the wall under the windows has room for them
      if (space.band && space.sill - space.band[0] >= 0.75) assert.ok(row.h >= 0.6, `${row.place}: only ${row.h} m high`);
    } else {
      const { rec, dress, door } = told;
      for (const k of [-row.w / 2, 0, row.w / 2]) {
        const floor = ground.store.heightAt(x + nz * k + nx * 0.3, z - nx * k + nz * 0.3);
        assert.ok(bottom >= floor + 2.27, `${row.place}: ${(bottom - floor).toFixed(2)} m over the ground`);
      }
      const [a, b] = [bottom - rec.base + 0.02, top - rec.base - 0.02];
      const free = freeBands(dress, a, b);
      assert.ok(free.length === 1 && free[0][0] === a && free[0][1] === b, `${row.place}: over a window`);
      if (door && Math.abs((door.x - x) * nx + (door.z - z) * nz) < 0.4 && Math.abs((door.x - x) * nz - (door.z - z) * nx) < row.w / 2 + door.half) {
        assert.ok(bottom >= rec.base + door.high, `${row.place}: over its door`);
      }
    }
  }
});

test('a blank stone tablet over a door is covered by the name, not left beside it', async () => {
  const fronts = await loadFronts();
  const over = SIGNS.filter(isFront).map((row) => ({ row, entry: fronts.find((e) => e.at === row.of[1] && e.id === row.of[0]) }))
    .filter(({ row, entry }) => entry.units[row.of[2]].plaque);
  assert.ok(over.length > 0, 'no name on a front with a tablet');
  const { built } = await town(over.map(({ row }) => [row.at[0], row.at[2]]));
  for (const { row, entry } of over) {
    const space = built(row.tile).got.get(row.of[0]).fronts.find((f) => f.entry.at === row.of[1]).spaces.find((s) => s.unit === row.of[2]);
    // measured on the mesh: just over and just under the board there is bare wall, not the stone
    const [x, y, z] = row.at, [nx, nz] = row.n, near = nearWall(built(row.tile).mesh, { x, z, nx, nz }, row.w / 2 + 0.5);
    for (const edge of [y + row.h / 2 + 0.015, y - row.h / 2 - 0.015]) {
      const out = flatBehind(near, edge, 1, 0.02);
      assert.ok(out !== null && out < -0.05, `${row.place}: the stone shows past the board, ${out}`);
    }
    assert.ok(space.tablet, `${row.place}: no tablet told of`);
    assert.ok(row.w >= entry.units[row.of[2]].wide, `${row.place}: narrower than the tablet`);
  }
});

test('the letters stand out from what they are on', async () => {
  const fronts = await loadFronts();
  for (const row of SIGNS) {
    let key = row.board;
    if (!key) {
      const entry = fronts.find((e) => e.at === row.of[1] && e.id === row.of[0]);
      assert.ok(entry, `${row.place}: no front`);
      key = `fronts.${entry.units[row.of[2]]?.band ?? 'board'}`;
    }
    const c = contrast(colourOf(style, key), colourOf(style, `signs.${row.ink}`));
    assert.ok(c >= 4.5, `${row.place}: ${c.toFixed(2)} on ${key}`);
  }
});

test('the fronts\' boards are the same when worked out again from the shipped town', async () => {
  const mine = SIGNS.filter(isFront), places = new Map(mine.map((r) => [r.place, { id: r.place, name: r.name, x: r.at[0], z: r.at[2] }]));
  const fronts = spec.fronts.filter((s) => places.has(s.place));
  const once = async () => (await placeSigns({ fronts, walls: [] }, places, { spots: [], shops: [] })).rows;
  const rows = await once();
  assert.deepEqual(rows, mine);
  assert.deepEqual(await once(), rows);
});
