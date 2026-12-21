// index.js: the list of styles. A style is a module whose default export is { id, name, palette, light, fog, facade }.
import classic from './classic.js';

export const STYLES = [classic];

// The style with this id; an unknown id gives the first style.
export function getStyle(id) {
  return STYLES.find(s => s.id === id) || STYLES[0];
}
