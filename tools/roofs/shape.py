# Turns the fitted roof faces into the exact form the map data holds: corners in whole decimetres, heights in whole
# centimetres, neighbours that share whole edges, and outer edges that follow the outline. `problems` checks that form.
import numpy as np
import shapely
from shapely.geometry import LineString, Polygon

from fit import held

SNAP_CORNER = 2.0      # dm: a face corner this near a corner of the outline is that corner
TINY_AREA = 200        # dm2: smaller pieces look like damage once drawn
TINY_WIDTH = 5.0       # dm: and so do slivers
STEP = 25              # cm: a lower step than this is noise, not a step
OVERRUN = 0.1          # m a plane may pass what the scan saw before it is levelled off: one step of the grid on a slope
LOWEST = 150           # cm above the lowest ground
DOOR = 240             # cm above the ground there: a roof with walls under it is no lower than a door
NEEDLE = 3000          # dm2: a face smaller than this...
NEEDLE_DROP = 2.0      # m: ...that stands this far over the returns inside it is the tail of a neighbour's roof
HIGHEST = 7000         # cm above the building's base


# ---------- whole-number geometry ----------
def cross(o, a, b):
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def twice_area(points):
    return sum(points[i - 1][0] * points[i][1] - points[i][0] * points[i - 1][1] for i in range(len(points)))


def between(p, a, b):
    """p lies on the segment a-b but is neither end."""
    if p == a or p == b or cross(a, b, p):
        return False
    return min(a[0], b[0]) <= p[0] <= max(a[0], b[0]) and min(a[1], b[1]) <= p[1] <= max(a[1], b[1])


def segments_meet(a, b, c, d):
    """Two segments cross or touch anywhere."""
    d1, d2, d3, d4 = cross(c, d, a), cross(c, d, b), cross(a, b, c), cross(a, b, d)
    if ((d1 > 0 > d2) or (d1 < 0 < d2)) and ((d3 > 0 > d4) or (d3 < 0 < d4)):
        return True
    return between(a, c, d) or between(b, c, d) or between(c, a, b) or between(d, a, b) or a in (c, d) or b in (c, d)


def segments_cross(a, b, c, d):
    """Two segments cross at a point inside both."""
    d1, d2, d3, d4 = cross(c, d, a), cross(c, d, b), cross(a, b, c), cross(a, b, d)
    return ((d1 > 0 > d2) or (d1 < 0 < d2)) and ((d3 > 0 > d4) or (d3 < 0 < d4))


def pairs(seq):
    return [(seq[i], seq[(i + 1) % len(seq)]) for i in range(len(seq))]


def ring_points(ring):
    return [(ring[i], ring[i + 1]) for i in range(0, len(ring), 2)]


# ---------- the check ----------
def problems(rings, roof, y, y0):
    """What is wrong with a roof, as a list of sentences; empty when it is valid.
    rings: outline in decimetres. roof: {'v': [x, z, y_cm, ...], 'p': [[type, face, ...]]}. y, y0: metres."""
    found = []
    v = roof['v']
    verts = [(v[i], v[i + 1], v[i + 2]) for i in range(0, len(v), 3)]
    if any(not isinstance(n, int) for n in v):
        return ['a number that is not whole']
    if len(set(verts)) != len(verts):
        found.append('two vertices in the same place')
    faces = [face for part in roof['p'] for face in part[1:]]
    if not faces:
        return ['no face']

    edges, area2 = {}, 0
    for k, face in enumerate(faces):
        if len(face) < 3:
            found.append(f'face {k} has fewer than 3 vertices')
            continue
        pts = [verts[i][:2] for i in face]
        if len(set(pts)) != len(pts):
            found.append(f'face {k} repeats a corner')
            continue
        a = twice_area(pts)
        if a <= 0:
            found.append(f'face {k} has no positive area')
        area2 += a
        sides = pairs(pts)
        n = len(sides)
        for i in range(n):
            a0, a1 = sides[i]
            nxt = sides[(i + 1) % n][1]
            folds = between(nxt, a0, a1) or between(a0, a1, nxt)
            if folds or any(segments_meet(a0, a1, *sides[j]) for j in range(i + 2, n) if (j + 1) % n != i):
                found.append(f'face {k} crosses itself')
                break
        for a0, a1 in sides:
            if (a0, a1) in edges:
                found.append(f'an edge is run twice the same way, at {a0} {a1}')
            edges[a0, a1] = k

    points = sorted({p for e in edges for p in e})
    if points:
        xs = np.array([p[0] for p in points])
        for a0, a1 in edges:
            lo = np.searchsorted(xs, min(a0[0], a1[0]), 'left')
            hi = np.searchsorted(xs, max(a0[0], a1[0]), 'right')
            if any(between(points[i], a0, a1) for i in range(lo, hi)):
                found.append(f'a corner lies in the middle of an edge, {a0} {a1}')
                break
    sides = sorted(edges, key=lambda e: min(e[0][0], e[1][0]))
    for i, (a0, a1) in enumerate(sides):
        right = max(a0[0], a1[0])
        j = i + 1
        while j < len(sides) and min(sides[j][0][0], sides[j][1][0]) <= right:
            if segments_cross(a0, a1, *sides[j]):
                found.append(f'two edges cross at {a0} {a1}')
                break
            j += 1

    found += outline_problems(rings, [e for e in edges if (e[1], e[0]) not in edges])

    want = sum(twice_area(ring_points(r)) for r in rings)
    if abs(area2 - want) * 100 > want:
        found.append(f'the faces cover an area of {area2 / 2} where the outline has {want / 2}')

    heights = [p[2] for p in verts]
    if min(heights) < round(y0 * 100) + LOWEST:
        found.append('the roof is too low')
    if max(heights) > round(y * 100) + HIGHEST:
        found.append('the roof is too high')
    return found


