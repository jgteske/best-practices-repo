# Passwords & Sessions

Assume the database will leak one day: a backup, a misconfigured replica,
an SQL injection. What the attacker gets from the users and sessions tables
then depends on choices made now. Hashes should be slow to crack, and session
tokens should be stored in a form that can't be used to log in.

Example: [`passwords-and-sessions.mjs`](https://github.com/jgteske/best-practices-repo/tree/main/examples/web/passwords-and-sessions.mjs).
It uses only `node:crypto`.

## Hashing passwords

<<< ../../examples/web/passwords-and-sessions.mjs#hash{js}

- **Use a password hash, not a plain hash.** SHA-256 is designed to be fast,
  so an attacker can try billions of guesses per second. scrypt (built into
  Node) and Argon2id (via the `argon2` package) are slow and use a lot of
  memory on purpose. bcrypt is fine too, but it silently ignores everything
  after 72 bytes.
- **A random salt per password** means two users with the same password get
  different hashes, and precomputed tables (rainbow tables) don't work.
- **Store the parameters with the hash.** Hardware gets faster, so the cost
  should go up over time. `needsRehash()` spots old hashes, and you rehash at
  the next successful login, the only time you have the plain password.
- **Compare with `timingSafeEqual`.** It takes the same time whether the
  first or the last byte differs. Both buffers must have the same length,
  which they do here because the derived key's length comes from the stored one.
- **`normalize("NFKC")`** makes a password typed as composed `é` match one
  typed as `e` + combining accent.

Use the async `scrypt`. `scryptSync` blocks the event loop for every login,
which takes about 300 ms per hash with these parameters on a typical laptop.

## Logging in

<<< ../../examples/web/passwords-and-sessions.mjs#login{js}

Return the **same error** for "no such user" and "wrong password". Otherwise
the login form tells anyone which emails have accounts. Also hash something
when the user doesn't exist. Without the dummy hash, unknown emails get a
reply about 300 ms faster, which leaks the same information through timing.
Password-reset and sign-up forms need the same care ("if that address is
registered, we've sent an email").

Limit login attempts per account and per IP address (see
[rate limiting](/javascript/timers-and-scheduling#rate-limiting)), or slow
hashing just slows down each guess of an online attack.

## Session tokens

<<< ../../examples/web/passwords-and-sessions.mjs#tokens{js}

- Use **`randomBytes`, never `Math.random()`**. Math.random isn't
  cryptographically secure, so its output can be predicted. 32 bytes (256
  bits) can't be guessed.
- **Store a hash of the token.** The browser holds the token and the database
  holds its SHA-256. A fast hash is fine here, unlike for passwords, because
  the token is random, not something a person chose. Whoever reads a leaked
  sessions table can't log in with it.
- Give sessions an expiry, delete them on logout, and **issue a new token at
  login** and whenever privileges change. Reusing a token from before login
  lets an attacker who planted it ride along (session fixation).

## The session cookie

<<< ../../examples/web/passwords-and-sessions.mjs#cookie{js}

| Attribute | Protects against |
| --- | --- |
| `HttpOnly` | JavaScript reading the cookie: an XSS bug can't steal the session |
| `Secure` | sending it over plain HTTP |
| `SameSite=Lax` | sending it on cross-site `POST`s, `fetch`es and iframes, which stops most CSRF. `Strict` also drops it on links from other sites |
| `__Host-` prefix | a subdomain or plain-HTTP page setting or overriding the cookie |
| no `Domain` | the cookie being shared with every subdomain |

A cookie with these attributes is a better place for a session token than
`localStorage`, because any script on the page can read `localStorage`.
