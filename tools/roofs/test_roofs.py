# Tests of the roof tool on made-up points, so they need no download. Run `python -m unittest` in this folder.
import copy
import math
import unittest

import numpy as np
import shapely
from shapely.geometry import Polygon

import make
import shape


def ring(points, positive=True):
    """A ring in whole decimetres from corners in metres, turned the way the outline data turns it."""
    out = [(round(x * 10), round(z * 10)) for x, z in points]
    area = sum(out[i - 1][0] * out[i][1] - out[i][0] * out[i - 1][1] for i in range(len(out)))
    if (area > 0) != positive:
        out.reverse()
    return [n for p in out for n in p]


def building(corners, holes=(), kind='house', h=7.0, name=None):
    rings = [ring(corners)] + [ring(hole, False) for hole in holes]
    area = Polygon(corners, holes).area
    return {'id': 'w1', 'key': '0123456789', 'name': name, 'k': kind, 'h': h, 'y': 0.0, 'y0': 0.0,
            'area': round(area), 'rings': rings}


def scatter(corners, height, holes=(), per_m2=6.0, seed=1, trees=0, ground_only=False):
    """Returns over an outline with 5 cm of noise, a strip of ground round it and, if asked, a tree above one corner."""
    rng = np.random.default_rng(seed)
    poly = Polygon(corners, holes)
    x0, z0, x1, z1 = poly.buffer(2).bounds
    n = int((x1 - x0) * (z1 - z0) * per_m2)
    x, z = rng.uniform(x0, x1, n), rng.uniform(z0, z1, n)
    inside = shapely.contains_xy(poly, x, z) & (not ground_only)
    y = np.where(inside, height(x, z), 0.0) + rng.normal(0, 0.05, n)
    single = np.ones(n, bool)
    if trees:
        cx, cz = corners[0]
        tx, tz = rng.uniform(cx - 1.5, cx + 2.5, trees), rng.uniform(cz - 1.5, cz + 2.5, trees)
        x, z = np.r_[x, tx], np.r_[z, tz]
        y = np.r_[y, rng.uniform(7, 12, trees)]
        single = np.r_[single, rng.random(trees) < 0.05]
    return {'x': x, 'z': z, 'y': y, 'agl': y.copy(), 'last': single}


def faces_of(entry):
    v = entry['v']
    for part in entry['p']:
        for face in part[1:]:
            yield part[0], [(v[3 * i] / 10, v[3 * i + 1] / 10, v[3 * i + 2] / 100) for i in face]


def rect(x0, z0, x1, z1):
    return [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]


def gable_z(z, z0, z1, eaves, ridge):
    mid = (z0 + z1) / 2
    return ridge - (ridge - eaves) * np.abs(z - mid) / ((z1 - z0) / 2)


