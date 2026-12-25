import { demStage, farDemStage, terrainStage } from './lib/terrain.mjs';
import { osmStage } from './lib/overpass.mjs';
import { buildModel, roadsStage, trafficStage, worldStage } from './lib/world.mjs';
import { farStage } from './lib/far.mjs';
import { outlinesStage } from './lib/outlines.mjs';
import { townStage } from './lib/town.mjs';
import { walksStage } from './lib/walk.mjs';

const args = process.argv.slice(2);
const opt = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const flag = (name) => args.includes(`--${name}`);
const stage = opt('stage');
const STAGES = ['dem', 'terrain', 'osm', 'town', 'roads', 'world', 'walks', 'traffic', 'far', 'outlines', 'all'];
if (!STAGES.includes(stage)) {
  console.error('usage: node tools/bake.mjs --stage=<dem|terrain|osm|town|roads|world|walks|traffic|far|outlines|all> [--offline] [--refresh]');
  process.exit(2);
}
const offline = flag('offline');
const refresh = flag('refresh');
const want = (s) => stage === 'all' || stage === s;

try {
  let tiff, wide;
  if (want('dem') || want('terrain')) {
    tiff = await demStage({ offline, refresh });
    wide = await farDemStage({ offline, refresh });
  }
  if (want('terrain')) terrainStage(tiff, wide);
  if (want('osm')) await osmStage({ offline, refresh });
  // not part of `all`: its list is kept in the repository, like the roofs
  if (stage === 'town') await townStage({ offline, refresh });
  if (stage === 'roads') roadsStage(); // a report to read: nothing is written
  if (stage === 'traffic') trafficStage(); // from the raw map; the world stage writes the same file
  if (want('world')) worldStage();
  if (want('world') || stage === 'walks') walksStage(); // from the raw map and the tiles as they are on disk
  if (want('far')) farStage();
  if (stage === 'outlines') outlinesStage(buildModel()); // only the roof tool needs this list
} catch (err) {
  console.error(`bake failed: ${err.message}`);
  process.exit(1);
}
