# Fits simple roof planes to the scan's returns over one building. The building is turned to its own walls (u, v), cut
# into pieces wherever one flat, shed, gable or hip roof does not explain the heights, and like pieces are joined again.
import numpy as np
import shapely
from scipy.ndimage import binary_closing, binary_opening, label
from shapely.geometry import LineString, Polygon, box
from shapely.ops import split, unary_union

CLIP = 1.2          # m: a return further off than this counts no more (trees, pipes, plant on the roof)
PENALTY = {'flat': 1.0, 'shed': 1.12, 'gable': 1.1, 'hip': 1.18}    # a simpler roof wins unless a busier one is clearly better
PART_COST = 10.0    # what a part must save, in summed squared metres, to be worth its walls
REACH = 2, 98       # percentiles of a part's heights its planes may reach: one stray return is no edge of a roof
OFF_ANGLE = 5.0     # degrees: a wall further from the main direction than this is at an angle to it
UNSEEN = 0.2        # of a part's squares: fewer of them with a return, and returns that do not agree, mean nothing
AGREE = 10, 0.7     # returns that agree: at least so many, and this share of them within 0.5 m of one roof
OVERSHOOT = 1.0     # m: a slope that stands this far over the one facing it at the line between them has run past the ridge
STRIP_WIDTH = 3.5   # m: a part along an outer wall, narrower than this...
STRIP_RISE = 4.0    # m: ...and this much higher than all beside it, is what a neighbour's roof or a tree leaves


# ---------- one roof over one area ----------
def evaluate(m, u, v):
    """Heights of roof model m at (u, v)."""
    kind = m['type']
    if kind == 'flat':
        return np.full(np.shape(u), m['e'])
    u0, u1, v0, v1 = m['bb']
    if kind == 'shed':
        a, lo, hi = (v, v0, v1) if m['axis'] == 'v' else (u, u0, u1)
        f = (a - lo) / max(hi - lo, 0.1)
        return m['e'] + (m['r'] - m['e']) * (f if m['dir'] > 0 else 1 - f)
    if kind == 'gable':     # axis is the direction of the ridge
        a, lo, hi = (v, v0, v1) if m['axis'] == 'u' else (u, u0, u1)
        half = max(m['pos'] - lo, hi - m['pos'], 0.1)
        return m['r'] - (m['r'] - m['e']) * np.abs(a - m['pos']) / half
    d = np.minimum(np.minimum(u - u0, u1 - u), np.minimum(v - v0, v1 - v))
    return m['e'] + (m['r'] - m['e']) * np.clip(d / m['t'], 0, 1)


def line(t, y, rounds=4):
    """y = a + b t, weighted so that returns far from the line pull little."""
    w = np.ones_like(y)
    for _ in range(rounds):
        total = w.sum()
        mt, my = (w * t).sum() / total, (w * y).sum() / total
        var = (w * (t - mt) ** 2).sum()
        b = (w * (t - mt) * (y - my)).sum() / var if var > 1e-9 else 0.0
        a = my - b * mt
        w = np.minimum(1.0, 0.25 / np.maximum(np.abs(y - a - b * t), 1e-6))
    return a, b


def cost(r):
    return float(np.minimum(r * r, CLIP * CLIP).sum())


def best_model(u, v, y, bb, full=True):
    """The best single roof over the box bb for the returns, and its summed squared error."""
    u0, u1, v0, v1 = bb
    mid = float(np.median(y))
    found = [({'type': 'flat', 'e': mid, 'r': mid, 'bb': bb}, cost(y - mid))]
    if len(y) >= 8:
        for axis, a, lo, hi in (('u', u, u0, u1), ('v', v, v0, v1)):
            c, b = line(a, y)
            if 0.04 < abs(b) < 1.4:
                ends = (c + b * lo, c + b * hi)
                m = {'type': 'shed', 'axis': axis, 'dir': 1 if b > 0 else -1, 'e': min(ends), 'r': max(ends), 'bb': bb}
                found.append((m, cost(y - c - b * a)))
        for axis, a, lo, hi in (('u', v, v0, v1), ('v', u, u0, u1)):
            width, centre = hi - lo, (lo + hi) / 2
            for k in ((0, -0.07, 0.07, -0.15, 0.15, -0.25, 0.25) if full else (0, -0.12, 0.12)):
                pos = centre + k * width
                if (a < pos - 0.5).sum() < 3 or (a > pos + 0.5).sum() < 3:
                    continue
                t = np.abs(a - pos)
                c, b = line(t, y)
                if 0.15 < -b < 1.8:
                    m = {'type': 'gable', 'axis': axis, 'pos': pos, 'r': c, 'e': c + b * max(pos - lo, hi - pos), 'bb': bb}
                    found.append((m, cost(y - c - b * t) * (1 + 0.16 * abs(k))))
        half = min(u1 - u0, v1 - v0) / 2
        if half > 1.5:
            d = np.clip(np.minimum(np.minimum(u - u0, u1 - u), np.minimum(v - v0, v1 - v)), 0, None)
            for share in (1.0, 0.75, 0.55, 0.35):
                reach = half * share
                if share < 1 and reach < 1.5:
                    continue
                x = np.minimum(d / reach, 1)
                c, b = line(x, y)
                if 0.15 < b / reach < 1.8:
                    m = {'type': 'hip', 'e': c, 'r': c + b, 't': reach, 'bb': bb}
                    found.append((m, cost(y - c - b * x) * (1.0 if share == 1 else 1.06)))
    return min(found, key=lambda q: q[1] * PENALTY[q[0]['type']] + (0.3 if q[0]['type'] != 'flat' else 0))


