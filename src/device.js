// device.js: which look a visit starts in when nobody has said, and the note that keeps a machine which cannot manage
// Realistic out of it: no crash, exception, lost context or shader error may bring a person back to the same failure for ever.
// No three.js; only probeDevice touches the page; the storage and the browser's locks are handed in.
//
// The note, in localStorage: { trying, skip, fails, slow }.
//   trying     the tabs that are trying Realistic: asked for, not yet played for 3 minutes, and neither left nor hidden.
//              A tab in the list that is no longer alive died: no word was had from it
//   skip       'lost', 'shader' or 'error' (an exception while starting): what stopped the last visit; or 'stay', a
//              quality button pressed in the Classic that a failure gave. The next visit is Classic
//   fails      crashes and failures, 2 at most; at 2 the look stays Classic until a look button is pressed
//   slow       visits on which Realistic was slow, 2 at most

export const NOTE_KEY = 'blacksburg-simulator-start';

const LOOKS = ['classic', 'realistic'];
const EMPTY = { trying: [], skip: null, fails: 0, slow: 0 };
const WORST = 2;                  // where fails and slow stop
const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render/i;
const LITTLE_MEMORY_GB = 2;
const SLOW_MS = 40, SLOW_OVER_MS = 20_000;
const TRIED_MS = 180_000;         // this much play: the look works here, and the failures are forgotten
const BACK_MS = 5000;             // a phone takes the context of a hidden page, and may say so only once it is back
const EARLY_MS = 60_000;          // a context lost this soon after ready is counted
const AWAY_MS = 2000;             // a longer frame was a hidden tab, not play

// True for a failure to fetch something: no fault of the look.
export const isDownload = e => !!(e?.download || e?.stale) || /dynamically imported module|importing a module script/i.test(e?.message ?? '');

// A name for this tab, held as a lock for as long as the tab lives (one that crashes lets go of it), and the names of
// the tabs alive now. A browser without locks knows of no other tab.
export async function tabsAlive(locks, tab = Math.random().toString(36).slice(2)) {
  const prefix = `${NOTE_KEY}:`;
  try {
    await new Promise((held, refused) => {
      locks.request(prefix + tab, () => { held(); return new Promise(() => {}); }).catch(refused);
    });
    const { held } = await locks.query();
    return { tab, alive: held.filter(l => l.name.startsWith(prefix)).map(l => l.name.slice(prefix.length)) };
  } catch {
    return { tab, alive: [] };
  }
}

// What this machine says of itself: { caveat, renderer, memory }. caveat: the browser would only draw it the slow way.
export function probeDevice(doc, nav) {
  const context = attributes => doc.createElement('canvas').getContext('webgl2', attributes);
  const good = context({ failIfMajorPerformanceCaveat: true, powerPreference: 'high-performance' });
  const gl = good || context();
  let renderer = '';
  if (gl) {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext(); // a browser allows only a few at once
  }
  return { caveat: !good, renderer, memory: nav.deviceMemory };
}

const weak = ({ caveat, renderer, memory }) => caveat || SOFTWARE.test(renderer) || memory <= LITTLE_MEMORY_GB;

// The look for a visit whose address names none, and the note as this visit leaves it.
// -> { style, quality: null | 'smooth', why: null | 'weak' | 'failed' | 'slow', note }
export function firstStyle(probe, note, stored, alive = []) {
  const last = { ...EMPTY, ...note };
  const trying = Array.isArray(last.trying) ? last.trying : [];
  const died = trying.some(id => !alive.includes(id));
  const after = { ...last, trying: trying.filter(id => alive.includes(id)), skip: null, fails: Math.min(WORST, last.fails + (died ? 1 : 0)) };
  const give = (style, why = null, quality = null) => ({ style, quality, why, note: after });
  if (died || last.skip || after.fails >= WORST) return give('classic', 'failed');
  if (LOOKS.includes(stored?.style)) return give(stored.style);
  if (weak(probe)) return give('classic', 'weak');
  if (after.slow >= WORST) return give('classic', 'slow');
  const qualityChosen = stored?.quality === 'smooth' || stored?.quality === 'detailed';
  if (after.slow && !qualityChosen) return give('realistic', 'slow', 'smooth');
  return give('realistic');
}

// True when 20 s or more of frames have a median over 40 ms.
export function isSlow(frameTimes) {
  let sum = 0;
  for (const ms of frameTimes) sum += ms;
  if (sum < SLOW_OVER_MS) return false;
  return [...frameTimes].sort((a, b) => a - b)[frameTimes.length >> 1] > SLOW_MS;
}

function readNote(storage) {
  try { return { ...EMPTY, ...JSON.parse(storage().getItem(NOTE_KEY)) }; } catch { return { ...EMPTY }; }
}

