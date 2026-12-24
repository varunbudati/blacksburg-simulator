# Tests of the roof tool on made-up points, so they need no download. Run `python -m unittest` in this folder.
import copy
import json
import math
import os
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from pathlib import Path
from unittest import mock

import numpy as np
import shapely
from shapely.geometry import Polygon

import fit
import make
import scan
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


def out_of_flat(entry):
    """How far (m) the worst corner of any face is from the best flat plane through that face."""
    worst = 0.0
    for _, face in faces_of(entry):
        p = np.array(face)
        a = np.c_[np.ones(len(p)), p[:, :2] - p[:, :2].mean(0)]
        plane = np.linalg.lstsq(a, p[:, 2], rcond=None)[0]
        worst = max(worst, float(np.abs(a @ plane - p[:, 2]).max()))
    return worst


class Fitted(unittest.TestCase):
    def roof(self, b, pts):
        entry, info = make.roof_for(b, pts)
        self.assertIsNotNone(entry, info)
        self.assertEqual(shape.problems(b['rings'], entry, b['y'], b['y0']), [])
        self.assertLessEqual(out_of_flat(entry), 0.25)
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

    def test_a_tree_the_fit_gave_up_on_does_not_raise_a_rule_roof(self):
        corners = rect(0, 0, 8, 5)
        rng = np.random.default_rng(3)
        pts = scatter(corners, lambda x, z: rng.uniform(3, 11, len(x)))
        entry, info = make.roof_for(building(corners, kind='garage', h=3.5), pts)
        self.assertEqual(entry['from'], 'rule')
        self.assertLess(max(entry['v'][2::3]) / 100, 4.0)

    def test_a_high_ragged_top_on_a_small_low_building_is_a_tree(self):
        corners = rect(0, 0, 10, 8)

        def ragged(x, z):
            rng = np.random.default_rng(5)
            return np.where(rng.random(len(x)) < 0.6, 12.0, rng.uniform(7, 13, len(x)))

        entry, info = make.roof_for(building(corners, kind='yes', h=4), scatter(corners, ragged))
        self.assertIsNone(entry)
        self.assertIn('tree', info['why'])
        # a shed keeps a roof, at its own height
        entry, info = make.roof_for(building(corners, kind='shed', h=3.5), scatter(corners, ragged))
        self.assertEqual(entry['from'], 'rule')
        self.assertLess(max(entry['v'][2::3]) / 100, 4.0)
        # a tower the scan sees clearly stays, and so does a tank
        flat = lambda x, z: np.full(len(x), 12.0)
        self.assertEqual(make.roof_for(building(corners, kind='yes', h=4), scatter(corners, flat))[0]['from'], 'scan')
        entry, info = make.roof_for(building(corners, kind='container', h=4), scatter(corners, ragged))
        self.assertNotIn('tree', info['why'] or '')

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


    def test_scan_that_does_not_look_like_a_roof(self):
        corners = rect(0, 0, 20, 14)
        rng = np.random.default_rng(3)
        pts = scatter(corners, lambda x, z: rng.uniform(4, 16, len(x)))
        entry, info = make.roof_for(building(corners, kind='university', h=12), pts)
        self.assertIsNone(entry)
        self.assertIn('does not look like a roof', info['why'])

    def test_a_few_high_returns_are_left_out(self):
        corners = rect(0, 0, 20, 14)
        pts = scatter(corners, lambda x, z: np.full(len(x), 6.0))
        high = (np.abs(pts['x'] - 10) < 0.5) & (np.abs(pts['z'] - 7) < 0.5)
        pts['y'][high] = pts['agl'][high] = 15.0
        outline = Polygon(corners)
        (_, _, y), _, _, _ = make.roof_points(building(corners), outline, pts)
        self.assertTrue(high.any())
        self.assertLess(y.max(), 7.0)

    def test_a_tree_over_a_corner_is_not_a_roof(self):
        # leaves send several echoes back and a roof sends one: that is what tells a tree's top from a roof's
        corners = rect(0, 0, 14, 9)
        pts = scatter(corners, lambda x, z: gable_z(z, 0, 9, 4, 6.8))
        rng = np.random.default_rng(5)
        x, z = rng.uniform(0, 4, 500), rng.uniform(0, 4, 500)
        y = rng.uniform(11, 12.2, 500)
        tree = {'x': x, 'z': z, 'y': y, 'agl': y, 'last': rng.random(500) < 0.55}
        entry, info = self.roof(building(corners), {k: np.r_[v, tree[k]] for k, v in pts.items()})
        self.assertLess(max(entry['v'][2::3]) / 100, 7.3)

    def test_an_end_the_scan_missed_takes_its_neighbours_height(self):
        corners = rect(0, 0, 24, 10)
        pts = scatter(corners, lambda x, z: np.full(len(x), 6.0))
        seen = (pts['x'] < 15) | (pts['x'] > 24)
        pts = {k: v[seen] for k, v in pts.items()}
        rng = np.random.default_rng(2)     # and a few strays low down in the unseen end
        few = {'x': rng.uniform(18, 23, 6), 'z': rng.uniform(2, 8, 6), 'y': np.full(6, 2.1),
               'agl': np.full(6, 2.1), 'last': np.ones(6, bool)}
        entry, info = self.roof(building(corners), {k: np.r_[v, few[k]] for k, v in pts.items()})
        self.assertGreater(min(entry['v'][2::3]) / 100, 5.5)

    def test_a_low_wing_on_lower_ground_keeps_its_height(self):
        # on a slope the base of the building is well over the ground at its lower end
        corners = rect(0, 0, 30, 12)
        pts = scatter(corners, lambda x, z: np.where(x < 18, 7.0, 0.6))
        pts['agl'] = pts['y'] - np.where(pts['x'] < 18, 0.0, -4.0)
        b = dict(building(corners, kind='university', h=7), y0=-4.0)
        entry, info = self.roof(b, pts)
        self.assertAlmostEqual(min(entry['v'][2::3]) / 100, 0.6, delta=0.15)

    def test_the_rim_of_a_raised_block_is_not_leaves(self):
        # a pulse that meets the edge of a block goes on to the roof below, as one that meets a leaf does
        corners = rect(0, 0, 30, 24)

        def height(x, z):
            return np.where((abs(x - 15) < 4.5) & (abs(z - 12) < 4.5), 14.5, 10.0)

        pts = scatter(corners, height)
        out = np.maximum(abs(pts['x'] - 15), abs(pts['z'] - 12))
        rim = (out > 3.5) & (out < 4.5)
        pts['last'] &= ~(rim & (np.random.default_rng(4).random(len(out)) < 0.4))
        roof = pts['agl'] > 2
        self.assertEqual(int(make.leaves_of_trees(pts, roof)[rim].sum()), 0)
        entry, info = self.roof(building(corners, kind='university', h=15), pts)
        raised = [f for _, f in faces_of(entry) if f[0][2] > 13]
        self.assertAlmostEqual(sum(Polygon([(q[0], q[1]) for q in f]).area for f in raised), 81, delta=12)

    def test_a_narrow_high_strip_along_an_edge_is_not_a_roof(self):
        # the edge of the neighbour's roof, reaching over the outline
        corners = rect(0, 0, 24, 10)
        pts = scatter(corners, lambda x, z: np.where(z < 2.5, 13.0, 4.0))
        entry, info = make.roof_for(building(corners, kind='retail', h=5), pts)
        self.assertIsNotNone(entry, info)
        self.assertLess(max(entry['v'][2::3]) / 100, 5.0)