# ---------- geometry ----------
def pieces(g, over=0.05):
    """The polygons of a shape that are larger than `over` m2."""
    if g.is_empty:
        return []
    return [p for p in getattr(g, 'geoms', [g]) if p.geom_type == 'Polygon' and p.area > over]


def halves(poly, axis, c):
    far = 1e5
    low = box(-far, -far, c, far) if axis == 'u' else box(-far, -far, far, c)
    high = box(c, -far, far, far) if axis == 'u' else box(-far, c, far, far)
    return pieces(poly.intersection(low)), pieces(poly.intersection(high))


def without_holes(poly):
    if not poly.interiors:
        return [poly]
    a, b = halves(poly, 'u', poly.interiors[0].centroid.x)
    return [q for p in a + b for q in without_holes(p)]


def bbox(p):
    x0, y0, x1, y1 = p.bounds
    return x0, x1, y0, y1


def thickness(p):
    x0, y0, x1, y1 = p.bounds
    return min(x1 - x0, y1 - y0)


def shared(a, b):
    return a.buffer(0.05).intersection(b.exterior).length


def together(polys):
    """The polygons as one, or None if they do not make one area without a hole."""
    u = unary_union([p.buffer(0.01, join_style='mitre') for p in polys]).buffer(-0.01, join_style='mitre')
    return u.simplify(0.05) if u.geom_type == 'Polygon' and not u.interiors else None


class Piece:
    """An area under one roof model, with the returns that belong to it."""

    def __init__(self, cells, poly, idx, model=None):
        self.poly, self.idx = poly, idx
        if model is None:
            if len(idx) >= 4:
                model = best_model(*cells.take(idx), bbox(poly))[0]
            else:
                h = float(np.median(cells.y[idx] if len(idx) else cells.y))
                model = {'type': 'flat', 'e': h, 'r': h, 'bb': bbox(poly)}
        self.model = model
        self.cost = cost(cells.y[idx] - evaluate(model, cells.u[idx], cells.v[idx])) if len(idx) else 0.0


class Cells:
    """One height per small square of roof, in the frame of a building."""

    def __init__(self, u, v, y):
        self.u, self.v, self.y = u, v, y

    def take(self, idx):
        return self.u[idx], self.v[idx], self.y[idx]

    def inside(self, poly, idx=None):
        idx = np.arange(len(self.u)) if idx is None else idx
        if len(idx) == 0:
            return idx
        return idx[shapely.contains_xy(poly.buffer(0.02), self.u[idx], self.v[idx])]


# ---------- cutting in two until each piece is one roof ----------
def cut_tree(cells, poly, idx, budget):
    if len(idx) < 8:
        return [(poly, idx)]
    u, v, y = cells.take(idx)
    model, whole = best_model(u, v, y, bbox(poly))
    rms = np.sqrt(whole / len(idx))
    if budget[0] <= 1 or poly.area < 30 or rms < 0.17:
        return [(poly, idx)]
    u0, u1, v0, v1 = bbox(poly)
    corners = np.array(poly.exterior.coords)
    best = None
    for axis, lo, hi, column, a in (('u', u0, u1, 0, u), ('v', v0, v1, 1, v)):
        if hi - lo < 4.4:
            continue
        cuts = [(c, False) for c in np.arange(lo + 2.2, hi - 2.2 + 1e-6, max(0.6, (hi - lo) / 70))]
        cuts += [(float(c), True) for c in np.unique(np.round(corners[:, column], 1)) if lo + 1.8 < c < hi - 1.8]
        for c, at_corner in cuts:
            left = a < c
            if left.sum() < 10 or (~left).sum() < 10:
                continue
            low, high = halves(poly, axis, c)
            if len(low) != 1 or len(high) != 1:
                if len(low) + len(high) > 4 or any(q.area < 10 for q in low + high):
                    continue
            elif low[0].area < 12 or high[0].area < 12:
                continue
            if any(thickness(q) < 2.2 for q in low + high):
                continue
            total = 0
            for side, mask in ((low, left), (high, ~left)):
                total += best_model(u[mask], v[mask], y[mask], bbox(unary_union(side)), full=False)[1]
            score = total * (0.93 if at_corner else 1.0)     # roofs tend to change where the walls do
            if best is None or score < best[0]:
                best = (score, total, low + high)
    if best is None:
        return [(poly, idx)]
    _, total, parts = best
    gain = whole - total
    if not (gain > max(5.0, min(0.25 * whole, 28.0)) or (rms > 0.55 and gain > max(6, 0.07 * whole))):
        return [(poly, idx)]
    budget[0] -= len(parts) - 1
    return [leaf for q in parts for leaf in cut_tree(cells, q, cells.inside(q, idx), budget)]


