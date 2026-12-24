# Makes tools/roofs.json: a roof for each building of tools/cache/outlines.json, fitted to the public laser scan.
# Developer only: the map data is baked from the file this writes, so nobody else needs Python or the scan.
#   python tools/roofs/make.py [--cache tools/cache] [--scan DIR] [--jobs 5] [--only id,id] [--report FILE]
import os

# one thread each, so that several processes do not fight over the processor and the same input gives the same numbers
for _name in ('OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS'):
    os.environ[_name] = '1'

import argparse
import json
import time
from multiprocessing import Pool
from pathlib import Path

import numpy as np
import shapely
from scipy.spatial import cKDTree
from shapely.geometry import Polygon

import fit
import scan
import shape

TOOLS = Path(__file__).resolve().parent.parent
HOUSE_LIKE = {'house', 'detached', 'semidetached_house', 'bungalow', 'terrace', 'garage', 'garages', 'carport', 'shed',
              'church', 'chapel', 'synagogue', 'barn', 'stable', 'cowshed', 'farm_auxiliary'}
RULE_LIMIT = 400     # m2: a bigger building than this is never guessed at
SMALL = 250          # m2
OPEN_GROUND = 0.4    # share of a big outline: more than this and the building there now was not there then
UNDER_DOOR = {'garage', 'garages', 'carport', 'shed', 'roof', 'parking', 'greenhouse'}   # these may be lower than a door
CANOPY_RISE = 2.0    # m above the lower roof: a return this high may be the top of a tree
CANOPY_SHARE = 0.2   # of the returns round it: more than this from pulses that went on and it is leaves, not a roof
ONE_LEVEL = 0.3      # m: returns this close in height lie on one surface...
LEVEL_SHARE = 0.8    # ...and when this share of those round a return do, it is a roof's edge, not a leaf


def leaves_of_trees(pts, roof):
    """Which of the roof returns are a tree's. A roof sends one echo back per pulse; leaves let part of the pulse on,
    so round a return in a tree much of what is at its height and above came from pulses that also went further. The
    rim of a raised block splits pulses too; there all of it lies at one level, which leaves do not."""
    y = pts['y']
    high = np.flatnonzero(roof & (y > np.percentile(y[roof], 25) + CANOPY_RISE)) if roof.any() else []
    out = np.zeros(len(y), bool)
    if len(high):
        at = np.c_[pts['x'], pts['z']]
        for i, near in zip(high, cKDTree(at).query_ball_point(at[high], 1.0)):
            above = np.array(near)[y[near] > y[i] - 1.0]
            level = len(above) >= 4 and (np.abs(y[above] - y[i]) <= ONE_LEVEL).mean() >= LEVEL_SHARE
            out[i] = not level and (~pts['last'][above]).mean() > CANOPY_SHARE
    return out


