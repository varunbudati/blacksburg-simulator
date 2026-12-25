// How the bake reads the map's answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexElements, scanTrees } from '../../tools/lib/world.mjs';

test('an element listed again without its tags keeps them', () => {
  const tagged = { type: 'way', id: 1, nodes: [2, 3], tags: { building: 'house' } };
  const bare = { type: 'way', id: 1, nodes: [2, 3] };
  const node = { type: 'node', id: 2, lat: 1, lon: 2, tags: { natural: 'tree' } };
  const skel = { type: 'node', id: 2, lat: 1, lon: 2 };
  for (const elements of [[tagged, bare, node, skel], [bare, tagged, skel, node]]) {
    const { nodes, ways, rels } = indexElements(elements, (lat, lon) => [lon, lat]);
    assert.deepEqual(ways.get(1).tags, { building: 'house' });
    assert.deepEqual(nodes.get(2), { p: [2, 1], tags: { natural: 'tree' } });
    assert.equal(rels.length, 0);
  }
});

test('the tree file is read into world metres, with its two flags', () => {
  const file = { tiles: { '1_-2': [105, 2000, 183, 1, 0, 0, 90, 2] } };
  assert.deepEqual(scanTrees(file, 256), [
    { x: 266.5, z: -312, h: 18.3, sure: true, needle: false },
    { x: 256, z: -512, h: 9, sure: false, needle: true },
  ]);
});
