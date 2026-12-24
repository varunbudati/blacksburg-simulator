// light.js (Realistic): the one light of the look. The sun, the sky's and the ground's ambient light, the cast shadow,
// the haze and the tone curve, as GLSL that every Realistic material includes, and the uniforms they read. There is no
// pass over the finished picture: each material ends in the colour that is shown.
//
// Every function in LIGHT_GLSL starts with rl, so that a material can name its own helpers freely.
import * as THREE from 'three';
import { U } from '../world/look.js';

const v3 = () => ({ value: new THREE.Vector3() });

// Shared uniforms, filled by setupLight (and the shadow ones by shadow.js). uSunDir and uBounce are this look's own:
// the objects in U belong to Classic's light.
export const RL = {
  ...U,
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uBounce: v3(),
  uSunCol: v3(), uSkyAmb: v3(), uGroundAmb: v3(), uZenith: v3(), uHazeCol: v3(), uHazeSun: v3(), uSunGlow: v3(),
  uHaze: { value: new THREE.Vector2() }, uExposure: { value: 1 }, uSaturation: { value: 1 },
  uNoise: { value: null },
  uShadowMap: { value: null }, uShadowMat: { value: new THREE.Matrix4() }, uShadowInfo: v3(), uShadowAt: v3(),
};

// Three channels of tiling value noise, each its own, for the clouds and anything else that wants unevenness. Seeded:
// every visit has the same sky.
function noiseTexture(n = 256) {
  const data = new Uint8Array(n * n * 4).fill(255);
  for (let channel = 0; channel < 3; channel++) {
    const f = new Float32Array(n * n);
    let amp = 0.5;
    for (let cells = 8; cells <= n / 2; cells *= 2, amp *= 0.62) {
      const grid = new Float32Array(cells * cells);
      let seed = channel * 1000 + cells;
      for (let i = 0; i < grid.length; i++) { seed = (seed * 16807 + 12345) % 2147483647; grid[i] = seed / 2147483647; }
      const at = (x, y) => grid[(y % cells) * cells + (x % cells)];
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const u = x / n * cells, v = y / n * cells, i = u | 0, j = v | 0;
          const a = (u - i) * (u - i) * (3 - 2 * (u - i)), b = (v - j) * (v - j) * (3 - 2 * (v - j));
          f[y * n + x] += amp * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b - 0.5);
        }
      }
    }
    for (let i = 0; i < n * n; i++) data[4 * i + channel] = Math.max(0, Math.min(255, 128 + f[i] * 260));
  }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// Call before the first rlMaterial.
export function setupLight(style) {
  const l = style.realLight;
  const e = THREE.MathUtils.degToRad(l.sunElevation), a = THREE.MathUtils.degToRad(l.sunAzimuth);
  RL.uSunDir.value.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)); // -z is north
  RL.uSunCol.value.set(...l.sun);
  RL.uSkyAmb.value.set(...l.skyAmbient);
  RL.uGroundAmb.value.set(...l.groundAmbient);
  RL.uBounce.value.set(...l.bounce);
  RL.uZenith.value.set(...l.zenith);
  RL.uHazeCol.value.set(...l.haze);
  RL.uHazeSun.value.set(...l.hazeSun);
  RL.uSunGlow.value.set(...l.sunGlow);
  RL.uHaze.value.set(l.hazeDensity, l.hazeStart);
  RL.uExposure.value = l.exposure;
  RL.uSaturation.value = l.saturation;
  RL.uNoise.value ||= noiseTexture();
}

