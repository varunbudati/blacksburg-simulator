# Makes public/materials/walls.webp: the colour of ten building materials, one 512 x 512 layer each, stacked top to
# bottom in the order of LAYER in src/realistic/rules.js. Developer only: the file it writes is committed, so nobody else
# needs Python or the source pictures.
#   python tools/materials/make.py [--src DIR]
# DIR holds one folder per source, each with color.jpg and, for some, ao.jpg (1K JPG from ambientcg.com and
# polyhaven.com, all CC0 1.0; CREDITS.md names them). The stone is drawn by hokie.py and needs no file.
#
# Each layer is divided in linear light by its own mean per channel, times a half, and stored as sRGB. The shader
# multiplies it by the vertex colour and by two, so the vertex colour is the material's average colour.
import argparse
import os
from pathlib import Path

import numpy as np
from PIL import Image

import hokie

SIZE = 512
OUT = Path(__file__).resolve().parent.parent.parent / 'public' / 'materials' / 'walls.webp'
# (source folder, or None for the stone; take the colour out; contrast; even out the patches). The sizes in metres are
# TILES in src/realistic/material.js. Contrast under 1 calms what a painted or roofed surface would not show so strongly.
# Evening out removes patches of light and dark wider than a few stones, which a long wall or roof would show again and
# again.
LAYERS = [
    (None, False, 0.62, False),                   # calmer: stark dark stones look speckled and show the repeat
    ('Bricks085', False, 0.85, False),
    ('red_brick_03', False, 0.9, False),
    ('WoodSiding009', True, 0.5, False),          # painted boards: the yellow grain of the bare wood must not show
    ('PaintedPlaster017', False, 0.6, True),      # its hair cracks would repeat every two metres
    ('Concrete034', False, 0.9, True),
    ('box_profile_metal_sheet', True, 0.8, False),
    ('RoofingTiles003', True, 0.65, True),
    ('grey_roof_tiles_02', False, 0.85, True),
    ('Gravel022', True, 0.65, True),
]
LUMA = np.array([0.2126, 0.7152, 0.0722])


def to_linear(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def to_srgb(a):
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)


def resized(image):
    """To SIZE x SIZE, filtering across the edges as if the picture repeated, so that it still tiles."""
    pad = 16
    a = np.asarray(image)
    a = np.pad(a, ((pad, pad), (pad, pad)) + ((0, 0),) * (a.ndim - 2), mode='wrap')
    box = (pad, pad, pad + image.width, pad + image.height)
    return np.asarray(Image.fromarray(a).resize((SIZE, SIZE), Image.LANCZOS, box=box), float) / 255


def evened(a):
    """a (linear light) with its brightness divided by its own blur, which wraps round like the picture does."""
    f = np.fft.fftfreq(SIZE)
    g = np.exp(-2 * (np.pi * SIZE / 16) ** 2 * (f[None, :] ** 2 + f[:, None] ** 2))
    lum = a @ LUMA
    blur = np.real(np.fft.ifft2(np.fft.fft2(lum) * g))
    return a * (lum.mean() / np.maximum(blur, 1e-5))[..., None]


def layer(src, name, grey, contrast, even):
    if name is None:
        col, ao = hokie.stone()
        colour, ao = Image.fromarray(col), Image.fromarray((ao * 255).astype(np.uint8))
    else:
        colour = Image.open(src / name / 'color.jpg').convert('RGB')
        path = src / name / 'ao.jpg'
        ao = Image.open(path).convert('L') if path.exists() else None
    a = to_linear(resized(colour))
    if ao is not None:
        a *= 1 - 0.5 * (1 - resized(ao))[..., None]
    if grey:
        a = np.repeat((a @ LUMA)[..., None], 3, axis=2)
    if even:
        a = evened(a)
    a = (np.maximum(a, 1e-5) / a.mean((0, 1))) ** contrast
    a *= 0.5 / a.mean((0, 1))
    clipped = float((a > 1).mean())
    print(f'{name or "stone"}: {clipped:.2%} clipped, mean {np.minimum(a, 1).mean((0, 1)).round(3)}')
    return (to_srgb(np.minimum(a, 1)) * 255 + 0.5).astype(np.uint8)


def main():
    home = os.environ.get('LOCALAPPDATA') or Path.home() / '.cache'
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--src', type=Path, default=Path(home) / 'blacksburg-simulator' / 'materials')
    src = args.parse_args().src
    sheet = np.concatenate([layer(src, *one) for one in LAYERS])
    OUT.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(sheet).save(OUT, quality=80, method=6)
    print(f'{OUT}: {OUT.stat().st_size / 1000:.0f} KB')


if __name__ == '__main__':
    main()
