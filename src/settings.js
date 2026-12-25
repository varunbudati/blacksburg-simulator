// settings.js: which version a person runs. Pure: no DOM, no three.js.
//
// readChoice(search, stored, styleIds) -> { style, quality }
//   search     the URL query string, such as '?style=classic&quality=smooth'
//   stored     a plain object the caller read from localStorage
//   styleIds   the ids of the available styles
//   first      the look when neither names one (device.js chooses it for this machine)
// A valid URL value wins, then a valid stored value, then `first` and 'auto'.

export const QUALITIES = ['auto', 'smooth', 'detailed'];

export function readChoice(search, stored, styleIds, first = styleIds[0]) {
  const params = new URLSearchParams(search || '');
  const saved = stored || {};
  const pick = (name, valid, fallback) => {
    const fromUrl = params.get(name);
    if (valid.includes(fromUrl)) return fromUrl;
    if (valid.includes(saved[name])) return saved[name];
    return fallback;
  };
  return {
    style: pick('style', styleIds, first),
    quality: pick('quality', QUALITIES, 'auto'),
  };
}