def join_like(cells, leaves):
    """Joins neighbours, two or three at a time, that one roof explains nearly as well as their own."""
    while True:
        best = None
        for i in range(len(leaves)):
            for j in range(i + 1, len(leaves)):
                a, b = leaves[i], leaves[j]
                if a.poly.distance(b.poly) > 0.03 or shared(a.poly, b.poly) < 1.0:
                    continue
                poly = together([a.poly, b.poly])
                if poly is None:
                    continue
                joined = Piece(cells, poly, np.union1d(a.idx, b.idx))
                limit = max(PART_COST, 0.14 * (a.cost + b.cost))
                extra = joined.cost - a.cost - b.cost
                if extra < limit and (best is None or extra / limit < best[0]):
                    best = (extra / limit, (i, j), joined)
        if best is None:
            best = join_three(cells, leaves)
        if best is None:
            return leaves
        leaves = [l for k, l in enumerate(leaves) if k not in best[1]] + [best[2]]


def join_three(cells, leaves):
    if len(leaves) < 3:
        return None
    n = len(leaves)
    near = [[j for j in range(n) if j != i and leaves[i].poly.distance(leaves[j].poly) < 0.03
             and shared(leaves[i].poly, leaves[j].poly) >= 1.0] for i in range(n)]
    for i in range(n):
        for a in range(len(near[i])):
            for b in range(a + 1, len(near[i])):
                ids = (i, near[i][a], near[i][b])
                three = [leaves[k] for k in ids]
                poly = together([l.poly for l in three])
                if poly is None or poly.area / box(*poly.bounds).area < 0.8:
                    continue
                joined = Piece(cells, poly, np.unique(np.concatenate([l.idx for l in three])))
                old = sum(l.cost for l in three)
                if joined.cost - old < max(4.0, 0.14 * old):
                    return (0, ids, joined)
    return None


def absorb_slivers(cells, leaves):
    """A piece too small or thin to be a roof of its own goes to the neighbour it shares most with, under its roof."""
    kept = set()
    while True:
        small = [l for l in leaves if (l.poly.area < 9 or thickness(l.poly) < 1.7) and id(l) not in kept]
        if not small or len(leaves) < 2:
            return leaves
        a = min(small, key=lambda l: l.poly.area)
        near = sorted((l for l in leaves if l is not a and l.poly.distance(a.poly) < 0.05),
                      key=lambda l: -shared(a.poly, l.poly))
        for b in near:
            poly = together([a.poly, b.poly])
            if poly is not None:
                leaves = [l for l in leaves if l is not a and l is not b]
                leaves.append(Piece(cells, poly, np.union1d(a.idx, b.idx), b.model))
                break
        else:
            kept.add(id(a))


# ---------- blocks standing on (or sunk into) a roof, which no single straight cut finds ----------
def largest_rectangle(mask):
    """The largest all-true rectangle of a grid: i0, j0, i1, j1, the end excluded."""
    heights = np.zeros(mask.shape[1], int)
    best = (0, 0, 0, 0, 0)
    for j, row in enumerate(mask):
        heights = np.where(row, heights + 1, 0)
        stack = []
        for i, h in enumerate(list(heights) + [0]):
            start = i
            while stack and stack[-1][1] >= h:
                a, b = stack.pop()
                start = a
                if b * (i - a) > best[0]:
                    best = (b * (i - a), a, j - b + 1, i, j + 1)
            stack.append((start, h))
    return best[1:]


