// places.js: the places the map screen offers, and where a player lands on choosing one. No DOM, no three.js.
// A place with `landmark` is arrived at where that landmark's `spawn` says; arrivalPoint is used if it has none.
// `area` is the heading it is listed under.
import { groundAt } from '../shared/move.js';

export const PLACES = [
  { id: 'drillfield', name: 'Drillfield', area: 'campus', lat: 37.227617, lon: -80.422195 },
  { id: 'burruss', name: 'Burruss Hall', area: 'campus', lat: 37.229047, lon: -80.423743, landmark: 'burruss-hall' },
  { id: 'war-memorial', name: 'The Pylons and War Memorial Chapel', area: 'campus', lat: 37.228899, lon: -80.420415, landmark: 'war-memorial' },
  { id: 'newman', name: 'Newman Library', area: 'campus', lat: 37.228813, lon: -80.419239, landmark: 'newman-library' },
  { id: 'torgersen', name: 'Torgersen Hall', area: 'campus', lat: 37.229698, lon: -80.419941, landmark: 'torgersen-bridge' },
  { id: 'squires', name: 'Squires Student Center', area: 'campus', lat: 37.229599, lon: -80.417986, landmark: 'squires' },
  { id: 'lane', name: 'Lane Stadium', area: 'campus', lat: 37.219895, lon: -80.418047, landmark: 'lane-stadium' },
  { id: 'cassell', name: 'Cassell Coliseum', area: 'campus', lat: 37.222539, lon: -80.418971 },
  { id: 'duck-pond', name: 'Duck Pond', area: 'campus', lat: 37.226136, lon: -80.428517, back: 6 }, // further back the pond is out of sight
  { id: 'downtown', name: 'College Avenue and Main Street', area: 'town', lat: 37.230681, lon: -80.415369 },
  { id: 'market-square', name: 'Market Square Park', area: 'town', lat: 37.229042, lon: -80.414794 },
  { id: 'library', name: 'Blacksburg Library', area: 'town', lat: 37.225935, lon: -80.412620 },
  { id: 'smithfield', name: 'Smithfield Plantation', area: 'town', lat: 37.217927, lon: -80.432117 },
  { id: 'municipal-park', name: 'Municipal Park and Aquatic Center', area: 'town', lat: 37.243216, lon: -80.411131 },
  { id: 'hethwood', name: 'Hethwood', area: 'town', lat: 37.221649, lon: -80.447968 },
  { id: 'research-center', name: 'Corporate Research Center', area: 'town', lat: 37.205300, lon: -80.407700 },
];

// The map screen's first view: the campus and downtown. The other is the whole town.
export const CAMPUS_BOUNDS = { minX: -1024, maxX: 1024, minZ: -768, maxZ: 1280 };
const within = (b, x, z) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
const placeWithin = (b, place, projector) => within(b, ...projector.toWorld(place.lat, place.lon));

// The places the map covers: the others cannot be gone to.
export function listedPlaces(places, projector, worldBounds) {
  return places.filter(p => placeWithin(worldBounds, p, projector));
}

// The view the map screen opens on for a player at (x, z).
export const startView = (x, z) => (within(CAMPUS_BOUNDS, x, z) ? 'campus' : 'town');

// The pins of a view, as [{ place, label }]; a pin without a label shows the place's number. The town view has one pin
// for all that the campus view shows.
export function viewPins(places, view, projector) {
  const inCampus = p => placeWithin(CAMPUS_BOUNDS, p, projector);
  if (view === 'campus') return places.filter(inCampus).map(place => ({ place }));
  const centre = places.find(p => p.id === 'drillfield');
  return [...(centre ? [{ place: centre, label: 'Campus' }] : []), ...places.filter(p => !inCampus(p)).map(place => ({ place }))];
}

const STEP = 0.75;   // metres per step from the place toward the world origin
const FINE = 0.25;   // and past the first open point, so the next obstacle is found closely
const BACK = 30;     // how far past the first open point the player stands, so the building can be seen (`back` on a place)
const SHORT = 5.5;   // and how far short of the next obstacle: the camera, 4.5 m behind, needs the room
const SLIT = 6;      // less open ground than this is a slit between two walls: the search goes on past it
const MAX = 3000;    // the search always ends

// Where nobody is put down: in a building or water, or anywhere within a building's outline, a closed courtyard too.
export function arrivalBlocked(store) {
  return (x, z) => store.inside(x, z) || store.inOutline(x, z);
}

