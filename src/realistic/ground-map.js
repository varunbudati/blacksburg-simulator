// ground-map.js (Realistic): for one tile, how far each point of the ground is inside or outside each surface, and how
// much it is shaded by what stands on it, as two small pictures the ground shader reads. Pure, so that a Worker and a
// Node test can run it. It works only round each shape, which is what keeps a tile to a few milliseconds.
import { MAP_PX, MAP_BLEED, FIELDS, FIELD_RANGE, fieldByte } from './layout.js';
import { pointInRing, pointInRings, passageReach } from '../shared/poly.js';
import { TILE_SIZE } from '../shared/tilegrid.js';
import { roadPaths } from '../shared/road.js';

const SIZE = MAP_PX + 2 * MAP_BLEED; // one pixel a metre
const AREA_FIELD = { wood: 'wood', pitch: 'pitch', parking: 'lot', paving: 'paving', water: 'water' };
const PATH_FIELD = { road: 'road', walk: 'walk', steps: 'walk', mall: 'walk', stream: 'water' };
const WALK_MIN = 1.4;                  // metres: a narrower walk would be lost between two pixels
const JOINED = 0.3;                    // metres: areas of one kind this close are one area, with no line of grass between
const FOOT = 0.45, FOOT_REACH = 1.2;   // shade along a footprint, and how far out it goes
const TRUNK = 0.25, TRUNK_REACH = 1.5; // and under a tree

// Everything below is in map pixels, which are metres from the map's north-west corner; pixel i has its middle at i + 0.5.
const local = (list, dx, dz) => list.map((v, i) => v / 10 + MAP_BLEED + (i % 2 ? dz : dx) * TILE_SIZE);

function boundsOf(rings) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const f of rings) {
    for (let i = 0; i < f.length; i += 2) {
      x0 = Math.min(x0, f[i]); x1 = Math.max(x1, f[i]);
      z0 = Math.min(z0, f[i + 1]); z1 = Math.max(z1, f[i + 1]);
    }
  }
  return { x0, z0, x1, z1 };
}

// Calls fn(pixel, x, z) for every pixel whose middle lies in the box widened by `by`.
function eachPixel(x0, z0, x1, z1, by, fn) {
  const i0 = Math.max(0, Math.ceil(x0 - by - 0.5)), i1 = Math.min(SIZE - 1, Math.floor(x1 + by - 0.5));
  const j0 = Math.max(0, Math.ceil(z0 - by - 0.5)), j1 = Math.min(SIZE - 1, Math.floor(z1 + by - 0.5));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * SIZE + i, i + 0.5, j + 0.5);
}

// Calls fn(pixel, distance) for the pixels within `reach` of the segment.
function nearSegment(ax, az, bx, bz, reach, fn) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  eachPixel(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), reach, (p, x, z) => {
    const t = l2 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    const ex = x - ax - t * dx, ez = z - az - t * dz;
    const d = Math.sqrt(ex * ex + ez * ez);
    if (d < reach) fn(p, d);
  });
}

// Marks the pixels inside the rings, even-odd, row by row.
function fill(mask, rings, box, crossings = []) {
  const j0 = Math.max(0, Math.ceil(box.z0 - 0.5)), j1 = Math.min(SIZE - 1, Math.floor(box.z1 - 0.5));
  for (let j = j0; j <= j1; j++) {
    const z = j + 0.5;
    crossings.length = 0;
    for (const f of rings) {
      for (let i = 0, k = f.length - 2; i < f.length; k = i, i += 2) {
        if ((f[i + 1] > z) !== (f[k + 1] > z)) crossings.push((f[k] - f[i]) * (z - f[i + 1]) / (f[k + 1] - f[i + 1]) + f[i]);
      }
    }
    crossings.sort((a, b) => a - b);
    for (let c = 0; c + 1 < crossings.length; c += 2) {
      const end = Math.min(SIZE - 1, Math.floor(crossings[c + 1] - 0.5));
      for (let i = Math.max(0, Math.ceil(crossings[c] - 0.5)); i <= end; i++) mask[j * SIZE + i] = 1;
    }
  }
}

