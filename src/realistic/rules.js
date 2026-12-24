// rules.js: what one building is made of in the Realistic look. From its kind, size, roof shape and whether it stands on
// the campus it gets a class, and from the class and a hash of its id its materials, colours, windows, door and the
// small extras. The colours themselves are in src/styles/realistic.js. No DOM.
import style from '../styles/realistic.js';
import { hash } from '../world/buildings.js';
import { rgb } from '../world/batch.js';
import { ringArea } from '../shared/poly.js';

// The layers of the material sheet.
export const LAYER = { stone: 0, brick: 1, darkBrick: 2, siding: 3, plaster: 4, concrete: 5, metal: 6, shingle: 7, slate: 8, gravel: 9 };

const C = style.materials;
const set = words => new Set(words.split(' '));
const DECK = set('parking stadium');
const INDUSTRIAL = set('industrial warehouse transportation container');
const OUTBUILDING = set('shed garage garages carport hut kiosk service barn stable cowshed farm_auxiliary pavilion greenhouse');
const WITH_CAR_DOOR = set('garage garages carport');
const CHURCH = set('church chapel synagogue');
const HOUSE = set('house detached semidetached_house terrace bungalow cabin residential');
const APARTMENT = set('apartments hotel dormitory');
const SHOP = set('retail commercial');
const LOW_FLOORS = set('house detached semidetached_house terrace bungalow shed garage hut cabin'); // Classic's small buildings
const SMALL_HOUSE = 250;  // m2: an unnamed kind of building under this is a house
const BIG_CAMPUS = 600;   // m2: above this an unnamed kind of building on campus is a university one, and a flat one is "big"

// Window types: [window width, bay width] in metres. 0 none, 1 house, 2 hall, 3 modern, 4 shop, 5 tall.
const WINDOWS = [[0, 1e6], [1, 2.7], [1.6, 3.2], [2.2, 2.9], [1, 2.4], [1.1, 3.3]];

// Each class: walls as [material, share], the pitched roof the same way, window type and kind of door.
const BRICKS = share => [['brick', share / 2], ['darkBrick', share / 2]];
const CLASSES = {
  deck: { walls: [['concrete', 1]], roof: [['concrete', 1]], windows: 0, door: null },
  industrial: { walls: [['metal', 70], ['concrete', 30]], roof: [['metal', 1]], windows: 0, door: 'garage' },
  outbuilding: { walls: [['siding', 60], ['metal', 25], ['brick', 15]], roof: [['shingle', 70], ['metal', 30]], windows: 0, door: null },
  church: { walls: [['brick', 65], ['stone', 20], ['siding', 15]], roof: [['slate', 50], ['shingle', 50]], windows: 5, door: 'hall' },
  campusOld: { walls: [['stone', 1]], roof: [['slate', 1]], windows: 2, door: 'hall' },
  campusBig: { walls: [['stone', 70], ['darkBrick', 15], ['concrete', 15]], roof: [['slate', 1]], windows: 2, door: 'hall' },
  house: { walls: [['siding', 70], ...BRICKS(25), ['plaster', 5]], roof: [['shingle', 75], ['metal', 17], ['slate', 8]], windows: 1, door: 'house' },
  apartment: { walls: [...BRICKS(70), ['siding', 30]], roof: [['shingle', 1]], windows: 1, door: 'hall' },
  shop: { walls: [...BRICKS(65), ['plaster', 25], ['concrete', 10]], roof: [['shingle', 60], ['metal', 40]], windows: 4, door: 'shop' },
  civic: { walls: [...BRICKS(75), ['concrete', 25]], roof: [['shingle', 1]], windows: 1, door: 'hall' },
};

// The class of a building: the first line that fits.
function classOf(kind, area, pitched, campus) {
  if (DECK.has(kind)) return 'deck';
  if (INDUSTRIAL.has(kind)) return 'industrial';
  // a service building the size of a shop is no hut: it is a telephone exchange or the like
  if (OUTBUILDING.has(kind) && !(kind === 'service' && area >= SMALL_HOUSE)) return 'outbuilding';
  if (CHURCH.has(kind)) return 'church';
  if (kind === 'university' || kind === 'college' || (campus && (kind === 'dormitory' || (kind === 'yes' && area > BIG_CAMPUS)))) {
    return pitched || area <= BIG_CAMPUS ? 'campusOld' : 'campusBig';
  }
  if (HOUSE.has(kind) || (kind === 'yes' && area < SMALL_HOUSE)) return 'house';
  if (APARTMENT.has(kind)) return 'apartment';
  if (SHOP.has(kind)) return 'shop';
  return 'civic';
}

// The entry of a [value, weight] list that r (0..1) falls on.
function pick(list, r) {
  let left = r * list.reduce((sum, e) => sum + e[1], 0);
  for (const [value, weight] of list) if ((left -= weight) < 0) return value;
  return list.at(-1)[0];
}

// How much lighter the lighter of two linear colours is, as contrast is reckoned for text: 1 is none. A door leaf under
// LEAF_CONTRAST against its casing reads as one flat slab, like a pillar.
export const LEAF_CONTRAST = 2;
export function contrast(a, b) {
  const [lo, hi] = [a, b].map(([r, g, bl]) => 0.2126 * r + 0.7152 * g + 0.0722 * bl + 0.05).sort((x, y) => x - y);
  return hi / lo;
}

