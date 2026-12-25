// mapscreen.js: the map, north up, of the campus or of the whole town, with pins and a button for each place. Under them
// is the list of places to eat, by area; while an area is open the picture shows that area with its names. It is a
// dialog: focus moves into it and stays there until it closes. All styling is in index.html.
import { fitTransform, worldToMap, arrowSpot, drawArrow, labelSide, foodList, groupBounds, placeLabels, DOT } from './mapdata.js';
import { wireTap } from './hud.js';
import { CAMPUS_BOUNDS, startView, viewPins } from './places.js';

const $ = id => document.getElementById(id);
const ARROW = 9;   // CSS pixels from the arrow's centre to its tip
const ME = 28;     // the side of the arrow's own canvas, which lies over the pins (index.html gives it the same)
const GAP = 19;    // on the first view the arrow stays this far from every pin, so both can be read (a pin is 22 px across)
const WIDE = 20;   // a pin with a word in it reaches this much further to each side
const DOT_GAP = 14; // among the places to eat the arrow stays this far from every dot
const TEXT = 11;   // CSS pixels: the words on the picture of an area
const FLAT = 4 / 3; // the shape of an area's picture above the list: wider than deep, to leave the list room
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
  let base = 'campus'; // campus or town: what the view button goes back to from an area's picture
  let area = null; // the open area of the places to eat
  const folds = []; // every button that opens a list: [button, list]
  const foodRoot = document.createElement('div');
  foodRoot.id = 'map-food';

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
  $('map-places').append(foodRoot);

  const element = (tag, text, className = '') => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (className) e.className = className;
    return e;
  };

  // A button with a name and a few small words, in a row of its own.
  function rowButton(name, small) {
    const item = element('li'), button = element('button');
    button.type = 'button';
    button.append(element('b', name), ' ', element('small', String(small)));
    item.append(button);
    return { item, button };
  }

  function fold(button, list) {
    button.setAttribute('aria-expanded', 'false');
    list.hidden = true;
    folds.push([button, list]);
  }

  function setOpen(button, open) {
    const list = folds.find(([b]) => b === button)[1];
    button.setAttribute('aria-expanded', open);
    list.hidden = !open;
  }

  // The picture is beside the list from a square window on, and above it on an upright screen (index.html's rules).
  const beside = () => matchMedia('(min-aspect-ratio: 1/1)').matches;
  // What the picture of an area covers at the head of the list: it stays there while the list goes by.
  const covered = () => (view === 'food' && !beside() ? canvas.clientHeight + 6 : 0);

  // The row that was pressed stays where it was, though the picture changes and a list above may close. A row that opens
  // is brought to the head of the list, so that its names are seen.
  function press(button, change) {
    const before = button.getBoundingClientRect().top;
    change();
    body.scrollTop += button.getBoundingClientRect().top - before;
    if (button.getAttribute('aria-expanded') !== 'true') return;
    body.scrollTop += button.getBoundingClientRect().top - body.getBoundingClientRect().top - covered();
  }

  function listRows(rows) {
    const list = element('ul');
    for (const row of rows) {
      const { item, button } = rowButton(row.name, row.rows ? row.count : row.note);
      if (row.rows) {
        const inner = listRows(row.rows);
        button.className = 'group';
        fold(button, inner);
        item.append(inner);
        wireTap(button, () => press(button, () => setOpen(button, inner.hidden)));
      } else wireTap(button, byMouse => choose(row.place, byMouse));
      list.append(item);
    }
    return list;
  }

  // Shows an area's list and picture, or with null closes it: one area is open at a time.
  function openArea(next, button) {
    for (const [b] of folds) if (b.dataset.area) setOpen(b, b === button);
    area = next;
    show(next ? 'food' : base);
    draw();
  }

  function closeFood() {
    for (const [button] of folds) setOpen(button, false);
    area = null;
  }

  function setFood(food) {
    const { source, areas } = foodList(food);
    if (!areas.length) return;
    const list = element('ul');
    for (const entry of areas) {
      const { item, button } = rowButton(entry.name, entry.count);
      const rows = listRows(entry.rows);
      button.className = 'area';
      button.dataset.area = entry.id;
      fold(button, rows);
      item.append(rows);
      wireTap(button, () => press(button, () => openArea(area === entry ? null : entry, area === entry ? null : button)));
      list.append(item);
    }
    foodRoot.append(element('h3', 'Food'), list, element('p', source));
  }

  // The canvas takes the shape of the view's area, and the pins are placed on it.
  function show(next) {
    view = next;
    if (view === 'food') {
      const aspect = beside() ? 1 : FLAT, kept = views.food; // one picture of an area is kept
      if (kept?.area !== area || kept.aspect !== aspect) views.food = { area, aspect, bounds: groupBounds(area.spots, aspect), pins: [] };
    } else base = view;
    const v = views[view], width = v.bounds.maxX - v.bounds.minX, depth = v.bounds.maxZ - v.bounds.minZ;
    canvas.style.aspectRatio = `${width} / ${depth}`;
    body.dataset.view = view;
    body.style.setProperty('--aspect', width / depth);
    viewButton.dataset.view = view; // which of its two words is marked
    viewButton.setAttribute('aria-label', view === 'food' ? `${area.name} food shown. Switch to ${NAMES[base]}`
      : `${NAMES[view]} shown. Switch to ${NAMES[view === 'town' ? 'campus' : 'town']}`);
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

  // The dots and words of an area's places, in the canvas's pixels. The arrow's square is left free of words.
  function writeNames(t, marks, arrow, dpr) {
    ctx.font = `600 ${TEXT * dpr}px system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    const items = marks.map(mark => {
      const [x, y] = worldToMap(t, mark.x, mark.z);
      return { x, y, w: Math.ceil(ctx.measureText(mark.name).width) + 4 * dpr, h: (TEXT + 3) * dpr, name: mark.name };
    });
    const at = placeLabels(items, canvas.width, canvas.height, arrow ? [arrow] : [], dpr);
    ctx.strokeStyle = palette.trim;
    ctx.fillStyle = palette.accent;
    for (const { x, y } of items) {
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      ctx.arc(x, y, (DOT + 1) * dpr, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.fill();
    }
    ctx.lineWidth = 3 * dpr; // a light edge round the letters, so that they read over streets and buildings
    items.forEach(({ name, h }, i) => {
      if (!at[i]) return;
      const [left, top] = at[i];
      ctx.strokeText(name, left + 2 * dpr, top + h / 2);
      ctx.fillText(name, left + 2 * dpr, top + h / 2);
    });
  }

  function draw() {
    const v = views[view], shown = v.bounds;
    if (paint) v.picture ||= paint(view, shown); // the town is painted when it is first looked at
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.clientWidth * dpr);
    canvas.height = Math.round(canvas.clientHeight * dpr);
    ctx ||= canvas.getContext('2d');
    const t = fitTransform(shown, canvas.width, canvas.height, 0);
    ctx.fillStyle = palette.grass;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high'; // the picture is often several times the canvas
    if (v.picture) ctx.drawImage(v.picture, t.ox + shown.minX * t.scale, t.oy + shown.minZ * t.scale, (shown.maxX - shown.minX) * t.scale, (shown.maxZ - shown.minZ) * t.scale);
    body.style.scrollPaddingTop = `${covered()}px`; // a row that takes the focus comes out from under the picture
    const me = whereAmI();
    for (const pin of v.pins.filter(p => p.className === 'word')) {
      const place = places.find(p => p.id === pin.dataset.place);
      pin.dataset.side = labelSide(me.z, projector.toWorld(place.lat, place.lon)[1]);
    }
    const css = fitTransform(shown, canvas.clientWidth, canvas.clientHeight, 0); // the pins' own pixels
    const pins = view === 'food' ? v.area.marks.map(m => worldToMap(css, m.x, m.z)) : viewPins(places, view, projector).flatMap(({ place, label }) => {
      const [x, y] = worldToMap(css, ...projector.toWorld(place.lat, place.lon));
      return label ? [[x - WIDE, y], [x, y], [x + WIDE, y]] : [[x, y]];
    });
    // In the town view a pixel is many metres, so keeping clear of pins would put the arrow far from the player.
    const spot = arrowSpot(shown, me.x, me.z, css, pins, view === 'town' ? 0 : view === 'food' ? DOT_GAP : GAP);
    meCanvas.hidden = !spot;
    if (view === 'food') writeNames(t, v.area.marks, spot && [(spot[0] - ARROW) * dpr, (spot[1] - ARROW) * dpr, 2 * ARROW * dpr, 2 * ARROW * dpr], dpr);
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
    closeFood();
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
  wireTap(viewButton, () => {
    const next = view === 'food' ? base : view === 'town' ? 'campus' : 'town';
    closeFood(); // an open list would be left beside another picture
    show(next);
    if (!beside()) body.scrollTop = 0; // above the list, the picture asked for may be off the top
    draw();
  });
  addEventListener('keydown', e => {
    if (!isOpen()) return;
    if (e.code === 'Escape') { e.preventDefault(); close(); return; }
    if (e.code !== 'Tab') return;
    e.preventDefault(); // Tab goes round the view button, the close button and the list
    const stops = [...root.querySelectorAll('button:not([tabindex="-1"])')].filter(b => !b.closest('[hidden]')); // not those of a closed list
    const at = stops.indexOf(document.activeElement);
    const next = at < 0 ? 0 : (at + (e.shiftKey ? stops.length - 1 : 1)) % stops.length;
    stops[next].focus();
  });
  document.addEventListener('focusin', e => { if (isOpen() && !root.contains(e.target)) closeButton.focus({ preventScroll: true }); });
  addEventListener('resize', () => {
    if (!isOpen()) return;
    if (view === 'food') show('food'); // the screen may have been turned
    draw();
  });

  return {
    isOpen, open, close, setFood,
    toggle() { if (isOpen()) close(); else open(); },
    setPainter(painter) { paint = painter; if (isOpen()) draw(); },
  };
}
