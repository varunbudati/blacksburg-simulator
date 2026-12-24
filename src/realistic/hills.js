// hills.js (Realistic): the distant land: the material of the far terrain and boxes, the material of the floor disc,
// and the wooded hills on the horizon. The hills are invented scenery, round the baked area, until the town is baked.
import * as THREE from 'three';
import { rlMaterial } from './light.js';
import { COVER_KINDS } from '../world/store.js';

const vertexShader = /* glsl */`
#ifdef HILLS
attribute float aFar, aWood;
varying float vFar, vWood;
#endif
varying vec3 vCol, vN, vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz; vCol = color;
  vN = normalize(mat3(modelMatrix) * normal);
  #ifdef HILLS
  vFar = aFar; vWood = aWood;
  #endif
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

// No shadow lookup, and the haze stops short of the sky's colour, so that a ridge stays darker than the sky behind it.
// Woods are seen as tree tops: their colour is mottled with crowns and clumps of crowns and their normal tipped, or
// they would be flat green. The hills (`hills`) grow bluer with distance; their inner edge is drawn exactly as the far
// land beside it.
export function farMaterial(style, hills = false) {
  const linear = hex => ({ value: new THREE.Color(hex) });
  const warm = style.foliage.warm;
  return rlMaterial({
    vertexColors: true,
    defines: hills ? { HILLS: 1 } : {},
    uniforms: {
      uCanopy: linear(style.farCover.wood), uWarmA: linear(warm[0]), uWarmB: linear(warm[1]),
      uWall: linear(style.palette.wall), uSlate: linear(style.materials.roof.slate[0][0]),
    },
    vertexShader,
    fragmentShader: /* glsl */`
      uniform vec3 uCanopy, uWarmA, uWarmB, uWall, uSlate;
      #ifdef HILLS
      varying float vFar, vWood;
      #endif
      varying vec3 vCol, vN, vWorld;
      void main() {
        vec3 n = normalize(vN), col = vCol;
        #ifdef HILLS
        float wood = vWood, far = vFar;
        #else
        float wood = 1.0 - smoothstep(0.01, 0.06, distance(col, uCanopy)), far = 0.0;
        // a level face in the wall colour is the top of a plain box: slate, not stone
        col = mix(col, uSlate, step(0.99, n.y) * (1.0 - step(0.02, distance(col, uWall))));
        #endif
        vec3 clump = texture(uNoise, vWorld.xz / 232.0).rgb - 0.5, crown = texture(uNoise, vWorld.xz / 74.0 + 0.37).rgb - 0.5;
        col *= 1.0 + wood * clamp(clump.r * 1.1 + crown.g * 1.6, -0.55, 0.7);
        col = mix(col, mix(uWarmA, uWarmB, step(0.12, crown.b)) * 0.45, wood * 0.45 * smoothstep(0.09, 0.22, clump.g + crown.r * 0.5));
        n = normalize(n + wood * vec3(crown.r, 0.0, crown.b) * 1.8);
        vec3 c = rlLit(col, n, 1.0, 1.0);
        // haze as rlFinishCapped, and on the far ridges more of it, toward the blue of the sky overhead
        vec3 v = vWorld - cameraPosition;
        float d = length(v), f = min(1.0 - exp(-uHaze.x * max(d - uHaze.y, 0.0)), mix(0.6, 0.7, far));
        vec3 air = mix(rlHaze(v / max(d, 1e-3)), uZenith, 0.5 * far);
        gl_FragColor = vec4(rlTone(mix(c, air, f)), 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
      }`,
  });
}

// The disc below everything is haze and nothing else: with sunlight on it, it would show as a pale ring.
export function floorMaterial() {
  return rlMaterial({
    vertexColors: true,
    vertexShader,
    fragmentShader: /* glsl */`
      varying vec3 vWorld;
      void main() {
        gl_FragColor = vec4(rlTone(rlHaze(vWorld - cameraPosition)), 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
      }`,
  });
}

// ---- The ring of hills ------------------------------------------------------------------------------------------------

const STEP = 16;   // m between points round the area's edge, as the coarse land's grid
const HANG = 6;    // the edge row hangs this far down: a near tile's finer heights may dip below the coarse ones
const OUT = [200, 420, 700, 1100, 1350, 1850]; // m beyond the edge: a low foothill line, a dip, the ridge, its back

// Seeded noise round the circle, 0 to 1, the same at u and u + 1.
function ringNoise(seed, cells) {
  const grid = [];
  for (let i = 0, s = seed; i < cells; i++) { s = (s * 16807 + 12345) % 2147483647; grid.push(s / 2147483647); }
  return u => {
    const at = u * cells, i = Math.floor(at), t = at - i, k = t * t * (3 - 2 * t);
    return grid[((i % cells) + cells) % cells] * (1 - k) + grid[(i + 1) % cells] * k;
  };
}
const ridge = seed => {
  const a = ringNoise(seed, 11), b = ringNoise(seed + 1, 23), c = ringNoise(seed + 2, 53);
  return u => a(u) * 0.6 + b(u) * 0.3 + c(u) * 0.1;
};

export function buildHills(store, style) {
  const { minX, maxX, minZ, maxZ } = store.worldBounds;
  // once round the edge, clockwise seen from above
  const rim = [];
  for (let x = minX; x < maxX; x += STEP) rim.push([x, minZ]);
  for (let z = minZ; z < maxZ; z += STEP) rim.push([maxX, z]);
  for (let x = maxX; x > minX; x -= STEP) rim.push([x, maxZ]);
  for (let z = maxZ; z > minZ; z -= STEP) rim.push([minX, z]);
  const n = rim.length, cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2, half = Math.min(maxX - minX, maxZ - minZ) / 2;
  const heights = rim.map(([x, z]) => store.farHeightAt(x, z));
  const mean = heights.reduce((s, h) => s + h, 0) / n;

  const colours = { ...style.palette, ...style.farCover };
  const canopy = new THREE.Color(colours.wood), colour = new THREE.Color();
  const { nx, x0, z0, step, cover } = store.far;

  const crest = ridge(11), foot = ridge(23), dip = ridge(37), jitter = ridge(51), away = ringNoise(67, 9);
  const rows = OUT.length + 2;
  const pos = new Float32Array(rows * n * 3), col = new Float32Array(rows * n * 3);
  const far = new Float32Array(rows * n), wood = new Float32Array(rows * n);

  for (let row = 0; row < rows; row++) {
    const out = row < 2 ? 0 : OUT[row - 2];
    for (let i = 0; i < n; i++) {
      const [ex, ez] = rim[i], k = row * n + i;
      const dx = ex - cx, dz = ez - cz, r = Math.hypot(dx, dz);
      // the angle round the middle, so that the noise has no seam and does not bunch at the corners
      const u = Math.atan2(dz, dx) / (2 * Math.PI) + 0.5;
      // Outer rows leave the square of the area for a rounder line, and wander in and out.
      const radius = out ? Math.max(r + out * 0.7, half + out * 1.05) + (away(u) - 0.5) * 0.45 * out : r;
      const x = cx + dx / r * radius, z = cz + dz / r * radius;
      // the land's own height at the edge, easing into one level for the far ridge
      const base = heights[i] + (mean - heights[i]) * Math.min(out / 900, 1);
      const high = 80 + 320 * Math.max(0, crest(u) - 0.2), low = 10 + 110 * Math.max(0, foot(u) - 0.25);
      const rise = [0, low * 0.45, low, low * 0.35 + 25 * dip(u), high * 0.74, high, -40][row < 2 ? 0 : row - 1];
      const rough = row === 3 || row === 6 ? (jitter((u * 6) % 1) - 0.5) * 22 + ((i * 7919) % 13 - 6) * 1.1 : 0;
      pos.set([x, row === 0 ? heights[i] - HANG : base + rise + rough, z], k * 3);

      // The edge is wood or grass as the land beside it is, and beyond is wood. No other colour: the next row is far out,
      // and a car park or roof at the edge would be stretched all the way there.
      const at = Math.round((ez - z0) / step) * nx + Math.round((ex - x0) / step);
      const kind = row < 2 ? COVER_KINDS[cover?.[at] ?? 0] : 'wood';
      colour.set(kind === 'pitch' ? colours.pitch : colours.grass);
      if (kind === 'wood') colour.copy(canopy);
      col.set([colour.r, colour.g, colour.b], k * 3);
      wood[k] = kind === 'wood' ? 1 : 0;
      far[k] = THREE.MathUtils.smoothstep(out, 150, 1100);
    }
  }

  const index = new Uint32Array((rows - 1) * n * 6);
  let w = 0;
  for (let row = 0; row < rows - 1; row++) {
    for (let i = 0; i < n; i++) {
      const a = row * n + i, b = row * n + (i + 1) % n, c = a + n, d = b + n;
      index.set([a, b, c, c, b, d], w);
      w += 6;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geometry.setAttribute('aFar', new THREE.BufferAttribute(far, 1));
  geometry.setAttribute('aWood', new THREE.BufferAttribute(wood, 1));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, farMaterial(style, true));
  mesh.frustumCulled = false; // it is all round the player
  return mesh;
}
