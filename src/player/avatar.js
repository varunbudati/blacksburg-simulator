// avatar.js: the player's body, an original low-poly figure of boxes and two small spheres, about 1.7 m tall, in one
// mesh and so one draw call. The top is the style's accent (maroon in the first style) and the trim its second accent
// (orange); the trousers, skin and shoes come from the roles cloth, skin and shoe, and the socks from trim, so a new style recolours the figure
// without a change here. No logo, no lettering.
//
// The limbs move without rebuilding anything: every vertex carries which part it belongs to (aPart) and the joint it
// turns about (aPivot), and the vertex shader swings the part by an angle held in a uniform. limbPose() is the pure
// function that turns the walk phase into those angles, so tests can check it without a GPU.
import * as THREE from 'three';
import { U, LIGHT, FOG } from '../world/look.js';

export const LEG = 0.85;          // hip height: the legs hang this long
const ARM_RATIO = 0.75;           // the arm swings this fraction of the leg's angle
const CLEARANCE = 0.1;            // how high the swinging foot lifts
const MAX_BOB = 0.1;              // the hip never drops more than this; at long strides the feet leave the ground at the ends of a step, as in a run

const smooth = s => s * s * (3 - 2 * s);

// A leg's forward offset of the foot from the hip, as a fraction of half a step, at cycle position u in [0, 1): a stance
// half where the foot sweeps back at a steady rate (so it holds still against the ground as the body moves over it),
// then a swing half where it comes forward. The leg's angle is asin(k * this).
function legReach(u) {
  return u < 0.5 ? 1 - 4 * u : -1 + 2 * smooth((u - 0.5) * 2);
}

// The height the swinging foot is lifted to clear the ground (module scope, so limbPose creates no closure).
function liftOf(u, t, cs, amp) {
  return u < 0.5 ? 0 : Math.max(0, LEG * (Math.cos(t) - cs)) + CLEARANCE * amp * Math.sin(Math.PI * (u - 0.5) * 2);
}

// The limb pose for a walk phase (one cycle = two steps) when each step is `stride` metres long (state.step: 0 for
// standing still). Each leg swings by asin(stride / (2 * LEG)) each way, so the foot that is on the
// ground moves back as fast as the body moves forward. Writes into out: legL, legR, armL, armR (radians, forward
// positive); bob (the figure's change in height); footFL/footFR (how far each foot is ahead of the hip, m);
// footYL/footYR (each foot's height above the ground); liftL/liftR (the extra height the shader gives a swinging leg);
// plantedL/plantedR (true while that foot is the one on the ground). No allocation.
export function limbPose(out, phase, stride) {
  const k = Math.min(Math.max(stride, 0) / (2 * LEG), 0.9);
  const uL = phase - Math.floor(phase), uR = (phase + 0.5) - Math.floor(phase + 0.5);
  const tL = Math.asin(k * legReach(uL)), tR = Math.asin(k * legReach(uR));
  const stance = uL < 0.5 ? tL : tR; // the planted leg
  const cs = Math.cos(stance);
  const amp = k * 2; // 0 still ... about 1 at a walking step; scales the foot lift
  out.legL = tL; out.legR = tR;
  out.armL = -ARM_RATIO * Math.asin(k) * Math.cos(2 * Math.PI * uL);
  out.armR = -out.armL;
  out.bob = Math.max(LEG * (cs - 1), -MAX_BOB); // the hip drops as the planted leg leans, so its foot stays on the ground
  out.liftL = liftOf(uL, tL, cs, Math.min(amp, 1)); out.liftR = liftOf(uR, tR, cs, Math.min(amp, 1));
  out.plantedL = uL < 0.5; out.plantedR = uR < 0.5;
  out.footFL = LEG * Math.sin(tL); out.footFR = LEG * Math.sin(tR);
  out.footYL = LEG + out.bob - LEG * Math.cos(tL) + out.liftL;
  out.footYR = LEG + out.bob - LEG * Math.cos(tR) + out.liftR;
  return out;
}

const PART = { BODY: 0, LEG_L: 1, LEG_R: 2, ARM_L: 3, ARM_R: 4 };

