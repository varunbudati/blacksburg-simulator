// minimap.js: the round map at the top left, turned so the view direction is up. It copies from the picture that
// paintOverview made, and a redraw allocates nothing.
import { drawArrow } from './mapdata.js';

const SIZE = 160;      // CSS pixels across (index.html gives the canvas the same)
const SPAN = 300;      // metres across
const R = SIZE / 2;
const NORTH_R = R - 13; // the north mark's distance from the centre
const TAU = 2 * Math.PI;
const FONT = '700 12px system-ui, sans-serif';

export function createMinimap(canvas, palette) {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = canvas.height = Math.round(SIZE * dpr);
  const ctx = canvas.getContext('2d');
  let picture = null, minX = 0, minZ = 0, width = 0, depth = 0;

  return {
    // `bounds` is the world area the picture covers. The canvas shows from now on.
    setPicture(image, bounds) {
      picture = image;
      minX = bounds.minX; minZ = bounds.minZ; width = bounds.maxX - bounds.minX; depth = bounds.maxZ - bounds.minZ;
      canvas.hidden = false;
    },
    draw(x, z, yaw) {
      if (!picture) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.save();
      ctx.beginPath();
      ctx.arc(R, R, R, 0, TAU);
      ctx.clip();
      ctx.fillStyle = palette.horizon; // beyond the edge of the map
      ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.translate(R, R);
      ctx.rotate(-yaw);
      ctx.scale(SIZE / SPAN, SIZE / SPAN);
      ctx.translate(-x, -z);
      ctx.drawImage(picture, minX, minZ, width, depth);
      ctx.restore();
      const nx = R - Math.sin(yaw) * NORTH_R, ny = R - Math.cos(yaw) * NORTH_R;
      ctx.beginPath();
      ctx.arc(nx, ny, 9, 0, TAU);
      ctx.fillStyle = palette.accent;
      ctx.fill();
      ctx.fillStyle = palette.trim;
      ctx.font = FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('N', nx, ny + 0.5);
      drawArrow(ctx, R, R, 0, 8, palette);
    },
  };
}
