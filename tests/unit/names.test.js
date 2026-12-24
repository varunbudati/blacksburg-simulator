// Which names of the map go into the published tiles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicTags, personal, HOMES } from '../../tools/lib/names.mjs';

const kept = tags => publicTags(tags).name;

test('a home keeps its name only when the map also says it is a public place', () => {
  for (const building of HOMES) assert.equal(kept({ building, name: 'Jane Example', 'addr:housenumber': '1' }), undefined, building);
  for (const tag of ['amenity', 'shop', 'office', 'historic', 'heritage', 'operator', 'club', 'tourism']) {
    assert.equal(kept({ building: 'house', name: 'Example House', [tag]: 'yes' }), 'Example House', tag);
  }
});

test('a name with a personal title is left out of any building the map says nothing public about', () => {
  for (const name of ['Doe, Jane R. MD PhD', 'John Doe DDS', 'Dr. Jane Doe']) {
    assert.ok(personal(name), name);
    assert.equal(kept({ building: 'yes', name }), undefined, name);
  }
  assert.equal(kept({ building: 'house', name: 'J. Doe, M.D. Family Practice', amenity: 'doctors' }), 'J. Doe, M.D. Family Practice');
  for (const name of ['Drone Park Lab', 'Goodwin Hall']) assert.equal(kept({ building: 'university', name }), name, name);
});

test('the other tags stay, and the map itself is not changed', () => {
  const tags = { building: 'detached', name: 'Jane Example', height: '5' };
  assert.deepEqual(publicTags(tags), { building: 'detached', height: '5' });
  assert.equal(tags.name, 'Jane Example');
});
