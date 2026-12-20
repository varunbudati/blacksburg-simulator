// avatar.js: the player's body. A capsule with a small visor on the front, for now. The body takes the style's
// accent colour and the visor its second accent, so it follows whichever style is active.
import * as THREE from 'three';
import { solidMaterial, paint, palette } from '../world/look.js';

const RADIUS = 0.3, LENGTH = 1.1; // 1.7 m tall

export function createAvatar() {
  const material = solidMaterial();
  const group = new THREE.Group();
  const body = new THREE.Mesh(paint(new THREE.CapsuleGeometry(RADIUS, LENGTH, 6, 16), palette.accent), material);
  body.position.y = RADIUS + LENGTH / 2;
  const visor = new THREE.Mesh(paint(new THREE.BoxGeometry(0.34, 0.12, 0.12), palette.accent2), material);
  visor.position.set(0, 1.45, -RADIUS); // the front is -z in the avatar's own frame
  group.add(body, visor);
  return {
    group,
    // yaw is clockwise from north seen from above; three's rotation.y is counter-clockwise, hence the sign.
    update(state) {
      group.position.set(state.x, state.y, state.z);
      group.rotation.y = -state.yaw;
    },
  };
}
