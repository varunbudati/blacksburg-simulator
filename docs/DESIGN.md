# Design

An unofficial, walkable 3D version of Blacksburg, Virginia that runs in a web browser on a laptop or a phone. It is built from real map and elevation data, so the ground, the roads and the buildings are where they are in town.

This document describes how it should look, what it covers, how fast it should run, and how it is controlled.

## Styles and quality

Two independent choices decide which version a person runs. Both are read once at start.

- **Style** is the art direction: `classic` or `realistic` (the first choice on a machine that can run it), picked on the start screen, which reloads the page. It is a single module in `src/styles/` holding a palette, the light, the fog and a few facade switches. No other code in `src/` contains a colour; it asks the active style for a colour by role (`wall`, `roof`, `grass`, `accent` and so on). A new style is therefore a new file, added to the list in `src/styles/index.js`, with no change to the world or the character. The page's own buttons and panels are styled in `index.html`.
- **Quality** is `auto`, `smooth` or `detailed`. `auto` picks a profile from the device: `smooth` favours frame rate, `detailed` favours richness. It can be picked on the start screen, which reloads the page.

Both can be set in the address with `?style=classic&quality=smooth`. A valid address value wins, then the last stored choice, then the look chosen for the machine and `auto`.

Where neither the address nor a stored choice names a look, `src/device.js` chooses: Realistic, or Classic where the browser says it would draw slowly, draws in software, or the machine has 2 GB of memory or less. A short note in the browser's storage keeps a failure from repeating. An exception while Realistic starts, a tab that dies before three minutes of play in Realistic are up, a lost graphics context while loading or in the first minute, or a shader that does not link gives Classic on the next visit, even over a stored choice; two of them keep Classic until one of the look buttons is pressed; three minutes of play in Realistic clear the count. A failed download is not counted, nor is a tab that is closed or hidden, nor a context lost while the page is hidden or just after it comes back. A tab still at it holds a browser lock under its own name, so that a second tab does not take it for one that died. Realistic that was slow (a median frame over 40 ms in 20 s of play) is tried once in Smooth quality and then left for Classic, but only where the look was not chosen. A press of a look button clears the note; a quality button after a failure keeps Classic.

## The Classic style

Clean and stylised, with simple shapes that read well on a small screen. The mood is a clear early-autumn afternoon: warm sun low in the south-west, cool soft-edged shade, and a pale haze toward the hills.

- **Walls** are Hokie Stone greys, with warm tan and pink variation from building to building.
- **Roofs** are slate grey, with pale limestone trim.
- **Ground** is green lawn, with paved areas in warm stone.
- **Trees** are mostly green, with some orange and red ones for autumn.
- **Maroon and orange** as they are appear only on the character and the interface. On the world they are only mixed into a few small details of the hand-built landmarks, such as door wood and lamps.

### Palette

