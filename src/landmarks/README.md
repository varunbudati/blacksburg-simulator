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
     spawn(ctx) { return { x, z, yaw }; }, // optional
   };
   ```

2. Import it in `index.js` and add it to `LANDMARKS`.

`ctx` holds `THREE`, `records` (the map records of `osmIds` in the tile: footprint rings, passages, pad height),
`heightAt(x, z)`, `palette`, `paint(geometry, colour)`, `mergeGeometries` and `material`, the shared vertex-colour
material. `collision`, `surfaces` and `spawn` should not depend on `records` being complete: `spawn` gets none.

- `collision` returns rings (`[x, z, x, z, ...]`, world metres) that replace the footprint, for walls and for "is this
  point inside a building". Without it the footprint and its passages are used. Rings must not overlap each other. If the
  building has a passage, leave it out of the rings.
- `surfaces` returns decks and ramps the player can walk on: `{ ring, plane: [a, b, c] }`, with the height
  `a * x + b * z + c`. The player steps onto a surface no more than 0.45 m above their feet (`MOVE.STEP_UP`).
- `spawn` is where a teleport to a place with `landmark: '<id>'` (see `src/ui/places.js`) puts the player.

World axes: +x is east, +z is south, y is up. Yaw 0 looks north and grows clockwise.

## Life cycle

A landmark is built when the tile holding its footprint is near, and its geometry is disposed with that tile. Far
away, the tile's plain box stands for it like for any building. If `build`, `collision` or `surfaces` throws, the
generated building is shown instead (in the dev server a message says so).

## Limits

- At most 20,000 triangles and 3 draw calls per landmark. Merge your parts into one mesh and use the shared material.
- Colours come only from `palette`, by role. A tone that is missing is mixed from roles.
- Keep flat overlays (window trim, glass) a few centimetres proud of the wall, so they don't flicker far away.
- No logos, seals, flag designs or lettering.

`__sim.landmarks()` lists each landmark with whether it is built and its triangles and draw calls.
