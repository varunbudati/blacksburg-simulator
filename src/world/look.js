// Adapted from the Campus toolkit's look.js (MIT licence, see CREDITS.md).
//
// look.js: the shared look of the world. It holds no colours of its own. Every colour, the sun, the shade and the fog
// come from the active style (src/styles/), and this file turns them into shader uniforms and two shader chunks
// (two-tone light and fog) that every material shares.
//
// main.js calls applyStyle() once at start with the style the person chose. The uniform objects in U are created once
// and updated in place, so materials made before or after that call all see the same values.
import * as THREE from 'three';
import { STYLES } from '../styles/index.js';

// The active style's palette. A live binding: it follows applyStyle().
export let palette = STYLES[0].palette;
// The active style's facade switches: { windows, floorLines, baseCourse }.
export let facade = STYLES[0].facade;

const v3 = a => new THREE.Vector3(...a);
const lin = c => new THREE.Color(c); // sRGB in, linear out; the shaders work in linear

function sunDir(light) {
  const e = THREE.MathUtils.degToRad(light.sunElevation), a = THREE.MathUtils.degToRad(light.sunAzimuth);
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)); // -z is north
}

// Half the width of the lit/shade transition in dot-product units: edge 0 is soft, edge 1 is cel-shaded.
const edgeWidth = edge => THREE.MathUtils.lerp(0.35, 0.01, THREE.MathUtils.clamp(edge, 0, 1));

// Shared uniforms: every material spreads these in, so changing one value here changes the whole world.
export const U = {
  uSunDir: { value: new THREE.Vector3() }, uSunTint: { value: new THREE.Vector3() }, uShadeMul: { value: new THREE.Vector3() },
  uBounce: { value: new THREE.Vector3() }, uEdge: { value: 0.1 },
  uHorizon: { value: new THREE.Color() }, uHorizonSun: { value: new THREE.Color() },
  uFog: { value: new THREE.Vector4() }, uFogDesat: { value: 0 }, uFogBase: { value: 0 },
  uSkyTop: { value: new THREE.Color() }, uSkyMid: { value: new THREE.Color() }, uSunColor: { value: new THREE.Color() },
};

export function applyStyle(style) {
  const { palette: p, light, fog } = style;
  palette = p;
  facade = style.facade;
  U.uSunDir.value.copy(sunDir(light));
  U.uSunTint.value.copy(v3(light.sunTint));
  U.uShadeMul.value.copy(v3(light.shade));
  U.uBounce.value.copy(v3(light.bounce));
  U.uEdge.value = edgeWidth(light.edge);
  U.uHorizon.value.copy(lin(p.horizon));
  U.uHorizonSun.value.copy(lin(p.horizonSun));
  U.uFog.value.set(fog.density, fog.height, fog.falloff, fog.max);
  U.uFogDesat.value = fog.desat;
  U.uSkyTop.value.copy(lin(p.skyTop));
  U.uSkyMid.value.copy(lin(p.skyMid));
  U.uSunColor.value.copy(lin(p.sun));
}
applyStyle(STYLES[0]);

// The height haze lies on the ground round the player, or hills far above the origin would stand clear of it and
// hollows would fill. The origin's own level serves while that ground is within this many metres of it.
const FOG_LEVEL = 30;
const FOG_EASE = 2 / 3; // seconds: most of a change has happened after 2 s

export const fogBaseFor = ground => (Math.abs(ground) <= FOG_LEVEL ? 0 : ground - Math.sign(ground) * FOG_LEVEL);
export function setFogBase(ground) {
  U.uFogBase.value = fogBaseFor(ground);
}
export function updateFogBase(ground, dt) {
  U.uFogBase.value += (fogBaseFor(ground) - U.uFogBase.value) * (1 - Math.exp(-dt / FOG_EASE));
}

// Two-tone lighting. One sun; each fragment is lit or in shade. Shade multiplies the surface's own colour (it keeps its
// hue: stone stays stone, grass stays green) and never gets brighter than about 60% of lit. The width of the line
// between the two is the style's `edge`. There are no shadow maps; `shadow` is there so one can be plugged in later
// (0 = in cast shadow, 1 = lit).
export const LIGHT = /* glsl */`
uniform vec3 uSunDir, uSunTint, uShadeMul, uBounce; uniform float uEdge;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 twoTone(vec3 albedo, vec3 n, float shadow) {
  float ndl = dot(n, uSunDir);
  float lit = smoothstep(0.035 - uEdge, 0.035 + uEdge, ndl) * shadow;
  float wall = 1.0 - abs(n.y);
  vec3 sun = albedo * uSunTint;
  vec3 form = albedo * mix(uShadeMul, vec3(0.80, 0.80, 0.86), 0.6) + albedo * uBounce * wall; // turned away: sees sky
  vec3 castShade = albedo * uShadeMul + albedo * uBounce * wall * 0.5;                            // in a cast shadow
  vec3 shade = ndl < 0.0 ? form : castShade;
  shade *= min(1.0, 0.6 * luma(sun) / max(luma(shade), 1e-4));
  sun *= mix(1.0, mix(0.82, 1.0, clamp(ndl, 0.0, 1.0)), wall); // two sunlit faces of a box still differ
  return mix(shade, sun, lit);
}`;

