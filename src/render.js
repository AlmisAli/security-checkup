// Server-rendered pages. No framework, no client-side JavaScript required.

const AREA_LABEL = { email: 'Email', website: 'Website', domain: 'Domain name', deep: 'Deeper checks' };
const AREA_BLURB = {
  email: 'Whether someone can send email that looks like it comes from you, and whether receiving servers can tell.',
  website: 'What a visitor\'s browser is told to enforce when it loads your site.',
  domain: 'Records that control who can issue certificates for your domain and whether its answers can be faked.',
  deep: 'Checks that ask your server for specific files. They only run after you prove you control the domain.',
};
const STATUS_LABEL = { good: 'Fine', warn: 'Worth fixing', bad: 'Fix soon', info: 'For information', skip: 'Skipped' };

export function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const STYLE = `
:root{
  --ink:#151a21; --muted:#5b6472; --line:#e2e5e9; --bg:#faf9f7;
  --card:rgba(255,255,255,.55); --card-lit:rgba(255,255,255,.78);
  --glass-line:rgba(255,255,255,.82); --glass-line-lit:rgba(255,255,255,.98);
  --good:#17603c; --good-bg:#e8f4ec; --warn:#7a4d00; --warn-bg:#fdf1dc;
  --bad:#93211c; --bad-bg:#fbe9e7; --info:#2f4a6b; --info-bg:#eaf0f7;
}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);
  font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
.wrap{position:relative;z-index:1;max-width:780px;margin:0 auto;padding:28px 20px 72px}
#bg{position:fixed;inset:0;width:100%;height:100%;z-index:0;pointer-events:none;opacity:.85}
a{color:#14498c}
h1{font-size:1.9rem;line-height:1.2;margin:0 0 6px;letter-spacing:-0.01em}
h2{font-size:1.15rem;margin:34px 0 4px}
h3{font-size:1.02rem;margin:0 0 6px}
h4{font-size:.92rem;margin:14px 0 6px;text-transform:none}
p{margin:0 0 10px}
.lede{color:var(--muted);margin:0 0 22px}
.meta{color:var(--muted);font-size:.86rem;margin:0 0 20px}
@keyframes rise{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
.card{position:relative;overflow:hidden;
  background:var(--card);border:1px solid var(--glass-line);border-radius:16px;padding:18px 20px;margin:14px 0;
  -webkit-backdrop-filter:blur(14px) saturate(150%);backdrop-filter:blur(14px) saturate(150%);
  box-shadow:0 10px 30px rgba(21,26,33,.10), inset 0 1px 0 rgba(255,255,255,.65);
  animation:rise .65s cubic-bezier(.2,.7,.2,1) backwards;
  transition:transform .35s cubic-bezier(.2,.7,.2,1), box-shadow .35s ease, background .35s ease, border-color .35s ease}
.card:nth-of-type(2){animation-delay:.08s}
.card:nth-of-type(3){animation-delay:.14s}
.card:nth-of-type(4){animation-delay:.2s}
.card:nth-of-type(5){animation-delay:.26s}
.card:nth-of-type(6){animation-delay:.32s}
.card:nth-of-type(7){animation-delay:.38s}
.card:nth-of-type(8){animation-delay:.44s}
.card::after{content:"";position:absolute;top:-40%;bottom:-40%;left:-70%;right:-70%;pointer-events:none;
  background:linear-gradient(115deg,transparent 38%,rgba(255,255,255,.7) 50%,transparent 62%);
  transform:translateX(-55%);opacity:0;transition:opacity .25s ease}
.card:hover,.card:focus-within,.card.lit{
  background:var(--card-lit);border-color:var(--glass-line-lit);transform:translateY(-3px);
  box-shadow:0 18px 44px rgba(21,26,33,.16), 0 0 0 1px rgba(255,255,255,.45), inset 0 1px 0 rgba(255,255,255,.85)}
.card:hover::after,.card.lit::after{opacity:1;transform:translateX(55%);transition:transform 1.1s ease, opacity .3s ease}
.pill{display:inline-block;font-size:.74rem;font-weight:650;letter-spacing:.03em;text-transform:uppercase;
  padding:3px 9px;border-radius:999px;margin-bottom:8px}
.pill--bad{background:var(--bad-bg);color:var(--bad)}
.pill--warn{background:var(--warn-bg);color:var(--warn)}
.pill--good{background:var(--good-bg);color:var(--good)}
.pill--info{background:var(--info-bg);color:var(--info)}
.finding{border-left:4px solid var(--line)}
.finding--bad{border-left-color:#c8372f}
.finding--warn{border-left-color:#c98a10}
.finding--good,.finding--info{border-left-color:#cfd4da}
.detail{margin:8px 0 0;padding-left:18px;color:var(--muted);font-size:.9rem}
.detail li{margin:2px 0;word-break:break-word}
.fix{background:rgba(255,255,255,.45);border:1px solid rgba(255,255,255,.72);border-radius:12px;padding:12px 14px;margin:14px 0 0}
.fix h4{margin:0 0 6px}
.fix ol{margin:6px 0 0;padding-left:18px}
.fix li{margin:4px 0}
pre{background:#151a21;color:#eef1f4;padding:11px 13px;border-radius:8px;overflow-x:auto;
  font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;margin:10px 0 0}
.snippet-label{color:var(--muted);font-size:.8rem;margin:10px 0 -4px}
.score{display:flex;align-items:baseline;gap:14px;flex-wrap:wrap;margin:0 0 6px}
.score b{font-size:2.6rem;line-height:1}
.score span{color:var(--muted)}
ol.priority{margin:8px 0 0;padding-left:22px}
ol.priority li{margin:6px 0}
.pass{list-style:none;padding:0;margin:6px 0 0;font-size:.92rem;color:var(--muted)}
.pass li{margin:4px 0;padding-left:20px;position:relative}
.pass li:before{content:"✓";position:absolute;left:0;color:var(--good);font-weight:700}
form.check{display:flex;gap:10px;flex-wrap:wrap;margin:20px 0 8px;padding:12px;border-radius:16px;
  background:rgba(255,255,255,.42);border:1px solid rgba(255,255,255,.72);
  box-shadow:0 10px 26px rgba(21,26,33,.08);
  -webkit-backdrop-filter:blur(12px) saturate(140%);backdrop-filter:blur(12px) saturate(140%)}
input[type=text]{flex:1 1 260px;padding:12px 14px;font-size:1rem;border:1px solid rgba(255,255,255,.9);border-radius:12px;
  background:rgba(255,255,255,.62);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.7), 0 6px 16px rgba(21,26,33,.07);
  -webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);
  transition:box-shadow .3s ease, background .3s ease}
input[type=text]:focus{outline:none;background:rgba(255,255,255,.85);
  box-shadow:0 0 0 3px rgba(23,96,60,.18), 0 8px 22px rgba(21,26,33,.12)}
button{padding:12px 20px;font-size:1rem;font-weight:600;border:0;border-radius:12px;background:#151a21;color:#fff;cursor:pointer;
  box-shadow:0 8px 22px rgba(21,26,33,.18);
  transition:transform .25s ease, box-shadow .25s ease, background .25s ease}
button:hover{background:#2b333e;transform:translateY(-2px);box-shadow:0 12px 28px rgba(21,26,33,.24)}
button:active{transform:translateY(0)}
.error{background:var(--bad-bg);color:var(--bad);border-radius:9px;padding:10px 14px;margin:14px 0}
.hint{color:var(--muted);font-size:.86rem}
footer{margin-top:40px;border-top:1px solid var(--line);padding-top:16px;color:var(--muted);font-size:.84rem}
ul.plain{margin:6px 0 0;padding-left:20px}
@media (prefers-reduced-motion: reduce){
  .card{animation:none}
  .card:hover,.card.lit{transform:none}
  .card::after{display:none}
}
@media print{
  body{background:#fff} .noprint{display:none}
  .card{break-inside:avoid;border-color:#ccc;background:#fff;box-shadow:none;animation:none;
    -webkit-backdrop-filter:none;backdrop-filter:none}
  .card::after{display:none}
  form.check{background:#fff;box-shadow:none;-webkit-backdrop-filter:none;backdrop-filter:none}
  a{color:inherit;text-decoration:none} pre{background:#f2f2f2;color:#111;border:1px solid #ddd}
  #bg{display:none}
}
`;

