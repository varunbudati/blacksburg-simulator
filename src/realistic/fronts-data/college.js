// The fronts of College Avenue, south-east side, from Main Street toward campus, and of the first building round each
// corner of Draper Road (the format: ../fronts-data.js).
import { ruleFront } from './rule.js';

const unit = (w, shop, door, over = {}) => ({ w, shop, door, transom: 'bar', bulkhead: null, band: null, awning: null, ...over });
const dark = (at, count, bay, wide, over = {}) => ({ type: 'dark', floor: 2.5, from: 3.95, bay, wide, count, at, rows: 1, ...over });
const yellow = { kind: 'flat', colour: 'awnYellow', stripe: null };
const shopGrid = { transom: 'grid', bulkhead: 'darkWood' };
const stucco = { wall: ['plaster', 'putty'] };
const brick = { wall: ['brick', 'brownRed'] };
// 201: brick piers to the top, with glass, metal sheet and a strip of windows between them
const pier = (m) => unit(m / 14.1, 'wall', null, brick);
const bay = (m, shop, door, over = {}) => unit(m / 14.1, shop, door, { wall: ['metal', 'grey'], band: 'greyStone', ...over });
const ribbon = (at, count, pitch) => ({ type: 'sash', floor: 2.75, from: 3.98, bay: pitch, wide: pitch - 0.06, count, at, rows: 1 });

