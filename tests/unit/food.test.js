import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePlaces, parseShops, apart, onePerPlace, areaOf, labelled, arrivalSpot, sidesOf, doorsOf, onStreet, awayFrom, ruleDoors, foodQuery, loadFronts } from '../../tools/lib/food.mjs';
import { decodeBuildings } from '../../src/shared/tiledata.js';
import { surroundings, frontOf } from '../../src/realistic/site.js';
import { config } from '../../tools/lib/terrain.mjs';

const answer = {
  osm3s: { timestamp_osm_base: '2026-12-24T01:02:03Z' },
  elements: [
    { type: 'node', id: 1, lat: 37.23, lon: -80.41, tags: { amenity: 'cafe', name: 'Made-up Cafe', 'addr:housenumber': '1', 'addr:street': 'Main' } },
    { type: 'way', id: 2, center: { lat: 37.231, lon: -80.411 }, tags: { amenity: 'fast_food', name: 'Made-up Burgers' } },
    { type: 'relation', id: 3, center: { lat: 37.232, lon: -80.412 }, tags: { shop: 'pastry', name: 'Made-up Pastry' } },
    { type: 'node', id: 4, lat: 37.23, lon: -80.41, tags: { amenity: 'restaurant' } },
    { type: 'node', id: 5, lat: 37.23, lon: -80.41, tags: { amenity: 'bar', name: 'Gone', disused: 'yes' } },
    { type: 'node', id: 6, lat: 37.23, lon: -80.41, tags: { amenity: 'pub', name: 'Gone Too', 'disused:amenity': 'pub' } },
    { type: 'node', id: 7, lat: 37.23, lon: -80.41, tags: { amenity: 'biergarten', name: 'Garden', 'was:name': 'Older' } },
  ],
};

test('the one query asks for food, bakeries, breweries, shops and shows in the town box, with centres', () => {
  const q = foodQuery();
  assert.match(q, /\[bbox:[\d.,-]+\]/);
  assert.match(q, /nwr\["amenity"~"\^\(restaurant\|cafe\|bar\|pub\|fast_food\|ice_cream\|food_court\|biergarten\)\$"\]/);
  for (const part of ['nwr["craft"="brewery"];', 'nwr["shop"];', 'nwr["amenity"~"^(cinema|theatre|arts_centre)$"];',
    'nwr["tourism"~"^(museum|gallery)$"];', 'nwr["leisure"="amusement_arcade"];']) assert.ok(q.includes(part), part);
  assert.match(q, /out center tags;/);
});

test('parses nodes, ways and relations', () => {
  const got = parsePlaces(answer);
  assert.deepEqual(got.map((p) => [p.id, p.kind, p.lat]), [['n1', 'cafe', 37.23], ['w2', 'fast food', 37.231], ['r3', 'bakery', 37.232], ['n7', 'bar', 37.23]]);
});

const node = (id, tags) => ({ type: 'node', id, lat: 37.23, lon: -80.41, tags });
const elements = (...list) => ({ elements: list.map((tags, i) => node(i + 1, tags)) });

test('a brewery is a place to drink, unless the map says it is something else first', () => {
  const got = parsePlaces(elements({ craft: 'brewery', name: 'Made-up Ales' }, { craft: 'brewery', amenity: 'pub', name: 'Made-up Taps' }, { craft: 'sawmill', name: 'Made-up Saws' }));
  assert.deepEqual(got.map((p) => p.kind), ['brewery', 'pub']);
});

