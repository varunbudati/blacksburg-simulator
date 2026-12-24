import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dressFor, contrast, LAYER, LEAF_CONTRAST } from '../../src/realistic/rules.js';
import realistic from '../../src/styles/realistic.js';
import classic from '../../src/styles/classic.js';
import { buildTileBuildings } from '../../src/world/buildings.js';
import { facadesOf } from '../../src/world/roofs.js';
import { rgb, FACADE } from '../../src/world/batch.js';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { pointInRings } from '../../src/shared/poly.js';
import { parseKey } from '../../src/shared/tilegrid.js';
import { shippedTiles } from './shipped.js';

const DATA = fileURLToPath(new URL('../../public/data/t/', import.meta.url));
const config = JSON.parse(readFileSync(new URL('../../world.config.json', import.meta.url)));

// The vertex average of the outline, as the caller of dressFor places a building on or off the campus.
function onCampus({ rings: [ring] }) {
  let x = 0, z = 0;
  for (let i = 0; i < ring.length; i += 2) { x += ring[i]; z += ring[i + 1]; }
  return pointInRings([config.campus], (2 * x) / ring.length, (2 * z) / ring.length);
}
const given = (rec, lv) => ({ height: (rec.roof ? facadesOf(rec.roof, rec.base).height : rec.top) - rec.base, lv, campus: onCampus(rec) });

const shipped = shippedTiles().flatMap(file => {
  const json = JSON.parse(readFileSync(DATA + file, 'utf8')), [tx, tz] = parseKey(file.slice(0, -5));
  const lv = new Map(json.b?.map(b => [b.id, b.lv ?? 0]));
  return decodeBuildings(json, tx, tz).map(rec => ({ rec, ctx: given(rec, lv.get(rec.id)), json }));
});
const dressed = shipped.map(b => ({ ...b, dress: dressFor(b.rec, b.ctx) }));
const byId = id => dressed.find(b => b.rec.id === id);

// A made-up square building of `area` m2, with a gabled or a flat roof.
function made(id, kind, area = 100, pitched = true) {
  const s = Math.sqrt(area);
  return { id, kind, base: 0, top: 7, rings: [[0, 0, s, 0, s, s, 0, s]], gaps: [], roof: { faces: [{ flat: !pitched }] } };
}
const dress = (rec, campus = false) => dressFor(rec, { height: 6, lv: 2, campus });
const many = (kind, { area, pitched, campus } = {}) => Array.from({ length: 1000 }, (_, i) => dress(made(`w${7000000 + i * 131}`, kind, area, pitched), campus));
const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);

test('the same id gets the same dress every time', () => {
  for (const { rec, ctx, dress: first } of dressed) assert.deepEqual(dressFor(rec, ctx), first, rec.id);
  const walls = new Set(many('house').map(d => d.wall.join()));
  assert.ok(walls.size > 50, `${walls.size} wall colours among 1000 houses`);
});

test('relation parts match', () => {
  for (const kind of ['house', 'apartments', 'retail', 'university']) {
    for (let i = 0; i < 50; i++) assert.deepEqual(dress(made(`r${i}_1`, kind)), dress(made(`r${i}`, kind)), `${kind} r${i}`);
  }
});

test('a small part of a relation is of the class of the largest', () => {
  for (const [kind, area, pitched, campus] of [['yes', 900, false, true], ['yes', 900, false, false], ['university', 900, false, true], ['service', 400, true, false]]) {
    const big = dress(made('r5', kind, area, pitched), campus);
    const small = { ...made('r5_1', kind, 60, true), main: { area, pitched } };
    assert.equal(dress(small, campus).cls, big.cls, kind);
    assert.equal(dress(small, campus).wallLayer, big.wallLayer, kind);
    assert.notEqual(dress({ ...small, main: null }, campus).cls, big.cls, kind);
  }
});

test('a campus hall is stone with slate', () => {
  for (const d of [...many('university'), ...many('dormitory', { campus: true }), ...many('yes', { area: 900, campus: true })]) {
    assert.equal(d.cls, 'campusOld');
    assert.equal(d.wallLayer, LAYER.stone);
    assert.equal(d.roofLayer, LAYER.slate);
    assert.equal(d.windowType, 2);
    assert.equal(d.door.type, 'hall');
  }
  const big = many('college', { area: 2000, pitched: false });
  assert.deepEqual([...new Set(big.map(d => d.cls))], ['campusBig']);
  for (const d of big) assert.equal(d.windowType, d.wallLayer === LAYER.stone ? 2 : 3);
  assert.equal(dress(made('w1', 'dormitory')).cls, 'apartment');
  assert.equal(dress(made('w1', 'yes', 900)).cls, 'civic');
  assert.equal(dress(made('w1', 'yes', 400), true).cls, 'civic');
});

