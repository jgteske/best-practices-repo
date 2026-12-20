/**
 * Passwords and sessions with node:crypto only: scrypt hashes, random session
 * tokens stored as hashes, and the cookie that carries them.
 *
 * Run: node examples/web/passwords-and-sessions.mjs
 */

import assert from "node:assert/strict";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);

// #region hash
// scrypt is slow and memory-hard on purpose, so guessing passwords from a
// leaked hash is expensive. These are OWASP's recommended minimums.
const PARAMS = { N: 2 ** 17, r: 8, p: 1 };
const KEY_LENGTH = 32;

async function hashPassword(password) {
  const salt = randomBytes(16); // unique per password: equal passwords get different hashes
  const key = await scryptAsync(password.normalize("NFKC"), salt, KEY_LENGTH, withMaxmem(PARAMS));
  // Store the parameters with the hash, so they can be raised later without breaking old hashes.
  const { N, r, p } = PARAMS;
  return `scrypt$${N}$${r}$${p}$${salt.toString("base64")}$${key.toString("base64")}`;
}

async function verifyPassword(password, stored) {
  const [scheme, N, r, p, salt, key] = stored.split("$");
  if (scheme !== "scrypt") return false;
  const expected = Buffer.from(key, "base64");
  const params = { N: Number(N), r: Number(r), p: Number(p) };
  const actual = await scryptAsync(password.normalize("NFKC"), Buffer.from(salt, "base64"),
    expected.length, withMaxmem(params));
  // A plain === can stop at the first differing byte, which leaks timing information.
  return timingSafeEqual(actual, expected);
}

// True when a hash was made with older parameters: rehash it at the next successful login.
function needsRehash(stored) {
  const [, N, r, p] = stored.split("$").map(Number);
  return N !== PARAMS.N || r !== PARAMS.r || p !== PARAMS.p;
}

// Node refuses scrypt above 32 MiB of memory by default; N=2^17, r=8 needs 128 MiB.
function withMaxmem({ N, r, p }) {
  return { N, r, p, maxmem: 256 * N * r };
}
// #endregion hash

const stored = await hashPassword("correct horse battery staple");
assert.notEqual(stored, await hashPassword("correct horse battery staple"), "salted: never the same twice");
assert.equal(await verifyPassword("correct horse battery staple", stored), true);
assert.equal(await verifyPassword("correct horse battery stapler", stored), false);
assert.equal(needsRehash(stored), false);
assert.equal(needsRehash(stored.replace(/^scrypt\$\d+/, "scrypt$16384")), true);

// #region login
const users = new Map([["ada@example.com", { id: 1, passwordHash: stored }]]);
// A real hash of a random password, so unknown users cost the same time as known ones.
const DUMMY_HASH = await hashPassword(randomBytes(16).toString("hex"));

async function login(email, password) {
  const user = users.get(email.trim().toLowerCase());
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  // One message for both cases, so the response can't be used to find out which emails exist.
  if (!user || !ok) return { error: "invalid email or password" };
  return { userId: user.id };
}
// #endregion login

assert.deepEqual(await login("Ada@Example.com ", "correct horse battery staple"), { userId: 1 });
assert.deepEqual(await login("ada@example.com", "wrong"), { error: "invalid email or password" });
assert.deepEqual(await login("nobody@example.com", "wrong"), { error: "invalid email or password" });

// #region tokens
const sessions = new Map(); // tokenHash -> session; in production, a database table

function createSession(userId) {
  // 32 random bytes from the OS CSPRNG. Never Math.random(), which is predictable.
  const token = randomBytes(32).toString("base64url");
  // Store only a hash of the token: a leaked sessions table then holds no usable logins.
  sessions.set(sha256(token), { userId, expiresAt: Date.now() + 7 * 24 * 3600_000 });
  return token; // sent to the browser once, in the cookie
}

function findSession(token) {
  const session = sessions.get(sha256(token));
  return session && session.expiresAt > Date.now() ? session : null;
}

function sha256(text) {
  return createHash("sha256").update(text).digest("base64url");
}
// #endregion tokens

const token = createSession(1);
assert.equal(token.length, 43, "256 bits, base64url-encoded");
assert.equal(findSession(token)?.userId, 1);
assert.equal(findSession(`${token.slice(0, -1)}x`), null);
assert.ok(![...sessions.keys()].includes(token), "the raw token is never stored");

// #region cookie
function sessionCookie(token, maxAgeSeconds) {
  return [
    `__Host-session=${token}`, // __Host- prefix: the browser rejects it unless Secure, Path=/ and no Domain
    "Path=/",
    "Secure",                  // HTTPS only
    "HttpOnly",                // invisible to JavaScript, so an XSS bug can't read it
    "SameSite=Lax",            // not sent on cross-site POSTs: the main defence against CSRF
    `Max-Age=${maxAgeSeconds}`,
  ].join("; ");
}
// #endregion cookie

const cookie = sessionCookie(token, 7 * 24 * 3600);
for (const attribute of ["Path=/", "Secure", "HttpOnly", "SameSite=Lax"]) {
  assert.ok(cookie.split("; ").includes(attribute), attribute);
}
assert.ok(!/domain=/i.test(cookie), "__Host- cookies must not set Domain");

console.log("passwords and sessions: hashing, login, tokens and cookie checked");
