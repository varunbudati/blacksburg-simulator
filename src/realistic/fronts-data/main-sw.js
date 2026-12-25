// The fronts of Main Street, south-west side, from College Avenue toward Lee Street, and the first building round each
// corner of Jackson and Roanoke Street on that side (the format: ../fronts-data.js).
import { ruleFront } from './rule.js';

const unit = (w, shop, door, over = {}) => ({ w, shop, door, transom: 'bar', bulkhead: null, band: null, awning: null, ...over });
const flat = (colour, stripe = null) => ({ kind: 'flat', colour, stripe });
const dome = (colour) => ({ kind: 'dome', colour, stripe: null });
// windows of one row: sill and head are `floor` times the type's shares over `from`
const row = (type, floor, from, at, count, bay, wide, over = {}) => ({ type, floor, from, bay, wide, count, at, rows: 1, ...over });
const column = { wall: ['plaster', 'white'] };

// the corner block: the same heights, windows and white cornice on both its Main Street parts
const cornerWindows = (at) => row('dark', 3.4, 3.85, at, 2, 0.72, 0.64);
const cornerShop = { transom: 'grid', bulkhead: 'darkWood' };

// the long tan front has no upper windows, only upright strips that divide it into panels: a row of windows set far
// above the roof draws nothing and tells the piers where to stand
const STRIPS = 15;