class Fitted(unittest.TestCase):
    def roof(self, b, pts):
        entry, info = make.roof_for(b, pts)
        self.assertIsNotNone(entry, info)
        self.assertEqual(shape.problems(b['rings'], entry, b['y'], b['y0']), [])
        return entry, info

    def accurate(self, info):
        self.assertLessEqual(info['median'], 0.3, info)
        self.assertGreaterEqual(info['within05'], 0.75, info)

    def test_gabled_house(self):
        corners = rect(0, 0, 14, 9)
        b = building(corners)
        entry, info = self.roof(b, scatter(corners, lambda x, z: gable_z(z, 0, 9, 4, 6.8), trees=150))
        self.assertEqual(entry['from'], 'scan')
        self.assertEqual([p[0] for p in entry['p']], ['gable'])
        points = [q for _, face in faces_of(entry) for q in face]
        top = max(q[2] for q in points)
        self.assertAlmostEqual(top, 6.8, delta=0.15)
        self.assertAlmostEqual(min(q[2] for q in points), 4.0, delta=0.15)
        for q in points:
            if q[2] > top - 0.1:
                self.assertAlmostEqual(q[1], 4.5, delta=0.3)
        self.accurate(info)

    def test_eaves_the_scan_did_not_see(self):
        # steep edges often send nothing back; keeping the planes near what was seen must not flatten the roof
        corners = rect(0, 0, 14, 9)
        pts = scatter(corners, lambda x, z: gable_z(z, 0, 9, 4, 7))
        seen = (pts['z'] > 1.4) & (pts['z'] < 7.6)
        entry, info = self.roof(building(corners), {k: v[seen] for k, v in pts.items()})
        self.assertAlmostEqual(max(entry['v'][2::3]) / 100, 7.0, delta=0.3)
        self.assertLess(min(entry['v'][2::3]) / 100, 4.8)
        self.accurate(info)

    def test_l_shaped_house(self):
        corners = [(0, 0), (16, 0), (16, 8), (8, 8), (8, 16), (0, 16)]

        def height(x, z):
            a = np.where(z < 8, gable_z(z, 0, 8, 4, 6.5), 0.0)
            b = np.where(x < 8, gable_z(x, 0, 8, 4, 6.5), 0.0)
            return np.maximum(a, b)

        entry, info = self.roof(building(corners), scatter(corners, height))
        self.assertLessEqual(len(entry['p']), 4)
        self.accurate(info)

    def test_flat_block_with_raised_block(self):
        corners = rect(0, 0, 36, 24)

        def height(x, z):
            return np.where((x > 14) & (x < 23) & (z > 9) & (z < 16), 13.0, 10.0)

        entry, info = self.roof(building(corners, kind='university', h=12), scatter(corners, height))
        raised = [f for _, f in faces_of(entry) if f[0][2] > 12]
        self.assertTrue(raised)
        area = sum(Polygon([(q[0], q[1]) for q in f]).area for f in raised)
        self.assertAlmostEqual(area, 63, delta=15)
        for _, face in faces_of(entry):
            self.assertLess(max(q[2] for q in face) - min(q[2] for q in face), 0.01)
        self.accurate(info)

    def test_wings_at_an_angle(self):
        a = math.radians(30)
        along = (math.cos(a), math.sin(a))
        across = (-math.sin(a), math.cos(a))
        wing = [(20, 0), (20 + 22 * along[0], 22 * along[1])]
        wing.append((wing[1][0] + 10 * across[0], wing[1][1] + 10 * across[1]))
        # the inner corner, where the two long walls meet
        t = (10 - 10 * across[1]) / along[1]
        corner = (20 + 10 * across[0] + t * along[0], 10)
        corners = [(0, 0), wing[0], wing[1], wing[2], corner, (0, 10)]

        def height(x, z):
            v = -(x - 20) * along[1] + z * along[0]
            second = gable_z(np.clip(v, 0, 10), 0, 10, 8, 11)
            first = gable_z(z, 0, 10, 8, 11)
            u = (x - 20) * math.cos(a / 2) + z * math.sin(a / 2)
            return np.where(u < 0, first, second)

        entry, info = self.roof(building(corners, kind='university', h=12), scatter(corners, height))
        self.accurate(info)
        self.assertLessEqual(len(entry['p']), 6)

    def test_courtyard(self):
        corners, hole = rect(0, 0, 30, 26), rect(9, 8, 21, 18)
        b = building(corners, [hole], kind='university', h=9)
        entry, info = self.roof(b, scatter(corners, lambda x, z: np.full(len(x), 9.0), [hole]))
        middle = shapely.Point(15, 13)
        for _, face in faces_of(entry):
            self.assertFalse(Polygon([(q[0], q[1]) for q in face]).contains(middle))
        self.accurate(info)

    def test_lean_to(self):
        corners = rect(0, 0, 14, 12)

        def height(x, z):
            return np.where(z < 8, gable_z(z, 0, 8, 5, 7.5), 3.6 - 0.25 * (z - 8))

        entry, info = self.roof(building(corners), scatter(corners, height))
        self.assertGreaterEqual(len(entry['p']), 2)
        self.accurate(info)

    def test_nothing_but_ground(self):
        corners = rect(0, 0, 12, 8)
        pts = scatter(corners, lambda x, z: x * 0, ground_only=True)
        entry, info = make.roof_for(building(corners, h=6.5), pts)
        self.assertEqual(entry['from'], 'rule')
        self.assertAlmostEqual(max(entry['v'][2::3]) / 100, 6.5, delta=0.05)
        entry, info = make.roof_for(building(corners, kind='university', h=12), pts)
        self.assertIsNone(entry)
        self.assertTrue(info['why'])

    def test_half_of_a_big_outline_was_open_ground(self):
        # a newer building on the site of a smaller one: the old roof must not be taken for the new one
        corners = rect(0, 0, 40, 20)
        pts = scatter(corners, lambda x, z: np.where(x < 18, 9.0, 0.0))
        entry, info = make.roof_for(building(corners, kind='university', h=16), pts)
        self.assertIsNone(entry)
        self.assertIn('open ground', info['why'])

    def test_slanted_outline(self):
        a = math.radians(23.7)

        def turn(u, v):
            return (3.03 + u * math.cos(a) - v * math.sin(a), 1.07 + u * math.sin(a) + v * math.cos(a))

        corners = [turn(*p) for p in rect(0, 0, 15.3, 8.7)]

        def height(x, z):
            v = -(x - 3.03) * math.sin(a) + (z - 1.07) * math.cos(a)
            return gable_z(v, 0, 8.7, 4, 6.6)

        entry, info = self.roof(building(corners), scatter(corners, height))
        self.assertEqual([p[0] for p in entry['p']], ['gable'])
        self.accurate(info)

    def test_same_input_same_bytes(self):
        corners = [(0, 0), (16, 0), (16, 8), (8, 8), (8, 16), (0, 16)]
        pts = scatter(corners, lambda x, z: np.where(z < 8, 6.0, 4.5))
        a = make.roof_for(building(corners), pts)[0]
        b = make.roof_for(building(corners), copy.deepcopy(pts))[0]
        self.assertEqual(make.roofs_text({'w1': a}), make.roofs_text({'w1': b}))


