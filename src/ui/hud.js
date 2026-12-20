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

// Call onStart once, when the start overlay is clicked or Enter is pressed.
export function onStart(onStart) {
  const overlay = $('start');
  const go = () => { if (overlay.hidden) return; overlay.hidden = true; onStart(); };
  overlay.addEventListener('click', go);
  addEventListener('keydown', e => { if (e.code === 'Enter' && !overlay.hidden) go(); });
}

export function wireReload() {
  $('reload').addEventListener('click', () => location.reload());
}
