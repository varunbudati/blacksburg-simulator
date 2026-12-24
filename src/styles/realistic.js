// realistic.js: the second style. It keeps Classic's ground, sky, trees, far boxes and hand-built landmarks (the same
// objects, so a change to Classic shows here too) and adds the colours of the materials that generated buildings are
// made of. Each colour is the average colour of its material, which the material sheet's pattern is laid over.
import classic from './classic.js';

export default {
  ...classic,
  id: 'realistic',
  name: 'Realistic',
  // Lists are [colour, weight]: a building takes one of them by its id, the heavier ones more often.
  materials: {
    wall: {
      stone: [['#9b948a', 1]],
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
      town: [['#e8e6df', 1], ['#1c1c1e', 1], ['#7a2a24', 1], ['#243a33', 1], ['#6a4a30', 1]],
      campus: [['#4a3626', 1]],
      shop: [['#1c1c1e', 1]],
    },
    glass: [['#2b333b', 1]],
    step: [['#b4b1a9', 1]],       // steps and porch floors
    chimney: [['#7a382c', 1], ['#96685a', 1]],
    jitter: 0.06,                 // how much lighter or darker one building's walls and roof may be than the next
  },
};
