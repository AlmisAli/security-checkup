// Rate limiting that holds on Cloudflare. The in-memory counter this replaced
// lived in one isolate, and Cloudflare runs many of them, so a client could get
// a fresh allowance by landing on a different one. A Durable Object keyed by the
// client keeps a single count, and its storage outlives the isolate.

export class RateLimiter {
  constructor(state) {
    this.state = state;
    this.bucket = null;
  }

  async fetch(request) {
    let payload = {};
    try { payload = await request.json(); } catch { /* defaults below */ }
    const limit = Number(payload.limit) > 0 ? Number(payload.limit) : 30;
    const windowMs = Number(payload.windowMs) > 0 ? Number(payload.windowMs) : 600000;
    const now = Date.now();

    if (!this.bucket) this.bucket = (await this.state.storage.get('bucket')) || null;
    if (!this.bucket || now - this.bucket.at > windowMs) this.bucket = { at: now, count: 0 };
    this.bucket.count += 1;
    await this.state.storage.put('bucket', this.bucket);

    return Response.json({
      limited: this.bucket.count > limit,
      count: this.bucket.count,
      resetAt: this.bucket.at + windowMs,
    });
  }
}

/** Who is asking: the address Cloudflare saw, then the proxy header, then a bucket for everyone else. */
export function clientKey(request) {
  return request.headers.get('cf-connecting-ip')
    || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim()
    || 'unknown';
}

// Local development has no Durable Object, and neither does a broken binding.
// Keep a per-process counter so `npm run dev` still behaves sensibly.
const memory = new Map();

function memoryLimited(key, limit, windowMs) {
  const now = Date.now();
  const bucket = memory.get(key);
  if (!bucket || now - bucket.at > windowMs) {
    memory.set(key, { at: now, count: 1 });
    if (memory.size > 5000) {
      for (const [k, v] of memory) if (now - v.at > windowMs) memory.delete(k);
    }
    return false;
  }
  bucket.count += 1;
  return bucket.count > limit;
}

/**
 * True when this client has used up its allowance. Falls back to the in-memory
 * counter when the Durable Object is unavailable, so a limiter outage never
 * takes the checkup down with it.
 */
export async function checkRateLimit(request, env, options = {}) {
  const limit = options.limit || 30;
  const windowMs = options.windowMs || 600000;
  const key = clientKey(request);

  const binding = env && env.RATE_LIMITER;
  if (binding && typeof binding.idFromName === 'function') {
    try {
      const stub = binding.get(binding.idFromName(key));
      const res = await stub.fetch('https://rate-limiter.internal/check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ limit, windowMs }),
      });
      const data = await res.json();
      return data.limited === true;
    } catch { /* fall through to the local counter */ }
  }

  return memoryLimited(key, limit, windowMs);
}
