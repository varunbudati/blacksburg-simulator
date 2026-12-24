// A net made by the bake's own modules from a few ways given in metres, on the ground given.
import { buildNet } from '../../tools/lib/roads/net.mjs';
import { junctions } from '../../tools/lib/roads/junctions.mjs';

// specs: [{ pts: [[x, z], ...], tags }]; points at the same place are the same node
export function tinyInput(specs, { ground = () => 0, buildings = [], areas = [] } = {}) {
  const nodes = new Map(), at = new Map();
  const node = ([x, z]) => {
    const key = `${x},${z}`;
    if (!at.has(key)) { at.set(key, at.size + 1); nodes.set(at.size, { x, z }); }
    return at.get(key);
  };
  const ways = specs.map((s, i) => ({ id: 100 + i, nodes: s.pts.map(node), tags: { highway: 'residential', ...s.tags } }));
  const grid = { at: ground, bounds: { minX: -128, minZ: -128, maxX: 128, maxZ: 128 } };
  return { ways, nodes, tagged: new Map(), restrictions: [], overrides: { v: 1, ways: {} }, buildings, areas, grid };
}

export function tinyNet(specs, more) {
  const input = tinyInput(specs, more);
  const net = buildNet(input);
  return { ...input, net, junctions: junctions(net, input.tagged) };
}