test('a named hall or library is never brick or concrete', () => {
  const big = i => ({ ...made(`w${7000000 + i}`, 'university', 2000, false), name: i % 2 ? 'Some Hall' : 'Some Library' });
  for (let i = 0; i < 200; i++) assert.equal(dress(big(i)).wallLayer, LAYER.stone);
  for (const { rec, dress: d } of dressed) {
    if (d.cls.startsWith('campus') && /\b(Hall|Library)\b/.test(rec.name ?? '')) assert.equal(d.wallLayer, LAYER.stone, rec.name);
  }
});

test('the university\'s bookstore and hotel are stone, and a bank is not', () => {
  const named = name => dressed.find(d => d.rec.name === name).dress;
  for (const name of ['Virginia Tech University Bookstore', 'The Inn at Virginia Tech', 'Skelton Conference Center']) {
    assert.equal(named(name).cls, 'shop', name);
    assert.equal(named(name).wallLayer, LAYER.stone, name);
  }
  assert.notEqual(named('Atlantic Union Bank').wallLayer, LAYER.stone);
});

test('a big service building is no shed, and a named outbuilding is not sheet metal', () => {
  const exchange = dressed.find(d => d.rec.name === 'Verizon Building').dress;
  assert.equal(exchange.cls, 'civic');
  assert.ok(exchange.windowType > 0 && exchange.door);
  assert.equal(dress(made('w1', 'service', 40)).cls, 'outbuilding');
  for (const d of dressed.filter(d => d.dress.cls === 'outbuilding' && d.rec.name)) assert.notEqual(d.dress.wallLayer, LAYER.metal, d.rec.name);
});

test('shops and houses inside campus keep their class', () => {
  // the university bookstore, a house and a fraternity house
  for (const [name, id, cls] of [['Virginia Tech University Bookstore', null, 'shop'], [null, 'w54783313', 'house'], [null, 'w54782253', 'house']]) {
    const b = id ? byId(id) : dressed.find(d => d.rec.name === name);
    assert.ok(b.ctx.campus, `${b.rec.id} is inside the campus outline`);
    assert.equal(b.dress.cls, cls, b.rec.id);
  }
  assert.equal(byId('w622494127').dress.cls, 'shop', 'CVS Pharmacy');
});

test('the campus outline holds the halls and leaves the north-west corner out', () => {
  const inside = (x, z) => pointInRings([config.campus], x, z);
  assert.ok(inside(-144, -100), 'the lawn side of the old halls');
  assert.ok(inside(200, 500), 'the residence halls');
  assert.ok(!inside(-800, -500), 'the north-west corner');
  assert.ok(!inside(700, -200), 'downtown');
});

test('a house gets a door', () => {
  for (const d of many('house')) assert.equal(d.door.type, 'house');
  for (const { rec, dress: d } of dressed) if (d.cls === 'house') assert.equal(d.door?.type, 'house', rec.id);
});

test('a door leaf stands out from the casing round it', () => {
  // the casing and surround are drawn in the trim colour
  let doors = 0;
  for (const { rec, dress: d } of dressed) {
    if (!d.door) continue;
    doors++;
    assert.ok(contrast(d.door.col, d.trim) >= LEAF_CONTRAST, `${rec.id}: ${contrast(d.door.col, d.trim).toFixed(2)}`);
  }
  assert.ok(doors > 500, `${doors} doors`);
});

test('sheds have no windows', () => {
  for (const d of many('shed')) { assert.equal(d.windowType, 0); assert.equal(d.style[2], 1e6); assert.equal(d.door, null); }
  for (const kind of ['garage', 'garages', 'carport']) assert.equal(dress(made('w1', kind)).door.type, 'garage');
  for (const d of many('greenhouse')) assert.equal(d.wallLayer, LAYER.plaster);
});

