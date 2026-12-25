// Makes src/realistic/signs-data.js, the names on the shop fronts. --offline uses the cached download only, --refresh
// downloads it again.
import { makeSigns } from './lib/signs.mjs';

const args = process.argv.slice(2);
const { rows, left } = await makeSigns({ offline: args.includes('--offline'), refresh: args.includes('--refresh') });
console.log(`signs: ${rows.length} boards`);
for (const { id, name, why } of left) console.log(`  none for ${name} (${id}): ${why}`);
