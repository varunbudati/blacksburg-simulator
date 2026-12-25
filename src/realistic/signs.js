// signs.js (Realistic): the names of local places on their shop fronts, in plain lettering of our own. signs-data.js
// (tools/signs.mjs) says where each board hangs and how big it is; here the letters are drawn, all of them on one
// canvas, when the first tile with a name arrives. One mesh holds the boards of the tiles that are built, lit as the
// walls are. Nothing is done from frame to frame: the shader drops what is too far to read.
import * as THREE from 'three';
import { rlMaterial } from './light.js';
import { SIGNS } from './signs-data.js';

export const FAR = 150;                 // m from the camera: further off a board is not drawn
const PPM = 192, SMALL_PPM = 96;        // canvas pixels a metre of board
const WIDE = 2048, SMALL_WIDE = 1024;   // the canvas is at most this many pixels each way
const GAP = 8;                          // px between boards on the canvas, so that a far one takes none of its neighbour
const CAP = 0.72;                       // a capital is about this share of a font's size
const MOST = 0.4, LEAST = 0.25;         // m: how high the capitals are, where they fit
const LINE = 1.15;                      // a line, in font sizes
const FAMILY = { serif: 'serif', sans: 'sans-serif' };

const font = (px, face) => `600 ${px}px ${FAMILY[face]}`;

// The lines and the font size, in pixels, of a name on a board w by h pixels, ppm of them to a metre. measure(text) is
// the text's width at a font of 1 px. The name is never squeezed or cut: it is drawn smaller, or on two lines where that
// gives larger letters and one line would be small.
export function fit(measure, name, w, h, ppm) {
  const most = (MOST * ppm) / CAP, room = 0.94 * w;
  const size = (lines) => Math.min(most, h / (lines.length * LINE), room / Math.max(...lines.map(measure)));
  let best = { lines: [name], px: size([name]) };
  if (best.px * CAP >= LEAST * ppm) return best;
  const words = name.split(' ');
  for (let k = 1; k < words.length; k++) {
    const lines = [words.slice(0, k).join(' '), words.slice(k).join(' ')], px = size(lines);
    if (px > best.px) best = { lines, px };
  }
  return best;
}

// Where each board goes on the canvas, tallest first in shelves: { width, height, ppm, cells: [[x, y, w, h]] } in the
// order of `rows`. The canvas is as high as needed, and everything is drawn smaller where that would be too high, or a
// board too wide for it: a cell cut short would stretch its letters.
export function pack(rows, small) {
  const width = small ? SMALL_WIDE : WIDE, order = rows.map((_, i) => i).sort((a, b) => rows[b].h - rows[a].h || a - b);
  for (let ppm = Math.min(small ? SMALL_PPM : PPM, ...rows.map((r) => width / r.w)); ; ppm *= 0.85) {
    const cells = [];
    let x = 0, y = 0, shelf = 0;
    for (const i of order) {
      const w = Math.round(rows[i].w * ppm), h = Math.round(rows[i].h * ppm);
      if (x + w > width) { x = 0; y += shelf + GAP; shelf = 0; }
      cells[i] = [x, y, w, h];
      x += w + GAP;
      shelf = Math.max(shelf, h);
    }
    let height = 1;
    while (height < y + shelf) height *= 2;
    if (height <= width) return { width, height, ppm, cells };
  }
}

// A colour by the name signs-data.js gives it: 'fronts.cream', 'trim.light', 'signs.dark'.
export function colourOf(style, key) {
  const [set, name] = key.split('.');
  return set === 'trim' ? style.materials.trim[name][0][0] : style[set][name];
}

// The canvas with every name on it, or null where there is no canvas to draw on.
function draw(canvas, style, rows, plan) {
  canvas.width = plan.width;
  canvas.height = plan.height;
  const g = canvas.getContext?.('2d');
  if (!g) return null;
  g.textAlign = 'center';
  rows.forEach((row, i) => {
    const [x, y, w, h] = plan.cells[i];
    if (row.board) {
      g.fillStyle = colourOf(style, row.board);
      g.fillRect(x, y, w, h);
    }
    const measure = (text) => { g.font = font(100, row.face); return g.measureText(text).width / 100; };
    const { lines, px } = fit(measure, row.name, w, h, plan.ppm);
    g.font = font(px, row.face);
    g.fillStyle = colourOf(style, `signs.${row.ink}`);
    lines.forEach((line, k) => g.fillText(line, x + w / 2, y + h / 2 + (k - (lines.length - 1) / 2) * LINE * px + (CAP / 2) * px));
  });
  return canvas;
}