class Built(unittest.TestCase):
    """The exact form made from parts written by hand: parts are (faces in metres, plane, heights they may reach)."""

    def build(self, corners, *parts, types=None):
        rings = [ring(corners)]
        made = shape.build(rings, [{'type': t, 'faces': [(Polygon(c), plane) for c in polys], 'range': span}
                                   for t, (polys, plane, span) in zip(types or ['shed'] * len(parts), parts)], 0.0, -2.0)
        self.assertIsNotNone(made)
        self.assertEqual(shape.problems(rings, made, 0.0, -2.0), [])
        return made

    def test_plane_that_leaves_what_was_seen_stays_flat(self):
        # one corner reaches far past the rest, as when a sliver takes a neighbour's plane
        corners = [(0, 0), (6, 0), (10, 3), (6, 6), (0, 6)]
        made = self.build(corners, ([corners], (5, 0.5, 0), (5, 8)))
        self.assertLessEqual(out_of_flat(made), 0.25)
        self.assertLessEqual(max(made['v'][2::3]) / 100, 8.25)
        self.assertAlmostEqual(min(made['v'][2::3]) / 100, 5.0, delta=0.05)

    def test_flat_parts_a_small_step_apart_become_one(self):
        made = self.build(rect(0, 0, 10, 6), ([rect(0, 0, 5, 6)], (6.0, 0, 0), (6, 6)),
                          ([rect(5, 0, 10, 6)], (6.1, 0, 0), (6.1, 6.1)), types=['flat', 'flat'])
        self.assertEqual(len(list(faces_of(made))), 1)
        self.assertEqual(set(made['v'][2::3]), {605})

    def test_a_sliver_joins_its_neighbour(self):
        made = self.build(rect(0, 0, 10, 6), ([rect(0, 0, 5, 6)], (6, 0, 0), (6, 6)),
                          ([rect(5, 0, 5.3, 6)], (9, 0, 0), (9, 9)),
                          ([rect(5.3, 0, 10, 6)], (7, 0, 0), (7, 7)), types=['flat'] * 3)
        self.assertEqual(len(list(faces_of(made))), 2)
        self.assertNotIn(900, made['v'][2::3])

    def test_the_tip_cut_off_a_levelled_plane_is_not_a_face_of_its_own(self):
        corners = [(0, 0), (10, 0), (10.4, 3), (10, 6), (0, 6)]
        made = self.build(corners, ([corners], (5, 0.3, 0), (5, 8)))
        self.assertEqual(len(list(faces_of(made))), 1)

    def test_no_roof_is_lower_than_a_door(self):
        made = self.build(rect(0, 0, 10, 6), ([rect(0, 0, 5, 6)], (1.6, 0, 0), (1.6, 1.6)),
                          ([rect(5, 0, 10, 6)], (6, 0, 0), (6, 6)), types=['flat', 'flat'])
        self.assertEqual(min(made['v'][2::3]), 240)

    def test_a_low_roof_may_be_under_a_door_also_below_the_worlds_zero(self):
        rings = [ring(rect(0, 0, 10, 6))]
        parts = [{'type': 'flat', 'faces': [(Polygon(rect(0, 0, 10, 6)), (-5, 0, 0))], 'range': (-5, -5)}]
        made = shape.build(rings, parts, -6.0, -7.0, 0)
        self.assertEqual(set(made['v'][2::3]), {-500})

    def test_outer_edge_does_not_double_back(self):
        # a face corner a hair off a slanted wall, inside it, and another a hair outside further along
        self.build([(0, 0), (30, 31), (0, 31)],
                   ([[(0, 0), (0.8, 0.9), (0, 3)]], (6, 0, 0), (6, 6)),
                   ([[(0.8, 0.9), (3, 3.1), (0, 3.1), (0, 3)]], (9, 0, 0), (9, 9)),
                   ([[(0, 0), (1.7, 1.7), (0.8, 0.9)]], (12, 0, 0), (12, 12)), types=['flat'] * 3)


