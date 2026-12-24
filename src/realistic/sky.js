// sky.js (Realistic): the dome behind everything: the clear sky of light.js, scattered fair-weather cloud with lit tops
// and shaded undersides, some thin high cloud and the sun's disc. It is drawn after the solid world, so hidden parts of
// it cost nothing.
import * as THREE from 'three';
import { rlMaterial } from './light.js';

// `detail` 1 looks the noise up a third time, for undersides shaded from their own side; 0 shades only the thick middles.
export function buildRealSky(detail) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(7000, 32, 16), rlMaterial({
    side: THREE.BackSide, depthWrite: false,
    defines: detail ? { SHADED: 1 } : {},
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() { vDir = position; // at the far plane, so that it stands behind land that is farther off than the dome
        gl_Position = (projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0)).xyww; }`,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float y = max(d.y, 0.0);
        // where the line of sight meets a flat layer of cloud, rounded off so that the horizon is not stretched without end
        vec2 p = d.xz / (y + 0.17);
        vec2 at = p * 0.075 + vec2(0.31, 0.57);
        // cloud lies higher up the sky than a point exactly when the point is on its underside
        vec2 above = at - p * 0.022 - uSunDir.xz * 0.008;
        vec3 fine = texture(uNoise, p * 0.27).rgb - 0.5;
        vec2 warp = fine.rg * 0.045;
        float billow = fine.b * 0.34;
        float f = texture(uNoise, at + warp).r + billow;
        #ifdef SHADED
        float over = texture(uNoise, above + warp).r + billow * 0.6;
        float thick = smoothstep(0.51, 0.64, over) * 0.85 + smoothstep(0.62, 0.78, f) * 0.15;
        #else
        float thick = smoothstep(0.57, 0.76, f);
        #endif
        float high = smoothstep(0.02, 0.34, fine.g + (f - 0.5) * 0.3);
        float cover = smoothstep(0.535, 0.665, f) * smoothstep(0.02, 0.17, y);

        vec3 c = rlSky(d);
        float sun = dot(d, uSunDir);
        // thin high cloud first: the low cloud is in front of it
        c = mix(c, uSkyAmb * 0.75 + uSunCol * 0.12, high * 0.22 * smoothstep(0.04, 0.3, y));
        c += uSunCol * (8.0 * smoothstep(0.99993, 0.99998, sun)) * (1.0 - cover);
        vec3 bright = uSunCol * 0.36 + uSkyAmb * 0.85, shade = uSkyAmb * 0.46 + uGroundAmb * 0.12;
        vec3 cloud = mix(bright, shade, thick);
        cloud += uSunCol * (0.25 * pow(max(sun, 0.0), 12.0) * (1.0 - thick));
        // far cloud is seen through more air
        cloud = mix(rlHaze(d), cloud, smoothstep(-0.05, 0.3, y));
        c = mix(c, cloud, cover * 0.95);
        gl_FragColor = vec4(rlTone(c), 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
      }`,
  }));
  mesh.renderOrder = 10;
  mesh.frustumCulled = false;
  return { mesh, update: cam => mesh.position.copy(cam) };
}