export default [
  {
    id: 'w1451486546', at: '109 College Ave', walls: [[604.5, -328.7, 576.5, -305.4]], from: 'photo', filled: [],
    wall: ['brick', 'darkRed'], trim: 'white', ground: 3.6, top: 8.7,
    upper: [{ type: 'dark', floor: 3.5, from: 3.95, bay: 3.9, wide: 1, count: 9, at: 0.5, rows: null }],
    piers: [], cornice: 'deep',
    units: [
      unit(0.17, 'panes', null, { bulkhead: 'darkWood', awning: yellow }),
      unit(0.16, 'recess', 0, { bulkhead: 'darkWood', awning: yellow }),
      unit(0.23, 'panes', null, { ...shopGrid, band: 'cream' }),
      unit(0.22, 'panes', 1, { ...shopGrid, band: 'cream' }),
      unit(0.22, 'recess', -1, { ...shopGrid, band: 'cream' }),
    ],
    extras: [],
  },
  {
    id: 'w32935297', at: '135 College Ave', walls: [[576.5, -305.4, 570.9, -300.7]], from: 'photo', filled: [],
    wall: ['plaster', 'putty'], trim: 'putty', ground: 3.6, top: 8.5,
    upper: [{ type: 'dark', floor: 4.3, from: 3.57, bay: 1.15, wide: 0.87, count: 3, at: 0.5, rows: 1 }],
    piers: [], cornice: 'none',
    units: [unit(1, 'recess', 0, { bulkhead: 'putty' })],
    extras: ['theatre'],
  },
  {
    id: 'w1451486550', at: '141 College Ave', walls: [[570.9, -300.7, 565.3, -296.1]], from: 'photo', filled: [],
    wall: ['brick', 'buff'], trim: 'limestone', ground: 3.8, top: 7,
    upper: [dark(0.25, 2, 1.15, 0.85), dark(0.73, 3, 1.1, 0.8)],
    piers: [2], cornice: 'band',
    units: [
      unit(0.47, 'panes', null, { ...shopGrid, ...stucco, bulkhead: 'putty' }),
      unit(0.53, 'recess', 0, { ...shopGrid, ...stucco, bulkhead: 'putty' }),
    ],
    extras: [],
  },
  {
    id: 'w1451486549', at: '149 College Ave', walls: [[565.3, -296.1, 550.9, -284.1]], from: 'photo', filled: [],
    wall: ['brick', 'buff'], trim: 'limestone', ground: 3.8, top: 7.1,
    upper: [
      dark(0.09, 1, 1.1, 0.8),
      dark(0.28, 1, 1.5, 0.95, { floor: 2.7, from: 3.9, arch: true }),
      dark(0.49, 3, 1.05, 0.8),
      dark(0.67, 3, 1.05, 0.8),
      dark(0.85, 3, 1.05, 0.8),
    ],
    piers: [1, 2, 5, 8], cornice: 'band',
    units: [
      unit(0.2, 'panes', null, { ...shopGrid, ...stucco, bulkhead: 'putty' }),
      unit(0.16, 'arches', 0, stucco),
      unit(0.31, 'panes', null, { ...shopGrid, ...stucco, bulkhead: 'putty' }),
      unit(0.33, 'recess', 0, { ...shopGrid, ...stucco, bulkhead: 'putty' }),
    ],
    extras: ['balcony'],
  },
  {
    id: 'w1451486551', at: 'College Ave, between 149 and 153', walls: [[552, -282.9, 544.7, -276.9]], from: 'part', filled: ['units'],
    wall: ['brick', 'tan'], trim: 'limestone', ground: 3.6, top: 7.85,
    upper: [dark(0.14, 2, 0.85, 0.75, { from: 4.1 }), dark(0.38, 2, 0.85, 0.75, { from: 4.1 }), dark(0.62, 2, 0.85, 0.75, { from: 4.1 }), dark(0.86, 2, 0.85, 0.75, { from: 4.1 })],
    piers: [], cornice: 'band',
    units: [unit(1, 'recess', 0, { band: 'limestone', awning: { kind: 'pent', colour: 'maroon', stripe: null } })],
    extras: [],
  },
  {
    id: 'w1451486547', at: '153 College Ave', walls: [[544.4, -277.3, 536, -270.3]], from: 'part', filled: ['ground', 'units'],
    wall: ['brick', 'tan'], trim: 'limestone', ground: 3.6, top: 10.6,
    upper: [{ type: 'dark', floor: 3.1, from: 3.7, bay: 2.05, wide: 0.95, count: 5, at: 0.5, rows: null }],
    piers: [], cornice: 'band',
    units: [unit(1, 'recess', 0, { band: 'limestone' })],
    extras: [],
  },
  {
    id: 'w1451506294', at: '201 College Ave', walls: [[523.2, -262.1, 512.1, -253.3]], from: 'photo', filled: [],
    wall: ['brick', 'brownRed'], trim: 'greyStone', ground: 4.6, top: 6.8,
    upper: [ribbon(0.163, 3, 1.16), ribbon(0.443, 3, 1.08), ribbon(0.706, 3, 1.02), ribbon(0.92, 2, 0.98)],
    piers: [], cornice: 'band',
    units: [
      pier(0.45),
      bay(3.7, 'recess', 1),
      pier(0.4),
      bay(3.4, 'panes', null),
      pier(0.4),
      bay(3.2, 'recess', -1, { bulkhead: 'awnGreen' }),
      pier(0.4),
      bay(2.15, 'recess', 0, { wall: ['metal', 'awnBlue'], awning: { kind: 'dome', colour: 'awnBlack', stripe: null } }),
    ],
    extras: [],
  },
  {
    id: 'w1451506295', at: '209 College Ave', walls: [[512.1, -253.3, 508.2, -250.2]], from: 'photo', filled: [],
    wall: ['shingle', 'shingle'], trim: 'shingle', ground: 3.6, top: 7.3,
    upper: [{ type: 'dark', floor: 2.15, from: 4, bay: 2.25, wide: 1.6, count: 2, at: 0.5, rows: 1 }],
    piers: [], cornice: 'mansard',
    units: [unit(1, 'recess', -1, { ...brick, awning: { kind: 'flat', colour: 'awnBurgundy', stripe: null } })],
    extras: [],
  },
  {
    id: 'w1451506297', at: '215 College Ave', walls: [[508.2, -250.2, 500.2, -244]], from: 'photo', filled: [],
    wall: ['siding', 'cream'], trim: 'greenTrim', ground: 4.15, top: 8.3,
    upper: [{ type: 'sash', floor: 2.1, from: 3.85, bay: 3.1, wide: 1.05, count: 3, at: 0.5, rows: null }],
    piers: [], cornice: 'band',
    units: [
      unit(0.16, 'recess', -1, { ...brick, band: 'greenTrim' }),
      unit(0.84, 'recess', 1, { ...brick, band: 'greenTrim', awning: { kind: 'flat', colour: 'awnBlack', stripe: null } }),
    ],
    extras: [],
  },
  {
    // the frame house: the stair is drawn flat on the wall, since a front is not solid, and the deck over head height
    id: 'w32935302', at: '217 College Ave', walls: [[503, -240.6, 500.9, -238.9], [502.1, -237.4, 499.1, -235]],
    from: 'photo', filled: [],
    wall: ['siding', 'cream'], trim: 'greenTrim', ground: 3, top: null,
    upper: [
      { type: 'sash', floor: 2.6, from: 2.75, bay: 1.3, wide: 0.9, count: 1, at: 0.21, rows: 1 },
    ],
    piers: [], cornice: 'none',
    units: [
      unit(0.415, 'wall', null),
      unit(0.585, 'porch', 0),
    ],
    stair: { at: [0.02, 0.41], rise: 3, colour: 'greenTrim' },
    deck: { at: [0.415, 1], y: 3.15, out: 1.2, colour: 'greenTrim', roof: { y: 5.3, colour: 'shingle' } },
    gable: { at: 0.706, wide: 0.587, eave: 5.3, rise: 1.5, door: { wide: 1, from: 3.15, to: 5 } },
    extras: ['gable'],
  },
  // round the corners of Draper Road, on the wall that faces it: no photo of any
  ruleFront('w1451486548', '206 Draper Rd', [[557.2, -245.1, 561.3, -240.2]]),
  ruleFront('w1451506296', '211 Draper Rd', [[549.1, -229.4, 534.7, -247.6]]),
  // a low gable: a second row of windows would only show as a slice of one under the roof
  ruleFront('w32935314', '110 Draper Rd', [[622, -187.2, 628.1, -180.1]], { upper: null }),
];
