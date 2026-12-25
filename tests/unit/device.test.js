import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOTE_KEY, createStart, clearNote, firstStyle, isDownload, isSlow, probeDevice, tabsAlive } from '../../src/device.js';

const FAST = { caveat: false, renderer: 'ANGLE (Some maker, Some card Direct3D11)', memory: 8 };
const note = n => ({ trying: [], skip: null, fails: 0, slow: 0, ...n });
const got = (probe, n, stored = {}) => firstStyle(probe, note(n), stored);
const is = (d, style, why = null, quality = null) => assert.deepEqual([d.style, d.why, d.quality], [style, why, quality]);

test('a start that never finished: Classic once, over a stored choice', () => {
  const d = got(FAST, { trying: ['gone'] }, { style: 'realistic' });
  is(d, 'classic', 'failed');
  assert.deepEqual(d.note, note({ fails: 1 }));
  is(firstStyle(FAST, d.note, { style: 'realistic' }), 'realistic');
});

test('a lost context or a shader error last time: Classic once, not counted again', () => {
  for (const skip of ['lost', 'shader']) {
    const d = got(FAST, { skip, fails: 1 });
    is(d, 'classic', 'failed');
    assert.deepEqual(d.note, note({ fails: 1 }));
    is(firstStyle(FAST, d.note, {}), 'realistic');
  }
});

test('two failures keep Classic, over a stored choice, on every visit', () => {
  const d = got(FAST, { trying: ['gone'], fails: 1 }, { style: 'realistic' });
  assert.equal(d.note.fails, 2);
  is(firstStyle(FAST, d.note, { style: 'realistic' }), 'classic', 'failed');
  is(got(FAST, { trying: ['gone'], fails: 2 }), 'classic', 'failed');
  assert.equal(got(FAST, { trying: ['gone'], fails: 2 }).note.fails, 2);
});

test('a stored choice comes before what is known of the machine', () => {
  const weak = { ...FAST, renderer: 'SwiftShader' };
  is(got(weak, {}, { style: 'realistic' }), 'realistic');
  is(got(FAST, {}, { style: 'classic' }), 'classic');
  is(got(FAST, { slow: 2 }, { style: 'realistic' }), 'realistic');
  is(got(FAST, {}, { style: 'nope' }), 'realistic');
});

test('a weak machine gets Classic quietly', () => {
  for (const probe of [
    { ...FAST, caveat: true },
    { ...FAST, renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)' },
    { ...FAST, renderer: 'llvmpipe (LLVM 15.0.7, 256 bits)' },
    { ...FAST, memory: 2 },
    { ...FAST, memory: 0.5 },
  ]) is(got(probe, {}), 'classic', 'weak');
  is(got({ ...FAST, memory: 4 }, {}), 'realistic');
  is(got({ ...FAST, memory: undefined, renderer: '' }, {}), 'realistic'); // Firefox and Safari do not tell
});

test('slow once: Realistic in Smooth when the quality is auto; slow twice: Classic', () => {
  is(got(FAST, { slow: 1 }), 'realistic', 'slow', 'smooth');
  is(got(FAST, { slow: 1 }, { quality: 'auto' }), 'realistic', 'slow', 'smooth');
  is(got(FAST, { slow: 1 }, { quality: 'detailed' }), 'realistic');
  is(got(FAST, { slow: 2 }), 'classic', 'slow');
  is(got(FAST, { slow: 2 }, { quality: 'detailed' }), 'classic', 'slow');
});

test('otherwise Realistic, with nothing to note', () => {
  const d = firstStyle(FAST, null, {});
  is(d, 'realistic');
  assert.deepEqual(d.note, note({}));
});

test('isSlow: a median over 40 ms across 20 s', () => {
  assert.equal(isSlow(Array(400).fill(50)), true);
  assert.equal(isSlow(Array(399).fill(50)), false); // not 20 s yet
  assert.equal(isSlow(Array(1000).fill(40)), false);
  assert.equal(isSlow([...Array(1000).fill(20), ...Array(10).fill(900)]), false); // a few long ones are not the rule
});

