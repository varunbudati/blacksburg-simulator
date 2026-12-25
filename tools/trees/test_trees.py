# Tests of the tree tool on made-up points, so they need no download. Run `python -m unittest` in this folder.
import json
import sys
import unittest
from pathlib import Path

import numpy as np
from shapely.geometry import Polygon

sys.path.insert(0, str(Path(__file__).resolve().parent))
import make  # noqa: E402


def points(*parts):
    """Returns from (x, z, agl, echoes) parts, on flat ground at zero."""
    x, z, agl, returns = (np.concatenate([p[i] for p in parts]) for i in range(4))
    return {'x': x, 'z': z, 'y': agl.copy(), 'agl': agl, 'returns': returns}


def ground(seed=0, size=60, n=30000):
    rng = np.random.default_rng(seed)
    return rng.uniform(0, size, n), rng.uniform(0, size, n), rng.normal(0, 0.03, n), np.ones(n)


def crown(x, z, height, radius, n=900, seed=1, echoes=0.7, low=0.35):
    """A crown: returns all through an egg-shaped volume, most of them from pulses that went on."""
    rng = np.random.default_rng(seed)
    d = rng.normal(size=(n, 3))
    d *= (rng.random(n) ** (1 / 3) / np.linalg.norm(d, axis=1))[:, None]
    half = height * (1 - low) / 2
    return (x + d[:, 0] * radius, z + d[:, 1] * radius, height - half + d[:, 2] * half,
            np.where(rng.random(n) < echoes, 3.0, 1.0))


def wire(z, height, seed=2):
    rng = np.random.default_rng(seed)
    x = np.arange(2, 58, 0.3)
    return x, z + rng.normal(0, 0.03, len(x)), height + rng.normal(0, 0.03, len(x)), np.full(len(x), 2.0)


def roof(x0, z0, x1, z1, height, seed=3):
    rng = np.random.default_rng(seed)
    n = int((x1 - x0) * (z1 - z0) * 8)
    return rng.uniform(x0, x1, n), rng.uniform(z0, z1, n), height + rng.normal(0, 0.03, n), np.ones(n)


def found(parts, buildings=()):
    return make.find(points(*parts), make.Grid(0, 0, 60, 60), list(buildings), {k: 0 for k in make.DROPS})


class Find(unittest.TestCase):
    def test_a_bare_tree_is_found_with_its_height(self):
        trees = found([ground(), crown(20, 30, 12, 4)])
        self.assertEqual(len(trees), 1)
        x, z, h, _ = trees[0]
        self.assertLess(np.hypot(x - 20, z - 30), 1.5)
        self.assertAlmostEqual(h, 12, delta=0.7)

    def test_one_broad_crown_with_two_tops_is_one_tree_and_two_trees_apart_stay_two(self):
        one = found([ground(), crown(27, 30, 21, 4, n=1500, seed=5), crown(32, 30, 21, 4, n=1500, seed=6)])
        self.assertEqual(len(one), 1)
        two = found([ground(), crown(20, 30, 12, 3), crown(28, 30, 12, 3, seed=7)])
        self.assertEqual(len(two), 2)

    def test_wires_are_not_trees(self):
        self.assertEqual(len(found([ground(), wire(20, 9), wire(21.2, 9), wire(20.5, 11)])), 0)

    def test_a_roof_the_map_lacks_is_not_a_tree(self):
        self.assertEqual(len(found([ground(), roof(10, 10, 30, 22, 6)])), 0)

    def test_a_pole_with_a_lamp_is_not_a_tree(self):
        rng = np.random.default_rng(4)
        post = (30 + rng.normal(0, 0.05, 60), 30 + rng.normal(0, 0.05, 60), np.linspace(2, 16, 60), np.full(60, 2.0))
        head = (30 + rng.uniform(-0.8, 0.8, 60), 30 + rng.uniform(-0.8, 0.8, 60), rng.uniform(15.6, 16.2, 60),
                np.full(60, 2.0))
        self.assertEqual(len(found([ground(), post, head])), 0)

    def test_no_tree_in_or_against_a_building(self):
        house = Polygon([(15, 25), (25, 25), (25, 35), (15, 35)])
        for x, z, _, _ in found([ground(), crown(27, 30, 11, 4)], [house]):
            self.assertGreaterEqual(house.distance(Polygon([(x, z), (x + .01, z), (x, z + .01)])), make.CLEAR)

    def test_a_dense_evergreen_is_marked_and_a_bare_tree_is_not(self):
        x, z, agl, returns = ground()
        open_ground = np.hypot(x - 40, z - 30) > 3
        under = x[open_ground], z[open_ground], agl[open_ground], returns[open_ground]
        trees = found([under, crown(40, 30, 14, 3.5, n=1500, echoes=0.45, low=0.15), crown(15, 30, 12, 4)])
        flags = {int(t[0] > 30): int(t[3]) & make.NEEDLE for t in trees}
        self.assertEqual(flags, {0: 0, 1: make.NEEDLE})


class Parts(unittest.TestCase):
    def test_what_floats_over_a_gap_is_left_out_of_the_height(self):
        self.assertEqual(make.crown_top(np.array([10.0, 10.1, 10.2])), 0)
        self.assertEqual(make.crown_top(np.array([2.5, 4, 6, 8, 9, 17.6, 17.9])), 9)
        self.assertEqual(make.crown_top(np.array([2.5, 4, 6, 8, 9])), 9)

    def test_a_find_inside_a_listed_ring_is_told(self):
        found = np.array([(5.0, 5.0, 8, 0), (15.0, 5.0, 8, 0)])
        self.assertEqual(list(make.on_a_structure(found, [[0, 0, 10, 0, 10, 10, 0, 10]])), [True, False])
        self.assertEqual(list(make.on_a_structure(found, [])), [False, False])

    def test_no_find_on_ground_kept_plain_is_written_but_one_a_mapped_tree_outside_measures_itself_by(self):
        ring = [0, 0, 20, 0, 20, 20, 0, 20]
        found = np.array([[10, 10, 8, 0], [25, 10, 8, 0], [27, 10, 8, 0], [25.6, 2, 8, 0], [30, 10, 8, 0]], float)
        mapped_trees = [(10, 11, None), (28.5, 2, None)]   # one on the ground itself, one 8.5 m off it
        self.assertEqual(make.on_kept_ground(found, [ring], mapped_trees).tolist(), [True, True, False, False, False])

    def test_the_file_is_one_line_a_tile_in_order(self):
        text = make.trees_text({'1_0': [[5, 6, 70, 1]], '-2_3': [[1, 2, 90, 0], [3, 4, 80, 2]], '0_0': []})
        data = json.loads(text)
        self.assertEqual(list(data['tiles']), ['-2_3', '1_0'])
        self.assertEqual(data['tiles']['-2_3'], [1, 2, 90, 0, 3, 4, 80, 2])
        self.assertEqual(len(text.splitlines()), 4)


if __name__ == '__main__':
    unittest.main()
