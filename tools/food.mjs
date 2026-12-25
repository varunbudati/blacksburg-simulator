// Makes public/data/food.json, the food places the map screen lists. --offline uses the cached download only, --refresh
// downloads it again.
import { makeFood, AREAS } from './lib/food.mjs';

const args = process.argv.slice(2);
const { data, rows, gone, missing, fronts } = await makeFood({ offline: args.includes('--offline'), refresh: args.includes('--refresh') });
const counts = (key, values) => values.map((v) => `${v} ${rows.filter((r) => key(r) === v).length}`).join(', ');
console.log(`food: ${data.spots.length} places, map of ${data.date}; ${fronts} fronts`);
console.log(`  areas: ${counts((r) => r.area, AREAS)}`);
console.log(`  arrivals: ${counts((r) => r.arrival.how, ['door', 'wall', 'point', 'round'])}`);
console.log(`  closed and left out: ${gone.map((c) => `${c.name} (${c.id})`).join(', ') || 'none'}`);
for (const c of missing) console.log(`  closed list: ${c.name} (${c.id}) is no longer in the download`);