test('probeDevice reads the caveat, the name and the memory, and gives the context back', () => {
  const probe = (refuses, name) => {
    let lost = 0;
    const gl = {
      RENDERER: 1,
      getExtension: n => (n === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 2 } : { loseContext: () => lost++ }),
      getParameter: p => (p === 2 ? name : 'WebKit WebGL'),
    };
    const doc = { createElement: () => ({ getContext: (type, a) => (refuses && a?.failIfMajorPerformanceCaveat ? null : gl) }) };
    return [probeDevice(doc, { deviceMemory: 4 }), lost];
  };
  assert.deepEqual(probe(false, 'A card'), [{ caveat: false, renderer: 'A card', memory: 4 }, 1]);
  assert.deepEqual(probe(true, 'SwiftShader'), [{ caveat: true, renderer: 'SwiftShader', memory: 4 }, 1]);
  assert.deepEqual(probeDevice({ createElement: () => ({ getContext: () => null }) }, {}), { caveat: true, renderer: '', memory: undefined });
});

// ---- A visit: the note in storage from the first line of the page to play.

function box(initial) {
  const map = new Map(initial ? [[NOTE_KEY, JSON.stringify(note(initial))]] : []);
  return {
    getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k),
    note: () => (map.has(NOTE_KEY) ? JSON.parse(map.get(NOTE_KEY)) : null),
  };
}
let clock = 0;
const visit = (storage, over = {}) => createStart({ storage: () => storage, probe: FAST, stored: {}, search: '', now: () => clock, tab: 'me', ...over });
const play = (v, ms, seconds, busy = false) => { for (let i = 0; i < seconds * 1000 / ms; i++) v.frame(ms, busy); };

test('a good start leaves no note', () => {
  const s = box(), v = visit(s);
  v.begin();
  assert.deepEqual(s.note().trying, ['me']);
  v.ready();
  assert.deepEqual(s.note().trying, ['me']); // the tab can still die
  v.leaving();
  assert.equal(s.note(), null);
});

test('a start that stops is counted by the next one, a closed tab and a failed download are not', () => {
  for (const [end, fails] of [[() => {}, 1], [v => v.leaving(), 0], [v => v.gaveUp(), 0]]) {
    const s = box(), v = visit(s);
    v.begin();
    end(v);
    const next = visit(s);
    assert.equal(next.style, fails ? 'classic' : 'realistic');
    assert.equal(s.note()?.fails ?? 0, fails);
  }
});

test('the address wins the look, and a start that stopped is still counted', () => {
  const s = box({ trying: ['gone'] }), v = visit(s, { search: '?style=realistic' });
  assert.equal(v.addressed, true);
  assert.equal(v.message('detailed'), null);
  assert.equal(s.note().fails, 1);
  assert.equal(visit(box(), { search: '?style=nope' }).addressed, false);
});

test('a context lost while loading or within 60 s of ready is counted; a later one is not', () => {
  for (const [after, counted] of [[null, true], [59_000, true], [61_000, false]]) {
    clock = 0;
    const s = box(), v = visit(s);
    v.begin();
    if (after !== null) { v.ready(); clock = after; }
    assert.deepEqual(v.crashed('lost'), counted ? { kept: true } : null);
    assert.deepEqual(s.note(), counted ? note({ skip: 'lost', fails: 1 }) : null);
  }
});

test('a shader error is counted at any time, once, and never in Classic', () => {
  clock = 0;
  const s = box(), v = visit(s);
  v.begin();
  v.ready();
  clock = 600_000;
  assert.deepEqual(v.crashed('shader'), { kept: true });
  assert.equal(v.crashed('shader'), null);
  assert.deepEqual(s.note(), note({ skip: 'shader', fails: 1 }));
  const classic = visit(box(), { stored: { style: 'classic' } });
  assert.equal(classic.crashed('shader'), null);
  const gave = visit(box());
  gave.begin();
  gave.gaveUp();
  assert.equal(gave.crashed('lost'), null);
});

