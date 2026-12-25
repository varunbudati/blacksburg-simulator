// mapdata.js: the map's coordinates and its picture. The transforms, the index and what the map screen lists and labels
// are pure; paintOverview draws part of overview.json on a canvas, north up, which the minimap and the map screen then
// copy from.
import { AREA_ORDER } from '../world/store.js';
import { PATH_ORDER } from '../world/ground-paint.js';

// overview.json carries no path widths: metres by kind.
const WIDTHS = { stream: 3, road: 7, mall: 7, walk: 2.5, steps: 2.5 };

// The scale and offset that centre the world bounds in a width x height box, `pad` pixels in from its edges.
export function fitTransform(worldBounds, width, height, pad) {
  const { minX, maxX, minZ, maxZ } = worldBounds;
  const scale = Math.min((width - 2 * pad) / (maxX - minX), (height - 2 * pad) / (maxZ - minZ));
  return { scale, ox: width / 2 - scale * (minX + maxX) / 2, oy: height / 2 - scale * (minZ + maxZ) / 2 };
}

// North up: +x is right and +z (south) is down.
export function worldToMap(t, x, z) {
  return [t.ox + x * t.scale, t.oy + z * t.scale];
}

export function mapToWorld(t, px, py) {
  return [(px - t.ox) / t.scale, (py - t.oy) / t.scale];
}

function trace(ctx, f, close) {
  ctx.moveTo(f[0], f[1]);
  for (let i = 2; i < f.length; i += 2) ctx.lineTo(f[i], f[i + 1]);
  if (close) ctx.closePath();
}

// The scale at which the longest side of `bounds` is `side` pixels.
export function townScale(bounds, side) {
  return side / Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ);
}

// Sorts the features into squares of `cell` metres, so that the picture round the player does not go through the whole
// town. The function it returns gives the part of the overview that touches `bounds`, in the same order.
export function indexOverview(overview, cell = 512) {
  // Calls `use` with the key of every square the box touches.
  const squares = (minX, minZ, maxX, maxZ, use) => {
    for (let i = Math.floor(minX / cell); i <= Math.floor(maxX / cell); i++) {
      for (let j = Math.floor(minZ / cell); j <= Math.floor(maxZ / cell); j++) use(`${i}_${j}`);
    }
  };
  const layer = (features, ringsOf, padOf) => {
    const boxes = [], grid = new Map();
    features.forEach((feature, n) => {
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (const f of ringsOf(feature)) {
        for (let i = 0; i < f.length; i += 2) {
          minX = Math.min(minX, f[i]); maxX = Math.max(maxX, f[i]);
          minZ = Math.min(minZ, f[i + 1]); maxZ = Math.max(maxZ, f[i + 1]);
        }
      }
      const pad = padOf(feature), box = [minX - pad, minZ - pad, maxX + pad, maxZ + pad];
      boxes.push(box);
      squares(...box, key => { if (!grid.has(key)) grid.set(key, []); grid.get(key).push(n); });
    });
    return ({ minX, maxX, minZ, maxZ }) => {
      const found = new Set();
      squares(minX, minZ, maxX, maxZ, key => { for (const n of grid.get(key) || []) found.add(n); });
      return [...found].sort((a, b) => a - b)
        .filter(n => boxes[n][0] <= maxX && boxes[n][2] >= minX && boxes[n][1] <= maxZ && boxes[n][3] >= minZ)
        .map(n => features[n]);
    };
  };
  const b = layer(overview.b, ring => [ring], () => 0);
  const p = layer(overview.p, path => [path.pts], path => WIDTHS[path.k] / 2); // a path paints half its width to each side
  const a = layer(overview.a, area => area.r, () => 0);
  return bounds => ({ ...overview, b: b(bounds), p: p(bounds), a: a(bounds) });
}

// On the picture of the whole town a screen pixel is some 20 m: its roads are drawn this wide (m) and light, or they
// are lost in the green, and the walks are left out.
const TOWN_ROAD = 30;

// The word on a pin stands clear of the player's arrow: on the other side of the pin's point from the player.
export const labelSide = (meZ, placeZ) => (meZ < placeZ ? 'below' : 'above');