def rectangles_of_misfit(cells, leaves, cell, off):
    """Rectangles round the places where the returns stand well above, or below, the roof fitted so far."""
    res = np.full(len(cells.u), np.nan)
    for l in leaves:
        res[l.idx] = cells.y[l.idx] - evaluate(l.model, cells.u[l.idx], cells.v[l.idx])
    u0, v0 = cells.u.min(), cells.v.min()
    iu = ((cells.u - u0) / cell).astype(int)
    iv = ((cells.v - v0) / cell).astype(int)
    found = []
    for sign in (1, -1):
        hit = np.where(np.nan_to_num(res * sign) > off)[0]
        if len(hit) < 20:
            continue
        grid = np.zeros((iv.max() + 1, iu.max() + 1), bool)
        grid[iv[hit], iu[hit]] = True
        grid = binary_opening(binary_closing(np.pad(grid, 2), np.ones((3, 3))), np.ones((2, 2)))[2:-2, 2:-2]
        labels, n = label(grid)
        for c in range(1, n + 1):
            members = hit[labels[iv[hit], iu[hit]] == c]
            if len(members) >= 20:
                found.append((members, labels == c))
    found.sort(key=lambda q: -np.minimum(res[q[0]] ** 2, CLIP ** 2).sum())

    def rectangle(members, mask):
        u, v = cells.u[members], cells.v[members]
        r = [np.percentile(u, 1) - cell / 2, np.percentile(v, 1) - cell / 2,
             np.percentile(u, 99) + cell / 2, np.percentile(v, 99) + cell / 2]
        if len(members) * cell * cell >= 0.5 * (r[2] - r[0]) * (r[3] - r[1]):
            yield r
        i0, j0, i1, j1 = largest_rectangle(mask)
        yield [u0 + i0 * cell, v0 + j0 * cell, u0 + i1 * cell, v0 + j1 * cell]

    for members, mask in found:
        yield from rectangle(members, mask)
    # blocks of several heights that touch make one odd shape: take them one height at a time
    for members, _ in found:
        left = members
        for _ in range(4):
            if len(left) < 20:
                break
            count, edge = np.histogram(cells.y[left], bins=np.arange(cells.y[left].min(), cells.y[left].max() + 1.2, 0.6))
            mode = edge[np.argmax(count)] + 0.3
            near = np.abs(cells.y[left] - mode) < 0.6
            layer, left = left[near], left[~near]
            grid = np.zeros((iv.max() + 1, iu.max() + 1), bool)
            grid[iv[layer], iu[layer]] = True
            grid = binary_opening(binary_closing(np.pad(grid, 2), np.ones((3, 3))), np.ones((2, 2)))[2:-2, 2:-2]
            labels, n = label(grid)
            for c in range(1, n + 1):
                block = layer[labels[iv[layer], iu[layer]] == c]
                if len(block) >= 20:
                    yield from rectangle(block, labels == c)


def raise_blocks(cells, poly, leaves, cell, rounds=45):
    """Gives each such place a piece of its own where a plain roof explains its returns well, one at a time."""
    if len(cells.u) < 20:
        return leaves
    corners = np.array(poly.exterior.coords)
    tried = set()
    for _ in range(rounds):
        for r in rectangles_of_misfit(cells, leaves, cell, 0.7):
            if min(r[2] - r[0], r[3] - r[1]) < 2.0:
                continue
            for j, column in enumerate((0, 1, 0, 1)):      # an edge close to a wall is on it
                d = corners[:, column] - r[j]
                a = np.argmin(np.abs(d))
                if abs(d[a]) < 1.4:
                    r[j] = float(corners[a, column])
            key = tuple(np.round(r))
            if key in tried:
                continue
            tried.add(key)
            inner = pieces(poly.intersection(box(*r)))
            if not inner:
                continue
            block = max(inner, key=lambda q: q.area)
            if block.interiors or block.area < 12:
                continue
            inside = cells.inside(block)
            if len(inside) < 20:
                continue
            new = Piece(cells, block, inside)
            off = np.abs(cells.y[inside] - evaluate(new.model, cells.u[inside], cells.v[inside]))
            if np.median(off) > 0.35 or (off < 0.6).mean() < 0.65:
                continue      # too rough for a roof: a tree
            old = 0.0
            for l in leaves:
                k = np.intersect1d(l.idx, inside)
                old += cost(cells.y[k] - evaluate(l.model, cells.u[k], cells.v[k]))
            if old - new.cost < max(9.0, 0.35 * old):
                continue
            cut = [new]
            for l in leaves:
                if l.poly.intersection(block).area < 0.05:
                    cut.append(l)
                    continue
                for d in pieces(l.poly.difference(block)):
                    for d2 in without_holes(d):
                        cut.append(Piece(cells, d2, np.setdiff1d(cells.inside(d2, l.idx), inside), l.model))
            if len(cut) > 80:
                continue
            leaves = cut
            break
        else:
            return leaves
    return leaves


