# Makes public/materials/leaves.webp: the pictures on the cards and trunks of the Realistic look's trees, a 2 x 2 atlas
# of 512 x 512 cells in the order of LEAF in src/realistic/layout.js: a spray of round leaves, a spray of pointed
# leaves, a bough of pine needles, and bark. Developer only: the file it writes is committed, so nobody else needs
# Python or the bark photograph.
#   python tools/materials/leaves.py [--src DIR]
# The leaves are drawn here. DIR holds Bark014/color.jpg (ambientcg.com, CC0 1.0; CREDITS.md names it).
#
# Every cell is grey with a mean of one half in linear light, so that the colour of a tree comes from the shader alone.
# The transparent pixels carry the grey of the leaves, or the edges of the far mipmaps would be pale.
import argparse
import math
import os
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

CELL = 512
BIG = 3 * CELL                       # drawn three times as large and scaled down, so that the edges are smooth
MARGIN = 0.475                       # nothing is drawn further than this from a cell's middle, as a share of the cell
OUT = Path(__file__).resolve().parent.parent.parent / 'public' / 'materials' / 'leaves.webp'


def to_linear(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def to_srgb(a):
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)


class Cell:
    """A grey picture and the mask of what has been drawn on it, in units of the cell (0 to 1, y down)."""

    def __init__(self):
        self.grey = Image.new('L', (BIG, BIG), 150)
        self.mask = Image.new('L', (BIG, BIG), 0)
        self.g, self.m = ImageDraw.Draw(self.grey), ImageDraw.Draw(self.mask)

    def polygon(self, points, shade):
        p = [(x * BIG, y * BIG) for x, y in points]
        self.g.polygon(p, fill=shade)
        self.m.polygon(p, fill=255)

    def line(self, points, width, shade):
        p = [(x * BIG, y * BIG) for x, y in points]
        w = max(1, round(width * BIG))
        self.g.line(p, fill=shade, width=w, joint='curve')
        self.m.line(p, fill=255, width=w, joint='curve')


def leaf(cell, x, y, angle, length, width, shade, lobes, rnd):
    """A leaf from its stalk at (x, y): two halves of different shade, so that it reads as a folded blade, with a pale
    middle vein. `lobes` is 0 for an oval leaf with a fine saw edge, else the number of points along each side."""
    c, s = math.cos(angle), math.sin(angle)
    curl = rnd.uniform(-0.12, 0.12)                                   # the leaf bends a little to one side

    def at(u, v):
        v += curl * u * u
        return x + (u * c - v * s) * length, y + (u * s + v * c) * length

    n = 28
    tone = rnd.uniform(9, 20)
    for side in (-1, 1):
        edge = []
        for i in range(n + 1):
            u = i / n
            # widest a little below the middle, ending in a drawn-out tip
            w = (math.sin(math.pi * min(u, 1) ** 0.78) ** 0.85) * (1 - 0.25 * u ** 3) * width / length / 2
            if lobes:
                k = (u * (lobes + 0.6)) % 1
                w *= 0.6 + 0.62 * (1 - abs(2 * k - 1)) ** 0.7 if u < 0.86 else 1.0
            else:
                w *= 1 + 0.07 * ((i % 3) - 1)
            edge.append(at(u, side * w))
        axis = [at(i / n, 0) for i in range(n, -1, -1)]
        cell.polygon(edge + axis, int(max(20, min(250, shade + side * tone / 2))))
    vein = int(min(250, shade + 34))
    cell.line([at(i / 8, 0) for i in range(8)], 0.0035, vein)
    for i in range(1, 5):
        u = i / 6
        w = math.sin(math.pi * u ** 0.78) * width / length / 2
        for side in (-1, 1):
            cell.line([at(u, 0), at(u + 0.13, side * w * 0.62)], 0.0016, vein - 8)


def inside(x, y, reach=MARGIN):
    return math.hypot(x - 0.5, y - 0.5) <= reach


def fitted(x, y, angle, length):
    """The leaf's length cut down so that its tip stays inside the cell's margin."""
    for _ in range(12):
        if inside(x + math.cos(angle) * length, y + math.sin(angle) * length):
            break
        length *= 0.88
    return length


def spray(seed, twigs, per, length, width, lobes):
    """A spray of leaves on twigs that leave its middle: ragged round the edge, with holes to see the sky through."""
    rnd = random.Random(seed)
    cell = Cell()
    twig_list = []
    for t in range(twigs):
        a = t / twigs * 2 * math.pi + rnd.uniform(-0.3, 0.3)
        reach = rnd.uniform(0.24, 0.40)
        bend = rnd.uniform(-0.55, 0.55)
        # not all from one point: that would be a star in the middle of every spray
        twig_list.append((a, reach, bend, 0.5 + rnd.uniform(-0.08, 0.08), 0.5 + rnd.uniform(-0.08, 0.08)))

    def on(a, reach, bend, x, y, f):
        b = a + bend * f
        return x + math.cos(b) * reach * f, y + math.sin(b) * reach * f

    # three layers, the darkest first: the leaves deeper in the spray are in the shade of those in front
    for layer, shade in enumerate((105, 148, 190)):
        if layer == 1:
            for twig in twig_list:
                cell.line([on(*twig, f / 8) for f in range(1, 9)], 0.006, 88)
        for i, twig in enumerate(twig_list):
            a, reach, bend = twig[:3]
            for k in range(layer, per, 3):
                f = 0.16 + 0.84 * (k + rnd.random() * 0.6) / per
                px, py = on(*twig, min(f, 1))
                side = 1 if (k + i) % 2 else -1
                la = a + bend * f + side * rnd.uniform(0.45, 1.25)
                if k >= per - 2:
                    la = a + bend + rnd.uniform(-0.35, 0.35)          # the last leaves point on from the twig's end
                size = length * rnd.uniform(0.75, 1.2)
                sx, sy = px + math.cos(la) * 0.018, py + math.sin(la) * 0.018
                size = fitted(sx, sy, la, size)
                if size < length * 0.4:
                    continue
                cell.line([(px, py), (sx, sy)], 0.004, 95)
                leaf(cell, sx, sy, la, size, size * width * rnd.uniform(0.85, 1.15),
                     shade + rnd.uniform(-26, 26), lobes, rnd)
    return cell


