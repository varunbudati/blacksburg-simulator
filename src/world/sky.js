// Adapted from the Campus toolkit's sky.js (MIT licence, see CREDITS.md).
//
// sky.js: a painted gradient sky dome. Horizon -> mid -> zenith, a little deeper on the side away from the sun, a
// soft halo and a sun disc. The horizon uses the same horizonColor() as the fog (look.js), so terrain and buildings
// melt into the sky with no seam. It follows the camera, so it never gets closer.
import * as THREE from 'three';
import { U, LIGHT, FOG } from './look.js';

export function buildSky() {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(7000, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { ...U },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() { vDir = position; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`${LIGHT}${FOG}
      uniform vec3 uSkyTop, uSkyMid, uSunColor;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -0.2, 1.0), sd = max(dot(d, uSunDir), 0.0);
        vec3 hor = horizonColor(d);
        vec3 sky = h < 0.18 ? mix(hor, uSkyMid, smoothstep(0.0, 0.18, h)) : mix(uSkyMid, uSkyTop, smoothstep(0.18, 0.85, h));
        sky *= mix(0.92, 1.0, 0.5 + 0.5 * dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz + 1e-5))); // deeper away from the sun
        sky += uSunColor * (0.25 * pow(sd, 16.0) + smoothstep(0.9993, 0.9996, sd));                 // halo and disc
        gl_FragColor = vec4(sky, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return { mesh, update: cam => mesh.position.copy(cam) };
}
