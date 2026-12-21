// camera.js: a third-person camera 4.5 m behind the player, along the view direction.
// Pitch is limited by the player (-1.2 to 0.9 radians; positive looks up). No allocation per frame.
import * as THREE from 'three';

export const CAMERA = { DISTANCE: 4.5, PIVOT_HEIGHT: 1.5, FOV_LANDSCAPE: 55, FOV_PORTRAIT: 72, NEAR: 0.3, FAR: 9000, MIN_CLEARANCE: 0.3, HIT_GAP: 0.2 };

export function createCamera() {
  return new THREE.PerspectiveCamera(CAMERA.FOV_LANDSCAPE, 1, CAMERA.NEAR, CAMERA.FAR);
}

// Wider field of view on a tall screen, so the sides of the view do not shrink.
export function resizeCamera(camera, width, height) {
  camera.aspect = width / height;
  camera.fov = camera.aspect < 1 ? CAMERA.FOV_PORTRAIT : CAMERA.FOV_LANDSCAPE;
  camera.updateProjectionMatrix();
}

// Where the camera goes, written into `out` as { x, y, z, px, py, pz } (the pivot is p). deps = { heightAt(x, z),
// hit(ax, az, bx, bz) -> the fraction along that line of the first wall, or null, ceilingAt(x, z) -> a passage ceiling or
// null }. The boom pulls in to HIT_GAP short of a wall. The camera stays CLEARANCE above the ground and CLEARANCE below the
// lower passage ceiling at its point and at the player's, but the ground rule wins where the two conflict.
// Pure, and allocation-free when deps are.
export function cameraPose(out, state, view, deps) {
  const cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
  const dx = Math.sin(view.yaw) * cp, dy = sp, dz = -Math.cos(view.yaw) * cp; // the way the player looks
  const px = state.x, py = state.y + CAMERA.PIVOT_HEIGHT, pz = state.z;
  let dist = CAMERA.DISTANCE;
  const t = deps.hit(px, pz, px - dx * dist, pz - dz * dist);
  if (t !== null) dist = Math.max(0, Math.min(dist, t * dist - CAMERA.HIT_GAP));
  const x = px - dx * dist, z = pz - dz * dist;
  let y = py - dy * dist;
  const here = deps.ceilingAt(x, z), at = deps.ceilingAt(px, pz);
  const ceil = here === null ? at : at === null ? here : Math.min(here, at);
  if (ceil !== null) y = Math.min(y, ceil - CAMERA.MIN_CLEARANCE);
  y = Math.max(y, deps.heightAt(x, z) + CAMERA.MIN_CLEARANCE); // the ground rule wins
  out.x = x; out.y = y; out.z = z; out.px = px; out.py = py; out.pz = pz;
  // With the boom this short the camera is on its pivot and has nothing to look at: look the way the player does.
  if (dist < 0.05) { out.px = x + dx; out.py = y + dy; out.pz = z + dz; }
  return out;
}

const pose = { x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0 };

export function updateCamera(camera, state, view, deps) {
  cameraPose(pose, state, view, deps);
  camera.position.set(pose.x, pose.y, pose.z);
  camera.lookAt(pose.px, pose.py, pose.pz);
}