test('shops and shows get their kind from the table, and nothing else is listed', () => {
  const tags = [{ shop: 'books' }, { shop: 'jewelry' }, { shop: 'convenience' }, { shop: 'health_food' }, { shop: 'country_store' },
    { amenity: 'cinema' }, { amenity: 'theatre' }, { amenity: 'arts_centre' }, { tourism: 'museum' }, { tourism: 'gallery' }, { leisure: 'amusement_arcade' }];
  assert.deepEqual(parseShops(elements(...tags.map((t, i) => ({ ...t, name: `Made-up ${i}` })))).map((p) => p.kind),
    ['books', 'jewelry', 'market', 'food shop', 'garden', 'cinema', 'theater', 'theater', 'museum', 'gallery', 'arcade']);
  const not = [{ shop: 'tobacco' }, { shop: 'e-cigarette' }, { shop: 'cannabis' }, { shop: 'erotic' }, { shop: 'alcohol' }, { shop: 'hairdresser' },
    { shop: 'beauty' }, { shop: 'tattoo' }, { shop: 'car_repair' }, { shop: 'laundry' }, { shop: 'storage_rental' }, { shop: 'mall' }, { office: 'company' }];
  assert.deepEqual(parseShops(elements(...not.map((t) => ({ ...t, name: 'Made-up' })))), []);
});

test('no chain by its brand tag, no place that is gone and no food place among the shops', () => {
  assert.deepEqual(parseShops(elements(
    { shop: 'clothes', name: 'A', brand: 'Made-up' }, { shop: 'clothes', name: 'B', 'brand:wikidata': 'Q1' }, { shop: 'books', name: 'C', disused: 'yes' },
    { shop: 'books', name: 'D', 'was:shop': 'books' }, { 'disused:tourism': 'museum', tourism: 'museum', name: 'E' }, { shop: 'books' },
    { shop: 'books', amenity: 'cafe', name: 'F' }, { shop: 'gift', name: 'Dr. Made Up' },
  )), []);
});

test('a place listed with the food, or on the map screen already, is not listed again', () => {
  const s = (name, x, building = null) => ({ name, x, z: 0, building });
  const got = apart([s('Twin', 10), s('Twin', 200), s('Inside', 90, 'w1'), s('Known Place', 0), s('Own', 0)], [s('twin ', 0), s('Inside', 0, 'w1')], ['known place']);
  assert.deepEqual(got.map((p) => [p.name, p.x]), [['Twin', 200], ['Own', 0]]);
});

const at = (id, name, x, z, building = null) => ({ id, name, x, z, building, ids: [id] });

test('drops disused, nameless and listed closed', () => {
  assert.equal(parsePlaces(answer).some((p) => ['n4', 'n5', 'n6'].includes(p.id)), false);
  const { places, gone, missing } = onePerPlace([at('n1', 'A', 0, 0), at('n2', 'B', 90, 0), at('w3', 'B', 92, 0)], [{ id: 'n2', name: 'B' }, { id: 'n99', name: 'Old' }]);
  assert.deepEqual(places.map((p) => p.id), ['n1'], 'closing one of a double closes the place');
  assert.deepEqual([gone.map((c) => c.id), missing.map((c) => c.id)], [['n2'], ['n99']]);
});

test('a double is one', () => {
  const got = onePerPlace([
    at('n1', 'Same', 0, 0), at('w2', 'same ', 20, 0),           // within 25 m
    at('n3', 'Far', 0, 0, 'w9'), at('w4', 'Far', 60, 0, 'w9'),  // in one building
    at('n5', 'Two', 0, 0), at('n6', 'Two', 40, 0),              // neither
  ], []).places;
  assert.deepEqual(got.map((p) => p.id).sort(), ['n5', 'n6', 'w2', 'w4']);
});

test('areas', () => {
  const campus = config.campus;
  assert.equal(areaOf(0, 0, campus), 'campus');
  assert.equal(areaOf(600, -300, campus), 'downtown');
  assert.equal(areaOf(800, 400, campus), 'south');
  assert.equal(areaOf(800, -900, campus), 'north');
  assert.equal(areaOf(-1500, 0, campus), 'west');
  assert.equal(areaOf(2500, -300, campus), 'other');
});

