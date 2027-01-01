# Credits

Files named here under `tools/`, `src/` and `tests/` belong to the game's source, which is not published in this repository. What is named under `public/` lies at the top of this repository, `public/data/` in `data/` and so on.

## Map data

Map data comes from OpenStreetMap contributors, © OpenStreetMap contributors, and is available under the Open Database Licence (ODbL): https://www.openstreetmap.org/copyright

The baked files in `public/data/` are derived from it, and so are `tools/roofs.json` (roofs on the map's outlines and ids), `tools/trees.json` (trees found outside the map's outlines and woods), `tools/town-heights.json` (keyed by the map's ids), `tools/since.json` (the map ids in it), `tools/boundary.json`, `tools/roads.json` (keyed by the map's ids), `tools/homes.json` (apartments and student housing by the map's ids), `tools/bus.json` (the town bus's streets by name and its stops by the map's ids), in `public/materials/` `street-things.json`, `far-trees.bin`, `far-houses.bin` and `open-land.bin`, in `src/realistic/` `pavement-data.js`, `street-ages.js`, `street-names-data.js` and `water-levels.js`, and in `src/shared/` `lamp-posts.js` and `bus-swing.js`, `src/realistic/fronts-data/` (map ids and wall corners from the map's outlines), the outlines in `world.config.json` and the test pieces in `tests/fixtures/` (roads/, car-starts.json and drillfield-lawn.json) and `tests/unit/records/` (cuts of the map; their ground heights and roofs are from USGS 3DEP): all are also available under the ODbL.

The published map files in `data/` and `materials/` and the tables in the game's script are the database as the game uses it. The lists named above under `tools/`, `src/` and `tests/`, and `world.config.json`, are in the private source; anyone who wants one can ask by opening an issue in the public repository (https://github.com/varunbudati/blacksburg-simulator/issues).

## Places to eat and shops

The places to eat and the shops and theaters on the map screen, their names, kinds and positions, are from OpenStreetMap, © OpenStreetMap contributors, under the Open Database Licence. `tools/food.mjs` makes `public/data/food.json` from them, which records the date of the map data and is also available under the ODbL. Places reported closed are left out, and from the shops also chains and places with no recent sign of being open; `tools/food-overrides.json` names each with its source. It also adds the few that the map does not have yet, each with its source, at the middle of their building on the map.

## Names on the map

The names of streets, campus buildings, parks and ponds that the map screen writes, and its main roads, are from OpenStreetMap, © OpenStreetMap contributors, under the Open Database Licence. `tools/map-names.mjs` makes `public/data/map-names.json` from them, which records the date of the map data and is also available under the ODbL.

## Apartments and student housing

The list on the map screen is kept by hand in `tools/homes.json`, which gives for each place where its name comes from and the date. Most names are from the Town of Blacksburg's public Apartment Complexes layer, and were matched to buildings with its Building and Address layers, all released under CC0 1.0: https://tobmaps.blacksburg.gov/server/rest/services/base_layers/Apartment_Complexes/MapServer and https://tobmaps.blacksburg.gov/server/rest/services/base_layers/OpenGovLayers/MapServer (layers 0 and 4). Others are facts from Virginia Tech's housing, news and Fraternity and Sorority Life pages, rental and management listings, local news and OpenStreetMap. The buildings are named by their OpenStreetMap ids, © OpenStreetMap contributors, so `tools/homes.json` is also available under the ODbL, as `public/data/food.json` is, which `tools/homes.mjs` puts the list into.

## Names on shop fronts

The names on the shop fronts are from OpenStreetMap, © OpenStreetMap contributors, under the Open Database Licence. `tools/signs.mjs` makes `src/realistic/signs-data.js` from them and from `tools/signs.json`, the hand-made list of places; both are also available under the ODbL. The lettering is drawn by the simulator with the fonts of your own computer.

## Town boundary