// Floor height as Classic's look() works it out, so that both looks have their windows in the same rows.
function floorHeight(kind, height, lv) {
  const small = LOW_FLOORS.has(kind);
  const floors = lv > 0 && height / lv >= 2.4 && height / lv <= 5 ? lv
    : Math.max(1, Math.round(height / (small ? 2.9 : 3.6)), Math.ceil(height / 4.4));
  return Math.min(5, Math.max(2.4, height / floors));
}

// What the name of a building says against the share its id would roll: a wall material, or null.
function named(name, cls, campus) {
  if (!name) return null;
  // the university's halls and libraries are stone, though some flat modern blocks on campus are not
  if (cls === 'campusBig' && /\b(Hall|Library)\b/.test(name)) return 'stone';
  // the bookstore and the hotel are mapped as shops, but they are the university's and built like it
  if ((cls === 'shop' || cls === 'civic') && campus && /Virginia Tech|Conference Center/.test(name)) return 'stone';
  return null;
}

// The whole dress of one building. height and lv are what Classic's paint is given; campus says whether the outline
// lies on the campus. Parts of one relation (r12, r12_1) roll the same dice
// and are of one class, the largest part's.
export function dressFor(rec, { height, lv = 0, campus = false }) {
  const cut = rec.id.indexOf('_'), id = cut < 0 ? rec.id : rec.id.slice(0, cut);
  // Hashed twice: the hashes of one id with different letters are too alike to be independent choices.
  const roll = letter => hash(`${hash(id + letter)}${letter}`);
  const area = Math.abs(ringArea(rec.rings[0]));
  const faces = rec.roof?.faces ?? [];
  const pitched = faces.some(f => !f.flat), flatParts = !rec.roof || faces.some(f => f.flat);
  const main = rec.main ?? { area, pitched };
  const cls = classOf(rec.kind, main.area, main.pitched, campus), rule = CLASSES[cls];
  const given = named(rec.name, cls, campus);
  const university = cls === 'campusOld' || cls === 'campusBig' || given === 'stone';

  const light = 1 + (hash(`${id}j`) - 0.5) * 2 * C.jitter;
  const tint = (list, letter, k = 1) => rgb(pick(list, roll(letter)), k);

  let wall = given ?? (rec.kind === 'greenhouse' ? 'plaster' : pick(rule.walls, roll('W')));
  // an outbuilding with a name is one somebody looks after, such as a log cabin kept as it was: not sheet metal
  if (cls === 'outbuilding' && rec.name && wall === 'metal') wall = 'siding';
  const roof = university ? 'slate' : pick(rule.roof, roll('r'));
  const membrane = roll('f') < 0.5;
  const painted = wall === 'siding' || wall === 'metal';
  const trimList = university ? C.trim.campus : painted || wall === 'brick' || wall === 'darkBrick' ? C.trim.light : C.trim.other;
  const trim = tint(trimList, 'm');
  const trimLayer = painted ? LAYER.plaster : LAYER.concrete;

  const windowType = cls === 'campusBig' && wall !== 'stone' ? 3 : rule.windows;
  let [winW, bay] = WINDOWS[windowType];
  if (cls === 'deck') winW = -1; // no windows: the shader draws open floors where the width is negative

  const doorType = cls === 'outbuilding' ? (WITH_CAR_DOOR.has(rec.kind) ? 'garage' : null) : rule.door;
  const leaves = doorType === 'shop' ? C.door.shop : university ? C.door.campus : C.door.town;
  const doorList = leaves.filter(([c]) => contrast(rgb(c), trim) >= LEAF_CONTRAST);
  const brick = wall === 'brick' || wall === 'darkBrick';

  return {
    cls,
    wall: tint(C.wall[wall], 't', light),
    roof: tint(C.roof[roof], 'u', light),
    flat: rgb(pick(membrane ? C.roof.membrane : C.roof.gravel, 0), light),
    trim,
    wallLayer: LAYER[wall],
    roofLayer: LAYER[roof],
    flatLayer: membrane ? LAYER.plaster : LAYER.gravel,
    trimLayer,
    windowType,
    style: [floorHeight(rec.kind, height, lv), winW * (0.9 + 0.2 * roll('w')), bay, 0],
    seed: roll('s'),
    door: doorType && { type: doorType, col: tint(doorList, 'd'), layer: LAYER.plaster },
    glass: { col: tint(C.glass, 'g'), layer: LAYER.plaster },
    step: { col: tint(C.step, 'e'), layer: LAYER.concrete },
    post: { col: trim, layer: LAYER.plaster },
    porch: cls === 'house' && area >= 50 && area <= 300 && roll('p') < 0.55,
    chimney: cls === 'house' && pitched && roll('h') < 0.6 ? { col: tint(C.chimney, 'k'), layer: LAYER.brick } : null,
    eave: !pitched ? 0 : cls === 'house' || cls === 'outbuilding' ? 0.35 : 0.25,
    cornice: !flatParts || cls === 'outbuilding' || cls === 'industrial' ? null : cls === 'shop' && brick ? 'bracket' : 'coping',
  };
}
