// hud.js: the loading bar, the start overlay, the error panel and the toast. All styling is in index.html.

const $ = id => document.getElementById(id);

export function setProgress(fraction, text) {
  $('bar').style.transform = `scaleX(${fraction})`;
  if (text !== undefined) $('status').textContent = text;
}

// The loading screen again, for a jump to another place.
export function showLoading(text) {
  setProgress(0.6, text);
  $('loading').classList.remove('done');
}

export function hideLoading() {
  $('loading').classList.add('done');
}

// Show a readable message with a way to reload. Safe to call more than once.
export function showError(message) {
  $('error-text').textContent = message;
  $('error').hidden = false;
  $('start').hidden = true;
  $('map').hidden = true; // nothing may stand between the keyboard and the Reload button
  showHud({ view: false, map: false, minimap: false });
  $('loading').classList.add('done');
  document.exitPointerLock?.(); // a captured mouse has no cursor to press Reload with
  $('reload').focus();
}

// The things on screen that belong to a game in play.
export function showHud({ view, map, minimap }) {
  $('btn-camera').hidden = !view;
  $('btn-map').hidden = !map;
  $('minimap').hidden = !minimap;
  $('hud-car').hidden = !view;
}

let toastTimer = 0;
// `over`: seen over the map screen too, which otherwise covers it.
export function toast(message, ms = 4000, over = false) {
  const el = $('toast');
  el.classList.toggle('over', over);
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

// Take the message down if it is the one showing: it no longer holds.
export function dropToast(message) {
  const el = $('toast');
  if (el.textContent === message) el.hidden = true;
}

// A small note while the ground under the player is still arriving.
export function setAreaLoading(on) {
  $('area-loading').hidden = !on;
}

// The credits panel, opened from a link on the start overlay. The link must not start the game.
export function wireCredits() {
  const panel = $('credits');
  $('credits-link').addEventListener('click', e => {
    e.stopPropagation();
    panel.hidden = false;
    $('credits-close').focus();
    panel.querySelector('.panel').scrollTop = 0; // on a short screen the focus scrolls to Close: read from the top
  });
  $('credits-close').addEventListener('click', () => { panel.hidden = true; });
  addEventListener('keydown', e => { if (e.code === 'Escape') panel.hidden = true; });
}

// A row of choices on the start overlay (the look, the quality). Using them never starts the game.
export function wireChoice(groupId, current, choose) {
  const group = $(groupId);
  group.addEventListener('click', e => {
    e.stopPropagation();
    const b = e.target.closest('button');
    if (b) choose(b.value);
  });
  markChoice(groupId, current);
}

// Which button of the row shows as pressed: again when a look that could not be had is replaced.
export function markChoice(groupId, current) {
  for (const b of $(groupId).querySelectorAll('button')) b.setAttribute('aria-pressed', b.value === current ? 'true' : 'false');
}

// Call onStart(byTouch) once, when the start overlay is clicked or tapped, or Enter is pressed.
export function onStart(onStart) {
  const overlay = $('start');
  const go = byTouch => { if (overlay.hidden) return; overlay.hidden = true; onStart(byTouch); };
  // Not every browser says on the click what kind of pointer made it, so note it when the press begins.
  let pointer = '';
  overlay.addEventListener('pointerdown', e => { pointer = e.pointerType; });
  overlay.addEventListener('click', () => go(pointer === 'touch'));
  addEventListener('keydown', e => {
    if (e.code !== 'Enter' || overlay.hidden || !$('credits').hidden) return;
    if (e.target instanceof Element && e.target.closest('button, a')) return; // Enter on a button or link is that control's own
    go(false);
  });
}

// Call press(byMouse) on each activation of an on-screen button, whatever other fingers are doing. The button is not
// part of the canvas, so pressing it never captures the pointer or moves the player. With `blur` it gives the keys back
// to the game afterwards, so a later Space or Enter does not press it again.
export function wireTap(b, press, { blur = false } = {}) {
  // A finger presses when it lifts off while still on the button. Browsers make a click for some fingers and not for
  // others (only for the first one down, or for none when another lands meanwhile), so a finger's click is ignored.
  // The mouse and the keyboard press by click. A tap can also leave a click on a button that appeared under the finger:
  // no pointer went down on that one, so it is ignored too.
  let touched = false, pointer = null;
  b.addEventListener('pointerdown', e => { touched = false; pointer = e.pointerType; });
  b.addEventListener('pointerup', e => {
    if (e.pointerType !== 'touch') return;
    touched = true;
    if (b.contains(document.elementFromPoint(e.clientX, e.clientY))) press(false); // a finger that slid off changes nothing
  });
  b.addEventListener('click', e => {
    const key = e.detail === 0; // a click from the keyboard
    const ignore = !key && (touched || pointer === null);
    const byMouse = !key && pointer === 'mouse';
    touched = false;
    pointer = null;
    if (!ignore) press(byMouse);
    if (blur) b.blur();
  });
}

// What a car shows: the key to press beside one (`prompt`), and the speed while in one (`mph`). null hides each.
const shownCar = { prompt: undefined, mph: undefined };
export function showCar(prompt, mph) {
  if (prompt !== shownCar.prompt) {
    shownCar.prompt = prompt;
    $('prompt').textContent = prompt ?? '';
    $('prompt').hidden = !prompt;
  }
  if (mph !== shownCar.mph) {
    shownCar.mph = mph;
    $('speed').textContent = mph === null ? '' : `${mph} mph`;
    $('speed').hidden = mph === null;
  }
}

// The on-screen view switch and map button.
export function wireCameraButton(press) {
  wireTap($('btn-camera'), press, { blur: true });
}

export function wireMapButton(press) {
  wireTap($('btn-map'), press, { blur: true });
}

// The label stays "First-person view" and aria-pressed says whether it is on. The "(V)" hint is left off on a touch screen.
export function setCameraButton(mode) {
  const b = $('btn-camera');
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  b.textContent = coarse ? 'First-person view' : 'First-person view (V)';
  b.setAttribute('aria-pressed', mode === 'first' ? 'true' : 'false');
}

export function wireReload() {
  $('reload').addEventListener('click', () => location.reload());
}
