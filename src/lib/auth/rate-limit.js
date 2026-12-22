import "server-only";

// In-memory limiter (per server instance). Good for a single Node server;
// for multi-instance/serverless hosting back this with a shared store.
const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;
const store = (globalThis.__loginAttempts ??= new Map());

function entry(key) {
  const now = Date.now();
  const e = store.get(key);
  if (!e || e.resetAt <= now) {
    const fresh = { count: 0, resetAt: now + WINDOW_MS };
    store.set(key, fresh);
    return fresh;
  }
  return e;
}

/** @returns {{limited:boolean, retryAfter:number}} */
export function checkLimit(key) {
  const e = entry(key);
  return { limited: e.count >= MAX_FAILURES, retryAfter: Math.ceil((e.resetAt - Date.now()) / 1000) };
}
export function recordFailure(key) { entry(key).count += 1; }
export function clearFailures(key) { store.delete(key); }
