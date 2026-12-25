# Makes tools/trees.json: the trees the public laser scan shows outside the buildings of tools/cache/outlines.json and
# outside the mapped woods of tools/cache/osm.json, whose mapped trees it also measures itself against.
# Developer only: the bake places trees from the file this writes, so nobody else needs Python or the scan.
# The scan was flown leaf-off (January 2018): a bare crown lets the pulse through and scatters its returns in every
# direction, which is what tells it from a wire (a line), a roof or a truck (a sheet) and a wall (one echo a pulse).
#   python tools/trees/make.py [--cache tools/cache] [--scan DIR] [--jobs 2] [--report FILE]
import os

for _name in ('OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS'):
    os.environ[_name] = '1'

import argparse
import json
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import laspy
import numpy as np
import shapely
from pyproj import Transformer
from scipy import ndimage
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Polygon, box

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS / 'roofs'))
import scan  # noqa: E402

REACH = 12           # m round each building that the scan is read for (the roofs need only 2.5); the campus is read whole
PIECE = 64           # m, the squares the campus is asked for in
BLOCK = 4            # tiles each way that are read and searched together
EDGE = 16            # m read round a block, so that a tree on its edge is seen whole
CELL = 0.5           # m, the crown model
VOXEL = 1.5          # m: the shape round a return is judged over the 3 x 3 x 3 voxels round it
LOW, HIGH = 2.0, 40.0    # m over the ground: the returns a crown can be made of
TREE_LOW = 3.5       # m: a lower top is a shrub, a car or a fence
LINE = 0.12          # second spread / first spread below this: the returns lie along a line (wire, pole, rail)
FLAT = 0.12          # m, thickness of the returns round it below this: a sheet (roof, wall, deck, truck, stand)
LEAFY = 0.25         # share of returns round it from pulses that echoed more than once: less and it is solid
WALL = 1.0           # m round a building that no crown is looked for in
CLEAR = 1.3          # m: the least distance from a trunk to a building
DENSE = 3.0          # returns a square metre: under this the scan was not read finely enough to find trees
GAPS = 5             # cells: holes this wide in a bare crown are closed
SMOOTH = 1.4         # cells, the Gaussian over the crown model
SPACE = 1.1, 0.30    # m at least, and m per m of height: a top nearer than this to a higher one is the same crown
CROWN = 0.45         # of the top's height: cells over this belong to the crown
CROWN_REACH = 7.0    # m
NARROW = 3.5, 0.6    # m2 of crown, and m2 a metre of height: less is a pole, a lamp head, a chimney or a stub
LONG = 12.0          # length / width of the crown cells, squared, over this: a line (wires the first test let by)
FILL = 0.35          # share of the ellipse round the crown cells that is filled: less and they are strands or a ring
GAP, SLAB = 3.0, 3.0     # m: returns this far over all others and this shallow are wires or a lamp head, not a crown
THROUGH = 0.30       # share of the returns over a crown from pulses that echoed more than once
# a tree the bake may stand on paving: a wide, tall crown that the pulses clearly went into
SURE_AREA, SURE_TOP, SURE_THROUGH = 12.0, 5.0, 0.5
# needle-leaved: within NEAR m of the trunk, many single echoes high up and little of the ground seen through the crown
# (of the trees the map tags that were found, this marks 12 of 21 needle-leaved and 1 of 23 broad-leaved)
NEAR, SOLID_TOP, HIDDEN = 2.0, 0.3, 0.15
SURE, NEEDLE = 1, 2  # flags
IN_WOOD = 2.0        # m inside a mapped wood: the bake scatters its own trees there, so none is written
KEPT = 6.0           # m round ground kept plain: the bake stands no tree there, so none is written
PEAK = 3.0           # m: the bake gives a mapped tree the height of a find this near


