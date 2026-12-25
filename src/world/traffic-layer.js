// traffic-layer.js: a layer of the streamer that draws nothing: it keeps the road pieces of the tiles that are there, and
// tells the traffic of each that comes or goes. The traffic may start to listen after tiles are built.
import * as THREE from 'three';

export function trafficLayer() {
  const tiles = new Map(); // key -> the tile's decoded roads
  let to = null;
  return {
    name: 'traffic',
    // add(key, roads) for every tile there now and every one that comes; drop(key) for one that goes
    watch(add, drop) {
      to = { add, drop };
      for (const [key, roads] of tiles) add(key, roads);
    },
    build({ key, roads }) {
      const group = new THREE.Group();
      if (!roads) return group;
      group.userData.key = key;
      tiles.set(key, roads);
      to?.add(key, roads);
      return group;
    },
    dispose(group) {
      const { key } = group.userData;
      if (tiles.delete(key)) to?.drop(key);
    },
  };
}
