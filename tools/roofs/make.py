# Makes tools/roofs.json: a roof for each building of tools/cache/outlines.json, fitted to the public laser scan.
# Developer only: the map data is baked from the file this writes, so nobody else needs Python or the scan.
# The buildings are made a block at a time, and each finished block is kept in <cache>/roofs-parts, so that a run that
# was stopped goes on where it was. A roof already fitted to the scan for the same outline is kept as it is.
#   python tools/roofs/make.py [--cache tools/cache] [--scan DIR] [--jobs 5] [--only id,id] [--refit] [--report FILE]
import os

# one thread each, so that several processes do not fight over the processor and the same input gives the same numbers
for _name in ('OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS'):
    os.environ[_name] = '1'

import argparse
import json
import math
import time
from concurrent.futures import ProcessPoolExecutor     # unlike a multiprocessing Pool it notices a helper that died
from pathlib import Path

import numpy as np
import shapely
from scipy.spatial import cKDTree
from shapely.geometry import Polygon

import fit
import scan
import shape

TOOLS = Path(__file__).resolve().parent.parent
BLOCK = 1024         # m: the scan is read for one such square at a time, so that a whole town fits in memory
HOUSE_LIKE = {'house', 'detached', 'semidetached_house', 'bungalow', 'terrace', 'garage', 'garages', 'carport', 'shed',
              'church', 'chapel', 'synagogue', 'barn', 'stable', 'cowshed', 'farm_auxiliary'}
RULE_LIMIT = 400     # m2: a bigger building than this is never guessed at
SMALL = 250          # m2
TREE_AREA = 200      # m2: a smaller roof than this may be nothing but the tree over the building...
TREE_AGREE = 0.8     # ...when less than this share of its returns lies close to it...
TREE_RISE = 3.0, 1.75   # ...and its top is this many metres, and this many times, over the height the map gives
NO_TREE = {'container'}      # tanks and silos stand tall and round, which no flat plane fits well
OPEN_GROUND = 0.4    # share of a big outline: more than this and the building there now was not there then
NEW_COVER, NEW_OPEN = 0.8, 0.15   # a building marked new whose outline the scan covers this much, with this little ground...
NEW_NEAR = 2.0      # ...under a fit that ends this near the map's height, stood when the scan was flown, if the fit is
NEW_CLOSE = 0.7     # close: this share of its squares within 0.5 m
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


def standing_then(building, outline, cells, cell, stats, returns):
    """The fit and its measure for a building marked new that the scan shows after all, else None. The mark comes from
    a certificate of occupancy, which is also given for a renovation."""
    if len(cells[2]) < 8 or stats['cover'] < NEW_COVER or stats['ground'] > NEW_OPEN:
        return None
    entry, measured = fitted(building, outline, cells, cell, returns)
    if entry is None or measured.get('median', 9) > 0.3 or measured.get('within05', 0) < NEW_CLOSE:
        return None
    top = max(entry['v'][2::3]) / 100 - building['y']
    return (entry, measured) if abs(top - building['h']) <= NEW_NEAR else None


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


def a_tree(building, entry, measured):
    """Whether this fit of a small building is the tree over it: far higher than the map says and ragged."""
    if building['area'] >= TREE_AREA or building['k'] in NO_TREE or measured.get('within05', 1) >= TREE_AGREE:
        return False
    rise = max(entry['v'][2::3]) / 100 - building['y']
    return rise > max(building['h'] + TREE_RISE[0], TREE_RISE[1] * building['h'])


