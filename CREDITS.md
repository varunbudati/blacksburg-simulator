# Credits

## Map data

Map data comes from OpenStreetMap contributors, © OpenStreetMap contributors, and is available under the Open Database Licence (ODbL): https://www.openstreetmap.org/copyright

## Elevation data

The terrain is baked from the U.S. Geological Survey 3D Elevation Program (3DEP) 1 m lidar elevation data, which is in the U.S. public domain.

Elevation data courtesy of the U.S. Geological Survey, 3D Elevation Program (3DEP). https://www.usgs.gov/3d-elevation-program

## Roof heights and shapes

The roofs are fitted to the U.S. Geological Survey's public laser scan of the area, which is in the U.S. public domain.

USGS 3DEP lidar point cloud VA_South_Central_B1_2017, flown in January 2018, courtesy of the U.S. Geological Survey.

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
