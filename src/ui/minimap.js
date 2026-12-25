// minimap.js: the round map at the top left, turned so the view direction is up. It copies from a picture of the ground
// round the player that paintOverview made, and a redraw allocates nothing.
import { drawArrow } from './mapdata.js';

const SIZE = 160;      // CSS pixels across, unless index.html makes the canvas smaller
const SPAN = 300;      // metres across
const PICTURE = 1024;  // metres across the picture it copies from
const DRIFT = 300;     // further than this from the picture's middle, a new one is wanted
const TAU = 2 * Math.PI;
const FONT = '700 12px system-ui, sans-serif';

const DOT = 4;         // a car's mark: its radius, and how far inside the rim one that is farther off stays

// Where on a map of `size` pixels, turned so that `yaw` is up, the thing at (mx, mz) is marked for one at (x, z): on the
// rim, in its direction, when it is farther off than the map reaches.
export function markSpot(x, z, yaw, mx, mz, size) {
  const r = size / 2, k = size / SPAN, c = Math.cos(yaw), s = Math.sin(yaw);
  let dx = (mx - x) * k, dz = (mz - z) * k;
  [dx, dz] = [dx * c + dz * s, -dx * s + dz * c];
  const d = Math.hypot(dx, dz), most = r - DOT - 2;
  if (d > most) { dx *= most / d; dz *= most / d; }
  return [r + dx, r + dz];
}

// Nothing is drawn outside `limit`, the area the player can walk in.
export function createMinimap(canvas, palette, limit) {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  let size = 0;
  // Draw at the size it is shown at, so it stays sharp. The computed width is there while the canvas is hidden too.
  const resize = () => {
    const css = parseFloat(getComputedStyle(canvas).width) || SIZE;
    if (css === size) return;
    size = css;
    canvas.width = canvas.height = Math.round(size * dpr);
  };
  resize();
  const ctx = canvas.getContext('2d');
  let picture = null, minX = 0, minZ = 0, width = 0, depth = 0;

  return {
    resize,
    ready: () => picture !== null,
    needs: (x, z) => picture === null || Math.hypot(x - minX - width / 2, z - minZ - depth / 2) > DRIFT,
    // The world area a new picture should cover for a player at (x, z).
    around: (x, z) => ({ minX: x - PICTURE / 2, maxX: x + PICTURE / 2, minZ: z - PICTURE / 2, maxZ: z + PICTURE / 2 }),
    // `bounds` is the world area the picture covers.
    setPicture(image, bounds) {
      picture = image;
      minX = bounds.minX; minZ = bounds.minZ; width = bounds.maxX - bounds.minX; depth = bounds.maxZ - bounds.minZ;
    },
    // `marks` are things { x, z } shown as dots, none of them the one at the middle.
    draw(x, z, yaw, marks = []) {
      if (!picture) return;
      const r = size / 2, northR = r - 13; // the north mark's distance from the centre
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.save();
      ctx.beginPath();
      ctx.arc(r, r, r, 0, TAU);
      ctx.clip();
      ctx.fillStyle = palette.horizon; // beyond the edge of the map
      ctx.fillRect(0, 0, size, size);
      ctx.translate(r, r);
      ctx.rotate(-yaw);
      ctx.scale(size / SPAN, size / SPAN);
      ctx.translate(-x, -z);
      ctx.beginPath();
      ctx.rect(limit.minX, limit.minZ, limit.maxX - limit.minX, limit.maxZ - limit.minZ);
      ctx.clip();
      ctx.drawImage(picture, minX, minZ, width, depth);
      ctx.restore();
      const nx = r - Math.sin(yaw) * northR, ny = r - Math.cos(yaw) * northR;
      ctx.beginPath();
      ctx.arc(nx, ny, 9, 0, TAU);
      ctx.fillStyle = palette.accent;
      ctx.fill();
      ctx.fillStyle = palette.trim;
      ctx.font = FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('N', nx, ny + 0.5);
      for (let i = 0; i < marks.length; i++) {
        const [px, py] = markSpot(x, z, yaw, marks[i].x, marks[i].z, size);
        ctx.beginPath();
        ctx.arc(px, py, DOT, 0, TAU);
        ctx.fillStyle = palette.accent;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = palette.trim;
        ctx.stroke();
      }
      drawArrow(ctx, r, r, 0, 8, palette);
    },
  };
}
