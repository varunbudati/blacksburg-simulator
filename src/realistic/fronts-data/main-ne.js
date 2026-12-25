// The fronts of Main Street, north-east side, from Turner Street south-east to Lee Street, then the corner buildings of
// that side on their side streets (the format: ../fronts-data.js).
import { ruleFront } from './rule.js';

const unit = (w, shop, door, over = {}) => ({ w, shop, door, transom: 'bar', bulkhead: null, band: null, awning: null, ...over });
const group = (type, at, count, bay, wide, datum, floor, over = {}) => ({ type, floor, from: datum, bay, wide, count, at, rows: 1, ...over });
const flat = (colour, stripe = null) => ({ kind: 'flat', colour, stripe });
const front = (id, at, walls, over) => ({ id, at, walls, from: 'photo', filled: [], piers: [], extras: [], ...over });
const framed = { bulkhead: 'greyStone' };

// 432: a grey-green board house with its gable to the street
const teal = { ...framed, awning: flat('teal') };
// 424 and 420 were one design: stucco, a green dome over each window and a green awning along the shop storey
const green = { ...framed, awning: flat('awnGreen') };
const domed = (count) => [group('sash', 0.5, count, 3.2, 1.2, 3.25, 3.4, { awning: { kind: 'dome', colour: 'awnGreen' } })];
// 400: white boards, a green and white striped awning across the whole front
const striped = { bulkhead: 'white', awning: flat('awnGreen', 'stripe') };
// 220: cream stucco, three wide arches under a yellow band
const yellowBand = { band: 'awnYellow', bulkhead: 'greyStone' };
// 118: tall white-framed windows under round heads, a stone course over them
const post = (w, over) => unit(w, 'arches', null, { band: 'limestone', bulkhead: 'greyStone', sill: 1.2, head: 3.4, bars: true, count: 1, ...over });
// 100: tall narrow windows beside the door, a dark green stone base
const bank = { bulkhead: 'greyGreen', sill: 1.2, head: 4.1, wide: 1.1, bars: true, flat: true, count: 1 };
// 105: a low white house behind its porch
const porchWindows = { flat: true, sill: 0.8, head: 2.3, wide: 0.9, bars: true, count: 2 };