function layout({ title, body, description }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description || 'A free, plain-language security checkup for small non-profits and student clubs.')}">
<style>${STYLE}</style>
</head>
<body>
<canvas id="bg" aria-hidden="true"></canvas>
<div class="wrap">
${body}
<footer>
<p>The basic report looks only at information anyone on the internet can see: public DNS records and your own home page. The deeper checks run only after you prove you control the domain. Nothing is ever changed or exploited.</p>
<p>Free to use. Source and issues: <a href="https://github.com/AlmisAli/security-checkup">github.com/AlmisAli/security-checkup</a></p>
</footer>
</div><script src="/bg.js" defer></script><script src="/ui.js" defer></script></body></html>`;
}

export function renderHome({ error = '', value = '' } = {}) {
  const body = `
<h1>Security checkup</h1>
<p class="lede">A free, plain-language check of your organisation's domain. Five minutes, no account, no software to install.</p>
<form class="check" method="get" action="/check">
  <input type="text" name="domain" value="${escapeHtml(value)}" placeholder="yourorganisation.org"
         aria-label="Domain name" autocomplete="off" autocapitalize="none" spellcheck="false" required>
  <button type="submit">Run the checkup</button>
</form>
${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}
<p class="hint">Enter the domain, not a full web address. For example <code>ottawafoodbank.ca</code>.</p>

