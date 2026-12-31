// Outbound HTTP with hard limits. Everything this site fetches is someone
// else's server, so every request gets a deadline, redirects are counted and
// followed by hand, and a response body is never read past a byte cap.

export const DEFAULT_TIMEOUT_MS = 8000;
export const DEFAULT_MAX_REDIRECTS = 4;
export const DEFAULT_MAX_BYTES = 256 * 1024;

export class FetchLimitError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'FetchLimitError';
    this.code = code; // timeout | redirects | scheme | network
  }
}

function toLimitError(error) {
  if (error instanceof FetchLimitError) return error;
  const name = error && error.name;
  if (name === 'TimeoutError' || name === 'AbortError') return new FetchLimitError('timed out', 'timeout');
  return new FetchLimitError((error && error.message) || 'request failed', 'network');
}

function cancelBody(res) {
  if (res && res.body && typeof res.body.cancel === 'function') {
    try { return res.body.cancel(); } catch { /* already consumed or locked */ }
  }
  return undefined;
}

async function readCapped(res, maxBytes) {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const text = await res.text();
    return { text: text.slice(0, maxBytes), truncated: text.length > maxBytes };
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      text += decoder.decode(value, { stream: true });
      if (bytes >= maxBytes) {
        try { await reader.cancel(); } catch { /* ignore */ }
        return { text: text.slice(0, maxBytes), truncated: true };
      }
    }
  } finally {
    try { reader.releaseLock(); } catch { /* ignore */ }
  }
  text += decoder.decode();
  return { text, truncated: false };
}

/**
 * Fetch a URL with a per-hop deadline, a deadline for the whole chain, a
 * redirect budget, and an optional body cap.
 *
 * Returns { status, headers, url, redirects, body, truncated }. `url` is the
 * address that actually answered, which is what the report shows as the final
 * page. Pass follow: false to see a redirect instead of following it.
 */
export async function fetchLimited(url, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT_MS;
  const maxRedirects = opts.maxRedirects == null ? DEFAULT_MAX_REDIRECTS : opts.maxRedirects;
  const maxBytes = opts.maxBytes == null ? DEFAULT_MAX_BYTES : opts.maxBytes;
  const follow = opts.follow !== false;
  const deadline = Date.now() + (opts.totalTimeoutMs || timeoutMs * (maxRedirects + 1));

  let current;
  try {
    current = new URL(url);
  } catch {
    throw new FetchLimitError('not a valid address', 'scheme');
  }

  let redirects = 0;
  for (;;) {
    if (current.protocol !== 'https:' && current.protocol !== 'http:') {
      throw new FetchLimitError(`refusing to fetch a ${current.protocol} address`, 'scheme');
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new FetchLimitError('timed out', 'timeout');

    let res;
    try {
      res = await fetchImpl(current.toString(), {
        method: opts.method || 'GET',
        headers: opts.headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(Math.min(timeoutMs, remaining)),
      });
    } catch (error) {
      throw toLimitError(error);
    }

    const location = res.headers.get('location');
    if (follow && res.status >= 300 && res.status < 400 && location) {
      await cancelBody(res);
      if (redirects >= maxRedirects) throw new FetchLimitError(`more than ${maxRedirects} redirects`, 'redirects');
      redirects += 1;
      let next;
      try {
        next = new URL(location, current);
      } catch {
        throw new FetchLimitError('redirect to an address that makes no sense', 'redirects');
      }
      current = next;
      continue;
    }

    const out = { status: res.status, headers: res.headers, url: current.toString(), redirects, body: null, truncated: false };
    if (opts.readBody) {
      const { text, truncated } = await readCapped(res, maxBytes);
      out.body = text;
      out.truncated = truncated;
    } else {
      await cancelBody(res);
    }
    return out;
  }
}