The boundary that decides which tiles are detailed is OpenStreetMap relation 206542, © OpenStreetMap contributors, under the Open Database Licence. It is kept in `tools/boundary.json`.

## Building heights and new buildings

Building heights: Town of Blacksburg (CC0)

Where a building has no roof from the laser scan and the map gives no height for it, its height comes from the Town of Blacksburg's public Building layer, released under CC0 1.0. Only the height, the date of the certificate of occupancy and the outline, for matching, are read. What is used is kept in `tools/town-heights.json`.

Finished buildings that the map does not draw yet take their outline and height from the same layer, also CC0 1.0. They are listed in `tools/since.json`, each with its source and date, beside the map's ids of what is no longer there. https://tobmaps.blacksburg.gov/server/rest/services/base_layers/OpenGovLayers/MapServer/4

The town states the licence in the information of the same data's Address_Road_Building service: https://tobmaps.blacksburg.gov/server/rest/services/base_layers/Address_Road_Building/MapServer/info/iteminfo

## Elevation data

The terrain is baked from the U.S. Geological Survey 3D Elevation Program (3DEP) elevation data, sampled every 2 m in the detailed area and every 16 m beyond it, which is in the U.S. public domain.

Elevation data courtesy of the U.S. Geological Survey, 3D Elevation Program (3DEP). https://www.usgs.gov/3d-elevation-program

The land from there to the horizon in the Realistic look (`public/materials/hills.bin`, made by `tools/hills/make.py`) has its heights from the same data, every 40 m; its woods and fields are told apart in the Survey's "USGS Imagery Only" map, also in the U.S. public domain.

## Aerial photo

The satellite view of the map screen (`public/data/photo/`) is an aerial photo from the U.S. Department of Agriculture's National Agriculture Imagery Program (NAIP), Virginia 2023, taken at 0.6 m, which is in the U.S. public domain. `tools/photo.py` fetches it from the U.S. Geological Survey's image service and scales it down.

From the same photo `tools/land.py` makes the open land round the town in the Realistic look: the colours of its fields (`public/materials/open-land.webp`), and where its trees and fences stand (`public/materials/open-land.bin`).

USDA NAIP 2023, via USGS. Map services and data available from U.S. Geological Survey, National Geospatial Program. https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer

The photo is not as it was taken: colours are evened a little, and in places it is painted over with grass or roof from beside them, for ground kept plain and to take out lettering. The places are listed in `tools/photo.json`.

## Roof heights and shapes, and trees

The roofs are fitted to the U.S. Geological Survey's public laser scan of the area, which is in the U.S. public domain, and the trees of `tools/trees.json` are found in it.

USGS 3DEP lidar point cloud VA_South_Central_B1_2017, flown in January 2018, courtesy of the U.S. Geological Survey.

## The hand-built places

The places modelled by hand are our own shapes, made from the map data, the elevation data and the laser scan above. For their form, photographs on Wikimedia Commons and other public pictures were looked at. No photograph, texture or drawing from them is included here.

## Downtown street fronts

The fronts along College Avenue and Main Street are our own shapes, on the map's outlines. For their form, openly licensed photographs, the 1991 National Register of Historic Places nomination of the downtown district and other public records were looked at. No photograph, texture or drawing from them is included here.

## Building materials

The Realistic look's wall and roof pictures (`public/materials/walls.webp`, and `relief.webp` for the shape of their surfaces) are made by `tools/materials/make.py`. The photographs behind them are released under CC0 1.0 (public domain):