| Role | Value | Use |
|---|---|---|
| `ground` | `#a3b574` | Open ground with no other cover |
| `grass` | `#8db46a` | Lawns |
| `wood` | `#6f9a5a` | Wooded areas |
| `water` | `#7fb0c4` | Ponds |
| `pitch` | `#79b05f` | Sports fields |
| `paving` | `#cfc8bb` | Plazas and courts |
| `parking` | `#a9a7a3` | Car parks |
| `building` | `#9a9187` | The ground under a building, seen on the far terrain |
| `road` | `#9d9c9a` | Roads |
| `walk` | `#dcd3c2` | Footpaths |
| `steps` | `#cbc3b4` | Steps |
| `mall` | `#d8cdb8` | Wide pedestrian malls |
| `stream` | `#7fb0c4` | Streams (the same as `water`, so a stream that runs into a pond does not stripe it) |
| `kerb` | `#cfc8bb` | Kerbs beside the walks |
| `concrete` | `#c4bfb4` | Concrete roadway, and the lip behind a walk |
| `brick` | `#c08e76` | Brick walks and crosswalks |
| `deck` | `#b7b0a2` | A bridge's sides, parapets and piers |
| `gravel` | `#bcae94` | Gravel and dirt roads |
| `paint` | `#f2efe6` | White road paint |
| `paintYellow` | `#e6b84a` | Yellow road paint |
| `wall` | `#9b948a` | Hokie Stone grey |
| `wallAlt` | `#b79f88` | Warm tan stone |
| `wallRose` | `#b39791` | Pink-toned stone |
| `roof` | `#5f666e` | Slate roofs |
| `trim` | `#e4dccb` | Limestone trim |
| `base` | `#857f76` | Base course along the ground |
| `glass` | `#6f8794` | Windows |
| `trunk` | `#6e5a46` | Tree trunks |
| `leaf` | `#7fae55`, `#6d9c4c`, `#93b85c` | Green crowns |
| `leafWarm` | `#d9822b`, `#b9472f` | Orange and red crowns |
| `needle` | `#4d7a52` | Conifers |
| `skyTop` | `#5f9fe0` | Sky overhead |
| `skyMid` | `#9cc7ec` | Sky at mid height |
| `horizon` | `#d6e4ea` | Pale haze at the horizon |
| `horizonSun` | `#f3e6c8` | Warm glow toward the sun |
| `sun` | `#fff1cf` | Sun disc and halo |
| `pickupPaint` | `#386690` | The pickup's paint |
| `smallPaint` | `#a3c4ae` | The small car's paint |
| `carTrim` | `#33373c` | Bumpers, wheel arches, seals and door lines |
| `tyre` | `#232528` | Tyres and the steering wheel |
| `rim` | `#c3c8cc` | Wheel rims and bright bars |
| `carGlass` | `#5d7a8c` | Car windows |
| `carCabin` | `#50545b` | Inside a car |
| `carSeat` | `#857d72` | Seats and the dash |
| `lampHead` | `#f2efdc` | Headlamps |
| `lampTail` | `#a3242a` | Tail lamps |
| `lampBrake` | `#ff4636` | Tail lamps while braking |
| `lampReverse` | `#f4f6f0` | Tail lamps while reversing |
| `carShade` | `#14161a` | The soft shade painted under a car |
| `parkedPaint` | `#e6e7e3` `#8d9398` `#2a2d31` `#bcc2c7` `#2f578a` `#a63a32` | Parked cars: white, grey, black, silver, blue, red |
| `trafficPaint` | `#e6e7e3` `#8d9398` `#2a2d31` `#bcc2c7` `#2f578a` `#a63a32` `#46745a` | Moving cars: white, grey, black, silver, blue, red, green |
| `lampPost` | `#2d2f33` | Downtown street lamps: the post, foot and finial |
| `lampGlobe` | `#e4e6e1` | Their frosted globes |
| `lampCap` | `#999e9f` | Their ribbed caps |
| `busBody` | `#e8dfc2` | The town bus above its windows' foot |
| `busSkirt` | `#4a4e54` | The town bus below it |
| `darkGlass` | `#2b3844` | Windows of moving cars and the bus |
| `accent` | `#861F41` | Maroon: character and interface |
| `accent2` | `#E5751F` | Orange: character and interface |
| `skin` | `#b39791` | The figure's skin |
| `cloth` | `#5f666e` | The figure's trousers |
| `shoe` | `#6e5a46` | The figure's shoes |
| `people.skin` | `#f0cdb1`, `#e3b593`, `#d09c77`, `#bb8663`, `#a26d4e`, `#87573b`, `#69422d`, `#4d3225` | Skin of the people on the walks |
| `people.hair` | `#1f1b1a`, `#3b2a20`, `#5e4330`, `#8a6844`, `#bf9f66`, `#98938e` | Their hair |
| `people.top` | `#2c3a58`, `#2a2a2e`, `#85888d`, `#4a5f46`, `#ad9771`, `#4f6580`, `#861F41`, `#E5751F` | Their tops: navy, black, grey, green, tan, slate blue, plain maroon, plain orange |
| `people.trousers` | `#4a6189`, `#303238`, `#70747a` | Jeans, dark trousers, joggers |
| `people.shoes` | `#d6d3cc`, `#4b4c52`, `#59402c` | Two sneakers, and boots |
| `people.bag` | `#2b2c31`, `#3a4660`, `#6b6046` | Backpacks |
| `people.eyes` | `#2a2321` | Eyes, up close |

### Light and fog

| Value | Setting | Meaning |
|---|---|---|
| `sunAzimuth` | 225 | Degrees clockwise from north: south-west |
| `sunElevation` | 38 | Degrees above the horizon: a low afternoon sun |
| `shade` | 0.60, 0.67, 0.82 | Colour multiplier in shade; cool, borrowed from the sky |
| `edge` | 0.55 | How hard the line between lit and shaded is, 0 soft to 1 cel-shaded |
| `sunTint` | 1.0, 0.95, 0.86 | Warm tint on lit surfaces |
| `bounce` | 0.08, 0.06, 0.04 | Warm light bounced from the ground onto walls |
| fog `density` | 0.0007 | Distance haze |
| fog `height` | 0.00012 | Extra haze near the ground |
| fog `falloff` | 0.025 | How quickly the ground haze thins with height, per metre |
| fog `max` | 0.85 | Most the haze can cover a distant shape |
| fog `desat` | 0.12 | How much colour drains from distant shapes |

Facade switches: windows, floor lines and a base course are all on.