class Needles(unittest.TestCase):
    def test_a_small_face_far_over_its_own_returns_takes_the_roof_beside_it(self):
        rings = [ring(rect(0, 0, 10, 6))]
        parts = [{'type': 'flat', 'faces': [(Polygon(c), (h, 0, 0))], 'range': (h, h)}
                 for c, h in (([(0, 0), (8, 0), (8, 6), (0, 6)], 7.0), (rect(8, 0, 10, 2), 22.0), (rect(8, 2, 10, 6), 7.0))]
        x, z = [a.ravel() for a in np.meshgrid(np.arange(0.25, 10, 0.5), np.arange(0.25, 6, 0.5))]
        for seen_at, top in ((7.3, 700), (21.8, 2200)):     # the second is a chimney that is really there
            y = np.where((x > 8) & (z < 2), seen_at, 7.0)
            made = shape.build(rings, parts, 0.0, -2.0, seen={'x': x, 'z': z, 'y': y})
            self.assertEqual(max(made['v'][2::3]), top)


class Extrapolation(unittest.TestCase):
    def test_planes_stay_near_the_heights_seen(self):
        frame = fit.Frame(0.0)
        model = {'type': 'gable', 'axis': 'u', 'pos': 3.0, 'r': 9.0, 'e': 3.0, 'bb': (0, 10, 0, 6)}
        part = fit.part(frame, shapely.box(0, 0, 10, 6), model, np.array([5.0, 6.0]))
        for poly, (a, b, c) in part['faces']:
            for x, z in poly.exterior.coords:
                self.assertTrue(4.5 - 0.01 <= a + b * x + c * z <= 6.5 + 0.01)


    def test_one_stray_return_does_not_let_a_plane_dive(self):
        model = {'type': 'shed', 'axis': 'u', 'dir': 1, 'e': 0.0, 'r': 9.0, 'bb': (0, 10, 0, 6)}
        part = fit.part(fit.Frame(0.0), shapely.box(0, 0, 10, 6), model, np.r_[np.linspace(6, 9, 200), 1.0])
        low = min(a + b * x + c * z for poly, (a, b, c) in part['faces'] for x, z in poly.exterior.coords)
        self.assertGreater(low, 5.0)


