// surfaces.js (Realistic): what the surfaces of the hand-built landmarks are made of. The models name a surface for each
// colour they draw in (surface() in landmarks/shared.js); here each name says which picture of the material sheet it
// takes (`layer`) and at what `scale` of its size, and how the shader treats it (`finish`). Its colour is in
// styles/realistic.js, unless it is marked `classic` and keeps the model's own.
//
// `course` and `length` (m) are the joints an `ashlar` surface draws itself, its courses counted up from the world height
// `datum`; a course of 0 draws none. `contrast` strengthens the model's lighter and darker tones.

export const FINISH = { plain: 0, pane: 1, wood: 2, metal: 3, ashlar: 4, flag: 5, polished: 6, plant: 7, lamp: 8, glazing: 9 };

const SILL = 9.12, COURT = 9.4;      // Burruss Hall's door sill and the Memorial Court, as the models have them

const s = (layer, finish, scale = 1, more = {}) => ({ layer, finish: FINISH[finish], scale, course: 0, length: 0, datum: 0, contrast: 1, ...more });

export const SURFACES = {
  // Burruss Hall
  hokie: s(0, 'plain', 1.35),
  hokieWarm: s(0, 'plain', 1.35),
  hokieSmall: s(0, 'plain'),
  limestone: s(5, 'ashlar', 0.6, { course: 0.4, length: 0.9, datum: SILL }),
  carved: s(5, 'plain', 0.6),
  slate: s(8, 'plain', 0.7),
  flatRoof: s(9, 'plain'),
  glass: s(4, 'pane'),
  doorGlass: s(4, 'pane', 0),               // dark bars, no blind
  wood: s(4, 'wood'),
  bronze: s(4, 'metal'),
  void: s(4, 'plain'),
  concrete: s(5, 'plain'),
  plinth: s(0, 'plain'),
  plaster: s(4, 'plain', 1, { classic: true }),
  hokieDark: s(0, 'plain', 1, { classic: true }),
  lamp: s(4, 'lamp', 1, { classic: true }),
  // the War Memorial
  pylon: s(5, 'ashlar', 0.5, { course: 0.53, length: 1.2, datum: COURT }),
  memorialCarved: s(5, 'plain', 0.5, { contrast: 1.3 }),
  memorialLimestone: s(5, 'ashlar', 0.6, { length: 1.2, datum: COURT }),
  granite: s(5, 'plain', 0.35),
  flag: s(5, 'flag'),
  aggregate: s(9, 'plain', 0.6),
  memorialConcrete: s(5, 'flag'),
  memorialRiser: s(5, 'plain'),
  memorialRock: s(0, 'plain'),
  memorialDark: s(0, 'plain', 0.9),
  polished: s(4, 'polished'),
  vein: s(4, 'polished'),
  memorialWood: s(4, 'wood'),
  memorialBronze: s(4, 'metal'),
  memorialGlass: s(4, 'pane', 0),          // dark bars, no blind
  plant: s(9, 'plant', 0.5, { classic: true }),
  soil: s(9, 'plain', 0.5, { classic: true }),
  // the stadium, the bridge, the library and Squires
  hokieBuff: s(0, 'plain', 1.35),
  brick: s(1, 'plain'),
  cream: s(5, 'plain'),
  precast: s(5, 'plain'),
  aluminium: s(6, 'metal'),
  aisle: s(4, 'plain'),
  steel: s(4, 'metal'),
  darkSteel: s(4, 'metal'),
  canopyRoof: s(4, 'plain'),                // not metal: the sky in it reads navy
  turf: s(9, 'plant'),
  paint: s(4, 'plain'),
  darkGlass: s(4, 'plain'),                 // openings
  glazing: s(4, 'glazing'),                 // modern windows: dark, mirroring, in one sheet
  gold: s(4, 'plain'),
  column: s(4, 'plain'),
};