function signMaterial(map) {
  return rlMaterial({
    transparent: true, premultipliedAlpha: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    uniforms: { uMap: { value: map } },
    vertexShader: /* glsl */`
      attribute vec3 aMid;
      varying vec2 vAt; varying vec3 vN, vWorld;
      void main() {
        vAt = uv; vN = normal; vWorld = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        if (distance(aMid, cameraPosition) > ${FAR.toFixed(1)}) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uMap;
      varying vec2 vAt; varying vec3 vN, vWorld;
      void main() {
        vec4 t = texture2D(uMap, vAt);
        if (t.a < 0.01) discard;
        vec3 albedo = sRGBTransferEOTF(vec4(t.rgb / t.a, 1.0)).rgb;
        gl_FragColor = vec4(rlShade(albedo, normalize(vN), vWorld, 1.0), 1.0);
        #include <colorspace_fragment>
        gl_FragColor = vec4(rlDither(gl_FragColor.rgb) * t.a, t.a);
      }`,
  });
}

// The names of the tiles in the scene. add(tile) takes the names of the tile with that key, and remove(tile) gives them
// up. `small` draws the letters at half the size, for a phone and Smooth quality.
export function createSigns({ scene, style, small = false, rows = SIGNS, canvas = () => document.createElement('canvas') }) {
  const byTile = new Map(), live = new Set(); // the keys of the tiles shown
  rows.forEach((row, i) => {
    if (!byTile.has(row.tile)) byTile.set(row.tile, []);
    byTile.get(row.tile).push(i);
  });
  let mesh, plan; // mesh: undefined until first wanted, null where no name can be drawn

  function make() {
    plan = pack(rows, small);
    const picture = draw(canvas(), style, rows, plan);
    if (!picture) return null;
    const map = new THREE.CanvasTexture(picture);
    map.flipY = false;
    map.premultiplyAlpha = true;
    map.anisotropy = small ? 4 : 8;
    const geometry = new THREE.BufferGeometry(), n = rows.length;
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['aMid', 3]]) {
      geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(4 * n * size), size));
    }
    geometry.setIndex(Array.from({ length: n }, (_, k) => [0, 1, 2, 0, 2, 3].map((j) => 4 * k + j)).flat());
    const object = new THREE.Mesh(geometry, signMaterial(map));
    object.name = 'signs';
    object.frustumCulled = false;
    scene.add(object);
    return object;
  }

  // Lays the boards of the tiles that are there into the mesh.
  function fill() {
    const shown = [...live].flatMap((tile) => byTile.get(tile)); // as shown() below
    const { position, normal, uv, aMid } = mesh.geometry.attributes;
    shown.forEach((i, k) => {
      const { at: [x, y, z], n: [nx, nz], w, h } = rows[i], [cx, cy, cw, ch] = plan.cells[i];
      // corners as seen from the street: bottom left, bottom right, top right, top left
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([s, t], c) => {
        const v = 4 * k + c;
        position.setXYZ(v, x + (nz * s * w) / 2, y + (t * h) / 2, z - (nx * s * w) / 2);
        normal.setXYZ(v, nx, 0, nz);
        uv.setXY(v, (cx + (s > 0 ? cw : 0)) / plan.width, (cy + (t < 0 ? ch : 0)) / plan.height);
        aMid.setXYZ(v, x, y, z);
      });
    });
    for (const a of [position, normal, uv, aMid]) a.needsUpdate = true;
    mesh.geometry.setDrawRange(0, 6 * shown.length);
    mesh.visible = shown.length > 0;
  }

  return {
    // the boards in the mesh, for __sim.signs()
    shown: () => [...live].flatMap((tile) => byTile.get(tile)).map((i) => rows[i]),
    add(tile) {
      if (!byTile.has(tile)) return;
      if (mesh === undefined) mesh = make();
      if (!mesh) return;
      live.add(tile);
      fill();
    },
    remove(tile) {
      if (live.delete(tile)) fill();
    },
    dispose() {
      if (!mesh) return;
      scene.remove(mesh);
      mesh.material.uniforms.uMap.value.dispose();
      mesh.material.dispose();
      mesh.geometry.dispose();
      live.clear();
      mesh = undefined;
    },
  };
}
