// Addresses that start at the root of the host, which miss the site when it is served from a sub-path.
const PATTERNS = [
  /\b(?:src|href)\s*=\s*["']\//g,   // also //host, which leaves the sub-path behind too
  /url\(\s*["']?\//g,
  /["'`]\/(?:data|assets)\//g,      // our own files, asked for from a script
];

// What in `text` is such an address, each kind of match once.
export function absoluteUrls(text) {
  return [...new Set(PATTERNS.flatMap(p => text.match(p) || []))];
}
