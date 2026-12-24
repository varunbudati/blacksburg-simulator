# Makes public/materials/ground.webp: the colour of five kinds of ground, one 512 x 512 layer each, stacked top to
# bottom in the order of GROUND in src/realistic/layout.js. Developer only: the file it writes is committed.
#   python tools/materials/ground.py [--src DIR]
# DIR is as for make.py, whose sources are all CC0 1.0 (CREDITS.md names them). The leaf litter is drawn here, over a
# darkened piece of the grass, from a fixed seed.
#
# As in the wall sheet, each layer is divided in linear light by its own mean per channel, times a half: the shader
# multiplies it by the surface's colour and by two. The metres each layer covers are TILES in src/realistic/ground.js.
import argparse
import os
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from make import LUMA, SIZE, evened, resized, to_linear, to_srgb

OUT = Path(__file__).resolve().parent.parent.parent / 'public' / 'materials' / 'ground.webp'
# fallen leaves of early autumn: tan, brown, dull yellow, rust, and a few still olive
LEAVES = [(176, 140, 86), (138, 104, 66), (112, 84, 56), (188, 160, 78), (160, 92, 48), (120, 118, 62)]


def photo(src, name):
    return to_linear(resized(Image.open(src / name / 'color.jpg').convert('RGB')))


def litter(src):
    """Twigs and fallen leaves lying over dark grass and soil, 2 m across. Each is drawn again one picture over
    wherever it crosses an edge, so that the whole repeats without a seam."""
    R = np.random.default_rng(11)
    big = SIZE * 3  # drawn large and brought down, for smooth edges
    under = to_srgb(photo(src, 'Grass004') @ LUMA)
    under = (under - under.mean()) * 0.9 + 0.27
    base = np.clip(under[..., None] * [1.12, 0.98, 0.72], 0, 1)
    image = Image.fromarray((base * 255).astype(np.uint8)).resize((big, big), Image.BICUBIC)
    draw = ImageDraw.Draw(image)
    px = big / 2.0  # pixels in a metre

    def wrapped(points, **kwargs):
        for ox in (-big, 0, big):
            for oy in (-big, 0, big):
                moved = [(x + ox, y + oy) for x, y in points]
                if max(x for x, _ in moved) >= 0 and min(x for x, _ in moved) < big \
                        and max(y for _, y in moved) >= 0 and min(y for _, y in moved) < big:
                    draw.polygon(moved, **kwargs)

    def leaf():
        x, y, turn = R.uniform(0, big), R.uniform(0, big), R.uniform(0, 2 * np.pi)
        length, width = R.uniform(.035, .085) * px, R.uniform(.55, .8)
        colour = np.array(LEAVES[R.integers(len(LEAVES))]) * R.uniform(.7, 1.12)
        along, across = np.array([np.cos(turn), np.sin(turn)]), np.array([-np.sin(turn), np.cos(turn)])
        outline = []
        for k in range(12):
            a = 2 * np.pi * k / 12
            r = R.uniform(.82, 1.12)
            p = np.array([x, y]) + along * np.cos(a) * length / 2 * r + across * np.sin(a) * length / 2 * width * r
            outline.append(tuple(p))
        wrapped([(a + 5, b + 6) for a, b in outline], fill=(46, 36, 24))  # its shadow
        wrapped(outline, fill=tuple(int(v) for v in np.clip(colour, 0, 255)))
        vein = [tuple(np.array([x, y]) + along * s * length / 2 + across * w) for s, w in ((-1, 1), (1, 1), (1, -1), (-1, -1))]
        wrapped(vein, fill=tuple(int(v) for v in np.clip(colour * .72, 0, 255)))

    def twig():
        x, y, turn = R.uniform(0, big), R.uniform(0, big), R.uniform(0, 2 * np.pi)
        along, across = np.array([np.cos(turn), np.sin(turn)]), np.array([-np.sin(turn), np.cos(turn)])
        length, half = R.uniform(.1, .3) * px, R.uniform(.002, .004) * px
        p = np.array([x, y])
        shade = R.uniform(.7, 1.2)
        wrapped([tuple(p + across * half), tuple(p + along * length + across * half * .5),
                 tuple(p + along * length - across * half * .5), tuple(p - across * half)],
                fill=(int(90 * shade), int(70 * shade), int(50 * shade)))

    for _ in range(900):
        leaf()
    for _ in range(70):
        twig()
    for _ in range(500):
        leaf()
    return to_linear(np.asarray(image.resize((SIZE, SIZE), Image.LANCZOS), float) / 255)


def layer(src, name, contrast, even, grey=0.0):
    a = litter(src) if name is None else photo(src, name)
    a = a + grey * ((a @ LUMA)[..., None] - a)  # takes this share of the colour out
    if even:
        a = evened(a)
    a = (np.maximum(a, 1e-5) / a.mean((0, 1))) ** contrast
    a *= 0.5 / a.mean((0, 1))
    clipped = float((a > 1).mean())
    print(f'{name or "litter"}: {clipped:.2%} clipped')
    return (to_srgb(np.minimum(a, 1)) * 255 + 0.5).astype(np.uint8)


# (source folder, or None for the litter; contrast; even out the patches; share of the colour taken out)
LAYERS = [
    ('Grass004', 0.85, True, 0.25),        # the blades' own yellows and greens stay, a little calmer
    (None, 0.75, False, 0.0),
    ('Asphalt031', 1.0, True, 0.6),
    ('Concrete034', 0.65, True, 0.5),
    ('red_brick_floor', 0.85, True, 0.15),
]


def main():
    home = os.environ.get('LOCALAPPDATA') or Path.home() / '.cache'
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--src', type=Path, default=Path(home) / 'blacksburg-simulator' / 'materials')
    src = args.parse_args().src
    sheet = np.concatenate([layer(src, *one) for one in LAYERS])
    Image.fromarray(sheet).save(OUT, quality=80, method=6)
    print(f'{OUT}: {OUT.stat().st_size / 1000:.0f} KB')


if __name__ == '__main__':
    main()
