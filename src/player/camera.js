// camera.js: a third-person camera 4.5 m behind the player (pivot at eye height), or a first-person one at the eyes.
// Pitch is limited by the player (-1.2 to 0.9 radians; positive looks up). No allocation per frame.
import * as THREE from 'three';
import { MOVE } from '../shared/move.js';
import { pointInRing } from '../shared/poly.js';

// FAR reaches the ridge beyond the land from any corner of the town, some 21 km: nearer, the horizon is cut away.
export const CAMERA = { DISTANCE: 4.5, FOV_LANDSCAPE: 55, FOV_PORTRAIT: 72, NEAR: 0.15, WALL_GAP: 0.3, FAR: 24000, MIN_CLEARANCE: 0.3, HIT_GAP: 0.2, LOW_EASE: 1.5 };

export function createCamera() {
  return new THREE.PerspectiveCamera(CAMERA.FOV_LANDSCAPE, 1, CAMERA.NEAR, CAMERA.FAR);
}

// Wider field of view on a tall screen, so the sides of the view do not shrink.
export function resizeCamera(camera, width, height) {
  camera.aspect = width / height;
  camera.fov = camera.aspect < 1 ? CAMERA.FOV_PORTRAIT : CAMERA.FOV_LANDSCAPE;
  camera.updateProjectionMatrix();
}

// ---- Low walls ---------------------------------------------------------------------------------------------------------
// A waist-high wall does not pull the boom in: the camera looks over it. It is a ring [x, z, ...] with a `top` (world y).
// Where the boom crosses it or ends within MIN_CLEARANCE of it, the camera stays MIN_CLEARANCE above the top. So that
// the height does not jump as a player passes the end of a wall, the lift comes in over LOW_EASE metres before that.

// Distance from a point to the segment a-b.
function toSegment(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}
const side = (ax, az, bx, bz, x, z) => (bx - ax) * (z - az) - (bz - az) * (x - ax);

// How much of the lift this wall asks for, 0 to 1, for a boom from (px, pz) to (x, z).
function lowWeight(ring, px, pz, x, z) {
  const reach = CAMERA.MIN_CLEARANCE + CAMERA.LOW_EASE;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    minX = Math.min(minX, ring[i]); maxX = Math.max(maxX, ring[i]);
    minZ = Math.min(minZ, ring[i + 1]); maxZ = Math.max(maxZ, ring[i + 1]);
  }
  if (Math.min(px, x) > maxX + reach || Math.max(px, x) < minX - reach || Math.min(pz, z) > maxZ + reach || Math.max(pz, z) < minZ - reach) return 0;
  let near = pointInRing(ring, x, z) ? 0 : Infinity, fromPivot = Infinity;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ax = ring[j], az = ring[j + 1], bx = ring[i], bz = ring[i + 1];
    const atPivot = toSegment(px, pz, ax, az, bx, bz);
    fromPivot = Math.min(fromPivot, atPivot);
    const crosses = side(ax, az, bx, bz, px, pz) * side(ax, az, bx, bz, x, z) < 0 && side(px, pz, x, z, ax, az) * side(px, pz, x, z, bx, bz) < 0;
    near = crosses ? 0 : Math.min(near, atPivot, toSegment(x, z, ax, az, bx, bz), toSegment(ax, az, px, pz, x, z), toSegment(bx, bz, px, pz, x, z));
  }
  // The margin is no wider than the player's own room to the wall, so a boom that leads away from a wall the player
  // stands beside is left alone.
  const margin = Math.max(0.05, Math.min(CAMERA.LOW_EASE, fromPivot - CAMERA.MIN_CLEARANCE));
  return Math.max(0, 1 - Math.max(0, near - CAMERA.MIN_CLEARANCE) / margin);
}

// The camera's height y, raised for the low walls near the boom; a ceiling, when there is one, still holds it down.
function overLowWalls(walls, y, ceil, px, pz, x, z) {
  let lifted = y;
  for (let i = 0; i < walls.length; i++) {
    let target = walls[i].top + CAMERA.MIN_CLEARANCE;
    if (ceil !== null) target = Math.min(target, ceil - CAMERA.MIN_CLEARANCE);
    if (target > lifted) lifted = Math.max(lifted, y + (target - y) * lowWeight(walls[i], px, pz, x, z));
  }
  return lifted;
}