- ambientCG, https://ambientcg.com: [WoodSiding009](https://ambientcg.com/view?id=WoodSiding009), [PaintedPlaster017](https://ambientcg.com/view?id=PaintedPlaster017), [Concrete034](https://ambientcg.com/view?id=Concrete034), [Gravel040](https://ambientcg.com/view?id=Gravel040), [Gravel022](https://ambientcg.com/view?id=Gravel022) and [Rock050](https://ambientcg.com/view?id=Rock050). CC0 1.0.
- Poly Haven, https://polyhaven.com: [rough_block_wall](https://polyhaven.com/a/rough_block_wall), [red_brick](https://polyhaven.com/a/red_brick), [brick_wall_10](https://polyhaven.com/a/brick_wall_10) and [grey_roof_tiles_02](https://polyhaven.com/a/grey_roof_tiles_02). CC0 1.0.

The Hokie Stone is laid by our own code (`src/realistic/ashlar.js`): the sizes, the colours and the order of its blocks are ours, and only the split faces of the blocks are cut out of a photograph (rough_block_wall, by `tools/materials/hokie.py`). The shrubs, the rooms behind the shop windows and what stands in them are our own drawing too.

Its ground pictures (`public/materials/ground.webp`, `ground-relief.webp` and `ground-leaves.webp`, and a sharper sheet for Ultra) are made by `tools/materials/ground.py` from these photographs, also CC0 1.0:

- ambientCG: [Grass004](https://ambientcg.com/view?id=Grass004), [Ground003](https://ambientcg.com/view?id=Ground003), [Ground037](https://ambientcg.com/view?id=Ground037), [LeafSet012](https://ambientcg.com/view?id=LeafSet012), [LeafSet027](https://ambientcg.com/view?id=LeafSet027), [LeafSet028](https://ambientcg.com/view?id=LeafSet028) and [LeafSet030](https://ambientcg.com/view?id=LeafSet030). CC0 1.0.
- Poly Haven: [leaves_forest_ground](https://polyhaven.com/a/leaves_forest_ground), [river_small_rocks](https://polyhaven.com/a/river_small_rocks), [brown_mud_02](https://polyhaven.com/a/brown_mud_02), [asphalt_02](https://polyhaven.com/a/asphalt_02) and [brushed_concrete_03](https://polyhaven.com/a/brushed_concrete_03). CC0 1.0.

The bricks, joints, cracks and painted lines on the ground, the ripples of its water, the stones, rushes, shrubs and blades of grass are our own shapes and patterns. How high each pond and stream stands (`src/realistic/water-levels.js`, made by `tools/water.mjs`) comes from the elevation data above.

Its street pictures (`public/materials/streets.webp`, `streets-relief.webp` and `streets-wear.webp`, and sharper ones for Ultra) are made by `tools/materials/streets.py` from these photographs, also CC0 1.0; the cracks are drawn by the script:

- ambientCG: [Asphalt032](https://ambientcg.com/view?id=Asphalt032), [Asphalt015](https://ambientcg.com/view?id=Asphalt015), [Concrete048](https://ambientcg.com/view?id=Concrete048) and [PavingStones118](https://ambientcg.com/view?id=PavingStones118). CC0 1.0.

The traffic lights, signs, lamps, poles, benches and the other things along its streets are our own shapes. Where the poles, hydrants, letter boxes and the like stand is a rule of ours (`tools/street-things.mjs`), not a survey.

Its skies are made by `tools/sky/make.py` from photographs, all CC0 1.0 from Poly Haven, and the strength and colour of each one's light come from the same photograph. The sky of a fair afternoon (`public/materials/sky.webp`, and a sharper one for Ultra) is [kloofendal_48d_partly_cloudy_puresky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky). The other four (`public/materials/skies/`) are [kloofendal_43d_clear_puresky](https://polyhaven.com/a/kloofendal_43d_clear_puresky) for a clear sky, [sunflowers_puresky](https://polyhaven.com/a/sunflowers_puresky) for a mostly cloudy one, [overcast_soil_puresky](https://polyhaven.com/a/overcast_soil_puresky) for an overcast one and [kloofendal_misty_morning_puresky](https://polyhaven.com/a/kloofendal_misty_morning_puresky) for mist and fog.

Its trees (`public/materials/trees.bin`) are grown by our own code, `tools/foliage/`; no model of a tree is used. The sprays of leaves on them (`foliage.webp` and `foliage-tilt.webp`, and sharper ones for Ultra) are put together by the same tools out of single leaves cut from these photographs, and the bark beside them comes from photographs too, all CC0 1.0. The needles of its pines and spruces are our own drawing.

- ambientCG, leaves: [LeafSet010](https://ambientcg.com/view?id=LeafSet010), [LeafSet014](https://ambientcg.com/view?id=LeafSet014), [LeafSet016](https://ambientcg.com/view?id=LeafSet016), [LeafSet019](https://ambientcg.com/view?id=LeafSet019), [LeafSet022](https://ambientcg.com/view?id=LeafSet022), [LeafSet024](https://ambientcg.com/view?id=LeafSet024), [LeafSet027](https://ambientcg.com/view?id=LeafSet027) and [LeafSet030](https://ambientcg.com/view?id=LeafSet030). CC0 1.0.
- Poly Haven, bark: [bark_willow_02](https://polyhaven.com/a/bark_willow_02), [bark_brown_02](https://polyhaven.com/a/bark_brown_02), [chinese_hackberry_bark](https://polyhaven.com/a/chinese_hackberry_bark), [pine_bark](https://polyhaven.com/a/pine_bark) and [chinese_cedar_bark](https://polyhaven.com/a/chinese_cedar_bark). CC0 1.0.

## Weather

The Live weather is Blacksburg's latest report from the US National Weather Service, station KBCB (Virginia Tech's airport), which is in the U.S. public domain. Where snow falls, fell or can lie, the depth on the ground is taken from the daily climate report of the service's Blacksburg office and the last three days of the station's reports, also in the public domain. The player's browser asks https://api.weather.gov for them; the Windows app asks only for the latest report. The requests are the same for everybody: they carry no name, no cookie and nothing about your game. As with any web address your browser visits, the service sees your internet address and which browser you use.

## People

The figures of the Realistic look (`public/materials/people/`, and sharper ones for Ultra) are made by `tools/people/`. Their bodies start from the MakeHuman project's base mesh, shape targets, skeleton weights and skin pictures, and their hair, eyelashes and eyebrows on the asset packs' sheets, which their authors have released under CC0 1.0 (public domain): http://www.makehumancommunity.org. Only those asset files are used, read by our own scripts, and none of the program itself. The clothes, shoes, caps and bags are our own: cut and hung on the bodies by the same scripts, and plain, with no marks. The people are made up and are meant to look like nobody.

## Cars

The cars, the pickup, the van and the bus of the Realistic look (`public/materials/cars.bin`, the files of single bodies in `public/materials/cars/`, and finer ones for Ultra) are our own, made by `tools/cars/`: plain types that follow no maker's car, with no maker's marks or lettering; their number plates carry marks that are no letters. The people who sit in them are cut from the figures above.

## Software

### three.js

The 3D engine, https://threejs.org, released under the MIT licence:

```
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

### Vite

The game is built with [Vite](https://vite.dev/), and a few lines of it in the built script load the script's pieces. It is under the MIT licence; the notice is in `public/licenses.txt`.

### Campus toolkit

`src/world/look.js`, `src/world/sky.js`, `src/debug.js` and `src/landmarks/index.js` are adapted from the Campus toolkit, which is released under the MIT licence. So are the facade shader and the parapet builder in `src/world/buildings.js`, the wall and cap builders in `src/world/batch.js`, the building-height rule in `tools/lib/classify.mjs`, the rules that simplify outlines and drop slivers in `tools/lib/world.mjs`, and the loading bar styles in `index.html`:

```
MIT License

Copyright (c) 2026 Stanford Simulator contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Trademarks

This is an unofficial fan project. It is not made by, affiliated with or endorsed by Virginia Tech. It uses no official logos or wordmarks.