def outline_problems(rings, outer):
    """The outer edges must make one loop along each ring of the outline."""
    step = {}
    for a, b in outer:
        if a in step:
            return ['the outer edges do not make simple loops']
        step[a] = b
    loops = []
    left = dict(step)
    while left:
        start = min(left)
        loop, p = [], start
        while p in left:
            loop.append(p)
            p = left.pop(p)
        if p != start:
            return ['the outer edges do not make closed loops']
        loops.append(loop)
    if len(loops) != len(rings):
        return [f'{len(loops)} outer loops for an outline of {len(rings)} rings']
    for k, ring in enumerate(rings):
        corners = ring_points(ring)
        loop = next((q for q in loops if corners[0] in q), None)
        if loop is None:
            return [f'a corner of the outline ring {k} is on no loop']
        if any(c not in loop for c in corners):
            return [f'a corner of the outline ring {k} is not on its loop']
        start = loop.index(corners[0])
        loop = loop[start:] + loop[:start]
        at = 0
        for i, a in enumerate(corners):
            b = corners[(i + 1) % len(corners)]
            if at >= len(loop) or loop[at] != a:
                return [f'a corner of the outline is not on its loop in order, at {a}']
            at += 1
            length2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2
            done = 0      # how far along the edge the loop has come
            while at < len(loop) and loop[at] != b:
                p = loop[at]
                along = (p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])
                if cross(a, b, p) ** 2 > length2 or not 0 <= along <= length2:
                    return [f'a point of the outer edge is off the outline, at {p}']
                # a wall that turns back would overlap itself; half a decimetre is what the grid may jog
                if along < done and 4 * (done - along) ** 2 > length2:
                    return [f'the outer edge turns back along the outline, at {p}']
                done = along
                at += 1
        if at != len(loop):
            return [f'a corner of the outline is not on its loop in order, at {corners[0]}']
    return []


# ---------- building the exact form ----------
class Face:
    def __init__(self, pts, label):
        self.pts, self.label = pts, label

    def area(self):
        return twice_area(self.pts) / 2

    def thin(self):
        round_ = sum(np.hypot(b[0] - a[0], b[1] - a[1]) for a, b in pairs(self.pts))
        return self.area() < TINY_AREA or 2 * self.area() / round_ < TINY_WIDTH


def union(a, b):
    """The outline of two faces together, or None when it is not one simple loop."""
    edges = set(pairs(a)) | set(pairs(b))
    edges = {(p, q) for p, q in edges if (q, p) not in edges}
    step = {}
    for p, q in edges:
        if p in step:
            return None
        step[p] = q
    start = min(step)
    loop, p = [start], step[start]
    while p != start:
        if p not in step:
            return None
        loop.append(p)
        p = step[p]
    return loop if len(loop) == len(step) else None