export default [
  front('w32940218', '432 N Main St', [[508.7, -500.5, 521.4, -487.2]], {
    wall: ['siding', 'greyGreen'], trim: 'white', ground: 3.5, top: null,
    upper: [group('dark', 0.5, 3, 3.9, 1.5, 3.3, 3.2), group('sash', 0.5, 3, 1.5, 0.8, 6.55, 2.4)],
    cornice: 'none',
    units: [unit(0.34, 'panes', null, teal), unit(0.32, 'recess', 0, teal), unit(0.34, 'panes', null, teal)],
  }),
  front('w32940217', '428 N Main St', [[521.7, -487.1, 533.8, -473.8]], {
    from: 'part', filled: ['units', 'top'],
    wall: ['plaster', 'tan'], trim: 'maroon', ground: 3.3, top: 5.2, upper: null, cornice: 'none',
    units: [
      unit(0.5, 'panes', null, { ...framed, awning: { kind: 'pent', colour: 'awnRed', stripe: null } }),
      unit(0.5, 'recess', 0, { ...framed, awning: { kind: 'pent', colour: 'awnRed', stripe: null } }),
    ],
  }),
  front('w1444465837', '424 N Main St', [[533.7, -471.3, 540.5, -463.5]], {
    wall: ['plaster', 'putty'], trim: 'putty', ground: 3.4, top: 7.1, upper: domed(3), piers: [1, 2], cornice: 'band',
    units: [unit(0.55, 'panes', null, green), unit(0.45, 'recess', 0, green)],
  }),
  front('w1444465836', '420 N Main St', [[540.5, -463.5, 544.8, -458.4]], {
    wall: ['plaster', 'putty'], trim: 'putty', ground: 3.4, top: 7.27, upper: domed(2), piers: [1], cornice: 'band',
    units: [unit(1, 'recess', 1, green)],
  }),
  front('w1444465835', '418 N Main St', [[545.6, -459.1, 548.8, -455.3], [553.8, -456.1, 560.2, -448.7]], {
    // the scan's pitched roof stood out past the parapet, and parts of it dipped under it and left the block open
    filled: ['roof'], flat: true,
    wall: ['plaster', 'white'], trim: 'awnRed', ground: 3.2, top: 4.4, upper: null, cornice: 'band',
    units: [
      unit(0.34, 'panes', null, { bulkhead: 'greyStone', awning: flat('awnRed') }),
      unit(0.36, 'panes', null, { bulkhead: 'greyStone', awning: flat('awnRed') }),
      unit(0.3, 'recess', 0, { bulkhead: 'greyStone', awning: flat('awnRed') }),
    ],
  }),
  // rebuilt in 2026: what it looks like now is not known
  ruleFront('w32940216', '414 N Main St', [[560.2, -448.7, 566.5, -441.4]], { upper: null, cornice: 'none' }),
  front('w1444465833', '400 N Main St', [[562.6, -438.1, 575, -423.7]], {
    // the drawn roof line is kept: its gable is the front's, and the low wing on the left stays low
    wall: ['siding', 'white'], trim: 'greenTrim', ground: 3.4, top: null,
    upper: [
      // the upper row under the gable: small, tall, tall, small
      group('sash', 0.455, 1, 1.2, 0.85, 6, 1),
      group('sash', 0.555, 1, 1.4, 0.9, 5.45, 2.8),
      group('sash', 0.73, 1, 1.4, 0.9, 5.45, 2.8),
      group('sash', 0.84, 1, 1.2, 0.85, 6, 1),
      group('sash', 0.43, 1, 1.5, 1, 3.05, 2.9),
      group('sash', 0.675, 1, 1.5, 1, 3.05, 2.9),
      group('sash', 0.9, 1, 1.5, 1, 3.05, 2.9),
    ],
    cornice: 'band',
    units: [unit(0.29, 'recess', 1, striped), unit(0.36, 'recess', 0, striped), unit(0.35, 'recess', 0, striped)],
  }),
  front('w32940214', '322 N Main St', [[580.6, -416.6, 588.9, -407.3]], {
    wall: ['plaster', 'maroon'], trim: 'awnOrange', ground: 3.7, top: null,
    // an orange hood over each wide window stands for the three shallow bays
    upper: [group('dark', 0.5, 3, 3.5, 2.5, 3.6, 3.3, { awning: { kind: 'flat', colour: 'awnOrange' } })],
    cornice: 'none',
    units: [
      unit(0.3, 'recess', 0, { band: 'awnOrange', awning: flat('maroon') }),
      unit(0.7, 'arches', null, { band: 'awnOrange', flat: true, count: 3, sill: 0.8, head: 2.7, wide: 1.1 }),
    ],
  }),
  front('w32935287', '220 N Main St', [[617.1, -339.5, 626.6, -328.2]], {
    wall: ['plaster', 'cream'], trim: 'white', ground: 4.5, top: 10.6, corniceAt: 8.6,
    upper: [group('hall', 0.5, 3, 4.6, 1.5, 4.2, 3.25)],
    piers: [1, 2], cornice: 'bracket',
    units: [unit(1, 'arches', null, { ...yellowBand, count: 3, wide: 3.4, sill: 0.6, head: 2.1, bars: true })],
  }),
  front('w1455097627', '210 N Main St', [[626.6, -328.2, 632.8, -320.8]], {
    wall: ['brick', 'red'], trim: 'cream', ground: 3, top: 13,
    upper: [
      group('dark', 0.5, 5, 1.6, 1.15, 2.75, 2.85),
      // the two floors of the cream middle between brick ends
      group('hall', 0.5, 3, 2, 0.95, 5.75, 2.5, { rows: 2, wall: ['plaster', 'cream'] }),
    ],
    cornice: 'deep',
    units: [unit(0.68, 'boarded', null, { band: 'cream' }), unit(0.32, 'wall', 0, { band: 'cream' })],
  }),
  ruleFront('w1455097626', '208 N Main St', [[632.8, -320.8, 639.7, -312.6]], { from: 'record', upper: null }),
  front('w493096827', '200 N Main St', [[650.9, -300.6, 668, -282.4]], {
    // dark glass between pale upright fins; the dark metal is the front's alone, the rest of the block is concrete
    wall: ['concrete', 'greyStone'], face: ['metal', 'frame'], windows: 'dark', trim: 'greyStone', ground: 3.5, top: 9.4,
    upper: [group('dark', 0.5, 21, 1.18, 1.1, 3.2, 2.8, { rows: 2 })],
    cornice: 'none',
    units: [
      unit(0.4, 'panes', null, { band: 'greyStone', wall: ['concrete', 'greyStone'] }),
      unit(0.2, 'recess', 0, { band: 'greyStone', wall: ['concrete', 'greyStone'] }),
      unit(0.4, 'panes', null, { band: 'greyStone', wall: ['concrete', 'greyStone'] }),
    ],
    extras: ['fins'],
  }),
  front('w32935317', '118 N Main St', [[681.1, -271.6, 693.7, -257]], {
    wall: ['brick', 'brownRed'], trim: 'limestone', ground: 5.2, top: 6.4, upper: null, cornice: 'band',
    units: [
      post(0.23, { flat: true, wide: 1.2 }),
      post(0.18, { wide: 1.9 }),
      // the door in the middle arch
      post(0.18, { door: 0, wide: 1.9, count: 0 }),
      post(0.18, { wide: 1.9 }),
      post(0.23, { flat: true, wide: 1.2 }),
    ],
  }),
  ruleFront('w1454076409', '114 N Main St', [[708.9, -231.3, 712.2, -227.4]], { upper: null }),
  ruleFront('w32939075', '112 N Main St', [[712.2, -227.4, 716.5, -222.1]], { upper: null, cornice: 'none' }),
  front('w1454076410', '102 N Main St', [[716.5, -222.1, 722.5, -214.9]], {
    wall: ['brick', 'cream'], trim: 'greyStone', ground: 3.5, top: 7.8,
    upper: [group('dark', 0.5, 4, 1.4, 1.3, 3.8, 3.4)],
    cornice: 'band', back: { count: 3, wide: 1.2 },
    units: [
      unit(0.65, 'panes', null, { ...framed, band: 'greyStone', awning: flat('awnBurgundy') }),
      unit(0.35, 'recess', 0, { ...framed, band: 'greyStone', awning: flat('awnBurgundy') }),
    ],
  }),
  front('w1454076407', '100 N Main St', [[723.5, -215.8, 730.6, -207.3]], {
    wall: ['stone', 'limestone'], trim: 'limestone', ground: 4.5, top: 7.9,
    // the one tall window over the door
    upper: [group('dark', 0.5, 1, 2.9, 2.6, 3.9, 4)],
    piers: [], cornice: 'band', back: { count: 3, wide: 1.1 },
    units: [unit(0.31, 'arches', null, bank), unit(0.38, 'wall', 0, { bulkhead: 'greyGreen' }), unit(0.31, 'arches', null, bank)],
  }),
  ruleFront('w54789336', 'S Main St, south of Roanoke St', [[740.9, -194.2, 746.7, -187.4]], {
    from: 'part', filled: ['trim', 'ground', 'upper', 'cornice', 'units'], wall: ['brick', 'brownRed'], trim: 'limestone',
  }),
  ruleFront('w1453809488', 'S Main St, north of 105', [[746.7, -187.4, 751.3, -182.1]], {
    wall: ['brick', 'brownRed'], trim: 'limestone', upper: null,
  }),
  front('w54789333', '105 S Main St', [[757.2, -182.3, 761.3, -177.6], [759.9, -176.4, 764.8, -170.8]], {
    // the scan's tall odd shapes come down to one eave, under a gable along the street and a wing gable facing it
    filled: ['units', 'roof'],
    wall: ['siding', 'white'], trim: 'white', ground: 3, top: null, upper: null, cornice: 'none',
    roof: { top: 3.2, colour: 'grey', layer: 'shingle', gables: [
      { ridge: 'along', s: [0, 13.7], o: [0, -9], from: 3.2, eave: 5.6, peak: 8, windows: [1.7, 4.4] },
      { ridge: 'across', s: [6.2, 13.7], o: [1.84, -4.5], from: 3.2, eave: 5.6, peak: 7.9, windows: [8.6, 11.4] },
    ] },
    porch: { out: 0.9, colour: 'grey', rail: 'frame', posts: [0, 0.18, 0.36, 0.64, 0.82, 1] },
    units: [unit(0.36, 'arches', null, porchWindows), unit(0.28, 'porch', 0), unit(0.36, 'arches', null, porchWindows)],
  }),
  ruleFront('w54789337', '109 S Main St', [[769.2, -159.9, 774.3, -154.1]], {
    from: 'record', wall: ['siding', 'white'], trim: 'white', cornice: 'none',
    // one row of three under the gable: a row the width of the wall is sliced by the roof at its ends
    upper: [{ type: 'sash', floor: 3.3, from: 3.4, bay: 1.7, wide: 0.9, count: 3, at: 0.5, rows: 1 }],
  }),
  front('w54789331', '117 S Main St', [[785.1, -143.3, 789.9, -137.6], [790.4, -135, 793.9, -130.8], [795.1, -131.8, 799.6, -126.7]], {
    // a brick temple front: a white pediment and entablature on pilasters, and a green lean-to on the left
    wall: ['brick', 'brownRed'], trim: 'white', ground: 4.2, top: null, upper: null, cornice: 'none',
    pediment: { span: [0.378, 1], from: 6.3, peak: 10.6, colour: 'white', rake: 'awnGreen', pilasters: [0.39, 0.64, 0.985], vents: true },
    // one green metal gable running back over the two bays; the wing beside it stays low. It starts well behind the
    // back wall, which is a little out of square: nearer, its brick face would show through the pediment at one end
    roof: { top: 6.3, colour: 'awnGreen', layer: 'metal', low: [{ s: [-1, 9.75], top: 3.6 }], // short of the door bay's side wall, at 9.76
      gables: [{ ridge: 'across', s: [9.8, 22], o: [-0.45, -17.7], from: 3.6, eave: 6.3, peak: 10.6 }] },
    units: [
      // the low wing has one narrow window; the two brick bays have none, only the tall door with a stone over it
      unit(0.376, 'arches', null, { flat: true, count: 1, wide: 0.55, sill: 1.1, head: 2.5, bars: true, awning: { kind: 'pent', colour: 'awnGreen', stripe: null } }),
      unit(0.279, 'wall', null),
      unit(0.345, 'wall', 0, { wide: 1.5, high: 3.3, casing: 'frame', plaque: 'limestone' }),
    ],
  }),
  // the corner buildings of this side, on their side streets: no photo
  ruleFront('w1319010822', '104 Jackson St', [[718.7, -309.3, 706, -297.6]]),
  ruleFront('w54789289', '105 Roanoke St', [[755.6, -239.8, 764.8, -247.7]]),
  ruleFront('w1454076408', '116 N Main St', [[719.2, -243.6, 707, -233.5]]),
];