Shade keeps the hue of the surface it falls on, and is never brighter than about 60% of the lit side. Distance haze takes the colour of the sky at the horizon, so ground and buildings melt into it without a seam.

**The cars** are a pickup and a small hatchback of no maker's shape, with no badge or plate, built in code (`src/world/vehicle-mesh.js`). Each is one draw call: the wheels roll and steer, the tail lamps brighten on braking and turn white in reverse, the seats show through the windows, and a soft shade is painted under the car, which casts no shadow. In the Realistic look the same colours take its light, and paint and glass mirror its sky.

**Moving cars** are five shapes of no maker (a small hatchback, a pickup, a sedan, a family van and a delivery van) and a plain town bus, cream over dark grey with a blank dark sign (`src/world/traffic-mesh.js`). Dark windows, no plate, badge or lettering. Each has three levels of detail (to 40 m, to 120 m, beyond); all are drawn in one call, with a painted shade under each in one more. On the near level the wheels turn and a short strip over the back window lights on braking, as the tail lamps do at every level. They come and go dot by dot.

## The Realistic style

A second style, with a look and a light of its own: the generated buildings look like real ones under an afternoon sun that casts shadows, with textured ground, leafy trees and a clouded sky. It draws the same map data as Classic, and the hand-built landmarks are made of real materials, with more shape. It is the first choice on a machine that can run it (see above); Classic stays a choice.

- **Light and shadows.** One sun, the light of the sky and the ground, a haze with distance and one tone curve, the same for everything in the look (`src/realistic/light.js`); there is no pass over the finished picture. The sun casts shadows round the player, which fade out with distance and are drawn again only when the player has moved a few metres or a tile has come or gone. The figure casts none and has a soft patch under its feet instead.
- **Ground.** Grass, woodland floor, sports fields, car parks, paving, water, roads and walks, with patches and stripes in the lawn and a soft shade along walls and under trees. A small map of each tile is worked out from the map data while the game runs, in a Worker (on the page, a tile a frame, if the Worker cannot be had), and keeps edges sharp up close. The pictures are in `public/materials/ground.webp`. Ground kept plain is plain lawn.
- **Road surfaces** are one material on the road meshes (`src/realistic/road.js`), with the same paint as Classic, worn. Asphalt, concrete walks, brick and grass are the ground's pictures, laid as the ground lays them, so a verge runs into the lawn. Asphalt has wheel tracks, gritty edges and soft paler or darker patches, which fade out towards a junction; gravel and dirt roads are stony, with no lines, and thin out into the grass; walks and concrete roadway have joints; a road without a kerb breaks off into soil. Where an edge of paint or a joint is thinner than a pixel it is averaged. Colours of its own: concrete roadway `#7b7871`, kerb stone `#aaa69b`, bridge concrete `#948d7c`, gravel `#8a7e6a`, white paint `#cfcdc4`, yellow paint `#c9992f`; the rest are the ground's. Smooth quality leaves out the wheel tracks, the patches and the tones of single slabs and stones.
- **Trees** stand where Classic puts them, with a trunk, limbs and leaves, in three levels of detail by distance. The leaf and bark pictures are in `public/materials/leaves.webp`.
- **Sky and hills.** A dome with clouds and the sun. The wooded hills on the horizon are invented scenery, and start where the mapped land ends.
- **Materials.** Walls and roofs are Hokie Stone, brick, siding, plaster, concrete, sheet metal, shingle, slate or gravel, each tinted with a colour from the style. The pictures are in one sheet, `public/materials/walls.webp`, made by `tools/materials/make.py`. The stone is our own generated pattern, and the other sources are CC0 (see `CREDITS.md`).
- **Windows** are drawn by the shader, in the rows Classic uses: house, hall, modern, shop and tall windows, with frames, a depth that shifts as you move, rooms, blinds or curtains behind the glass and the sky mirrored on it. A parking deck has open floors.
- **Shapes** are added by rule: a door on the wall that faces the street where the ground allows (with steps up to it where the floor is higher; a shop or hall whose floor is more than a metre up has its door on another street wall that is level with it, or at ground level), porches or hoods on houses, eaves on pitched roofs, copings and bracket cornices along parapets, and chimneys. A window the door would cut is left out, and a porch is built only where it stays clear of the windows and the eaves. The shapes are not solid, and nothing new is built on ground kept plain.
- **The hand-built landmarks** are the same models as in Classic, which name what each surface is (stone, limestone, slate, wood and so on). Here each takes a picture from the same sheet, a colour from the style and a finish from the shader: blocks and joints, small panes that mirror the sky, wood grain, metal and polished stone. They add shape where a photo shows it, such as window surrounds, the entrance and the tower's carving on Burruss Hall, and the copings and steps of the War Memorial, which has no lettering or emblem. Lane Stadium, Torgersen Bridge, Newman Library and Squires are dressed the same way. The walls, the walkable surfaces and the arrivals are Classic's. The stone's rough face is the same on the landmarks and on the generated stone halls.
- **Choice by rule.** What a building is made of follows from its kind, size, roof and whether it is on campus, and from a hash of its id, so it is the same on every visit. None of it is surveyed: a real building may well be of another material or colour.