def neighbours(faces):
    """For each pair of faces that share edges, the length they share."""
    owner = {}
    for k, f in enumerate(faces):
        for e in pairs(f.pts):
            owner[e] = k
    shared = {}
    for (a, b), k in owner.items():
        j = owner.get((b, a))
        if j is not None and j != k:
            shared[k, j] = shared.get((k, j), 0.0) + float(np.hypot(b[0] - a[0], b[1] - a[1]))
    return shared


def noded_polygons(lines):
    """All lines cut against each other on the 0.1 m grid, and the areas they close."""
    noded = shapely.union_all(lines, grid_size=1.0)
    return list(shapely.get_parts(shapely.polygonize(list(shapely.get_parts(noded)))))


def cut_up(rings, outlines):
    """The faces' outlines and the building's outline, cut against each other; no face is left with a hole."""
    lines = [LineString(r + r[:1]) for r in rings] + [LineString(r + r[:1]) for r in outlines]
    for _ in range(8):
        polys = noded_polygons(lines)
        holed = [p for p in polys if p.interiors]
        if not holed:
            return polys
        for p in holed:
            # a line right through the hole, along the longer side of the face
            c = Polygon(p.interiors[0]).representative_point()
            x0, z0, x1, z1 = p.bounds
            x, z = round(c.x), round(c.y)
            line = LineString([(x0 - 1, z), (x1 + 1, z)] if x1 - x0 < z1 - z0 else [(x, z0 - 1), (x, z1 + 1)])
            cut = shapely.intersection(line, Polygon(p.exterior, p.interiors), grid_size=1.0)
            lines += [g for g in shapely.get_parts(cut) if g.geom_type == 'LineString']
    return None


def labelled_faces(rings, sources, reach=0.0):
    """The roof as faces on the grid. sources: (polygon in metres, label); each face takes the label of the one it
    lies in. reach: how far (dm) outside the outline a sliver may lie and still be roof."""
    corners = [ring_points(r) for r in rings]
    every = np.array([p for r in corners for p in r], float)
    scaled, outlines = [], []
    for poly, label in sources:
        scaled.append(shapely.transform(poly, lambda c: c * 10))
        for ring in [poly.exterior, *poly.interiors]:
            pts = []
            for x, z in np.asarray(ring.coords)[:-1] * 10:
                d = np.hypot(every[:, 0] - x, every[:, 1] - z)
                i = int(d.argmin())
                p = (int(every[i, 0]), int(every[i, 1])) if d[i] <= SNAP_CORNER else (round(x), round(z))
                if not pts or pts[-1] != p:
                    pts.append(p)
            if len(pts) > 1:
                outlines.append(pts)
    polys = cut_up(corners, outlines)
    if polys is None:
        return None
    inside = shapely.make_valid(Polygon(corners[0], corners[1:]))
    near = inside.buffer(reach)
    faces = []
    for p in polys:
        q = p.representative_point()
        if not (inside.contains(q) or reach and near.covers(p)):
            continue
        holds = shapely.contains(scaled, q)
        k = int(np.argmax(holds)) if holds.any() else int(np.argmin(shapely.distance(scaled, q)))
        pts = [(int(round(x)), int(round(z))) for x, z in np.asarray(p.exterior.coords)[:-1]]
        if twice_area(pts) < 0:
            pts.reverse()
        if twice_area(pts) > 0:
            faces.append(Face(pts, sources[k][1]))
    faces.sort(key=lambda f: sorted(f.pts))
    return faces


def hold(rings, faces, spans, reach):
    """Cuts a pitched face where its plane leaves the heights its part may reach, and levels that piece off. A face
    can get there by taking in a sliver or by taking a neighbour's plane. Moving single corners instead would fold it."""
    for _ in range(3):
        sources, cut = [], False
        for f in faces:
            n, plane = f.label
            a, b, c = plane
            lo, hi = spans[n]
            h = [a + b * x / 10 + c * z / 10 for x, z in f.pts]
            poly = Polygon([(x / 10, z / 10) for x, z in f.pts])
            if min(h) >= lo - OVERRUN and max(h) <= hi + OVERRUN:
                sources.append((poly, f.label))
            else:
                cut = True
                sources += [(q, (n, p)) for q, p in held(poly, plane, lo, hi, 0.0)]
        if not cut:
            break
        faces = labelled_faces(rings, sources, reach)
        if not faces:
            break
    return faces


