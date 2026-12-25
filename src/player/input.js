// input.js: keyboard and mouse to an Intent { moveX, moveZ, run, lookYaw, lookPitch, toggleCamera, openMap, handbrake,
// useCount, resetCount }.
// WASD and the arrow keys walk, Shift runs, V switches between first and third person, M opens and closes the map. Mouse movement looks around at 0.0025 radians per pixel while the pointer
// is captured. While the pointer is not captured, dragging looks instead, and each click tries to capture it again.
// E gets in or out of a car, R puts it back on the road and Space is its handbrake. A game controller (gamepad.js) adds
// to all of it but the map.
import { createGamepad } from './gamepad.js';
import { addTouch } from './touch.js';

const LOOK_SPEED = 0.0025;
const FORWARD = ['KeyW', 'ArrowUp'], BACK = ['KeyS', 'ArrowDown'], LEFT = ['KeyA', 'ArrowLeft'], RIGHT = ['KeyD', 'ArrowRight'];
const MOVEMENT_KEYS = new Set([...FORWARD, ...BACK, ...LEFT, ...RIGHT]);

export function createInput(canvas, { onNotice = () => {}, pads } = {}) {
  const gamepad = createGamepad({ pads });
  const down = new Set();
  let lookYaw = 0, lookPitch = 0;
  let enabled = false, dragging = false, noticed = false, toggles = 0;
  let maps = 0, blocked = false, quiet = false; // blocked: the map is up, so only M counts
  let uses = 0, resets = 0, driving = false, keyed = false;
  const locked = () => document.pointerLockElement === canvas;
  // a button of the error panel is pressed by Space, in a car as on foot
  const ofPanel = (e) => !!e.target?.closest?.('#error');

  addEventListener('keydown', e => {
    keyed = true;
    const plain = !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (e.code === 'KeyM' && plain) maps++; // M: the map
    if (blocked) return;
    if (e.code === 'KeyV' && plain) toggles++; // V: switch view
    if (e.code === 'KeyE' && plain) uses++;    // E: get in or out
    if (e.code === 'KeyR' && plain) resets++;  // R: back to the road
    if (e.code === 'Space') {
      if (!e.repeat) down.add('Space');
      if (driving && enabled && !ofPanel(e)) e.preventDefault(); // it would press the focused button, or scroll
    }
    // A key counts from its press: the repeats of one that was let go (by the map, or by leaving the window) do not.
    const name = e.code === 'ShiftLeft' || e.code === 'ShiftRight' ? 'Shift' : MOVEMENT_KEYS.has(e.code) ? e.code : null;
    if (!name) return;
    if (!e.repeat) down.add(name);
    if (enabled && name !== 'Shift') e.preventDefault();
  });
  addEventListener('keyup', e => {
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') down.delete('Shift');
    if (e.code === 'Space' && driving && enabled && !blocked && !ofPanel(e)) e.preventDefault(); // a button is pressed as the key comes up
    down.delete(e.code);
  });
  addEventListener('blur', () => { down.clear(); gamepad.release(); });

  const look = (dx, dy) => { lookYaw += dx * LOOK_SPEED; lookPitch -= dy * LOOK_SPEED; };

  document.addEventListener('mousemove', e => { if (enabled && !blocked && locked()) look(e.movementX, e.movementY); });
  document.addEventListener('pointerlockchange', () => { if (locked()) dragging = false; });

  // Every press on the canvas tries to capture the pointer again. Until the pointer is captured, the same press
  // also starts a drag, so looking around works even when the browser refuses.
  canvas.addEventListener('pointerdown', e => {
    if (!enabled || blocked || e.pointerType === 'touch' || locked()) return;
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    requestLock();
  });
  canvas.addEventListener('pointermove', e => {
    if (dragging && !locked()) look(e.movementX, e.movementY);
  });
  const stopDrag = () => { dragging = false; };
  canvas.addEventListener('pointerup', stopDrag);
  canvas.addEventListener('pointercancel', stopDrag);

  // A refused attempt only fails that attempt; the next click tries again.
  const refused = () => {
    if (noticed) return;
    noticed = true;
    onNotice('Mouse capture is not available right now. Drag to look around.');
  };
  document.addEventListener('pointerlockerror', () => { if (!quiet) refused(); });

  // With `silent`, a refusal says nothing.
  function requestLock(silent = false) {
    quiet = silent;
    const failed = silent ? () => {} : refused;
    try {
      const result = canvas.requestPointerLock?.();
      if (result && typeof result.catch === 'function') result.catch(failed);
      else if (!canvas.requestPointerLock) failed();
    } catch { failed(); }
  }

  const axis = (plus, minus) => (plus.some(k => down.has(k)) ? 1 : 0) - (minus.some(k => down.has(k)) ? 1 : 0);

  return {
    // Ask for the view to switch on the next frame, as the V key does (the on-screen button calls this).
    requestToggleCamera() { toggles++; },
    // Ask for the map to open or close, as the M key does.
    requestToggleMap() { maps++; },
    // While blocked, held keys and drags are let go and do nothing; they count again from the next press.
    setBlocked(on) {
      if (on && !blocked) { down.clear(); dragging = false; lookYaw = 0; lookPitch = 0; uses = 0; resets = 0; }
      blocked = on;
      if (on) gamepad.release();
    },
    // Try to capture the pointer again after the map, without a message if the browser refuses.
    relock() { requestLock(true); },
    // In a car, Space is the handbrake and nothing else.
    setDriving(on) { driving = on; },
    // Let every held key go, and drop what has not been read: each counts again from its next press.
    release() { down.clear(); uses = 0; resets = 0; gamepad.release(); },
    // Whether a key has ever been pressed: the sign of a keyboard on a touch screen.
    get keyed() { return keyed; },
    // Turn input on (after the start overlay) and, unless it was started by touch, try to capture the pointer.
    enable({ lock = true } = {}) { enabled = true; if (lock) requestLock(); },
    // The intent for this frame, `dt` seconds after the last. The look amounts are consumed.
    read(dt) {
      const intent = {
        moveX: axis(RIGHT, LEFT), moveZ: axis(FORWARD, BACK), run: down.has('Shift'),
        lookYaw, lookPitch, toggleCamera: toggles > 0, toggleCount: toggles, openMap: maps > 0,
        handbrake: down.has('Space'), useCount: uses, resetCount: resets,
      };
      lookYaw = 0; lookPitch = 0; toggles = 0; maps = 0; uses = 0; resets = 0;
      // read while blocked too, so that a button held through the map is not a new press after it
      if (blocked) gamepad.release();
      const pad = gamepad.read(driving, dt);
      if (pad && !blocked) {
        if (!enabled) { pad.lookYaw = 0; pad.lookPitch = 0; }
        pad.driving = driving;
        addTouch(intent, pad);
      }
      return intent;
    },
  };
}