def level(leaves):
    """Neighbours whose eaves or ridges differ by less than 0.3 m get the same ones."""
    for key in ('e', 'r'):
        groups = []
        for l in sorted(leaves, key=lambda l: l.model[key]):
            for h, members in groups:
                if l.model[key] - h < 0.3 and any(l.poly.distance(o.poly) < 0.3 for o in members):
                    members.append(l)
                    break
            else:
                groups.append((l.model[key], [l]))
        for _, members in groups:
            if len(members) > 1:
                h = float(np.average([l.model[key] for l in members], weights=[l.poly.area for l in members]))
                for l in members:
                    l.model = dict(l.model, **{key: h})
                    if l.model['type'] == 'flat':
                        l.model['e'] = l.model['r'] = h
    return leaves


def beside(leaves, a):
    """The other parts that share a metre or more with a, the longest shared edge first."""
    near = [(shared(a.poly, b.poly), k, b) for k, b in enumerate(leaves) if b is not a and a.poly.distance(b.poly) < 0.05]
    return [b for length, _, b in sorted(near, key=lambda q: (-q[0], q[1])) if length >= 1.0]


def mean_height(cells, b):
    """The mean height of a part's roof where the scan saw it. A part beside it is carried on at this, not at the eaves."""
    if not len(b.idx):
        return b.model['e']
    return float(np.mean(evaluate(b.model, cells.u[b.idx], cells.v[b.idx])))


def flat_at(cells, a, h):
    """a as a flat roof at h; its own returns are left out."""
    return Piece(cells, a.poly, np.arange(0), {'type': 'flat', 'e': h, 'r': h, 'bb': bbox(a.poly)})


def fill_unseen(cells, leaves, cell):
    """A part the scan hardly saw takes the height beside it: a few stray returns would put it anywhere. Returns that
    lie on one roof are no strays, however few of the part's squares they fill."""
    def seen(l):
        if len(l.idx) >= UNSEEN * l.poly.area / (cell * cell):
            return True
        least, share = AGREE
        if len(l.idx) < least:
            return False
        return (np.abs(cells.y[l.idx] - evaluate(l.model, cells.u[l.idx], cells.v[l.idx])) < 0.5).mean() >= share

    for i, a in enumerate(leaves):
        if not seen(a):
            near = [b for b in beside(leaves, a) if seen(b)]
            if near:
                leaves[i] = flat_at(cells, a, mean_height(cells, near[0]))
    return leaves


def drop_strips(outline, found):
    """Takes down narrow high strips along the outer walls. found: [frame, cells, part] for every part of the building,
    so that a cut between two wings is not taken for a wall and the other wing's roof counts as a neighbour."""
    world = [frame.back(l.poly) for frame, _, l in found]

    def height(cells, l):
        return float(np.median(cells.y[l.idx])) if len(l.idx) else l.model['e']

    for i, (frame, cells, a) in enumerate(found):
        if not (thickness(a.poly) < STRIP_WIDTH and world[i].exterior.distance(outline.boundary) < 0.05
                and world[i].exterior.intersection(outline.boundary.buffer(0.05)).length >= 2.0):
            continue
        near = sorted((-shared(world[i], q), k) for k, q in enumerate(world)
                      if k != i and world[i].distance(q) < 0.05)
        near = [found[k] for length, k in near if -length >= 1.0]
        if near and height(cells, a) > max(height(c, b) for _, c, b in near) + STRIP_RISE:
            found[i] = [frame, cells, flat_at(cells, a, mean_height(near[0][1], near[0][2]))]
    return found


