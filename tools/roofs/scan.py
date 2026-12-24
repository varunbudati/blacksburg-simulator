# Downloads the parts of the public laser scan that lie over the buildings, keeps them outside the project, and reads
# the returns over each building. The scan is served as an octree (Entry Point Tile): every node holds its own points.
import http.client
import json
import os
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import laspy
import numpy as np
import shapely
from pyproj import Transformer
from scipy.spatial import cKDTree
from shapely.geometry import Polygon

NAME = 'VA_South_Central_B1_2017'
BASE = f'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/{NAME}/'
AGENT = 'campus-map-bake/1.0'
PAUSES = (2, 5, 15, 40)   # s before a download that broke is tried again
MARGIN = 2.5       # m round each building that is read
PIXEL = 0.5        # m, the grid that picks which returns to keep
NOISE = (7, 18)    # classes the scan marks as noise


def default_folder():
    if os.environ.get('BLACKSBURG_SCAN'):
        return Path(os.environ['BLACKSBURG_SCAN'])
    base = os.environ.get('LOCALAPPDATA')
    return (Path(base) if base else Path.home() / '.cache') / 'blacksburg-simulator' / 'scan'


def download(rel):
    """The bytes of a file of the scan. A connection that breaks is tried again: a town asks for thousands of files."""
    request = urllib.request.Request(BASE + rel, headers={'User-Agent': AGENT})
    for pause in (*PAUSES, None):
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                data = response.read()
                expected = response.headers.get('Content-Length')
            if expected and int(expected) != len(data):
                raise IOError(f'{rel}: got {len(data)} of {expected} bytes')
            return data
        except (OSError, http.client.HTTPException) as error:
            missing = isinstance(error, urllib.error.HTTPError) and error.code < 500
            if pause is None or missing:
                raise
            time.sleep(pause)


def cached(folder, rel):
    """The file from the scan, downloaded once. It only gets its name when it is complete."""
    path = Path(folder) / rel.replace('/', '_')
    if not path.exists():
        data = download(rel)
        part = path.with_name(path.name + '.part')
        part.write_bytes(data)
        os.replace(part, path)
    return path


def read_json(folder, rel):
    return json.loads(cached(folder, rel).read_bytes())


def building_polygon(building):
    rings = [np.array(r, float).reshape(-1, 2) / 10 for r in building['rings']]
    return shapely.make_valid(Polygon(rings[0], rings[1:]))


def nodes_over(folder, origin, boxes):
    """Names of the octree nodes that touch any of the boxes (x0, z0, x1, z1 in world metres)."""
    bounds = read_json(folder, 'ept.json')['bounds']
    to_web = Transformer.from_crs(origin['epsg'], 3857, always_xy=True)
    boxes = np.array(boxes, float)
    x0, z0, x1, z1 = boxes.T
    xs = np.stack([x0, x1, x0, x1]) + origin['e']
    ys = origin['n'] - np.stack([z0, z0, z1, z1])
    wx, wy = to_web.transform(xs, ys)
    low = np.stack([wx.min(0), wy.min(0)])
    high = np.stack([wx.max(0), wy.max(0)])
    hierarchy = read_json(folder, 'ept-hierarchy/0-0-0-0.json')
    found = []

    def visit(d, x, y, z):
        key = f'{d}-{x}-{y}-{z}'
        size = (bounds[3] - bounds[0]) / 2 ** d
        a, b = bounds[0] + x * size, bounds[1] + y * size
        if key not in hierarchy or not ((low[0] <= a + size) & (high[0] >= a) & (low[1] <= b + size) & (high[1] >= b)).any():
            return
        if hierarchy[key] == -1:
            hierarchy.update(read_json(folder, f'ept-hierarchy/{key}.json'))
        if hierarchy[key] > 0:
            found.append(key)
        for i in range(8):
            visit(d + 1, 2 * x + (i & 1), 2 * y + (i >> 1 & 1), 2 * z + (i >> 2 & 1))

    visit(0, 0, 0, 0)
    return sorted(found)


def fetch(folder, keys):
    Path(folder).mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda k: cached(folder, f'ept-data/{k}.laz'), keys))