// The map of `bounds` (world metres) at pxPerMetre, in the colours of the ground. A `canvas` given is painted over.
export function paintOverview(overview, palette, pxPerMetre, bounds, canvas = document.createElement('canvas'), { town = false } = {}) {
  const { minX, maxX, minZ, maxZ } = bounds;
  canvas.width = Math.round((maxX - minX) * pxPerMetre);
  canvas.height = Math.round((maxZ - minZ) * pxPerMetre);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = palette.grass;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(pxPerMetre, 0, 0, pxPerMetre, -minX * pxPerMetre, -minZ * pxPerMetre); // draw in world metres
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const areas = overview.a.filter(a => AREA_ORDER.includes(a.k)).sort((a, b) => AREA_ORDER.indexOf(a.k) - AREA_ORDER.indexOf(b.k));
  for (const area of areas) {
    ctx.fillStyle = palette[area.k];
    ctx.beginPath();
    for (const ring of area.r) trace(ctx, ring, true);
    ctx.fill('evenodd');
  }

  for (const kind of town ? ['mall', 'road'] : PATH_ORDER) {
    if (town && !overview.p.some(p => p.k === kind)) continue;
    ctx.strokeStyle = town ? palette.walk : palette[kind];
    ctx.lineWidth = Math.max(town ? TOWN_ROAD : WIDTHS[kind], 1 / pxPerMetre); // never thinner than a pixel
    ctx.beginPath();
    for (const p of overview.p) if (p.k === kind) trace(ctx, p.pts, false);
    ctx.stroke();
  }

  ctx.fillStyle = palette.building;
  ctx.strokeStyle = palette.roof; // an outline, so a building reads apart from the paving beside it
  ctx.lineWidth = 1 / pxPerMetre;
  for (const ring of overview.b) {
    ctx.beginPath();
    trace(ctx, ring, true);
    ctx.fill();
    ctx.stroke();
  }
  return canvas;
}

// Where to draw a marker that belongs at (x, y) so that it covers no pin: there if every pin centre is at least `gap`
// away, else the nearest clear spot on rings around it, trying first straight away from the closest pin.
export function clearSpot(x, y, pins, gap) {
  const clear = (px, py) => pins.every(([qx, qy]) => Math.hypot(px - qx, py - qy) >= gap);
  if (clear(x, y)) return [x, y];
  let near = pins[0];
  for (const p of pins) if (Math.hypot(x - p[0], y - p[1]) < Math.hypot(x - near[0], y - near[1])) near = p;
  const away = x === near[0] && y === near[1] ? Math.PI / 2 : Math.atan2(y - near[1], x - near[0]); // on it: go below
  for (let r = 1; r <= 4 * gap; r++) {
    for (let k = 0; k < 32; k++) {
      const a = away + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 16);
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (clear(px, py)) return [px, py];
    }
  }
  return [x, y];
}

// Where the map puts the player's arrow, in the pixels of the transform `t`: null when (x, z) is outside the view's
// `area`, else clear of the pins by `gap`. A gap of 0 is the true position.
export function arrowSpot({ minX, maxX, minZ, maxZ }, x, z, t, pins, gap) {
  if (x < minX || x > maxX || z < minZ || z > maxZ) return null;
  return clearSpot(...worldToMap(t, x, z), pins, gap);
}

// The player's arrow, centred on (x, y) and pointing `angle` radians clockwise from up. Allocates nothing.
export function drawArrow(ctx, x, y, angle, size, palette) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.lineTo(size * 0.7, size * 0.75);
  ctx.lineTo(0, size * 0.35);
  ctx.lineTo(-size * 0.7, size * 0.75);
  ctx.closePath();
  ctx.lineWidth = size * 0.3;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = palette.trim;
  ctx.stroke();
  ctx.fillStyle = palette.accent;
  ctx.fill();
  ctx.restore();
}

// ---- The places to eat and the shops (food.json), as the map screen shows them --------------------------------------

const FOOD_AREAS = [['campus', 'Campus'], ['downtown', 'Downtown'], ['north', 'North'], ['south', 'South'], ['west', 'West'], ['other', 'Other']];
const byName = (a, b) => a.name.localeCompare(b.name, 'en');

