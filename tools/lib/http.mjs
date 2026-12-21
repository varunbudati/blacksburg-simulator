export const USER_AGENT = 'campus-map-bake/1.0';
const RETRY_STATUS = new Set([429, 502, 503, 504]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// policy: { attempts, firstPauseMs, maxPauseMs, timeoutMs, validate? }. The pause grows by half each time.
// validate(buffer) may throw to mark a 200 response as a failure; it is then retried like a network error.
export async function fetchWithRetry(url, options = {}, policy) {
  const { attempts, firstPauseMs, maxPauseMs, timeoutMs } = policy;
  let pause = firstPauseMs;
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let retry = true;
    try {
      const res = await fetch(url, {
        ...options,
        headers: { 'User-Agent': USER_AGENT, ...(options.headers || {}) },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        const body = Buffer.from(await res.arrayBuffer());
        if (policy.validate) policy.validate(body);
        return body;
      }
      lastError = new Error(`HTTP ${res.status} ${res.statusText} from ${new URL(url).host}`);
      lastError.status = res.status;
      retry = RETRY_STATUS.has(res.status);
    } catch (err) {
      lastError = new Error(`request failed: ${err.cause?.code || err.name}: ${err.message}`);
    }
    if (!retry || attempt === attempts) break;
    console.log(`  attempt ${attempt} of ${attempts} failed (${lastError.message}); retrying in ${Math.round(pause / 1000)} s`);
    await sleep(pause);
    pause = Math.min(Math.round(pause * 1.5), maxPauseMs);
  }
  throw lastError;
}
