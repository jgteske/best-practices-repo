# Headers, CORS & CSRF

The browser enforces a lot of security on your behalf, but only when the server
asks for it with headers. This page covers the headers every HTML response
should send, how CORS really works (it loosens a restriction, it doesn't add
protection), and how to stop other sites from sending requests with your
users' cookies.

Example: [`http-security.mjs`](https://github.com/jgteske/best-practices-repo/tree/main/examples/web/http-security.mjs).
It runs a real `node:http` server and checks every header with `fetch`.

## Security headers and a nonce-based CSP

<<< ../../examples/web/http-security.mjs#headers{js}

**Content-Security-Policy** tells the browser which scripts may run. With a
**nonce**, a random value that's new on every response, only `<script nonce="...">`
tags that your server wrote can run. A script injected by an XSS bug doesn't
know the nonce, so it's blocked. `'strict-dynamic'` lets those trusted scripts
load further scripts, so bundlers and lazy loading keep working.

- Never reuse a nonce across responses, and never cache a page together with
  its nonce. The example checks that every response gets a fresh one.
- Avoid `'unsafe-inline'` in `script-src`: it turns the CSP off for inline
  scripts.
- Roll out a CSP with `Content-Security-Policy-Report-Only` first. Browsers
  report violations without blocking anything, so you find out what would
  break.

| Header | Effect |
| --- | --- |
| `Strict-Transport-Security` | the browser uses HTTPS only for this host from now on, so it can't be downgraded to HTTP. [Raise it in steps](./managing-https#make-https-the-only-way-in) |
| `X-Content-Type-Options: nosniff` | the browser trusts `Content-Type` instead of guessing, so an uploaded `.txt` can't run as a script |
| `Referrer-Policy: strict-origin-when-cross-origin` | other sites see your origin, not full URLs that may contain tokens or ids |
| `frame-ancestors 'none'` (CSP) | no other site can put your page in a frame. Replaces `X-Frame-Options` |

## CORS: who may read your responses

<<< ../../examples/web/http-security.mjs#cors{js}

By default, a script on `evil.example` **can send** a request to your API, but
**can't read** the response. That's the same-origin policy. CORS is how your
server relaxes that for specific origins. So CORS isn't a defence: a missing
CORS header doesn't stop a request from reaching your server.

- **Use an allow-list.** Reflecting whatever `Origin` arrives, together with
  `Allow-Credentials: true`, lets every website read every logged-in user's
  data.
- `Access-Control-Allow-Origin: *` is fine for truly public, cookie-free data.
  Browsers refuse to combine it with credentials.
- **Send `Vary: Origin`** whenever the response depends on the origin.
  Otherwise a CDN may serve one origin's CORS headers to another.
- A **preflight** (`OPTIONS`) happens before a cross-origin request with a JSON
  body, custom headers, or a method like `PATCH` or `DELETE`.
  `Access-Control-Max-Age` lets the browser cache the answer.

## CSRF: requests your user didn't mean to send

<<< ../../examples/web/http-security.mjs#csrf{js}

A form on another site can `POST` to yours. If the browser attaches the
session cookie, that request runs as your user. Since CORS only controls
*reading* responses, it doesn't help here. Two layers do:

1. **`SameSite=Lax` (or `Strict`) cookies.** The browser doesn't send them on
   cross-site `POST`s. Lax has been the default in Chromium for years, but set
   it explicitly.
2. **Check `Origin` on every state-changing request.** Browsers send it on
   every `POST`. This also covers sibling subdomains, which count as
   "same-site" for `SameSite`.

GET requests must never change anything. SameSite=Lax still sends cookies on a
top-level GET navigation, so a link alone could trigger it. Synchronizer
tokens (a hidden form field that must match the session) are the classic
third layer, for frameworks that already provide them.

APIs authenticated with an `Authorization: Bearer` header aren't exposed to
CSRF at all, because the browser never attaches that header on its own.