def absorb_tiny(faces):
    """Every tiny piece takes the label of the neighbour it shares most with, and joins it where it can."""
    done = set()
    while True:
        tiny = [f for f in faces if f.thin() and id(f) not in done]
        if not tiny:
            return faces
        a = min(tiny, key=Face.area)
        k = faces.index(a)
        near = sorted(((faces[j].thin(), -length, j) for (i, j), length in neighbours(faces).items() if i == k))
        for _, _, j in near:
            joined = union(faces[j].pts, a.pts)
            if joined:
                faces[j].pts = joined
                del faces[k]
                break
        else:
            done.add(id(a))
            if near:
                a.label = faces[near[0][2]].label


def level_flats(faces):
    """Flat neighbours less than a step apart become one height, weighted by area. Labels of flat faces become
    ('flat', height)."""
    flat = {k: f.label[1] for k, f in enumerate(faces)
            if abs(f.label[1][1]) < 1e-9 and abs(f.label[1][2]) < 1e-9}
    group = {k: [k] for k in flat}
    height = {k: flat[k][0] for k in flat}
    root = {k: k for k in flat}
    touching = sorted({tuple(sorted(p)) for p in neighbours(faces) if p[0] in flat and p[1] in flat})
    while True:
        best = None
        for i, j in touching:
            a, b = root[i], root[j]
            if a != b:
                d = abs(height[a] - height[b])
                if d < STEP / 100 and (best is None or d < best[0]):
                    best = (d, a, b)
        if not best:
            break
        _, a, b = best
        wa = sum(faces[k].area() for k in group[a])
        wb = sum(faces[k].area() for k in group[b])
        height[a] = (height[a] * wa + height[b] * wb) / (wa + wb)
        for k in group[b]:
            root[k] = a
        group[a] += group.pop(b)
    for k in flat:
        faces[k].label = ('flat', round(height[root[k]] * 100))


def join_alike(faces):
    """Neighbours with the same label become one face, where one face can hold them without a hole."""
    while True:
        for k, j in sorted(neighbours(faces)):
            if k < j and faces[k].label == faces[j].label:
                joined = union(faces[k].pts, faces[j].pts)
                if joined:
                    faces[k].pts = joined
                    del faces[j]
                    break
        else:
            return faces


def drop_straight_points(faces, rings):
    """Takes away points that only split a straight edge."""
    keep = {p for r in rings for p in ring_points(r)}
    while True:
        links = {}
        for f in faces:
            for a, b in pairs(f.pts):
                links.setdefault(a, set()).add(b)
                links.setdefault(b, set()).add(a)
        gone = None
        for p in sorted(links):
            if p not in keep and len(links[p]) == 2:
                a, b = sorted(links[p])
                if between(p, a, b) and all(len(f.pts) > 3 for f in faces if p in f.pts):
                    gone = p
                    for f in faces:
                        if p in f.pts:
                            f.pts.remove(p)
                    break
        if gone is None:
            return faces


def heights(faces, low):
    """The height in cm of every corner of every face."""
    low, high = low
    out = [None] * len(faces)
    for k, f in enumerate(faces):
        if f.label[0] == 'flat':
            out[k] = [f.label[1]] * len(f.pts)
        else:
            _, (a, b, c) = f.label
            out[k] = [100 * (a + b * x / 10 + c * z / 10) for x, z in f.pts]
    # one height for corners that almost meet; a flat neighbour wins, and flat faces never move
    spots = {}
    for k, f in enumerate(faces):
        for i, p in enumerate(f.pts):
            spots.setdefault(p, []).append((k, i))
    for spot in spots.values():
        fixed = [out[k][i] for k, i in spot if faces[k].label[0] == 'flat']
        free = []
        for k, i in spot:
            if faces[k].label[0] != 'flat':
                near = [h for h in fixed if abs(h - out[k][i]) < STEP]
                if near:
                    out[k][i] = min(near, key=lambda h: abs(h - out[k][i]))
                else:
                    free.append((out[k][i], k, i))
        free.sort()
        while free:
            group = [q for q in free if q[0] - free[0][0] < STEP]
            free = free[len(group):]
            weight = [faces[k].area() for _, k, _ in group]
            mean = sum(h * w for (h, _, _), w in zip(group, weight)) / sum(weight)
            for _, k, i in group:
                out[k][i] = mean
    return [[int(min(max(round(h), low), high)) for h in hs] for hs in out]