class Ground:
    """The terrain grid the outlines file names, as heights above the world's zero."""

    def __init__(self, cache, spec):
        grid = np.fromfile(Path(cache) / spec['file'], '<f4').reshape(spec['height'], spec['width'])
        self.grid, self.spec = grid - spec['zero'], spec

    def at(self, x, z):
        s = self.spec
        fx = np.clip((x - s['minX']) / s['step'], 0, s['width'] - 1.001)
        fz = np.clip((z - s['minZ']) / s['step'], 0, s['height'] - 1.001)
        i, j = fx.astype(int), fz.astype(int)
        a, b, g = fx - i, fz - j, self.grid
        return (g[j, i] * (1 - a) * (1 - b) + g[j, i + 1] * a * (1 - b)
                + g[j + 1, i] * (1 - a) * b + g[j + 1, i + 1] * a * b)


def mask_of(polygons):
    """A grid of the pixels within MARGIN of any building."""
    bounds = np.array([p.bounds for p in polygons])
    x0, z0 = bounds[:, :2].min(0) - MARGIN - 1
    x1, z1 = bounds[:, 2:].max(0) + MARGIN + 1
    mask = np.zeros((int((z1 - z0) / PIXEL) + 1, int((x1 - x0) / PIXEL) + 1), bool)
    for p in polygons:
        wide = p.buffer(MARGIN)
        a, b, c, d = wide.bounds
        i0, j0, i1, j1 = int((a - x0) / PIXEL), int((b - z0) / PIXEL), int((c - x0) / PIXEL) + 1, int((d - z0) / PIXEL) + 1
        gx, gz = np.meshgrid(x0 + (np.arange(i0, i1) + 0.5) * PIXEL, z0 + (np.arange(j0, j1) + 0.5) * PIXEL)
        mask[j0:j1, i0:i1] |= shapely.contains_xy(wide, gx.ravel(), gz.ravel()).reshape(gx.shape)
    return mask, x0, z0


def read_node(key, folder, wanted, ground, origin, from_web):
    """The returns of one node that lie where the mask wants them."""
    mask, x0, z0 = wanted
    las = laspy.read(cached(folder, f'ept-data/{key}.laz'))
    e, n = from_web.transform(np.asarray(las.x), np.asarray(las.y))
    x, z = e - origin['e'], origin['n'] - n
    i, j = np.floor((x - x0) / PIXEL).astype(int), np.floor((z - z0) / PIXEL).astype(int)
    ok = (i >= 0) & (j >= 0) & (i < mask.shape[1]) & (j < mask.shape[0]) & ~np.isin(np.asarray(las.classification), NOISE)
    ok[ok] = mask[j[ok], i[ok]]
    x, z = x[ok], z[ok]
    y = np.asarray(las.z)[ok] - ground.spec['zero']
    last = (np.asarray(las.return_number) == np.asarray(las.number_of_returns))[ok]
    return (x.astype(np.float32), z.astype(np.float32), y.astype(np.float32),
            (y - ground.at(x, z)).astype(np.float32), last)


def points_of(folder, cache, data, buildings, jobs):
    """For each building, the returns within MARGIN of its outline: x, z (world m), y (m above the world's zero), agl
    (m above the ground) and last (the last return of its pulse)."""
    polygons = [building_polygon(b) for b in buildings]
    boxes = [(a - MARGIN, b - MARGIN, c + MARGIN, d + MARGIN) for a, b, c, d in (p.bounds for p in polygons)]
    keys = nodes_over(folder, data['origin'], boxes)
    fetch(folder, keys)
    wanted, ground = mask_of(polygons), Ground(cache, data['ground'])
    from_web = Transformer.from_crs(3857, data['origin']['epsg'], always_xy=True)
    # threads, not processes: the work is done outside Python's lock, and the ground grid need not be copied
    with ThreadPoolExecutor(jobs) as pool:
        read = list(pool.map(lambda k: read_node(k, folder, wanted, ground, data['origin'], from_web), keys))
    # a block can lie wholly outside the scan
    read = read or [(*(np.empty(0, np.float32) for _ in range(4)), np.empty(0, bool))]
    x, z, y, agl, last = (np.concatenate(c) for c in zip(*read))
    tree = cKDTree(np.c_[x, z])
    for a, b, c, d in boxes:
        near = np.array(sorted(tree.query_ball_point([(a + c) / 2, (b + d) / 2], np.hypot(c - a, d - b) / 2)), int)
        near = near[(x[near] >= a) & (x[near] <= c) & (z[near] >= b) & (z[near] <= d)]
        yield {'x': x[near].astype(float), 'z': z[near].astype(float), 'y': y[near].astype(float),
               'agl': agl[near].astype(float), 'last': last[near]}