// Where the camera goes, written into `out` as { x, y, z, px, py, pz } (the pivot is p). deps = { heightAt(x, z),
// hit(ax, az, bx, bz) -> the fraction along that line of the first wall, or null, ceilingAt(x, z) -> a passage ceiling or
// null, clear(x, z, r) -> [x, z] (optional: the point moved out of every wall by r), low(x, z) -> the low wall rings near
// (optional) }. After the boom is pulled in,
// the camera is pushed to WALL_GAP from every wall, so at a grazing angle it still never touches one. The boom pulls in to HIT_GAP short of a wall. The camera stays CLEARANCE above the ground and CLEARANCE below the
// lower passage ceiling at its point and at the player's, but the ground rule wins where the two conflict.
// mode 'first' puts the camera at the eyes (MOVE.EYE above the player) looking along the view, with no boom and none of
// the wall or ceiling rules. The player stops 0.35 m (MOVE.RADIUS) from a wall, and the near plane's corner is under
// that from the eye at 16:9, 21:9 and portrait (see nearCorner), so a wall at contact is never cut by the near plane.
// mode 'third' (the default) is the boom above.
// Pure, and allocation-free when deps are.
export function cameraPose(out, state, view, deps, mode = 'third') {
  const cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
  const dx = Math.sin(view.yaw) * cp, dy = sp, dz = -Math.cos(view.yaw) * cp; // the way the player looks
  const px = state.x, py = state.y + MOVE.EYE, pz = state.z;
  if (mode === 'first') {
    out.x = px; out.y = py; out.z = pz; out.px = px + dx; out.py = py + dy; out.pz = pz + dz;
    return out;
  }
  let dist = CAMERA.DISTANCE;
  const t = deps.hit(px, pz, px - dx * dist, pz - dz * dist);
  if (t !== null) dist = Math.max(0, Math.min(dist, t * dist - CAMERA.HIT_GAP));
  let x = px - dx * dist, z = pz - dz * dist;
  if (deps.clear) [x, z] = deps.clear(x, z, CAMERA.WALL_GAP);
  let y = py - dy * dist;
  const here = deps.ceilingAt(x, z), at = deps.ceilingAt(px, pz);
  const ceil = here === null ? at : at === null ? here : Math.min(here, at);
  if (ceil !== null) y = Math.min(y, ceil - CAMERA.MIN_CLEARANCE);
  y = Math.max(y, deps.heightAt(x, z) + CAMERA.MIN_CLEARANCE); // the ground rule wins
  if (deps.low) y = overLowWalls(deps.low(px, pz), y, ceil, px, pz, x, z);
  out.x = x; out.y = y; out.z = z; out.px = px; out.py = py; out.pz = pz;
  // With the boom this short the camera is on its pivot and has nothing to look at: look the way the player does.
  if (dist < 0.05) { out.px = x + dx; out.py = y + dy; out.pz = z + dz; }
  return out;
}

// Which view is on. One press of the toggle flips it once; the main loop reads intent.toggleCamera and calls toggle().
export function createRig() {
  let mode = 'third', held = false;
  return {
    get mode() { return mode; },
    // One press: flips the view. Every press counts, even on consecutive frames.
    press() { mode = mode === 'third' ? 'first' : 'third'; return mode; },
    toggle() { mode = mode === 'third' ? 'first' : 'third'; return mode; },
    // For a flag that can stay on (the debug override): flips on the frame it turns on, once however long it is held.
    // Returns true when it flipped.
    step(flag) {
      const edge = !!flag && !held;
      held = !!flag;
      if (edge) mode = mode === 'third' ? 'first' : 'third';
      return edge;
    },
  };
}

// How far the near plane's corner is from the eye (m), for a vertical field of view in degrees and an aspect ratio.
export function nearCorner(fovDeg, aspect, near = CAMERA.NEAR) {
  const h = near * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2), w = h * aspect;
  return Math.hypot(near, w, h);
}

const pose = { x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0 };

export function updateCamera(camera, state, view, deps, mode = 'third') {
  cameraPose(pose, state, view, deps, mode);
  camera.position.set(pose.x, pose.y, pose.z);
  camera.lookAt(pose.px, pose.py, pose.pz);
}
