// Offline tests. These replay saved check results from test/fixtures/, so the
// suite passes or fails on this code alone: no DNS lookups, no fetching someone
// else's website, nothing that changes because a real domain changed overnight.
//
// The live smoke test still exists for when you want to see real output:
//   npm run test:live
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { normalizeDomain, InputError } from '../src/checks.js';
import { buildReport } from '../src/score.js';
import { renderReport, renderText, renderHome, renderError } from '../src/render.js';
import { checkRateLimit } from '../src/ratelimit.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(here, 'fixtures');
const VALID_STATUS = ['good', 'warn', 'bad', 'info', 'skip'];

let checks = 0;
function ok(condition, message) {
  assert.ok(condition, message);
  checks += 1;
}

// ---------------------------------------------------------------- saved reports

const files = (await readdir(fixturesDir)).filter((name) => name.endsWith('.json')).sort();
ok(files.length >= 3, 'expected at least three saved fixtures (run node test/fixtures/make.mjs)');

for (const file of files) {
  const fixture = JSON.parse(await readFile(join(fixturesDir, file), 'utf8'));
  const label = fixture.domain || file;
  const report = buildReport(fixture.raw);

  ok(report.findings.length >= 8, `${label}: expected at least 8 findings, got ${report.findings.length}`);
  ok(report.summary.score === fixture.golden.score, `${label}: score changed from ${fixture.golden.score} to ${report.summary.score}`);
  for (const key of Object.keys(fixture.golden.counts)) {
    ok(report.summary.counts[key] === fixture.golden.counts[key], `${label}: ${key} count changed from ${fixture.golden.counts[key]} to ${report.summary.counts[key]}`);
  }

  const statuses = Object.fromEntries(report.findings.map((f) => [f.id, f.status]));
  for (const [id, status] of Object.entries(fixture.golden.statuses)) {
    ok(statuses[id] === status, `${label}: finding ${id} changed from ${status} to ${statuses[id]}`);
  }

  for (const finding of report.findings) {
    ok(Boolean(finding.id && finding.title && finding.summary), `${label}: a finding is missing a title or summary`);
    ok(VALID_STATUS.includes(finding.status), `${label}: ${finding.id} has an unknown status ${finding.status}`);
  }

  const html = renderReport(report);
  ok(html.includes(fixture.domain), `${label}: the report html should name the domain`);
  ok(!html.includes('undefined') && !html.includes('NaN'), `${label}: report html leaked undefined or NaN`);
  ok(!/<script(?![^>]*src=)/i.test(html), `${label}: report html should not contain inline script`);

  const text = renderText(report);
  ok(text.length > 200, `${label}: the text report looks too short`);
  ok(text.includes(fixture.domain), `${label}: the text report should name the domain`);

  console.log(`ok   ${label.padEnd(24)} score ${String(report.summary.score).padStart(3)}  ${report.findings.length} findings`);
}

// ---------------------------------------------------------------- input handling

const rejected = ['', 'not a domain', '192.168.1.1', 'localhost', 'x.local', 'http://'];
for (const bad of rejected) {
  let threw = null;
  try { normalizeDomain(bad); } catch (error) { threw = error; }
  ok(threw instanceof InputError, `${JSON.stringify(bad)} should be rejected as input`);
}

ok(normalizeDomain('Example.COM') === 'example.com', 'domains should be lowercased');
ok(normalizeDomain('https://example.com/path') === 'example.com', 'a pasted URL should be reduced to the domain');
ok(normalizeDomain('example.com.') === 'example.com', 'a trailing root dot should be dropped');

// ---------------------------------------------------------------- pages

const home = renderHome({});
ok(home.includes('form') && home.includes('/bg.js'), 'the home page should render its form and background script');
ok(!/<script(?![^>]*src=)/i.test(home), 'the home page should not contain inline script');

const errorPage = renderError('Too many checkups from this connection.', 429).html;
ok(errorPage.includes('Too many checkups'), 'the error page should show the message it was given');

// ---------------------------------------------------------------- rate limiting

function fakeRequest(ip) {
  return new Request('https://checkup.test/check?domain=example.com', { headers: { 'cf-connecting-ip': ip } });
}

const options = { limit: 2, windowMs: 60000 };

// No Durable Object bound (local dev): the in-memory counter still applies.
const first = await checkRateLimit(fakeRequest('203.0.113.10'), {}, options);
const second = await checkRateLimit(fakeRequest('203.0.113.10'), {}, options);
const third = await checkRateLimit(fakeRequest('203.0.113.10'), {}, options);
ok(first === false && second === false && third === true, 'the fallback limiter should allow two and block the third');

// A different client gets its own allowance.
const other = await checkRateLimit(fakeRequest('203.0.113.11'), {}, options);
ok(other === false, 'each client should get its own allowance');

// A bound Durable Object is used when it answers.
const answeringEnv = {
  RATE_LIMITER: {
    idFromName: (name) => name,
    get: () => ({ fetch: async () => Response.json({ limited: true, count: 99 }) }),
  },
};
ok(await checkRateLimit(fakeRequest('203.0.113.12'), answeringEnv, options) === true, 'the Durable Object answer should be used');

// If the object throws, the request is still served rather than failing closed.
const brokenEnv = {
  RATE_LIMITER: {
    idFromName: (name) => name,
    get: () => ({ fetch: async () => { throw new Error('object unavailable'); } }),
  },
};
const survived = await checkRateLimit(fakeRequest('203.0.113.13'), brokenEnv, options);
ok(survived === false, 'a broken limiter should fall back instead of blocking everyone');

console.log(`\noffline tests: ${checks} assertions passed`);
