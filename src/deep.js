// Deeper checks. These send requests for specific paths, so they only run for a
// domain whose owner has proved control (see src/verify.js). Small, fixed list:
// no brute forcing, no wordlists, no exploitation.

const UA = 'SecurityCheckup/0.1 (owner-verified checkup)';

const TARGETS = [
  {
    id: 'git-config',
    path: '/.git/config',
    title: 'Git config file (.git/config)', badTitle: 'Your Git repository is downloadable',
    status: 'bad',
    why: 'Anyone can download your site\'s Git history, including files you deleted. Source code, database passwords and API keys in old commits are all readable.',
    fix: 'Ask your host to block /.git/ (most have a one-line rule), then rotate any password or key that ever appeared in the repository.',
    match: (body) => /\[core\]/i.test(body),
  },
  {
    id: 'git-head',
    path: '/.git/HEAD',
    title: 'Git folder (.git/HEAD)', badTitle: 'Your Git repository is exposed',
    status: 'bad',
    why: 'The .git folder is served publicly, which lets someone rebuild your source and any secrets in it.',
    fix: 'Block /.git/ at your host or web server, then change any credentials that were ever committed.',
    match: (body) => /^ref:\s+refs\//m.test(body),
  },
  {
    id: 'dotenv',
    path: '/.env',
    title: 'Settings file (.env)', badTitle: 'Your settings file (.env) is downloadable',
    status: 'bad',
    why: 'This file usually holds database passwords, API keys and mail credentials. If it is public, assume every one of them is compromised.',
    fix: 'Remove the file from the web root and rotate every credential it contained. This is the most urgent finding this tool can make.',
    match: (body) => /(^|\n)\s*(APP_KEY|DB_PASSWORD|DB_HOST|SECRET_KEY|API_KEY|MAIL_PASSWORD|STRIPE_SECRET)\s*=/i.test(body),
  },
  {
    id: 'server-status',
    path: '/server-status',
    title: 'Server status page', badTitle: 'The server status page is public',
    status: 'bad',
    why: 'It lists every request the server is handling, including other visitors\' addresses and internal paths.',
    fix: 'Restrict /server-status to localhost in the server configuration, or turn it off.',
    match: (body) => /Apache Server Status|Server Status/i.test(body),
  },
  {
    id: 'phpinfo',
    path: '/phpinfo.php',
    title: 'PHP information page', badTitle: 'A PHP information page is public',
    status: 'bad',
    why: 'It prints your PHP version, loaded modules and file paths, which tells an attacker exactly which bugs to try.',
    fix: 'Delete phpinfo.php. It is a debugging file that should never be on a live site.',
    match: (body) => /PHP Version|phpinfo\(\)/i.test(body),
  },
  {
    id: 'backup-archive',
    path: '/backup.zip',
    title: 'Backup archive (/backup.zip)', badTitle: 'A backup archive is downloadable',
    status: 'bad',
    why: 'A public backup usually contains the whole site, its database dump and its configuration.',
    fix: 'Move backups out of the web root and rotate any credentials inside them.',
    match: (body, headers) => /zip|octet-stream/i.test(headers['content-type'] || '') && body.startsWith('PK'),
  },
  {
    id: 'ds-store',
    path: '/.DS_Store',
    title: 'macOS file (.DS_Store)', badTitle: 'A macOS .DS_Store file is public',
    status: 'warn',
    why: 'It leaks the names of files in that folder, which saves an attacker the guessing.',
    fix: 'Delete .DS_Store files from the server and add them to your ignore list before uploading.',
    match: (body) => body.startsWith('Bud1'),
  },
  {
    id: 'security-txt',
    path: '/.well-known/security.txt',
    title: 'A security.txt contact',
    status: 'info',
    positive: true,
    why: 'security.txt tells a researcher who to contact if they find a problem, instead of them publishing it.',
    fix: 'Add a short file at /.well-known/security.txt with a Contact: line, so a well-meaning researcher can reach you.',
    match: (body) => /^Contact:/im.test(body),
  },
];

function headersToObject(headers) {
  const out = {};
  if (!headers || typeof headers.forEach !== 'function') return out;
  headers.forEach((value, key) => { out[String(key).toLowerCase()] = String(value); });
  return out;
}

async function probe(baseUrl, target, opts) {
  const fetchImpl = opts.fetchImpl || fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs || 8000);
  try {
    const res = await fetchImpl(`${baseUrl}${target.path}`, {
      redirect: 'manual', // a redirect to a login page is not a hit
      headers: { 'user-agent': UA, range: 'bytes=0-4095' },
      signal: controller.signal,
    });
    const headers = headersToObject(res.headers);
    if (res.status !== 200 && res.status !== 206) return { hit: false, status: res.status };
    const text = await res.text();
    const body = text.slice(0, 4096);
    return { hit: target.match(body, headers), status: res.status, body };
  } catch (error) {
    return { hit: false, error: (error && error.message) || 'failed' };
  } finally {
    clearTimeout(timer);
  }
}

export async function runDeepChecks(domain, opts = {}) {
  const baseUrl = opts.baseUrl || `https://${domain}`;
  const findings = [];

  for (const target of TARGETS) {
    const result = await probe(baseUrl, target, opts);
    if (target.positive) {
      findings.push({
        id: `deep-${target.id}`,
        area: 'deep',
        title: target.title,
        status: result.hit ? 'good' : 'info',
        summary: result.hit
          ? 'A security.txt file is published, so a researcher who finds a problem knows who to tell.'
          : target.why,
        detail: result.hit ? [] : [],
        fix: result.hit ? null : { title: 'Optional', steps: [target.fix] },
      });
      continue;
    }
    findings.push({
      id: `deep-${target.id}`,
      area: 'deep',
      title: result.hit ? (target.badTitle || target.title) : target.title,
      status: result.hit ? target.status : 'good',
      summary: result.hit
        ? target.why
        : `Not found at ${target.path}.`,
      detail: result.hit ? [`${target.path} answered with status ${result.status}.`] : [],
      fix: result.hit ? { title: 'What to do', steps: [target.fix] } : null,
    });
  }

  return findings;
}
