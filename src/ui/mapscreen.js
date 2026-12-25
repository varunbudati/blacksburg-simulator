// mapscreen.js: the map, north up, of the campus or of the whole town, with pins and a button for each place. It is a
// dialog: focus moves into it and stays there until it closes. All styling is in index.html.
import { fitTransform, worldToMap, arrowSpot, drawArrow, labelSide } from './mapdata.js';
import { wireTap } from './hud.js';
import { CAMPUS_BOUNDS, startView, viewPins } from './places.js';

const $ = id => document.getElementById(id);
const ARROW = 9;   // CSS pixels from the arrow's centre to its tip
const ME = 28;     // the side of the arrow's own canvas, which lies over the pins (index.html gives it the same)
const GAP = 19;    // on the first view the arrow stays this far from every pin, so both can be read (a pin is 22 px across)
const WIDE = 20;   // a pin with a word in it reaches this much further to each side
const HEADINGS = [['campus', 'Campus'], ['town', 'Town']];
const NAMES = { campus: 'Campus and downtown', town: 'Town' }; // the words on the view button

// `bounds` is the whole walkable area, which the town view shows. `places` are those inside it. `whereAmI()` gives
// { x, z, yaw }. `choose(place, byMouse)` is called for a pin or a button, and `onChange(open, byMouse)` after the screen
// opens or closes. `mine`, a place of the player's own, has a button beside Close while `showMine()` holds.
export function createMapScreen({ places, projector, bounds, palette, whereAmI, choose, onChange, mine, showMine = () => false }) {
  const root = $('map'), body = $('map-body'), canvas = $('map-canvas'), meCanvas = $('map-me'), closeButton = $('map-close');
  const viewButton = $('map-view'), mineButton = $('map-mine');
  if (mine) wireTap(mineButton, byMouse => choose(mine, byMouse));
  let ctx = null, meCtx = null; // the contexts are made at the first opening: no canvas work before that
  let paint = null; // (view, bounds) -> canvas, once the overview has arrived
  const views = { campus: { bounds: CAMPUS_BOUNDS }, town: { bounds } }; // each keeps its picture and its pins
  let view = 'campus';

  const makePin = ({ place, label }) => {
    const pin = document.createElement('button');
    pin.type = 'button';
    pin.tabIndex = -1; // the list does the same for a keyboard
    pin.dataset.place = place.id;
    pin.textContent = label ?? numbers.get(place);
    if (label) pin.className = 'word';
    pin.title = label ?? place.name;
    pin.setAttribute('aria-label', pin.title);
    wireTap(pin, byMouse => choose(place, byMouse));
    return pin;
  };

  const numbers = new Map();
  for (const [area, heading] of HEADINGS) {
    const own = places.filter(p => p.area === area);
    if (!own.length) continue;
    const title = document.createElement('h3'), list = document.createElement('ol');
    title.textContent = heading;
    for (const place of own) {
      numbers.set(place, numbers.size + 1);
      const item = document.createElement('li'), button = document.createElement('button'), number = document.createElement('span');
      button.type = 'button';
      number.textContent = numbers.get(place);
      button.append(number, place.name);
      wireTap(button, byMouse => choose(place, byMouse));
      item.append(button);
      list.append(item);
    }
    $('map-places').append(title, list);
  }

  // The canvas takes the shape of the view's area, and the pins are placed on it.
  function show(next) {
    view = next;
    const v = views[view], width = v.bounds.maxX - v.bounds.minX, depth = v.bounds.maxZ - v.bounds.minZ;
    canvas.style.aspectRatio = `${width} / ${depth}`;
    body.style.setProperty('--aspect', width / depth);
    viewButton.dataset.view = view; // which of its two words is marked
    viewButton.setAttribute('aria-label', `${NAMES[view]} shown. Switch to ${NAMES[view === 'town' ? 'campus' : 'town']}`);
    const percent = fitTransform(v.bounds, 100, (100 * depth) / width, 0);
    v.pins ||= viewPins(places, view, projector).map(entry => {
      const pin = makePin(entry);
      const [px, py] = worldToMap(percent, ...projector.toWorld(entry.place.lat, entry.place.lon));
      pin.style.left = `${px}%`;
      pin.style.top = `${(py * width) / depth}%`;
      return pin;
    });
    $('map-pins').replaceChildren(...v.pins);
  }
  show(view);

  const isOpen = () => !root.hidden;

  function draw() {
    const v = views[view], area = v.bounds;
    if (paint) v.picture ||= paint(view, area); // the town is painted when it is first looked at
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.clientWidth * dpr);
    canvas.height = Math.round(canvas.clientHeight * dpr);
    ctx ||= canvas.getContext('2d');
    const t = fitTransform(area, canvas.width, canvas.height, 0);
    ctx.fillStyle = palette.grass;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high'; // the picture is often several times the canvas
    if (v.picture) ctx.drawImage(v.picture, t.ox + area.minX * t.scale, t.oy + area.minZ * t.scale, (area.maxX - area.minX) * t.scale, (area.maxZ - area.minZ) * t.scale);
    const me = whereAmI();
    for (const pin of v.pins.filter(p => p.className === 'word')) {
      const place = places.find(p => p.id === pin.dataset.place);
      pin.dataset.side = labelSide(me.z, projector.toWorld(place.lat, place.lon)[1]);
    }
    const css = fitTransform(area, canvas.clientWidth, canvas.clientHeight, 0); // the pins' own pixels
    const pins = viewPins(places, view, projector).flatMap(({ place, label }) => {
      const [x, y] = worldToMap(css, ...projector.toWorld(place.lat, place.lon));
      return label ? [[x - WIDE, y], [x, y], [x + WIDE, y]] : [[x, y]];
    });
    // In the town view a pixel is many metres, so keeping clear of pins would put the arrow far from the player.
    const spot = arrowSpot(area, me.x, me.z, css, pins, view === 'town' ? 0 : GAP);
    meCanvas.hidden = !spot;
    if (!spot) return;
    meCanvas.style.left = `${spot[0]}px`;
    meCanvas.style.top = `${spot[1]}px`;
    meCanvas.width = meCanvas.height = Math.round(ME * dpr);
    meCtx ||= meCanvas.getContext('2d');
    drawArrow(meCtx, meCanvas.width / 2, meCanvas.height / 2, me.yaw, ARROW * dpr, palette);
  }

  function open() {
    if (isOpen()) return;
    const me = whereAmI();
    show(startView(me.x, me.z));
    mineButton.hidden = !(mine && showMine());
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
  wireTap(viewButton, () => { show(view === 'town' ? 'campus' : 'town'); draw(); });
  addEventListener('keydown', e => {
    if (!isOpen()) return;
    if (e.code === 'Escape') { e.preventDefault(); close(); return; }
    if (e.code !== 'Tab') return;
    e.preventDefault(); // Tab goes round the view button, the close button and the list
    const stops = [...root.querySelectorAll('button:not([tabindex="-1"]):not([hidden])')];
    const at = stops.indexOf(document.activeElement);
    const next = at < 0 ? 0 : (at + (e.shiftKey ? stops.length - 1 : 1)) % stops.length;
    stops[next].focus();
  });
  document.addEventListener('focusin', e => { if (isOpen() && !root.contains(e.target)) closeButton.focus({ preventScroll: true }); });
  addEventListener('resize', () => { if (isOpen()) draw(); });

  return {
    isOpen, open, close,
    toggle() { if (isOpen()) close(); else open(); },
    setPainter(painter) { paint = painter; if (isOpen()) draw(); },
  };
}
