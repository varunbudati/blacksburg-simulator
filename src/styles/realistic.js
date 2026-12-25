// realistic.js: the second style: its light, and the colours of its ground, far land, trees and the materials that
// generated buildings are made of. The rest is Classic's (the same objects, so a change to Classic shows here too): the
// hand-built landmarks and the figure take their colours from it, under this light. A material's colour is its average
// colour, which the material sheet's pattern is laid over.
import classic from './classic.js';

const ground = { grass: '#5d753a', litter: '#6e5a3a', asphalt: '#4b4c50', concrete: '#938e83', paver: '#83604f', pitch: '#537539', water: '#2f4a52',
  dryGrass: '#827f4b', lushGrass: '#4b6f32', mud: '#4b4230' };   // patches in a worn lawn, and a shore

export default {
  ...classic,
  id: 'realistic',
  name: 'Realistic',
  // The look's own afternoon light. Colours and strengths are linear; the angles are degrees, clockwise from north and
  // above the horizon.
  realLight: {
    sun: [2.72, 2.33, 1.80], sunAzimuth: 200, sunElevation: 45,
    skyAmbient: [0.77, 0.95, 1.34], groundAmbient: [0.50, 0.43, 0.32],
    bounce: [0.13, 0.09, 0.05],                       // on walls, from the ground around them
    haze: [0.60, 0.79, 1.07], hazeSun: [0.79, 0.79, 0.84], hazeDensity: 0.00068, hazeStart: 140,
    zenith: [0.058, 0.186, 0.64], sunGlow: [0.5, 0.42, 0.28],
    exposure: 0.43, saturation: 0.87,
  },
  // the average colour of each near surface
  ground,
  // over Classic's palette, for the far land: the near colours, so that the change from near to far does not show. Two
  // differ. Far woods are seen as tree tops, not as the litter under them, and are darker than one leaf because a canopy
  // shades itself. Far water is lighter: near water mirrors the sky, which the far land cannot.
  farCover: { grass: ground.grass, pitch: ground.pitch, water: '#4f6a7c', paving: ground.paver, parking: ground.asphalt, wood: '#3f5329' },
  // The hand-built landmarks: the colour of each surface of theirs (realistic/surfaces.js), and of their windows' bars.
  // Those that are not here keep the colour Classic gives them.
  landmarks: {
    hokie: '#9a9791', hokieWarm: '#9e9890', hokieSmall: '#93918b', limestone: '#b4aa95', carved: '#ada38d', slate: '#5e6872',
    flatRoof: '#8f8c84', glass: '#2b333b', doorGlass: '#2b333b', wood: '#4a2f24', bronze: '#3a3a34', void: '#1d2022', concrete: '#948d7c', plinth: '#7f7a70',
    pylon: '#c6b69a', memorialCarved: '#d8cbb0', memorialLimestone: '#c4bfb2', granite: '#c2bdb3', flag: '#7d7f78', aggregate: '#8c7a63',
    memorialConcrete: '#918c81', memorialRiser: '#918c81', memorialRock: '#8f908b', memorialDark: '#6f716e', polished: '#3c3e42',
    vein: '#8a7570', memorialWood: '#b86f30', memorialBronze: '#2e3033', memorialGlass: '#2b333b',
    hokieBuff: '#a2957f', brick: '#9a5540', cream: '#c6bba6', precast: '#bdb8aa', aluminium: '#b4b8bc', aisle: '#b06a48',
    steel: '#8d9194', darkSteel: '#3a3436', canopyRoof: '#2c221d', turf: '#4f7a34', paint: '#e6e4de', darkGlass: '#232a30', glazing: '#2b333b',
    gold: '#d8b23a', column: '#d9d6cd',
  },
  muntins: '#bdb8aa',
  // the street fronts downtown (realistic/fronts.js): walls, trim, awnings and the theatre's marquee
  fronts: {
    putty: '#c9bfad', limestone: '#cdc3ab', buff: '#c2a983', tan: '#9b7a55', darkRed: '#6c493f', red: '#9a3f33', brownRed: '#7d4636',
    maroon: '#672b33', cream: '#d8cdb0', white: '#e3e1d9', greyStone: '#9a9890', grey: '#8f9193', greyGreen: '#7f8a7c', teal: '#2f6c69',
    shingle: '#6a5442', darkWood: '#4a2c1e', greenTrim: '#2f4a36', frame: '#26241f',
    awnYellow: '#c9a440', awnBurgundy: '#6b2334', awnRed: '#9c2b2b', awnGreen: '#2e6a45', awnBlue: '#2a4a7a', awnOrange: '#c8661f',
    paleGrey: '#c9c8c2', orangeBrick: '#a8603f',
    awnBlack: '#232325', stripe: '#ded9cc', marquee: '#6f6259', board: '#e6e3da', bulb: '#ffe9a8',
  },
  // the letters of the names on the shop fronts (realistic/signs.js): whichever reads better on the board
  signs: { dark: '#0e0d0c', light: '#fdfbf4' },
  // the parts of a road that the ground has no colour for: a concrete carriageway, the kerb stones, a bridge's concrete,
  // the loose stone of a gravel way
  // and the paint, which is never pure white or yellow
  roadParts: { concrete: '#7b7871', kerb: '#aaa69b', deck: '#948d7c', gravel: '#8a7e6a', paint: '#cfcdc4', paintYellow: '#c9992f' },
  foliage: { leaf: ['#5d7e33', '#537430', '#698639'], warm: ['#b9821f', '#a8561c', '#85392a'], needle: '#32472f', bark: '#60574e' },
  // Lists are [colour, weight]: a building takes one of them by its id, the heavier ones more often.
  materials: {
    wall: {
      stone: [['#9a9791', 1]],
      brick: [['#96685a', 1], ['#a05a48', 1], ['#7f4a40', 1], ['#b08a66', 1]],
      darkBrick: [['#7a382c', 1], ['#6e3a34', 1], ['#66463f', 1]],
      siding: [['#e6e4de', 3], ['#d9cfae', 2], ['#c9bfab', 2], ['#aab4b8', 2], ['#9aa58e', 1], ['#8e9dac', 1], ['#d6bd73', 1], ['#8a4a3c', 1]],
      plaster: [['#cdbb9f', 1], ['#dcd8cc', 1], ['#b7b2a6', 1], ['#8f9ea0', 1]],
      concrete: [['#b4b1a9', 1]],
      metal: [['#9a9c9c', 1], ['#c3c6c8', 1]],
    },
    roof: {
      shingle: [['#55565a', 4], ['#77756f', 3], ['#705c4a', 2], ['#3e3f43', 3]],
      slate: [['#4a505a', 1]],
      metal: [['#c3c6c8', 5], ['#7c2f24', 3], ['#3f5e4c', 2]],
      concrete: [['#b4b1a9', 1]],
      gravel: [['#8f8c84', 1]],
      membrane: [['#b9bab6', 1]],
    },
    trim: {
      campus: [['#c6bca3', 1]],   // limestone, on the stone halls and the buildings that go with them
      light: [['#e8e6df', 1]],    // painted white, on siding and brick
      other: [['#c2b7a0', 1]],
    },
    door: {
      town: [['#2c3d5a', 1], ['#1c1c1e', 1], ['#7a2a24', 1], ['#243a33', 1], ['#6a4a30', 1]],
      campus: [['#4a3626', 1]],
      shop: [['#1c1c1e', 1]],
    },
    glass: [['#2b333b', 1]],
    step: [['#b4b1a9', 1]],       // steps and porch floors
    chimney: [['#7a382c', 1], ['#96685a', 1]],
    jitter: 0.06,                 // how much lighter or darker one building's walls and roof may be than the next
  },
};
