// names.mjs: which names of the map go into the published tiles. No names of residents: the map has people's names on
// some private homes.
export const HOMES = new Set(['house', 'detached', 'semidetached_house', 'residential', 'terrace', 'bungalow']);
const PUBLIC = ['amenity', 'shop', 'office', 'historic', 'heritage', 'operator', 'club', 'tourism'];
const TITLE = /^(Dr|Mr|Mrs|Ms)\b|\b(M\.?D|D\.?D\.?S|D\.?M\.?D|Ph\.?D)\b/;

export const personal = name => TITLE.test(name);

// A building's tags, without the name where it may be a resident's.
export function publicTags(tags) {
  if (!tags.name || PUBLIC.some(k => tags[k]) || !(HOMES.has(tags.building) || personal(tags.name))) return tags;
  const { name, ...rest } = tags;
  return rest;
}
