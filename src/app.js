// HTTP handler. One function, so the same code runs on Cloudflare Workers
// (export default { fetch }) and on Node (see src/dev.mjs).

import { runChecks, normalizeDomain, InputError } from './checks.js';
import { buildReport } from './score.js';
import { runDeepChecks } from './deep.js';
import { serverSecret, verifyToken, verificationRecord, isVerified } from './verify.js';
import { renderHome, renderReport, renderVerify, renderError, renderText } from './render.js';
import { BACKGROUND_JS } from './background.js';

const CACHE_TTL_MS = 10 * 60 * 1000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 30;

const cache = new Map(); // domain -> { at, report }
const buckets = new Map(); // client -> { at, count }

const SECURITY_HEADERS = {
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
};

function respond(body, status = 200, extra = {}) {
  return new Response(body, {
    status,
    headers: { ...SECURITY_HEADERS, 'content-type': 'text/html; charset=utf-8', ...extra },
  });
}

function clientKey(request) {
  return request.headers.get('cf-connecting-ip')
    || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim()
    || 'unknown';
}

function rateLimited(request) {
  const key = clientKey(request);
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || now - bucket.at > RATE_WINDOW_MS) {
    buckets.set(key, { at: now, count: 1 });
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_MAX;
}

async function getReport(domain) {
  const hit = cache.get(domain);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return { report: hit.report, cached: true };
  const raw = await runChecks(domain);
  const report = buildReport(raw);
  cache.set(domain, { at: Date.now(), report });
  if (cache.size > 500) {
    const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 100);
    oldest.forEach(([key]) => cache.delete(key));
  }
  return { report, cached: false };
}

export async function handle(request, env = {}) {
  const url = new URL(request.url);

  if (url.pathname === '/healthz') return new Response('ok', { headers: { 'content-type': 'text/plain' } });
  if (url.pathname === '/bg.js') {
    return new Response(BACKGROUND_JS, {
      headers: { ...SECURITY_HEADERS, 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=86400' },
    });
  }
  if (url.pathname === '/' && (request.method === 'GET' || request.method === 'HEAD')) {
    return respond(renderHome({ value: url.searchParams.get('domain') || '' }));
  }
  if (url.pathname === '/verify' || url.pathname === '/deep') {
    return handleVerified(request, url, env);
  }
  if (url.pathname !== '/check') {
    return respond(renderError('That page does not exist.').html, 404);
  }

  const raw = url.searchParams.get('domain') || '';
  const format = (url.searchParams.get('format') || 'html').toLowerCase();
  const wantsJson = format === 'json';

  if (!raw.trim()) {
    return wantsJson
      ? new Response(JSON.stringify({ error: 'Enter a domain name, like example.org.' }), { status: 400, headers: { 'content-type': 'application/json' } })
      : respond(renderHome({ error: 'Enter a domain name, like example.org.' }).html, 400);
  }

  if (rateLimited(request)) {
    const message = 'Too many checkups from this connection in a short time. Try again in a few minutes.';
    return wantsJson
      ? new Response(JSON.stringify({ error: message }), { status: 429, headers: { 'content-type': 'application/json' } })
      : respond(renderError(message, 429).html, 429);
  }

  let result;
  try {
    result = await getReport(raw);
  } catch (error) {
    const message = error instanceof InputError
      ? error.message
      : 'We could not finish that check. That usually means the domain does not exist, or the site is unreachable right now.';
    const status = error instanceof InputError ? 400 : 502;
    return wantsJson
      ? new Response(JSON.stringify({ error: message }), { status, headers: { 'content-type': 'application/json' } })
      : respond(renderError(message, status).html, status);
  }

  const { report, cached } = result;
  if (format === 'json') {
    return new Response(JSON.stringify({ ...report, cached }, null, 2), {
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60' },
    });
  }
  if (format === 'txt' || format === 'text') {
    return new Response(renderText(report), {
      headers: { ...SECURITY_HEADERS, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=60' },
    });
  }
  return respond(renderReport(report), 200, { 'cache-control': 'public, max-age=60' });
}

async function handleVerified(request, url, env) {
  const raw = url.searchParams.get('domain') || '';
  let domain;
  try {
    domain = normalizeDomain(raw);
  } catch (error) {
    return respond(renderError(error.message).html, 400);
  }

  const secret = serverSecret(env);
  const token = await verifyToken(domain, secret);
  const record = verificationRecord(domain, token);

  if (url.pathname === '/verify') {
    if (url.searchParams.get('check') !== '1') return respond(renderVerify({ domain, token, record }));
    const verified = await isVerified(domain, token);
    return respond(renderVerify({ domain, token, record, checked: true, verified }));
  }

  // /deep: the token in the URL is the proof; it can only exist if someone
  // published it in the domain's DNS.
  const supplied = url.searchParams.get('token') || '';
  if (supplied !== token || !(await isVerified(domain, token))) {
    return respond(renderError('That verification link is not valid for this domain. Start from the verify page.').html, 403);
  }
  const base = buildReport(await runChecks(domain));
  const deep = await runDeepChecks(domain);
  const combined = buildReport({ ...base, findings: [...base.findings, ...deep] });
  return respond(renderReport(combined), 200, { 'cache-control': 'no-store' });
}

export default { fetch: (request, env) => handle(request, env) };