- **Street fronts downtown.** Along College Avenue and Main Street each front is described by hand in a small data file (`src/realistic/fronts-data/`): its storeys and windows, materials, shop windows and doors, awnings, cornice and height, and for the theatre its marquee and entrance. A front is known by its address and map id. Above the shop storey the generated wall is kept, given the real windows and brought to the real flat top; below it the ground floor is drawn from the pavement up, with doors set back in. The shapes are not solid: walking, driving and the camera meet the same walls as before. Below 2.5 m nothing stands more than 0.25 m out of the wall. There is no logo or picture of a poster, and the fronts themselves carry no lettering: names are a layer of their own. Where no photograph shows a front it is filled in by rule, and its entry says so. Classic keeps its own buildings.
- **Names on fronts.** Local shops, places to eat and theaters carry their names in the simulator's own lettering: a serif or a sans, chosen from the front's age and trim, never from the real sign. `tools/signs.json` says which places, each with what showed it open, and downtown on which front and unit; chains, services, campus, ground kept plain and whatever the map list leaves out get none. A check date in the map counts only from `mapSince` in that file, about eighteen months back. `npm run signs` takes the names from the map and measures each board on the buildings as the look draws them: on a front's own board or band, over the stone above a tall door where a front has one, else on a slim board in the trim's colour. Where the wall under the windows has room over a band, the board is made deeper than the band for capitals of 0.35 m or more. It goes elsewhere over the door on the wall one arrives at, only where the building is surely the place's. A place with no flat, clear room gets no name. Choosing a place with a board arrives before the board, facing it: a few metres out, closer on a narrow pavement, or across the street. The result is `src/realistic/signs-data.js`; run the tool again after a re-bake or a change of a front. `src/realistic/signs.js` draws all the names on one canvas when first needed, as one mesh and one draw call, to 150 m.

The new shapes go into the same mesh as the walls, so a tile is still one draw call for its buildings. A tile is built once the data of the eight tiles round it has arrived, so that a door knows the roads, neighbours and ground across a tile edge; only the tiles near the player are fetched and kept. If the data near the start or the pictures cannot be loaded, the Classic look is shown with a note. The shadows count against the draw call and triangle budgets in the frames that draw them. Smooth quality leaves out the depth of the windows, the rooms, curtains, porch rails, eave undersides and cornice blocks; its shadows are coarser and reach less far, its trees change to plainer shapes sooner and have no smoothed leaf edges, and its clouds are simpler.

## People

People walk the mapped walks in both styles. They are nobody in particular: no names, no likeness, no words or marks on anything.

- **Figures** are built and posed in code, with a height, a build, skin, hair or a hat or hood, a top, trousers, shoes and sometimes a backpack of their own. Feet do not slide: the walk goes by the distance covered.
- **Detail** falls with the distance from the camera: a near figure to 15 m, a middle one to 40 m, a far one beyond. Over 2 m at each change both are drawn, each in its own share of the pixels, and a person appears and leaves the same way. Only as many as the quality profile allows are drawn near or middle; the rest take the next level. Nobody is drawn within 0.6 m of the camera.
- **Classic** draws the middle and far figures only, in its two-tone light and haze. **Realistic** draws all three under its light, so they darken in the shade of buildings and trees, with a soft spot under each, longer away from the sun. They cast nothing into the sun's shadows.
- **Cost.** At most 4 draw calls (Classic 2) and 30,000 triangles.
- **Where and how many.** Only on the mapped paths and sidewalks and across their crossings, within 120 m of the player: up to 48 in Detailed quality and 20 in Smooth between classes and 60 and 25 during a change, fewer where there is little to walk on. They appear and leave far off, out of view, behind a wall or at a door.
- **Giving way.** They keep right and pass each other and the player. At a crossing with lights they wait for the walk light; at any other they wait at the kerb until no car is coming. They step aside for a car, and are solid to a walker, though a wall wins.
- **Class change.** Every 8 to 10 minutes of play, for 2 minutes, those out near you and more who come out of hall doors walk between the doors of two or three halls, the nearest of those you look towards. No clock or class time is shown or kept.
- **In the game.** They stand still while the map is open and during a jump, and are there on arrival. `?people=0` in the address leaves them out and asks for no walk graph; without the graph file the game goes on without people.

## Traffic

Cars drive the public streets in both styles (`src/shared/traffic.js`, run by `src/traffic.js`).

