import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../../src', import.meta.url));
const styles = join(src, 'styles');

// "#" and exactly 3, 6 or 8 hex digits with no letter or digit after, so shader lines like #define don't match.
const hash = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![0-9a-zA-Z])/;
const hex = /0x[0-9a-fA-F]{6}(?![0-9a-zA-Z])/;

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (p !== styles) yield* files(p); }
    else if (name.endsWith('.js')) yield p;
  }
}

test('colours stay in styles', () => {
  const found = [...files(src)].map(p => ({ p, text: readFileSync(p, 'utf8') }));
  assert.ok(found.length > 5, 'scanned the source files');
  for (const { p, text } of found) {
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      assert.ok(!hash.test(line) && !hex.test(line), `colour literal in ${relative(src, p).split(sep).join('/')}:${i + 1}: ${line.trim()}`);
    });
  }
});
