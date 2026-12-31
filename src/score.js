// Turning findings into a score and a priority list. Kept separate from the
// checks so the wording and the weights can change without touching the probes.

const WEIGHT = { bad: 10, warn: 4, info: 0, good: 0, skip: 0 };
const AREA_ORDER = { email: 0, website: 1, domain: 2 };

export function summarize(report) {
  const findings = report.findings || [];
  const counts = { good: 0, warn: 0, bad: 0, info: 0, skip: 0 };
  for (const f of findings) counts[f.status] = (counts[f.status] || 0) + 1;

  const scored = findings.filter((f) => f.status === 'bad' || f.status === 'warn');
  const penalty = scored.reduce((sum, f) => sum + (WEIGHT[f.status] || 0), 0);
  const score = Math.max(0, 100 - penalty);

  const priority = [...scored].sort((a, b) => {
    const byStatus = (WEIGHT[b.status] || 0) - (WEIGHT[a.status] || 0);
    if (byStatus !== 0) return byStatus;
    return (AREA_ORDER[a.area] ?? 9) - (AREA_ORDER[b.area] ?? 9);
  });

  // A skipped check means we could not see part of the site. Say so instead of
  // handing back a confident grade that is only partly informed.
  const partial = (counts.skip || 0) > 0;
  const grade = partial
    ? 'Partial check'
    : score >= 90 ? 'Strong' : score >= 70 ? 'Mostly fine' : score >= 45 ? 'Needs work' : 'Needs attention';

  const problems = counts.bad + counts.warn;
  let headline;
  if (partial) {
    headline = problems
      ? `${problems} thing${problems === 1 ? '' : 's'} worth fixing in the part we could check. Part of the site could not be read, so this is not the full picture.`
      : 'Nothing to fix in the part we could check, but part of the site could not be read, so this is not the full picture.';
  } else if (problems === 0) {
    headline = 'Nothing urgent turned up. Keep the records in place and re-check after any change of host or email provider.';
  } else {
    headline = `${problems} thing${problems === 1 ? '' : 's'} worth fixing${counts.bad ? `, ${counts.bad} of them serious` : ''}.`;
  }

  return { score, grade, counts, priority: priority.map((f) => f.id), headline, partial, total: findings.length };
}

export function buildReport(report) {
  return { ...report, summary: summarize(report) };
}