def height_at(label, x, z):
    """The height (m) of a face's label at points given in metres."""
    if label[0] == 'flat':
        return np.full(np.shape(x), label[1] / 100)
    _, (a, b, c) = label
    return a + b * x + c * z


def lower_needles(faces, seen):
    """A small face whose own returns lie far under it takes the roof of the neighbour that comes closest to them."""
    x, z, y = seen['x'], seen['z'], seen['y']
    for a in sorted((f for f in faces if f.area() < NEEDLE), key=Face.area):
        poly = Polygon(a.pts)
        inside = shapely.contains_xy(poly, x * 10, z * 10)
        if inside.sum() < 4 or np.median(height_at(a.label, x[inside], z[inside]) - y[inside]) <= NEEDLE_DROP:
            continue
        level, c = float(np.median(y[inside])), poly.centroid
        k = faces.index(a)
        near = [faces[j].label for i, j in sorted(neighbours(faces)) if i == k]
        best = min(near, key=lambda q: abs(height_at(q, c.x / 10, c.y / 10) - level), default=None)
        if best and height_at(best, c.x / 10, c.y / 10) < height_at(a.label, c.x / 10, c.y / 10) - 1.0:
            a.label = best


def lowest_roof(y, y0, door, ground=None):
    """The lowest (cm) a corner may be made: clear of the ground, and `door` cm over the base, or over the ground under
    that part of the roof (m) where that is lower."""
    clear = round(y0 * 100) + LOWEST
    base = y if ground is None else min(y, ground)
    return max(clear, round(base * 100) + door) if door else clear


def build(rings, parts, y, y0, door=DOOR, seen=None):
    """The roof in its exact form, or None. parts: [{'type', 'faces': [(polygon, (a, b, c))], 'range': (lo, hi)}],
    in metres, each plane being y = a + b x + c z, and 'ground' where the scan shows the ground under the part.
    seen: the roof returns (x, z, y in metres)."""
    made = exact(rings, parts, y, y0, door, seen)
    if made and problems(rings, made, y, y0):
        # the grid can leave a sliver just outside a slanted wall, and without it the outer edge doubles back round it
        made = exact(rings, parts, y, y0, door, seen, 1.0)
    return made


def exact(rings, parts, y, y0, door, seen=None, reach=0.0):
    sources = [(poly, (n, plane)) for n, part in enumerate(parts) for poly, plane in part['faces']]
    faces = labelled_faces(rings, sources, reach)
    if not faces:
        return None
    # what each part may reach, inside what a roof may reach at all
    lows = [lowest_roof(y, y0, door, part.get('ground')) for part in parts]
    high = (round(y * 100) + HIGHEST) / 100
    spans = [tuple(min(max(h, low / 100), high) for h in part['range']) for low, part in zip(lows, parts)]
    faces = hold(rings, absorb_tiny(faces), spans, reach)
    if not faces:
        return None
    # levelling a plane off can leave the tip it cut as a needle of its own, standing metres over what is beside it
    faces = absorb_tiny(faces)
    if seen is not None:
        lower_needles(faces, seen)
    level_flats(faces)
    faces = join_alike(faces)
    faces = drop_straight_points(faces, rings)
    tall = heights(faces, (min(lows), round(y * 100) + HIGHEST))

    index, v, made = {}, [], []
    for f, hs in zip(faces, tall):
        ids = []
        for (x, z), h in zip(f.pts, hs):
            if (x, z, h) not in index:
                index[x, z, h] = len(index)
                v += [x, z, h]
            ids.append(index[x, z, h])
        start = min(range(len(f.pts)), key=lambda i: f.pts[i])
        made.append((f, ids[start:] + ids[:start]))
    # parts: the fitted ones, and each run of touching flat faces of one height
    key = [f.label[0] if f.label[0] != 'flat' else None for f, _ in made]
    near = neighbours(faces)
    for k, (f, _) in enumerate(made):
        if key[k] is None:
            todo, key[k] = [k], ('flat', k)
            while todo:
                i = todo.pop()
                for a, j in near:
                    if a == i and key[j] is None and faces[j].label == f.label:
                        key[j] = ('flat', k)
                        todo.append(j)
    out, at = [], {}
    for k, (f, ids) in enumerate(made):
        if key[k] not in at:
            at[key[k]] = len(out)
            out.append(['flat' if f.label[0] == 'flat' else parts[f.label[0]]['type']])
        out[at[key[k]]].append(ids)
    return {'v': v, 'p': out}
