// classic.js: the first style. Clean and stylised, with simple shapes that read well on a phone, in a clear
// early-autumn afternoon: warm sun from the south-west, cool soft-edged shade, pale haze toward the hills.
// Hokie Stone greys with warm tan and pink variation, slate roofs, pale limestone trim, green lawns, mostly green
// trees with some orange and red. Maroon and orange as they are appear only on the character and the interface; on the
// world they are only mixed into a few small details of the hand-built landmarks, such as door wood and lamps.
// The same values are written out in docs/DESIGN.md.
export default {
  id: 'classic',
  name: 'Classic',
  palette: {
    // ground paint: land-cover, path and water kinds
    ground: '#a3b574', grass: '#8db46a', wood: '#6f9a5a', water: '#7fb0c4', pitch: '#79b05f',
    paving: '#cfc8bb', parking: '#a9a7a3',
    building: '#9a9187', // the ground under a building, seen on the far terrain
    road: '#9d9c9a', walk: '#dcd3c2', steps: '#cbc3b4', mall: '#d8cdb8', stream: '#7fb0c4',
    // the parts of a road mesh: road, walk and grass above are its asphalt, walks and verges
    kerb: '#cfc8bb', concrete: '#c4bfb4', brick: '#c08e76', deck: '#b7b0a2', gravel: '#bcae94', paint: '#f2efe6', paintYellow: '#e6b84a',
    // buildings
    wall: '#9b948a', wallAlt: '#b79f88', wallRose: '#b39791', wallJitter: 0.05,
    roof: '#5f666e', trim: '#e4dccb', base: '#857f76', glass: '#6f8794',
    // trees
    trunk: '#6e5a46', leaf: ['#7fae55', '#6d9c4c', '#93b85c'], leafWarm: ['#d9822b', '#b9472f'], needle: '#4d7a52',
    // sky
    skyTop: '#5f9fe0', skyMid: '#9cc7ec', horizon: '#d6e4ea', horizonSun: '#f3e6c8', sun: '#fff1cf',
    // the two cars: their paint (neither orange nor maroon), their parts and lamps, and the shade painted under them
    pickupPaint: '#386690', smallPaint: '#a3c4ae',
    carTrim: '#33373c', tyre: '#232528', rim: '#c3c8cc', carGlass: '#5d7a8c', carCabin: '#50545b', carSeat: '#857d72',
    lampHead: '#f2efdc', lampTail: '#a3242a', lampBrake: '#ff4636', lampReverse: '#f4f6f0', carShade: '#14161a',
    // the paint of parked cars: white, grey, black, silver, blue and red, in the order shared/parking.js draws them
    parkedPaint: ['#e6e7e3', '#8d9398', '#2a2d31', '#bcc2c7', '#2f578a', '#a63a32'],
    // moving cars: white, grey, black, silver, blue, red, green; the bus, cream over dark grey; and their dark windows
    trafficPaint: ['#e6e7e3', '#8d9398', '#2a2d31', '#bcc2c7', '#2f578a', '#a63a32', '#46745a'],
    busBody: '#e8dfc2', busSkirt: '#4a4e54', darkGlass: '#2b3844',
    // the traffic lights (their poles, heads and lamps), the road signs and the bus stop posts
    signalPole: '#878e93', signalHead: '#25282a', signalPlate: '#141617', signalRim: '#c9a21e', lensOff: '#2b2f31',
    lampRed: '#ff3a2c', lampYellow: '#ffc414', lampGreen: '#27e38c', lampHand: '#ff7c14', lampWalk: '#f2f6ee',
    signRed: '#b21f2b', signWhite: '#f1efe8', signBack: '#9da3a7', stopPlate: '#1f5f99', stopRim: '#4a4f54',
    // the street lamps downtown: the post, the frosted globe and its cap
    lampPost: '#2d2f33', lampGlobe: '#e4e6e1', lampCap: '#999e9f',
    // character and interface only
    // the hand-built library, Squires and stadium: red brick, bare metal, goalpost yellow
    redBrick: '#9a5540', metal: '#b4b8bc', gold: '#d8b23a',
    accent: '#861F41', accent2: '#E5751F',
    skin: '#b39791', cloth: '#5f666e', shoe: '#6e5a46', // the figure's skin, trousers and shoes, apart from the building roles
    // the people on the walks, by the codes of shared/people-look.js; nobody in particular, and no marks on anything
    people: {
      skin: ['#f0cdb1', '#e3b593', '#d09c77', '#bb8663', '#a26d4e', '#87573b', '#69422d', '#4d3225'],
      hair: ['#1f1b1a', '#3b2a20', '#5e4330', '#8a6844', '#bf9f66', '#98938e'],
      // tops: navy, black, grey, forest green, tan, slate blue, plain maroon, plain orange
      top: ['#2c3a58', '#2a2a2e', '#85888d', '#4a5f46', '#ad9771', '#4f6580', '#861F41', '#E5751F'],
      trousers: ['#4a6189', '#303238', '#70747a'],          // jeans, dark, joggers
      shoes: ['#d6d3cc', '#4b4c52', '#59402c'],             // two sneakers, and boots
      bag: ['#2b2c31', '#3a4660', '#6b6046'],
      eyes: '#2a2321',
    },
  },
  light: {
    sunAzimuth: 225,            // degrees clockwise from north: south-west
    sunElevation: 38,           // degrees above the horizon
    shade: [0.60, 0.67, 0.82],  // colour multiplier in shade, cool
    edge: 0.55,                 // 0 soft ... 1 cel-shaded
    sunTint: [1.0, 0.95, 0.86], // lit surfaces = albedo * sunTint
    bounce: [0.08, 0.06, 0.04], // warm light bounced from the ground onto walls
  },
  fog: {
    density: 0.0007,   // distance haze
    height: 0.00012,   // extra haze near the ground
    falloff: 0.025,    // how fast the ground haze thins with height, per metre
    max: 0.85,         // most the haze can cover
    desat: 0.12,       // colour drained from distant shapes
  },
  facade: { windows: true, floorLines: true, baseCourse: true },
};