// Fog to the horizon colour: exponential distance fog plus analytic height fog, capped so far silhouettes survive.
// The fog colour is the sky's horizon colour in the view direction, so terrain melts into the sky dome (sky.js).
export const FOG = /* glsl */`
uniform vec3 uHorizon, uHorizonSun; uniform vec4 uFog; uniform float uFogDesat, uFogBase;
vec3 horizonColor(vec3 dir) {
  vec2 d = normalize(dir.xz + 1e-5), s = normalize(uSunDir.xz + 1e-5);
  return mix(uHorizon, uHorizonSun, pow(max(dot(d, s), 0.0), 4.0));
}
vec3 fog(vec3 col, vec3 wp) {
  vec3 v = wp - cameraPosition; float d = length(v), k = uFog.z;
  float fd = 1.0 - exp(-uFog.x * d);
  // heights above the base, held at 10 m under it: the haze would grow without end further down
  float from = max(cameraPosition.y - uFogBase, -10.0), to = max(wp.y - uFogBase, -10.0), rise = to - from;
  float hi = abs(rise) > 0.01 ? (exp(-k * from) - exp(-k * to)) / (k * rise) * d : exp(-k * from) * d;
  float f = min(1.0 - (1.0 - fd) * exp(-uFog.y * max(hi, 0.0)), uFog.w);
  col = mix(col, vec3(dot(col, vec3(0.299, 0.587, 0.114))), uFogDesat * f);
  return mix(col, horizonColor(v / max(d, 1e-3)), f);
}`;

// One shared material for anything coloured per vertex (trees, the player, hand-built landmarks). Instanced meshes
// with instance colours multiply them in where the vertex attribute aTint says so. Share it: a new ShaderMaterial
// per object costs a program switch.
export function solidMaterial() {
  return solid ? solid() : makeSolid(false);
}

// A look with its own light hands out its own material instead.
let solid = null;
export function setSolid(fn) {
  solid = fn;
}

// The same material for a near terrain tile, which also reads its ground colour from a texture (uMap) wherever uPaint is
// 1; with uPaint 0 it shows the vertex colour. Each tile makes its own (the uniforms in U stay shared), because each
// tile has its own texture.
export function groundMaterial() {
  return makeSolid(true);
}

function makeSolid(mapped) {
  return new THREE.ShaderMaterial({
    uniforms: mapped ? { ...U, uMap: { value: null }, uPaint: { value: 0 } } : { ...U },
    defines: mapped ? { GROUND_MAP: '' } : {},
    vertexColors: true,
    vertexShader: /* glsl */`
      varying vec3 vCol, vN, vWorld;
      #ifdef GROUND_MAP
      varying vec2 vUv;
      #endif
      #ifdef USE_INSTANCING_COLOR
      attribute float aTint; // how much the per-instance colour applies (trees: crown 1, trunk 0)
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
        #ifdef GROUND_MAP
        vUv = uv;
        #endif
        vec4 wp = m * vec4(position, 1.0); vWorld = wp.xyz;
        vN = normalize(mat3(m) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`${LIGHT}${FOG}
      varying vec3 vCol, vN, vWorld;
      #ifdef GROUND_MAP
      varying vec2 vUv;
      uniform sampler2D uMap; uniform float uPaint;
      #endif
      void main() {
        vec3 albedo = vCol;
        #ifdef GROUND_MAP
        albedo = mix(vCol, texture2D(uMap, vUv).rgb, uPaint); // the texture is sRGB: sampling gives linear
        #endif
        gl_FragColor = vec4(fog(twoTone(albedo, normalize(vN), 1.0), vWorld), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

// Paint a geometry with one colour as a vertex attribute, so differently coloured parts can be merged into one mesh.
// `colour` is anything THREE.Color accepts: take it from the palette by role.
export function paint(geo, colour) {
  const c = new THREE.Color(colour), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
