// lamps.mjs: writes src/shared/lamp-posts.js from tools/lamps.json and the baked data (npm run lamps). Run it again after
// a re-bake, or after a change to the stretches, the street fronts, the signs or the arrivals.
import { writeFileSync } from 'node:fs';
import { stretches, placeLamps, moduleText } from './lib/lamps.mjs';

const lamps = placeLamps(stretches());
writeFileSync(new URL('../src/shared/lamp-posts.js', import.meta.url), moduleText(lamps));
console.log(`${lamps.length} lamps`);