- **Where and how many.** Only near the player: at most 25 within 250 m in Detailed quality, 10 within 180 m in Smooth, the town bus not counted, the number following the kinds of road there, so a main street has many and a street of houses a few. None uses a car park or a driveway. While you play, new ones appear far off or out of view and never near you; on arrival and after a jump the streets are filled at once, none within 30 m. All come and go dot by dot.
- **Driving.** On the right, in the lane for the way they will turn, at about the speed limit, slower for curves. They take turns at crossings by the stops and give ways of the map. At lights a car goes on green, or on its arrow to turn left; at yellow it stops if it still can gently. There is no right turn on red, and a left turn on green yields.
- **The bus.** A town bus with no company's name, colours or route goes round one loop of about 5.5 km (`tools/bus.json`): among them Drillfield Drive, Stanger Street, Prices Fork Road, Main Street and a block downtown. Two run half a loop apart in Detailed quality, one in Smooth. It stands 15 s at each of its five stops, swings wide at corners so that its body stays on the road, and goes by the lights as the cars do. It cannot be boarded.
- **Giving way.** A car stops short of anyone in its way, on foot or in a car, and of walkers on a crossing, and stops for a walker who has waited at a kerb, for 10 s at most and never so as to stand in a crossing of roads. It sounds no horn and does not go round: it waits. None touches anyone.
- **In the game.** They are solid to a walker and to your car, stand still while the map is open and during a jump, and are on the streets on arrival. `?traffic=0` in the address leaves them out, with the lights and signs, and asks for no file; without `traffic.json` or the road graph the game goes on without them.
- **Cost.** At most 2 draw calls and 70,000 triangles.

## The area covered

The detailed map is the Town of Blacksburg and 300 m past its limits, cut into square tiles of 256 m: 1,078 of them, with about 11,200 buildings. About 10,700 of the buildings have a shaped roof, nearly all from the laser scan and the rest by rule. The boundary is OpenStreetMap relation 206542. The tiles lie in a rectangle that runs, in metres from the origin (the centre of the Drillfield), from 5,632 m west to 4,352 m east, and from 5,888 m north to 5,376 m south. The player can walk anywhere in that rectangle; past it a note says that this is the edge of the map. Terrain comes from public elevation data, and buildings, paths and land cover come from OpenStreetMap, all prepared ahead of time by scripts in `tools/` and served as static files.

### Far land

A wider rectangle, 2 km more on each side, holds only coarse land: heights every 16 m, painted with woods and water. A tile inside the walkable rectangle but farther than 300 m from the town is that plain ground too: it has no files, and nothing is asked for. Where a detailed tile meets plain ground, its edge is brought onto the straight line between the 16 m points, so the two meet.

The main roads, motorway to tertiary, are drawn on the distant land as flat ribbons inside the same block meshes, so they cost no extra draw call. Their widths and the height of their bridges come from the road graph.

Every tile that is not shown in detail is drawn from this coarse grid. Near the player it uses every point, so the ground walked on is the ground drawn. Further off, a tile with files uses every second point and a plain one every fourth, and fewer still where the ground is of one kind and its height would nowhere be off by as much as a pixel. A tile has a skirt on a side only where what lies beside it is drawn differently. The tiles are merged into blocks of 8 x 8, one draw call each, and the blocks are built a few tiles a frame, the nearest first.

The haze that lies near the ground follows the ground: while the ground under the player is within 30 m of the origin's level it lies at that level, and beyond that it moves up or down with them, over about two seconds, so that hills do not stand clear of it and hollows do not fill.

The player starts at the origin, facing Burruss Hall.

### What is not exact

The map is made from public data and rules, not surveyed. Where the laser scan cannot make out a roof, a plain one is chosen by rule. A building finished after the scan was flown has a height from the map, the town's list or a rule, and a flat or rule-made roof. Plain land beyond the detailed tiles has no roads, buildings or standing trees. The hills on the horizon of the Realistic look are invented.

Road and lane widths, kerbs, markings and bridge heights are estimates from the map's tags and rules, the ground beside a road is reshaped to meet it, and some road edges and junctions have small gaps or steps.

Trees are the ones on the map, moved or left out where they would stand on a road or block a walk, and left out where photographs show that none stands (`tools/overrides.json`); those the January 2018 laser scan shows, with their measured heights; and more scattered through the mapped woods: at most 1,200 in a tile on campus and 400 elsewhere. Where a mapped and a scanned tree are within 5 m, only the mapped one is kept; within 3 m it takes the scanned height. The scan was read mainly round buildings and on campus, so trees elsewhere are often missing, and crown widths are not taken from it.

### Buildings

