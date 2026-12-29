# HTTPS for Your Own Sites

Getting a certificate is free and automatic today, so the work is choosing one
tool to own it and noticing when it stops working. This page covers both.
[How HTTPS Works](./https) explains the background.

## Which tool to use

Let one thing at the edge of your setup handle HTTPS: the platform, or a **reverse
proxy** in front of your apps. The apps speak plain HTTP on a private address and
never touch a certificate.

| Your setup | Use | What you do |
| --- | --- | --- |
| Static site on GitHub Pages, Netlify, Vercel, Cloudflare Pages | The platform | Add your domain and DNS record. On GitHub Pages, also tick "Enforce HTTPS" |
| Apps on [Coolify](/servers/coolify) | Its built-in proxy | Enter the domain with `https://` |
| Your own server | [Caddy](https://caddyserver.com/docs/automatic-https) | Write the hostname in a short config file |
| A server that already runs nginx or Apache | [Certbot](https://certbot.eff.org/) | Run it once. It installs a timer for renewals |
| Private tools for you or your team | [Tailscale](/ai/paperclip-tailscale) | Nothing is open to the internet |
| Local development | Plain `http://localhost`, or [mkcert](https://github.com/FiloSottile/mkcert) | See [below](#https-on-your-own-machine) |

**Recommendation:** use what your platform includes. On your own server without
one, choose Caddy, because HTTPS is its default instead of something you add.

Don't run two of these for the same hostname. They'd compete for ports 80 and 443.

## Setting it up with Caddy

1. **DNS:** point an `A` record (and `AAAA`, if you use IPv6) at the server. Check
   it with `dig +short example.com`.
2. **Firewall:** open ports 80 and 443. Port 80 is still needed, for the redirect and
   for proving that you control the domain.
3. **Config:** this is the complete file:

<<< ../../examples/servers/https/Caddyfile{text}

Check it with `caddy validate`, then load it with `systemctl reload caddy`.

- **Keep Caddy's data directory.** It holds the certificates and keys. In a
  container, put `/data` on a volume. Otherwise every restart requests new
  certificates until you hit the CA's rate limit.
- **Leave the cipher settings alone.** The defaults are good and improve with
  updates. If you do configure TLS yourself, allow only TLS 1.2 and 1.3.

## How the certificate gets issued

Caddy, Certbot and Coolify all use the same protocol, **ACME**. The CA sets a
challenge that only someone in control of the domain can solve:

| Challenge | You prove control by | Use it when |
| --- | --- | --- |
| HTTP-01 | Serving a file on port 80 | The normal case: a public web server |
| TLS-ALPN-01 | Answering a special handshake on port 443 | Port 80 is blocked. Caddy tries this by itself |
| DNS-01 | Creating a TXT record | You need a wildcard (`*.example.com`), or the server isn't reachable from the internet |

- **DNS-01 needs an API token for your DNS.** Whoever steals it could take over your
  domain, so limit it to that one zone.
- **Test against the CA's staging environment.** Let's Encrypt limits how often you
  can request a certificate, and a misconfigured loop can lock you out for days. Use
  `certbot certonly --dry-run`, or `acme_ca` with the staging URL in Caddy.
- **Consider a CAA record**, such as `example.com. CAA 0 issue "letsencrypt.org"`. It
  tells all other CAs to refuse your domain. List every CA your tools use, because
  Caddy can fall back to ZeroSSL, and a CDN may use its own.

## Renewal: automate it, then watch it

Certificates are getting shorter, so renewing by hand is no longer realistic:

| From | Let's Encrypt default | Maximum for any public CA |
| --- | --- | --- |
| March 15, 2026 | 90 days | 200 days |
| February 10, 2027 | 64 days | 200 days |
| March 15, 2027 | 64 days | 100 days |
| February 16, 2028 | 45 days | 100 days |
| March 15, 2029 | 45 days | 47 days |

Sources: [Let's Encrypt's schedule](https://letsencrypt.org/2025/12/02/from-90-to-45.html)
and the [industry-wide limits](https://support.dnsimple.com/articles/announcement-ssl-certificate-validity-changes/).

- **Look for fixed intervals.** A cron job that renews every 60 days will fail with
  45-day certificates. Current tools renew after about two thirds of the lifetime, or
  when the CA tells them to.
- **Reload the server after renewal.** Caddy does this itself. With Certbot, the nginx
  and Apache plugins do too, but other setups need a `--deploy-hook`. A renewed file
  that the server never loaded is a common cause of "expired" outages.
- **Test it:** `certbot renew --dry-run`, and `systemctl list-timers` to see that the
  timer exists.
- **Monitor expiry from outside.** Let's Encrypt no longer sends reminder emails. Most
  uptime services can check it. Tools renew with about a third of the lifetime left, so alert a few
  days after that point: by then, automatic renewal has clearly failed.

If you'd rather check it yourself, this is all it takes:

<<< ../../examples/web/https.mjs#expiry{js}

It connects like a visitor, so it sees the certificate that's really being served,
not the file on disk.

## Make HTTPS the only way in

1. **Redirect HTTP to HTTPS**, permanently. Caddy and most platforms do it for you.
2. **Send HSTS** (`Strict-Transport-Security`). A redirect alone leaves the first
   request unprotected. With HSTS, the browser goes straight to HTTPS on every later
   visit.
3. **Mark cookies `Secure`**, so they never travel over HTTP. See
   [the session cookie](./passwords-and-sessions#the-session-cookie).
4. **Load everything over `https://`.** Browsers block HTTP scripts on HTTPS pages.

::: warning HSTS is hard to undo
Browsers remember it for the whole `max-age`, and visitors can't click past a
certificate error during that time. Start with `max-age=300`, then a week, then
a year or more. Add `includeSubDomains` only when **every** subdomain has HTTPS,
including old and internal ones. Add `preload` only if you're sure it's forever:
that list is built into browsers, and getting off it takes months.
:::

## Behind the proxy

- **Same machine:** plain HTTP to `127.0.0.1` or over a private Docker network is fine.
  Make sure the app's port isn't [published to the internet](/servers/docker), or
  people can go around HTTPS.
- **Across a network:** encrypt that part too, with TLS or a VPN like WireGuard or
  Tailscale. For PostgreSQL, use `sslmode=verify-full`. `sslmode=require` encrypts, but
  doesn't check who answers.
- **Behind a CDN like Cloudflare:** choose "Full (strict)". "Flexible" sends traffic
  from the CDN to your server unencrypted, while visitors still see a padlock.
- **Tell the app it's behind HTTPS.** The proxy sends `X-Forwarded-Proto: https`, and
  frameworks need a setting to trust it (Express: `trust proxy`). Without it, you get
  redirect loops or missing `Secure` cookies. Trust it only from your own proxy, because
  clients can send that header too.

## HTTPS on your own machine

Browsers treat `http://localhost` as secure, so most development needs no
certificate. When you do need HTTPS, for a custom hostname or to test something
that depends on it, use mkcert:

```bash
mkcert -install                      # create a CA that only this machine trusts
mkcert shop.test localhost 127.0.0.1 # writes a certificate and a key
```

Never share or commit mkcert's `rootCA-key.pem`. Anyone who has it can impersonate
any website to your browser.

## Checking your setup

```bash
curl -vI https://example.com          # certificate, TLS version and headers
curl -I http://example.com            # should be a redirect to https://
openssl s_client -connect example.com:443 -servername example.com </dev/null \
  | openssl x509 -noout -subject -issuer -dates
```

- [SSL Labs](https://www.ssllabs.com/ssltest/) grades a public site. Tick "Do not show
  the results on the boards" to keep the result off its public list.
- [testssl.sh](https://testssl.sh/) runs the same kind of checks from your terminal, so it
  works for internal servers.
- [crt.sh](https://crt.sh/) lists every certificate issued for your domain, including
  any you didn't ask for.

## When it breaks

| Symptom | Likely cause |
| --- | --- |
| Certificate has expired | Renewal failed, or the server wasn't reloaded. Check the proxy's or Certbot's logs |
| Name doesn't match | The hostname isn't in the certificate (often `www`), or DNS points at another server |
| Works in the browser, fails in `curl` or an app | The intermediate certificate is missing. Serve `fullchain.pem`, not `cert.pem` |
| No certificate gets issued | DNS doesn't point here yet, port 80 is closed, an old `AAAA` record points elsewhere, or a CAA record forbids it |
| Too many redirects | The CDN is set to "Flexible", or the app doesn't trust `X-Forwarded-Proto` |
| Too many certificates already issued | Rate limit. Wait, and use staging until the setup works |

## Rules of thumb

- One tool owns HTTPS, at the edge. Apps don't handle certificates.
- Automate renewal, and monitor expiry from outside.
- Raise HSTS in steps.
- Never fix a certificate error by turning off verification.
- Keep private keys out of Git, images and chat.
