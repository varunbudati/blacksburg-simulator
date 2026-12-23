// Four roofs made by hand, shared by the tests of the roof data and of its drawing.
export const Y = 3, Y0 = 2.5; // the record's pad and lowest ground, metres

// In the tile's units: x, z in decimetres, y in centimetres above the pad.
export const V = (...p) => p.flat();
// 10 m by 6 m, ridge east to west
const gable = {
  rings: [[0, 0, 100, 0, 100, 60, 0, 60]],
  f: { v: V([0, 0, 300], [100, 0, 300], [100, 30, 500], [0, 30, 500], [100, 60, 300], [0, 60, 300]), f: [[0, 1, 2, 3], [3, 2, 4, 5]] },
};
// 20 m by 10 m at 4 m, with a block of 8 m by 4 m at 6 m in the middle. The roof round it is two faces, so none has a hole.
const block = {
  rings: [[0, 0, 200, 0, 200, 100, 0, 100]],
  f: {
    v: V([0, 0, 400], [100, 0, 400], [100, 30, 400], [60, 30, 400], [60, 70, 400], [100, 70, 400], [100, 100, 400], [0, 100, 400],
      [200, 0, 400], [200, 100, 400], [140, 70, 400], [140, 30, 400],
      [60, 30, 600], [100, 30, 600], [140, 30, 600], [140, 70, 600], [100, 70, 600], [60, 70, 600]),
    f: [[0, 1, 2, 3, 4, 5, 6, 7], [1, 8, 9, 6, 5, 10, 11, 2], [12, 13, 14, 15, 16, 17]],
  },
};
// 10 m square round a courtyard of 4 m, flat at 5 m
const court = {
  rings: [[0, 0, 100, 0, 100, 100, 0, 100], [30, 30, 30, 70, 70, 70, 70, 30]],
  f: {
    v: V([0, 0, 500], [100, 0, 500], [100, 100, 500], [0, 100, 500], [30, 30, 500], [30, 70, 500], [70, 70, 500], [70, 30, 500]),
    f: [[0, 4, 5, 3], [0, 1, 7, 4], [1, 2, 6, 7], [2, 3, 5, 6]],
  },
};
// the west half flat at 4 m, the east half a shed that climbs from 3 m in the north to 5 m in the south
const shed = {
  rings: [[0, 0, 100, 0, 100, 100, 0, 100]],
  f: {
    v: V([0, 0, 400], [50, 0, 400], [50, 100, 400], [0, 100, 400], [50, 0, 300], [100, 0, 300], [100, 100, 500], [50, 100, 500]),
    f: [[0, 1, 2, 3], [4, 5, 6, 7]],
  },
};
export const HAND = { gable, block, court, shed };
