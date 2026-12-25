// touch-drive.js: the car's controls under the thumbs. The steering is the left stick of touch.js, of which only the
// sideways part counts; the right thumb has the Gas, Brake and Hand brake pedals; Exit and Reset are at the top beside the
// view and Map buttons, and Enter shows by a car. The markup and the layout are in index.html.
import { wireTap } from '../ui/hud.js';

export const STEER = { RADIUS: 56, DEAD: 8 };
const SLACK = 16; // px a finger may stray over a pedal's edge and still hold it

// -1 (left) to 1 for a finger that landed at startX and is now at x. How far up or down it has gone does not matter.
export function steerAxis(startX, x, radius = STEER.RADIUS) {
  const dx = x - startX;
  return Math.abs(dx) <= STEER.DEAD ? 0 : Math.max(-1, Math.min(1, dx / radius));
}

// The name of the pedal whose rectangle, grown by `slack`, holds the point; null for none.
export function pedalAt(rects, x, y, slack = 0) {
  for (const name in rects) {
    const r = rects[name];
    if (x >= r.left - slack && x <= r.right + slack && y >= r.top - slack && y <= r.bottom + slack) return name;
  }
  return null;
}

// Which pedals the fingers hold. A finger that went down on one may slide to another.
export function createPedals() {
  const fingers = new Map(); // pointer id -> the pedal under it, or null
  const held = name => { for (const at of fingers.values()) if (at === name) return true; return false; };
  return {
    down(id, pedal) { fingers.set(id, pedal); },
    // `over` is the pedal under the finger now; `close` says it is still by the one it holds.
    move(id, over, close) {
      if (fingers.has(id) && (over !== null || !close)) fingers.set(id, over);
    },
    up(id) { fingers.delete(id); },
    release() { fingers.clear(); },
    at: id => fingers.get(id) ?? null,
    held,
    // Gas is 1, the brake -1 (and reverse, once stopped), and the brake has the last word.
    read() { return { moveZ: held('brake') ? -1 : held('gas') ? 1 : 0, handbrake: held('handbrake') }; },
  };
}

// `root` holds the buttons #t-gas, #t-brake, #t-handbrake, #t-enter, #t-exit, #t-reset and the mark #t-steer.
export function createTouchDrive(root) {
  const $ = id => root.querySelector(`#${id}`);
  const names = ['gas', 'brake', 'handbrake'];
  const buttons = names.map(name => $(`t-${name}`));
  const pedals = createPedals();
  let uses = 0, resets = 0, driving = false, beside = false, blocked = false;
  // a touch screen is what the device says it points with, or one a finger has been on
  let fingers = matchMedia('(pointer: coarse)').matches;
  addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' || fingers) return;
    fingers = true;
    show(); // a laptop with a touch screen: the controls come up with the first finger
  }, true);

  const paint = () => names.forEach((name, i) => buttons[i].classList.toggle('held', pedals.held(name)));
  const release = () => { pedals.release(); uses = 0; resets = 0; paint(); };

  const rects = () => Object.fromEntries(names.map((name, i) => [name, buttons[i].getBoundingClientRect()]));
  names.forEach((name, i) => {
    const b = buttons[i];
    b.addEventListener('pointerdown', e => {
      if (blocked || (e.pointerType === 'mouse' && e.button !== 0)) return;
      pedals.down(e.pointerId, name);
      try { b.setPointerCapture(e.pointerId); } catch { /* the finger has already gone */ }
      paint();
    });
    b.addEventListener('pointermove', e => {
      const all = rects(), over = pedalAt(all, e.clientX, e.clientY), at = pedals.at(e.pointerId);
      const close = at !== null && pedalAt({ [at]: all[at] }, e.clientX, e.clientY, SLACK) !== null;
      pedals.move(e.pointerId, over, close);
      paint();
    });
    const lift = e => { pedals.up(e.pointerId); paint(); };
    b.addEventListener('pointerup', lift);
    b.addEventListener('pointercancel', lift);
    b.addEventListener('lostpointercapture', lift);
  });
  wireTap($('t-enter'), () => { if (!blocked) uses++; }, { blur: true });
  wireTap($('t-exit'), () => { if (!blocked) uses++; }, { blur: true });
  wireTap($('t-reset'), () => { if (!blocked) resets++; }, { blur: true });

  // No magnifier, selection or menu from a long press (iOS shows its own whatever the style sheet says).
  root.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  root.addEventListener('contextmenu', e => e.preventDefault());

  const show = () => {
    const car = fingers && driving && !blocked;
    for (const id of ['t-gas', 't-brake', 't-handbrake', 't-exit', 't-reset', 't-steer']) $(id).hidden = !car;
    $('t-enter').hidden = !(fingers && beside && !driving && !blocked);
    document.body.classList.toggle('driving-touch', fingers && driving);
  };
  show();

  return {
    release,
    block(on) { blocked = on; if (on) release(); show(); },
    // What the game is in: `car` while the player drives, `canEnter` beside one on foot.
    show(car, canEnter) {
      if (car === driving && canEnter === beside) return;
      driving = car; beside = canEnter;
      if (!car) release();
      show();
    },
    // The pedals and the presses since the last read.
    read(out) {
      const { moveZ, handbrake } = pedals.read();
      out.moveZ = moveZ;
      out.handbrake = handbrake;
      out.useCount = uses;
      out.resetCount = resets;
      uses = 0; resets = 0;
      return out;
    },
  };
}
