// quality.js: how hard the device is asked to work.

const MAX_PIXEL_RATIO = 2;

// Settings the world reads. nearRadius is how many tiles around the player are full detail: 2 gives 5 x 5. paintPx is the
// side of a tile's ground-paint canvas in pixels, without its bleed. Task 11 sets nearRadius 1 and paintPx 256 on Smooth.
export const quality = { nearRadius: 2, paintPx: 512 };

// The device pixel ratio, capped at 2 so a very dense phone screen does not draw four times the pixels.
export function pixelRatio() {
  return Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
}

// The profile in use for a quality choice. Until the two profiles exist, everything runs as 'detailed'.
export function profileFor(/* quality */) {
  return 'detailed';
}
