// ground-paint.js: the colour of the ground, painted per tile on a canvas that the near terrain uses as its texture.
//
// paintPlan is pure (no DOM): it turns a tile's JSON into draw commands in canvas pixels, in paint order, so a Node test
// can check it. paintTileGround runs the commands on a canvas. The canvas is px + 8 pixels square: it paints 4 pixels
// beyond every tile edge (the tile JSON carries an 8 m margin for this), and terrain.js insets the texture coordinates
// to match, so no line shows where two tiles meet.
import { AREA_ORDER } from './store.js';
import { roadPaths } from '../shared/road.js';

export const BLEED = 4;                                          // pixels beyond each tile edge
export const PATH_ORDER = ['stream', 'road', 'mall', 'walk', 'steps'];  // painted in this order, over the areas
const TILE_DM = 2560;                                            // a tile in decimetres

// Returns [{ kind, type: 'fill' | 'stroke', rings, points, width }] in canvas pixels. Fills carry `rings` (one path,
// even-odd, so holes and islands stay unpainted); strokes carry `points` (flat x, z) and `width` in pixels.
export function paintPlan(tileJson, px) {
  const s = px / TILE_DM; // pixels per decimetre
  const scale = f => {
    const out = new Array(f.length);
    for (let i = 0; i < f.length; i++) out[i] = BLEED + f[i] * s;
    return out;
  };
  const fills = [], strokes = [];
  for (const a of tileJson.a || []) {
    const rank = AREA_ORDER.indexOf(a.k);
    if (rank >= 0) fills.push({ rank, cmd: { kind: a.k, type: 'fill', rings: a.r.map(scale), points: null, width: 0 } });
  }
  // streets and their walks come in the road record: their colour lies under the mesh, for soft edges and as a fallback
  for (const p of [...(tileJson.p || []), ...roadPaths(tileJson.r)]) {
    const rank = PATH_ORDER.indexOf(p.k);
    if (rank >= 0) strokes.push({ rank, cmd: { kind: p.k, type: 'stroke', rings: null, points: scale(p.pts), width: Math.max(1, p.w * px / 256) } });
  }
  const byRank = (a, b) => a.rank - b.rank; // Array.sort is stable: same-kind commands keep their file order
  return [...fills.sort(byRank), ...strokes.sort(byRank)].map(c => c.cmd);
}

// The tile's ground on a (px + 8) square canvas, colours by kind from `palette`.
export function paintTileGround(tileJson, palette, px) {
  const size = px + 2 * BLEED;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = palette.grass;
  ctx.fillRect(0, 0, size, size);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const c of paintPlan(tileJson, px)) {
    if (c.type === 'fill') {
      ctx.fillStyle = palette[c.kind];
      ctx.beginPath();
      for (const f of c.rings) {
        if (f.length < 6) continue;
        ctx.moveTo(f[0], f[1]);
        for (let i = 2; i < f.length; i += 2) ctx.lineTo(f[i], f[i + 1]);
        ctx.closePath();
      }
      ctx.fill('evenodd');
    } else if (c.points.length >= 4) {
      ctx.strokeStyle = palette[c.kind];
      ctx.lineWidth = c.width;
      ctx.beginPath();
      ctx.moveTo(c.points[0], c.points[1]);
      for (let i = 2; i < c.points.length; i += 2) ctx.lineTo(c.points[i], c.points[i + 1]);
      ctx.stroke();
    }
  }
  return canvas;
}
