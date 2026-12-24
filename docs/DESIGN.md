# Design

An unofficial, walkable 3D version of Blacksburg, Virginia that runs in a web browser on a laptop or a phone. It is built from real map and elevation data, so the ground, the roads and the buildings are where they are in town.

This document describes how it should look, what it covers, how fast it should run, and how it is controlled.

## Styles and quality

Two independent choices decide which version a person runs. Both are read once at start.

- **Style** is the art direction: `classic` (the first choice) or `realistic`, picked on the start screen, which reloads the page. It is a single module in `src/styles/` holding a palette, the light, the fog and a few facade switches. No other code in `src/` contains a colour; it asks the active style for a colour by role (`wall`, `roof`, `grass`, `accent` and so on). A new style is therefore a new file, added to the list in `src/styles/index.js`, with no change to the world or the character. The page's own buttons and panels are styled in `index.html`.
- **Quality** is `auto`, `smooth` or `detailed`. `auto` picks a profile from the device: `smooth` favours frame rate, `detailed` favours richness. It can be picked on the start screen, which reloads the page.

Both can be set in the address with `?style=classic&quality=smooth`. A valid address value wins, then the last stored choice, then the first style and `auto`.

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
| `accent` | `#861F41` | Maroon: character and interface |
| `accent2` | `#E5751F` | Orange: character and interface |
| `skin` | `#b39791` | The figure's skin |
| `cloth` | `#5f666e` | The figure's trousers |
| `shoe` | `#6e5a46` | The figure's shoes |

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

## The Realistic style

A second style, with a look and a light of its own: the generated buildings look like real ones under an afternoon sun that casts shadows, with textured ground, leafy trees and a clouded sky. It draws the same map data as Classic, and the hand-built landmarks are made of real materials, with more shape. Classic stays the first choice.

- **Light and shadows.** One sun, the light of the sky and the ground, a haze with distance and one tone curve, the same for everything in the look (`src/realistic/light.js`); there is no pass over the finished picture. The sun casts shadows round the player, which fade out with distance and are drawn again only when the player has moved a few metres or a tile has come or gone. The figure casts none and has a soft patch under its feet instead.
- **Ground.** Grass, woodland floor, sports fields, car parks, paving, water, roads and walks, with patches and stripes in the lawn and a soft shade along walls and under trees. A small map of each tile is worked out from the map data while the game runs, in a Worker (on the page, a tile a frame, if the Worker cannot be had), and keeps edges sharp up close. The pictures are in `public/materials/ground.webp`. Ground kept plain is plain lawn.
- **Trees** stand where Classic puts them, with a trunk, limbs and leaves, in three levels of detail by distance. The leaf and bark pictures are in `public/materials/leaves.webp`.
- **Sky and hills.** A dome with clouds and the sun. The wooded hills on the horizon are invented scenery round the area covered, until the town is mapped.
- **Materials.** Walls and roofs are Hokie Stone, brick, siding, plaster, concrete, sheet metal, shingle, slate or gravel, each tinted with a colour from the style. The pictures are in one sheet, `public/materials/walls.webp`, made by `tools/materials/make.py`. The stone is our own generated pattern, and the other sources are CC0 (see `CREDITS.md`).
- **Windows** are drawn by the shader, in the rows Classic uses: house, hall, modern, shop and tall windows, with frames, a depth that shifts as you move, rooms, blinds or curtains behind the glass and the sky mirrored on it. A parking deck has open floors.
- **Shapes** are added by rule: a door on the wall that faces the street where the ground allows (with steps up to it where the floor is higher; a shop or hall whose floor is more than a metre up has its door on another street wall that is level with it, or at ground level), porches or hoods on houses, eaves on pitched roofs, copings and bracket cornices along parapets, and chimneys. A window the door would cut is left out, and a porch is built only where it stays clear of the windows and the eaves. The shapes are not solid, and nothing new is built on ground kept plain.
- **The hand-built landmarks** are the same models as in Classic, which name what each surface is (stone, limestone, slate, wood and so on). Here each takes a picture from the same sheet, a colour from the style and a finish from the shader: blocks and joints, small panes that mirror the sky, wood grain, metal and polished stone. They add shape where a photo shows it, such as window surrounds, the entrance and the tower's carving on Burruss Hall, and the copings and steps of the War Memorial, which has no lettering or emblem. The walls, the walkable surfaces and the arrivals are Classic's. The stone's rough face is the same on the landmarks and on the generated stone halls.
- **Choice by rule.** What a building is made of follows from its kind, size, roof and whether it is on campus, and from a hash of its id, so it is the same on every visit. None of it is surveyed: a real building may well be of another material or colour.