test('the page goes to an address that cannot give Realistic again by itself', () => {
  const s = box(), v = visit(s);
  assert.equal(v.safeUrl('http://x/?style=realistic&quality=smooth', true), 'http://x/?quality=smooth');
  assert.equal(v.safeUrl('http://x/?style=realistic', false), 'http://x/?style=classic');
});

test('refused storage: no note, and the failure says it was not kept', () => {
  const refused = { getItem: () => null, setItem: () => { throw new Error('refused'); }, removeItem: () => { throw new Error('refused'); } };
  for (const storage of [() => refused, () => { throw new Error('denied'); }]) {
    const v = createStart({ storage, probe: FAST, stored: {}, search: '' });
    assert.equal(v.style, 'realistic');
    v.begin();
    assert.deepEqual(v.crashed('lost'), { kept: false });
  }
});

test('3 minutes of play in Realistic forget the failures, but not after a crash', () => {
  const s = box({ fails: 1 }), v = visit(s);
  v.begin();
  v.ready();
  play(v, 20, 179);
  v.frame(600_000, false); // a tab that was hidden is not play
  assert.equal(s.note().fails, 1);
  assert.deepEqual(s.note().trying, ['me']);
  play(v, 20, 2);
  assert.equal(s.note(), null);
  v.away();
  v.back();
  assert.equal(s.note(), null); // tried: not marked again
  const t = box(), w = visit(t);
  w.begin();
  w.crashed('lost');
  play(w, 20, 190);
  assert.equal(t.note().fails, 1);
});

test('slow play is noted once a visit, only when the look was not chosen', () => {
  const run = (over, ms, busy, n) => {
    const s = box(n), v = visit(s, over);
    v.begin();
    v.ready();
    play(v, ms, 45, busy);
    return s.note()?.slow ?? 0;
  };
  assert.equal(run({}, 50, false), 1);
  assert.equal(run({}, 50, false, { slow: 1 }), 2);
  assert.equal(run({}, 20, false), 0);
  assert.equal(run({}, 50, true), 0); // tiles were being built
  assert.equal(run({ stored: { style: 'realistic' } }, 50, false), 0);
  assert.equal(run({ search: '?style=realistic' }, 50, false), 0);
});

test('a quality button after a failure keeps Classic, and counts nothing', () => {
  const press = s => { const v = visit(s); assert.equal(v.style, 'classic'); v.stay(); v.leaving(); };
  const once = box({ skip: 'lost', fails: 1 });
  press(once);
  assert.equal(visit(once, { stored: { quality: 'smooth' } }).style, 'classic');
  assert.equal(once.note().fails, 1);
  assert.equal(visit(once).style, 'realistic'); // the visit after that tries it again, as before
  for (const n of [{ fails: 2 }, { slow: 2 }]) {
    const s = box(n);
    press(s);
    assert.equal(visit(s, { stored: { quality: 'smooth' } }).style, 'classic');
  }
  const fine = box(), v = visit(fine);
  v.begin();
  v.stay();
  v.leaving();
  assert.equal(fine.note(), null); // Realistic that works stays Realistic
  assert.doesNotThrow(() => visit(() => { throw new Error('denied'); }).stay());
});

test('a look button clears the note', () => {
  const s = box({ fails: 2, slow: 2 });
  clearNote(() => s);
  assert.equal(s.note(), null);
  assert.equal(visit(s).style, 'realistic');
  assert.doesNotThrow(() => clearNote(() => { throw new Error('denied'); }));
});

test('what a visit says', () => {
  assert.equal(visit(box()).message('detailed'), null);
  assert.equal(visit(box(), { probe: { ...FAST, memory: 2 } }).message('detailed'), null);
  assert.match(visit(box({ fails: 2 })).message('detailed'), /Classic/);
  assert.match(visit(box({ slow: 2 })).message('detailed'), /slow.*Classic/);
  assert.match(visit(box({ slow: 1 })).message('detailed'), /Smooth/);
  assert.equal(visit(box({ slow: 1 })).message('smooth'), null); // already Smooth: nothing changes
  assert.equal(visit(box({ slow: 1 })).message('detailed', 'detailed'), null); // the address asks for Detailed, and gets it
});