test('a flat face gets gravel or membrane', () => {
  const flats = many('retail', { pitched: false });
  const gravel = flats.filter(d => d.flatLayer === LAYER.gravel), membrane = flats.filter(d => d.flatLayer === LAYER.plaster);
  assert.equal(gravel.length + membrane.length, flats.length);
  assert.ok(Math.abs(gravel.length - 500) < 50, `${gravel.length} of 1000 are gravel`);
  assert.ok(gravel[0].flat[0] < membrane[0].flat[0], 'the membrane is the paler');
});

test('the extras follow the roof and the walls', () => {
  for (const d of many('house', { pitched: false })) { assert.equal(d.eave, 0); assert.equal(d.chimney, null); assert.equal(d.cornice, 'coping'); }
  for (const d of many('house')) { assert.equal(d.eave, 0.35); assert.equal(d.cornice, null); }
  for (const d of many('apartments')) assert.equal(d.eave, 0.25);
  for (const d of many('retail', { pitched: false })) {
    assert.equal(d.cornice, d.wallLayer === LAYER.brick || d.wallLayer === LAYER.darkBrick ? 'bracket' : 'coping');
  }
  assert.equal(dress(made('w1', 'warehouse', 900, false)).cornice, null);
  assert.equal(dress(made('w1', 'shed', 20, false)).cornice, null);
  for (const d of [...many('house', { area: 40 }), ...many('house', { area: 320 }), ...many('apartments', { area: 100 })]) assert.equal(d.porch, false);
});

test('trim goes with the walls', () => {
  const { trim } = realistic.materials;
  const is = (d, list) => same(d.trim, rgb(list[0][0]));
  for (const d of many('university')) assert.ok(is(d, trim.campus));
  for (const d of many('house')) {
    const painted = d.wallLayer === LAYER.siding, brick = d.wallLayer === LAYER.brick || d.wallLayer === LAYER.darkBrick;
    assert.ok(is(d, painted || brick ? trim.light : trim.other));
    assert.equal(d.trimLayer, painted ? LAYER.plaster : LAYER.concrete);
    assert.deepEqual(d.post.col, d.trim);
  }
});

test('every shipped building gets a whole dress', () => {
  assert.ok(dressed.length > 900);
  const colour = (c, what) => assert.ok(c?.length === 3 && c.every(v => v >= 0 && v <= 1.1), `${what}: ${c}`);
  const layer = (l, what) => assert.ok(Number.isInteger(l) && l >= 0 && l <= 9, `${what}: ${l}`);
  for (const { rec, dress: d } of dressed) {
    for (const k of ['wall', 'roof', 'flat', 'trim']) colour(d[k], `${rec.id} ${k}`);
    for (const k of ['wallLayer', 'roofLayer', 'flatLayer', 'trimLayer']) layer(d[k], `${rec.id} ${k}`);
    for (const k of ['glass', 'step', 'post', 'door', 'chimney']) {
      assert.notEqual(d[k], undefined, `${rec.id} ${k}`);
      if (d[k]) { colour(d[k].col, `${rec.id} ${k}`); layer(d[k].layer, `${rec.id} ${k}`); }
    }
    assert.ok(Number.isInteger(d.windowType) && d.windowType >= 0 && d.windowType <= 5, rec.id);
    assert.ok(d.style.length === 4 && d.style.every(Number.isFinite), rec.id);
    assert.ok(d.seed >= 0 && d.seed <= 1, rec.id);
    assert.equal(typeof d.porch, 'boolean');
    assert.ok([0, 0.25, 0.35].includes(d.eave), rec.id);
    assert.ok([null, 'coping', 'bracket'].includes(d.cornice), rec.id);
  }
});

test('windows sit in the same rows as in Classic', () => {
  // Flat-topped and without its passages, so that no low eave lowers the rows of one stretch.
  let checked = 0;
  for (const { rec: shippedRec, ctx, json } of dressed) {
    if (shippedRec.kind === 'stadium' || checked >= 300) continue;
    const rec = { ...shippedRec, roof: null, gaps: [] };
    const d = dressFor(rec, given(rec, ctx.lv));
    const mesh = buildTileBuildings({ json, records: [rec] });
    if (!mesh.isMesh) continue;
    const { aFac, aStyle } = mesh.geometry.attributes;
    for (let i = 0; i < aFac.count; i++) {
      if (aFac.getW(i) !== FACADE) continue;
      assert.ok(Math.abs(aStyle.getX(i) - d.style[0]) < 1e-5, `${rec.id}: ${d.style[0]} m floors, Classic ${aStyle.getX(i)}`);
      checked++;
      break;
    }
  }
  assert.equal(checked, 300);
});