def shapes(x, y, z, multi):
    """For each return, what the returns round it look like: (second spread / first, thickness in m, share of them from
    pulses with more than one echo)."""
    if not len(x):
        return np.zeros(0), np.zeros(0), np.zeros(0)
    ix, iy, iz = (np.floor(a / VOXEL).astype(np.int64) for a in (x, y, z))
    ix, iy, iz = ix - ix.min() + 1, iy - iy.min() + 1, iz - iz.min() + 1
    ny, nz = int(iy.max()) + 2, int(iz.max()) + 2
    keys, back = np.unique((ix * ny + iy) * nz + iz, return_inverse=True)
    # sums about the middle of each voxel's own corner keep the numbers small
    lx, ly, lz = x % VOXEL, y % VOXEL, z % VOXEL
    own = [np.bincount(back, w, len(keys)) for w in
           (np.ones(len(x)), lx, ly, lz, lx * lx, ly * ly, lz * lz, lx * ly, lx * lz, ly * lz,
            multi.astype(float))]
    total = [np.zeros(len(keys)) for _ in own]
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            for c in (-1, 0, 1):
                want = keys + (a * ny + b) * nz + c
                at = np.minimum(np.searchsorted(keys, want), len(keys) - 1)
                hit = keys[at] == want
                n, sx, sy, sz, xx, yy, zz, xy, xz, yz, m = (s[at[hit]] for s in own)
                dx, dy, dz = a * VOXEL, b * VOXEL, c * VOXEL
                for t, value in zip(total, (n, sx + dx * n, sy + dy * n, sz + dz * n,
                                            xx + 2 * dx * sx + dx * dx * n, yy + 2 * dy * sy + dy * dy * n,
                                            zz + 2 * dz * sz + dz * dz * n, xy + dx * sy + dy * sx + dx * dy * n,
                                            xz + dx * sz + dz * sx + dx * dz * n,
                                            yz + dy * sz + dz * sy + dy * dz * n, m)):
                    t[hit] += value
    n, sx, sy, sz, xx, yy, zz, xy, xz, yz, m = total
    mx, my, mz = sx / n, sy / n, sz / n
    cov = np.empty((len(keys), 3, 3))
    cov[:, 0, 0], cov[:, 1, 1], cov[:, 2, 2] = xx / n - mx * mx, yy / n - my * my, zz / n - mz * mz
    cov[:, 0, 1] = cov[:, 1, 0] = xy / n - mx * my
    cov[:, 0, 2] = cov[:, 2, 0] = xz / n - mx * mz
    cov[:, 1, 2] = cov[:, 2, 1] = yz / n - my * mz
    small, middle, large = np.linalg.eigvalsh(cov).T
    line = middle / np.maximum(large, 1e-9)
    thick = np.sqrt(np.maximum(small, 0))
    few = n < 6      # too few to say: they stand alone, as a wire or a bird does
    line[few], thick[few] = 0, 0
    return line[back], thick[back], (m / n)[back]


def leafy(line, thick, through):
    """Which returns have round them what a bare or an evergreen crown has: depth, width and pulses that go on."""
    return (line >= LINE) & (thick >= FLAT) & (through >= LEAFY)


class Grid:
    """A raster of CELL squares over x0..x0+w, z0..z0+d."""

    def __init__(self, x0, z0, x1, z1):
        self.x0, self.z0 = x0, z0
        self.shape = int(round((z1 - z0) / CELL)), int(round((x1 - x0) / CELL))

    def cells(self, x, z):
        i = np.floor((x - self.x0) / CELL).astype(int)
        j = np.floor((z - self.z0) / CELL).astype(int)
        ok = (i >= 0) & (j >= 0) & (i < self.shape[1]) & (j < self.shape[0])
        return j, i, ok

    def highest(self, x, z, h):
        out = np.zeros(self.shape)
        j, i, ok = self.cells(x, z)
        np.maximum.at(out, (j[ok], i[ok]), h[ok])
        return out

    def near(self, polygons, margin):
        """The squares within `margin` of any of the polygons."""
        mask = np.zeros(self.shape, bool)
        rows, cols = self.shape
        for p in polygons:
            wide = p.buffer(margin)
            a, b, c, d = wide.bounds
            i0, j0 = max(0, int((a - self.x0) / CELL)), max(0, int((b - self.z0) / CELL))
            i1, j1 = min(cols, int((c - self.x0) / CELL) + 1), min(rows, int((d - self.z0) / CELL) + 1)
            if i1 <= i0 or j1 <= j0:
                continue
            gx, gz = np.meshgrid(self.x0 + (np.arange(i0, i1) + 0.5) * CELL, self.z0 + (np.arange(j0, j1) + 0.5) * CELL)
            mask[j0:j1, i0:i1] |= shapely.contains_xy(wide, gx.ravel(), gz.ravel()).reshape(gx.shape)
        return mask


