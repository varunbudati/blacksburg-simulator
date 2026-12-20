// camera.js: a third-person camera 4.5 m behind the player, along the view direction.
// Pitch is limited by the player (-1.2 to 0.9 radians; positive looks up). No allocation per frame.
import * as THREE from 'three';

export const CAMERA = { DISTANCE: 4.5, PIVOT_HEIGHT: 1.5, FOV_LANDSCAPE: 55, FOV_PORTRAIT: 72, NEAR: 0.3, FAR: 9000, MIN_CLEARANCE: 0.3 };

export function createCamera() {
  return new THREE.PerspectiveCamera(CAMERA.FOV_LANDSCAPE, 1, CAMERA.NEAR, CAMERA.FAR);
}

// Wider field of view on a tall screen, so the sides of the view do not shrink.
export function resizeCamera(camera, width, height) {
  camera.aspect = width / height;
  camera.fov = camera.aspect < 1 ? CAMERA.FOV_PORTRAIT : CAMERA.FOV_LANDSCAPE;
  camera.updateProjectionMatrix();
}

const target = new THREE.Vector3();

export function updateCamera(camera, state, view, heightAt) {
  const cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
  const dx = Math.sin(view.yaw) * cp, dy = sp, dz = -Math.cos(view.yaw) * cp; // the way the player looks
  target.set(state.x, state.y + CAMERA.PIVOT_HEIGHT, state.z);
  const x = target.x - dx * CAMERA.DISTANCE, z = target.z - dz * CAMERA.DISTANCE;
  const y = Math.max(target.y - dy * CAMERA.DISTANCE, heightAt(x, z) + CAMERA.MIN_CLEARANCE); // stay above the ground
  camera.position.set(x, y, z);
  camera.lookAt(target);
}
