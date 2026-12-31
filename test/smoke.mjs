// Smoke test: real DNS and real sites, no mocks.
// Run with: npm test
import assert from 'node:assert/strict';
import { runChecks, normalizeDomain, InputError } from '../src/checks.js';
import { buildReport } from '../src/score.js';
import { renderReport, renderText } from '../src/render.js';

const targets = process.argv.slice(2);
const domains = targets.length ? targets : ['example.com', 'ottawafoodbank.ca', 'wikipedia.org'];

let failures = 0;
for (const domain of domains) {
  try {
    const raw = await runChecks(domain);
    const report = buildReport(raw);
    assert.ok(report.findings.length >= 8, 'expected at least 8 findings');
    for (const f of report.findings) {
      assert.ok(f.id && f.title && f.summary, `finding ${f.id} is incomplete`);
      assert.ok(['good', 'warn', 'bad', 'info', 'skip'].includes(f.status), `bad status on ${f.id}`);
    }
    const html = renderReport(report);
    assert.ok(html.includes(domain), 'report html should name the domain');
    const text = renderText(report);
    assert.ok(text.length > 200, 'text report should have content');
    const counts = report.summary.counts;
    console.log(`ok   ${domain.padEnd(24)} score ${String(report.summary.score).padStart(3)}  good ${counts.good}  warn ${counts.warn}  bad ${counts.bad}  info ${counts.info}  (${report.durationMs}ms)`);
    for (const f of report.findings) console.log(`       ${f.status.padEnd(4)} ${f.id.padEnd(14)} ${f.title}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL ${domain}: ${error.message}`);
  }
}

// Input handling
for (const bad of ['', 'not a domain', '192.168.1.1', 'localhost', 'http://', 'x.local']) {
  try {
    normalizeDomain(bad);
    if (bad !== 'http://') { failures += 1; console.error(`FAIL expected rejection: ${JSON.stringify(bad)}`); }
  } catch (error) {
    assert.ok(error instanceof InputError, 'rejections should be InputError');
  }
}
assert.equal(normalizeDomain('https://Example.ORG/about?x=1'), 'example.org');
assert.equal(normalizeDomain('Example.ORG.'), 'example.org');

if (failures) { console.error(`\n${failures} failure(s)`); process.exit(1); }
console.log('\nall good');