test('an exception while Realistic starts is a failed start, which leaving the page does not forget', () => {
  clock = 0;
  const s = box(), v = visit(s);
  v.begin();
  assert.deepEqual(v.crashed('error'), { kept: true });
  v.leaving();
  v.ready();
  assert.deepEqual(s.note(), note({ skip: 'error', fails: 1 }));
  assert.equal(visit(s).style, 'classic');
  const third = visit(s);
  assert.equal(third.style, 'realistic'); // once; the next failure counts to two
  third.begin();
  third.crashed('error');
  assert.equal(visit(s).style, 'classic');
  assert.equal(visit(s).style, 'classic'); // until a button
  const later = visit(box());
  later.begin();
  later.ready();
  assert.equal(later.crashed('error'), null); // the start is over
  const classic = visit(box(), { stored: { style: 'classic' } });
  assert.equal(classic.crashed('error'), null);
});

test('a failed download is no fault of the look', () => {
  assert.equal(isDownload(Object.assign(new Error('walls.webp: HTTP 404'), { download: true })), true);
  assert.equal(isDownload(Object.assign(new Error('The map has been updated.'), { stale: true })), true);
  for (const message of ['Failed to fetch dynamically imported module: x', 'error loading dynamically imported module: x', 'Importing a module script failed.']) {
    assert.equal(isDownload(new TypeError(message)), true, message);
  }
  assert.equal(isDownload(new RangeError('Array buffer allocation failed')), false);
  assert.equal(isDownload(null), false);
});

test('a tab that dies in play is counted; a tab left or hidden is not', () => {
  for (const [end, fails] of [[() => {}, 1], [v => v.leaving(), 0], [v => v.away(), 0], [v => { v.away(); v.back(); }, 1]]) {
    const s = box(), v = visit(s);
    v.begin();
    v.ready();
    play(v, 20, 100);
    end(v);
    assert.equal(visit(s, { tab: 'next' }).style, fails ? 'classic' : 'realistic');
    assert.equal(s.note()?.fails ?? 0, fails);
  }
  const s = box(), v = visit(s, { hidden: true }); // opened in a background tab
  v.begin();
  assert.equal(s.note(), null);
  v.back();
  assert.deepEqual(s.note().trying, ['me']);
});

test('another tab that is still alive is not a crash, and each tab takes away only its own mark', () => {
  const s = box(), a = visit(s, { tab: 'a' });
  a.begin();
  const b = visit(s, { tab: 'b', alive: ['a', 'b'] });
  assert.equal(b.style, 'realistic');
  b.begin();
  assert.deepEqual(s.note().trying, ['a', 'b']);
  b.leaving();
  assert.deepEqual(s.note().trying, ['a']);
  const c = visit(s, { tab: 'c', alive: ['c'] }); // a has died
  assert.equal(c.style, 'classic');
  assert.deepEqual(s.note(), note({ fails: 1 }));
});

test('a context lost in a hidden page, or just after it comes back, is not counted', () => {
  for (const [hidden, after, counted] of [[true, 0, false], [false, 1000, false], [false, 6000, true]]) {
    clock = 100_000;
    const s = box(), v = visit(s);
    v.begin();
    v.ready();
    v.away();
    if (!hidden) { v.back(); clock += after; }
    assert.deepEqual(v.crashed('lost'), counted ? { kept: true } : null);
    v.back();
    assert.deepEqual(s.note(), counted ? note({ skip: 'lost', fails: 1 }) : null);
  }
});

test('a tab holds a lock of its own name and sees the others', async () => {
  const held = [{ name: `${NOTE_KEY}:other` }, { name: 'something else' }];
  const locks = {
    request: (name, hold) => { held.push({ name }); return hold(); },
    query: async () => ({ held }),
  };
  assert.deepEqual(await tabsAlive(locks, 'me'), { tab: 'me', alive: ['other', 'me'] });
  assert.deepEqual(await tabsAlive(undefined, 'me'), { tab: 'me', alive: [] }); // a browser without locks
  assert.deepEqual(await tabsAlive({ request: async () => { throw new Error('denied'); } }, 'me'), { tab: 'me', alive: [] });
});
