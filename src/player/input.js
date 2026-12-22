// input.js: keyboard and mouse to an Intent { moveX, moveZ, run, lookYaw, lookPitch, toggleCamera, openMap }.
// WASD and the arrow keys walk, Shift runs, V switches between first and third person. Mouse movement looks around at 0.0025 radians per pixel while the pointer
// is captured. While the pointer is not captured, dragging looks instead, and each click tries to capture it again.

const LOOK_SPEED = 0.0025;
const FORWARD = ['KeyW', 'ArrowUp'], BACK = ['KeyS', 'ArrowDown'], LEFT = ['KeyA', 'ArrowLeft'], RIGHT = ['KeyD', 'ArrowRight'];
const MOVEMENT_KEYS = new Set([...FORWARD, ...BACK, ...LEFT, ...RIGHT]);

export function createInput(canvas, { onNotice = () => {} } = {}) {
  const down = new Set();
  let lookYaw = 0, lookPitch = 0;
  let enabled = false, dragging = false, noticed = false, toggles = 0;
  const locked = () => document.pointerLockElement === canvas;

  addEventListener('keydown', e => {
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') down.add('Shift');
    if (e.code === 'KeyV' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) toggles++; // V: switch view
    if (!MOVEMENT_KEYS.has(e.code)) return;
    down.add(e.code);
    if (enabled) e.preventDefault();
  });
  addEventListener('keyup', e => {
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') down.delete('Shift');
    down.delete(e.code);
  });
  addEventListener('blur', () => down.clear());

  const look = (dx, dy) => { lookYaw += dx * LOOK_SPEED; lookPitch -= dy * LOOK_SPEED; };

  document.addEventListener('mousemove', e => { if (enabled && locked()) look(e.movementX, e.movementY); });
  document.addEventListener('pointerlockchange', () => { if (locked()) dragging = false; });

  // Every press on the canvas tries to capture the pointer again. Until the pointer is captured, the same press
  // also starts a drag, so looking around works even when the browser refuses.
  canvas.addEventListener('pointerdown', e => {
    if (!enabled || e.pointerType === 'touch' || locked()) return;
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
  document.addEventListener('pointerlockerror', refused);

  function requestLock() {
    try {
      const result = canvas.requestPointerLock?.();
      if (result && typeof result.catch === 'function') result.catch(refused);
      else if (!canvas.requestPointerLock) refused();
    } catch { refused(); }
  }

  const axis = (plus, minus) => (plus.some(k => down.has(k)) ? 1 : 0) - (minus.some(k => down.has(k)) ? 1 : 0);

  return {
    // Ask for the view to switch on the next frame, as the V key does (the on-screen button calls this).
    requestToggleCamera() { toggles++; },
    // Turn input on (after the start overlay) and, unless it was started by touch, try to capture the pointer.
    enable({ lock = true } = {}) { enabled = true; if (lock) requestLock(); },
    // The intent for this frame. The look amounts are consumed.
    read() {
      const intent = {
        moveX: axis(RIGHT, LEFT), moveZ: axis(FORWARD, BACK), run: down.has('Shift'),
        lookYaw, lookPitch, toggleCamera: toggles > 0, toggleCount: toggles, openMap: false,
      };
      lookYaw = 0; lookPitch = 0; toggles = 0;
      return intent;
    },
  };
}