Each building stands on the outline OpenStreetMap gives it. Its height and the shape of its roof come from a public-domain laser scan flown by the U.S. Geological Survey in January 2018: gables and hips on houses and older halls, stepped flat roofs with parapets on the big buildings. A building finished after January 2018, or one the scan cannot make sense of, takes the height the map gives, or else the one in the Town of Blacksburg's building list, or else one worked out from its floors, kind and size, and has a flat roof. Small houses, garages and churches that the scan cannot show, new houses among them, get a plain pitched roof instead. Walls have windows in rows fitted to the height of the facade, and a cornice along the eaves.

### Landmarks

Most buildings are generated from their outlines. A few are built by hand:

- **Burruss Hall**
- **The War Memorial and the Pylons**, treated as one landmark
- **Lane Stadium**: the crowned field with its lines and goalposts, the four stands, the press box with its four stone towers, the light racks and the board. The four corners between the stands are open and are the ways in; the stands cannot be climbed
- **Torgersen Bridge**: the flat arch over Alumni Mall with its row of windows, which can be walked under, and the two stone pavilions and the piers, which are solid
- **Newman Library**: the curved addition with its window bands and the walk under its columns, the older wings and the wooden doors
- **Squires Student Center**: brick and ribbon windows, the south-east entrance with its columns, gable and steps, the south-west box with its canopy and the atrium's glass roofs

The last four are drawn from public map data, the laser scan and the look of photographs. Known: outlines, heights and the main forms. Invented or estimated: every colour; the stadium's row and step pitch, which of its corners are open, the light racks and the detail of its west entrance; the bridge's north-east face, which repeats the south-west one; the library's window layout on the old wings, north faces and courtyard, the depth of its colonnade and which face carries the doors; on Squires the north faces and their doors, the canopy, the seat wall, the atrium's ridges, the gable's size and the steps. None of them carries lettering, a sign, a flag or a logo.

## Roads

Streets are built during the bake from the map's ways and stored in the tiles, so both styles show the same shapes. They have lanes, junctions, painted lines, crosswalks, stop bars and arrows, bridges with parapets and piers, and sidewalks behind a kerb 15 cm high that drops at crossings. Where the map gives no width or number of lanes, they follow from the kind of road. `tools/roads.json` holds the few corrections, each with its source.

The ground is reshaped to meet the roads, except right round Burruss Hall and the War Memorial. Where a road ends higher than the car park it leads into, a short slope of asphalt joins them. Roads, sidewalks and bridges can be walked on. The start, and a place chosen on the map, put the player off the carriageway and clear of kerbs where there is room.

The bake also writes a graph of the road network (`roads.graph.json`). The game loads it at start for the width of distant roads and the height of their bridges; if it cannot be had, the game starts without the far roads.

## Driving

There are two cars of the player's own: the pickup on Drillfield Drive, behind the start, and the small car on College Avenue. A walker beside one presses E to get in. In a car, E gets out (a rolling car is braked to a stop first), R puts the car back on the road, Space is the handbrake and V changes between the view from behind and the view from the driver's seat.

A car is slower off the road. It is stopped by buildings and walls, water, banks too steep to climb (a short steep bank down to a road or car park is driven down), tree trunks, parked cars, the other car, the edge of the map and ground kept for walking, such as the Drillfield lawn. It cannot enter the stadium. A road that runs into kept ground stays open, but no car is set down there. One stretch of Drillfield Drive passes in front of Burruss Hall and stays open to cars. Nothing is damaged. Tree trunks and cars are solid to a walker too.

The edge of kept ground beside a street is a smooth rail. A car that comes against it at a shallow or medium slant loses the part of its speed that points into it and is turned gently along it, so that it rolls on, and the corner of a lay-by leads it round. While it glides, a wheel held into the edge does not turn the car: the nose follows the way the car goes. Nothing is said while a car only glides. A car that heads straight or nearly straight at such ground is braked softly and stopped, and told why. No part of a car ever goes over it off the carriageway: a front wheel is drawn turned no further than keeps its tyre clear.

The car and the view are drawn between the last two substeps of the movement, so they move in every frame whatever the screen's rate. In the Realistic look no leaves or branches are drawn between the camera and a car seen from behind. On a short touch screen the driver's view is aimed 4 degrees higher, so the inside mirror clears the buttons.

No car runs into anyone. It brakes gently to a stand short of a person in its way, forward, backing or turning, and makes no move that would bring anyone's middle within 0.45 m of the car; nothing is said of it, and it goes on once they are out of the way. For this a car counts as a little larger than its body, so as to take in its front wheels when turned and its lean on a kerb or a ramp; on a bank that leans it more than about 11 degrees its roof or wheels can come closer. Getting out, R and choosing a place never put the driver or a car on a person or within 1 m of one.