<h2>What it checks</h2>
<div class="card">
<ul class="plain">
  <li><b>Email.</b> Whether someone else can send email that looks like it comes from you, and whether Gmail and Outlook can tell.</li>
  <li><b>Website.</b> The handful of settings that decide how much a visitor's browser protects them on your site.</li>
  <li><b>Domain.</b> Who is allowed to issue certificates for your domain, and whether its answers can be faked.</li>
</ul>
</div>

<h2>What it does not do</h2>
<div class="card">
<p>It does not scan for holes, guess passwords, or look for exposed files. It reads public DNS records and your home page, the same things any visitor or donor could look up, and changes nothing.</p>
<p>Deeper checks on your own domain unlock only after you prove you control it, by publishing a short code in DNS.</p>
</div>

<h2>Who it is for</h2>
<p>Small non-profits, student clubs, and community groups who have a website and an email address but no one whose job is security. The report is written to be handed to whoever runs your site, or fixed by you in a settings page.</p>
`;
  return layout({ title: 'Security checkup', body });
}

function statusPill(status) {
  const cls = status === 'bad' ? 'bad' : status === 'warn' ? 'warn' : status === 'good' ? 'good' : 'info';
  return `<span class="pill pill--${cls}">${escapeHtml(STATUS_LABEL[status] || status)}</span>`;
}

function findingCard(f) {
  const detail = f.detail && f.detail.length
    ? `<ul class="detail">${f.detail.map((d) => `<li>${escapeHtml(d)}</li>`).join('')}</ul>`
    : '';
  const fix = f.fix
    ? `<div class="fix">
        <h4>${escapeHtml(f.fix.title || 'What to do')}</h4>
        ${f.fix.steps && f.fix.steps.length ? `<ol>${f.fix.steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol>` : ''}
        ${f.fix.snippet ? `<p class="snippet-label">${escapeHtml(f.fix.snippet.label || 'Copy this')}</p><pre>${escapeHtml(f.fix.snippet.text)}</pre>` : ''}
      </div>`
    : '';
  return `<article class="card finding finding--${f.status}" id="f-${escapeHtml(f.id)}">
    ${statusPill(f.status)}
    <h3>${escapeHtml(f.title)}</h3>
    <p>${escapeHtml(f.summary)}</p>
    ${detail}
    ${fix}
  </article>`;
}

function passRow(f) {
  return `<li>${escapeHtml(f.title)}: ${escapeHtml(f.summary)}</li>`;
}

export function renderReport(report) {
  const s = report.summary;
  const byArea = (area) => report.findings.filter((f) => f.area === area);
  const problems = report.findings.filter((f) => f.status === 'bad' || f.status === 'warn');
  const priorityFindings = s.priority.map((id) => report.findings.find((f) => f.id === id)).filter(Boolean);

  const priorityBlock = priorityFindings.length
    ? `<div class="card">
        <h3>Fix these first</h3>
        <ol class="priority">
          ${priorityFindings.slice(0, 5).map((f) => `<li><a href="#f-${escapeHtml(f.id)}">${escapeHtml(f.title)}</a>${f.status === 'bad' ? ' <span class="pill pill--bad">serious</span>' : ''}</li>`).join('')}
        </ol>
      </div>`
    : `<div class="card"><p><b>Nothing urgent.</b> Everything we can check from the outside looks right. Re-run this after you change web host or email provider.</p></div>`;

  const areas = ['email', 'website', 'domain', 'deep'].map((area) => {
    const items = byArea(area);
    if (!items.length) return '';
    const problemsHere = items.filter((f) => f.status === 'bad' || f.status === 'warn');
    const passing = items.filter((f) => f.status === 'good' || f.status === 'info');
    return `<h2>${escapeHtml(AREA_LABEL[area])}</h2>
      <p class="hint">${escapeHtml(AREA_BLURB[area])}</p>
      ${problemsHere.map(findingCard).join('')}
      ${passing.length ? `<div class="card"><h3>Checked and fine</h3><ul class="pass">${passing.map(passRow).join('')}</ul></div>` : ''}`;
  }).join('');

  const checked = new Date(report.checkedAt);
  const when = checked.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

  const body = `
