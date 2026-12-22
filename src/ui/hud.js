// hud.js: the loading bar, the start overlay, the error panel and the toast. All styling is in index.html.

const $ = id => document.getElementById(id);

export function setProgress(fraction, text) {
  $('bar').style.transform = `scaleX(${fraction})`;
  if (text !== undefined) $('status').textContent = text;
}

export function hideLoading() {
  $('loading').classList.add('done');
}

// Show a readable message with a way to reload. Safe to call more than once.
export function showError(message) {
  $('error-text').textContent = message;
  $('error').hidden = false;
  $('start').hidden = true;
  $('loading').classList.add('done');
}

let toastTimer = 0;
export function toast(message, ms = 4000) {
  const el = $('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

// A small note while the ground under the player is still arriving.
export function setAreaLoading(on) {
  $('area-loading').hidden = !on;
}

// The credits panel, opened from a link on the start overlay. The link must not start the game.
export function wireCredits() {
  const panel = $('credits');
  $('credits-link').addEventListener('click', e => { e.stopPropagation(); panel.hidden = false; $('credits-close').focus(); });
  $('credits-close').addEventListener('click', () => { panel.hidden = true; });
  addEventListener('keydown', e => { if (e.code === 'Escape') panel.hidden = true; });
}

// The Auto / Smooth / Detailed buttons on the start overlay. Using them never starts the game.
export function wireQuality(current, choose) {
  const group = $('quality');
  group.addEventListener('click', e => {
    e.stopPropagation();
    const b = e.target.closest('button');
    if (b) choose(b.value);
  });
  for (const b of group.querySelectorAll('button')) b.setAttribute('aria-pressed', b.value === current ? 'true' : 'false');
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

// The on-screen view switch. `press` is called on each activation; the button is not part of the canvas, so pressing it
// never captures the pointer or moves the player. It gives the keys back to the game afterwards, so a later Space or
// Enter does not press it again.
export function wireCameraButton(press) {
  const b = $('btn-camera');
  // A finger presses when it lifts off while still on the button. Browsers make a click for some fingers and not for
  // others (only for the first one down, or for none when another lands meanwhile), so a finger's click is ignored.
  // The mouse and the keyboard press by click.
  let touched = false;
  b.addEventListener('pointerdown', () => { touched = false; });
  b.addEventListener('pointerup', e => {
    if (e.pointerType !== 'touch') return;
    touched = true;
    if (document.elementFromPoint(e.clientX, e.clientY) === b) press(); // a finger that slid off changes nothing
  });
  b.addEventListener('click', e => {
    const fromTouch = touched && e.detail !== 0; // detail 0 is a click from the keyboard
    touched = false;
    if (!fromTouch) press();
    b.blur();
  });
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
