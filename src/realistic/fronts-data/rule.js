// A front that no source shows: one unit of shop window with a door set in, a plain sign band, sash windows and a band
// cornice, in the materials Realistic gives the building anyway.
export const ruleFront = (id, at, walls, over = {}) => ({
  id, at, walls,
  from: 'rule', filled: [],
  wall: null, trim: null,
  ground: 3.6, top: null,
  upper: [{ type: 'sash', floor: 3.3, from: 3.6, bay: 2.2, wide: 0.95, count: null, at: 0.5, rows: null }],
  piers: [], cornice: 'band',
  units: [{ w: 1, shop: 'recess', door: 0, transom: 'bar', bulkhead: null, band: 'limestone', awning: null }],
  extras: [],
  ...over,
});
