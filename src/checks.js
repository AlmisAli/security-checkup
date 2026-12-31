// The check engine.
//
// Everything here reads public information only: DNS records anyone can query,
// and one ordinary fetch of the organisation's own home page. Nothing is probed
// for, nothing is written, and no other host is touched. Checks that look for
// exposed files live behind domain ownership verification (see README).

import { doh, txt } from './dns.js';

export const VERSION = '0.1.0';
const USER_AGENT = `SecurityCheckup/${VERSION} (public security checkup for non-profits)`;

// DKIM has no registry: a domain publishes its key at <selector>._domainkey.
// Only the common provider selectors can be guessed, so a miss is "unknown",
// never "missing".
const DKIM_SELECTORS = [
  'default', 'google', 'selector1', 'selector2', 's1', 's2', 'k1', 'k2',
  'mail', 'dkim', 'smtp', 'cm', 'sm1', 'mta', 'protonmail', 'zoho',
  'sendgrid', 'mailchimp', 'klaviyo', 'everlytics', 'hubspot', 'amazonses',
];

const RESERVED_TLDS = new Set(['local', 'internal', 'invalid', 'test', 'example', 'localhost', 'home.arpa', 'onion']);

export class InputError extends Error {}

/** Turn whatever someone typed into a bare lowercase domain, or explain why not. */
export function normalizeDomain(input) {
  let value = String(input == null ? '' : input).trim().toLowerCase();
  if (!value) throw new InputError('Enter a domain name, like example.org.');
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  value = value.split('/')[0].split('?')[0].split('#')[0];
  value = value.replace(/^[^@]*@/, '');
  value = value.replace(/:\d+$/, '');
  value = value.replace(/\.$/, '');
  if (!value) throw new InputError('Enter a domain name, like example.org.');
  if (value.length > 253) throw new InputError('That domain name is too long to be real.');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) throw new InputError('Enter a domain name, not an IP address.');
  if (!/^[a-z0-9.-]+$/.test(value)) throw new InputError('Domain names use letters, numbers, dots and dashes only.');
  const labels = value.split('.');
  if (labels.length < 2) throw new InputError('Enter the full domain, like example.org.');
  if (labels.some((l) => !l || l.length > 63 || l.startsWith('-') || l.endsWith('-'))) {
    throw new InputError('That domain name has an empty or malformed part in it.');
  }
  if (RESERVED_TLDS.has(labels[labels.length - 1])) {
    throw new InputError('That ending is reserved for local networks, so there is nothing public to check.');
  }
  return value;
}

function headersToObject(headers) {
  const out = {};
  if (!headers || typeof headers.forEach !== 'function') return out;
  headers.forEach((value, key) => {
    out[String(key).toLowerCase()] = String(value);
  });
  return out;
}

function shortError(error) {
  const code = error && error.cause && (error.cause.code || error.cause.message);
  if (code) return String(code);
  if (error && error.name === 'TimeoutError') return 'timed out';
  return (error && error.message) || 'unknown error';
}

/** Fetch the site's home page over https, and check whether http redirects to it. */
export async function probeSite(domain, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const result = { https: null, http: null, headers: {}, finalUrl: '', error: null, httpError: null };

  try {
    const res = await fetchImpl(`https://${domain}/`, {
      redirect: 'follow',
      headers: { 'user-agent': USER_AGENT, accept: 'text/html,*/*' },
      signal: AbortSignal.timeout(opts.timeoutMs || 9000),
    });
    result.https = res.status;
    result.finalUrl = res.url || `https://${domain}/`;
    result.headers = headersToObject(res.headers);
    if (res.body && typeof res.body.cancel === 'function') {
      try { await res.body.cancel(); } catch { /* body already consumed or locked */ }
    }
  } catch (error) {
    result.error = shortError(error);
  }

  try {
    const res = await fetchImpl(`http://${domain}/`, {
      redirect: 'manual',
      headers: { 'user-agent': USER_AGENT, accept: 'text/html,*/*' },
      signal: AbortSignal.timeout(opts.timeoutMs || 9000),
    });
    result.http = {
      status: res.status,
      location: res.headers.get('location') || '',
    };
    if (res.body && typeof res.body.cancel === 'function') {
      try { await res.body.cancel(); } catch { /* ignore */ }
    }
  } catch (error) {
    result.httpError = shortError(error);
  }

  return result;
}