Your car is pushed off a moving car softly, as off the other car of your own, and the moving car is not pushed. Getting out and R also pass over any place where a moving car is or will be in the next two seconds.

Choosing a place while driving puts the player there on foot and leaves the car within 150 m, out of the traffic lanes: in a parking lane or a car park near the arrival, else beside a road. If there is no such place, the car stays where it was. If the cars cannot be made, the page still starts and is walked.

### Parked cars

Parked cars stand along streets that are widened for parking and in car parks. They are solid and cannot be entered. There are four shapes in six colours, five draw calls in all. At most 300 are drawn in Detailed quality and 150 in Smooth, with at most 120 and 60 to a tile.

## Lights, signs and stops

A signal crossing has a mast arm on each approach: a pole at the far right corner and an arm back over the lanes, with a head a lane and at least two, red on top, the bottom 4.6 m over the road, on a dark backplate with a yellow edge behind, where each lamp has a round cover. A lane that only turns left has a fourth lamp, a green arrow, where its group has a protected left. A hand and a walking figure on the pole speak to walkers. A stop sign (an octagon 0.75 m across) or a give way sign (a triangle 0.9 m a side) stands where the map has one or a small road meets a bigger one, 1 m before the line, right of the road, its bottom 2.1 m up. A bus stop is a plain post with the picture of a bus on its plate. The only lettering is STOP and YIELD, built of strokes. Two signal crossings that one road of 40 m or less joins go by one clock, and the light of an arm too short to wait on does not hold a car that comes to it through the lit crossing before.

A post never stands on a carriageway, on ground kept plain, in a building or a trunk, or where it would leave a walk too narrow to pass; where there is no such place, there is none. They come and go with the tiles, are drawn within 200 m, at most 10,000 triangles, in two draw calls. The lamps are computed from the time alone. The mast poles stop you and your car where there is room round them; the people walking are not told of them.

## Street lamps

Stretches of both pavements of College Avenue, Main Street and South Main Street downtown, the walk up the hill and the service street by it have lamps, the same in both looks: a black tapered post on a stepped foot, a pale frosted acorn globe under a ribbed cap and a small finial, 4 m in all. It is always day, so no lamp glows. Where each stands is a list in `src/shared/lamp-posts.js`, placed by rule from how the streets look in photographs, not surveyed. A lamp stops you and your car as a trunk does, and the people walking keep off it. It stands behind the kerb, never on a carriageway, on ground kept plain or for walking, before the doors of the described shop fronts or where it would leave a walk too narrow to pass. They come and go with the tiles, are whole to 40 m, simple from there to 250 m and not drawn beyond, at most 10,000 triangles in two draw calls, and in the Realistic look one more for their shadows.

## The map

A round minimap at the top left is 300 m across, with the player in the middle, turned so that the way they look is up. It copies from a picture of the 1,024 m square round the player, which is painted again once they are 300 m from its middle.

The map screen has two views, north up, and one button that changes between them:

- **Campus and downtown**, with a pin for every place inside it. It opens on this view when the player is inside it.
- **Town**, the whole walkable area, painted when it is first shown. One "Campus" pin stands for everything the first view shows.

A dot on the minimap marks each of the player's two cars that the player is not sitting in, and "My pickup" on the map screen goes to the pickup.

Choosing a place, by its pin or its name, takes the player to it. A place outside the walkable rectangle is left out. The list has four headings, the last two for places to eat and for shops:

- **Campus:** Drillfield, Burruss Hall, The Pylons and War Memorial Chapel, Newman Library, Torgersen Hall, Squires Student Center, Lane Stadium, Cassell Coliseum, Duck Pond
- **Town:** College Avenue and Main Street, Market Square Park, Blacksburg Library, Smithfield Plantation, Municipal Park and Aquatic Center, Hethwood, Corporate Research Center
- **Food:** one button for each area (campus, downtown, north, south, west and other) with its count. All are closed when the map opens, and one is open at a time: its names in order, with several in one building under one row, and a picture of the area with a dot for each, and its name where there is room. Choosing one stands the player outside its door, or its nearest street wall, facing it. Breweries are among them.
- **Shops and theaters:** local shops, cinemas, theaters, museums, galleries and arcades, listed, pictured and chosen as the places to eat are; one area of either list is open at a time. The kinds come from a table of map tags in `tools/lib/food.mjs`, and what the table does not name is not listed. Left out: chains (a brand tag in the map, or `chain` in `tools/food-overrides.json`), places that have closed, places no source shows open of late (`unseen`; `seen` records the source of each shop that is listed), and what the map screen lists already.

A line under the lists says the date of the map data. Both are in `public/data/food.json` (`spots` and `shops`), made by `tools/food.mjs` (`npm run food`, also after the map is baked again); the game works without it.