<p class="hint noprint"><a href="/">Run another checkup</a></p>
<h1>${escapeHtml(report.domain)}</h1>
<p class="meta">Checked ${escapeHtml(when)} · ${report.findings.length} checks · ${Math.round((report.durationMs || 0) / 100) / 10}s</p>
<div class="score">
  <b>${s.score}</b><span>out of 100 · ${escapeHtml(s.grade)}</span>
</div>
<p class="lede">${escapeHtml(s.headline)}</p>
${priorityBlock}
${problems.length === 0 ? '' : `<p class="hint">Each fix below says what to change and gives the exact line to paste. If you do not run your own website, hand this page to whoever does.</p>`}
${areas}
<div class="card noprint">
  <h3>Share or save this</h3>
  <p>Print this page to keep a copy or send it to your web host as a PDF. This address re-runs the checks when it is opened, so it always shows the current state rather than a snapshot.</p>
  <p class="hint">Machine-readable version: <a href="/check?domain=${encodeURIComponent(report.domain)}&amp;format=json">same address with &amp;format=json</a>.</p>
</div>
`;
  return layout({ title: `${report.domain} security checkup`, body, description: `Security checkup for ${report.domain}` });
}

export function renderVerify({ domain, token, record, checked = false, verified = false }) {
  const body = `
