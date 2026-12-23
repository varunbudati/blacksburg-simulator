import { test } from 'node:test';
import assert from 'node:assert/strict';
import { absoluteUrls } from '../../tools/lib/absolute-urls.mjs';

test('finds addresses from the root of the site, in every kind of quote', () => {
  const bad = [
    '<script src="/assets/a.js">', "<img src='/a.png'>", '<a href="/x">', "<a href='/x'>",
    'a{b:url(/a.png)}', 'a{b:url("/a.png")}', "a{b:url('/a.png')}",
    '<script src="//example.com/a.js">', "<a href='//example.com'>", 'url(//example.com/a.png)',
    'fetch("/data/manifest.json")', "fetch('/data/t/0.bin')", 'fetch(`/data/t/${k}.bin`)',
    'x="/assets/a.js"', "x='/assets/a.js'", 'x=`/assets/a.js`',
  ];
  for (const text of bad) assert.notDeepEqual(absoluteUrls(text), [], text);
});

test('leaves relative and full addresses alone', () => {
  const good = [
    '<script src="./assets/a.js">', "<img src='a.png'>", '<a href="https://example.com/data/">', '<a href="#top">', '<link rel="icon" href="data:,">',
    'a{b:url(./a.png)}', 'a{b:url("a.png")}', "url('data:image/png;base64,AA/B')",
    'fetch(base+"data/manifest.json")', 'fetch(`${base}data/t/${k}.bin`)', 'fetch(`${base}/data/x`)',
    'a.split("/")', '"// a note"', 'x="/database/"',
  ];
  for (const text of good) assert.deepEqual(absoluteUrls(text), [], text);
});
