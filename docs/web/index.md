# Web Security & APIs

Most web security bugs belong to a few families: untrusted input treated as
code, secrets stored or compared carelessly, and a browser trusting a request
it shouldn't. Most API design mistakes are easy to make and hard to undo, like
an error format that's different on every endpoint, or paging that skips rows.
This guide covers the defences and conventions that prevent both, using only
Node's standard library, so every mechanism is visible instead of hidden in a
framework.

## Every attack really runs

The examples under
[`examples/web`](https://github.com/jgteske/best-practices-repo/tree/main/examples/web)
are executed by `npm run check:js`. Each one **reproduces the attack first**,
for example a shell command that creates a file or a `../` that reads a
secret. Then it shows the fix blocking it, with `node:assert` on both. The HTTP
examples start a real `node:http` server on a free port and call it with
`fetch`.

## What's covered

<div class="vp-doc">

| Page | Focus |
| --- | --- |
| [Injection](./injection) | Shell commands (`exec` vs `execFile`), path traversal, HTML escaping, and `javascript:` URLs. SQL injection is on the [SQLite page](/javascript/sqlite#why-sql-injection). |
| [Passwords & Sessions](./passwords-and-sessions) | scrypt hashing with stored parameters, constant-time comparison, login without user enumeration, hashed session tokens, cookie attributes. |
| [Headers, CORS & CSRF](./headers-cors-csrf) | A nonce-based CSP, HSTS and friends, CORS with an allow-list and `Vary: Origin`, preflights, and Origin checks against CSRF. |
| [API Design](./api-design) | Status codes, problem+json errors, validation errors, cursor pagination, idempotency keys, and `ETag`/`If-Match`. |

</div>

Related pages elsewhere: [schema validation with zod](/typescript/schema-validation),
[rate limiting](/javascript/timers-and-scheduling#rate-limiting), and
[HTTP in Node](/javascript/http-and-networking).