// Where to stand for a place: the place itself, facing north, when it and the camera's room behind it are open.
// Otherwise walk from it toward the world origin until the ground is open, go on while the way stays open, and face
// back at the place.
export function arrivalPoint(place, projector, isBlocked) {
  const [px, pz] = projector.toWorld(place.lat, place.lon);
  let room = 0; // open ground south of the place, behind a player who faces north
  while (room <= SHORT && !isBlocked(px, pz + room)) room += FINE;
  if (room > SHORT) return { x: px, z: pz, yaw: 0 };
  const length = Math.hypot(px, pz);
  const dx = length > 0 ? -px / length : -1, dz = length > 0 ? -pz / length : 0;
  const blockedAt = k => isBlocked(px + dx * k, pz + dz * k);
  const back = place.back ?? BACK, look = Math.max(back + SHORT, SLIT);
  let d = 0;
  for (;;) {
    do { d += STEP; } while (d < MAX && blockedAt(d));
    let open = 0; // how far the way stays open from there
    while (open < look && !blockedAt(d + open + FINE)) open += FINE;
    if (open < SLIT && d < MAX) { d += open; continue; }
    d += open < look ? Math.max(0, Math.min(back, open - SHORT)) : back;
    break;
  }
  const x = px + dx * d, z = pz + dz * d;
  return { x, z, yaw: Math.atan2(px - x, z - pz) }; // yaw 0 looks north (-z), clockwise
}

// ---- Where an arrival stands among roads ------------------------------------------------------------------------------

const EDGE_AT = 0.5;    // metres round the spot that are free of kerbs
const LEDGE = 0.12;     // a difference in height over that distance that is a kerb or a ledge, not a slope
const RING = 0.75;      // metres between the circles searched for a better spot
const REACH = 18;       // and how far the search goes
const TURNS = 16;       // points tried on a circle

// The highest road, walk or deck over a point, or null: the surfaces of a tile's roads are those that can say what they are.
function roadHit(store, x, z) {
  let best = null;
  for (const surface of store.surfacesNear(x, z)) {
    const hit = surface.at?.(x, z);
    if (hit && (!best || hit.h > best.h)) best = hit;
  }
  return best;
}

// True where nobody should be put down: on a carriageway, on or under a deck, or with a kerb or ledge of a road or walk
// within half a metre.
export function poorFooting(store, x, z) {
  const hit = roadHit(store, x, z);
  if (hit && (hit.kind === 'road' || hit.kind === 'junction' || hit.kind === 'deck')) return true;
  const height = (px, pz) => groundAt(px, pz, Infinity, store.heightAt, store.surfacesNear(px, pz));
  const here = height(x, z);
  let paved = hit !== null, uneven = false;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, px = x + Math.cos(a) * EDGE_AT, pz = z + Math.sin(a) * EDGE_AT;
    paved ||= roadHit(store, px, pz) !== null;
    uneven ||= Math.abs(height(px, pz) - here) > LEDGE;
  }
  return paved && uneven; // away from roads, a ledge is a landmark's stair and is meant
}

// An arrival spot { x, z, yaw }, moved a few metres where a road makes it a poor one: to the nearest open spot that is
// off the carriageway and decks and clear of kerbs, with the camera's room behind it where there is any. Where there is
// no road, or no better spot, it is given back as it is.
export function standingSpot(store, spot) {
  const { x, z, yaw } = spot;
  if (!poorFooting(store, x, z)) return spot;
  const open = arrivalBlocked(store), bx = -Math.sin(yaw), bz = Math.cos(yaw); // behind the player: yaw 0 looks north
  const behind = Math.atan2(bz, bx);
  let cramped = null; // the nearest good spot without room for the camera
  for (let d = RING; d <= REACH; d += RING) {
    for (let i = 0; i < TURNS; i++) {
      // from behind outward to either side, so that the view of the place is kept
      const a = behind + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * ((2 * Math.PI) / TURNS);
      const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (open(px, pz) || poorFooting(store, px, pz)) continue;
      let room = true;
      for (let k = 1; room && k <= SHORT; k++) room = !open(px + bx * k, pz + bz * k);
      if (room) return { x: px, z: pz, yaw };
      cramped ??= { x: px, z: pz, yaw };
    }
  }
  return cramped ?? spot;
}
