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

// Call onStart once, when the start overlay is clicked or Enter is pressed.
export function onStart(onStart) {
  const overlay = $('start');
  const go = () => { if (overlay.hidden) return; overlay.hidden = true; onStart(); };
  overlay.addEventListener('click', go);
  addEventListener('keydown', e => {
    if (e.code !== 'Enter' || overlay.hidden || !$('credits').hidden) return;
    if (e.target instanceof Element && e.target.closest('button, a')) return; // Enter on a button or link is that control's own
    go();
  });
}

// The on-screen view switch. `press` is called on each activation; the button is not part of the canvas, so pressing it
// never captures the pointer or moves the player. It gives the keys back to the game afterwards, so a later Space or
// Enter does not press it again.
export function wireCameraButton(press) {
  const b = $('btn-camera');
  b.addEventListener('click', () => { press(); b.blur(); });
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
