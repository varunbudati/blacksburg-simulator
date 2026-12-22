// places.js: the places the map screen offers, and where a player lands on choosing one. No DOM, no three.js.

export const PLACES = [
  { id: 'drillfield', name: 'Drillfield', lat: 37.227617, lon: -80.422195 },
  { id: 'burruss', name: 'Burruss Hall', lat: 37.229047, lon: -80.423743 },
  { id: 'war-memorial', name: 'The Pylons and War Memorial Chapel', lat: 37.228899, lon: -80.420415 },
  { id: 'newman', name: 'Newman Library', lat: 37.228813, lon: -80.419239 },
  { id: 'torgersen', name: 'Torgersen Hall', lat: 37.229698, lon: -80.419941 },
  { id: 'squires', name: 'Squires Student Center', lat: 37.229599, lon: -80.417986 },
  { id: 'lane', name: 'Lane Stadium', lat: 37.219895, lon: -80.418047 },
  { id: 'cassell', name: 'Cassell Coliseum', lat: 37.222539, lon: -80.418971 },
  { id: 'duck-pond', name: 'Duck Pond', lat: 37.226136, lon: -80.428517 },
];

const STEP = 0.75;     // metres per step from the place toward the world origin
const BEYOND = 6;      // how much further than the first open point the player stands
const MAX_STEPS = 4000; // 3 km: the search always ends

// Where to stand for a place: the place itself, facing north, when it is open. Otherwise walk from it toward the world
// origin until the ground is open, go 6 m further, and face back at it.
export function arrivalPoint(place, projector, isBlocked) {
  const [px, pz] = projector.toWorld(place.lat, place.lon);
  if (!isBlocked(px, pz)) return { x: px, z: pz, yaw: 0 };
  const length = Math.hypot(px, pz);
  const dx = length > 0 ? -px / length : -1, dz = length > 0 ? -pz / length : 0;
  let d = 0, steps = 0;
  const blockedAt = k => isBlocked(px + dx * k, pz + dz * k);
  // The point 6 m on can be blocked again (a slit between two walls): then the same rule applies from there.
  do {
    do { d += STEP; } while (++steps < MAX_STEPS && blockedAt(d));
    d += BEYOND;
  } while (steps < MAX_STEPS && blockedAt(d));
  const x = px + dx * d, z = pz + dz * d;
  return { x, z, yaw: Math.atan2(px - x, z - pz) }; // yaw 0 looks north (-z), clockwise
}
