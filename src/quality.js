// quality.js: how hard the device is asked to work: the Smooth and Detailed profiles, and the render scale that follows the
// frame rate. Pure: no DOM, no three.js.

const MAX_PIXEL_RATIO = 2;

// pixelCap limits the drawing buffer. nearRadius is how many tiles around the player are full detail: 2 gives 5 x 5.
// paintPx is the side of a tile's ground-paint canvas in pixels, without its bleed.
// mapPx is the map picture's pixels per metre, for the minimap and the map screen's campus view.
// townPx is the longest side of the whole-town picture in pixels.
// parkedCars is the most parked cars drawn, and parkedPerTile the most a tile has.
// people is how many walk round the player, and near and mid how many of them may be drawn in those levels of detail.
// traffic is the most cars driving, and trafficRadius how far from the player they are, m. buses: the town buses, over
// and above those.
export const PROFILES = {
  smooth: { pixelCap: 1_200_000, nearRadius: 1, paintPx: 256, mapPx: 0.5, townPx: 2048, parkedCars: 150, parkedPerTile: 60, antialias: false, people: 25, near: 4, mid: 8, traffic: 10, trafficRadius: 180, buses: 1 },
  detailed: { pixelCap: 3_700_000, nearRadius: 2, paintPx: 512, mapPx: 1, townPx: 4096, parkedCars: 300, parkedPerTile: 120, antialias: true, people: 60, near: 12, mid: 20, traffic: 25, trafficRadius: 250, buses: 2 },
};

// Settings the world reads. main.js copies the profile's values here before the world is built.
export const quality = { nearRadius: PROFILES.detailed.nearRadius, paintPx: PROFILES.detailed.paintPx };

// A phone: a finger for a pointer, and a short screen side under 900 px (a tablet's is longer).
export function pickProfile({ coarsePointer, minScreen }) {
  return coarsePointer && minScreen < 900 ? 'smooth' : 'detailed';
}

// The profile in use for a quality choice ('auto', 'smooth' or 'detailed').
export function resolveProfile(choice, device) {
  return choice === 'auto' ? pickProfile(device) : choice;
}

// Drawing-buffer pixels per CSS pixel: the device's ratio, capped at 2 and by the profile's pixel cap, times the render
// scale.
export function pixelRatio(deviceRatio, width, height, pixelCap, scale = 1) {
  return Math.min(deviceRatio || 1, MAX_PIXEL_RATIO, Math.sqrt(pixelCap / (width * height))) * scale;
}

const MIN_SCALE = 0.6;
const DROP_ABOVE_MS = 22, RISE_BELOW_MS = 15;

// The render scale to use after frames that took frameMs on average.
export function nextRenderScale(scale, frameMs) {
  let next = scale;
  if (frameMs > DROP_ABOVE_MS) next = Math.max(MIN_SCALE, scale - 0.1);
  else if (frameMs < RISE_BELOW_MS) next = Math.min(1, scale + 0.05);
  return Math.round(next * 100) / 100;
}

const DECIDE_MS = 1000;       // decide at most this often
const HIDDEN_MS = 250;        // a longer frame means the tab was hidden
const EASY_MS = 18;           // frames this quick for a while earn a try one step up
const TRY_AFTER_MS = 10_000;  // that while
const MAX_WAIT_MS = 160_000;  // the longer wait for a scale that was too slow doubles up to this
const TRIAL_MS = 60_000;      // frames that turn slow within this long of a step up take it back
const NO_GAIN = 0.9;          // at the smallest scale, frames over this share of what they were are no quicker
const CHANGED = 0.2;          // a change of this share in the frame time is a clear one

// Decides when to apply nextRenderScale. frame(ms, busy) takes each frame's length, and whether tiles were loading or
// building during it, and returns the scale to draw at.
//
// A 60 Hz screen never shows a frame under 16.7 ms, so the rise rule alone would never bring the scale back after a slow
// spell: after TRY_AFTER_MS of easy frames it also tries one step up. A step up, of either kind, that turns out slow is
// undone.
//
// A scale that was too slow (a step up to it was taken back, or a run of drops began there) is tried again only after a
// longer wait, which doubles each time. The steps below it keep the short wait, so the way back after a slow spell stays
// quick however long that wait has grown. The wait never shrinks: noise near the limit would otherwise start the swinging
// again.
//
// Some frames are slow for a reason resolution cannot change (a battery saver holding the screen at 30 Hz, a slow
// processor). So after a run of drops the frame time at the smallest scale is compared with what it was before: if it is
// no quicker, the scale goes back and stays until the frame time changes clearly. Only the smallest scale is judged,
// because on a screen with whole refresh intervals one step can hide a real gain.
export function createScaler() {
  let scale = 1;
  let sum = 0, count = 0;   // the frames since the last decision
  let easy = 0;             // ms of easy frames since the scale last changed
  let wait = TRY_AFTER_MS;  // the wait for the scale that was too slow
  let ceiling = Infinity;   // that scale, until a step up to it lasts
  let since = Infinity;     // ms of counted frames since a step up was last taken back
  let trial = 0, before = 1; // ms a step up is still on trial for, and the scale it came from
  let from = 0, slow = 0;   // during a run of drops: the scale it started at and the frame time then. 0 is no run
  let stuck = 0;            // the frame time that dropping did not help; 0 when it may help

  const tooSlow = level => {
    ceiling = Math.min(ceiling, level);
    wait = Math.min(MAX_WAIT_MS, wait * 2);
  };

  return {
    frame(ms, busy) {
      if (busy || !(ms > 0) || ms > HIDDEN_MS) return scale;
      sum += ms; count++;
      if (sum < DECIDE_MS) return scale;
      const mean = sum / count, spent = sum;
      sum = 0; count = 0;
      if (stuck) {
        if (mean > EASY_MS && Math.abs(mean - stuck) <= stuck * CHANGED) return scale;
        stuck = 0;
      }
      if (from && scale === MIN_SCALE) { // the first frames at the smallest scale
        const back = from;
        from = 0;
        if (mean > DROP_ABOVE_MS && mean > slow * NO_GAIN) {
          stuck = mean;
          easy = 0;
          ceiling = Infinity; // it was not the scale that was too slow
          scale = back;
          return scale;
        }
      }
      since += spent;
      easy = mean <= EASY_MS ? easy + spent : 0;
      const onTrial = trial > 0;
      if (onTrial) {
        trial -= spent;
        if (trial <= 0 && mean <= DROP_ABOVE_MS && scale >= ceiling) ceiling = Infinity; // it lasted
      }
      let next = nextRenderScale(scale, mean);
      if (mean <= DROP_ABOVE_MS) from = 0;
      if (next < scale && onTrial) {
        tooSlow(scale);
        next = before;
        since = 0;
      } else if (next < scale) {
        if (!from) { from = scale; slow = mean; tooSlow(scale); } // a run of drops begins
        else slow = Math.max(slow, mean);                          // its first frames can be only partly slow
      } else if (next > scale && next >= ceiling && since < wait) {
        next = scale; // a step up was just taken back: hold here for now
      } else if (next === scale && scale < 1) {
        const up = Math.round(Math.min(1, scale + 0.05) * 100) / 100;
        if (easy >= (up >= ceiling ? wait : TRY_AFTER_MS)) next = up;
      }
      if (next !== scale) {
        trial = next > scale ? TRIAL_MS : 0;
        before = scale;
        scale = next;
        easy = 0;
      }
      return scale;
    },
  };
}