def needles(seed):
    """A bough of a white pine seen from above, growing from the left edge to the right: side twigs that sweep forward,
    each thick with long needles in bundles."""
    rnd = random.Random(seed)
    cell = Cell()

    def tuft(x, y, a, shade, count, reach):
        for _ in range(count):
            b = a + rnd.uniform(-1.15, 1.15)
            n = reach * rnd.uniform(0.6, 1.15)
            tx, ty = x + math.cos(b) * n, y + math.sin(b) * n
            if not inside(tx, ty, 0.485):
                continue
            cell.line([(x, y), ((x + tx) / 2 + rnd.uniform(-0.006, 0.006), (y + ty) / 2 + 0.004), (tx, ty)],
                      0.0058, int(shade + rnd.uniform(-30, 34)))

    stem = [(0.04, 0.5), (0.3, 0.492), (0.6, 0.505), (0.86, 0.5)]
    sides = []
    for i in range(13):
        f = 0.02 + 0.98 * i / 13
        x = 0.07 + 0.74 * f
        for side in (-1, 1):
            a = side * rnd.uniform(0.6, 1.05)
            # the longest side twigs a third of the way out: the bough's outline is a long pointed oval
            reach = (0.1 + 0.34 * math.sin(math.pi * (0.12 + 0.82 * f)) ** 1.3) * rnd.uniform(0.62, 1.05)
            sides.append((x + rnd.uniform(-0.03, 0.03), 0.5, a, reach))
    sides.append((0.8, 0.5, 0.0, 0.11))
    for layer, shade in enumerate((112, 152, 196)):
        if layer == 1:
            cell.line(stem, 0.016, 82)
        for i, (x, y, a, reach) in enumerate(sides):
            if i % 3 != layer:
                continue
            end = (x + math.cos(a) * reach, y + math.sin(a) * reach * 0.95)
            cell.line([(x, y), end], 0.007, 90)
            steps = max(3, int(reach / 0.028))
            for k in range(1, steps + 1):
                f = k / steps
                px, py = x + (end[0] - x) * f, y + (end[1] - y) * f
                tuft(px, py, a * (1 - 0.3 * f), shade, 17, 0.082)
    for k in range(1, 18):
        tuft(0.06 + 0.048 * k, 0.5, 0.0, 165, 12, 0.07)
    return cell


def bark(src):
    a = np.asarray(Image.open(src / 'Bark014' / 'color.jpg').convert('L').resize((CELL, CELL), Image.LANCZOS), float)
    # clear round the rim, or the smaller mipmaps would draw a line along the edge of the cells beside it
    alpha = np.zeros((CELL, CELL))
    alpha[16:-16, 16:-16] = 1.0
    return to_linear(a / 255), alpha


def scaled_down(cell):
    """The cell at its real size, as linear grey and alpha. Colour is averaged where something was drawn only."""
    g = to_linear(np.asarray(cell.grey, float) / 255)
    m = np.asarray(cell.mask, float) / 255
    k = BIG // CELL
    mean = lambda a: a.reshape(CELL, k, CELL, k).mean((1, 3))
    alpha = mean(m)
    colour = mean(g * m) / np.maximum(alpha, 1e-6)
    colour[alpha <= 0] = (g * m).sum() / m.sum()
    return colour, alpha


def levelled(colour, alpha, contrast):
    """The grey with a linear mean of one half over what can be seen, and the transparent pixels at that half too."""
    seen = alpha > 0.5
    a = np.clip(colour / colour[seen].mean(), 1e-3, None) ** contrast
    for _ in range(8):                                   # what clipping at white takes off the mean is given back
        a *= 0.5 / np.minimum(a, 1)[seen].mean()
    a = np.minimum(a, 1)
    a[alpha <= 0] = 0.5
    print(f'  mean {a[seen].mean():.3f}, covered {seen.mean():.0%}')
    return (to_srgb(a) * 255 + 0.5).astype(np.uint8), (alpha * 255 + 0.5).astype(np.uint8)


def main():
    home = os.environ.get('LOCALAPPDATA') or Path.home() / '.cache'
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--src', type=Path, default=Path(home) / 'blacksburg-simulator' / 'materials')
    src = args.parse_args().src
    cells = [
        levelled(*scaled_down(spray(11, 9, 11, 0.135, 0.62, 0)), 0.8),
        levelled(*scaled_down(spray(29, 9, 10, 0.165, 0.60, 3)), 0.8),
        levelled(*scaled_down(needles(5)), 0.8),
        levelled(*bark(src), 0.75),
    ]
    rgba = [np.dstack([g, g, g, a]) for g, a in cells]
    atlas = np.vstack([np.hstack(rgba[:2]), np.hstack(rgba[2:])])
    OUT.parent.mkdir(parents=True, exist_ok=True)
    # exact: the grey under the transparent pixels is kept, not thrown away to save room
    Image.fromarray(atlas, 'RGBA').save(OUT, quality=86, alpha_quality=100, method=6, exact=True)
    print(f'{OUT}: {OUT.stat().st_size / 1000:.0f} KB')


if __name__ == '__main__':
    main()