function finding(id, area, title, status, summary, extra = {}) {
  return {
    id,
    area,
    title,
    status, // good | warn | bad | info | skip
    summary,
    detail: extra.detail || [],
    fix: extra.fix || null,
  };
}

function terminalAllMechanism(record) {
  const mechanisms = record.split(/\s+/).slice(1);
  for (let i = mechanisms.length - 1; i >= 0; i -= 1) {
    const m = mechanisms[i].toLowerCase();
    if (/^[~\-+?]?all$/.test(m)) return m;
  }
  return null;
}

function countSpfLookups(record) {
  const mechanisms = record.split(/\s+/).slice(1).map((m) => m.toLowerCase());
  return mechanisms.filter((m) => /^(include:|a$|a:|a\/|mx$|mx:|mx\/|ptr$|ptr:|exists:)/.test(m)).length;
}

// ---------------------------------------------------------------- email

async function checkEmail(domain, opts) {
  const out = [];
  const dnsOpts = { fetchImpl: opts.fetchImpl, timeoutMs: opts.timeoutMs };

  let mx = { records: [] };
  try {
    mx = await doh(domain, 'MX', dnsOpts);
  } catch {
    mx = { records: [] };
  }

  if (mx.records.length > 0) {
    out.push(finding('mx', 'email', 'Mail servers', 'good',
      `Mail for this domain is handled by ${mx.records.length} mail server${mx.records.length === 1 ? '' : 's'}.`, {
        detail: mx.records.slice(0, 5).map((r) => r.split(/\s+/).slice(1).join(' ')),
      }));
  } else {
    out.push(finding('mx', 'email', 'Mail servers', 'info',
      'This domain does not appear to receive email. If nobody uses an address at this domain, you can ignore the email checks below.', {
        fix: {
          title: 'Nothing to do if you do not use email at this domain',
          steps: ['If you do use email here, ask your email provider for the MX records and add them at your DNS provider.'],
        },
      }));
  }

  // SPF
  let spfRecords = [];
  try {
    const res = await txt(domain, dnsOpts);
    spfRecords = res.records.filter((r) => /^v=spf1\b/i.test(r));
  } catch { /* treated as none found */ }

  if (spfRecords.length === 0) {
    out.push(finding('spf', 'email', 'SPF (stops others sending as you)', 'bad',
      'There is no SPF record. Without one, anyone can send email that looks like it comes from your domain, and receiving mail servers have no way to check it.', {
        detail: ['Volunteers, board members and donors can be tricked by an email that appears to come from your address.'],
        fix: {
          title: 'Add one SPF record',
          steps: [
            'Ask your email provider (Google Workspace, Microsoft 365, your web host) for the SPF record they tell you to use.',
            'Add it at your DNS provider as a TXT record on the domain itself. It usually looks like the line below.',
            'Keep exactly one SPF record. Two SPF records break the check entirely.',
          ],
          snippet: { label: 'Example DNS record', text: `${domain}.  TXT  "v=spf1 include:_spf.google.com -all"` },
        },
      }));
  } else if (spfRecords.length > 1) {
    out.push(finding('spf', 'email', 'SPF (stops others sending as you)', 'bad',
      `There are ${spfRecords.length} SPF records on this domain. More than one is treated as a permanent error, so SPF currently does nothing.`, {
        detail: spfRecords.map((r) => r),
        fix: {
          title: 'Merge them into a single record',
          steps: ['Combine the providers into one record, then delete the extras. One TXT record starting v=spf1, no more.'],
        },
      }));
  } else {
    const record = spfRecords[0];
    const all = terminalAllMechanism(record);
    const lookups = countSpfLookups(record);
    const detail = [record];
    if (lookups > 10) detail.push(`${lookups} DNS lookups in the record; the limit is 10, so SPF will fail for some mail.`);

    if (all === '-all') {
      out.push(finding('spf', 'email', 'SPF (stops others sending as you)', lookups > 10 ? 'warn' : 'good',
        'SPF is published and ends in -all, which tells receiving servers to reject mail from anything not listed.', { detail }));
    } else if (all === '~all') {
      out.push(finding('spf', 'email', 'SPF (stops others sending as you)', 'warn',
        'SPF is published but ends in ~all, which only marks suspicious mail as spam. -all is stronger once you are sure everything you send from is listed.', {
          detail,
          fix: { title: 'Tighten the end of the record', steps: ['Once every service you send mail from is in the record, change ~all to -all.'] },
        }));
    } else if (all === '?all' || all === '+all') {
      out.push(finding('spf', 'email', 'SPF (stops others sending as you)', 'bad',
        `SPF is published but ends in ${all}, which allows any server to send as your domain. It provides no protection.`, {
          detail,
          fix: { title: 'Change the end of the record', steps: ['Replace the ending with -all after listing your real senders.'] },
        }));
    } else {
      out.push(finding('spf', 'email', 'SPF (stops others sending as you)', 'warn',
        'SPF is published but has no "all" ending, so the result for unlisted senders is left open.', { detail }));
    }
  }

  // DMARC
  let dmarc = null;
  try {
    const res = await txt(`_dmarc.${domain}`, dnsOpts);
    dmarc = res.records.find((r) => /^v=DMARC1\b/i.test(r)) || null;
  } catch { /* none */ }

  if (!dmarc) {
    out.push(finding('dmarc', 'email', 'DMARC (tells receivers what to do)', 'bad',
      'There is no DMARC record. This is the single most useful email protection for a small organisation: it tells Gmail and Outlook what to do with mail that fails the checks, and it sends you reports.', {
        detail: ['Without DMARC, a forged email from your domain usually lands in inboxes normally.'],
        fix: {
          title: 'Start in monitoring mode, then tighten it',
          steps: [
            'Publish a TXT record named _dmarc at your domain, with the value below. p=none only collects reports; it does not block anything yet.',
            'Leave it for two to four weeks and read the reports.',
            'Then change p=none to p=quarantine, and later to p=reject.',
          ],
          snippet: { label: 'DNS record', text: `_dmarc.${domain}.  TXT  "v=DMARC1; p=none; rua=mailto:dmarc@${domain}"` },
        },
      }));
  } else {
    const policy = (dmarc.match(/\bp\s*=\s*(none|quarantine|reject)/i) || [])[1];
    const pct = (dmarc.match(/\bpct\s*=\s*(\d+)/i) || [])[1];
    const hasReports = /\brua\s*=/i.test(dmarc);
    const detail = [dmarc];
    if (!hasReports) detail.push('No rua= address, so you receive no reports.');
    if (pct && Number(pct) < 100) detail.push(`Applies to only ${pct}% of mail.`);

    if (!policy || policy.toLowerCase() === 'none') {
      out.push(finding('dmarc', 'email', 'DMARC (tells receivers what to do)', 'warn',
        'DMARC is published but set to p=none, which only reports. Forged mail is still delivered.', {
          detail,
          fix: { title: 'Move to enforcement', steps: ['After reviewing reports, change p=none to p=quarantine, then p=reject.'] },
        }));
    } else {
      out.push(finding('dmarc', 'email', 'DMARC (tells receivers what to do)', 'good',
        `DMARC is published and enforced (p=${policy.toLowerCase()}), so forged mail can be blocked.`, { detail }));
    }
  }

  // DKIM
  let foundSelector = null;
  try {
    const probes = await Promise.all(DKIM_SELECTORS.map(async (selector) => {
      try {
        const res = await txt(`${selector}._domainkey.${domain}`, dnsOpts);
        const hit = res.records.find((r) => /(^|;)\s*(v=DKIM1|p=)/i.test(r) && !/p=\s*(;|$)/.test(r));
        return hit ? selector : null;
      } catch { return null; }
    }));
    foundSelector = probes.find(Boolean) || null;
  } catch { /* leave unknown */ }

  if (foundSelector) {
    out.push(finding('dkim', 'email', 'DKIM (proves mail really came from you)', 'good',
      `A DKIM key was found under the common selector "${foundSelector}", so your mail is signed.`, {
        detail: [`${foundSelector}._domainkey.${domain}`],
      }));
  } else {
    out.push(finding('dkim', 'email', 'DKIM (proves mail really came from you)', 'info',
      'No DKIM key was found under the selector names we try. Many providers use a custom name, so this is often fine, but it is worth confirming with whoever runs your email.', {
        fix: {
          title: 'Check with your email provider',
          steps: ['Ask them whether DKIM signing is on and which selector they use. Turning DKIM on is usually one click in their admin panel.'],
        },
      }));
  }

  return out;
}