def roof_for(building, pts):
    """The entry of roofs.json for a building (or None), and what the report says about it."""
    started = time.time()
    outline = max(fit.pieces(scan.building_polygon(building)), key=lambda q: q.area)
    info = {'id': building['id'], 'name': building['name'], 'k': building['k'], 'area': building['area'],
            'mapHeight': building['h'], 'from': None, 'why': None}
    new = building.get('new', False)
    cells, cell, stats, returns = roof_points(building, outline, pts)
    then = standing_then(building, outline, cells, cell, stats, returns) if new else None
    if new and not then:      # the scan is older than the building: none of its returns belong to it
        returns = {k: np.zeros(0) for k in ('x', 'z', 'y', 'ground')}
        missing, replaced = True, False
    else:
        info.update(stats)
        y = cells[2]
        missing = len(y) < 8 or (stats['cover'] < 0.35 and stats['ground'] > 0.5)
        # a newer building on the site of an older one; glass lets the laser through, so greenhouses are not judged so
        replaced = building['area'] >= RULE_LIMIT and stats['ground'] > OPEN_GROUND and building['k'] != 'greenhouse'
    entry = measured = None
    if then:
        entry, measured = then
    elif new:
        info['why'] = 'newer than the scan'
    elif missing:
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
        elif a_tree(building, entry, measured):
            info['why'] = 'a tree stands over it: the roof found is far higher than the map says, and ragged'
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
    return f'{{ "v": 1, "scan": "USGS {scan.NAME}", "outlines": "OpenStreetMap contributors, ODbL", "buildings": {{\n' + ',\n'.join(lines) + '\n} }\n'


def failed(building, error):
    return {'id': building['id'], 'name': building.get('name'), 'k': building.get('k'), 'area': building.get('area'),
            'mapHeight': building.get('h'), 'from': None, 'why': f'failed: {type(error).__name__}: {error}',
            'failed': True}


def _one(job):
    try:
        return roof_for(*job)
    except Exception as error:     # one odd building must not cost the run
        return None, failed(job[0], error)


def stamp_of(building):
    """What a roof in a part was made from: the outline, the map's height, whether the scan can show it, the ground
    under the building and its kind."""
    return (f"{building['key']}:{building['h']}:{2 * int(building.get('new', False))}"
            f":{building['y']}:{building['y0']}:{building['k']}")


def from_scan(entry, building):
    """Whether this entry of roofs.json is a scan roof that still fits the building. A rule roof never counts: it came
    from a height that may have changed since."""
    return bool(entry) and entry['from'] == 'scan' and entry['key'] == building['key'] and not building.get('new')


def block_of(building):
    try:
        middle = scan.building_polygon(building).centroid
        return math.floor(middle.x / BLOCK), math.floor(middle.y / BLOCK)
    except Exception:      # it fails again when its block is made, and is reported there
        return 0, 0


def write_whole(path, text):
    """The file only gets its name when it is complete."""
    part = path.with_name(path.name + '.part')
    part.write_text(text, newline='\n')
    os.replace(part, path)


def read_part(path):
    """What earlier runs made of one block: the stamp of each building, the roofs, and what the report says."""
    part = json.loads(path.read_text()) if path.exists() else {}
    if part.get('v') != 1:
        return {'keys': {}, 'roofs': {}, 'report': {}}
    return {**part, 'report': {i['id']: i for i in part['report']}}


def write_part(path, part):
    report = [part['report'][k] for k in sorted(part['report'])]
    write_whole(path, json.dumps({'v': 1, 'keys': part['keys'], 'roofs': part['roofs'], 'report': report},
                                 separators=(',', ':')))


def make_block(pool, args, data, buildings):
    """(entry, info) for each building of one block, with only its own part of the scan in memory."""
    made, good = [], []
    for b in buildings:
        try:
            if not scan.building_polygon(b).area > 0:
                raise ValueError('the outline has no area')
            good.append(b)
        except Exception as error:
            made.append((None, failed(b, error)))
    points = scan.points_of(args.scan, args.cache, data, good, args.jobs) if good else []
    jobs = list(zip(good, points))
    jobs.sort(key=lambda j: -j[0]['area'])     # the slow ones first
    return made + list(pool.map(_one, jobs))