const touches = (rings, x, z, by) => rings.some(f => {
  for (let i = 0, k = f.length - 2; i < f.length; k = i, i += 2) {
    const dx = f[i] - f[k], dz = f[i + 1] - f[k + 1], l2 = dx * dx + dz * dz;
    const t = l2 ? Math.min(1, Math.max(0, ((x - f[k]) * dx + (z - f[k + 1]) * dz) / l2)) : 0;
    const ex = x - f[k] - t * dx, ez = z - f[k + 1] - t * dz;
    if (ex * ex + ez * ez <= by * by) return true;
  }
  return false;
});

// The signed distance to the union of one kind's areas. The boundary is walked in pieces of a metre, and a piece that
// runs through or along another area of the kind is not part of the union's edge.
function areaField(field, areas) {
  const inside = new Uint8Array(SIZE * SIZE), dist = new Float32Array(SIZE * SIZE).fill(FIELD_RANGE), bridged = [];
  for (const area of areas) fill(inside, area.rings, area.box);
  for (const area of areas) {
    const others = areas.filter(o => o !== area && o.box.x0 <= area.box.x1 + JOINED && o.box.x1 >= area.box.x0 - JOINED
      && o.box.z0 <= area.box.z1 + JOINED && o.box.z1 >= area.box.z0 - JOINED);
    for (const f of area.rings) {
      for (let i = 0, k = f.length - 2; i < f.length; k = i, i += 2) {
        const ax = f[k], az = f[k + 1], dx = f[i] - ax, dz = f[i + 1] - az;
        const n = Math.max(1, Math.ceil(Math.hypot(dx, dz)));
        for (let s = 0; s < n; s++) {
          const x0 = ax + dx * s / n, z0 = az + dz * s / n, x1 = ax + dx * (s + 1) / n, z1 = az + dz * (s + 1) / n;
          if (Math.max(x0, x1) < -FIELD_RANGE || Math.min(x0, x1) > SIZE + FIELD_RANGE
            || Math.max(z0, z1) < -FIELD_RANGE || Math.min(z0, z1) > SIZE + FIELD_RANGE) continue;
          const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
          const by = others.filter(o => mx >= o.box.x0 - JOINED && mx <= o.box.x1 + JOINED && mz >= o.box.z0 - JOINED && mz <= o.box.z1 + JOINED);
          if (by.some(o => pointInRings(o.rings, mx, mz))) continue;
          if (by.some(o => touches(o.rings, mx, mz, JOINED))) { bridged.push(x0, z0, x1, z1); continue; }
          nearSegment(x0, z0, x1, z1, FIELD_RANGE, (p, d) => { if (d < dist[p]) dist[p] = d; });
        }
      }
    }
  }
  for (let s = 0; s < bridged.length; s += 4) {
    nearSegment(bridged[s], bridged[s + 1], bridged[s + 2], bridged[s + 3], JOINED, p => { inside[p] = 1; });
  }
  for (let p = 0; p < field.length; p++) {
    const d = inside[p] ? dist[p] : -dist[p];
    if (d > field[p]) field[p] = d;
  }
}

// The painted shade, for where the sun's picture cannot reach and in creases it blurs.
function shadeOf(near, tx, tz) {
  const foot = new Float32Array(SIZE * SIZE), inside = new Uint8Array(SIZE * SIZE), bands = [];
  for (const tile of near) {
    const dx = tile.tx - tx, dz = tile.tz - tz;
    for (const b of tile.json.b || []) {
      const rings = b.r.map(f => local(f, dx, dz)), box = boundsOf(rings);
      if (box.x1 < -FOOT_REACH || box.x0 > SIZE + FOOT_REACH || box.z1 < -FOOT_REACH || box.z0 > SIZE + FOOT_REACH) continue;
      fill(inside, rings, box);
      for (const f of rings) {
        for (let i = 0, k = f.length - 2; i < f.length; k = i, i += 2) {
          nearSegment(f[k], f[k + 1], f[i], f[i + 1], FOOT_REACH, (p, d) => { foot[p] = Math.max(foot[p], FOOT * (1 - d / FOOT_REACH)); });
        }
      }
      for (const g of b.g || []) {
        const [ax, az] = local(g.a, dx, dz), [bx, bz] = local(g.b, dx, dz);
        bands.push({ ...passageReach({ ax, az, bx, bz }), half: g.w / 2 });
      }
    }
  }
  for (let p = 0; p < foot.length; p++) if (inside[p]) foot[p] = FOOT;
  // the ground of a passage is open, whatever stands over it
  for (const { ax, az, bx, bz, half } of bands) {
    const length = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / length, uz = (bz - az) / length;
    eachPixel(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), half, (p, x, z) => {
      const along = (x - ax) * ux + (z - az) * uz, across = (x - ax) * uz - (z - az) * ux;
      if (along >= 0 && along <= length && Math.abs(across) <= half) foot[p] = 0;
    });
  }
  for (const tile of near) {
    const t = tile.json.t || [], dx = (tile.tx - tx) * TILE_SIZE + MAP_BLEED, dz = (tile.tz - tz) * TILE_SIZE + MAP_BLEED;
    for (let i = 0; i < t.length; i += 4) {
      const x = t[i] / 10 + dx, z = t[i + 1] / 10 + dz;
      nearSegment(x, z, x, z, TRUNK_REACH, (p, d) => { foot[p] = Math.max(foot[p], TRUNK * (1 - d / TRUNK_REACH)); });
    }
  }
  return foot;
}