class Unseen(unittest.TestCase):
    def test_a_part_with_a_few_strays_takes_the_height_beside_it(self):
        x, z = [a.ravel() for a in np.meshgrid(np.arange(0.5, 15), np.arange(0.5, 10))]
        cells = fit.Cells(np.r_[x, 18, 21], np.r_[z, 4, 6], np.r_[np.full(len(x), 6.0), 2.0, 9.0])
        seen = fit.Piece(cells, shapely.box(0, 0, 15, 10), np.arange(len(x)))
        bare = fit.Piece(cells, shapely.box(15, 0, 24, 10), np.array([len(x), len(x) + 1]))
        out = fit.fill_unseen(cells, [seen, bare], 1.0)
        self.assertEqual((out[1].model['type'], out[1].model['e'], len(out[1].idx)), ('flat', 6.0, 0))

    def test_a_slope_seen_in_few_places_is_kept_when_its_returns_agree(self):
        x, z = [a.ravel() for a in np.meshgrid(np.arange(0.5, 20), np.arange(0.5, 6))]
        rng = np.random.default_rng(6)
        few = rng.choice(len(x), 18, replace=False)        # 15% of the other slope
        u, v = np.r_[x, x[few]], np.r_[z, z[few] + 6]
        y = np.where(v < 6, 8 + v / 2, 14 - v / 2)
        cells = fit.Cells(u, v, y)
        north = fit.Piece(cells, shapely.box(0, 0, 20, 6), np.arange(len(x)))
        south = fit.Piece(cells, shapely.box(0, 6, 20, 12), np.arange(len(x), len(u)))
        out = fit.fill_unseen(cells, [north, south], 1.0)
        self.assertEqual(len(out[1].idx), 18)
        # and a part that must be filled is carried on at the mean height of a pitched neighbour, not at its eaves
        south = fit.Piece(cells, shapely.box(0, 6, 20, 12), np.arange(len(x), len(x) + 3))
        out = fit.fill_unseen(cells, [north, south], 1.0)
        self.assertAlmostEqual(out[1].model['e'], 9.5, delta=0.2)


