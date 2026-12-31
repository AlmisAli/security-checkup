// Regenerates the saved check results in test/fixtures/.
//
// The offline tests read these instead of touching real websites, so a site
// changing its DNS overnight cannot turn a green build red. When a change to
// the checks is meant to change a score, run this deliberately and commit the
// new fixtures with the code change.
//
//   node test/fixtures/make.mjs
//
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { runChecks } from '../../src/checks.js';
import { buildReport } from '../../src/score.js';

const here = dirname(fileURLToPath(import.meta.url));
const domains = process.argv.slice(2);
const targets = domains.length ? domains : ['example.com', 'ottawa-food-bank.example', 'wikipedia.org'];

for (const domain of targets) {
  const raw = await runChecks(domain);
  delete raw.durationMs;
  // A fixed timestamp keeps the rendered report identical on every run.
  raw.checkedAt = '2026-01-01T00:00:00.000Z';
  const report = buildReport(raw);
  const fixture = {
    domain,
    note: 'Captured check output, replayed by test/offline.mjs. No network at test time.',
    raw,
    golden: {
      score: report.summary.score,
      counts: report.summary.counts,
      statuses: Object.fromEntries(report.findings.map((f) => [f.id, f.status])),
    },
  };
  const file = join(here, `${domain.replace(/[^a-z0-9.-]/gi, '_')}.json`);
  await writeFile(file, `${JSON.stringify(fixture, null, 2)}\n`);
  console.log(`wrote ${file} (score ${fixture.golden.score})`);
}
