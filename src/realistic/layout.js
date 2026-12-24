// layout.js (Realistic): the numbers that the ground, the trees, the shadows and the shaders have to agree on. Pure.

export const GROUND = { grass: 0, litter: 1, asphalt: 2, concrete: 3, paver: 4 }; // layers of ground.webp, top to bottom

// A tile's ground map holds one signed distance per surface: map a the first four, map b the last three and the shade.
export const FIELDS = ['wood', 'pitch', 'lot', 'paving', 'water', 'road', 'walk'];
export const MAP_PX = 256, MAP_BLEED = 4, FIELD_RANGE = 4;

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

// A distance in metres, positive inside, as the map's byte, and back.
export const fieldByte = d => Math.round((clamp(d / FIELD_RANGE, -1, 1) * 0.5 + 0.5) * 255);
export const fieldMetres = byte => (byte / 255 * 2 - 1) * FIELD_RANGE;

// How much of a pixel a surface covers: `byte` as sampled from the map (0..255, between bytes too), `footprint` the
// metres a pixel spans. The GLSL in ground.js is the same. The limit on the footprint and the zero for an empty byte
// keep a surface that is not there from washing over the far ground.
export function coverage(byte, footprint) {
  const w = clamp(footprint, 0.02, 7.5);
  return byte >= 1.5 ? clamp(fieldMetres(byte) / w + 0.5, 0, 1) : 0;
}

// The cells of the 2 x 2 leaf atlas, numbered along the rows from the top of the picture: column = cell % 2,
// row = floor(cell / 2).
export const LEAF = { round: 0, pointed: 1, conifer: 2, bark: 3 };

// The sun's depth picture per profile: its side in texels, half the width of the box it covers (m), how far the player
// moves before it is drawn again (m).
export const SHADOW = { smooth: { size: 1024, half: 48, step: 5 }, detailed: { size: 2048, half: 64, step: 8 } };

// The distances (m) at which a tree takes its middle and its far level; the cross-fade runs FADE m each side.
export const LOD = { smooth: [18, 70], detailed: [30, 90] }, FADE = 2;
// A town wood holds far more trees than a frame can draw. When the trees seen would come to more triangles than this,
// the far level thins: all of its trees within the first distance (m), and past the second an even share of the rest.
export const TREE_TRIANGLES = 290_000, THIN = [150, 300];
