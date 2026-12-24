// blob.js (Realistic): the soft dark patch under the player's figure, which casts no shadow of its own: without it the
// figure floats. It lies on the slope of the ground, or flat on a step or floor that is above the ground.
import * as THREE from 'three';

const SIZE = 0.9, CUTS = 4;  // m across; cut up so that it follows the ground
const LIFT = 0.015;

export function buildBlob(heightAt) {
  const geometry = new THREE.PlaneGeometry(SIZE, SIZE, CUTS, CUTS).rotateX(-Math.PI / 2);
  const object = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: /* glsl */`
      varying vec2 vAt;
      void main() { vAt = uv * 2.0 - 1.0; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`,
    // black, so only the strength is written: densest between the feet, gone at the rim
    fragmentShader: /* glsl */`
      varying vec2 vAt;
      void main() { gl_FragColor = vec4(vec3(0.0), 0.45 * (1.0 - smoothstep(0.15, 1.0, length(vAt)))); }`,
  }));
  object.frustumCulled = false;
  const at = geometry.attributes.position;

  return {
    object,
    update({ x, y, z }) {
      const sloped = Math.abs(y - heightAt(x, z, y)) < 0.005; // paving lies centimetres above
      object.position.set(x, y + LIFT, z);
      for (let i = 0; i < at.count; i++) at.setY(i, sloped ? heightAt(x + at.getX(i), z + at.getZ(i), y) - y : 0);
      at.needsUpdate = true;
    },
  };
}