The **Satellite** button shows an aerial photo in place of the drawn map, on every view and on the pictures of the two lists, until it is pressed again. The pins, the arrow and the names stay on it. Nothing of it is downloaded before the first press: a view inside the campus square takes `campus.webp` (1 m per pixel), a wider one the whole town's `town.webp`, or `town-small.webp` on a phone. While it is shown, its credit stands under the picture.

The files in `public/data/photo/` come from USDA NAIP, Virginia 2023 (see `CREDITS.md`), and are made by `tools/photo.py`, which needs Python with NumPy and Pillow: it downloads the photo to `tools/cache/photo/` and writes the three pictures. What it paints over is listed in `tools/photo.json`: ground kept plain (the areas of that name in `world.config.json`), and lettering on playing fields, signs, a slope and a runway.

## Budgets

| Item | Budget |
|---|---|
| First load, everything except tiles plus the tiles around the start | under 15 MB |
| One tile of map data | under 250 KB |
| Draw calls at the start view, Detailed | 250 or fewer |
| Triangles at the start view, Detailed | 1.2 million or fewer |
| Downtown street fronts, Realistic | 30,000 triangles in all (18,000 in Smooth quality), 900 for one (1,600 for the theatre), no draw call of their own |
| One hand-built landmark | 20,000 triangles and 3 draw calls or fewer |
| Burruss Hall in the Realistic look | 40,000 triangles (20,000 in Smooth quality), one draw call |
| War Memorial in the Realistic look | 16,000 triangles (12,000 in Smooth quality), one draw call |
| Lane Stadium | 20,000 triangles in Classic and Smooth, 40,000 in the Realistic look's Detailed, one draw call |
| Torgersen Bridge, Newman Library | 10,000 triangles each in Classic and Smooth, 16,000 in the Realistic look's Detailed, one draw call |
| Squires Student Center | 8,000 triangles in Classic and Smooth, 12,000 in the Realistic look's Detailed, one draw call |
| Draw calls in any frame, driving included, shadow redraw and all | 250 or fewer |
| Triangles in any frame, driving included, shadow redraw and all | 1.2 million or fewer |
| Frame time at the start view on a mid-range laptop | 12 ms or less |
| Phones | playable on a recent phone |

The most seen in any frame of one drive along Main Street from near (640, -300) to near (420, -600), in a 1280 x 720 window (each column's own most, so not all from one frame):

| Look and quality | Draw calls with the shadow redraw | Triangles with the shadow redraw | Parked cars drawn |
|---|---|---|---|
| Classic, Detailed | 120 | 856,868 | 300 |
| Classic, Smooth | 84 | 559,809 | 150 |
| Realistic, Detailed | 109 | 993,119 | 300 |
| Realistic, Smooth | 85 | 602,486 | 150 |

## Controls

The player is seen from behind (third person) or through their eyes (first person).

### Keyboard and mouse

| Input | Action |
|---|---|
| Click, or Enter | Start |
| W A S D or arrow keys | Walk |
| Shift | Run |
| Mouse | Look around (the pointer is captured; if the browser refuses, drag to look instead) |
| V, or the view button | Switch between third and first person |
| M | Open or close the map |
| E | Get into a car beside you, or out of it |
| In a car: W, S, A, D or the arrow keys | Drive, brake and reverse, steer |
| In a car: Space | Handbrake |
| In a car: R | Back to the road |
| Map button | Open the map |
| Click a pin or a place's name on the map | Go there |
| Close button, or Escape | Close the map or the credits panel |

### Touch

| Input | Action |
|---|---|
| Tap | Start |
| Thumb on the left of the screen | A stick appears under it: push to walk, push further to run |
| Drag anywhere else | Look around |
| View button | Switch between third and first person |
| Enter button, by a car | Get in |
| In a car: thumb on the left | Steer |
| In a car: Gas, Brake, Hand brake | Drive; brake and then reverse; handbrake |
| In a car: Exit, Camera, Reset | Get out, change the view, go back to the road |
| Map button | Open the map |
| Tap a pin or a place's name on the map | Go there |
| Close button | Close the map or the credits panel |

### Game controller

Standard layout. The map stays with the keyboard, mouse and touch.

| Input | Action |
|---|---|
| Left stick | Walk; in a car, steer |
| Right stick | Look around |
| RT | Gas |
| LT | Brake, then reverse |
| A | Handbrake |
| Y | Get in or out of a car |
| Back | Back to the road |
| X | Change the view |

## Rules

- "© OpenStreetMap contributors" is visible on screen at all times.
- No official Virginia Tech logos, wordmarks or mascot art. The character and interface use original art in maroon and orange.
- The start screen says the project is unofficial.
- Links to the site's own files are relative, so it works from a sub-path such as GitHub Pages.
