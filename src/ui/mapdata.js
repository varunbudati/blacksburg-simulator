// mapdata.js: the map's coordinates and its picture. The transforms are pure; paintOverview draws overview.json on a
// canvas once, north up, which the minimap and the map screen then copy from.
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

// The whole map at pxPerMetre, in the colours of the ground. `bounds` is the area the canvas covers, in world metres.
export function paintOverview(overview, palette, pxPerMetre, bounds) {
  const { minX, maxX, minZ, maxZ } = bounds;
  const canvas = document.createElement('canvas');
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

  for (const kind of PATH_ORDER) {
    ctx.strokeStyle = palette[kind];
    ctx.lineWidth = Math.max(WIDTHS[kind], 1 / pxPerMetre); // never thinner than a pixel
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
