# Makes public/data/photo/: the aerial photo the map screen shows, from the USDA's NAIP (Virginia 2023, 0.6 m a pixel,
# public domain) as the U.S. Geological Survey serves it. Developer only: the three files it writes are committed, so
# nobody else needs Python. What it downloads is kept in tools/cache/photo/, which git ignores.
#   python tools/photo.py
# tools/photo.json says what is painted over: ground kept plain, and lettering.
import io
import json
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / 'tools' / 'cache' / 'photo'
OUT = ROOT / 'public' / 'data' / 'photo'
SERVICE = 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage'
USER_AGENT = 'campus-map-bake/1.0'
Image.MAX_IMAGE_PIXELS = None

config = json.loads((ROOT / 'world.config.json').read_text(encoding='utf8'))
paint = json.loads((ROOT / 'tools' / 'photo.json').read_text(encoding='utf8'))
# (west, north, east, south) in world metres, x east and z south. The campus square is CAMPUS_BOUNDS of
# src/ui/places.js; the town is the whole walkable rectangle.
T, R = config['tileSize'], config['tileRange']
CAMPUS = (-1024, -768, 1024, 1280)
TOWN = (R['tx0'] * T, R['tz0'] * T, (R['tx1'] + 1) * T, (R['tz1'] + 1) * T)


def fetch(name, box, width, height):
    """One picture of `box` from the service, in the world's own projection (UTM)."""
    path = CACHE / f'{name}.jpg'
    if not path.exists():
        east, north = config['origin']['e'], config['origin']['n']
        zone = 26900 + config['utmZone']  # NAD83, as the photo itself and src/shared/geo.js
        query = urllib.parse.urlencode({
            'bbox': f'{east + box[0]},{north - box[3]},{east + box[2]},{north - box[1]}', 'bboxSR': zone, 'imageSR': zone,
            'size': f'{width},{height}', 'format': 'jpg', 'compressionQuality': 95, 'bandIds': '0,1,2',
            'interpolation': 'RSP_BilinearInterpolation', 'f': 'image'})
        request = urllib.request.Request(f'{SERVICE}?{query}', headers={'User-Agent': USER_AGENT})
        with urllib.request.urlopen(request, timeout=600) as response:
            data = response.read()
        if Image.open(io.BytesIO(data)).size != (width, height):
            raise SystemExit(f'{name}: not the picture asked for')
        CACHE.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    return Image.open(path).convert('RGB')


def source(box, metres, name, cols=1, rows=1):
    """The photo of `box` at `metres` a pixel, asked for in cols x rows pieces (the service gives 4000 px a side)."""
    width, height = round((box[2] - box[0]) / metres), round((box[3] - box[1]) / metres)
    whole = Image.new('RGB', (width, height))
    w, h = width // cols, height // rows
    for i in range(cols):
        for j in range(rows):
            part = (box[0] + i * w * metres, box[1] + j * h * metres,
                    box[0] + (i + 1) * w * metres, box[1] + (j + 1) * h * metres)
            whole.paste(fetch(f'{name}-{i}{j}', part, w, h), (i * w, j * h))
    return whole


def quilt(picture, box, sample, size):
    """`size` pixels of ground like the `sample` box (world metres): pieces of it from anywhere in it, feathered into each
    other, so that no pattern shows."""
    scale = picture.width / (box[2] - box[0])
    src = np.asarray(picture.crop(tuple(round((v - box[i % 2]) * scale) for i, v in enumerate(sample))), np.float32)
    mean = src.mean((0, 1))
    cell = min(src.shape[:2]) // 2 * 2
    step = cell // 4
    side = np.hanning(cell + 2)[1:-1]
    window = np.outer(side, side)[..., None].astype(np.float32)
    w, h = size
    out, power = np.zeros((h + 2 * cell, w + 2 * cell, 3), np.float32), np.zeros((h + 2 * cell, w + 2 * cell, 1), np.float32)
    pick = np.random.default_rng(1)  # the same pieces every run
    for y in range(0, h + cell, step):
        for x in range(0, w + cell, step):
            i, j = pick.integers(0, src.shape[0] - cell + 1), pick.integers(0, src.shape[1] - cell + 1)
            out[y:y + cell, x:x + cell] += (src[i:i + cell, j:j + cell] - mean) * window
            power[y:y + cell, x:x + cell] += window ** 2
    a = mean + out / np.sqrt(np.maximum(power, 1e-6))
    return Image.fromarray(np.clip(a[cell:cell + h, cell:cell + w] + 0.5, 0, 255).astype(np.uint8))


