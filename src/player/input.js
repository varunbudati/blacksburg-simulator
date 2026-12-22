// input.js: keyboard and mouse to an Intent { moveX, moveZ, run, lookYaw, lookPitch, toggleCamera, openMap }.
// WASD and the arrow keys walk, Shift runs, V switches between first and third person, M opens and closes the map. Mouse movement looks around at 0.0025 radians per pixel while the pointer
// is captured. While the pointer is not captured, dragging looks instead, and each click tries to capture it again.

const LOOK_SPEED = 0.0025;
const FORWARD = ['KeyW', 'ArrowUp'], BACK = ['KeyS', 'ArrowDown'], LEFT = ['KeyA', 'ArrowLeft'], RIGHT = ['KeyD', 'ArrowRight'];
const MOVEMENT_KEYS = new Set([...FORWARD, ...BACK, ...LEFT, ...RIGHT]);

export function createInput(canvas, { onNotice = () => {} } = {}) {
  const down = new Set();
  let lookYaw = 0, lookPitch = 0;
  let enabled = false, dragging = false, noticed = false, toggles = 0;
  let maps = 0, blocked = false, quiet = false; // blocked: the map is up, so only M counts
  const locked = () => document.pointerLockElement === canvas;

  addEventListener('keydown', e => {
    const plain = !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (e.code === 'KeyM' && plain) maps++; // M: the map
    if (blocked) return;
    if (e.code === 'KeyV' && plain) toggles++; // V: switch view
    // A key counts from its press: the repeats of one that was let go (by the map, or by leaving the window) do not.
    const name = e.code === 'ShiftLeft' || e.code === 'ShiftRight' ? 'Shift' : MOVEMENT_KEYS.has(e.code) ? e.code : null;
    if (!name) return;
    if (!e.repeat) down.add(name);
    if (enabled && name !== 'Shift') e.preventDefault();
  });
  addEventListener('keyup', e => {
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') down.delete('Shift');
    down.delete(e.code);
  });
  addEventListener('blur', () => down.clear());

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
      if (on && !blocked) { down.clear(); dragging = false; lookYaw = 0; lookPitch = 0; }
      blocked = on;
    },
    // Try to capture the pointer again after the map, without a message if the browser refuses.
    relock() { requestLock(true); },
    // Turn input on (after the start overlay) and, unless it was started by touch, try to capture the pointer.
    enable({ lock = true } = {}) { enabled = true; if (lock) requestLock(); },
    // The intent for this frame. The look amounts are consumed.
    read() {
      const intent = {
        moveX: axis(RIGHT, LEFT), moveZ: axis(FORWARD, BACK), run: down.has('Shift'),
        lookYaw, lookPitch, toggleCamera: toggles > 0, toggleCount: toggles, openMap: maps > 0,
      };
      lookYaw = 0; lookPitch = 0; toggles = 0; maps = 0;
      return intent;
    },
  };
}
