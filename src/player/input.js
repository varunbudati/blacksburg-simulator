// input.js: keyboard and mouse to an Intent { moveX, moveZ, run, lookYaw, lookPitch, toggleCamera, openMap }.
// WASD and the arrow keys walk, Shift runs. Mouse movement looks around at 0.0025 radians per pixel while the pointer
// is captured. If the browser refuses to capture it, or the pointer is not captured, dragging looks instead.

const LOOK_SPEED = 0.0025;
const FORWARD = ['KeyW', 'ArrowUp'], BACK = ['KeyS', 'ArrowDown'], LEFT = ['KeyA', 'ArrowLeft'], RIGHT = ['KeyD', 'ArrowRight'];
const MOVEMENT_KEYS = new Set([...FORWARD, ...BACK, ...LEFT, ...RIGHT]);

export function createInput(canvas, { onNotice = () => {} } = {}) {
  const down = new Set();
  let lookYaw = 0, lookPitch = 0;
  let enabled = false, dragOnly = false, dragging = false;
  const locked = () => document.pointerLockElement === canvas;

  addEventListener('keydown', e => {
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') down.add('Shift');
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
  canvas.addEventListener('pointerdown', e => {
    if (!enabled || e.pointerType === 'touch') return;
    if (locked()) return;
    if (dragOnly) { dragging = true; canvas.setPointerCapture(e.pointerId); } else requestLock();
  });
  canvas.addEventListener('pointermove', e => {
    if (dragging) look(e.movementX, e.movementY);
  });
  const stopDrag = () => { dragging = false; };
  canvas.addEventListener('pointerup', stopDrag);
  canvas.addEventListener('pointercancel', stopDrag);

  const refused = () => {
    if (dragOnly) return;
    dragOnly = true;
    onNotice('Mouse capture is not available here. Drag to look around.');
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
    // Turn input on (after the start overlay) and try to capture the pointer.
    enable() { enabled = true; requestLock(); },
    get dragOnly() { return dragOnly; },
    // The intent for this frame. The look amounts are consumed.
    read() {
      const intent = {
        moveX: axis(RIGHT, LEFT), moveZ: axis(FORWARD, BACK), run: down.has('Shift'),
        lookYaw, lookPitch, toggleCamera: false, openMap: false,
      };
      lookYaw = 0; lookPitch = 0;
      return intent;
    },
  };
}