test('three in one building make a group', () => {
  const p = (name, building, more = {}) => ({ name, building, area: 'downtown', buildingName: null, street: '', address: '', ...more });
  const hall = { buildingName: 'Made-up Hall' };
  const got = labelled([p('a', 'w1', hall), p('b', 'w1', hall), p('c', 'w1', hall), p('d', 'w2'), p('e', 'w2'),
    p('f', 'w3', { address: '9 Road', street: 'Road' }), p('g', 'w3'), p('h', 'w3'),
    p('Chain', 'w4', { street: 'North Road' }), p('Chain', 'w5', { buildingName: 'Mall' })]);
  assert.deepEqual(got.map((s) => s.group), ['Made-up Hall', 'Made-up Hall', 'Made-up Hall', '', '', '9 Road', '9 Road', '9 Road', '', '']);
  assert.deepEqual(got.map((s) => s.where), ['', '', '', '', '', '', '', '', 'North Road', 'Mall']);
});

test('a building called what the place is called does not tell two apart', () => {
  const p = (building, buildingName, street) => ({ name: 'Twice', building, area: 'south', buildingName, street, address: '' });
  assert.deepEqual(labelled([p('w1', 'twice ', 'Low Road'), p('w2', null, 'High Road')]).map((s) => s.where), ['Low Road', 'High Road']);
});

// A building from x 0 to 20 and z 0 to 10, a street along its south side and one, further off, along its north side.
const rec = { id: 'w1', rings: [[0, 0, 20, 0, 20, 10, 0, 10]], gaps: [], base: 0 };
const json = { b: [{ id: 'w1', r: [[0, 0, 200, 0, 200, 100, 0, 100]] }], p: [
  { k: 'road', w: 6, pts: [-100, 200, 300, 200] }, { k: 'road', w: 6, pts: [-100, -250, 300, -250] },
] };
const walls = () => {
  const f = frontOf(rec, surroundings([{ tx: 0, tz: 0, json }])(0, 0), () => 0);
  return [f, ...f.others];
};
const inHouse = (x, z) => x > 0 && x < 20 && z > 0 && z < 10;

test('arrival is before the nearest road wall, facing it', () => {
  const south = arrivalSpot({ x: 5, z: 7, walls: walls(), open: (x, z) => !inHouse(x, z) });
  assert.deepEqual(south, { x: 5, z: 14, yaw: 0 }); // 4 m out, looking north at the wall
  const north = arrivalSpot({ x: 5, z: 2, walls: walls(), open: (x, z) => !inHouse(x, z) });
  assert.deepEqual([north.x, north.z, Math.abs(north.yaw)], [5, -4, Math.round(Math.PI * 1000) / 1000]);
  // 0.8 m in from the end of the wall
  assert.equal(arrivalSpot({ x: -9, z: 9.9, walls: walls(), open: (x, z) => !inHouse(x, z) }).x, 0.8);
});

test('arrival comes closer, then steps along, to have itself and 4 m behind it open', () => {
  // something from z 16 on: 4 and 3 and 2 m out all want 4 m behind, which only 2 m out has
  const near = arrivalSpot({ x: 5, z: 7, walls: walls(), open: (x, z) => !inHouse(x, z) && z <= 16 });
  assert.deepEqual([near.x, near.z], [5, 12]);
  const along = arrivalSpot({ x: 5, z: 7, walls: walls(), open: (x, z) => !inHouse(x, z) && !(z > 10 && Math.abs(x - 5) < 1) });
  assert.deepEqual([along.x, along.z], [3, 14]); // 2 m along the wall from where it was
  assert.equal(arrivalSpot({ x: 5, z: 7, walls: walls(), open: () => false }), null);
});

test('arrival is before the door of a front, where the building has one', () => {
  const entry = { id: 'w1', walls: [[0, 10, 20, 10]], units: [{ w: 0.5, door: null }, { w: 0.5, door: 0 }] };
  const doors = doorsOf(entry);
  assert.deepEqual(doors, [{ x: 15, z: 10, nx: 0, nz: 1, len: 0 }]);
  const spot = arrivalSpot({ x: 2, z: 5, walls: walls(), doors, open: (x, z) => !inHouse(x, z) });
  assert.deepEqual(spot, { x: 15, z: 14, yaw: 0 });
});

