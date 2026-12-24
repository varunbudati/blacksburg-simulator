import { test } from 'node:test';
import assert from 'node:assert/strict';
import { junctions } from '../../tools/lib/roads/junctions.mjs';
import { markings } from '../../tools/lib/roads/markings.mjs';
import { CONTROL, FLAG, MARK } from '../../src/shared/road.js';
import { netOfMap } from './cut-net.js';

const paint = ({ net, tagged }) => {
  markings(net, junctions(net, tagged), tagged);
  return net.edges;
};
const LINES = FLAG.CENTRE | FLAG.DASHES | FLAG.EDGES;

// one street from west to east, a node at x = 0
const street = (tags, node) => netOfMap({ 1: [-60, 0], 2: [0, 0], 3: [60, 0] }, [{ path: [1, 2, 3], highway: 'tertiary', ...tags }], node ? { 2: node } : {});

// a side street from the south meets an east-west road at x = 0
const teeMap = (tagged = {}, side = {}, main = 'secondary') => netOfMap(
  { 1: [-60, 0], 2: [0, 0], 3: [60, 0], 4: [0, 60], 5: [0, 12], 6: [0, 20] },
  [{ path: [1, 2, 3], highway: main }, { path: [4, 6, 5, 2], highway: 'residential', ...side }],
  tagged,
);
const sideOf = (edges) => edges.find((e) => e.way === 2);
const marks = (e, kind) => e.marks.filter((m) => m[1] === kind);

test('lines go by class and by what the map says', () => {
  const flags = (tags) => paint(street(tags))[0].flags & LINES;
  assert.equal(flags({ highway: 'residential' }), 0);
  assert.equal(flags({ highway: 'residential', lane_markings: 'yes' }), FLAG.CENTRE);
  assert.equal(flags({}), FLAG.CENTRE);
  assert.equal(flags({ lane_markings: 'no' }), 0);
  assert.equal(flags({ highway: 'secondary', lanes: '4' }), FLAG.CENTRE | FLAG.DASHES | FLAG.EDGES);
  assert.equal(flags({ oneway: 'yes' }), 0, 'a one-lane street has no centre line');
  assert.equal(flags({ highway: 'primary', oneway: 'yes', lanes: '2' }), FLAG.DASHES | FLAG.EDGES);
});

test('a crosswalk sits at its node with no lines beside it', () => {
  const [e] = paint(street({}, { highway: 'crossing', 'crossing:markings': 'zebra' }));
  assert.equal(e.marks.length, 1);
  const [[s, kind, side]] = e.marks;
  assert.deepEqual([kind, side], [MARK.LADDER, 0]);
  assert.ok(Math.abs(s - 60) < 0.05);
  assert.ok(Math.abs(e.gaps[0][0] - (s - 2.6)) < 1e-9 && Math.abs(e.gaps[0][1] - (s + 2.6)) < 1e-9);
});

test('the kind of a crosswalk follows the tags', () => {
  const kind = (tags, brick) => {
    const map = street({}, { highway: 'crossing', ...tags });
    if (brick) map.net.brickCrossings.add(2);
    return paint(map)[0].marks[0]?.[1];
  };
  assert.equal(kind({ 'crossing:markings': 'ladder' }), MARK.LADDER);
  assert.equal(kind({ crossing: 'zebra' }), MARK.LADDER);
  assert.equal(kind({ 'crossing:markings': 'lines' }), MARK.LINES);
  assert.equal(kind({ crossing: 'traffic_signals' }), MARK.LINES);
  assert.equal(kind({ crossing: 'marked' }, true), MARK.BRICK);
});

test('no paint at an unmarked crossing', () => {
  for (const tags of [{ crossing: 'unmarked' }, { 'crossing:markings': 'no' }, { crossing: 'marked', 'crossing:markings': 'no' }, {}]) {
    const [e] = paint(street({}, { highway: 'crossing', ...tags }));
    assert.deepEqual([e.marks, e.gaps], [[], []]);
  }
});

test('a crosswalk inside a junction is pushed out of it', () => {
  const map = netOfMap({ 1: [-60, 0], 2: [0, 0], 3: [60, 0], 4: [0, 60], 5: [0, 4] }, [
    { path: [1, 2, 3], highway: 'secondary' }, { path: [4, 5, 2], highway: 'residential' },
  ], { 5: { highway: 'crossing', crossing: 'zebra' } });
  const side = sideOf(paint(map)), end = side.line.s[side.line.n - 1];
  assert.ok(Math.abs(side.marks[0][0] - (end - side.trim[1] - 1.7)) < 1e-9);
});

test('no stop bar without a mapped control', () => {
  for (const e of paint(teeMap({ 5: { highway: 'crossing', crossing: 'zebra' } }))) assert.equal(marks(e, MARK.STOP).length + marks(e, MARK.GIVE).length, 0);
});

test('a mapped stop puts a bar across the approach half', () => {
  const edges = paint(teeMap({ 6: { highway: 'stop' } }));
  const side = sideOf(edges), end = side.line.s[side.line.n - 1];
  const [[s, , half]] = marks(side, MARK.STOP);
  assert.equal(half, 1, 'the side road runs towards the junction');
  assert.ok(Math.abs(s - (end - side.trim[1] - 1.4)) < 1e-9);
  assert.equal(edges.flatMap((e) => marks(e, MARK.STOP)).length, 1, 'the through road is not stopped');
});

test('a stop bar stands before the crosswalk', () => {
  const side = sideOf(paint(teeMap({ 6: { highway: 'stop' }, 5: { highway: 'crossing', crossing: 'zebra' } })));
  const [walk] = marks(side, MARK.LADDER), [bar] = marks(side, MARK.STOP);
  assert.ok(Math.abs(walk[0] - bar[0] - 2.9) < 1e-9);
});

test('a give way bar only where mapped', () => {
  const side = sideOf(paint(teeMap({ 6: { highway: 'give_way' } })));
  assert.equal(marks(side, MARK.GIVE).length, 1);
});

test('signals stop every arm, each on the half that comes to them', () => {
  const map = netOfMap({ 1: [-60, 0], 2: [0, 0], 3: [60, 0], 4: [0, -60], 5: [0, 60] }, [
    { path: [1, 2, 3], highway: 'secondary' }, { path: [4, 2, 5], highway: 'secondary' },
  ], { 2: { highway: 'traffic_signals' } });
  assert.equal(map.net.nodes.get(2).control, CONTROL.SIGNAL);
  for (const e of paint(map)) assert.equal(marks(e, MARK.STOP)[0][2], e.b === 2 ? 1 : -1);
});

test('arrows come from turn:lanes, 8 m before the bar', () => {
  const side = sideOf(paint(teeMap({ 6: { highway: 'stop' } }, { 'turn:lanes:forward': 'left;right' })));
  const [bar] = marks(side, MARK.STOP), [arrow] = marks(side, MARK.ARROW);
  assert.ok(Math.abs(bar[0] - arrow[0] - 8) < 1e-9);
  assert.deepEqual(arrow.slice(2), [1, 5]);
  assert.equal(marks(sideOf(paint(teeMap())), MARK.ARROW).length, 0);
});
