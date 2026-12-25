// people.js: draws the crowd's arrays, one instanced mesh for each level of detail. The figure is posed and coloured in
// the vertex shader, which both looks share; a look brings its own light (Classic's is here).
import * as THREE from 'three';
import { U, LIGHT, FOG } from './look.js';
import { figure } from './people-mesh.js';
import { BODY, LOOK } from '../shared/people-look.js';
import { walkTable, footTable } from '../shared/people-gait.js';
import { PEOPLE } from '../shared/crowd.js';

const NEAR_TO = 15, MID_TO = 40; // m from the camera: where a level hands over to the next
const BAND = 2;                  // m over which both are drawn, each in its own share of the pixels
const HOLD = 1;                  // m: a walker keeps its slot until another is this much nearer
const TOO_CLOSE = 0.6;           // m: nobody is drawn round the camera
const STRIDE = 16;               // numbers an instance: aPlace, aMove, aLook, aRest
const STEEPEST = 0.7;            // rise over run that a soft spot is tilted to

// uColour holds these lists of palette.people one after another, then the eyes.
const COLOURS = [['skin', LOOK.skin], ['hair', LOOK.hair], ['top', LOOK.top], ['trousers', LOOK.trousers], ['shoes', 3], ['bag', 3]];
const AT = {};
let count = 0;
for (const [name, n] of COLOURS) { AT[name] = count; count += n; }
AT.eyes = count++;

// The screen door: a walker or a level of detail that is partly there is drawn in that share of a fixed pattern of pixels.
// vDoor is the part of 0..1 it draws, so that two levels of one walker never draw the same pixel.
export const DOOR = /* glsl */`
varying vec2 vDoor;
float bayer(vec2 a) { a = floor(a); return fract(a.x * 0.5 + a.y * a.y * 0.75); }
void door() {
  float t = bayer(0.5 * gl_FragCoord.xy) * 0.25 + bayer(gl_FragCoord.xy) + 0.03125;
  if (t < vDoor.x || t >= vDoor.y) discard;
}`;

const g = (v) => v.toFixed(4);

// people-look.js's rules, on the graphics card.
const vertexShader = /* glsl */`
attribute float aPart, aRole, aOpt;
attribute vec4 aPlace;                 // x, y, z, yaw
attribute vec4 aMove;                  // phase, amp, height, width
attribute vec4 aLook;                  // skin, hair, head, top
attribute vec4 aRest;                  // trousers, the bits, and the screen door's two ends
uniform vec4 uPose[32];                // hip, knee, shoulder, hip height
uniform float uFoot[32];
uniform vec3 uColour[${count}];
varying vec3 vCol, vN, vWorld;
varying vec2 vDoor;

vec3 swing(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x, v.y * c - v.z * s, v.z * c + v.y * s); }

void row(float phase, out vec4 pose, out float foot) {
  float t = fract(phase) * 32.0, f = fract(t);
  int i = int(t) % 32, j = (i + 1) % 32;
  pose = mix(uPose[i], uPose[j], f);
  foot = mix(uFoot[i], uFoot[j], f);
}

void main() {
  int part = int(aPart + 0.5), opt = int(aOpt + 0.5), bits = int(aRest.y + 0.5), role = int(aRole + 0.5);
  bool worn = opt == 0 || (opt == 8 ? (bits & 1) != 0 : opt == 9 ? (bits & 2) != 0 : opt >= 10 ? opt - 10 == bits >> 2
    : opt - 1 == int(aLook.z + 0.5));
  vec3 p = position, n = normal;
  float amp = aMove.y;
  vec4 pose; float foot;
  row(aMove.x, pose, foot);
  float rise = mix(${g(BODY.hipY)}, pose.w, amp * amp) - ${g(BODY.hipY)}; // amp twice here and on the sole: see people-gait.js
  if (part >= 2) {
    bool right = (part >= 5 && part <= 7) || part >= 10;
    if (right) row(aMove.x + 0.5, pose, foot);
    if (part < 8) {
      vec3 hip = vec3(0.0, ${g(BODY.hipY)}, 0.0), knee = vec3(0.0, ${g(BODY.kneeY)}, 0.0), ankle = vec3(0.0, ${g(BODY.ankleY)}, 0.0);
      float thigh = pose.x * amp, shin = (pose.x - pose.y) * amp;
      int joint = (part - 2) % 3;
      if (joint == 0) { p = hip + swing(p - hip, thigh); n = swing(n, thigh); }
      else {
        vec3 k = hip + swing(knee - hip, thigh);
        if (joint == 1) { p = k + swing(p - knee, shin); n = swing(n, shin); }
        else { float sole = foot * amp * amp; p = k + swing(ankle - knee, shin) + swing(p - ankle, sole); n = swing(n, sole); }
      }
    } else {
      vec3 shoulder = vec3(0.0, ${g(BODY.shoulderY)}, 0.0), elbow = vec3(0.0, ${g(BODY.elbowY)}, 0.0);
      float upper = pose.z * amp, fore = upper + ${g(BODY.elbow)};
      if (part == 8 || part == 10) { p = shoulder + swing(p - shoulder, upper); n = swing(n, upper); }
      else { p = shoulder + swing(elbow - shoulder, upper) + swing(p - elbow, fore); n = swing(n, fore); }
    }
  }
  p.y += rise;
  p *= vec3(aMove.w, 1.0, 1.0) * aMove.z;
  n.x /= aMove.w;
  float c = cos(aPlace.w), s = sin(aPlace.w);
  vec4 wp = modelMatrix * vec4(aPlace.xyz + vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c), 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * vec3(n.x * c - n.z * s, n.y, n.x * s + n.z * c));
  int skin = int(aLook.x + 0.5);
  int colour = role == 0 ? ${AT.skin} + skin
    : role == 1 ? ${AT.hair} + int(aLook.y + 0.5)
    : role == 2 ? ${AT.top} + int(aLook.w + 0.5)
    : role == 3 ? ${AT.trousers} + int(aRest.x + 0.5)
    : role == 4 ? ${AT.shoes} + ((bits & 2) != 0 ? 2 : skin % 2)
    : role == 5 ? ${AT.bag} + (int(aLook.w + 0.5) + int(aLook.y + 0.5)) % 3
    : ${AT.eyes};
  vCol = uColour[colour];
  vDoor = aRest.zw;
  gl_Position = worn ? projectionMatrix * viewMatrix * wp : vec4(0.0, 0.0, 2.0, 1.0); // what is not worn is clipped away
}`;