def meet_ridges(cells, leaves):
    """Two steep slopes that climb toward each other meet where their planes cross. The line between their pieces may be
    off that ridge, where the scan saw little: then one climbs far past the other and leaves a wall along the roof."""
    def slope(l):
        m = l.model
        return (m['r'] - m['e']) / max(m['bb'][3 if m['axis'] == 'v' else 1] - m['bb'][2 if m['axis'] == 'v' else 0], 0.1)

    for i, a in enumerate(leaves):
        for j, b in enumerate(leaves):
            m, n = a.model, b.model
            if (m['type'], n['type']) != ('shed', 'shed') or m['axis'] != n['axis'] or (m['dir'], n['dir']) != (1, -1):
                continue
            k = 3 if m['axis'] == 'v' else 1     # where the box holds the far end across the ridge
            line, p, q = m['bb'][k], slope(a), slope(b)
            if abs(line - n['bb'][k - 1]) > 0.3 or min(p, q) < 0.5 or max(p, q) > 1.4 * min(p, q):
                continue
            step = m['r'] - n['r']
            cross = line - step / (p + q)
            if abs(step) < OVERSHOOT or not m['bb'][k - 1] + 1 < cross < n['bb'][k] - 1:
                continue
            # the strip between the line and the ridge, as far along as both run
            along = 0 if m['axis'] == 'v' else 2
            lo, hi = max(m['bb'][along], n['bb'][along]), min(m['bb'][along + 1], n['bb'][along + 1])
            low, high = sorted((line, cross))
            strip = box(lo, low, hi, high) if m['axis'] == 'v' else box(low, lo, high, hi)
            give, take = (i, j) if step > 0 else (j, i)
            moved = leaves[give].poly.intersection(strip)
            rest, grown = leaves[give].poly.difference(strip), together([leaves[take].poly, moved]) if pieces(moved) else None
            if grown is None or rest.geom_type != 'Polygon' or rest.interiors:
                continue
            over = cells.inside(moved, leaves[give].idx)
            leaves[take] = Piece(cells, grown, np.union1d(leaves[take].idx, over), leaves[take].model)
            leaves[give] = Piece(cells, rest, np.setdiff1d(leaves[give].idx, over), leaves[give].model)
            return meet_ridges(cells, leaves)
    return leaves


def finish(cells, poly, leaves, cell):
    leaves = absorb_slivers(cells, join_like(cells, leaves))
    leaves = raise_blocks(cells, poly, leaves, cell)
    leaves = level(absorb_slivers(cells, leaves))
    return fill_unseen(cells, meet_ridges(cells, leaves), cell)


def fit_piece(cells, poly, cell):
    """The parts of the roof over one area whose walls run one way. Two ways of starting are tried: cutting the area
    where the heights ask for it, and one roof over each rectangle of the footprint with blocks standing on it. The one
    that is closer for its number of parts wins."""
    if len(cells.u) == 0:
        return []
    most = int(poly.area / 35) + 1
    budget = [max(1, min(48, most))]
    cut = [Piece(cells, p, i) for q in without_holes(poly) for p, i in cut_tree(cells, q, cells.inside(q), budget)]
    found = [finish(cells, poly, cut, cell)]
    if most > 1:
        plain = [Piece(cells, q, cells.inside(q)) for q in rectangles(poly, 12)]
        found.append(finish(cells, poly, plain, cell))
    return min(found, key=lambda leaves: sum(l.cost for l in leaves) + PART_COST * len(leaves))


# ---------- walls that run at different angles ----------
def sides(poly):
    for ring in [poly.exterior, *poly.interiors]:
        c = np.array(ring.coords)
        yield from zip(c[:-1], c[1:])


def direction(edges):
    """The direction, within a right angle, that the longer walls share."""
    total = 0
    for a, b in edges:
        d = b - a
        total += (d @ d) * np.exp(4j * np.arctan2(d[1], d[0]))
    return float(np.angle(total) / 4)


def off_length(edges, theta):
    out = 0.0
    for a, b in edges:
        d = b - a
        angle = np.degrees(np.arctan2(d[1], d[0]) - theta) % 90
        if min(angle, 90 - angle) > OFF_ANGLE:
            out += float(np.hypot(*d))
    return out


def outer_sides(piece, outline):
    """The sides of a piece that are walls of the building, not cuts through it."""
    near = outline.boundary.buffer(0.05)
    return [(a, b) for a, b in sides(piece) if near.contains(shapely.Point((a + b) / 2))]


