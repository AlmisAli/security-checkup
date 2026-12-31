// Tests the deeper checks against a local fake site, so the detection logic is
// verified without touching anyone's real server.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { runDeepChecks } from '../src/deep.js';

const fixtures = {
  '/.git/config': ['200', 'text/plain', '[core]\n\trepositoryformatversion = 0\n'],
  '/.env': ['200', 'text/plain', 'APP_KEY=base64:abc\nDB_PASSWORD=hunter2\n'],
  '/phpinfo.php': ['200', 'text/html', '<h1>PHP Version 8.1.2</h1>'],
  '/.DS_Store': ['200', 'application/octet-stream', 'Bud1\u0000\u0000\u0000\u0008'],
  '/.well-known/security.txt': ['200', 'text/plain', 'Contact: mailto:security@example.org\n'],
  // A soft 404: a site that answers 200 with an HTML page for anything.
  '/.git/HEAD': ['200', 'text/html', '<html><body>Page not found</body></html>'],
  '/backup.zip': ['404', 'text/html', 'not found'],
  '/server-status': ['404', 'text/html', 'not found'],
};

const server = createServer((req, res) => {
  const fixture = fixtures[req.url];
  if (!fixture) { res.writeHead(404, { 'content-type': 'text/html' }); res.end('nope'); return; }
  res.writeHead(Number(fixture[0]), { 'content-type': fixture[1] });
  res.end(fixture[2]);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

try {
  const findings = await runDeepChecks('fake.test', { baseUrl: `http://127.0.0.1:${port}` });
  const byId = Object.fromEntries(findings.map((f) => [f.id, f.status]));

  assert.equal(byId['deep-git-config'], 'bad', '.git/config should be flagged');
  assert.equal(byId['deep-dotenv'], 'bad', '.env should be flagged');
  assert.equal(byId['deep-phpinfo'], 'bad', 'phpinfo should be flagged');
  assert.equal(byId['deep-ds-store'], 'warn', '.DS_Store should be a warning');
  assert.equal(byId['deep-git-head'], 'good', 'a soft-404 HTML page must not count as a hit');
  assert.equal(byId['deep-backup-archive'], 'good', '404 must not count as a hit');
  assert.equal(byId['deep-security-txt'], 'good', 'a present security.txt is a good finding');
  console.log('deep checks: all assertions passed');
  for (const f of findings) console.log(`  ${f.status.padEnd(4)} ${f.id.padEnd(22)} ${f.title}`);
} finally {
  server.close();
}