class Ridge(unittest.TestCase):
    def test_a_slope_that_runs_past_the_ridge_stops_where_the_other_meets_it(self):
        # 40 m of gable, 9 to 17 m high and 14 m deep, cut 1.5 m north of its ridge
        x, z = [a.ravel() for a in np.meshgrid(np.arange(0.5, 40), np.arange(0.25, 14, 0.5))]
        cells = fit.Cells(x, z, 17 - np.abs(z - 7) * 8 / 7)
        leaves = []
        for z0, z1, way, top in ((0, 5.5, 1, 9 + 5.5 * 8 / 7), (5.5, 14, -1, 9 + 8.5 * 8 / 7)):
            model = {'type': 'shed', 'axis': 'v', 'dir': way, 'e': 9.0, 'r': top, 'bb': (0, 40, z0, z1)}
            poly = shapely.box(0, z0, 40, z1)
            leaves.append(fit.Piece(cells, poly, cells.inside(poly), model))
        low, high = fit.meet_ridges(cells, leaves)
        self.assertAlmostEqual(low.poly.bounds[3], 7.0, delta=0.05)
        self.assertAlmostEqual(high.poly.bounds[1], 7.0, delta=0.05)
        self.assertAlmostEqual(float(fit.evaluate(low.model, 20.0, 7.0)), 17.0, delta=0.05)


class Strips(unittest.TestCase):
    def fallen(self, *beyond):
        """A roof at 5 m, a narrow part at 15 m along the end wall of its wing, and what stands beyond it."""
        boxes = [(0, 0, 20, 10, 5.0), (20, 0, 23, 10, 15.0), *beyond]
        outline = shapely.union_all([shapely.box(*b[:4]) for b in boxes])
        frame = fit.Frame(0.0)
        found = []
        for x0, z0, x1, z1, h in boxes:
            x, z = [a.ravel() for a in np.meshgrid(np.arange(x0 + 0.5, x1), np.arange(z0 + 0.5, z1))]
            cells = fit.Cells(x, z, np.full(len(x), h))
            found.append([frame, cells, fit.Piece(cells, shapely.box(x0, z0, x1, z1), np.arange(len(x)))])
        return fit.drop_strips(outline, found)[1][2].model['e']

    def test_a_strip_against_the_outside_comes_down(self):
        self.assertEqual(self.fallen(), 5.0)

    def test_the_other_wings_roof_at_that_height_holds_it_up(self):
        self.assertEqual(self.fallen((23, 0, 40, 10, 15.0)), 15.0)


class Download(unittest.TestCase):
    class Short:
        headers = {'Content-Length': '10'}

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def read(self):
            return b'half'

    class Whole(Short):
        headers = {'Content-Length': '4'}

    def get(self, folder, answers):
        """scan.cached with these answers one after the other, and the number of pauses it made."""
        with mock.patch.object(scan.urllib.request, 'urlopen', side_effect=answers), \
                mock.patch.object(scan.time, 'sleep') as sleep:
            try:
                return scan.cached(folder, 'ept.json').read_bytes(), sleep.call_count
            except OSError as error:
                return error, sleep.call_count

    def test_half_a_file_is_not_kept(self):
        with tempfile.TemporaryDirectory() as folder:
            got, pauses = self.get(folder, [self.Short()] * (len(scan.PAUSES) + 1))
            self.assertIsInstance(got, OSError)
            self.assertEqual(pauses, len(scan.PAUSES))
            self.assertEqual(list(Path(folder).iterdir()), [])

    def test_a_broken_connection_is_tried_again(self):
        broken = scan.urllib.error.URLError(ConnectionResetError(10054, 'closed by the remote host'))
        with tempfile.TemporaryDirectory() as folder:
            self.assertEqual(self.get(folder, [broken, self.Short(), self.Whole()]), (b'half', 2))

    def test_a_file_that_does_not_exist_is_asked_for_once(self):
        missing = scan.urllib.error.HTTPError('ept.json', 404, 'Not Found', {}, None)
        with tempfile.TemporaryDirectory() as folder:
            got, pauses = self.get(folder, [missing])
            self.assertEqual((got.code, pauses), (404, 0))


