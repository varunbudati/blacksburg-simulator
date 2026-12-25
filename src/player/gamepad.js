// gamepad.js: a game controller of the standard layout to the controls of this frame. In a car the left stick steers,
// the right trigger is the gas, the left one the brake (and reverse), A the handbrake, Y gets in or out, Back puts the car
// on the road and X switches the view. On foot the left stick walks. The right stick looks. The map has no button here.

export const PAD = { DEAD: 0.15, LOOK_YAW: 2.6, LOOK_PITCH: 1.8 }; // the look speeds in radians a second, at full stick
const BUTTON = { handbrake: 0, camera: 2, use: 3, brake: 6, gas: 7, reset: 8 };

// An axis without its dead zone: nothing inside it, then from 0 at its edge to 1 at the end.
export function deadZone(v, dead = PAD.DEAD) {
  const a = Math.abs(v) || 0;
  return a <= dead ? 0 : Math.sign(v) * Math.min(1, (a - dead) / (1 - dead));
}

// The same for a stick as a whole, so that a slant is not squared off.
function stick(x = 0, y = 0) {
  const d = Math.hypot(x, y);
  if (!(d > PAD.DEAD)) return [0, 0];
  const k = deadZone(Math.min(1, d)) / d;
  return [x * k || 0, y * k || 0];
}

const browserPads = () => globalThis.navigator?.getGamepads?.() ?? [];

// `pads` is navigator.getGamepads, or what a test gives in its place.
export function createGamepad({ pads = browserPads } = {}) {
  const was = {};     // each button as it was at the last read
  const waiting = {}; // of each held control: let go by release(), and not yet seen at rest
  const names = ['steer', 'walk', 'gas', 'brake', 'handbrake'];

  const find = () => {
    try {
      for (const p of pads() ?? []) if (p && p.connected && p.mapping === 'standard') return p;
    } catch { /* the page is not allowed to ask */ }
    return null;
  };
  // What a held control gives now, or nothing while it waits to be let go.
  const held = (name, value) => {
    if (!value) waiting[name] = false;
    return waiting[name] ? 0 : value;
  };
  // 1 when the button went down since the last read.
  const press = (pad, name) => {
    const down = !!pad.buttons[BUTTON[name]]?.pressed, count = down && !was[name] ? 1 : 0;
    was[name] = down;
    return count;
  };

  return {
    // Let go of everything: a stick or trigger held now counts again only once it has been at rest.
    release() { for (const name of names) waiting[name] = true; },
    // The controls now, for a player in a car or on foot, after `dt` seconds; null with no controller.
    read(driving, dt = 1 / 60) {
      const pad = find();
      if (!pad) {
        for (const name in was) was[name] = false;
        for (const name of names) waiting[name] = false;
        return null;
      }
      const [lx = 0, ly = 0, rx = 0, ry = 0] = pad.axes;
      const value = name => { const v = pad.buttons[BUTTON[name]]?.value ?? 0; return v > 0.05 ? v : 0; }; // a worn trigger rests a little down
      const gas = held('gas', value('gas')), brake = held('brake', value('brake'));
      const hand = held('handbrake', pad.buttons[BUTTON.handbrake]?.pressed ? 1 : 0);
      const steer = held('steer', deadZone(lx));
      const [wx, wy] = stick(lx, ly), walking = held('walk', wx || wy ? 1 : 0);
      const [ax, ay] = stick(rx, ry), time = Math.min(Math.max(dt, 0), 0.1);
      return {
        moveX: driving ? steer : walking * wx || 0,
        moveZ: driving ? (brake ? -brake : gas) : walking * -wy || 0,
        handbrake: driving && !!hand,
        lookYaw: ax * PAD.LOOK_YAW * time || 0,
        lookPitch: -ay * PAD.LOOK_PITCH * time || 0,
        useCount: press(pad, 'use'), resetCount: press(pad, 'reset'), toggleCount: press(pad, 'camera'),
      };
    },
  };
}
