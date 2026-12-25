// Classic is frozen: on the same ground each landmark must give the same vertices, attributes and triangles as before
// (Burruss Hall and the War Memorial: as before the Realistic look dressed them). Each hash covers one of those, so a
// failure names what moved.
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
  lane: {
    position: '898a6110523fbd571be9c74a98592b9225cc0f06',
    normal: 'df5d1dcbe2ccabf84416a1112768708f647f5925',
    color: '3f6b6a1bda95c4c0381050902c57c73269b4b488',
    index: '56b81148c8b1891fcd1df826e474cfc4420be010',
  },
  torgersen: {
    position: '71590d6ca89b21afe98c72095c36d5c5c2235915',
    normal: '0835fabd02f645274a7a3800f24b4afc2c5cacfe',
    color: '8eafb20361d503bc405639b7b05e085b39e9fa2c',
    index: 'f9d9c3e4d6530c6ef0d817577ea23969b858ea2c',
  },
  newman: {
    position: 'eb6f277cd15c4fcd642b84acf42469caf854e352',
    normal: 'a111f8ea0ab68424713e7683b824bf37e310234e',
    color: '1a73ba1eb428f25571ee5d7e3c39f3accfbe66ed',
    index: 'a82e182b9082ca0cd7cf67ae5bd6283db41a030f',
  },
  squires: {
    position: '7c96584c4d4502ba99004dca5a23cb775e253f5b',
    normal: '01e72cc5ded8aa69a8be0356539567cd8962951b',
    color: '8087fa8a3740007c72fb84d777b04f711692f027',
    index: 'aba69f9cfd2f2ca7d3c51ce2c99d6b3a19fc1187',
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