The new shapes go into the same mesh as the walls, so a tile is still one draw call for its buildings. This look reads every tile's data before the first one is built, so that a door knows the roads, neighbours and ground across a tile edge. If that or the pictures cannot be loaded, the Classic look is shown with a note. The shadows count against the draw call and triangle budgets in the frames that draw them. Smooth quality leaves out the depth of the windows, the rooms, curtains, porch rails, eave undersides and cornice blocks; its shadows are coarser and reach less far, its trees change to plainer shapes sooner and have no smoothed leaf edges, and its clouds are simpler.

## The area covered

The map covers a 2 km by 2 km square of campus around the Drillfield. In metres from the origin (the centre of the Drillfield), it runs from 1024 m west to 1024 m east, and from 768 m north to 1280 m south. Terrain comes from public elevation data, and buildings, paths and land cover come from OpenStreetMap, all prepared ahead of time by scripts in `tools/` and served as static files.

The player starts at the origin, facing Burruss Hall.

### Buildings

Each building stands on the outline OpenStreetMap gives it. Its height and the shape of its roof come from a public-domain laser scan flown by the U.S. Geological Survey in January 2018: gables and hips on houses and older halls, stepped flat roofs with parapets on the big buildings. A building finished after January 2018, or one the scan cannot make sense of, keeps the height on the map and has a flat roof. Small houses, garages and churches that the scan cannot show get a plain pitched roof. Walls have windows in rows fitted to the height of the facade, and a cornice along the eaves.

### Landmarks

Most buildings are generated from their outlines. A few are built by hand:

- **Burruss Hall**
- **The War Memorial and the Pylons**, treated as one landmark

## The map

A round minimap at the top left is 300 m across, with the player in the middle, turned so that the way they look is up. The map screen shows the whole area with north up. Choosing a place there, by its pin or its name, takes the player to it. It lists nine places:

1. Drillfield
2. Burruss Hall
3. The Pylons and War Memorial Chapel
4. Newman Library
5. Torgersen Hall
6. Squires Student Center
7. Lane Stadium
8. Cassell Coliseum
9. Duck Pond

## Budgets

| Item | Budget |
|---|---|
| First load, everything except tiles plus the tiles around the start | under 15 MB |
| One tile of map data | under 250 KB |
| Draw calls at the start view, Detailed | 250 or fewer |
| Triangles at the start view, Detailed | 1.2 million or fewer |
| One hand-built landmark | 20,000 triangles and 3 draw calls or fewer |
| Burruss Hall in the Realistic look | 40,000 triangles (20,000 in Smooth quality), one draw call |
| War Memorial in the Realistic look | 16,000 triangles (12,000 in Smooth quality), one draw call |
| Frame time at the start view on a mid-range laptop | 12 ms or less |
| Phones | playable on a recent phone |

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
| Map button | Open the map |
| Tap a pin or a place's name on the map | Go there |
| Close button | Close the map or the credits panel |

## Rules

- "© OpenStreetMap contributors" is visible on screen at all times.
- No official Virginia Tech logos, wordmarks or mascot art. The character and interface use original art in maroon and orange.
- The start screen says the project is unofficial.
- Links to the site's own files are relative, so it works from a sub-path such as GitHub Pages.