test('a front on another street than the place gives it no door', () => {
  const front = (at) => ({ at });
  assert.ok(onStreet(front('153 College Ave'), 'College Avenue'));
  assert.ok(onStreet(front('125 N Main'), 'North Main Street'));
  assert.ok(onStreet(front('S Main St, north of 105'), 'South Main Street'));
  assert.ok(onStreet(front('College Ave, between 149 and 153'), 'College Avenue'));
  assert.ok(onStreet(front('153 College Ave'), ''), 'a place the map gives no street');
  assert.equal(onStreet(front('153 College Ave'), 'Draper Road'), false);
  assert.equal(onStreet(front('220 N Main St'), 'College Avenue'), false);
});

test('the walls a front of another street looks out of are left out, unless there are no others', () => {
  const north = { nx: 0, nz: -1 }, south = { nx: 0, nz: 1 };
  assert.deepEqual(awayFrom([north, south], [south]), [north]);
  assert.deepEqual(awayFrom([north, south], []), [north, south]);
  assert.deepEqual(awayFrom([south], [south]), [south]);
});

test('a building with no front of its own has its door drawn by rule, on a road wall', () => {
  const house = decodeBuildings({ b: [{ id: 'w1', k: 'retail', y: 0, y0: 0, h: 7, r: [[0, 0, 200, 0, 200, 100, 0, 100]] }] }, 0, 0, () => 0)[0];
  const near = surroundings([{ tx: 0, tz: 0, json }])(0, 0);
  const doors = ruleDoors(house, 2, near, () => 0);
  assert.equal(doors.length, 1);
  const [d] = doors;
  assert.deepEqual([d.nz, d.z, d.len], [1, 10, 0], 'on the south wall, by the nearer street');
  assert.ok(d.x > 0 && d.x < 20);
});

test('a missing or empty front list gives no doors', async () => {
  assert.deepEqual(await loadFronts(new URL('./no-such-fronts.js', import.meta.url)), []);
  assert.deepEqual(arrivalSpot({ x: 5, z: 7, walls: walls(), doors: [], open: (x, z) => !inHouse(x, z) }), { x: 5, z: 14, yaw: 0 });
});

test('a wall that is open only away from the point is tried all along', () => {
  const spot = arrivalSpot({ x: 2, z: 7, walls: walls(), open: (x, z) => !inHouse(x, z) && z >= 0 && !(z > 10 && x < 12) });
  assert.deepEqual([spot.x, spot.z, spot.yaw], [12, 14, 0]);
});

test('on a narrow walk the arrival stands closer before the nearest wall, not before another', () => {
  // the kerb is 1.6 m out from the south wall; the north wall has all the room there is
  const open = (x, z) => !inHouse(x, z), stand = (x, z) => z <= 11.6;
  assert.deepEqual(arrivalSpot({ x: 5, z: 7, walls: walls(), open, stand }), { x: 5, z: 11.5, yaw: 0 });
  const narrower = arrivalSpot({ x: 5, z: 7, walls: walls(), open, stand: (x, z) => z <= 11.3 });
  assert.deepEqual([narrower.x, narrower.z], [5, 11.2]);
  // a door comes closer in the same way
  const doors = [{ x: 15, z: 10, nx: 0, nz: 1, len: 0 }];
  assert.deepEqual(arrivalSpot({ x: 2, z: 5, walls: walls(), doors, open, stand }), { x: 15, z: 11.5, yaw: 0 });
});

test('a wall that looks at no road is taken when the road walls are far off', () => {
  const ring = [0, 0, 60, 0, 60, 10, 0, 10];
  const sides = sidesOf(ring);
  const house = (x, z) => x > 0 && x < 60 && z > 0 && z < 10;
  const open = (x, z) => !house(x, z);
  const east = { ...sides[1], road: true }; // the one wall on a road, 58 m from the place
  const spot = arrivalSpot({ x: 2, z: 5, walls: [east], sides, open });
  assert.deepEqual([spot.x, spot.z], [-4, 5]); // before the west end
  // within 25 m the road wall stands
  assert.equal(arrivalSpot({ x: 45, z: 5, walls: [east], sides, open }).x, 64);
});
