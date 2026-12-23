// minimap.js: the round map at the top left, turned so the view direction is up. It copies from the picture that
// paintOverview made, and a redraw allocates nothing.
import { drawArrow } from './mapdata.js';

const SIZE = 160;      // CSS pixels across, unless index.html makes the canvas smaller
const SPAN = 300;      // metres across
const TAU = 2 * Math.PI;
const FONT = '700 12px system-ui, sans-serif';

export function createMinimap(canvas, palette) {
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
    // `bounds` is the world area the picture covers.
    setPicture(image, bounds) {
      picture = image;
      minX = bounds.minX; minZ = bounds.minZ; width = bounds.maxX - bounds.minX; depth = bounds.maxZ - bounds.minZ;
    },
    draw(x, z, yaw) {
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
      drawArrow(ctx, r, r, 0, 8, palette);
    },
  };
}