// tiles = [{ tx, tz, json }], at least the 3 x 3 round (tx, tz); plain = config.plainGround, rings in world metres.
// Gives { size, a, b }: a holds FIELDS[0..3], b FIELDS[4..6] and the shade.
export function groundMap(tiles, tx, tz, { plain = [] } = {}) {
  const near = tiles.filter(t => Math.abs(t.tx - tx) <= 1 && Math.abs(t.tz - tz) <= 1);
  const fields = FIELDS.map(() => new Float32Array(SIZE * SIZE).fill(-FIELD_RANGE));
  const fieldOf = name => fields[FIELDS.indexOf(name)];

  // Areas come from the tile's own data, which reaches past its edges; paths from the neighbours too, since a wide
  // road a little way off still covers some of this tile.
  const own = near.find(t => t.tx === tx && t.tz === tz);
  const areas = {};
  for (const a of own?.json.a || []) {
    const name = AREA_FIELD[a.k];
    if (!name) continue;
    const rings = a.r.map(f => local(f, 0, 0));
    (areas[name] ||= []).push({ rings, box: boundsOf(rings) });
  }
  for (const [name, list] of Object.entries(areas)) areaField(fieldOf(name), list);

  for (const tile of near) {
    for (const path of [...(tile.json.p || []), ...roadPaths(tile.json.r, { cut: true })]) {
      const name = PATH_FIELD[path.k];
      if (!name) continue;
      const field = fieldOf(name), half = (name === 'walk' ? Math.max(path.w, WALK_MIN) : path.w) / 2;
      const f = local(path.pts, tile.tx - tx, tile.tz - tz);
      for (let i = 0; i + 3 < f.length; i += 2) {
        nearSegment(f[i], f[i + 1], f[i + 2], f[i + 3], half + FIELD_RANGE, (p, d) => { if (half - d > field[p]) field[p] = half - d; });
      }
    }
  }

  const shade = shadeOf(near, tx, tz);
  const a = new Uint8Array(SIZE * SIZE * 4), b = new Uint8Array(SIZE * SIZE * 4);
  for (let p = 0; p < SIZE * SIZE; p++) {
    for (let c = 0; c < 4; c++) a[4 * p + c] = fieldByte(fields[c][p]);
    for (let c = 0; c < 3; c++) b[4 * p + c] = fieldByte(fields[4 + c][p]);
    b[4 * p + 3] = Math.round(shade[p] * 255);
  }

  // ground kept plain: no surface and no shade
  const ox = tx * TILE_SIZE - MAP_BLEED, oz = tz * TILE_SIZE - MAP_BLEED;
  for (const ring of plain) {
    const f = ring.map((v, i) => v - (i % 2 ? oz : ox)), box = boundsOf([f]);
    eachPixel(box.x0, box.z0, box.x1, box.z1, 0, (p, x, z) => {
      if (!pointInRing(f, x, z)) return;
      a.fill(0, 4 * p, 4 * p + 4);
      b.fill(0, 4 * p, 4 * p + 4);
    });
  }
  return { size: SIZE, a, b };
}
