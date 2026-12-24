// roads.js: the roads of the streamed tiles. A tile with a road record gets one mesh for all that is walked on and, when
// it has a bridge, one for the deck's sides, parapets and piers, which cast shadows. The shapes are built in
// shared/road-mesh.js.
import * as THREE from 'three';
import { decodingRoads, surfacing, railing } from '../shared/road.js';
import { roadArrays } from '../shared/road-mesh.js';
import { tileOrigin, TILE_SIZE } from '../shared/tilegrid.js';

// The outer rings of the tile's water, flat in world metres: the walls along them move under a deck that crosses them.
function waterRings(json, tx, tz) {
  const [ox, oz] = tileOrigin(tx, tz);
  return (json.a ?? []).filter((a) => a.k === 'water' && a.r?.[0]).map((a) => a.r[0].map((v, i) => (i % 2 ? oz : ox) + v / 10));
}

// Tiles further than this from the camera's, in either direction, draw only the far part of their ground.
const NEAR_TILES = 1;

// Every ground mesh's, before each picture: it keeps to the triangles that show from where the camera is. The camera
// is by the player, whose tile the trees and the far land go by too.
function farOrNear(renderer, scene, camera) {
  const at = camera.matrixWorld.elements, { tx, tz, far } = this.userData;
  const near = Math.abs(Math.floor(at[12] / TILE_SIZE) - tx) <= NEAR_TILES && Math.abs(Math.floor(at[14] / TILE_SIZE) - tz) <= NEAR_TILES;
  this.geometry.drawRange.count = near ? Infinity : far;
}

function meshOf(arrays, material, name) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(arrays.position, 3));
  g.setAttribute('paint', new THREE.BufferAttribute(arrays.paint, 4));
  g.setAttribute('info', new THREE.BufferAttribute(arrays.info, 4));
  g.setIndex(new THREE.BufferAttribute(arrays.index, 1));
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material);
  mesh.name = name;
  mesh.matrixAutoUpdate = false; // never moves: it is built in world coordinates
  return mesh;
}

// The streamer's layer. heightAt is the ground the piers stand on. `material` is shared by every tile and never disposed.
// `dirty` is called when a mesh that casts a shadow leaves.
export function roadsLayer({ heightAt, material, dirty = () => {} }) {
  return {
    name: 'roads',
    // A record that cannot be read costs the tile its roads and nothing else: see the streamer.
    forsake: (json) => !!json?.r && delete json.r,
    // before anything of the tile is built, so that nobody walks under a road before it is drawn and doors can stand on
    // it. It yields, as a big tile's roads take longer than a frame has.
    *preparing(tileData) {
      const { json, tx, tz } = tileData;
      if (!json?.r) return;
      tileData.roads = yield* decodingRoads(json.r, tx, tz);
      tileData.roadSurface = yield* surfacing(tileData.roads);
      yield;
      tileData.ranged = yield* railing(tileData.roads, waterRings(json, tx, tz));
    },
    *pieces(tileData) {
      const group = new THREE.Group();
      if (!tileData.roads) return group;
      const { ground, deck } = yield* roadArrays(tileData.roads, heightAt);
      if (ground.index.length) {
        const mesh = meshOf(ground, material, 'ground');
        Object.assign(mesh.userData, { tx: tileData.tx, tz: tileData.tz, far: ground.far });
        mesh.onBeforeRender = farOrNear;
        group.add(mesh);
      }
      if (deck) {
        const mesh = meshOf(deck, material, 'deck');
        mesh.userData.cast = true;
        group.add(mesh);
      }
      return group;
    },
    dispose(group) {
      for (const mesh of group.children) mesh.geometry.dispose();
      if (group.children.some((mesh) => mesh.userData.cast)) dirty();
    },
  };
}
