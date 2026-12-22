// Browser-side helper for the customer API (consistent { ok, data | error } responses).
export class ApiRequestError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export async function apiFetch(url, options = {}) {
  let res;
  try {
    res = await fetch(url, { cache: "no-store", ...options });
  } catch (e) {
    if (e.name === "AbortError") throw e;
    throw new ApiRequestError(0, "NETWORK", "Network error. Check your connection and try again.");
  }
  // Full reload on purpose: clears client state when the session has expired.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  if (res.status === 401 && typeof window !== "undefined") window.location.assign("/login");
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.ok) {
    const err = body?.error;
    throw new ApiRequestError(res.status, err?.code ?? "ERROR", err?.message ?? "Something went wrong", err?.fields);
  }
  return body.data;
}