export const LIGHT_GLSL = /* glsl */`
precision highp sampler2DShadow;
uniform vec3 uSunDir, uBounce, uSunCol, uSkyAmb, uGroundAmb, uZenith, uHazeCol, uHazeSun, uSunGlow;
uniform vec2 uHaze;                    // density per metre, and where the haze starts
uniform float uExposure, uSaturation;
uniform sampler2D uNoise;
uniform sampler2DShadow uShadowMap;
uniform mat4 uShadowMat;               // world to the sun's picture, each of x, y and depth from 0 to 1
uniform vec3 uShadowInfo;              // metres a texel, 1 / texels, and 1 once there is a picture
uniform vec3 uShadowAt;                // the player in that picture, and how far from there the shadows end, as out_ has it

// 1 lit, 0 in cast shadow. The point is moved off its surface by one and a half texels, or it would shade itself.
// The taps always run and no branch goes round them: the Direct3D compiler behind Chrome on Windows can take minutes
// over a shader that branches around its fetches.
float rlShadow(vec3 wp, vec3 n) {
  vec3 c = (uShadowMat * vec4(wp + n * (1.5 * uShadowInfo.x), 1.0)).xyz;
  // of 800 m: 3 cm and a texel. A filter this wide reaches onto the step or paving in front of a sunlit face, which
  // stands nearer the sun; much more shows as a lit strip at the foot of a wall
  float z = c.z - 0.00004 - uShadowInfo.x * 0.00125;
  float t = uShadowInfo.y;
  // four taps placed and weighted by where the point falls between texels, so that together they are one smooth filter
  // three texels wide: fixed offsets would let the stair of the texels show along a long edge
  vec2 p = c.xy / t, base = floor(p + 0.5), f = p + 0.5 - base;
  vec2 w0 = 3.0 - 2.0 * f, w1 = 1.0 + 2.0 * f;
  vec2 a = (base - 0.5 + (2.0 - f) / w0 - 1.0) * t, b = (base - 0.5 + f / w1 + 1.0) * t;
  float s = (w0.x * w0.y * texture(uShadowMap, vec3(a, z)) + w1.x * w0.y * texture(uShadowMap, vec3(b.x, a.y, z))
    + w0.x * w1.y * texture(uShadowMap, vec3(a.x, b.y, z)) + w1.x * w1.y * texture(uShadowMap, vec3(b, z))) / 16.0;
  // faded out round the player, so that it has no edge to see, and short of the box's edge: the box moves in steps, and
  // a fade that moved with it would bring shadows in all at once at each one
  float out_ = max(smoothstep(0.8 * uShadowAt.z, uShadowAt.z, 2.0 * max(abs(c.x - uShadowAt.x), abs(c.y - uShadowAt.y))), step(1.0, c.z));
  return mix(1.0, s, uShadowInfo.z * (1.0 - out_));
}

// Light from all round: the sky above, the ground below, what the sunlit ground and walls opposite the sun give back to
// faces turned away from it, and a little warm bounce on walls.
vec3 rlAmbient(vec3 n) {
  vec3 a = mix(uGroundAmb, uSkyAmb, n.y * 0.5 + 0.5);
  a += uGroundAmb * 0.55 * max(0.0, -dot(n.xz, uSunDir.xz));
  return a + uBounce * (1.0 - abs(n.y));
}

// Linear light, before haze and tone. sh is rlShadow's answer; ao darkens the ambient light only.
vec3 rlLit(vec3 albedo, vec3 n, float ao, float sh) {
  return albedo * (uSunCol * (max(dot(n, uSunDir), 0.0) * sh) + rlAmbient(n) * ao);
}

// The colour of the haze in a direction: warmer and paler toward the sun.
vec3 rlHaze(vec3 dir) {
  vec2 d = normalize(dir.xz + 1e-5), s = normalize(uSunDir.xz + 1e-5);
  return mix(uHazeCol, uHazeSun, pow(max(dot(d, s), 0.0), 4.0));
}

// The sky without its clouds, and the glow round the sun. No fetch, so it is safe inside a branch.
vec3 rlSky(vec3 dir) {
  vec3 c = mix(rlHaze(dir), uZenith, pow(clamp(dir.y * 1.35, 0.0, 1.0), 0.55));
  float s = max(dot(normalize(dir), uSunDir), 0.0);
  return c + uSunGlow * ((0.28 * pow(s, 8.0) + 0.9 * pow(s, 200.0)) * smoothstep(0.0, 0.08, dir.y));
}

// Linear light to the colour shown (still linear: <colorspace_fragment> encodes it): exposure, a filmic curve that
// rolls off the highlights, and a little less saturation than the curve leaves.
vec3 rlTone(vec3 c) {
  c *= uExposure;
  c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  return mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSaturation);
}

vec3 rlFinishCapped(vec3 c, vec3 wp, float maxHaze) {
  vec3 v = wp - cameraPosition;
  float d = length(v);
  float f = min(1.0 - exp(-uHaze.x * max(d - uHaze.y, 0.0)), maxHaze);
  return rlTone(mix(c, rlHaze(v / max(d, 1e-3)), f));
}
vec3 rlFinish(vec3 c, vec3 wp) { return rlFinishCapped(c, wp, 1.0); }

vec3 rlShade(vec3 albedo, vec3 n, vec3 wp, float ao) { return rlFinish(rlLit(albedo, n, ao, rlShadow(wp, n)), wp); }

// Half a step of noise on a colour already in the output space, so that soft gradients do not band.
vec3 rlDither(vec3 c) {
  return c + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
}
`;

// A ShaderMaterial under this light: the shared uniforms and LIGHT_GLSL come before the fragment shader, which ends
//   #include <colorspace_fragment>
//   gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
// Depth materials are not made this way: drawing into a picture that is also bound for reading is a feedback loop.
export function rlMaterial({ uniforms, vertexShader, fragmentShader, defines, ...rest }) {
  return new THREE.ShaderMaterial({
    ...rest,
    defines: { ...defines },
    uniforms: { ...RL, ...uniforms },
    vertexShader,
    fragmentShader: `${LIGHT_GLSL}\n${fragmentShader}`,
  });
}

const END = /* glsl */`
  #include <colorspace_fragment>
  gl_FragColor.rgb = rlDither(gl_FragColor.rgb);`;

const coloured = /* glsl */`
varying vec3 vCol, vN, vWorld;
void main() {
  gl_FragColor = vec4(rlShade(vCol, normalize(vN), vWorld, 1.0), 1.0);
  ${END}
}`;

let solid = null;
// look.js's solidMaterial under this light: vertex colour as albedo, and on an InstancedMesh the instance colour where
// aTint says so. One, shared by everything that uses it.
export function rlSolid() {
  return (solid ||= rlMaterial({
    vertexColors: true,
    vertexShader: /* glsl */`
      varying vec3 vCol, vN, vWorld;
      #ifdef USE_INSTANCING_COLOR
      attribute float aTint;
      #endif
      void main() {
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
        m = m * instanceMatrix;
        #endif
        vCol = color;
        #ifdef USE_INSTANCING_COLOR
        vCol *= mix(vec3(1.0), instanceColor, aTint);
        #endif
        vec4 wp = m * vec4(position, 1.0); vWorld = wp.xyz;
        vN = normalize(mat3(m) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: coloured,
  }));
}

// The player's figure: avatar.js's vertex shader, which swings the limbs, under this light.
export function avatarMaterial(uAng, uLift, vertexShader) {
  return rlMaterial({ vertexColors: true, uniforms: { uAng, uLift }, vertexShader, fragmentShader: coloured });
}