def wall_cuts(poly):
    """From each inner corner: its walls carried on, and the lines square to them, until they meet another wall. The
    square ones part two wings that meet at an elbow."""
    c = np.array(poly.exterior.coords)[:-1]
    n = len(c)
    turn = 1 if shapely.is_ccw(poly.exterior) else -1
    reach = 2 * max(poly.bounds[2] - poly.bounds[0], poly.bounds[3] - poly.bounds[1])
    for i in range(n):
        a, p, b = c[i - 1], c[i], c[(i + 1) % n]
        if turn * ((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) >= -1e-6:
            continue
        for wall in (p - a, p - b):
            length = np.hypot(*wall)
            if length < 1.0:
                continue
            for d in (wall, np.array([-wall[1], wall[0]]), np.array([wall[1], -wall[0]])):
                ray = LineString([p + d / length * 0.02, p + d / length * reach])
                hit = ray.intersection(poly)
                first = [g for g in getattr(hit, 'geoms', [hit])
                         if g.geom_type == 'LineString' and not g.is_empty and g.distance(shapely.Point(p)) < 0.05]
                if first:
                    end = np.array(first[0].coords[-1])
                    yield LineString([p - d / length * 0.02, end + d / length * 0.02])


def wings(outline):
    """The outline cut at its inner corners until each piece runs one way, as far as cutting helps."""
    total = sum(float(np.hypot(*(b - a))) for a, b in sides(outline))

    def cut(poly, depth):
        edges = outer_sides(poly, outline)
        off = off_length(edges, direction(edges)) if edges else 0.0
        if off <= 0.1 * total or depth > 4 or poly.area < 60:
            return [poly]
        best = None
        for knife in wall_cuts(poly):
            parts = pieces(split(poly, knife))
            if len(parts) < 2 or any(q.area < 25 for q in parts):
                continue
            left = 0.0
            for q in parts:
                e = outer_sides(q, outline)
                left += off_length(e, direction(e)) if e else 0.0
            # of the cuts that help as much, the shortest
            score = left + 0.05 * knife.length
            if best is None or score < best[0]:
                best = (score, left, parts)
        if best is None or best[1] > off - 3.0:
            return [poly]
        return [r for q in best[2] for r in cut(q, depth + 1)]

    return cut(outline, 0)


# ---------- a building in its own frame ----------
class Frame:
    def __init__(self, theta):
        self.c, self.s = np.cos(theta), np.sin(theta)

    def turn(self, poly):
        r = np.array([[self.c, self.s], [-self.s, self.c]])
        return shapely.geometry.polygon.orient(shapely.transform(poly, lambda c: c @ r.T), 1.0)

    def uv(self, x, z):
        return self.c * x + self.s * z, -self.s * x + self.c * z

    def back(self, poly):
        r = np.array([[self.c, self.s], [-self.s, self.c]])
        return shapely.geometry.polygon.orient(shapely.transform(poly, lambda c: c @ r), 1.0)

    def plane(self, a, bu, bv):
        """A plane a + bu u + bv v as a + b x + c z."""
        return a, bu * self.c - bv * self.s, bu * self.s + bv * self.c


def regions(poly, m):
    """The flat faces that make up a roof model over an area."""
    kind = m['type']
    u0, u1, v0, v1 = m['bb']
    if kind in ('flat', 'shed'):
        return [poly]
    if kind == 'gable':
        a, b = halves(poly, 'v' if m['axis'] == 'u' else 'u', m['pos'])
        return a + b
    h = min(u1 - u0, v1 - v0) / 2
    cu, cv = (u0 + u1) / 2, (v0 + v1) / 2
    along_u = u1 - u0 >= v1 - v0
    r0, r1 = ((u0 + h, cv), (u1 - h, cv)) if along_u else ((cu, v0 + h), (cu, v1 - h))
    a, b, c, d = (u0, v0), (u1, v0), (u1, v1), (u0, v1)
    if along_u:
        slopes = [[a, b, r1, r0], [b, c, r1], [c, d, r0, r1], [d, a, r0]]
    else:
        slopes = [[a, b, r0], [b, c, r1, r0], [c, d, r1], [d, a, r0, r1]]
    out, top = [], None
    if m['t'] < h - 0.05:
        t = m['t']
        top = box(u0 + t, v0 + t, u1 - t, v1 - t)
        out += pieces(poly.intersection(top))
    for s in slopes:
        q = Polygon(s).buffer(0)
        if top is not None:
            q = q.difference(top)
        out += pieces(poly.intersection(q))
    return out


def plane_of(m, region):
    """The plane of the model over one of its regions, from three points inside it."""
    p = region.representative_point()
    u = np.array([p.x, p.x + 0.01, p.x])
    v = np.array([p.y, p.y, p.y + 0.01])
    y = evaluate(m, u, v)
    bu, bv = (y[1] - y[0]) / 0.01, (y[2] - y[0]) / 0.01
    bu, bv = (0.0 if abs(b) < 1e-6 else float(b) for b in (bu, bv))
    return float(y[0] - bu * p.x - bv * p.y), bu, bv


def part(frame, poly, model, seen):
    """A part as shape.build takes it. seen: the heights of its returns, which its planes keep near."""
    lo, hi = (float(h) for h in np.percentile(seen, REACH)) if len(seen) else (model['e'], model['r'])
    lo, hi = lo - 0.5, hi + 0.5
    faces = [face for r in regions(poly, model) if r.area >= 0.1
             for face in held(frame.back(r), frame.plane(*plane_of(model, r)), lo, hi, 0.1)]
    return {'type': model['type'], 'faces': faces, 'range': (lo, hi)}


def held(poly, plane, lo, hi, over=0.05):
    """A face, levelled off where its plane would leave the heights lo to hi. Pieces of `over` m2 or less are dropped."""
    a, b, c = plane
    steep = b * b + c * c
    if steep < 1e-12:
        return [(poly, (min(max(a, lo), hi), 0.0, 0.0))]
    out, rest = [], pieces(shapely.make_valid(poly), over)
    x0, z0 = poly.centroid.x, poly.centroid.y
    uphill = np.array([b, c]) / np.sqrt(steep) * 1e4
    along = np.array([-c, b]) / np.sqrt(steep) * 1e4
    for limit, side in ((lo, -1), (hi, 1)):
        # the half of the ground where the plane is beyond the limit
        t = (limit - a - b * x0 - c * z0) / steep
        start = np.array([x0 + b * t, z0 + c * t])
        beyond = Polygon([start + along, start - along, start - along + uphill * side, start + along + uphill * side])
        kept = []
        for r in rest:
            out += [(q, (limit, 0.0, 0.0)) for q in pieces(shapely.intersection(r, beyond, grid_size=0.001), over)]
            kept += pieces(shapely.difference(r, beyond, grid_size=0.001), over)
        rest = kept
    return out + [(q, plane) for q in rest]


# ---------- the whole building ----------
def fit_parts(outline, x, z, y, cell):
    """The parts of the roof over an outline (a polygon in world metres), each wing turned to its own walls."""
    found = []
    for wing in wings(outline):
        frame = Frame(direction(outer_sides(wing, outline) or list(sides(wing))))
        uv = frame.turn(wing)
        near = shapely.contains_xy(wing.buffer(0.02), x, z)
        u, v = frame.uv(x[near], z[near])
        cells = Cells(u, v, y[near])
        leaves = fit_piece(cells, uv, cell)
        if not leaves:     # a wing with no return of its own takes the height of the rest
            h = float(np.median(y))
            leaves = [Piece(cells, q, np.arange(0), {'type': 'flat', 'e': h, 'r': h, 'bb': bbox(q)})
                      for q in without_holes(uv)]
        found += [[frame, cells, l] for l in leaves]
    return [part(frame, l.poly, l.model, cells.y[l.idx]) for frame, cells, l in drop_strips(outline, found)]


def single_parts(outline, x, z, y):
    """One flat, shed, gable or hip over the whole outline."""
    frame = Frame(direction(list(sides(outline))))
    uv = frame.turn(outline)
    u, v = frame.uv(x, z)
    model = best_model(u, v, y, bbox(uv))[0]
    return [part(frame, q, model, y) for q in without_holes(uv)]


def rectangles(poly, most=6):
    """A right-angled footprint cut at its corners into pieces that are nearly rectangles."""
    todo, done = without_holes(poly), []
    while todo:
        q = todo.pop()
        fill = q.area / max(1e-6, box(*q.bounds).area)
        best = None
        if fill <= 0.82 and len(done) + len(todo) <= most:
            corners = np.array(q.exterior.coords)
            x0, y0, x1, y1 = q.bounds
            for axis, column, lo, hi in (('u', 0, x0, x1), ('v', 1, y0, y1)):
                for c in np.unique(np.round(corners[:, column], 1)):
                    if not lo + 2 < c < hi - 2:
                        continue
                    a, b = halves(q, axis, c)
                    cut = a + b
                    if len(cut) < 2 or any(p.area < 10 for p in cut):
                        continue
                    score = sum(p.area ** 2 / box(*p.bounds).area for p in cut) / q.area
                    if best is None or score > best[0]:
                        best = (score, cut)
        if best and best[0] > fill + 0.05:
            todo += best[1]
        else:
            done.append(q)
    return done


def rule_parts(outline, ridge, base, lowest):
    """A gable along the longer side of each piece of the footprint, with its ridge at the height given.
    base: the building's base; lowest: what the eaves must not go under."""
    frame = Frame(direction(list(sides(outline))))
    out = []
    for q in rectangles(frame.turn(outline)):
        bb = bbox(q)
        u0, u1, v0, v1 = bb
        axis = 'u' if u1 - u0 >= v1 - v0 else 'v'
        half = (v1 - v0 if axis == 'u' else u1 - u0) / 2
        rise = min(half * 0.6, max(0.6, (ridge - base) * 0.4))
        eaves = max(ridge - rise, lowest)
        model = {'type': 'gable', 'axis': axis, 'pos': (v0 + v1) / 2 if axis == 'u' else (u0 + u1) / 2,
                 'r': max(ridge, eaves), 'e': eaves, 'bb': bb}
        out.append(part(frame, q, model, np.array([])))
    return out