// The two lists by area: { source, areas, shops }, each [{ id, name, count, rows, spots, marks }]. A row is one place,
// { name, note, place }, or a building of several, { name, count, rows }. `spots` are where the places are, for the
// picture's bounds; `marks` are its dots with their words, a building's first. `place` is what the game travels to.
export function foodList(food) {
  const date = new Date(food.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return { source: `From OpenStreetMap, ${date}`, areas: byArea(food.spots, 'food'), shops: byArea(food.shops ?? [], 'shop') };
}

function byArea(rowsOfFile, prefix) {
  const all = rowsOfFile.map(([name, kind, area, where, x, z, ax, az, yaw, group], i) => (
    { name, kind, area, where, x, z, group, place: { id: `${prefix}-${i}`, name, at: { x: ax, z: az, yaw } } }));
  const mean = (list, key) => list.reduce((sum, s) => sum + s[key], 0) / list.length;
  return FOOD_AREAS.map(([id, name]) => {
    const spots = all.filter(s => s.area === id);
    const groups = new Map(), alone = [];
    for (const s of spots) {
      if (!s.group) alone.push(s);
      else if (groups.has(s.group)) groups.get(s.group).push(s);
      else groups.set(s.group, [s]);
    }
    const row = (s, where) => ({ name: s.name, note: where ? `${s.kind}, ${where}` : s.kind, place: s.place });
    const rows = [
      ...alone.map(s => row(s, s.where)),
      ...[...groups].map(([building, list]) => ({ name: building, count: list.length, rows: list.map(s => row(s, '')).sort(byName) })),
    ].sort(byName);
    const marks = [
      ...[...groups].map(([building, list]) => ({ name: building, x: mean(list, 'x'), z: mean(list, 'z') })).sort(byName),
      ...[...alone].sort(byName).map(({ name, x, z }) => ({ name, x, z })),
    ];
    return { id, name, count: spots.length, rows, spots, marks };
  }).filter(a => a.count);
}

const LEAST = 300; // metres: the smallest picture of an area's places

// The box of `aspect` (width over depth, 1 or more) that holds the spots with a tenth to spare on each side. Square
// beside the list, as the first view is, so that the map screen keeps its layout when an area is opened.
export function groupBounds(spots, aspect = 1, frame) {
  const xs = spots.map(s => s.x), zs = spots.map(s => s.z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const depth = Math.max(LEAST, 1.2 * (z1 - z0), (1.2 * (x1 - x0)) / aspect), width = depth * aspect;
  let minX = (x0 + x1) / 2 - width / 2, minZ = (z0 + z1) / 2 - depth / 2;
  // spots well inside `frame` get a picture inside it too, where it fits: past the campus square the photo is soft
  const x = 0.03 * width, z = 0.03 * depth;
  if (frame && width <= frame.maxX - frame.minX && depth <= frame.maxZ - frame.minZ
    && x0 - x >= frame.minX && x1 + x <= frame.maxX && z0 - z >= frame.minZ && z1 + z <= frame.maxZ) {
    minX = Math.min(Math.max(minX, frame.minX), frame.maxX - width);
    minZ = Math.min(Math.max(minZ, frame.minZ), frame.maxZ - depth);
  }
  return { minX, maxX: minX + width, minZ, maxZ: minZ + depth };
}

export const DOT = 3; // half the side of the square a dot takes, in CSS pixels
const overlaps = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

// Where to write the word of each dot: [{ x, y, w, h }] -> [[left, top] | null], in the order given. Right of the dot,
// else left, above or below, inside width x height and clear of every dot, of the words before it and of the boxes in
// `taken` ([left, top, w, h]). null leaves the dot alone. `unit` is the canvas's pixels to a CSS pixel.
export function placeLabels(items, width, height, taken = [], unit = 1) {
  const dot = DOT * unit, gap = 2 * dot;
  const boxes = [...taken, ...items.map(({ x, y }) => [x - dot, y - dot, 2 * dot, 2 * dot])];
  return items.map(({ x, y, w, h }) => {
    const spots = [[x + gap, y - h / 2], [x - gap - w, y - h / 2], [x - w / 2, y - gap - h], [x - w / 2, y + gap]];
    const at = spots.find(([left, top]) => left >= 0 && top >= 0 && left + w <= width && top + h <= height
      && boxes.every(box => !overlaps([left, top, w, h], box)));
    if (!at) return null;
    boxes.push([...at, w, h]);
    return at;
  });
}