class Points(unittest.TestCase):
    def test_a_block_outside_the_scan_has_no_returns(self):
        b = building(rect(0, 0, 14, 9))
        with mock.patch.object(scan, 'nodes_over', return_value=[]), mock.patch.object(scan, 'Ground'):
            pts = list(scan.points_of('.', '.', {'origin': {'epsg': 6346}, 'ground': {}}, [b], 1))
        self.assertEqual([len(p['x']) for p in pts], [0])
        entry, info = make.roof_for(b, pts[0])
        self.assertEqual((entry['from'], info['why']), ('rule', 'not in the scan'))


def dies(_):
    os._exit(3)


class Helpers(unittest.TestCase):
    def test_a_helper_that_dies_stops_the_run(self):
        """When the computer runs out of memory a helper can end without a word: waiting for it would take forever."""
        with self.assertRaises(BrokenProcessPool), make.ProcessPoolExecutor(1) as pool:
            list(pool.map(dies, [1]))


class Command(unittest.TestCase):
    def test_only_keeps_the_other_roofs(self):
        corners = rect(0, 0, 14, 9)
        b = building(corners)
        pts = scatter(corners, lambda x, z: gable_z(z, 0, 9, 4, 6.8))
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            (folder / 'outlines.json').write_text(json.dumps({'buildings': [b]}))
            other = {'key': 'abcdefabcd', 'from': 'rule', 'v': [0, 0, 300], 'p': []}
            (folder / 'roofs.json').write_text(make.roofs_text({'w2': other}))
            argv = ['make.py', '--cache', str(folder), '--scan', str(folder), '--jobs', '1', '--only', 'w1']
            with mock.patch.object(make, 'TOOLS', folder), mock.patch.object(sys, 'argv', argv), \
                    mock.patch.object(scan, 'points_of', return_value=[pts]), mock.patch('builtins.print'):
                make.main()
            made = json.loads((folder / 'roofs.json').read_text())['buildings']
        self.assertEqual(sorted(made), ['w1', 'w2'])
        self.assertEqual(made['w2'], other)


