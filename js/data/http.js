// Small fetch wrapper shared by every API client: retries, backoff, timeouts.
// The fetch function can be injected, so the tests never hit the network.

export class HttpError extends Error {
  constructor(status, url, body) {
    super(`HTTP ${status} for ${url}`);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
    this.body = body;
  }
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * GET a URL and parse the JSON body.
 * Retries on network errors, 429 and 5xx with exponential backoff.
 * Statuses listed in `okStatuses` (e.g. openFDA's 404 = "no matches") return
 * `{ status, body }` instead of throwing.
 */
export async function getJson(url, {
  fetchImpl = globalThis.fetch,
  retries = 3,
  backoffMs = 750,
  timeoutMs = 30_000,
  headers = {},
  okStatuses = [],
  wait = sleep,
} = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetchImpl(url, { headers, signal: controller?.signal });
      const text = await res.text();
      let body = null;
      try { body = text ? JSON.parse(text) : null; } catch { body = text; }
      if (res.ok) return { status: res.status, body };
      if (okStatuses.includes(res.status)) return { status: res.status, body };
      lastError = new HttpError(res.status, url, body);
      if (res.status !== 429 && res.status < 500) throw lastError; // not retryable
    } catch (err) {
      if (err instanceof HttpError && err.status !== 429 && err.status < 500) throw err;
      lastError = err;
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (attempt < retries) await wait(backoffMs * 2 ** attempt);
  }
  throw lastError;
}
