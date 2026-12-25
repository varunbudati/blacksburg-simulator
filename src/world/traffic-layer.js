// traffic-layer.js: a layer of the streamer that draws nothing: it keeps the tiles that are there, and tells the traffic
// of each that comes or goes, for its roads, lights and signs. The traffic may start to listen after tiles are built.
import * as THREE from 'three';

export function trafficLayer() {
  const tiles = new Map(); // key -> what the streamer built the tile from
  let to = null;
  const gone = (key) => { if (tiles.delete(key)) to?.drop(key); };
  return {
    name: 'traffic',
    // add(data) for every tile there now and every one that comes, which gives the work to be done for it in pieces;
    // drop(key) for one that goes
    watch(add, drop) {
      to = { add, drop };
      for (const data of tiles.values()) for (const _ of add(data)) ;
    },
    *pieces(data) {
      const group = new THREE.Group();
      if (!data.roads) return group;
      group.userData.key = data.key;
      tiles.set(data.key, data);
      let done = false;
      try {
        if (to) yield* to.add(data);
        done = true;
      } finally {
        if (!done) gone(data.key); // the tile was let go half way
      }
      return group;
    },
    dispose(group) { gone(group.userData.key); },
  };
}