// ---------------------------------------------------------------- website

function isBlockedStatus(status) {
  // Sites commonly refuse automated requests. That is not a security finding:
  // the headers we would read belong to the block page, not the real site.
  if (status == null) return false;
  if ([401, 403, 406, 429, 451, 503].includes(status)) return true;
  if (status >= 500) return true;
  return false;
}

async function checkWebsite(domain, opts) {
  const out = [];
  const site = await probeSite(domain, opts);
  const h = site.headers;

  if (site.https == null) {
    out.push(finding('https', 'website', 'HTTPS', 'bad',
      `The site did not answer over HTTPS (${site.error}). Visitors see a browser warning, and anything they type can be read in transit.`, {
        fix: { title: 'Get a certificate', steps: ['Most hosts offer free certificates (Let\'s Encrypt) with one toggle. Ask your host to turn HTTPS on and force it.'] },
      }));
    out.push(finding('website-unreadable', 'website', 'Website settings', 'skip',
      'Because the site did not answer, we could not read its security settings this time. That is not a finding. Try again later.'));
    return out;
  }

  const blocked = isBlockedStatus(site.https);
  const landed = site.finalUrl && !site.finalUrl.startsWith(`https://${domain}/`) ? [`Ended up at ${site.finalUrl}`] : [];

  if (blocked) {
    out.push(finding('https', 'website', 'HTTPS', 'good',
      `The secure connection worked. The site answered with status ${site.https}, which means it refused this automated request (many sites block bots this way).`, { detail: landed }));
  } else {
    out.push(finding('https', 'website', 'HTTPS', 'good',
      `The site answers over HTTPS (status ${site.https}).`, { detail: landed }));
  }

  const httpToHttps = site.http && site.http.status >= 300 && site.http.status < 400 && /^https:/i.test(site.http.location || '');
  if (httpToHttps) {
    out.push(finding('http-redirect', 'website', 'Plain http redirects to HTTPS', 'good',
      'Visitors who type the address without "https" are sent to the secure version.'));
  } else if (site.http && site.http.status === 200) {
    out.push(finding('http-redirect', 'website', 'Plain http redirects to HTTPS', 'warn',
      'The site still serves pages over plain http, so a visitor on a public network can be watched or modified.', {
        fix: { title: 'Force HTTPS', steps: ['Turn on "force HTTPS" or "always use HTTPS" in your host or CDN settings. Most hosts have a single switch.'] },
      }));
  }

  if (blocked) {
    out.push(finding('website-unreadable', 'website', 'Website settings', 'skip',
      `Your site refused our automated request (status ${site.https}), so we could not read its headers. That is not a finding: blocking bots is normal, and the headers on a block page would tell you nothing. Everything else on this page still holds.`, {
        fix: { title: 'If you want the header checks too', steps: ['Ask your host or website provider whether they can allow our checker, or run the check again later; many blocks are temporary.'] },
      }));
    return out;
  }

  const hsts = h['strict-transport-security'];
  if (!hsts) {
    out.push(finding('hsts', 'website', 'HSTS (remembers to use HTTPS)', 'warn',
      'No Strict-Transport-Security header. The browser forgets the HTTPS redirect on the next visit, so the first request is still unprotected.', {
        fix: { title: 'Add the HSTS header', steps: ['Add this header at your host. Start with a short max-age if you are unsure, then raise it.'], snippet: { label: 'Header', text: 'Strict-Transport-Security: max-age=31536000; includeSubDomains' } },
      }));
  } else {
    const maxAge = Number((hsts.match(/max-age\s*=\s*(\d+)/i) || [])[1] || 0);
    out.push(finding('hsts', 'website', 'HSTS (remembers to use HTTPS)', maxAge >= 15552000 ? 'good' : 'warn',
      maxAge >= 15552000
        ? `HSTS is on for ${Math.round(maxAge / 86400)} days.`
        : `HSTS is on but only for ${Math.round(maxAge / 86400)} days. Six months or more is the usual recommendation.`, {
        detail: [hsts],
      }));
  }

  const csp = h['content-security-policy'];
  if (!csp) {
    out.push(finding('csp', 'website', 'Content-Security-Policy (limits what can run)', 'warn',
      'No Content-Security-Policy header. This is the main defence against malicious scripts being injected into your pages, which is how many small-site compromises turn into attacks on visitors.', {
        fix: {
          title: 'Add a starting policy, then loosen only where needed',
          steps: [
            'Add the header below and click through the site once. If something breaks (a font, a form, an embedded video), add that source to the policy.',
            'If your site is on WordPress or Squarespace, check their settings first: they often provide a policy or break with a strict one.',
          ],
          snippet: { label: 'Header', text: "Content-Security-Policy: default-src 'self'; img-src 'self' data:; frame-ancestors 'none'" },
        },
      }));
  } else {
    const weak = /unsafe-inline|unsafe-eval/i.test(csp);
    out.push(finding('csp', 'website', 'Content-Security-Policy (limits what can run)', weak ? 'warn' : 'good',
      weak ? 'A policy is present but allows inline scripts, which weakens most of its value.' : 'A Content-Security-Policy is present.', {
        detail: [csp.slice(0, 300)],
      }));
  }

  const frameProtection = h['x-frame-options'] || /frame-ancestors/i.test(csp || '');
  out.push(finding('frame', 'website', 'Clickjacking protection', frameProtection ? 'good' : 'warn',
    frameProtection
      ? 'Other sites cannot quietly put your pages in a frame and trick visitors into clicking.'
      : 'Nothing stops another site from loading your pages inside a frame, which is how clickjacking tricks work.', {
      fix: { title: 'Add one header', steps: ['Add X-Frame-Options, or frame-ancestors in the Content-Security-Policy above.'], snippet: { label: 'Header', text: 'X-Frame-Options: DENY' } },
    }));

  const nosniff = h['x-content-type-options'];
  out.push(finding('nosniff', 'website', 'MIME sniffing protection', nosniff && /nosniff/i.test(nosniff) ? 'good' : 'warn',
    nosniff && /nosniff/i.test(nosniff)
      ? 'Browsers are told not to guess file types.'
      : 'No X-Content-Type-Options header, so browsers may guess a file type and run an upload as a script.', {
      fix: { title: 'Add one header', steps: ['Add this header for all responses.'], snippet: { label: 'Header', text: 'X-Content-Type-Options: nosniff' } },
    }));

  const referrer = h['referrer-policy'];
  out.push(finding('referrer', 'website', 'Referrer-Policy (what leaks to other sites)', referrer ? 'good' : 'warn',
    referrer
      ? `Referrer-Policy is set to "${referrer}".`
      : 'No Referrer-Policy. Full page addresses, sometimes including personal details in links, are sent to other sites visitors click through to.', {
      fix: { title: 'Add one header', steps: ['This keeps the domain but drops the page address.'], snippet: { label: 'Header', text: 'Referrer-Policy: strict-origin-when-cross-origin' } },
    }));

  const permissions = h['permissions-policy'];
  out.push(finding('permissions', 'website', 'Permissions-Policy (camera, microphone, location)', permissions ? 'good' : 'info',
    permissions
      ? 'Camera, microphone and location access are explicitly limited.'
      : 'No Permissions-Policy. This is optional, but it stops embedded third-party code from asking for camera, microphone or location access.', {
      fix: { title: 'Optional: turn off what you do not use', steps: ['Add this header and remove any feature your site genuinely needs.'], snippet: { label: 'Header', text: 'Permissions-Policy: camera=(), microphone=(), geolocation=()' } },
    }));

  const banners = [];
  if (h.server) banners.push(`Server: ${h.server}`);
  if (h['x-powered-by']) banners.push(`X-Powered-By: ${h['x-powered-by']}`);
  if (h['x-aspnet-version']) banners.push(`X-AspNet-Version: ${h['x-aspnet-version']}`);
  if (banners.length) {
    out.push(finding('banners', 'website', 'Software versions advertised', 'info',
      'The server announces which software it runs. This is not a hole by itself, but it tells an attacker exactly which known bugs to try.', {
        detail: banners,
        fix: { title: 'Hide the banner', steps: ['Ask your host or CDN to remove the Server and X-Powered-By headers. Cloudflare, Netlify and Vercel can strip them for you.'] },
      }));
  }

  return out;
}