def tops_of(model):
    """The local maxima of the crown model, highest first, none inside another's window: (rows, cols)."""
    closed = ndimage.grey_closing(model, size=GAPS)
    smooth = ndimage.gaussian_filter(closed, SMOOTH)
    peak = (smooth == ndimage.maximum_filter(smooth, size=3)) & (smooth >= TREE_LOW - 0.8) & (closed > 0)
    rows, cols = np.nonzero(peak)
    order = np.argsort(-smooth[rows, cols], kind='stable')
    rows, cols = rows[order], cols[order]
    at = np.c_[cols, rows] * CELL
    reach = np.maximum(SPACE[0], SPACE[1] * smooth[rows, cols])
    taken = np.zeros(len(rows), bool)
    gone = np.zeros(len(rows), bool)
    if len(rows):
        near = cKDTree(at)
        for i in range(len(rows)):
            if not gone[i]:
                taken[i] = True
                gone[near.query_ball_point(at[i], reach[i])] = True
    return rows[taken], cols[taken]


def crown_top(heights):
    """The highest of these returns (ascending) that belongs to a crown, or 0: a shallow group that floats high over a
    gap, or over nothing but the ground, is a wire, a cross arm or a lamp."""
    while len(heights):
        gaps = np.flatnonzero(np.diff(heights) > GAP)
        above = heights[gaps[-1] + 1:] if len(gaps) else heights
        if above[-1] - above[0] >= SLAB or above[0] <= 0.6 * above[-1]:
            return float(heights[-1])
        heights = heights[:len(heights) - len(above)]
    return 0.0


def find(points, grid, buildings, drops):
    """The trees of one block. points: x, z, y (m), agl (m over the ground), returns (echoes of its pulse).
    Returns an array of rows x, z, height, flags."""
    none = np.zeros((0, 4))
    x, z, y, agl = (points[k] for k in ('x', 'z', 'y', 'agl'))
    multi = points['returns'] > 1
    every = x, z, agl, multi
    up = (agl >= LOW) & (agl <= HIGH)
    if not up.any():
        return none
    x, z, y, agl, multi = x[up], z[up], y[up], agl[up], multi[up]
    line, thick, through = shapes(x, y, z, multi)
    crown = leafy(line, thick, through)
    drops['returns over 2 m'] += len(x)
    drops['returns along a line'] += int((line < LINE).sum())
    drops['returns on a sheet'] += int(((line >= LINE) & (thick < FLAT)).sum())
    drops['returns on something solid'] += int(((line >= LINE) & (thick >= FLAT) & (through < LEAFY)).sum())
    model = grid.highest(x[crown], z[crown], agl[crown])
    wall = grid.near(buildings, WALL)
    model[wall] = 0
    rows, cols = tops_of(model)
    if not len(rows):
        return none
    at = np.c_[grid.x0 + (cols + 0.5) * CELL, grid.z0 + (rows + 0.5) * CELL]
    # the top is the highest square within a metre of the peak of the smoothed model
    height = ndimage.maximum_filter(model, size=5)[rows, cols]
    # each crown square goes to the nearest top it is high enough for
    closed = ndimage.grey_closing(model, size=GAPS)
    closed[wall] = 0
    cj, ci = np.nonzero(closed >= LOW)
    squares = np.c_[grid.x0 + (ci + 0.5) * CELL, grid.z0 + (cj + 0.5) * CELL]
    level = closed[cj, ci]
    k = min(4, len(at))
    dist, who = (a.reshape(len(squares), k) for a in cKDTree(at).query(squares, k, distance_upper_bound=CROWN_REACH))
    fits = np.isfinite(dist)
    fits[fits] = level[np.nonzero(fits)[0]] >= CROWN * height[who[fits]]
    mine = np.where(fits.any(1), who[np.arange(len(squares)), fits.argmax(1)], -1)
    squares, mine = squares[mine >= 0], mine[mine >= 0]
    count = np.bincount(mine, minlength=len(at)).astype(float)
    d = squares - at[mine]
    n = np.maximum(count, 1)
    mx, mz = np.bincount(mine, d[:, 0], len(at)) / n, np.bincount(mine, d[:, 1], len(at)) / n
    xx = np.bincount(mine, d[:, 0] ** 2, len(at)) / n - mx ** 2 + CELL ** 2 / 12
    zz = np.bincount(mine, d[:, 1] ** 2, len(at)) / n - mz ** 2 + CELL ** 2 / 12
    xz = np.bincount(mine, d[:, 0] * d[:, 1], len(at)) / n - mx * mz
    half = np.sqrt(((xx - zz) / 2) ** 2 + xz ** 2)
    long, short = (xx + zz) / 2 + half, np.maximum((xx + zz) / 2 - half, 1e-6)
    area = count * CELL ** 2
    fill = area / (4 * np.pi * np.sqrt(long * short))
    # the pulses over each crown: every return over 2 m, leafy or not, within the circle of the crown's own area
    radius = np.clip(np.sqrt(area / np.pi), 1.0, 4.0)
    tree = cKDTree(np.c_[x, z])
    went = np.zeros(len(at))
    column = tree.query_ball_point(at, np.minimum(radius, 2.5))
    for i, near in enumerate(tree.query_ball_point(at, radius)):
        height[i] = min(height[i], crown_top(np.sort(agl[np.array(column[i], int)])))
        near = np.array(near, int)
        near = near[agl[near] >= CROWN * height[i]]
        went[i] = multi[near].mean() if len(near) else 0

    keep = np.ones(len(at), bool)
    for name, bad in (('tops under 3.5 m', height < TREE_LOW), ('too narrow', area < np.maximum(NARROW[0], NARROW[1] * height)),
                      ('a line', long / short > LONG), ('strands', fill < FILL), ('solid', went < THROUGH)):
        drops[name] += int((bad & keep).sum())
        keep &= ~bad
    # a trunk needs a place to stand
    near_wall = grid.near(buildings, CLEAR)[rows, cols]
    drops['against a building'] += int((near_wall & keep).sum())
    keep &= ~near_wall
    sure = (area >= SURE_AREA) & (height >= SURE_TOP) & (went >= SURE_THROUGH)
    out = np.c_[at, height, np.where(sure, SURE, 0)][keep]
    out[needles(out, *every), 3] += NEEDLE
    return out