test('shares are near the table', () => {
  const rows = [
    ['industrial', {}, { metal: 70, concrete: 30 }, { metal: 100 }],
    ['shed', {}, { siding: 60, metal: 25, brick: 15 }, { shingle: 70, metal: 30 }],
    ['church', {}, { brick: 65, stone: 20, siding: 15 }, { slate: 50, shingle: 50 }],
    ['university', { area: 2000, pitched: false }, { stone: 70, darkBrick: 15, concrete: 15 }, { slate: 100 }],
    ['house', {}, { siding: 70, bricks: 25, plaster: 5 }, { shingle: 75, metal: 17, slate: 8 }],
    ['apartments', {}, { bricks: 70, siding: 30 }, { shingle: 100 }],
    ['retail', {}, { bricks: 65, plaster: 25, concrete: 10 }, { shingle: 60, metal: 40 }],
    ['civic', {}, { bricks: 75, concrete: 25 }, { shingle: 100 }],
    ['parking', {}, { concrete: 100 }, { concrete: 100 }],
  ];
  const name = Object.fromEntries(Object.entries(LAYER).map(([k, v]) => [v, k]));
  for (const [kind, opts, walls, roofs] of rows) {
    const all = many(kind, opts);
    for (const [key, table] of [['wallLayer', walls], ['roofLayer', roofs]]) {
      const got = {};
      for (const d of all) {
        let m = name[d[key]];
        if (table.bricks && (m === 'brick' || m === 'darkBrick')) m = 'bricks';
        got[m] = (got[m] ?? 0) + 0.1;
      }
      for (const m of new Set([...Object.keys(table), ...Object.keys(got)])) {
        assert.ok(Math.abs((got[m] ?? 0) - (table[m] ?? 0)) <= 5, `${kind} ${key} ${m}: ${(got[m] ?? 0).toFixed(1)}%, table ${table[m] ?? 0}%`);
      }
    }
  }
  const houses = many('house');
  const share = f => houses.filter(f).length / 10;
  assert.ok(Math.abs(share(d => d.porch) - 55) <= 5);
  assert.ok(Math.abs(share(d => d.chimney) - 60) <= 5);
});

test('one choice does not steer another', () => {
  // Siding houses take every siding colour and every roof, so no two letters roll alike.
  const siding = many('house').filter(d => d.wallLayer === LAYER.siding);
  assert.equal(new Set(siding.map(d => d.door.col.join())).size, 5);
  assert.equal(new Set(siding.map(d => d.wall.map(v => (v / d.wall[0]).toFixed(3)).join())).size, 8, 'every siding colour');
  for (const layer of [LAYER.shingle, LAYER.metal, LAYER.slate]) assert.ok(siding.some(d => d.roofLayer === layer));
  const porches = siding.filter(d => d.porch), chimneys = porches.filter(d => d.chimney).length / porches.length;
  assert.ok(Math.abs(chimneys - 0.6) < 0.08, `${chimneys} of houses with a porch have a chimney`);
});

test('low walls keep a window row', () => {
  // The sill and height of types 1 to 3, as fractions of the floor height (the shader's table).
  for (const [sill, height] of [[0.28, 0.52], [0.22, 0.62], [0.24, 0.56]]) assert.ok(sill + 0.6 * height <= 0.612);
  for (const { rec, dress: d } of dressed) {
    if (d.windowType >= 1 && d.windowType <= 3) assert.ok(d.style[1] < d.style[2] - 0.5, `${rec.id}: windows ${d.style[1]} in bays ${d.style[2]}`);
  }
});

test('Realistic keeps Classic for everything but the materials', () => {
  for (const k of ['palette', 'light', 'fog', 'facade']) assert.equal(realistic[k], classic[k], k);
  assert.equal(realistic.id, 'realistic');
});

test('a parking deck is marked for open floors, and a shed is not', () => {
  const [deck] = many('parking'), [shed] = many('shed');
  assert.ok(deck.windowType === 0 && deck.style[1] < 0, `${deck.style}`);
  assert.equal(shed.style[1], 0);
});
