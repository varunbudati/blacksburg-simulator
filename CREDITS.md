# Credits

Files named here under `tools/`, `src/` and `tests/` belong to the game's source, which is not published in this repository. What is named under `public/` lies at the top of this repository, `public/data/` in `data/` and so on.

## Map data

Map data comes from OpenStreetMap contributors, © OpenStreetMap contributors, and is available under the Open Database Licence (ODbL): https://www.openstreetmap.org/copyright

The baked files in `public/data/` are derived from it, and so are `tools/roofs.json` (roofs on the map's outlines and ids), `tools/trees.json` (trees found outside the map's outlines and woods), `tools/town-heights.json` (keyed by the map's ids), `tools/since.json` (the map ids in it), `tools/boundary.json`, `tools/roads.json` (keyed by the map's ids), `tools/homes.json` (apartments and student housing by the map's ids), `tools/bus.json` (the town bus's streets by name and its stops by the map's ids), `src/realistic/fronts-data/` (map ids and wall corners from the map's outlines), the outlines in `world.config.json` and the test pieces in `tests/fixtures/` (roads/, car-starts.json and drillfield-lawn.json) and `tests/unit/records/` (cuts of the map; their ground heights and roofs are from USGS 3DEP): all are also available under the ODbL.

## Places to eat and shops

The places to eat and the shops and theaters on the map screen, their names, kinds and positions, are from OpenStreetMap, © OpenStreetMap contributors, under the Open Database Licence. `tools/food.mjs` makes `public/data/food.json` from them, which records the date of the map data and is also available under the ODbL. Places reported closed are left out, and from the shops also chains and places with no recent sign of being open; `tools/food-overrides.json` names each with its source. It also adds the few that the map does not have yet, each with its source, at the middle of their building on the map.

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

## Aerial photo

The satellite view of the map screen (`public/data/photo/`) is an aerial photo from the U.S. Department of Agriculture's National Agriculture Imagery Program (NAIP), Virginia 2023, taken at 0.6 m, which is in the U.S. public domain. `tools/photo.py` fetches it from the U.S. Geological Survey's image service and scales it down.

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

The Realistic look's wall and roof pictures (`public/materials/walls.webp`) are made by `tools/materials/make.py`. The photographs behind them are released under CC0 1.0 (public domain):

- ambientCG, https://ambientcg.com: [Bricks085](https://ambientcg.com/view?id=Bricks085), [WoodSiding009](https://ambientcg.com/view?id=WoodSiding009), [PaintedPlaster017](https://ambientcg.com/view?id=PaintedPlaster017), [Concrete034](https://ambientcg.com/view?id=Concrete034), [RoofingTiles003](https://ambientcg.com/view?id=RoofingTiles003) and [Gravel022](https://ambientcg.com/view?id=Gravel022). CC0 1.0.
- Poly Haven, https://polyhaven.com: [red_brick_03](https://polyhaven.com/a/red_brick_03), [box_profile_metal_sheet](https://polyhaven.com/a/box_profile_metal_sheet) and [grey_roof_tiles_02](https://polyhaven.com/a/grey_roof_tiles_02). CC0 1.0.

The Hokie Stone is our own pattern, drawn by `tools/materials/hokie.py`; no photograph is used for it.

Its ground pictures (`public/materials/ground.webp`) are made by `tools/materials/ground.py` from these photographs, also CC0 1.0; the fallen leaves on the woodland floor are drawn by the script:

- ambientCG: [Grass004](https://ambientcg.com/view?id=Grass004), [Asphalt031](https://ambientcg.com/view?id=Asphalt031) and [Concrete034](https://ambientcg.com/view?id=Concrete034). CC0 1.0.
- Poly Haven: [red_brick_floor](https://polyhaven.com/a/red_brick_floor). CC0 1.0.

The leaves of its trees (`public/materials/leaves.webp`) are our own drawing, made by `tools/materials/leaves.py`; only the bark comes from a photograph, ambientCG's [Bark014](https://ambientcg.com/view?id=Bark014), CC0 1.0.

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
