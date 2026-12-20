/**
 * Security headers, a nonce-based CSP, CORS with an allow-list, and an Origin
 * check against CSRF - on a real node:http server, called with fetch.
 *
 * Run: node examples/web/http-security.mjs
 */

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";

// #region headers
function securityHeaders(response, nonce) {
  // Only scripts carrying this response's nonce run. An injected <script> doesn't have it.
  response.setHeader("Content-Security-Policy", [
    "default-src 'self'",
    `script-src 'nonce-${nonce}' 'strict-dynamic'`,
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'", // nobody may frame this page (clickjacking)
  ].join("; "));
  response.setHeader("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
}
// #endregion headers

// #region cors
const ALLOWED_ORIGINS = new Set(["https://app.example.com"]);

function cors(request, response) {
  const origin = request.headers.origin;
  // The answer depends on the Origin header, so caches must keep one copy per origin.
  response.setHeader("Vary", "Origin");
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return false;
  response.setHeader("Access-Control-Allow-Origin", origin);
  response.setHeader("Access-Control-Allow-Credentials", "true");
  return true;
}

// Preflight: the browser asks before a cross-origin request with a JSON body,
// custom headers, or a method other than GET/HEAD/POST.
function preflight(request, response) {
  if (cors(request, response)) {
    response.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE");
    response.setHeader("Access-Control-Allow-Headers", "Content-Type, Idempotency-Key");
    response.setHeader("Access-Control-Max-Age", "600");
  }
  response.writeHead(204).end();
}
// #endregion cors

// #region csrf
// SameSite cookies stop most cross-site form posts. Checking Origin on every
// state-changing request also covers old browsers and same-site subdomains.
// Browsers send Origin on every POST. A missing one means a non-browser client,
// which has no ambient cookies to abuse, so it must use a token instead.
function originAllowed(request) {
  return ALLOWED_ORIGINS.has(request.headers.origin);
}
// #endregion csrf

const server = createServer((request, response) => {
  const nonce = randomBytes(16).toString("base64");
  securityHeaders(response, nonce);
  if (request.method === "OPTIONS") return preflight(request, response);
  cors(request, response);

  if (request.method === "POST" && !originAllowed(request)) {
    return response.writeHead(403).end("cross-site request refused");
  }
  if (request.url === "/") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return response.end(`<script nonce="${nonce}">console.log("allowed")</script>`);
  }
  response.writeHead(200, { "content-type": "application/json" }).end('{"ok":true}');
});
server.listen(0);
await once(server, "listening");
const base = `http://localhost:${server.address().port}`;

try {
  // Headers on every response, and a fresh nonce each time.
  const page = await fetch(`${base}/`);
  const csp = page.headers.get("content-security-policy");
  const nonce = /'nonce-([^']+)'/.exec(csp)[1];
  assert.ok((await page.text()).includes(`nonce="${nonce}"`), "the page's script carries the nonce");
  const again = (await fetch(`${base}/`)).headers.get("content-security-policy");
  assert.notEqual(again, csp, "a new nonce per response");
  assert.equal(page.headers.get("x-content-type-options"), "nosniff");

  // CORS: the allowed origin gets its own origin back; anyone else gets no CORS headers.
  const allowed = await fetch(`${base}/api`, { headers: { origin: "https://app.example.com" } });
  assert.equal(allowed.headers.get("access-control-allow-origin"), "https://app.example.com");
  assert.equal(allowed.headers.get("vary"), "Origin");
  const evil = await fetch(`${base}/api`, { headers: { origin: "https://evil.example" } });
  assert.equal(evil.headers.get("access-control-allow-origin"), null,
    "no header: the browser keeps the response from evil.example's script");

  // Preflight.
  const pre = await fetch(`${base}/api`, {
    method: "OPTIONS",
    headers: { origin: "https://app.example.com", "access-control-request-method": "PATCH" },
  });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get("access-control-allow-methods"), /PATCH/);

  // CSRF: a POST from another site is refused, whatever cookies it carries.
  assert.equal((await fetch(`${base}/api`, { method: "POST", headers: { origin: "https://evil.example" } })).status, 403);
  assert.equal((await fetch(`${base}/api`, { method: "POST" })).status, 403, "no Origin header: refused too");
  assert.equal((await fetch(`${base}/api`, { method: "POST", headers: { origin: "https://app.example.com" } })).status, 200);
} finally {
  server.close();
}

console.log("http security: headers, CSP nonce, CORS and CSRF checks passed");
