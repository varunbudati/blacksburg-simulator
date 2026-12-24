// Classic is frozen: on the same ground both landmarks must give the same vertices, attributes and triangles as they did
// before the Realistic look dressed them. Each hash covers one of those, so a failure names what moved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { built } from './landmark-ground.js';

const EXPECTED = {
  burruss: {
    position: '98b16164112825420ea9edf5d3b54b26d1a8a1aa',
    normal: '4fc9976ade61b10cf48f0cfc61bebe95f258f598',
    color: '54710c5044f0581fb18fc831be862f37e0f1d98b',
    index: 'fc41d6f51c3eedfa379d1b18060849b521b50779',
  },
  memorial: {
    position: '483f4f7830a45ac9dbd36ba453d3926747610904',
    normal: 'f155487a9c71acdd26a3caab6d210e03f327ef5e',
    color: '863123014958779c4820ad661b8707aff5b96967',
    index: 'd06591a20a6c707fa44f0cb9d66926736c6c4daa',
  },
};

const hash = array => createHash('sha1').update(Buffer.from(Int32Array.from(array, v => Math.round(v * 1e4)).buffer)).digest('hex');

for (const name of Object.keys(EXPECTED)) {
  test(`Classic draws ${name} as before`, () => {
    const g = built(name);
    assert.deepEqual(Object.keys(g.attributes), ['position', 'normal', 'color']);
    const got = { position: hash(g.attributes.position.array), normal: hash(g.attributes.normal.array), color: hash(g.attributes.color.array), index: hash(g.index.array) };
    assert.deepEqual(got, EXPECTED[name]);
  });
}
