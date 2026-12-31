// DNS-over-HTTPS lookups. No dependencies: works on Node 18+ and Cloudflare Workers.

export const DOH_ENDPOINT = 'https://cloudflare-dns.com/dns-query';

/**
 * One DoH query. Returns { status, authenticated, records }.
 * status 0 = NOERROR, 3 = NXDOMAIN. `authenticated` is the resolver's AD bit,
 * which Cloudflare only sets when it validated DNSSEC for the answer.
 */
export async function doh(name, type, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.timeoutMs || 6000;
  const endpoint = opts.endpoint || DOH_ENDPOINT;
  const url = `${endpoint}?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`;
  const res = await fetchImpl(url, {
    headers: { accept: 'application/dns-json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`DNS lookup for ${name} failed (${res.status})`);
  const body = await res.json();
  const answers = Array.isArray(body.Answer) ? body.Answer : [];
  return {
    status: typeof body.Status === 'number' ? body.Status : -1,
    authenticated: body.AD === true,
    records: answers.map((a) => String(a.data == null ? '' : a.data)),
  };
}

/** TXT records at a name, with the quoting the resolver adds stripped off. */
export async function txt(name, opts = {}) {
  const res = await doh(name, 'TXT', opts);
  return { ...res, records: res.records.map(joinTxtChunks) };
}

/** RFC 1035 lets a long TXT record arrive as several quoted chunks; glue them. */
export function joinTxtChunks(value) {
  return value
    .replace(/"\s+"/g, '')
    .replace(/^"/, '')
    .replace(/"$/, '')
    .trim();
}