def shape(rings, scale, left, top, box, size, grow=0):
    """A mask of the rings (world metres), `grow` pixels wider all round, on a canvas whose corner is (left, top)."""
    mask = Image.new('L', size, 0)
    draw = ImageDraw.Draw(mask)
    for ring in rings:
        points = [((ring[i] - box[0]) * scale - left, (ring[i + 1] - box[1]) * scale - top) for i in range(0, len(ring), 2)]
        draw.polygon(points, fill=255)
        if grow:
            draw.line(points + points[:1], fill=255, width=int(2 * grow) + 1, joint='curve')
            for x, y in points:
                draw.ellipse((x - grow, y - grow, x + grow, y + grow), fill=255)
    return mask


def paint_over(picture, box, patch):
    """Covers the patch's rings, soft at the edge: with the ground `from` metres away (dx, dz), or with ground made from
    the `grass` sample. What lies in its `keep` rings is left as it is."""
    scale = picture.width / (box[2] - box[0])
    rings = patch['rings']
    grow, soft = patch.get('grow', 0) * scale, patch.get('soft', 1) * scale
    pad = int(grow + 3 * soft) + 2
    xs = [(v - box[0]) * scale for r in rings for v in r[0::2]]
    ys = [(v - box[1]) * scale for r in rings for v in r[1::2]]
    left, top, right, bottom = int(min(xs)) - pad, int(min(ys)) - pad, int(max(xs)) + pad + 1, int(max(ys)) + pad + 1
    size = (right - left, bottom - top)
    mask = shape(rings, scale, left, top, box, size, grow)
    if soft:
        mask = mask.filter(ImageFilter.GaussianBlur(soft))
    if 'keep' in patch:
        mask.paste(0, (0, 0), shape(patch['keep'], scale, left, top, box, size).filter(ImageFilter.GaussianBlur(scale / 2)))
    if 'grass' in patch:
        cover = quilt(picture, box, patch['grass'], size)
    else:
        dx, dz = (round(v * scale) for v in patch['from'])
        cover = picture.crop((left + dx, top + dz, right + dx, bottom + dz))
    picture.paste(Image.composite(cover, picture.crop((left, top, right, bottom)), mask), (left, top))


def painted():
    """The campus and town sources with every patch of tools/photo.json laid on. A patch on the campus square is painted
    there, and the town takes that square from the campus, so that both pictures show the same."""
    campus = source(CAMPUS, 0.64, 'campus')
    town = source(TOWN, 1.6, 'town', 2, 2)
    later = []
    for patch in paint['patches']:
        # "ground": the rings of world.config.json that are ground kept plain
        if 'ground' in patch:
            patch = {**patch, 'rings': [ring for key in patch['ground'] for ring in config[key]]}
        x, z = patch['rings'][0][:2]
        if CAMPUS[0] <= x <= CAMPUS[2] and CAMPUS[1] <= z <= CAMPUS[3]:
            paint_over(campus, CAMPUS, patch)
        else:
            later.append(patch)
    scale = town.width / (TOWN[2] - TOWN[0])
    side = round((CAMPUS[2] - CAMPUS[0]) * scale)
    town.paste(campus.resize((side, side), Image.LANCZOS), (round((CAMPUS[0] - TOWN[0]) * scale), round((CAMPUS[1] - TOWN[1]) * scale)))
    for patch in later:
        paint_over(town, TOWN, patch)
    return campus, town


def evened(picture, black, gain):
    """A little haze taken out: the darkest value goes down to black and the light ones keep their place."""
    a = np.asarray(picture, np.float32)
    a = (a - np.array(black, np.float32)) * np.array(gain, np.float32)
    return Image.fromarray(np.clip(a + 0.5, 0, 255).astype(np.uint8))


def save(picture, name, side, quality):
    scale = side / max(picture.size)
    size = (round(picture.width * scale), round(picture.height * scale))
    small = picture.resize(size, Image.LANCZOS)
    path = OUT / name
    small.save(path, 'WEBP', quality=quality, method=6)
    print(f'{name}: {size[0]} x {size[1]}, {path.stat().st_size / 1024:.0f} KB')


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    campus, town = painted()
    # one black point and gain for all three, so that the campus and the town look alike
    low = np.percentile(np.asarray(town).reshape(-1, 3), 0.5, axis=0)
    black = np.clip(low * paint['haze'], 0, 40)
    gain = 255 / (255 - black)
    print('darkest half per cent', low.round(), 'black', black.round())
    campus, town = evened(campus, black, gain), evened(town, black, gain)
    save(campus, 'campus.webp', 2048, paint['quality']['campus'])
    save(town, 'town.webp', 4096, paint['quality']['town'])
    save(town, 'town-small.webp', 2048, paint['quality']['small'])


if __name__ == '__main__':
    main()
