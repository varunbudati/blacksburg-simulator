// burruss-hall.js: Burruss Hall. Until the hand-built model is here, the generated building stands in.
import { buildTileBuildings } from '../world/buildings.js';

export default {
  id: 'burruss-hall',
  name: 'Burruss Hall',
  osmIds: ['r1074686'],
  build: ({ records }) => buildTileBuildings({ records, json: null }, new Set()),
};
