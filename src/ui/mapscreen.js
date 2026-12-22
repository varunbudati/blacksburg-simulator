// mapscreen.js: the whole map, north up, with a pin and a button for each place. It is a dialog: focus moves into it
// and stays there until it closes. All styling is in index.html.
import { fitTransform, worldToMap, clearSpot, drawArrow } from './mapdata.js';
import { wireTap } from './hud.js';

const $ = id => document.getElementById(id);
const ARROW = 9;   // CSS pixels from the arrow's centre to its tip
const ME = 28;     // the side of the arrow's own canvas, which lies over the pins (index.html gives it the same)
const GAP = 19;    // the arrow's centre stays this far from every pin's, so both can be read (a pin is 22 px across)

// `bounds` is the world area shown. `whereAmI()` gives { x, z, yaw }. `choose(place, byMouse)` is called for a pin or a
// button, and `onChange(open, byMouse)` after the screen opens or closes.
export function createMapScreen({ places, projector, bounds, palette, whereAmI, choose, onChange }) {
  const root = $('map'), body = $('map-body'), canvas = $('map-canvas'), meCanvas = $('map-me'), closeButton = $('map-close');
  let picture = null, ctx = null, meCtx = null; // the contexts are made at the first opening: no canvas work before that
  const width = bounds.maxX - bounds.minX, depth = bounds.maxZ - bounds.minZ;
  canvas.style.aspectRatio = `${width} / ${depth}`;

  const percent = fitTransform(bounds, 100, (100 * depth) / width, 0);
  places.forEach((place, i) => {
    const [px, py] = worldToMap(percent, ...projector.toWorld(place.lat, place.lon));
    const pin = document.createElement('button');
    pin.type = 'button';
    pin.tabIndex = -1; // the list does the same for a keyboard
    pin.dataset.place = place.id;
    pin.textContent = i + 1;
    pin.title = place.name;
    pin.setAttribute('aria-label', place.name);
    pin.style.left = `${px}%`;
    pin.style.top = `${(py * width) / depth}%`;
    wireTap(pin, byMouse => choose(place, byMouse));
    $('map-pins').append(pin);

    const item = document.createElement('li'), button = document.createElement('button'), number = document.createElement('span');
    button.type = 'button';
    number.textContent = i + 1;
    button.append(number, place.name);
    wireTap(button, byMouse => choose(place, byMouse));
    item.append(button);
    $('map-places').append(item);
  });

  const isOpen = () => !root.hidden;

  function draw() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.clientWidth * dpr);
    canvas.height = Math.round(canvas.clientHeight * dpr);
    ctx ||= canvas.getContext('2d');
    const t = fitTransform(bounds, canvas.width, canvas.height, 0);
    ctx.fillStyle = palette.grass;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (picture) ctx.drawImage(picture, t.ox + bounds.minX * t.scale, t.oy + bounds.minZ * t.scale, width * t.scale, depth * t.scale);
    const me = whereAmI();
    const css = fitTransform(bounds, canvas.clientWidth, canvas.clientHeight, 0); // the pins' own pixels
    const pins = places.map(p => worldToMap(css, ...projector.toWorld(p.lat, p.lon)));
    const [px, py] = clearSpot(...worldToMap(css, me.x, me.z), pins, GAP);
    meCanvas.style.left = `${px}px`;
    meCanvas.style.top = `${py}px`;
    meCanvas.width = meCanvas.height = Math.round(ME * dpr);
    meCtx ||= meCanvas.getContext('2d');
    drawArrow(meCtx, meCanvas.width / 2, meCanvas.height / 2, me.yaw, ARROW * dpr, palette);
  }

  function open() {
    if (isOpen()) return;
    root.hidden = false;
    root.scrollTop = 0;
    body.scrollTop = 0;
    draw();
    closeButton.focus({ preventScroll: true });
    onChange(true, false);
  }

  function close(byMouse = false) {
    if (!isOpen()) return;
    root.hidden = true;
    onChange(false, byMouse);
  }

  wireTap(closeButton, byMouse => close(byMouse));
  addEventListener('keydown', e => {
    if (!isOpen()) return;
    if (e.code === 'Escape') { e.preventDefault(); close(); return; }
    if (e.code !== 'Tab') return;
    e.preventDefault(); // Tab goes round the close button and the list
    const stops = [...root.querySelectorAll('button:not([tabindex="-1"])')];
    const at = stops.indexOf(document.activeElement);
    const next = at < 0 ? 0 : (at + (e.shiftKey ? stops.length - 1 : 1)) % stops.length;
    stops[next].focus();
  });
  document.addEventListener('focusin', e => { if (isOpen() && !root.contains(e.target)) closeButton.focus({ preventScroll: true }); });
  addEventListener('resize', () => { if (isOpen()) draw(); });

  return {
    isOpen, open, close,
    toggle() { if (isOpen()) close(); else open(); },
    setPicture(image) { picture = image; if (isOpen()) draw(); },
  };
}