// ---------------------------------------------------------------- domain

async function checkDomain(domain, opts) {
  const out = [];
  const dnsOpts = { fetchImpl: opts.fetchImpl, timeoutMs: opts.timeoutMs };

  try {
    const caa = await doh(domain, 'CAA', dnsOpts);
    if (caa.records.length) {
      out.push(finding('caa', 'domain', 'CAA (who may issue certificates)', 'good',
        'This domain lists which certificate authorities may issue certificates for it, which blocks a whole class of fake certificates.', {
          detail: caa.records.slice(0, 4),
        }));
    } else {
      out.push(finding('caa', 'domain', 'CAA (who may issue certificates)', 'info',
        'No CAA record. Optional, but it is a cheap extra lock: it tells certificate authorities only your provider may issue for you.', {
          fix: { title: 'Optional: pin your certificate authority', steps: ['Add a CAA record naming your host\'s certificate authority, for example letsencrypt.org.'], snippet: { label: 'DNS record', text: `${domain}.  CAA  0 issue "letsencrypt.org"` } },
        }));
    }
  } catch { /* skip */ }

  try {
    const signed = await doh(domain, 'A', dnsOpts);
    if (signed.records.length) {
      out.push(finding('dnssec', 'domain', 'DNSSEC (stops DNS answers being faked)', signed.authenticated ? 'good' : 'info',
        signed.authenticated
          ? 'DNSSEC is in place, so a forged DNS answer is rejected before it reaches a visitor.'
          : 'DNSSEC is not enabled. Optional, but it is the only defence against someone faking your DNS answers.', {
          fix: signed.authenticated ? null : {
            title: 'Optional: turn on DNSSEC',
            steps: ['Turn on DNSSEC in your DNS provider, then add the DS record it gives you at your domain registrar.'],
          },
        }));
    }
  } catch { /* skip */ }

  try {
    const age = await domainAge(domain, opts);
    if (age && age.registered) {
      const years = age.years;
      out.push(finding('age', 'domain', 'Domain age', years < 1 ? 'warn' : 'good',
        years < 1
          ? `This domain was registered ${age.human}. New domains are used for impersonation far more often than old ones. If the organisation just launched, that is expected.`
          : `This domain has been registered for ${age.human}, which is a good sign for an established organisation.`, {
          detail: [`Registered ${age.registered.slice(0, 10)}`],
        }));
    }
  } catch { /* skip */ }

  return out;
}

