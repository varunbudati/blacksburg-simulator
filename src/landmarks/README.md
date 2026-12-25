# Landmarks

A landmark is a building made by hand. It takes the place of the generated block that has the same OpenStreetMap id.

## Adding one

1. Write `src/landmarks/<name>.js`. Its default export is an object:

   ```js
   export default {
     id: 'my-hall',              // unique
     name: 'My Hall',
     osmIds: ['w123456789'],     // "w<way id>" or "r<relation id>": the generated buildings it replaces
     build(ctx) { return mesh; },
     collision(ctx) { return rings; },   // optional
     surfaces(ctx) { return decks; },    // optional
     ceilings(ctx) { return lids; },     // optional
     spawn(ctx) { return { x, z, yaw }; }, // optional
     passageClear: 4.5,                  // optional
   };
   ```

2. Import it in `index.js` and add it to `LANDMARKS`.

`ctx` holds `THREE`, `records` (the map records of `osmIds` in the tile: footprint rings, passages, pad height),
`heightAt(x, z)`, `palette`, `paint(geometry, colour)`, `mergeGeometries`, `material`, the shared vertex-colour
material, and `dress` (`null` except in the Realistic look; see below). `spawn` gets no records.

The records of a landmark must lie in one tile, so that it is built once and as a whole. A unit test checks this against
the baked data. `heightAt` is fine-grained (4 m) only for loaded tiles and coarse (16 m) elsewhere, and nothing is
rebuilt when a neighbouring tile arrives, so keep a landmark's ground work within its own tile.

- `collision` returns rings (`[x, z, x, z, ...]`, world metres) that replace the footprint, for walls and for "is this
  point inside a building". Without it the footprint and its passages are used. Rings must not overlap each other. If the
  building has a passage, leave it out of the rings. A wall from these rings is full height: it stops the player and
  also pulls the third-person camera in. Mark a waist-high wall `low: true` and give it `top`, the world y of its
  highest point (both properties of the ring's array): it stops the player but not the camera, which stays 0.3 m above
  `top` where it looks across the wall or stands over it. A wall on a slope is best given as several short rings, each
  with its own `top`. A wall that is waist high from one level and tall from below (a parapet, the edge of a deck) also
  takes `from`, the lowest height of the player's feet from which it is low; below that it is a full wall to the camera.
- `passageClear` (metres) raises the camera's ceiling in the record's passages to that height above the ground.
  Collision only uses where a passage runs, not how high it is.
- `surfaces` returns decks and ramps the player can walk on: `{ ring, plane: [a, b, c] }`, with the height
  `a * x + b * z + c`. The player steps onto a surface no more than 0.45 m above their feet (`MOVE.STEP_UP`).
- `ceilings` returns what is overhead: `{ ring, y }`, with `y` the world height of the underside. The third-person
  camera stays under the lowest one over it. Nothing walkable may be above a ceiling. A module that gives this function
  also silences the ceilings of its own records' passages.
- `spawn` is where a teleport to a place with `landmark: '<id>'` (see `src/ui/places.js`) puts the player. `ctx.aspect` is
  the view's width over its height: a narrow screen sees much less to the sides.

World axes: +x is east, +z is south, y is up. Yaw 0 looks north and grows clockwise.

## Life cycle

A landmark is built when the tile holding its footprint is near, and its geometry is disposed with that tile. Far
away, the tile's plain box stands for it like for any building. If `build`, `collision`, `surfaces` or `ceilings` throws, the
generated building is shown instead (in the dev server a message says so). Only one module is built in a frame.

## The kit

`kit.js` holds the parts that models in world coordinates are made of: `worldFrame` for `Mesh3` (points `[x, h, -z]`),
`walls` of a ring, `bays`, `windowAt`, `archPoints`, `roofMassing` (a building from its record's scan roof), `tier`
(stepped seats), `column` and `beam`. The comment over each says what it takes. `tests/unit/watertight.js` checks that a
model shows no back of a surface from outside.

## Limits

- At most 20,000 triangles and 3 draw calls per landmark. Merge your parts into one mesh and use the shared material.
- The Realistic look draws the same model with real materials and may add shape to it, within the budgets in
  [docs/DESIGN.md](../../docs/DESIGN.md#budgets). A model names what each surface is with `surface()` in `shared.js`
  (the names are in `src/realistic/surfaces.js`), and every polygon needs a name. Classic ignores the names.
  This is by choice: a model that does nothing keeps its own colours in both looks. To be dressed, it builds with
  `new Mesh3(frame, dress)` and draws with `dress?.material ?? material`; that material needs what `Mesh3` writes, so
  never give it any other geometry.
- Colours come only from `palette`, by role. A tone that is missing is mixed from roles.
- Keep flat overlays (window trim, glass) a few centimetres proud of the wall, so they don't flicker far away.
- No logos, seals, flag designs or lettering.

`__sim.landmarks()` lists each landmark with whether it is built and its triangles and draw calls.
