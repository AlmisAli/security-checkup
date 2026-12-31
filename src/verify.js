// Proof of control, so deeper checks only ever run against a domain the
// requester can actually prove they own.
//
// The code is derived from the domain and a server secret, so it needs no
// storage: the same code comes out every time, and only someone who controls
// the domain's DNS can publish it.

const encoder = new TextEncoder();

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function serverSecret(env = {}) {
  const fromEnv = (env && env.CHECKUP_SECRET) || (typeof process !== 'undefined' && process.env && process.env.CHECKUP_SECRET);
  return fromEnv || 'dev-only-insecure-secret';
}

export async function verifyToken(domain, secret) {
  const digest = await hmacHex(secret, `checkup-verify:${domain}`);
  return digest.slice(0, 32);
}

export function verificationRecord(domain, token) {
  return { name: `_checkup.${domain}`, type: 'TXT', value: `checkup-verify=${token}` };
}

/** True when the expected TXT record is live in DNS right now. */
export async function isVerified(domain, token, opts = {}) {
  const { txt } = await import('./dns.js');
  try {
    const res = await txt(`_checkup.${domain}`, { fetchImpl: opts.fetchImpl, timeoutMs: opts.timeoutMs });
    return res.records.some((r) => r.trim() === `checkup-verify=${token}`);
  } catch {
    return false;
  }
}