def needles(trees, x, z, agl, multi):
    """Which trees are evergreen with needles, as far as the scan can tell."""
    marked = np.zeros(len(trees), bool)
    if len(trees):
        for i, near in enumerate(cKDTree(np.c_[x, z]).query_ball_point(trees[:, :2], NEAR)):
            near = np.array(near, int)
            top = near[(agl[near] > 0.6 * trees[i, 2]) & (agl[near] <= HIGH)]
            marked[i] = (len(top) >= 8 and (~multi[top]).mean() > SOLID_TOP
                         and (agl[near] < 0.5).mean() < HIDDEN)
    return marked


def baked_tiles(world, boundary):
    """The tiles the bake makes, as tools/lib/area.mjs picks them: those within the buffer of the town's boundary."""
    size = world['tileSize']
    to_utm = Transformer.from_crs(4326, 32600 + world['utmZone'], always_xy=True)
    lat, lon = np.array(boundary['ring']).T
    e, n = to_utm.transform(lon, lat)
    town = Polygon(np.c_[e - world['origin']['e'], world['origin']['n'] - n])
    r = world['tileRange']
    return [(tx, tz) for tz in range(r['tz0'], r['tz1'] + 1) for tx in range(r['tx0'], r['tx1'] + 1)
            if town.distance(box(tx * size, tz * size, (tx + 1) * size, (tz + 1) * size)) <= world['area']['buffer']]


def read_block(folder, keys, origin, ground, bounds):
    """The returns of the nodes that lie in the block, noise left out."""
    x0, z0, x1, z1 = bounds
    from_web = Transformer.from_crs(3857, origin['epsg'], always_xy=True)
    out = []
    for key in keys:
        las = laspy.read(scan.cached(folder, f'ept-data/{key}.laz'))
        e, n = from_web.transform(np.asarray(las.x), np.asarray(las.y))
        x, z = e - origin['e'], origin['n'] - n
        ok = (x >= x0) & (x < x1) & (z >= z0) & (z < z1) & ~np.isin(np.asarray(las.classification), scan.NOISE)
        x, z = x[ok], z[ok]
        y = np.asarray(las.z)[ok] - ground.spec['zero']
        out.append((x, z, y.astype(np.float32), (y - ground.at(x, z)).astype(np.float32),
                    np.asarray(las.number_of_returns)[ok].astype(np.uint8)))
    if not out:
        out = [(np.zeros(0),) * 4 + (np.zeros(0, np.uint8),)]
    return dict(zip(('x', 'z', 'y', 'agl', 'returns'), (np.concatenate(c) for c in zip(*out))))