class Parts(unittest.TestCase):
    """A run over a town goes block by block and keeps what it has made. Each test has its own made-up cache."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.points, self.asked, self.stop_at = {}, [], None

    def house(self, ident, x0=0.0, kind='house', h=6.5, new=False, ground_only=False):
        """A building of 14 x 9 m whose returns show a gable, or only the ground."""
        corners = rect(x0, 0, x0 + 14, 9)
        self.points[ident] = scatter(corners, lambda x, z: gable_z(z, 0, 9, 4, 6.8), ground_only=ground_only)
        b = dict(building(corners, kind=kind, h=h), id=ident, key=f'key-{ident}')
        return dict(b, new=True) if new else b

    def marker(self, b, source='scan', **change):
        """A roof no fit would make, so that a copy of it can be told from a fit."""
        return {'key': b['key'], 'from': source, 'v': [0, 0, 300], 'p': [], **change}

    def points_of(self, folder, cache, data, buildings, jobs):
        if self.stop_at == len(self.asked):
            raise KeyboardInterrupt
        self.asked.append(sorted(b['id'] for b in buildings))
        return [self.points[b['id']] for b in buildings]

    def run_tool(self, buildings, *more):
        (self.folder / 'outlines.json').write_text(json.dumps({'buildings': buildings}))
        argv = ['make.py', '--cache', str(self.folder), '--scan', str(self.folder), '--jobs', '1',
                '--report', str(self.folder / 'report.json'), *more]
        self.asked = []
        with mock.patch.object(make, 'TOOLS', self.folder), mock.patch.object(sys, 'argv', argv), \
                mock.patch.object(scan, 'points_of', self.points_of), mock.patch('builtins.print') as said, \
                mock.patch.object(make, 'ProcessPoolExecutor', ThreadPoolExecutor):   # processes are slow to start
            make.main()
        self.printed = [str(c.args[0]) for c in said.call_args_list]
        return json.loads((self.folder / 'roofs.json').read_text())['buildings']

    def old_roofs(self, roofs):
        (self.folder / 'roofs.json').write_text(make.roofs_text(roofs), newline='\n')

    def whys(self):
        return {i['id']: i['why'] for i in json.loads((self.folder / 'report.json').read_text())['buildings']}

    def test_stopped_after_one_block_and_run_again_equals_one_run(self):
        town = [self.house('w1'), self.house('w2', 2000)]
        self.run_tool(town)
        once = (self.folder / 'roofs.json').read_bytes()
        self.assertEqual(self.asked, [['w1'], ['w2']])
        self.setUp()
        town = [self.house('w1'), self.house('w2', 2000)]
        self.stop_at = 1
        with self.assertRaises(KeyboardInterrupt):
            self.run_tool(town)
        self.assertFalse((self.folder / 'roofs.json').exists())
        self.assertEqual([p.name for p in (self.folder / 'roofs-parts').iterdir()], ['0_0.json'])
        self.stop_at = None
        self.run_tool(town)
        self.assertEqual(self.asked, [['w2']])
        self.assertEqual((self.folder / 'roofs.json').read_bytes(), once)

    def test_a_scan_roof_with_a_matching_key_is_not_fitted_again(self):
        b = self.house('w1')
        self.old_roofs({'w1': self.marker(b), 'w9': self.marker(b)})
        made = self.run_tool([b])
        self.assertEqual(made, {'w1': self.marker(b)})      # w9 is no longer on the map
        self.assertEqual(self.asked, [])

    def test_a_changed_key_is_fitted_again(self):
        b = self.house('w1')
        self.old_roofs({'w1': self.marker(b, key='another')})
        made = self.run_tool([b])
        self.assertEqual((made['w1']['key'], made['w1']['from']), ('key-w1', 'scan'))
        self.assertGreater(len(made['w1']['p']), 0)

    def test_a_rule_roof_follows_a_changed_height(self):
        b = self.house('w1', ground_only=True)
        self.old_roofs({'w1': self.marker(b, 'rule')})
        for h in (6.5, 8.0):
            made = self.run_tool([dict(b, h=h)])
            self.assertEqual(made['w1']['from'], 'rule')
            self.assertAlmostEqual(max(made['w1']['v'][2::3]) / 100, h, delta=0.05)

    def test_a_new_building_takes_no_roof_from_the_old_points(self):
        # the scan shows a lower building than the map's: the one that stood there before
        town = [self.house('w1', h=12.0, new=True), self.house('w2', 30, kind='university', h=12.0, new=True)]
        made = self.run_tool(town)
        self.assertEqual(sorted(made), ['w1'])
        self.assertEqual(made['w1']['from'], 'rule')
        self.assertAlmostEqual(max(made['w1']['v'][2::3]) / 100, 12.0, delta=0.05)
        self.assertEqual(self.whys(), {'w1': 'newer than the scan', 'w2': 'newer than the scan'})

    def test_a_new_building_loses_the_scan_roof_it_had(self):
        town = [self.house('w1', h=12.0, new=True), self.house('w2', 30, kind='university', h=12.0, new=True)]
        self.old_roofs({b['id']: self.marker(b) for b in town})
        made = self.run_tool(town)
        self.assertEqual(sorted(made), ['w1'])
        self.assertEqual(made['w1']['from'], 'rule')

    def test_a_building_marked_new_that_the_scan_shows_keeps_its_roof(self):
        # a certificate is also given for a renovation: the building stood when the scan was flown
        town = [self.house('w1', kind='university', new=True)]
        made = self.run_tool(town)
        self.assertEqual(made['w1']['from'], 'scan')
        self.assertEqual(self.asked, [['w1']])
        self.assertIsNone(self.whys()['w1'])
        # but not where the scan has only the ground
        made = self.run_tool([self.house('w2', 30, kind='university', new=True, ground_only=True)])
        self.assertNotIn('w2', made)
        self.assertEqual(self.whys()['w2'], 'newer than the scan')

    def test_a_changed_stamp_in_a_part_is_fitted_again(self):
        town = [self.house('w1'), self.house('w3', 30), self.house('w2', 2000)]
        self.stop_at = 1
        with self.assertRaises(KeyboardInterrupt):
            self.run_tool(town)
        self.stop_at = None
        self.run_tool([dict(town[0], h=9.0), *town[1:]])
        self.assertEqual(self.asked, [['w1'], ['w2']])

    def test_one_bad_building_does_not_stop_the_block(self):
        town = [self.house('w1'), self.house('w2', 30), dict(self.house('w3', 60), rings=[[0, 0, 10, 10]])]
        self.points['w2'] = {}      # a fit that raises
        made = self.run_tool(town)
        self.assertEqual(sorted(made), ['w1'])
        whys = self.whys()
        self.assertIn('KeyError', whys['w2'])
        self.assertIn('ValueError', whys['w3'])
        self.points['w2'] = self.points['w1']      # a failed one has no stamp, so the next run tries it again
        self.run_tool(town)
        self.assertEqual(self.asked, [['w2']])

    def test_a_roof_in_a_part_follows_the_ground_and_the_kind(self):
        b = self.house('w1', ground_only=True)
        self.run_tool([b])
        made = self.run_tool([dict(b, y=5.0, y0=5.0)])
        self.assertAlmostEqual(max(made['w1']['v'][2::3]) / 100, 11.5, delta=0.05)
        made = self.run_tool([dict(b, y=5.0, y0=5.0, k='university')])     # no rule roof for this kind
        self.assertEqual(made, {})

    def test_a_building_that_fails_keeps_its_scan_roof(self):
        town = [self.house('w1'), self.house('w2', 30), self.house('w3', 60)]
        old = {'w1': self.marker(town[0]), 'w2': self.marker(town[1], 'rule'), 'w3': self.marker(town[2], key='another')}
        for more in (['--refit'], ['--only', 'w1,w2,w3']):
            self.old_roofs(old)
            for ident in old:
                self.points[ident] = {}      # a fit that raises
            made = self.run_tool(town, *more)
            self.assertEqual(made, {'w1': old['w1']})      # a rule roof or another outline's roof is not put back
            self.assertIn('w1, w2, w3', self.printed[-1])

    def test_refit_and_only_fit_again_what_is_already_made(self):
        town = [self.house('w1'), self.house('w2', 30)]
        for more, again in ((['--refit'], ['w1', 'w2']), (['--only', 'w2'], ['w2'])):
            self.run_tool(town)
            self.old_roofs({b['id']: self.marker(b) for b in town})
            made = self.run_tool(town, *more)
            self.assertEqual(self.asked, [again])
            self.assertEqual(sorted(i for i in made if made[i]['p']), again)
            self.assertEqual(sorted(made), ['w1', 'w2'])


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

    def test_outer_edge_that_doubles_back(self):
        roof = {'v': [0, 0, 500, 60, 0, 500, 40, 1, 500, 100, 0, 500, 100, 60, 500, 0, 60, 500],
                'p': [['flat', [0, 1, 2, 3, 4, 5]]]}
        found = shape.problems(self.rings, roof, 0.0, 0.0)
        self.assertTrue(any('back' in p for p in found), found)

    def test_one_loop_for_each_ring(self):
        self.check(lambda r: None, 'loops', self.rings + [[20, 20, 20, 40, 40, 40, 40, 20]])

    def test_too_low(self):
        self.check(lambda r: r['v'].__setitem__(2, 100), 'too low')

    def test_too_high(self):
        self.check(lambda r: r['v'].__setitem__(2, 7100), 'too high')


if __name__ == '__main__':
    unittest.main()
