// touch.js: a finger on the left of the screen is a movement stick, a drag anywhere else looks around. It reads pointer
// events of type 'touch' only, so it works on a phone and on a laptop with a touch screen, and leaves the mouse to input.js.
// In a car the stick steers, and the pedals and buttons of touch-drive.js join it.
import { createTouchDrive, steerAxis } from './touch-drive.js';

export const STICK = { RADIUS: 56, DEAD: 8, RUN_AT: 1.25 };
const LOOK_SPEED = 0.004;   // radians per pixel
const STICK_ZONE = 0.45;    // the stick appears where a finger lands on this share of the width, from the left

// The stick's vector for a finger that landed at (startX, startY) and is now at (x, y): zero inside the dead zone, then
// distance / radius up to 1, with right and forward (up the screen) positive. It runs when pushed well past the rim.
// `out` may be given to be filled in.
export function stickVector(startX, startY, x, y, radius, out = { moveX: 0, moveZ: 0, run: false }) {
  const dx = x - startX, dy = startY - y, d = Math.hypot(dx, dy);
  const k = d <= STICK.DEAD ? 0 : 1 / Math.max(radius, d);
  out.moveX = dx * k || 0; // never -0
  out.moveZ = dy * k || 0;
  out.run = d > STICK.RUN_AT * radius;
  return out;
}

// Add what the fingers (or a controller) ask for to the keyboard and mouse intent, in place. On foot the vectors add,
// limited to length 1; with `driving` steering and throttle are two controls, each limited by itself.
export function addTouch(intent, touch) {
  let x = intent.moveX + touch.moveX, z = intent.moveZ + touch.moveZ;
  if (touch.driving) {
    x = Math.max(-1, Math.min(1, x));
    z = Math.max(-1, Math.min(1, z));
  } else {
    const len = Math.hypot(x, z);
    if (len > 1) { x /= len; z /= len; }
  }
  intent.moveX = x;
  intent.moveZ = z;
  intent.run = intent.run || touch.run;
  intent.lookYaw += touch.lookYaw;
  intent.lookPitch += touch.lookPitch;
  if (touch.handbrake) intent.handbrake = true;
  if (touch.useCount) intent.useCount += touch.useCount;
  if (touch.resetCount) intent.resetCount += touch.resetCount;
  if (touch.toggleCount) { intent.toggleCount += touch.toggleCount; intent.toggleCamera = true; }
  return intent;
}

// `surface` is the game canvas, `layer` the element the stick is drawn in, and `car` the one with the car's controls.
export function createTouch(surface, layer, car = document.getElementById('touch-car')) {
  const drive = createTouchDrive(car);
  const mark = car.querySelector('#t-steer');
  let driving = false;
  const ring = document.createElement('div'), knob = document.createElement('div');
  ring.className = 'stick';
  knob.className = 'knob';
  ring.hidden = true;
  ring.append(knob);
  layer.append(ring);

  const stick = { id: null, x: 0, y: 0 };
  const look = { id: null, x: 0, y: 0 };
  const move = { moveX: 0, moveZ: 0, run: false };
  const out = { moveX: 0, moveZ: 0, run: false, lookYaw: 0, lookPitch: 0, driving: false, handbrake: false, useCount: 0, resetCount: 0 };
  let lookYaw = 0, lookPitch = 0, blocked = false;

  const release = id => {
    if (id === stick.id) {
      stick.id = null;
      move.moveX = 0; move.moveZ = 0; move.run = false;
      ring.hidden = true;
      mark.classList.remove('taken');
    }
    if (id === look.id) look.id = null;
  };
  const releaseAll = () => { release(stick.id); release(look.id); drive.release(); };

  surface.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' || blocked) return;
    const left = e.clientX < STICK_ZONE * surface.clientWidth;
    const finger = left ? stick : look;
    if (finger.id !== null) return; // that control already has its finger
    finger.id = e.pointerId;
    finger.x = e.clientX; finger.y = e.clientY;
    if (left) {
      ring.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      knob.style.transform = 'translate(0px, 0px)';
      ring.hidden = false;
      mark.classList.add('taken');
    }
    try { surface.setPointerCapture(e.pointerId); } catch { /* the finger has already gone */ }
  });

  surface.addEventListener('pointermove', e => {
    if (e.pointerId === stick.id) {
      if (driving) { move.moveX = steerAxis(stick.x, e.clientX); move.moveZ = 0; move.run = false; }
      else stickVector(stick.x, stick.y, e.clientX, e.clientY, STICK.RADIUS, move);
      const dx = e.clientX - stick.x, dy = driving ? 0 : e.clientY - stick.y; // a steering knob only goes sideways
      const k = Math.min(1, STICK.RADIUS / (Math.hypot(dx, dy) || 1)); // the knob stops at the rim
      knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    } else if (e.pointerId === look.id) {
      lookYaw += (e.clientX - look.x) * LOOK_SPEED;
      lookPitch -= (e.clientY - look.y) * LOOK_SPEED;
      look.x = e.clientX; look.y = e.clientY;
    }
  });

  // A finger can leave without a pointerup, so every way of losing it lets go of its control.
  const lift = e => release(e.pointerId);
  surface.addEventListener('pointerup', lift);
  surface.addEventListener('pointercancel', lift);
  surface.addEventListener('lostpointercapture', lift);
  addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', releaseAll);
  addEventListener('pagehide', releaseAll);
  // Turning the phone moves everything under the fingers.
  addEventListener('orientationchange', releaseAll);
  let wide = innerWidth > innerHeight;
  addEventListener('resize', () => {
    if (wide === innerWidth > innerHeight) return;
    wide = !wide;
    releaseAll();
  });

  // iOS Safari ignores user-scalable=no, so the browser's own zoom gestures are stopped here.
  const stop = e => e.preventDefault();
  const active = { passive: false };
  surface.addEventListener('touchstart', stop, active);
  surface.addEventListener('touchend', stop, active); // no double-tap zoom
  surface.addEventListener('contextmenu', stop);      // no long-press menu
  document.addEventListener('touchmove', e => { if (e.touches.length > 1 || e.target === surface) e.preventDefault(); }, active);
  document.addEventListener('gesturestart', stop, active);
  document.addEventListener('gesturechange', stop, active);

  return {
    // While blocked, the fingers already down are let go and new ones do nothing.
    block(on) {
      blocked = on;
      if (on) { releaseAll(); lookYaw = 0; lookPitch = 0; }
      drive.block(on);
    },
    // Each frame: `mode` is 'foot', 'car' or null (no controls at all), `canEnter` that a car is within reach on foot.
    // A finger that was walking does not steer, and one that was steering does not walk.
    show(mode, canEnter = false) {
      if ((mode === 'car') !== driving) { driving = mode === 'car'; releaseAll(); }
      drive.show(driving, mode === 'foot' && canEnter);
    },
    // What the fingers ask for this frame; the look amounts are consumed. The same object is returned every time.
    read() {
      drive.read(out);
      out.driving = driving;
      out.moveX = move.moveX; out.run = move.run;
      if (!driving) out.moveZ = move.moveZ;
      out.lookYaw = lookYaw; out.lookPitch = lookPitch;
      lookYaw = 0; lookPitch = 0;
      return out;
    },
  };
}