def roof_points(building, outline, pts):
    """One height per square of roof (x, z, y), the size of the squares, how much of the roof the scan covers, and every
    roof return with the height of the ground under it."""
    inner = outline.buffer(-0.3)
    if inner.is_empty or inner.area < 6:
        inner = outline
    x, z, y, agl = (pts[k] for k in ('x', 'z', 'y', 'agl'))
    inside = shapely.contains_xy(inner, x, z) & pts['last']
    ground = float((agl[inside] < 1.0).mean()) if inside.any() else 1.0
    roof = inside & (agl > 2.0)
    if building['k'] != 'greenhouse':    # glass lets the pulse through as leaves do
        roof &= ~leaves_of_trees(pts, roof)
    x, z, y = x[roof], z[roof], y[roof]
    returns = {'x': x, 'z': z, 'y': y, 'ground': y - agl[roof]}
    x0, z0, x1, z1 = inner.bounds

    def cover(cell):
        gx, gz = np.meshgrid(x0 + cell * (np.arange(int((x1 - x0) / cell) + 1) + 0.5),
                             z0 + cell * (np.arange(int((z1 - z0) / cell) + 1) + 0.5))
        total = int(shapely.contains_xy(inner, gx.ravel(), gz.ravel()).sum())
        filled = len({(int((a - x0) // cell), int((b - z0) // cell)) for a, b in zip(x, z)})
        return min(1.0, filled / max(1, total))

    stats = {'cover': round(cover(1.0), 2), 'ground': round(ground, 2)}
    # coarser squares where the returns are few
    cell = next((c for c, least in ((0.6, 0.5), (1.0, 0.4)) if cover(c) >= least), 1.4)
    if len(y):
        key = np.floor((z - z0) / cell).astype(int) * 100000 + np.floor((x - x0) / cell).astype(int)
        order = np.lexsort((z, x, y, key))
        _, start, count = np.unique(key[order], return_index=True, return_counts=True)
        sel = order[start + count // 2]      # the middle return of each square
        x, z, y = x[sel], z[sel], y[sel]
        keep = y < np.percentile(y, 99.3) + 1.0      # the few highest are branches
        x, z, y = x[keep], z[keep], y[keep]
    return (x, z, y), cell, stats, returns


def height_on(entry, x, z):
    """The height (m) of the roof as it will be drawn, triangle by triangle, at each point; NaN outside it."""
    v = np.array(entry['v'], float).reshape(-1, 3) / [10, 10, 100]
    out = np.full(len(x), np.nan)
    for part in entry['p']:
        for face in part[1:]:
            pts = v[face]
            at = {(p[0], p[1]): p[2] for p in pts}
            for tri in shapely.get_parts(shapely.constrained_delaunay_triangles(Polygon(pts[:, :2]))):
                a, b, c = np.asarray(tri.exterior.coords)[:3]
                det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
                if abs(det) < 1e-12:
                    continue
                s = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (z - a[1])) / det
                t = ((b[0] - a[0]) * (z - a[1]) - (x - a[0]) * (b[1] - a[1])) / det
                on = (s >= -1e-9) & (t >= -1e-9) & (s + t <= 1 + 1e-9)
                ha, hb, hc = (at[tuple(q)] for q in (a, b, c))
                out[on] = ha + s[on] * (hb - ha) + t[on] * (hc - ha)
    return out


def measure(entry, cells):
    x, z, y = cells
    off = np.abs(y - height_on(entry, x, z))
    off = off[~np.isnan(off)]
    if not len(off):
        return {}
    return {'median': round(float(np.median(off)), 3), 'within05': round(float((off < 0.5).mean()), 3),
            'within1': round(float((off < 1.0).mean()), 3)}


def grounded(parts, returns):
    """Gives each part the height of the ground under it, where the scan has returns over it: on a slope a low wing
    stands on lower ground than the building's base, and its door is measured from there."""
    for part in parts:
        under = shapely.contains_xy(shapely.union_all([poly for poly, _ in part['faces']]), returns['x'], returns['z'])
        if under.any():
            part['ground'] = float(np.median(returns['ground'][under]))
    return parts


def entry_of(building, parts, source, returns):
    door = 0 if building['k'] in UNDER_DOOR else shape.DOOR
    made = shape.build(building['rings'], grounded(parts, returns), building['y'], building['y0'], door, returns)
    if made is None or shape.problems(building['rings'], made, building['y'], building['y0']):
        return None
    if max(made['v'][2::3]) < (building['y'] + 1.5) * 100:
        return None
    return {'key': building['key'], 'from': source, **made}


def meets(m):
    return m.get('median', 9) <= 0.3 and m.get('within05', 0) >= 0.75


def fitted(building, outline, cells, cell, returns):
    """The roof from the scan and how close it is, or None."""
    x, z, y = cells
    best = entry_of(building, fit.fit_parts(outline, x, z, y, cell), 'scan', returns)
    measured = measure(best, cells) if best else {}
    area = building['area']
    if best is None or area < RULE_LIMIT:
        one = entry_of(building, fit.single_parts(outline, x, z, y), 'scan', returns)
        if one:
            m = measure(one, cells)
            poor = area < SMALL and not meets(measured)
            no_worse = m['within05'] >= measured.get('within05', 0) - 0.02 and m['median'] <= measured.get('median', 9) + 0.02
            # a clean single roof is better than a busy one that is only a little closer
            clean = m['median'] <= 0.2 and m['within05'] >= 0.85 and m['within05'] >= measured.get('within05', 0) - 0.05
            if best is None or (poor and no_worse) or clean:
                best, measured = one, m
    return best, measured


def roof_for(building, pts):
    """The entry of roofs.json for a building (or None), and what the report says about it."""
    started = time.time()
    outline = max(fit.pieces(scan.building_polygon(building)), key=lambda q: q.area)
    info = {'id': building['id'], 'name': building['name'], 'k': building['k'], 'area': building['area'],
            'mapHeight': building['h'], 'from': None, 'why': None}
    cells, cell, stats, returns = roof_points(building, outline, pts)
    info.update(stats)
    y = cells[2]
    missing = len(y) < 8 or (stats['cover'] < 0.35 and stats['ground'] > 0.5)
    # a newer building on the site of an older one; glass lets the laser through, so greenhouses are not judged so
    replaced = building['area'] >= RULE_LIMIT and stats['ground'] > OPEN_GROUND and building['k'] != 'greenhouse'
    entry = measured = None
    if missing:
        info['why'] = 'not in the scan'
    elif replaced:
        info['why'] = f"{stats['ground']:.0%} of the outline was open ground in the scan"
    else:
        entry, measured = fitted(building, outline, cells, cell, returns)
        if entry is None:
            info['why'] = 'no valid roof from the fit'
        elif measured.get('within1', 0) < 0.6:
            info['why'] = f"the scan does not look like a roof ({measured.get('within1', 0):.0%} within 1 m)"
            entry = None
    if entry is None and building['k'] in HOUSE_LIKE and building['area'] < RULE_LIMIT:
        ridge = building['y'] + building['h']
        if not missing and len(y) >= 12:
            seen = float(np.percentile(y, 95))
            # a height far over the map's on a building the fit gave up on is more likely a tree than a ridge
            if building['y'] + 2.5 <= seen <= building['y'] + max(building['h'] + 3, 1.5 * building['h']):
                ridge = seen
        lowest = building['y0'] + 1.5
        entry = entry_of(building, fit.rule_parts(outline, max(ridge, lowest + 0.5), building['y'], lowest), 'rule',
                         returns)
        measured = measure(entry, cells) if entry and not missing else {}
    if entry:
        info.update(measured or {}, **{'from': entry['from']}, parts=len(entry['p']),
                    types=[p[0] for p in entry['p']], vertices=len(entry['v']) // 3,
                    top=round(max(entry['v'][2::3]) / 100 - building['y'], 2))
    info['seconds'] = round(time.time() - started, 2)
    return entry, info


def roofs_text(roofs):
    lines = [f'{json.dumps(k)}: {json.dumps(roofs[k], separators=(",", ":"))}' for k in sorted(roofs)]
    return f'{{ "v": 1, "scan": "USGS {scan.NAME}", "buildings": {{\n' + ',\n'.join(lines) + '\n} }\n'


def _one(job):
    return roof_for(*job)


def main():
    args = argparse.ArgumentParser(description='Make roof shapes from the laser scan.')
    args.add_argument('--cache', default=str(TOOLS / 'cache'), help='folder with outlines.json and the ground grid')
    args.add_argument('--scan', default=str(scan.default_folder()), help='where the scan files are kept')
    args.add_argument('--jobs', type=int, default=5)
    args.add_argument('--only', help='comma-separated ids; the other roofs already in the file stay')
    args.add_argument('--report', help='write a JSON report here')
    args = args.parse_args()
    started = time.time()
    data = json.loads((Path(args.cache) / 'outlines.json').read_text())
    buildings = data['buildings']
    out = TOOLS / 'roofs.json'
    roofs = {}
    if args.only:
        wanted = set(args.only.split(','))
        unknown = wanted - {b['id'] for b in buildings}
        if unknown:
            raise SystemExit(f'not in outlines.json: {", ".join(sorted(unknown))}')
        buildings = [b for b in buildings if b['id'] in wanted]
        if out.exists():
            roofs = json.loads(out.read_text())['buildings']
    Path(args.scan).mkdir(parents=True, exist_ok=True)
    print(f'reading the scan, buildings: {len(buildings)}', flush=True)
    jobs = list(zip(buildings, scan.points_of(args.scan, args.cache, data, buildings, args.jobs)))
    jobs.sort(key=lambda j: -j[0]['area'])     # the slow ones first
    print(f'fitting ({time.time() - started:.0f} s so far)', flush=True)
    with Pool(args.jobs) as pool:
        made = list(pool.imap_unordered(_one, jobs, chunksize=1))
    for entry, info in made:
        roofs.pop(info['id'], None)
        if entry:
            roofs[info['id']] = entry
    out.write_text(roofs_text(roofs), newline='\n')
    infos = sorted((i for _, i in made), key=lambda i: i['id'])
    seconds = round(time.time() - started)
    if args.report:
        Path(args.report).write_text(json.dumps({'seconds': seconds, 'buildings': infos}, indent=1))
    scanned = [i for i in infos if i['from'] == 'scan']
    print(f"{len(scanned)} roofs from the scan ({sum(meets(i) for i in scanned)} close to it), "
          f"{sum(i['from'] == 'rule' for i in infos)} by rule, {sum(i['from'] is None for i in infos)} left as the map "
          f"says; {len(roofs)} in {out.name} ({out.stat().st_size / 1024:.0f} KB), {seconds} s")


if __name__ == '__main__':
    main()
