// lane-stadium-plan.js: the numbers of Lane Stadium, in world metres: x east, z south, y above the Drillfield zero. Heights
// and stand profiles are from the scan of January 2018 (about half a metre), forms from photos; what neither shows is
// estimated. The walls themselves follow the four records' rings, so what is drawn and what stops the player are one.

// The playing field: its middle, its long axis (a little east of south) and its size. A line every five yards.
export const FIELD = { x: 371.8, z: 842.7, ax: 0.046, az: 0.999, length: 109.73, width: 48.9, yard5: 4.572 };

// North of this line the ground is another tile's, which may not be loaded: heights there are typed, not asked.
export const NORTH_Z = 768;
// the ground north of it, on a grid of 15 m by 12 m from (285, 732)
export const NORTH_GROUND = {
  x0: 285, z0: 732, dx: 15, dz: 12, rows: [
    [11.9, 11.1, 10.4, 9.8, 9.2, 8.8, 8.6, 8.6, 8.7, 8.9, 9.2, 10.0, 11.2],
    [11.8, 11.2, 10.5, 9.9, 9.3, 8.8, 8.6, 8.6, 8.7, 9.2, 10.0, 10.6, 12.0],
    [11.8, 11.3, 10.4, 9.6, 7.5, 7.3, 7.1, 6.7, 7.5, 9.5, 10.3, 11.0, 12.4],
    [11.6, 11.3, 10.7, 8.2, 5.6, 5.9, 5.8, 5.1, 6.7, 10.6, 11.2, 12.3, 13.3],
  ],
};

export const FOOT = 7.1;           // the top of the wall round the field, about 2.4 m above the grass

// The east stand: a foot line and the rim, both from north to south. The rim is the
// ring's outer side. `walk` and `upper` are fractions of the way from foot to rim.
export const EAST = {
  foot: [[404.9, 780.8], [407.4, 800], [408.2, 841], [411, 884], [409.8, 902.9]],
  rim: [[460.1, 753.2], [467.2, 770], [475.6, 796.1], [479.7, 818.4], [481.8, 847.4], [480.7, 869.5], [477, 892.7], [472.8, 909], [467.5, 925.2]],
  lower: [6.8, 13], walk: [0.26, 0.31], upper: [14.2, 42],
  core: 0.55,                      // behind this the stand stands open on columns
  openings: { z: [800, 816, 832, 847, 863, 878, 893], y: 26.8, w: 3, h: 3 },
  racks: [[754, 821], [857, 924]], // the light racks along the rim
};

// The west stand below the press box building. The rim heights go with the rim's points.
export const WEST = {
  foot: [[336.5, 784.6], [333.2, 802], [335, 820], [337, 846], [337.1, 875], [339.8, 899], [341.4, 905.2]],
  rim: [[309.3, 771.6], [304, 786], [299.5, 815], [298, 842], [299.5, 870], [306, 900], [316.9, 918.6]],
  y: [25, 25, 23.4, 23, 23.4, 24, 24.5],
};

// The press box building behind the west stand. Its field face stands on the west stand's rim.
export const PRESS = {
  roof: 44, parapet: 45, middle: 49.5, middleRing: [[270.1, 827.4], [298.6, 826.5], [298.6, 868.5], [271.9, 867.9]],
  // the four stone towers, corners from the north-west round by the east; the west pair stand on the outline
  towers: [
    [[263.2, 815.9], [274.4, 815.3], [274.4, 827.6], [263.9, 827.7]], [[265.7, 868], [274.6, 867.9], [274.6, 878.6], [265.8, 878.6]],
    [[286.4, 817.6], [296.4, 817.6], [296.4, 828], [286.4, 828]], [[286.4, 868.2], [296.4, 868.2], [296.4, 878.6], [286.4, 878.6]],
  ],
  towerTop: 55, stone: 30,
  racks: [[765, 813], [880, 927]],
};

// The south stand, by its depth: z and the seats' height there. Its sides are the ring's own.
export const SOUTH = {
  foot: 908.2,
  lower: { z: [908.2, 922], y: [7.2, 11] },
  middle: { z: [924, 933], y: [11, 16] },
  suite: 938.4,                    // the glazed band under the upper deck
  deck: { z: [933, 940.2], y: [22, 23.5] },
  upper: { z: [940.2, 960.5], y: [26, 41.5], jogs: [945, 946.5, 950, 951.1, 956] },  // where its sides step
  core: 951.7,                     // the dark back: south of the west side's jog, whose wall would stand before it
};

// The north bleacher: open steel, low, with the board behind it.
export const NORTH = { foot: { z: 769.3, x: [340, 397], y: 7.2 }, rim: { z: 743.6, x: [336.5, 398.5], y: 20 } };
export const BOARD = { x: [353, 391], y: [21.5, 39.5], screen: { x: [357.3, 386.6], y: [23.5, 37.1] }, z: [740.9, 743.3], legs: [362, 382] };

// Where the south-east corner way reaches the field, looking north-west: the whole press box with its towers, the north
// end and the board. (From the south-west the press box stands right overhead and cannot be taken in.)
export const ARRIVE = { x: 398, z: 898.5, yaw: 318 * Math.PI / 180 };