export default [
  {
    id: 'w1451486546', at: '239 N Main', walls: [[612.8, -318.8, 604.5, -328.7]], from: 'photo', filled: [],
    wall: ['brick', 'darkRed'], trim: 'white', ground: 3.6, top: 8.5,
    upper: [0.13, 0.38, 0.62, 0.87].map(cornerWindows),
    piers: [], cornice: 'deep',
    units: [
      unit(0.5, 'panes', -1, { ...cornerShop, awning: flat('awnYellow') }),
      unit(0.5, 'recess', 0, { ...cornerShop, awning: flat('awnYellow') }),
    ],
    extras: [],
  },
  {
    id: 'w1451486552', at: '235 N Main', walls: [[619.3, -311, 612.8, -318.8]], from: 'photo', filled: [],
    wall: ['brick', 'darkRed'], trim: 'white', ground: 3.6, top: 8.5,
    upper: [0.3, 0.73].map(cornerWindows),
    piers: [], cornice: 'deep',
    units: [
      unit(0.15, 'wall', 0),
      unit(0.85, 'recess', 0, cornerShop),
    ],
    extras: [],
  },
  {
    id: 'w1451486553', at: '221 N Main', walls: [[625.6, -303.2, 619.1, -310.9]], from: 'photo', filled: [],
    wall: ['brick', 'brownRed'], trim: 'brownRed', ground: 3.6, top: 8,
    upper: [row('dark', 3.4, 3.4, 0.18, 1, 1.1, 0.85), row('dark', 3.4, 3.4, 0.43, 1, 1.1, 0.85), row('dark', 3.4, 3.4, 0.73, 2, 0.95, 0.9)],
    piers: [], cornice: 'band',
    units: [
      unit(0.47, 'panes', -1, { bulkhead: 'brownRed', awning: flat('awnBurgundy') }),
      unit(0.36, 'panes', 1, { bulkhead: 'brownRed', band: 'board' }),
      unit(0.17, 'wall', 0),
    ],
    extras: [],
  },
  {
    id: 'w32935293', at: '215 N Main', walls: [[632.9, -292.5, 627.4, -298.8]], from: 'part', filled: ['units'],
    wall: ['brick', 'orangeBrick'], trim: 'brownRed', ground: 3.5, top: 8,
    upper: [row('dark', 3.3, 3.65, 0.5, 4, 0.8, 0.74)],
    piers: [], cornice: 'band',
    units: [
      unit(0.62, 'panes', null, { bulkhead: 'brownRed' }),
      unit(0.38, 'wall', 0),
    ],
    extras: [],
  },
  {
    id: 'w1451486554', at: '207 N Main', walls: [[644, -282.2, 634.2, -293.6]], from: 'photo', filled: [],
    wall: ['brick', 'buff'], trim: 'brownRed', ground: 3.4, top: 9,
    upper: [row('dark', 3.3, 3.4, 0.52, 5, 2.4, 0.9, { awning: { kind: 'dome', colour: 'awnRed' } })],
    piers: [], cornice: 'bracket',
    units: [
      unit(0.5, 'recess', 0, { bulkhead: 'greyStone', awning: flat('awnRed', 'awnOrange') }),
      unit(0.5, 'recess', -1, { bulkhead: 'greyStone', awning: flat('awnRed', 'awnOrange') }),
    ],
    extras: [],
  },
  {
    id: 'w32935299', at: '205 N Main', walls: [[647.4, -277.7, 644, -281.5]], from: 'photo', filled: [],
    wall: ['stone', 'greyStone'], trim: 'limestone', ground: 2.9, top: 6,
    upper: [row('hall', 2.2, 2.6, 0.5, 3, 0.85, 0.72)],
    piers: [], cornice: 'band',
    units: [unit(1, 'panes', 0, { bulkhead: 'grey' })],
    extras: [],
  },
  {
    id: 'w1451486555', at: '201 N Main', walls: [[653.9, -270.5, 647.4, -277.7]], from: 'photo', filled: [],
    wall: ['brick', 'red'], trim: 'maroon', ground: 3.8, top: 10,
    upper: [row('dark', 3.2, 4, 0.52, 3, 2.6, 0.95, { awning: { kind: 'flat', colour: 'awnBurgundy' } })],
    piers: [], cornice: 'bracket',
    units: [
      // the awning turns the corner into the side street
      unit(0.8, 'recess', -1, { bulkhead: 'brownRed', awning: { kind: 'wrap', colour: 'awnBurgundy', stripe: null, side: -1, reach: 2.5 } }),
      unit(0.2, 'wall', 0, { awning: dome('awnBurgundy') }),
    ],
    extras: [],
  },
  {
    id: 'w32935315', at: '125 N Main', walls: [[687.2, -232, 662.7, -259.8]], from: 'photo', filled: [],
    wall: ['brick', 'tan'], trim: 'limestone', ground: 3.6, top: 6.6,
    upper: [{ type: 'sash', floor: 1, from: 40, bay: 2.45, wide: 0.1, count: STRIPS, at: 0.5, rows: 1 }],
    piers: Array.from({ length: STRIPS - 1 }, (_, k) => k + 1), pierTrim: true, cornice: 'band',
    units: [
      unit(0.21, 'recess', 0, { bulkhead: 'tan', awning: flat('awnRed') }),
      unit(0.21, 'recess', 1, { bulkhead: 'tan', awning: flat('awnRed') }),
      unit(0.2, 'recess', 0, { bulkhead: 'tan', awning: flat('awnRed') }),
      unit(0.19, 'recess', -1, { bulkhead: 'tan', awning: flat('awnRed') }),
      unit(0.19, 'recess', 0, { bulkhead: 'tan', awning: flat('awnRed') }),
    ],
    extras: [],
  },
  {
    id: 'w32935316', at: '119 N Main', walls: [[695.1, -224, 689.9, -229.9]], from: 'photo', filled: [],
    wall: ['siding', 'paleGrey'], trim: 'greyStone', ground: 3.6, top: 12.4,
    upper: [{ type: 'sash', floor: 3.3, from: 3.9, bay: 1.2, wide: 0.7, count: 1, at: 0.68, rows: null }],
    piers: [], cornice: 'none',
    units: [
      unit(0.1, 'wall', null, { wall: ['concrete', 'greyStone'] }),
      unit(0.9, 'recess', 0),
    ],
    extras: [],
  },
  {
    id: 'w1451287488', at: '117 N Main', walls: [[698.6, -219.9, 695.1, -224]], from: 'photo', filled: [],
    wall: ['plaster', 'cream'], trim: 'brownRed', ground: 5.4, top: 5.9,
    upper: null,
    piers: [], cornice: 'none',
    units: [
      unit(0.07, 'wall', null, { wall: ['plaster', 'brownRed'] }),
      unit(0.86, 'mansard', 0, { transom: 'grid', bulkhead: 'brownRed' }),
      unit(0.07, 'wall', null, { wall: ['plaster', 'brownRed'] }),
    ],
    extras: [],
  },
  {
    id: 'w1451287487', at: '111 N Main', walls: [[705.6, -211.9, 698.6, -219.9]], from: 'photo', filled: [],
    wall: ['siding', 'white'], trim: 'greyGreen', ground: 3.7, top: 10,
    upper: [
      row('sash', 4.6, 3.6, 0.5, 3, 2.7, 0.8),
      row('sash', 1.3, 7.9, 0.5, 3, 2.7, 0.6),
    ],
    piers: [], cornice: 'bracket',
    units: [
      unit(0.22, 'recess', 0, { awning: dome('awnGreen') }),
      unit(0.74, 'panes', 0, { transom: 'grid', bulkhead: 'teal', band: 'cream', wall: ['plaster', 'teal'] }),
      unit(0.04, 'wall', null, { wall: ['plaster', 'greenTrim'] }),
    ],
    extras: [],
  },
  {
    id: 'w1451287485', at: '109 N Main', walls: [[710.1, -206.8, 705.6, -211.9]], from: 'photo', filled: [],
    wall: ['brick', 'brownRed'], trim: 'brownRed', ground: 3.8, top: 5.9,
    upper: null,
    piers: [], cornice: 'deep',
    units: [unit(1, 'recess', 0, { bulkhead: 'darkWood', awning: flat('awnBlue') })],
    extras: [],
  },
  {
    id: 'w1451287484', at: '101 N Main', walls: [[718.8, -196.8, 710.1, -206.8]], from: 'photo', filled: [],
    wall: ['brick', 'red'], trim: 'grey', ground: 4.1, top: 9.4,
    upper: [row('sash', 3.7, 4.2, 0.52, 5, 2.45, 1)],
    piers: [], cornice: 'pent',
    units: [
      // the white column, the corner door behind it and the pale quoins
      unit(0.035, 'wall', null, column),
      unit(0.15, 'recess', 0),
      unit(0.035, 'wall', null, column),
      unit(0.4, 'recess', 0, { bulkhead: 'brownRed' }),
      unit(0.38, 'panes', 0, { bulkhead: 'greyStone', awning: flat('awnOrange') }),
    ],
    extras: [],
  },
  {
    id: 'w33533414', at: '100 S Main', walls: [[748, -155.6, 727, -179.6]], from: 'part', filled: ['upper', 'units', 'cornice'],
    wall: null, trim: 'limestone', ground: 3.6, top: null,
    upper: null,
    piers: [], cornice: 'band',
    units: [
      unit(0.4, 'panes', null, { awning: flat('limestone') }),
      unit(0.2, 'recess', 0, { awning: flat('limestone') }),
      unit(0.4, 'panes', null, { awning: flat('limestone') }),
    ],
    extras: [],
  },
  // round the corners: no source
  ruleFront('w32935310', 'Jackson St, round the corner from 201 N Main',
    [[613.2, -243.9, 616.6, -247.6], [620.2, -244.2, 624.6, -249]], { ground: 3 }),
  ruleFront('w32935306', 'Jackson St, 130',
    [[579.4, -254.2, 583.5, -257.7], [585.1, -255.9, 589.6, -259.9], [587.9, -261.9, 594.8, -268]]),
  ruleFront('w1451287486', 'Roanoke St, 106', [[695.2, -176.3, 700.7, -181.1]]),
  ruleFront('w1451287489', 'Roanoke St, 108', [[687.9, -170, 695.2, -176.3]]),
];