function classicMaterial(uniforms, vertexShader) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, ...uniforms },
    vertexShader,
    fragmentShader: /* glsl */`${LIGHT}${FOG}
      varying vec3 vCol, vN, vWorld;
      ${DOOR}
      void main() {
        door();
        gl_FragColor = vec4(fog(twoTone(vCol, normalize(vN), 1.0), vWorld), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

function makeUniforms(palette) {
  const walk = walkTable(), foot = footTable();
  const colours = COLOURS.flatMap(([name]) => palette.people[name]).concat(palette.people.eyes);
  return {
    uPose: { value: Array.from({ length: 32 }, (_, i) => new THREE.Vector4().fromArray(walk, 4 * i)) },
    uFoot: { value: foot },
    uColour: { value: colours.map((c) => new THREE.Color(c)) },
  };
}

// One level: the figure's own attributes, and `capacity` instances filled from the front each frame.
function makeLevel(shape, material, capacity) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = shape.index;
  for (const [name, attribute] of Object.entries(shape.attributes)) geometry.setAttribute(name, attribute);
  const data = new Float32Array(STRIDE * capacity);
  const buffer = new THREE.InstancedInterleavedBuffer(data, STRIDE);
  buffer.setUsage(THREE.DynamicDrawUsage);
  ['aPlace', 'aMove', 'aLook', 'aRest'].forEach((name, i) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, 4 * i)));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return { mesh, geometry, buffer, data, capacity, n: 0, range: { start: 0, count: 0 } };
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// createPeople({ crowd, palette, makeMaterial, spot, near, mid }) -> { object: Group, update(camera), dispose() }
//   crowd         read only (crowd.js)
//   palette       the style's colours
//   makeMaterial  (uniforms, vertexShader) -> material, for a look with its own light; without it, Classic's: mid and far only
//   spot          what peopleSpot (realistic/people.js) made, or nothing
//   near, mid     how many walkers may be drawn at those levels (quality.js); the rest fall to the next
//   shape         level -> geometry, in place of people-mesh.js's figure (for tests)
export function createPeople({ crowd, palette, makeMaterial, spot, near, mid, shape = figure }) {
  const cap = crowd.x.length;
  const material = (makeMaterial ?? classicMaterial)(makeUniforms(palette), vertexShader);
  const close = makeMaterial ? makeLevel(shape(0), material, near) : null;
  const middle = makeLevel(shape(1), material, mid), far = makeLevel(shape(2), material, cap);
  const levels = close ? [close, middle, far] : [middle, far];
  const object = new THREE.Group();
  object.name = 'people';
  for (const level of levels) object.add(level.mesh);
  if (spot) object.add(spot.object);

  // the visible walkers of this frame by place: where each is drawn, how far off, and their order, nearest first
  const at = new Float64Array(5 * cap), key = new Float64Array(cap), order = new Int32Array(cap);
  // kept from frame to frame by place; a place may get another walker, which its height tells
  const who = new Float32Array(cap), held = new Uint8Array(cap), slope = new Float32Array(2 * cap);
  const frustum = new THREE.Frustum(), matrix = new THREE.Matrix4(), sphere = new THREE.Sphere();

  function put(level, i, lo, hi) {
    const d = level.data, o = STRIDE * level.n++, j = 6 * i, look = crowd.look;
    const x = at[5 * i], y = at[5 * i + 1], z = at[5 * i + 2];
    const turn = crowd.yaw[i] - crowd.pyaw[i], back = (1 - crowd.alpha) / (2 * PEOPLE.stepLen * crowd.height[i]);
    d[o] = x; d[o + 1] = y; d[o + 2] = z;
    d[o + 3] = crowd.pyaw[i] + (turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI))) * crowd.alpha;
    // the phase goes by distance, so it is taken back with the place, or the feet would slide between steps
    const dx = crowd.x[i] - crowd.px[i], dz = crowd.z[i] - crowd.pz[i];
    d[o + 4] = crowd.phase[i] - back * Math.sqrt(dx * dx + dz * dz);
    d[o + 5] = crowd.amp[i]; d[o + 6] = crowd.height[i]; d[o + 7] = crowd.width[i];
    d[o + 8] = look[j]; d[o + 9] = look[j + 1]; d[o + 10] = look[j + 2]; d[o + 11] = look[j + 3];
    d[o + 12] = look[j + 4]; d[o + 13] = look[j + 5]; d[o + 14] = lo; d[o + 15] = hi;
  }

  function update(camera) {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const eye = camera.position, a = crowd.alpha;
    let seen = 0;
    for (let i = 0; i < crowd.count; i++) {
      if (!(crowd.fade[i] > 0)) continue;
      const x = crowd.px[i] + (crowd.x[i] - crowd.px[i]) * a, y = crowd.py[i] + (crowd.y[i] - crowd.py[i]) * a;
      const z = crowd.pz[i] + (crowd.z[i] - crowd.pz[i]) * a, h = crowd.height[i];
      sphere.center.set(x, y + h / 2, z);
      sphere.radius = 0.65 * h;
      if (!frustum.intersectsSphere(sphere)) continue;
      const dx = x - eye.x, dz = z - eye.z, flat = dx * dx + dz * dz;
      if (flat < TOO_CLOSE * TOO_CLOSE && eye.y > y - TOO_CLOSE && eye.y < y + h + TOO_CLOSE) continue;
      const up = y + h / 2 - eye.y, d = Math.sqrt(flat + up * up);
      if (who[i] !== h) { who[i] = h; held[i] = 2; slope[2 * i] = slope[2 * i + 1] = 0; }
      at[5 * i] = x; at[5 * i + 1] = y; at[5 * i + 2] = z; at[5 * i + 3] = d; at[5 * i + 4] = Math.min(1, crowd.fade[i]);
      // the ground's slope along the way walked, which the spot lies on; standing, it keeps the last
      const sx = crowd.x[i] - crowd.px[i], sz = crowd.z[i] - crowd.pz[i], run = sx * sx + sz * sz;
      if (run > 1e-5) {
        const grade = clamp((crowd.y[i] - crowd.py[i]) / Math.sqrt(run), -STEEPEST, STEEPEST) / Math.sqrt(run);
        slope[2 * i] = sx * grade; slope[2 * i + 1] = sz * grade;
      }
      const rank = d - (2 - held[i]) * HOLD;
      let k = seen++;
      for (; k > 0 && key[k - 1] > rank; k--) { key[k] = key[k - 1]; order[k] = order[k - 1]; }
      key[k] = rank; order[k] = i;
    }

    for (const level of levels) level.n = 0;
    for (let k = 0; k < seen; k++) {
      const i = order[k], d = at[5 * i + 3], fade = at[5 * i + 4];
      // shares of the walker for the near and far levels; the middle one has the rest
      let n = close ? clamp((NEAR_TO + BAND / 2 - d) / BAND, 0, 1) : 0, f = clamp((d - MID_TO + BAND / 2) / BAND, 0, 1);
      if (n > 0 && close.n >= close.capacity) n = 0;
      let m = 1 - n - f;
      if (m > 0 && middle.n >= middle.capacity) { f += m; m = 0; }
      held[i] = n > 0 ? 0 : m > 0 ? 1 : 2;
      const first = n * fade, second = f > 0 ? (n + m) * fade : fade;
      if (n > 0) put(close, i, 0, first);
      if (m > 0) put(middle, i, first, second);
      if (f > 0) put(far, i, second, fade);
      spot?.set(k, at[5 * i], at[5 * i + 1], at[5 * i + 2], fade, slope[2 * i], slope[2 * i + 1], crowd.height[i]);
    }
    for (const level of levels) {
      level.geometry.instanceCount = level.n;
      level.mesh.visible = level.n > 0;
      if (!level.n) continue;
      level.range.count = STRIDE * level.n;
      level.buffer.updateRanges[0] = level.range;
      level.buffer.needsUpdate = true;
    }
    spot?.commit(seen);
  }

  return {
    object,
    update,
    dispose() {
      for (const level of levels) level.geometry.dispose();
      material.dispose();
      spot?.dispose();
    },
  };
}
