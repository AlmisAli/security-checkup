// Tests for the outbound fetcher, against a local server. No internet involved.
// These cover the ways someone else's server can waste ours: a redirect chain,
// a redirect loop, a server that never answers, and a body with no end.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fetchLimited, FetchLimitError } from '../src/fetcher.js';

const big = 'x'.repeat(400 * 1024);
const server = createServer((req, res) => {
  if (req.url === '/ok') { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<h1>fine</h1>'); return; }
  if (req.url === '/hop1') { res.writeHead(302, { location: '/hop2' }); res.end(); return; }
  if (req.url === '/hop2') { res.writeHead(301, { location: '/ok' }); res.end(); return; }
  if (req.url === '/loop') { res.writeHead(302, { location: '/loop' }); res.end(); return; }
  if (req.url === '/offsite') { res.writeHead(302, { location: 'ftp://example.com/x' }); res.end(); return; }
  if (req.url === '/slow') { setTimeout(() => { res.writeHead(200); res.end('late'); }, 3000); return; }
  if (req.url === '/big') { res.writeHead(200, { 'content-type': 'text/html' }); res.end(big); return; }
  res.writeHead(404, { 'content-type': 'text/plain' }); res.end('nope');
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

let checks = 0;
const ok = (condition, message) => { assert.ok(condition, message); checks += 1; };
async function rejects(fn, code, label) {
  try {
    await fn();
  } catch (error) {
    ok(error instanceof FetchLimitError, `${label}: expected a FetchLimitError, got ${error && error.name}`);
    ok(error.code === code, `${label}: expected code ${code}, got ${error.code}`);
    return;
  }
  assert.fail(`${label}: expected it to fail`);
}

try {
  const plain = await fetchLimited(`${base}/ok`);
  ok(plain.status === 200, 'a normal page should come back');
  ok(plain.url === `${base}/ok`, 'the final url should be the address that answered');
  ok(plain.redirects === 0, 'a plain page follows no redirects');

  const chain = await fetchLimited(`${base}/hop1`, { readBody: true });
  ok(chain.status === 200, 'a two-hop redirect chain should resolve to the page');
  ok(chain.redirects === 2, `expected 2 redirects, saw ${chain.redirects}`);
  ok(chain.body.includes('fine'), 'the body of the final page should be read');

  await rejects(() => fetchLimited(`${base}/loop`, { maxRedirects: 3 }), 'redirects', 'redirect loop');
  await rejects(() => fetchLimited(`${base}/offsite`), 'scheme', 'redirect to another scheme');

  const started = Date.now();
  await rejects(() => fetchLimited(`${base}/slow`, { timeoutMs: 250 }), 'timeout', 'a server that never answers');
  ok(Date.now() - started < 2000, 'a slow server should be given up on quickly');

  const capped = await fetchLimited(`${base}/big`, { readBody: true, maxBytes: 4096 });
  ok(capped.truncated === true, 'an oversized body should be marked truncated');
  ok(capped.body.length <= 4096, 'an oversized body should be cut at the cap');

  const notFollowed = await fetchLimited(`${base}/hop1`, { follow: false });
  ok(notFollowed.status === 302, 'follow: false should show the redirect itself');
  ok(notFollowed.headers.get('location') === '/hop2', 'follow: false should expose the redirect target');

  await rejects(() => fetchLimited('file:///etc/passwd'), 'scheme', 'a non-web address');

  console.log(`net tests: ${checks} assertions passed`);
} finally {
  server.close();
}
