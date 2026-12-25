// people.js: the Realistic look's walkers: its own light on the figure, and a soft spot under each. They cast nothing
// into the sun's picture, which is drawn again only as the player moves.
import * as THREE from 'three';
import { RL, rlMaterial } from './light.js';
import { DOOR } from '../world/people.js';

export function peopleMaterial(uniforms, vertexShader) {
  return rlMaterial({
    uniforms,
    vertexShader,
    fragmentShader: /* glsl */`
      varying vec3 vCol, vN, vWorld;
      ${DOOR}
      void main() {
        door();
        gl_FragColor = vec4(rlShade(vCol, normalize(vN), vWorld, 1.0), 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
      }`,
  });
}

const LIFT = 0.02;                  // m above the feet, so that the ground does not show through
const ACROSS = 0.3, ALONG = 0.52;   // half sizes in m, for a walker of 1.71 m: longer away from the sun
const OFF = 0.12;                   // m the middle lies from the feet, away from the sun
const DARK = 0.5;                   // the most it darkens

// peopleSpot(capacity) -> { object, set(k, x, y, z, fade, gx, gz, height), commit(n), dispose() }: an instance a walker,
// lying on the ground's slope (gx, gz: rise a metre east and south).
export function peopleSpot(capacity) {
  const plane = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = plane.index;
  geometry.setAttribute('position', plane.attributes.position);
  const data = new Float32Array(8 * capacity);
  const buffer = new THREE.InstancedInterleavedBuffer(data, 8);
  buffer.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aSpot', new THREE.InterleavedBufferAttribute(buffer, 4, 0));  // x, y, z, fade
  geometry.setAttribute('aLie', new THREE.InterleavedBufferAttribute(buffer, 3, 4));   // gx, gz, size
  geometry.instanceCount = 0;
  const object = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    uniforms: { uSunDir: RL.uSunDir },
    vertexShader: /* glsl */`
      attribute vec4 aSpot; attribute vec3 aLie;
      uniform vec3 uSunDir;
      varying vec2 vAt; varying float vDark;
      void main() {
        vec2 away = -normalize(uSunDir.xz + 1e-5), side = vec2(away.y, -away.x); // this way round, or the quad faces down
        vec2 off = (side * position.x * ${ACROSS.toFixed(3)} + away * (position.z * ${ALONG.toFixed(3)} + ${OFF.toFixed(3)})) * aLie.z;
        vec3 wp = aSpot.xyz + vec3(off.x, ${LIFT.toFixed(3)} + dot(off, aLie.xy), off.y);
        vAt = position.xz;
        // gone by 140 m, where it is under a pixel and would only darken the haze
        vDark = ${DARK.toFixed(3)} * aSpot.w * (1.0 - smoothstep(60.0, 140.0, distance(wp, cameraPosition)));
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    // black, so only the strength is written: densest between the feet, gone at the rim
    fragmentShader: /* glsl */`
      varying vec2 vAt; varying float vDark;
      void main() { gl_FragColor = vec4(vec3(0.0), vDark * (1.0 - smoothstep(0.15, 1.0, length(vAt)))); }`,
  }));
  object.frustumCulled = false;
  object.visible = false;
  const range = { start: 0, count: 0 };

  return {
    object,
    set(k, x, y, z, fade, gx, gz, height) {
      const o = 8 * k;
      data[o] = x; data[o + 1] = y; data[o + 2] = z; data[o + 3] = fade;
      data[o + 4] = gx; data[o + 5] = gz; data[o + 6] = height / 1.71;
    },
    commit(n) {
      geometry.instanceCount = n;
      object.visible = n > 0;
      if (!n) return;
      range.count = 8 * n;
      buffer.updateRanges[0] = range;
      buffer.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      object.material.dispose();
    },
  };
}
