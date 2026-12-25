// Makes public/data/food.json, the places to eat and the shops the map screen lists. --offline uses the cached download only, --refresh
// downloads it again.
import { makeFood, AREAS } from './lib/food.mjs';

const args = process.argv.slice(2);
const { data, rows, shopRows, gone, missing, fronts } = await makeFood({ offline: args.includes('--offline'), refresh: args.includes('--refresh') });
const counts = (list, key, values) => values.map((v) => `${v} ${list.filter((r) => key(r) === v).length}`).join(', ');
console.log(`food: ${data.spots.length} places to eat, ${data.shops.length} shops and theaters, map of ${data.date}; ${fronts} fronts`);
for (const [what, list] of [['food', rows], ['shops', shopRows]]) {
  console.log(`  ${what}, areas: ${counts(list, (r) => r.area, AREAS)}`);
  console.log(`  ${what}, arrivals: ${counts(list, (r) => r.arrival.how, ['sign', 'door', 'wall', 'point', 'round'])}`);
}
console.log(`  left out by the overrides: ${gone.map((c) => `${c.name} (${c.id})`).join(', ') || 'none'}`);
for (const c of missing) console.log(`  override not used: ${c.name} (${c.id}) is not in the download, or is left out already`);
