# Security Checkup

A free, plain-language security check for small non-profits, student clubs and community groups. Type in a domain, get a report you can hand to whoever runs the website.

Live at: https://security-checkup.aliottawa05.workers.dev

![The checkup form](docs/screenshot-home.png)

![A report for a real organisation](docs/screenshot-report.png)

## What it checks

Everything here comes from public information: DNS records anyone can query, and one ordinary fetch of the organisation's own home page.

**Email**

| Check | What it means |
| --- | --- |
| MX | Does the domain receive mail at all |
| SPF | Is there one valid SPF record, and does it end in `-all` |
| DMARC | Is there a DMARC record, is it enforced (`p=quarantine` / `p=reject`), and does it collect reports |
| DKIM | Is a key published under one of the common selector names |

**Website**

| Check | What it means |
| --- | --- |
| HTTPS | Does the site answer over HTTPS, and does plain HTTP redirect to it |
| HSTS | Does the browser remember to use HTTPS next time |
| CSP | Is there a Content-Security-Policy, and does it avoid `unsafe-inline` |
| Clickjacking | `X-Frame-Options` or `frame-ancestors` |
| MIME sniffing | `X-Content-Type-Options: nosniff` |
| Referrer-Policy | How much of a visitor's page address leaks to other sites |
| Permissions-Policy | Are camera, microphone and location locked down |
| Banners | Is the server advertising its software version |

**Domain**

| Check | What it means |
| --- | --- |
| CAA | Which certificate authorities may issue for this domain |
| DNSSEC | Can a forged DNS answer reach a visitor |
| Age | How long the domain has existed (new domains are a phishing signal) |

Each finding carries a one-sentence "why it matters" and the exact record or header to paste.

## Deeper checks, behind proof of control

`/verify?domain=example.org` shows a TXT record to publish at `_checkup.example.org`. The code is an HMAC of the domain and a server secret, so it needs no database and cannot be forged. `/deep?domain=...&token=...` runs only when that record is live in DNS.

What the deeper checks ask for, each with a `Range: bytes=0-4095` header and no redirects followed:

`/.git/config`, `/.git/HEAD`, `/.env`, `/backup.zip`, `/phpinfo.php`, `/server-status`, `/.DS_Store`, `/.well-known/security.txt`

A hit only counts when the response body matches that file's real signature, so a site that answers 200 with an HTML error page for everything is not reported as exposed. That case is covered by `test/deep.mjs`, which runs the checks against a local fake site.

Set `CHECKUP_SECRET` to a random value before deploying, so verification codes are not the development default:

```bash
npx wrangler secret put CHECKUP_SECRET
```

## What it deliberately does not do

- No port scanning, no directory brute-forcing, no password guessing, no exploitation. The deeper checks use a fixed list of eight paths, not a wordlist.
- Nothing is stored. Reports are recomputed on request and cached in memory for 10 minutes. Verification needs no storage either: the code is derived, not saved.
- Nothing is changed on the target site. Every check is a read.

## Run it locally

```bash
node src/dev.mjs        # http://localhost:8787
npm test                # smoke test against real domains
```

No dependencies, Node 18+.

Endpoints:

- `GET /` the form
- `GET /check?domain=example.org` the HTML report
- `GET /check?domain=example.org&format=json` the same findings as JSON
- `GET /check?domain=example.org&format=txt` plain text, for pasting into an email
- `GET /verify?domain=example.org` the proof-of-control page
- `GET /verify?domain=example.org&check=1` re-checks the TXT record
- `GET /deep?domain=example.org&token=...` the basic report plus the deeper checks
- `GET /healthz` liveness

## Deploy

**Cloudflare Workers** (free plan, 100k requests/day, no card, no cold starts):

```bash
npx wrangler deploy
```

**Anything that runs Node** (Render free tier, Fly, a VPS):

```bash
node src/dev.mjs
```

The HTTP handler is a single `handle(request)` function in `src/app.js`, exported as a Workers default export and wrapped by `src/dev.mjs` for Node. No framework, no build step, no runtime dependencies.

## Layout

```
src/dns.js      DNS-over-HTTPS lookups (Cloudflare resolver)
src/checks.js   the checks, one function per area; returns findings
src/score.js    scoring and priority order
src/render.js   server-rendered HTML and plain text
src/verify.js   proof-of-control codes (HMAC, no storage)
src/deep.js     the owner-verified checks, fixed path list
src/fetcher.js  outbound HTTP with deadlines, redirect limits, body caps
src/ratelimit.js per-client rate limiting in a Durable Object
src/background.js the page background, served as /bg.js
src/ui.js       tap feedback for the cards, served as /ui.js
src/app.js      routing, caching, rate limiting, security headers
src/dev.mjs     local Node server
test/offline.mjs replayed fixtures, no network
test/net.mjs    fetcher limits against a local server
test/deep.mjs   deep checks against a local fake site
test/smoke.mjs  real-domain smoke test (npm run test:live)
```

A finding looks like this:

```js
{
  id: 'dmarc',
  area: 'email',
  title: 'DMARC (tells receivers what to do)',
  status: 'bad',              // good | warn | bad | info | skip
  summary: 'There is no DMARC record...',
  detail: ['...'],
  fix: { title: '...', steps: ['...'], snippet: { label: 'DNS record', text: '...' } }
}
```

## Staying up under load

Three things are deliberately boring and hard to break:

- **Rate limiting** is per client and lives in a Durable Object, so one client gets
  one counter no matter how many isolates Cloudflare runs. If the object is
  unavailable the in-memory counter takes over rather than blocking everyone.
- **Tests never touch the internet.** `npm test` replays saved check output from
  `test/fixtures/`, plus a local server for the fetcher and the deep checks. A real
  domain changing its DNS cannot turn the build red. `npm run test:live` is the
  opt-in real-domain smoke test; `npm run fixtures` re-captures the saved output
  when a check change is meant to change a score.
- **Outbound fetches are bounded.** Every request this site makes to someone
  else's server has a per-hop deadline, a deadline for the whole redirect chain, a
  redirect budget, and a byte cap on the response body (`src/fetcher.js`).

## Roadmap

1. Certificate expiry and issuer (needs a TLS handshake the serverless runtime cannot do alone; plan is a small optional probe service).
2. More verified-ownership checks: directory listing, common backup names, a wider but still fixed list.
3. Multi-domain reports for an organisation with several sites.
4. PDF export for board packets.
5. Optional email reminder to re-check every six months.

## License

MIT