// An empty note is taken away. False when storage is refused.
function writeNote(storage, note) {
  try {
    if (note.trying?.length || note.skip || note.fails || note.slow) storage().setItem(NOTE_KEY, JSON.stringify(note));
    else storage().removeItem(NOTE_KEY);
    return true;
  } catch { return false; }
}

// A press of one of the two look buttons on the start screen: whatever was held against Realistic is forgotten.
export function clearNote(storage) {
  writeNote(storage, EMPTY);
}

const SAY = {
  failed: 'The Realistic look did not work here, so this is the Classic look. The Realistic button tries it again.',
  slow: 'The Realistic look was slow here, so this is the Classic look. The Realistic button turns it on again.',
  smooth: 'The Realistic look was slow here, so this visit uses Smooth quality.',
};

// One visit. storage() gives localStorage (asking for it can throw), stored is the kept choice, search the address's query,
// tab and alive are tabsAlive's, hidden says that the page is not on screen now.
export function createStart({ storage, probe, stored, search, tab = '', alive = [], hidden = false, now = () => performance.now() }) {
  const addressed = LOOKS.includes(new URLSearchParams(search).get('style'));
  const decided = firstStyle(probe, readNote(storage), stored, alive);
  writeNote(storage, decided.note);
  const chosen = addressed || LOOKS.includes(stored?.style);

  let real = false;       // Realistic is being loaded or shown
  let over = false;       // this visit has failed: nothing more is noted
  let readyAt = null;
  let played = 0, tried = false; // tried: nothing that happens to the tab now is counted as the start's
  let away = hidden, backAt = -Infinity;
  let times = [], timed = 0; // frames for isSlow, until they have been judged
  const change = patch => {
    const note = readNote(storage);
    return writeNote(storage, { ...note, ...patch(note) });
  };
  const others = note => (Array.isArray(note.trying) ? note.trying.filter(id => id !== tab) : []);
  const mark = () => { if (real && !over && !tried && !away) change(n => ({ trying: [...others(n), tab] })); };
  const unmark = () => { if (real) change(n => ({ trying: others(n) })); };
  const finish = () => { unmark(); tried = true; };

  return {
    style: decided.style, // unless the address names one
    quality: decided.quality,
    addressed,
    // What to tell the person, given the profile the quality choice alone would give and that choice; null for nothing.
    message(profile, quality = 'auto') {
      if (addressed || decided.why === null || decided.why === 'weak') return null;
      if (decided.quality) return quality !== 'auto' || profile === decided.quality ? null : SAY.smooth;
      return SAY[decided.why];
    },
    // A quality button is pressed, which starts the page again: in the look on the screen, not in the one that failed.
    stay() { if (decided.why === 'failed') change(() => ({ skip: 'stay' })); },
    // Realistic is about to be asked for.
    begin() {
      real = true;
      mark();
    },
    // It could not be downloaded, and the game goes on in Classic.
    gaveUp() { unmark(); real = false; },
    // The tab is closed or left: not a crash. A crashed tab gets no word in.
    leaving() { unmark(); },
    // The page goes out of sight, where a phone may end it to free memory, and comes back.
    away() { away = true; unmark(); },
    back() { away = false; backAt = now(); mark(); },
    ready() { readyAt = now(); },
    // A context lost ('lost'), a shader that would not link ('shader') or an exception while starting ('error'). Null when
    // it does not count against Realistic; otherwise { kept }, false when storage refused the note.
    crashed(kind) {
      if (!real || over) return null;
      if (kind === 'error' && readyAt !== null) return null;
      if (kind === 'lost' && (away || now() - backAt < BACK_MS || (readyAt !== null && now() - readyAt > EARLY_MS))) {
        finish(); // the picture is gone, and not by the look's doing
        return null;
      }
      over = true;
      return { kept: change(n => ({ trying: others(n), skip: kind, fails: Math.min(WORST, n.fails + 1) })) };
    },
    // Where to go after a crash: the address's own look must not bring the failure back. `kept`: the note will see to it.
    safeUrl(href, kept) {
      const url = new URL(href);
      if (kept) url.searchParams.delete('style');
      else url.searchParams.set('style', 'classic');
      return url.href;
    },
    // A frame of play took `ms`; `busy`: tiles were loading or building during it, so it says nothing about speed.
    frame(ms, busy) {
      if (!real || over || !(ms > 0) || ms > AWAY_MS) return;
      played += ms;
      if (!tried && played >= TRIED_MS) {
        finish();
        change(() => ({ fails: 0 }));
      }
      if (chosen || busy || !times) return;
      times.push(ms);
      timed += ms;
      if (timed < SLOW_OVER_MS) return;
      if (isSlow(times)) change(n => ({ slow: Math.min(WORST, n.slow + 1) }));
      times = null;
    },
  };
}
