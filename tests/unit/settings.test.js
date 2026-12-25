import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readChoice } from '../../src/settings.js';

const ids = ['classic'];

test('settings', () => {
  assert.deepEqual(readChoice('?style=classic&quality=smooth', {}, ids), { style: 'classic', quality: 'smooth' });
  assert.equal(readChoice('?style=nope', {}, ids).style, 'classic');
  assert.equal(readChoice('?quality=fast', {}, ids).quality, 'auto');
  assert.equal(readChoice('', { quality: 'detailed' }, ids).quality, 'detailed');
  assert.equal(readChoice('?quality=smooth', { quality: 'detailed' }, ids).quality, 'smooth');
});

test('the caller may name the first look', () => {
  const both = ['classic', 'realistic'];
  assert.equal(readChoice('', {}, both, 'realistic').style, 'realistic');
  assert.equal(readChoice('?style=classic', {}, both, 'realistic').style, 'classic');
  assert.equal(readChoice('', { style: 'classic' }, both, 'realistic').style, 'classic');
});
