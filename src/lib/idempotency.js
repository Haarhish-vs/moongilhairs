import "server-only";

// Remembers the result of a write for a short time, keyed by the client's Idempotency-Key, so a
// double tap / retry / concurrent request returns the first result instead of writing again.
// In-memory and per server instance; the UI also locks the Save button while a request is running.
const TTL_MS = 10 * 60 * 1000;
const store = (globalThis.__idempotency ??= new Map());

export function readKey(request) {
  const key = request.headers.get("idempotency-key");
  return key && /^[A-Za-z0-9-]{16,64}$/.test(key) ? key : null;
}

export async function once(scope, key, work) {
  const now = Date.now();
  for (const [k, v] of store) if (now - v.at > TTL_MS) store.delete(k);
  if (!key) return work();
  const id = `${scope}:${key}`;
  let entry = store.get(id);
  if (!entry) {
    entry = { at: now, promise: work() };
    store.set(id, entry);
    entry.promise.catch(() => store.delete(id)); // failures can be retried with the same key
  }
  return entry.promise;
}