/** Registration date from RDAP (the modern replacement for WHOIS). */
export async function domainAge(domain, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const res = await fetchImpl(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
    headers: { accept: 'application/rdap+json', 'user-agent': USER_AGENT },
    redirect: 'follow',
    signal: AbortSignal.timeout(opts.timeoutMs || 8000),
  });
  if (!res.ok) throw new Error(`RDAP lookup failed (${res.status})`);
  const body = await res.json();
  const events = Array.isArray(body.events) ? body.events : [];
  const registration = events.find((e) => /registration/i.test(e.eventAction || ''));
  if (!registration || !registration.eventDate) return null;
  const registered = String(registration.eventDate);
  const ms = Date.now() - new Date(registered).getTime();
  const days = Math.max(0, Math.round(ms / 86400000));
  const years = days / 365;
  let human;
  if (days < 60) human = `${days} day${days === 1 ? '' : 's'}`;
  else if (days < 730) human = `${Math.round(days / 30)} months`;
  else human = `${Math.round(years)} years`;
  return { registered, days, years, human };
}

// ---------------------------------------------------------------- entry point

export async function runChecks(rawDomain, opts = {}) {
  const domain = normalizeDomain(rawDomain);
  const started = Date.now();

  // A domain that does not exist has no security settings to report on. Say that
  // plainly instead of returning a page of "missing record" findings.
  try {
    const ns = await doh(domain, 'NS', { fetchImpl: opts.fetchImpl, timeoutMs: opts.timeoutMs });
    if (ns.status === 3) throw new InputError(`${domain} does not exist: DNS has no records for it.`);
  } catch (error) {
    if (error instanceof InputError) throw error;
    // Resolver trouble is not proof the domain is missing; carry on.
  }
  const groups = await Promise.all([
    checkEmail(domain, opts).catch(() => []),
    checkWebsite(domain, opts).catch(() => []),
    checkDomain(domain, opts).catch(() => []),
  ]);
  const findings = groups.flat();
  return {
    domain,
    version: VERSION,
    checkedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    findings,
    site: null, // filled by the caller if it wants the raw probe
  };
}
