import { demStage, terrainStage } from './lib/terrain.mjs';
import { osmStage } from './lib/overpass.mjs';
import { buildModel, worldStage } from './lib/world.mjs';
import { farStage } from './lib/far.mjs';
import { outlinesStage } from './lib/outlines.mjs';

const args = process.argv.slice(2);
const opt = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const flag = (name) => args.includes(`--${name}`);
const stage = opt('stage');
const STAGES = ['dem', 'terrain', 'osm', 'world', 'far', 'outlines', 'all'];
if (!STAGES.includes(stage)) {
  console.error('usage: node tools/bake.mjs --stage=<dem|terrain|osm|world|far|outlines|all> [--offline] [--refresh]');
  process.exit(2);
}
const offline = flag('offline');
const refresh = flag('refresh');
const want = (s) => stage === 'all' || stage === s;

try {
  let tiff;
  if (want('dem') || want('terrain')) tiff = await demStage({ offline, refresh });
  if (want('terrain')) terrainStage(tiff);
  if (want('osm')) await osmStage({ offline, refresh });
  if (want('world')) worldStage();
  if (want('far')) farStage();
  if (stage === 'outlines') outlinesStage(buildModel()); // only the roof tool needs this list
} catch (err) {
  console.error(`bake failed: ${err.message}`);
  process.exit(1);
}