class Validity(unittest.TestCase):
    """A flat roof in two halves is valid; each way of breaking it must be found."""
    rings = [[0, 0, 100, 0, 100, 60, 0, 60]]

    def good(self):
        v = [0, 0, 500, 50, 0, 500, 100, 0, 500, 100, 60, 500, 50, 60, 500, 0, 60, 500]
        return {'v': v, 'p': [['flat', [0, 1, 4, 5], [1, 2, 3, 4]]]}

    def check(self, change, word, rings=None):
        roof = self.good()
        change(roof)
        found = shape.problems(rings or self.rings, roof, 0.0, 0.0)
        self.assertTrue(any(word in p for p in found), f'{word}: {found}')

    def test_good(self):
        self.assertEqual(shape.problems(self.rings, self.good(), 0.0, 0.0), [])

    def test_twin_vertex(self):
        def change(r):
            r['v'] += [50, 0, 500]
            r['p'][0][2][0] = 6
        self.check(change, 'same place')

    def test_short_face(self):
        self.check(lambda r: r['p'][0].append([0, 1]), 'fewer than 3')

    def test_repeated_corner(self):
        self.check(lambda r: r['p'][0][1].insert(1, 0), 'repeats a corner')

    def test_backwards_face(self):
        self.check(lambda r: r['p'][0][1].reverse(), 'area')

    def test_crossing_face(self):
        self.check(lambda r: r['p'][0].__setitem__(1, [0, 4, 1, 5]), 'crosses')

    def test_edge_run_twice(self):
        self.check(lambda r: r['p'][0].append([1, 2, 3, 4]), 'run twice')

    def test_corner_on_an_edge(self):
        self.check(lambda r: r['p'][0].__setitem__(2, [1, 2, 3]) or r['p'][0].append([1, 3, 4]) or
                   r['p'][0].__setitem__(1, [0, 2, 4, 5]), 'middle of an edge')

    def test_missing_face(self):
        self.check(lambda r: r['p'][0].pop(), 'area')

    def test_missing_outline_corner(self):
        self.check(lambda r: None, 'corner of the outline', [[0, 0, 100, 0, 100, 60, 50, 70, 0, 60]])

    def test_point_off_the_outline(self):
        def change(r):
            r['v'][4] = -3
        self.check(change, 'off the outline')

    def test_one_loop_for_each_ring(self):
        self.check(lambda r: None, 'loops', self.rings + [[20, 20, 20, 40, 40, 40, 40, 20]])

    def test_too_low(self):
        self.check(lambda r: r['v'].__setitem__(2, 100), 'too low')

    def test_too_high(self):
        self.check(lambda r: r['v'].__setitem__(2, 7100), 'too high')


if __name__ == '__main__':
    unittest.main()