def block_trees(job):
    """The trees of the tiles of one block, and what was dropped."""
    folder, cache, data, keys, rings, others, tiles, size = job
    x0, z0 = (min(t[i] for t in tiles) * size - EDGE for i in (0, 1))
    x1, z1 = ((max(t[i] for t in tiles) + 1) * size + EDGE for i in (0, 1))
    points = read_block(folder, keys, data['origin'], scan.Ground(cache, data['ground']), (x0, z0, x1, z1))
    drops = {k: 0 for k in DROPS}
    grid = Grid(x0, z0, x1, z1)
    polygons = [scan.building_polygon({'rings': r}) for r in rings] + others
    found = find(points, grid, polygons, drops)
    # where the scan was only read coarsely, what looks like a tree cannot be trusted
    side = 8.0
    cols, rows = int((x1 - x0) / side) + 1, int((z1 - z0) / side) + 1
    density = np.bincount(((points['z'] - z0) // side).astype(int) * cols + ((points['x'] - x0) // side).astype(int),
                          minlength=rows * cols).reshape(rows, cols) / side ** 2
    thin = density[((found[:, 1] - z0) // side).astype(int), ((found[:, 0] - x0) // side).astype(int)] < DENSE
    drops['where the scan is too thin'] = int(thin.sum())
    found = found[~thin]
    out, covered = {}, {}
    for tx, tz in tiles:
        dm = np.round(found[:, :2] * 10).astype(int) - [tx * size * 10, tz * size * 10]
        here = ((dm >= 0) & (dm < size * 10)).all(1)
        rows_of = np.c_[dm[here], np.round(found[here, 2] * 10).astype(int), found[here, 3].astype(int)]
        out[f'{tx}_{tz}'] = sorted(rows_of.tolist())
        i, j = int((tx * size - x0) // side), int((tz * size - z0) // side)
        covered[f'{tx}_{tz}'] = float((density[j:j + int(size / side), i:i + int(size / side)] >= DENSE).mean())
    return out, drops, covered


DROPS = ('returns over 2 m', 'returns along a line', 'returns on a sheet', 'returns on something solid',
         'tops under 3.5 m', 'too narrow', 'a line', 'strands', 'solid', 'against a building',
         'where the scan is too thin')


def trees_text(trees):
    """One line a tile: x, z (from the tile's corner), height (whole decimetres) and flags, a tree."""
    lines = [f'{json.dumps(k)}:{json.dumps([n for tree in trees[k] for n in tree], separators=(",", ":"))}'
             for k in sorted(trees, key=lambda k: tuple(map(int, k.split('_')))) if trees[k]]
    return (f'{{"v":1,"source":"USGS {scan.NAME} lidar (January 2018), public domain; building outlines '
            f'OpenStreetMap contributors, ODbL","each":["x dm","z dm","height dm",'
            f'"flags: 1 sure, 2 needle-leaved"],"tiles":{{\n' + ',\n'.join(lines) + '\n}}\n')


def mapped(cache, origin, outlined):
    """From the map: the woods (one geometry), the single trees (x, z, needle-leaved or None where untagged) and the
    buildings whose ids are not among `outlined`: Lane Stadium's stands pass the pulse as branches do."""
    elements = json.loads((Path(cache) / 'osm.json').read_text(encoding='utf-8'))['elements']
    to_utm = Transformer.from_crs(4326, origin['epsg'], always_xy=True)
    nodes = [e for e in elements if e['type'] == 'node']
    e, n = to_utm.transform([p['lon'] for p in nodes], [p['lat'] for p in nodes])
    at = {p['id']: (x - origin['e'], origin['n'] - y) for p, x, y in zip(nodes, e, n)}
    ways = {w['id']: [at[i] for i in w['nodes'] if i in at] for w in elements if w['type'] == 'way'}

    def rings(ids):
        return shapely.union_all(shapely.get_parts(shapely.polygonize(
            shapely.get_parts(shapely.union_all([LineString(ways[i]) for i in ids if len(ways.get(i, ())) > 1])))))

    woods, trees, others = [], [], []
    for item in elements:
        tags = item.get('tags') or {}
        if item['type'] == 'node' and tags.get('natural') == 'tree':
            leaf = tags.get('leaf_type')
            trees.append((*at[item['id']], None if leaf is None else leaf == 'needleleaved'))
        if item['type'] != 'node' and tags.get('building') and f"{item['type'][0]}{item['id']}" not in outlined:
            ids = [item['id']] if item['type'] == 'way' else [m['ref'] for m in item['members']
                                                             if m['type'] == 'way' and m['role'] == 'outer']
            others.extend(shapely.get_parts(rings(ids)))
        if tags.get('natural') != 'wood' and tags.get('landuse') != 'forest':
            continue
        if item['type'] == 'way':
            woods.append(rings([item['id']]))
        elif item['type'] == 'relation':
            outer, inner = ([m['ref'] for m in item['members'] if m['type'] == 'way' and m['role'] == role]
                            for role in ('outer', 'inner'))
            woods.append(rings(outer).difference(rings(inner)))
    return shapely.union_all(woods), trees, others


def on_a_structure(found, rings):
    """Which of these (x, z, ...) rows stand inside one of these flat rings."""
    areas = shapely.union_all([Polygon(np.reshape(r, (-1, 2))) for r in rings])
    return shapely.contains_xy(areas, found[:, 0], found[:, 1])


def on_kept_ground(found, rings, trees):
    """Which of these (x, z, ...) rows are on one of these flat rings of ground kept plain or within 6 m of it. A find
    that gives a mapped tree farther off its height is not one of them."""
    areas = shapely.union_all([Polygon(np.reshape(r, (-1, 2))) for r in rings])

    def by(points):
        return shapely.distance(areas, shapely.points(points[:, :2])) <= KEPT

    kept = by(found)
    at = np.array([t[:2] for t in trees], float).reshape(-1, 2)
    off = at[~by(at)]
    if len(off):
        kept &= cKDTree(off).query(found[:, :2])[0] > PEAK
    return kept


def against_the_map(found, trees):
    """The share of the map's single trees with a found tree within 3 and 5 m, and the same with every mapped tree
    moved 25 m, which is what chance gives."""
    at = np.array([t[:2] for t in trees])
    near = cKDTree(found[:, :2])

    def share(points):
        d = near.query(points)[0]
        return {f'within {r} m': round(float((d <= r).mean()), 3) for r in (3, 5)}

    moved = [share(at + step) for step in ((25, 0), (-25, 0), (0, 25), (0, -25))]
    both = [(t[2], found[i, 3]) for t, d, i in zip(trees, *near.query(at)) if d <= 3 and t[2] is not None]
    return {'mapped trees': len(at), **share(at),
            'by chance': {k: round(float(np.mean([m[k] for m in moved])), 3) for k in moved[0]},
            'matched needle-leaved marked so': [sum(bool(int(f) & NEEDLE) for n, f in both if n), sum(n for n, _ in both)],
            'matched broad-leaved marked needle': [sum(bool(int(f) & NEEDLE) for n, f in both if not n),
                                                   sum(not n for n, _ in both)]}


def jobs_of(args, data, world, tiles, others):
    """One job for each block of tiles: the nodes to read and the outlines over it."""
    size = world['tileSize']
    boxes, rings = [], []
    for b in data['buildings']:
        r = np.array(b['rings'][0], float).reshape(-1, 2) / 10
        boxes.append((*r.min(0), *r.max(0)))
        rings.append(b['rings'])
    boxes = np.array(boxes)
    campus = Polygon(np.array(world['campus'], float).reshape(-1, 2))
    x0, z0, x1, z1 = campus.bounds
    squares = [(x, z, x + PIECE, z + PIECE) for x in np.arange(x0, x1, PIECE) for z in np.arange(z0, z1, PIECE)
               if campus.intersects(box(x, z, x + PIECE, z + PIECE))]
    nodes = scan.nodes_over(args.scan, data['origin'], np.r_[boxes + [-REACH, -REACH, REACH, REACH], squares])
    scan.fetch(args.scan, nodes)
    where = node_boxes(args.scan, data['origin'], nodes)
    blocks = {}
    for tx, tz in tiles:
        blocks.setdefault((tx // BLOCK, tz // BLOCK), []).append((tx, tz))
    round_others = shapely.bounds(others) if others else np.zeros((0, 4))
    for _, group in sorted(blocks.items()):
        x0, z0 = (min(t[i] for t in group) * size - EDGE for i in (0, 1))
        x1, z1 = ((max(t[i] for t in group) + 1) * size + EDGE for i in (0, 1))

        def over(a):
            return (a[:, 0] < x1) & (a[:, 2] > x0) & (a[:, 1] < z1) & (a[:, 3] > z0)

        yield (args.scan, args.cache, data, [nodes[i] for i in np.flatnonzero(over(where))],
               [rings[i] for i in np.flatnonzero(over(boxes))],
               [others[i] for i in np.flatnonzero(over(round_others))], group, size)


def node_boxes(folder, origin, nodes):
    """x0, z0, x1, z1 (world m) round each node of the octree."""
    bounds = scan.read_json(folder, 'ept.json')['bounds']
    d, x, y = np.array([k.split('-')[:3] for k in nodes], float).T
    side = (bounds[3] - bounds[0]) / 2 ** d
    a, b = bounds[0] + x * side, bounds[1] + y * side
    from_web = Transformer.from_crs(3857, origin['epsg'], always_xy=True)
    e, n = from_web.transform(np.stack([a, a + side, a, a + side]), np.stack([b, b, b + side, b + side]))
    x, z = e - origin['e'], origin['n'] - n
    return np.c_[x.min(0), z.min(0), x.max(0), z.max(0)]


def main():
    args = argparse.ArgumentParser(description='Find the trees in the laser scan.')
    args.add_argument('--cache', default=str(TOOLS / 'cache'), help='folder with outlines.json and the ground grid')
    args.add_argument('--scan', default=str(scan.default_folder()), help='where the scan files are kept')
    args.add_argument('--jobs', type=int, default=2)
    args.add_argument('--report', help='write a JSON report here')
    args = args.parse_args()
    started = time.time()
    data = json.loads((Path(args.cache) / 'outlines.json').read_text(encoding='utf-8'))
    world = json.loads((TOOLS.parent / 'world.config.json').read_text(encoding='utf-8'))
    tiles = baked_tiles(world, json.loads((TOOLS / 'boundary.json').read_text(encoding='utf-8')))
    Path(args.scan).mkdir(parents=True, exist_ok=True)
    woods, singles, others = mapped(args.cache, data['origin'], {b['id'] for b in data['buildings']})
    jobs = list(jobs_of(args, data, world, tiles, others))
    print(f'{len(tiles)} tiles in {len(jobs)} blocks', flush=True)
    trees, covered, drops = {}, {}, {k: 0 for k in DROPS}
    with ProcessPoolExecutor(args.jobs) as pool:
        for n, (found, dropped, cover) in enumerate(pool.map(block_trees, jobs), 1):
            trees.update(found)
            covered.update(cover)
            for k, v in dropped.items():
                drops[k] += v
            print(f'block {n}/{len(jobs)}, {time.time() - started:.0f} s', flush=True)
    # (x, z, height, flags) in world metres, for the report and to leave out the mapped woods
    size = world['tileSize']
    found = np.array([(int(k.split('_')[0]) * size + t[0] / 10, int(k.split('_')[1]) * size + t[1] / 10,
                       t[2] / 10, t[3]) for k in sorted(trees) for t in trees[k]])
    matched = against_the_map(found, singles)     # before the woods are left out: single trees stand in them too
    wood = shapely.contains_xy(woods.buffer(-IN_WOOD), found[:, 0], found[:, 1])
    listed = on_a_structure(found, world.get('noTrees', [])) & ~wood
    plain = on_kept_ground(found, world.get('plainGround', []) + world.get('keptLawns', []), singles) & ~wood & ~listed
    inside = iter(wood | listed | plain)
    for k in sorted(trees):
        trees[k] = [t for t in trees[k] if not next(inside)]
    drops['inside a mapped wood'] = int(wood.sum())
    drops['inside a noTrees ring'] = int(listed.sum())
    drops['on ground kept plain'] = int(plain.sum())
    out = TOOLS / 'trees.json'
    part = out.with_name(out.name + '.part')
    part.write_text(trees_text(trees), newline='\n')
    os.replace(part, out)
    counts = [len(v) for v in trees.values()]
    report = {'trees': sum(counts), 'tiles': len(trees), 'median a tile': float(np.median(counts)),
              'most in a tile': max(counts), 'sure': sum(t[3] & SURE for v in trees.values() for t in v),
              'share of the tiles read finely': round(float(np.mean(list(covered.values()))), 3), 'dropped': drops,
              'against the map': matched, 'bytes': out.stat().st_size, 'seconds': round(time.time() - started)}
    if args.report:
        Path(args.report).write_text(json.dumps(report, indent=1))
    print(json.dumps(report, indent=1))


if __name__ == '__main__':
    main()