<p class="hint noprint"><a href="/check?domain=${encodeURIComponent(domain)}">Back to the basic report</a></p>
<h1>Prove you control ${escapeHtml(domain)}</h1>
<p class="lede">The deeper checks ask your server for specific files. They only run for a domain whose owner has asked for them, so we need proof first.</p>
${checked && !verified ? `<div class="error">We could not find the record yet. DNS changes can take a few minutes to appear. Try again shortly.</div>` : ''}
${verified ? `<div class="card"><p><b>Verified.</b> You control this domain. The deeper checks are unlocked below.</p><p><a href="/deep?domain=${encodeURIComponent(domain)}&amp;token=${escapeHtml(token)}">Run the deeper checks</a></p></div>` : ''}
<div class="card">
  <h3>1. Add one DNS record</h3>
  <p>At whoever runs your DNS (often the same place as your domain registration), add a TXT record:</p>
  <p class="snippet-label">Name</p><pre>${escapeHtml(record.name)}</pre>
  <p class="snippet-label">Type</p><pre>TXT</pre>
  <p class="snippet-label">Value</p><pre>${escapeHtml(record.value)}</pre>
  <p class="hint">Leave any existing records alone. This record does nothing on its own and can be deleted once you are done.</p>
</div>
<div class="card">
  <h3>2. Then check again</h3>
  <p><a href="/verify?domain=${encodeURIComponent(domain)}&amp;check=1">I have added it, check now</a></p>
  <p class="hint">If it does not appear immediately, wait a few minutes. Some DNS providers take up to an hour.</p>
</div>
<div class="card">
  <h3>What the deeper checks do</h3>
  <p>They ask your site for a short, fixed list of paths that are never supposed to be public: <code>/.git/config</code>, <code>/.env</code>, <code>/backup.zip</code>, <code>/phpinfo.php</code>, <code>/server-status</code>, <code>/.DS_Store</code>, and <code>/.well-known/security.txt</code>. Each request asks for the first 4 KB only. Nothing is guessed, brute-forced, changed or exploited.</p>
</div>
<div class="card">
  <h3>Only for domains you control</h3>
  <p>If you do not own this domain and do not have written permission from the organisation that does, stop here. Scanning someone else's site without permission is not okay, and in some places it is illegal.</p>
</div>`;
  return layout({ title: `Verify ${domain}`, body });
}

export function renderError(message, status = 400) {
  const body = `
<h1>That did not work</h1>
<div class="error">${escapeHtml(message)}</div>
<p><a href="/">Go back and try another domain</a></p>`;
  return { html: layout({ title: 'Checkup error', body }), status };
}

/** Plain text version, for pasting into an email to a host or a board. */
export function renderText(report) {
  const s = report.summary;
  const lines = [];
  lines.push(`Security checkup for ${report.domain}`);
  lines.push(`Checked ${report.checkedAt}  ·  score ${s.score}/100 (${s.grade})`);
  lines.push('');
  lines.push(s.headline);
  lines.push('');
  const priority = s.priority.map((id) => report.findings.find((f) => f.id === id)).filter(Boolean);
  if (priority.length) {
    lines.push('FIX FIRST');
    priority.forEach((f, i) => {
      lines.push(`${i + 1}. [${STATUS_LABEL[f.status]}] ${f.title}`);
      lines.push(`   ${f.summary}`);
      if (f.detail && f.detail.length) f.detail.forEach((d) => lines.push(`   - ${d}`));
      if (f.fix) {
        lines.push(`   What to do: ${f.fix.title}`);
        (f.fix.steps || []).forEach((step) => lines.push(`     - ${step}`));
        if (f.fix.snippet) lines.push(`     ${f.fix.snippet.text}`);
      }
      lines.push('');
    });
  } else {
    lines.push('Nothing urgent turned up.');
    lines.push('');
  }
  const passing = report.findings.filter((f) => f.status === 'good' || f.status === 'info');
  if (passing.length) {
    lines.push('CHECKED AND FINE');
    passing.forEach((f) => lines.push(`- ${f.title}: ${f.summary}`));
    lines.push('');
  }
  lines.push('Checked from public DNS records and the home page only. Nothing was changed.');
  return lines.join('\n');
}
