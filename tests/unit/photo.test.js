import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { photoFor, cutOut } from '../../src/ui/photo.js';
import { PHOTOS, webpSize } from '../../src/shared/photofiles.js';
import { CAMPUS_BOUNDS } from '../../src/ui/places.js';
import { foodList, groupBounds } from '../../src/ui/mapdata.js';

const world = { minX: -5632, maxX: 4352, minZ: -5888, maxZ: 5376 };
const box = (x, z, half) => ({ minX: x - half, maxX: x + half, minZ: z - half, maxZ: z + half });

const files = (shown, smooth = false) => photoFor(shown, world, smooth).map(p => p.file);

test('the campus view takes the campus photo and the town view the town photo, a phone the small one', () => {
  for (const smooth of [false, true]) assert.deepEqual(files(CAMPUS_BOUNDS, smooth), ['campus.webp']);
  assert.deepEqual(files(world), ['town.webp']);
  assert.deepEqual(files(world, true), ['town-small.webp']);
  assert.deepEqual(photoFor(CAMPUS_BOUNDS, world, false)[0].bounds, CAMPUS_BOUNDS);
  assert.deepEqual(photoFor(world, world, true)[0].bounds, world);
});

test('an area takes the campus photo when that covers it, else the town photo', () => {
  assert.deepEqual(files(box(0, 0, 300)), ['campus.webp']);
  // a sliver past the edge is nothing: the sharper photo still covers the area best
  assert.deepEqual(files({ minX: -600, maxX: 600, minZ: -769, maxZ: 431 }), ['campus.webp']);
  assert.deepEqual(files(box(-3000, -1000, 300), true), ['town-small.webp']);
  const { areas } = foodList(JSON.parse(readFileSync(new URL('../../public/data/food.json', import.meta.url), 'utf8')));
  const taken = Object.fromEntries(areas.map(a => [a.id, files(groupBounds(a.spots))]));
  assert.deepEqual(taken.campus, ['campus.webp']);
  assert.deepEqual(taken.downtown, ['campus.webp']);
  assert.deepEqual(taken.south, ['town.webp']);
});

test('an area that is mostly on campus takes both, the sharp one on top', () => {
  assert.deepEqual(files(box(900, 0, 300)), ['town.webp', 'campus.webp']);
  assert.deepEqual(files(box(900, 0, 300), true), ['town-small.webp', 'campus.webp']);
  assert.deepEqual(files(box(1100, 0, 300)), ['town.webp']); // mostly outside
});

// The map screen moves a picture of spots on campus inside the campus square: downtown, wider on a phone held upright,
// reaches past it as it comes, and would show a strip of the soft town photo.
test('downtown takes the sharp photo alone on a screen held either way', () => {
  const { areas } = foodList(JSON.parse(readFileSync(new URL('../../public/data/food.json', import.meta.url), 'utf8')));
  const { spots } = areas.find(a => a.id === 'downtown');
  for (const aspect of [1, 4 / 3]) assert.deepEqual(files(groupBounds(spots, aspect, CAMPUS_BOUNDS), true), ['campus.webp']);
});

test('the cut-out of an area is its part of the picture, in the picture\'s pixels', () => {
  const photo = { minX: -1000, maxX: 1000, minZ: -500, maxZ: 1500 };
  assert.deepEqual(cutOut(photo, photo, 2000, 2000), [0, 0, 2000, 2000]);
  assert.deepEqual(cutOut(photo, { minX: 0, maxX: 500, minZ: 0, maxZ: 250 }, 2000, 2000), [1000, 500, 500, 250]);
  assert.deepEqual(cutOut(photo, { minX: -500, maxX: 0, minZ: -500, maxZ: 0 }, 1000, 1000), [250, 0, 250, 250]);
});

test('the shipped pictures have their sizes, within their bytes', () => {
  let total = 0;
  for (const [file, want] of Object.entries(PHOTOS)) {
    const bytes = readFileSync(new URL(`../../public/data/photo/${file}`, import.meta.url));
    assert.deepEqual(webpSize(bytes), [want.width, want.height], file);
    assert.ok(bytes.length <= want.bytes, `${file} is ${bytes.length} bytes`);
    total += bytes.length;
  }
  assert.ok(total < 6 * 1024 * 1024, `${total} bytes together`);
});

test('the pictures keep the shape of the ground they show', () => {
  const shape = b => (b.maxX - b.minX) / (b.maxZ - b.minZ);
  assert.equal(PHOTOS['campus.webp'].width / PHOTOS['campus.webp'].height, shape(CAMPUS_BOUNDS));
  for (const f of ['town.webp', 'town-small.webp']) assert.ok(Math.abs(PHOTOS[f].width / PHOTOS[f].height - shape(world)) < 0.001, f);
});

test('webpSize reads nothing from another file', () => {
  assert.equal(webpSize(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30])), null);
});