def main():
    args = argparse.ArgumentParser(description='Make roof shapes from the laser scan.')
    args.add_argument('--cache', default=str(TOOLS / 'cache'), help='folder with outlines.json and the ground grid')
    args.add_argument('--scan', default=str(scan.default_folder()), help='where the scan files are kept')
    args.add_argument('--jobs', type=int, default=5)
    args.add_argument('--only', help='comma-separated ids, made again; the other roofs already in the file stay')
    args.add_argument('--refit', action='store_true', help='make every roof again, whatever was made before')
    args.add_argument('--report', help='write a JSON report here')
    args = args.parse_args()
    started = time.time()
    data = json.loads((Path(args.cache) / 'outlines.json').read_text())
    buildings = data['buildings']
    out = TOOLS / 'roofs.json'
    old = json.loads(out.read_text())['buildings'] if out.exists() else {}
    if args.only:
        wanted = set(args.only.split(','))
        unknown = wanted - {b['id'] for b in buildings}
        if unknown:
            raise SystemExit(f'not in outlines.json: {", ".join(sorted(unknown))}')
        buildings = [b for b in buildings if b['id'] in wanted]
    again = args.refit or bool(args.only)

    blocks = {}
    for b in buildings:
        blocks.setdefault(block_of(b), []).append(b)
    folder = Path(args.cache) / 'roofs-parts'
    folder.mkdir(exist_ok=True)
    files = {k: folder / f'{k[0]}_{k[1]}.json' for k in blocks}
    parts = {k: read_part(files[k]) for k in blocks}
    kept, todo = {}, {}
    for k in sorted(blocks):
        for b in blocks[k]:
            entry = old.get(b['id'])
            if not again and from_scan(entry, b):
                kept[b['id']] = entry
            elif again or parts[k]['keys'].get(b['id']) != stamp_of(b):
                todo.setdefault(k, []).append(b)

    total = sum(len(group) for group in todo.values())
    print(f'buildings: {len(buildings)}, made before: {len(buildings) - total}, to make: {total} '
          f'in {len(todo)} blocks', flush=True)
    Path(args.scan).mkdir(parents=True, exist_ok=True)
    done, fitting = 0, time.time()
    with ProcessPoolExecutor(args.jobs) as pool:
        for k, group in todo.items():
            part = parts[k]
            for entry, info in make_block(pool, args, data, group):
                ident = info['id']
                part['keys'].pop(ident, None)
                part['roofs'].pop(ident, None)
                part['report'][ident] = info
                if not info.get('failed'):     # a failed one has no stamp, so the next run tries it again
                    part['keys'][ident] = stamp_of(next(b for b in group if b['id'] == ident))
                if entry:
                    part['roofs'][ident] = entry
            write_part(files[k], part)
            done += len(group)
            spent = time.time() - fitting
            print(f'block {k[0]}_{k[1]}: {done}/{total}, {spent:.0f} s, about {spent / done * (total - done):.0f} s left',
                  flush=True)

    # in today's text form: the roofs taken over, and those of the parts made for the outlines as they are now
    roofs = dict(old) if args.only else {}
    infos = []
    for k in blocks:
        for b in blocks[k]:
            ident = b['id']
            roofs.pop(ident, None)
            if ident in kept:
                roofs[ident] = kept[ident]
                infos.append({'id': ident, 'name': b['name'], 'k': b['k'], 'area': b['area'], 'mapHeight': b['h'],
                              'from': 'scan', 'why': None, 'kept': True})
                continue
            if parts[k]['keys'].get(ident) == stamp_of(b) and ident in parts[k]['roofs']:
                roofs[ident] = parts[k]['roofs'][ident]
            info = parts[k]['report'][ident]
            if again and info.get('failed') and from_scan(old.get(ident), b):     # an error must not cost a good roof
                roofs[ident] = old[ident]
                info = {**info, 'from': 'scan', 'kept': True}
            infos.append(info)
    write_whole(out, roofs_text(roofs))
    infos.sort(key=lambda i: i['id'])
    seconds = round(time.time() - started)
    if args.report:
        Path(args.report).write_text(json.dumps({'seconds': seconds, 'buildings': infos}, indent=1))
    scanned = [i for i in infos if i['from'] == 'scan']
    over = sum('kept' in i for i in scanned)
    errors = [i['id'] for i in infos if 'failed' in i]
    print(f"{len(scanned)} roofs from the scan ({over} taken over; of the other {len(scanned) - over}, "
          f"{sum(meets(i) for i in scanned)} close to it), {sum(i['from'] == 'rule' for i in infos)} by rule, "
          f"{sum(i['from'] is None for i in infos)} left as the map says; {len(errors)} failed; "
          f"{len(roofs)} in {out.name} ({out.stat().st_size / 1024:.0f} KB), {seconds} s")
    if errors:
        print(f"failed, to be made again with --only: {', '.join(errors)}")


if __name__ == '__main__':
    main()
