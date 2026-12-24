// compare.mjs: every difference between an earlier tile and a new one, a line each, for tools/compare-data.mjs.
import { ringArea } from '../../src/shared/poly.js';

// metres of path by kind, square metres of area by kind (tile data is in decimetres)
function lengths(paths) {
  const out = {};
  for (const { k, pts } of paths) {
    for (let i = 0; i + 3 < pts.length; i += 2) out[k] = (out[k] ?? 0) + Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]) / 10;
  }
  return out;
}
function areas(list) {
  const out = {};
  for (const { k, r } of list) out[k] = (out[k] ?? 0) + r.reduce((s, ring, i) => s + (i ? -1 : 1) * Math.abs(ringArea(ring)), 0) / 100;
  return out;
}
const totals = (a, b, unit) => [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()
  .filter((k) => Math.round(a[k] ?? 0) !== Math.round(b[k] ?? 0))
  .map((k) => `${k} ${Math.round(a[k] ?? 0)} -> ${Math.round(b[k] ?? 0)} ${unit}`);

// The pieces of one id together: a path can be clipped into several.
function byId(list) {
  const out = new Map();
  for (const x of list) out.set(x.id, `${out.get(x.id) ?? ''}${JSON.stringify(x)}`);
  return out;
}
const trees = (t) => {
  const out = [];
  for (let i = 0; i < t.length; i += 4) out.push(t.slice(i, i + 4).join(','));
  return out;
};

export function differences(a, b) {
  const lines = [];
  const list = (name, ids) => { if (ids.length) lines.push(`${name}: ${ids.join(', ')}`); };
  const was = byId(a.b), is = byId(b.b);
  list('buildings added', [...is.keys()].filter((id) => !was.has(id)));
  list('buildings removed', [...was.keys()].filter((id) => !is.has(id)));
  const old = new Map(a.b.map((x) => [x.id, x]));
  const both = b.b.filter((x) => old.has(x.id));
  const fields = new Set(both.flatMap((x) => [...Object.keys(x), ...Object.keys(old.get(x.id))]));
  for (const field of fields) {
    const changed = both.filter((x) => JSON.stringify(old.get(x.id)[field]) !== JSON.stringify(x[field]));
    // a height or a kind is worth reading; an outline or a roof is not
    const show = (x) => (['string', 'number'].includes(typeof x[field]) && field !== 'n' && old.get(x.id)[field] !== undefined
      ? `${x.id} ${old.get(x.id)[field]} -> ${x[field]}` : x.id);
    list(field, changed.map(show));
  }
  for (const [name, key, total, unit] of [['paths', 'p', lengths, 'm'], ['areas', 'a', areas, 'm2']]) {
    list(name, totals(total(a[key]), total(b[key]), unit));
    const before = byId(a[key]), after = byId(b[key]);
    list(`${name} changed`, [...new Set([...before.keys(), ...after.keys()])].filter((id) => before.get(id) !== after.get(id)));
  }
  if (a.t.length !== b.t.length) lines.push(`trees: ${a.t.length / 4} -> ${b.t.length / 4}`);
  const stood = new Set(trees(a.t)), stands = new Set(trees(b.t));
  const gone = [...stood].filter((t) => !stands.has(t)).length, added = [...stands].filter((t) => !stood.has(t)).length;
  if (gone || added) lines.push(`trees moved or changed: ${gone} gone, ${added} new`);
  return lines;
}