// Merge boxes and spheres into one geometry with per-vertex colour, part and pivot.
function figure(p) {
  const pos = [], nor = [], col = [], part = [], piv = [];
  const c = new THREE.Color();
  const add = (geo, colour, id, pivot, x, y, z) => {
    const g = geo.toNonIndexed();
    const P = g.attributes.position, N = g.attributes.normal;
    c.set(colour);
    for (let i = 0; i < P.count; i++) {
      pos.push(P.getX(i) + x, P.getY(i) + y, P.getZ(i) + z);
      nor.push(N.getX(i), N.getY(i), N.getZ(i));
      col.push(c.r, c.g, c.b);
      part.push(id);
      piv.push(pivot[0], pivot[1], pivot[2]);
    }
    g.dispose(); geo.dispose();
  };
  const box = (w, h, d, colour, id, pivot, x, y, z) => add(new THREE.BoxGeometry(w, h, d), colour, id, pivot, x, y, z);
  const still = [0, 0, 0];

  // torso, hem in the trim colour, neck, head, cap with its brim (the front is -z)
  box(0.44, 0.5, 0.24, p.accent, PART.BODY, still, 0, 1.15, 0);
  box(0.46, 0.06, 0.26, p.accent2, PART.BODY, still, 0, 0.9, 0);
  add(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 8), p.skin, PART.BODY, still, 0, 1.43, 0);
  add(new THREE.SphereGeometry(0.115, 10, 8), p.skin, PART.BODY, still, 0, 1.55, 0);
  add(new THREE.SphereGeometry(0.13, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), p.accent, PART.BODY, still, 0, 1.57, 0);
  box(0.18, 0.025, 0.12, p.accent2, PART.BODY, still, 0, 1.585, -0.15);

  for (const side of [-1, 1]) {
    const leg = side < 0 ? PART.LEG_L : PART.LEG_R, hip = [side * 0.1, LEG, 0];
    box(0.15, 0.6, 0.17, p.cloth, leg, hip, side * 0.1, 0.55, 0);        // trousers
    box(0.165, 0.05, 0.185, p.accent2, leg, hip, side * 0.1, 0.225, 0); // cuff
    box(0.12, 0.13, 0.14, p.trim, leg, hip, side * 0.1, 0.135, 0);      // sock (the trim role: a pale cloth)
    box(0.15, 0.07, 0.27, p.shoe, leg, hip, side * 0.1, 0.035, -0.05); // shoe
    const arm = side < 0 ? PART.ARM_L : PART.ARM_R, shoulder = [side * 0.275, 1.37, 0];
    box(0.11, 0.28, 0.13, p.accent, arm, shoulder, side * 0.275, 1.23, 0);   // sleeve
    box(0.12, 0.04, 0.14, p.accent2, arm, shoulder, side * 0.275, 1.09, 0);  // cuff
    box(0.09, 0.2, 0.1, p.skin, arm, shoulder, side * 0.275, 0.97, 0);   // forearm and hand
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  geo.setAttribute('aPivot', new THREE.Float32BufferAttribute(piv, 3));
  geo.computeBoundingSphere();
  geo.boundingSphere.radius += 0.3; // the swinging limbs and the lifted foot stay inside
  return geo;
}

function limbMaterial(uAng, uLift) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uAng, uLift },
    vertexColors: true,
    vertexShader: /* glsl */`
      attribute float aPart; attribute vec3 aPivot;
      uniform vec4 uAng; uniform vec3 uLift;
      varying vec3 vCol, vN, vWorld;
      void main() {
        vec3 p = position, n = normal;
        if (aPart > 0.5) {
          float a = aPart < 1.5 ? uAng.x : aPart < 2.5 ? uAng.y : aPart < 3.5 ? uAng.z : uAng.w;
          float c = cos(a), s = sin(a);
          vec3 r = p - aPivot;
          p = aPivot + vec3(r.x, r.y * c - r.z * s, r.z * c + r.y * s);
          n = vec3(n.x, n.y * c - n.z * s, n.z * c + n.y * s);
          if (aPart < 2.5) p.y += aPart < 1.5 ? uLift.x : uLift.y;
        }
        p.y += uLift.z;
        vCol = color;
        vec4 wp = modelMatrix * vec4(p, 1.0); vWorld = wp.xyz;
        vN = normalize(mat3(modelMatrix) * n);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`${LIGHT}${FOG}
      varying vec3 vCol, vN, vWorld;
      void main() {
        gl_FragColor = vec4(fog(twoTone(vCol, normalize(vN), 1.0), vWorld), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

// buildAvatar(palette) -> { object, update(state) }. The object stands on the ground at (state.x, state.y, state.z) and
// faces state.yaw; update() moves it and swings the limbs by state.phase, with no allocation.
export function buildAvatar(palette) {
  const uAng = { value: new THREE.Vector4() }, uLift = { value: new THREE.Vector3() };
  const mesh = new THREE.Mesh(figure(palette), limbMaterial(uAng, uLift));
  const object = new THREE.Group();
  object.add(mesh);
  const pose = {};
  return {
    object,
    // yaw is clockwise from north seen from above; three's rotation.y is counter-clockwise, hence the sign.
    update(state) {
      object.position.set(state.x, state.y, state.z);
      object.rotation.y = -state.yaw;
      limbPose(pose, state.phase, state.step || 0);
      uAng.value.set(pose.legL, pose.legR, pose.armL, pose.armR);
      uLift.value.set(pose.liftL, pose.liftR, pose.bob);
    },
  };
}
