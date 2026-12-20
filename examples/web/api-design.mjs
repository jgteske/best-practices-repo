/**
 * HTTP API design on node:http: problem+json errors, validation errors, cursor
 * pagination, idempotency keys and ETag/If-Match - each one exercised with fetch.
 *
 * Run: node examples/web/api-design.mjs
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";

// #region problem
// One error format for every endpoint: RFC 9457 "Problem Details".
function problem(response, status, title, extra = {}) {
  const body = JSON.stringify({ type: "about:blank", status, title, ...extra });
  response.writeHead(status, { "content-type": "application/problem+json" }).end(body);
}

function validateOrder(input) {
  const errors = [];
  if (typeof input?.sku !== "string" || input.sku === "") {
    errors.push({ pointer: "/sku", detail: "must be a non-empty string" });
  }
  if (!Number.isInteger(input?.quantity) || input.quantity < 1) {
    errors.push({ pointer: "/quantity", detail: "must be an integer of at least 1" });
  }
  return errors;
}
// #endregion problem

// #region pagination
// Keyset ("cursor") pagination: "the next 20 after this row", not "skip 40 rows".
// The cursor is opaque to clients: they pass back what they were given.
const encodeCursor = (order) => Buffer.from(JSON.stringify([order.createdAt, order.id])).toString("base64url");
function decodeCursor(cursor) {
  // The cursor comes back from the client, so treat it as untrusted input.
  const value = JSON.parse(Buffer.from(cursor, "base64url").toString());
  if (!Array.isArray(value) || !value.every(Number.isInteger)) throw new Error("bad cursor");
  return value;
}

function listPage(orders, { limit, cursor }) {
  // Newest first, with id as a tie-breaker so the order is total (no two rows compare equal).
  const sorted = orders.toSorted((a, b) => b.createdAt - a.createdAt || b.id - a.id);
  let start = 0;
  if (cursor) {
    const [createdAt, id] = decodeCursor(cursor);
    start = sorted.findIndex((o) => o.createdAt < createdAt || (o.createdAt === createdAt && o.id < id));
    if (start === -1) start = sorted.length;
  }
  const items = sorted.slice(start, start + limit);
  const more = start + limit < sorted.length;
  return { items, nextCursor: more ? encodeCursor(items.at(-1)) : null };
}
// #endregion pagination

// #region idempotency
// A client that times out can't know if its POST went through. With an
// Idempotency-Key it can simply retry: the server replays the first response.
const idempotency = new Map(); // key -> { fingerprint, status, body }; in production: a table with a TTL

async function withIdempotency(request, response, rawBody, handle) {
  const key = request.headers["idempotency-key"];
  if (!key) return problem(response, 400, "Idempotency-Key header required");
  const fingerprint = createHash("sha256").update(rawBody).digest("hex");
  const seen = idempotency.get(key);
  if (seen && seen.fingerprint !== fingerprint) {
    return problem(response, 422, "Idempotency-Key reused with a different request");
  }
  if (seen) {
    return response.writeHead(seen.status, { "content-type": "application/json", "idempotent-replayed": "true" })
      .end(seen.body);
  }
  const { status, body, headers } = handle();
  if (status < 500) idempotency.set(key, { fingerprint, status, body }); // don't cache server errors
  response.writeHead(status, { "content-type": "application/json", ...headers }).end(body);
}
// #endregion idempotency

// #region etag
// Optimistic concurrency: the ETag is the version the client last saw. A PATCH
// based on an old version gets 412, instead of silently overwriting someone else's change.
function updateOrder(request, response, order, changes) {
  const ifMatch = request.headers["if-match"];
  if (!ifMatch) return problem(response, 428, "If-Match header required");
  if (ifMatch !== etag(order)) return problem(response, 412, "Order was changed by someone else");
  Object.assign(order, changes, { version: order.version + 1 });
  response.writeHead(200, { "content-type": "application/json", etag: etag(order) }).end(JSON.stringify(order));
}
const etag = (order) => `"${order.id}-v${order.version}"`;
// #endregion etag

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// A tiny in-memory API using the pieces above.
const orders = [];
let clock = Date.parse("2026-01-01");
let nextId = 1;

async function handle(request, response) {
  const url = new URL(request.url, "http://localhost");
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const rawBody = Buffer.concat(chunks).toString();

  if (request.method === "GET" && url.pathname === "/orders") {
    const limit = Number(url.searchParams.get("limit") ?? 20);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return problem(response, 400, "Bad limit", { detail: "limit must be 1-100" });
    }
    let page;
    try {
      page = listPage(orders, { limit, cursor: url.searchParams.get("cursor") });
    } catch {
      return problem(response, 400, "Bad cursor");
    }
    return response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(page));
  }

  if (request.method === "POST" && url.pathname === "/orders") {
    const input = parseJson(rawBody);
    if (input === undefined) return problem(response, 400, "Malformed JSON");
    const errors = validateOrder(input);
    if (errors.length) return problem(response, 422, "Validation failed", { errors });
    return withIdempotency(request, response, rawBody, () => {
      const order = { id: nextId++, sku: input.sku, quantity: input.quantity, createdAt: clock++, version: 1 };
      orders.push(order);
      return { status: 201, body: JSON.stringify(order), headers: { location: `/orders/${order.id}` } };
    });
  }

  const match = /^\/orders\/(\d+)$/.exec(url.pathname);
  const order = match && orders.find((o) => o.id === Number(match[1]));
  if (!order) return problem(response, 404, "Not found");
  if (request.method === "GET") {
    return response.writeHead(200, { "content-type": "application/json", etag: etag(order) }).end(JSON.stringify(order));
  }
  if (request.method === "PATCH") {
    const input = parseJson(rawBody);
    if (input === undefined) return problem(response, 400, "Malformed JSON");
    const changes = { quantity: input.quantity };
    const errors = validateOrder({ ...order, ...changes });
    if (errors.length) return problem(response, 422, "Validation failed", { errors });
    return updateOrder(request, response, order, changes);
  }
  problem(response, 405, "Method not allowed");
}

// An error thrown in an async handler never reaches node:http: without this the request hangs.
const server = createServer((request, response) => {
  handle(request, response).catch(() => {
    if (!response.headersSent) problem(response, 500, "Internal error");
  });
});
server.listen(0);
await once(server, "listening");
const base = `http://localhost:${server.address().port}`;

const post = (body, key) => fetch(`${base}/orders`, {
  method: "POST",
  headers: { "content-type": "application/json", ...(key && { "idempotency-key": key }) },
  body: JSON.stringify(body),
});

try {
  // Validation: every problem at once, each pointing at its field.
  const invalid = await post({ sku: "", quantity: 0 }, "k0");
  assert.equal(invalid.status, 422);
  assert.equal(invalid.headers.get("content-type"), "application/problem+json");
  assert.deepEqual((await invalid.json()).errors.map((e) => e.pointer), ["/sku", "/quantity"]);

  // Idempotency: the retry gets the same order back, and only one order exists.
  const first = await post({ sku: "APPLE", quantity: 2 }, "key-1");
  assert.equal(first.status, 201);
  assert.equal(first.headers.get("location"), "/orders/1");
  const retry = await post({ sku: "APPLE", quantity: 2 }, "key-1");
  assert.equal(retry.headers.get("idempotent-replayed"), "true");
  assert.equal((await retry.json()).id, (await first.json()).id);
  assert.equal(orders.length, 1);
  assert.equal((await post({ sku: "PEAR", quantity: 1 }, "key-1")).status, 422, "same key, different body");
  assert.equal((await post({ sku: "PEAR", quantity: 1 })).status, 400, "no key");

  // Pagination: walk all pages while a new order arrives in the middle.
  for (let i = 2; i <= 5; i++) await post({ sku: `SKU${i}`, quantity: 1 }, `key-${i}`);
  const seen = [];
  let cursor = null;
  do {
    const page = await (await fetch(`${base}/orders?limit=2${cursor ? `&cursor=${cursor}` : ""}`)).json();
    seen.push(...page.items.map((o) => o.id));
    if (seen.length === 2) await post({ sku: "LATE", quantity: 1 }, "key-late"); // lands on page 1, already read
    cursor = page.nextCursor;
  } while (cursor);
  assert.deepEqual(seen, [5, 4, 3, 2, 1], "no order repeated or skipped");
  // Offset paging over the same data: the new order shifts every row down by one,
  // so "skip 2, take 2" starts with order 4, which page 1 already showed.
  const all = (await (await fetch(`${base}/orders?limit=100`)).json()).items.map((o) => o.id);
  assert.deepEqual(all.slice(2, 4), [4, 3], "offset page 2 repeats order 4");
  assert.equal((await fetch(`${base}/orders?limit=500`)).status, 400);
  assert.equal((await fetch(`${base}/orders?cursor=not-a-cursor`)).status, 400);

  // ETag / If-Match: a stale update is refused.
  const got = await fetch(`${base}/orders/1`);
  const tag = got.headers.get("etag");
  const patch = (ifMatch) => fetch(`${base}/orders/1`, {
    method: "PATCH", body: JSON.stringify({ quantity: 3 }), headers: ifMatch ? { "if-match": ifMatch } : {},
  });
  assert.equal((await patch(tag)).status, 200);
  assert.equal((await patch(tag)).status, 412, "the same, now outdated, ETag");
  assert.equal((await patch(null)).status, 428);
  const broken = await fetch(`${base}/orders/1`, { method: "PATCH", body: "{oops" });
  assert.equal(broken.status, 400);
  const zero = await fetch(`${base}/orders/1`, { method: "PATCH", body: '{"quantity":0}', headers: { "if-match": tag } });
  assert.equal(zero.status, 422, "PATCH is validated like POST");
} finally {
  server.close();
}

console.log("api design: errors, validation, idempotency, pagination and ETags checked");
