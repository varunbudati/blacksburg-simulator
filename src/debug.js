// Adapted from the Campus toolkit's debug.js (MIT licence, see CREDITS.md).
//
// debug.js: window.__sim, the handles that let tests, and anyone at the console, check the game. It stays in the
// public build on purpose, so the production site can be tested too.
//
//   await __sim.ready           resolves when the first frame has been drawn
//   __sim.state()               the player's state plus viewYaw, viewPitch, fov, mode ('third' or 'first'), avatarVisible, camera [x, y, z]
//                               and swing, the figure's angles [left leg, right leg, left arm, right arm]
//   __sim.setIdleLimit(ms)      how long a later request for map data may go without a byte
//   __sim.setDrawing(false)     the game goes on without drawing its frames, which is slow without a graphics card; step,
//                               snap and bench still draw
//   __sim.setIntent({ moveZ: 1 })   holds intent fields until __sim.setIntent(null); merged over keyboard and touch
//   __sim.look(yaw, pitch)      aims the view (radians; yaw 0 looks north)
//   __sim.choice()              { style, quality, profile }: profile is the one in use, 'smooth' or 'detailed'
//   __sim.step(n, draw)         runs n updates at a fixed 1/60 s with the normal loop paused, then renders once, unless
//                               draw is false
//   __sim.stats()               draw calls, triangles, geometries, textures, tile counts, trees, glError, and shadowCalls
//                               and shadowTriangles: what the last drawing of the shadows cost (0 in Classic)
//   __sim.settled()             resolves when no tile is downloading, queued or building, and its ground is drawn
//   __sim.teleport(x, z)        waits for the area, then puts the player on the ground there
//   __sim.teleport(placeId)     goes to a place on the map screen, as choosing it there does
//   __sim.heightAt(x, z)        ground height in metres
//   __sim.surfaceAt(x, z)       the height walked on: the ground, or the highest deck or ramp over it
//   __sim.coverAt(x, z)         the land-cover kind at a point: grass, wood, water, pitch, paving, parking or building
//   __sim.tileLod(key)          { detail, farTerrain, farBoxes } for a tile; farBoxes is true whenever the tile is drawn coarse
//   __sim.inside(x, z)          true inside a building footprint (not a passage) or water
//   __sim.pointInside(id)       a point inside that building's footprint, outside its passages; null if its tile is not loaded
//   __sim.passages(id)          that building's passages as [{ ax, az, bx, bz, w }]; null if its tile is not loaded
//   __sim.car()                 { mode ('foot' or 'car'), kind, x, y, z, yaw, u, w, paved, blocked }: the car sat in, or
//                               the one last sat in; u is m/s forward, w to the right, blocked what last held it back
//   __sim.putCar(kind, x, z, yaw, fromY)   sets a car ('pickup' or 'small') down at rest, on the ground at or under
//                               fromY; false where its tile is not ready or no car goes
//   __sim.enter(kind)           sits the player in that car, from anywhere; false where its tile is not ready
//                               setIntent drives: moveZ throttle, moveX steer, handbrake; use and reset act as E and R
//                               when they turn on
//   __sim.parked()              how many parked cars are drawn
//   __sim.lamps()               { n, triangles } of the street lamps drawn
//   __sim.people()              { on, count, target, ms, list: [{ x, y, z, yaw, v, state, edge }] }: the people walking;
//                               ms is what their step costs a frame, state as in shared/people-look.js
//   __sim.setPeople(on)         takes them out or brings them back; resolves when they are there
//   __sim.landmarks()           [{ id, present, triangles, drawCalls }] for every hand-built landmark
//   __sim.topAt(x, z)           height of the highest thing a building's mesh has at a point; null where there is none
//   __sim.bench(n)              ms per frame over n GPU-synced frames, with draw calls and triangles
//   __sim.snap()                renders a frame and returns it as a PNG data URL
//   __sim.signs()               the rows of signs-data.js whose boards are built now; none in Classic
//   __sim.traffic()             { on, n, ms, cars: [[x, z, v, shape, yaw], ...], waiting, lights }: the cars driving; waiting:
//                               how many stand; lights: the three signal crossings nearest, [{ j, x, z, d, through, left,
//                               walk }], each of the last three what group 0 and group 1 are shown
//   __sim.classChange()         the people start a class change now: they stream from hall door to hall door
//   __sim.setTraffic(on)        takes them away, or brings them (with ?traffic=0 their files are asked for then)
// stats().trees is the number of tree instances in the full-detail tiles that are built right now.
export function installDebug({ renderer, ready, state, setIntent, look, choice, step, render, tileStats, settled, teleport, heightAt, surfaceAt, coverAt, tileLod, inside, pointInside, passages, landmarks, setIdleLimit, setDrawing, topAt, car, putCar, enter, parked, lamps, people, setPeople, traffic, setTraffic, classChange, signs }) {
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // blocks until the GPU has finished

  window.__sim = {
    ready, state, setIntent, look, choice, step, settled, teleport, heightAt, surfaceAt, coverAt, tileLod, inside, pointInside, passages, landmarks, setIdleLimit, setDrawing, topAt, car, putCar, enter, parked, lamps, people, setPeople, traffic, setTraffic, classChange, signs,
    stats() {
      const { render: r, memory: m } = renderer.info;
      return {
        calls: r.calls, triangles: r.triangles, geometries: m.geometries, textures: m.textures,
        ...tileStats(),
        glError: gl.getError(),
      };
    },
    bench(n = 60) {
      sync();
      const t0 = performance.now();
      for (let i = 0; i < n; i++) render();
      sync();
      const ms = (performance.now() - t0) / n;
      const { calls, triangles } = renderer.info.render;
      return { ms: +ms.toFixed(2), calls, triangles };
    },
    snap() {
      render(true);
      return renderer.domElement.toDataURL('image/png'); // same call as the render, so the buffer is still intact
    },
  };
}
