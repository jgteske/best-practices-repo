# API Design

An HTTP API is a contract with clients you don't control. They may be on old
versions, retry on any timeout, and depend on your error messages. Most
conventions here exist so a client can handle every endpoint the same way:
one error format, status codes that mean what they say, safe retries, and
paging that doesn't skip rows.

Example: [`api-design.mjs`](https://github.com/jgteske/best-practices-repo/tree/main/examples/web/api-design.mjs).
It's a small orders API on `node:http`, with each behaviour checked through
`fetch`.

## Status codes that mean something

| Code | Use for |
| --- | --- |
| `200 OK` | a successful read or update that returns the resource |
| `201 Created` + `Location` | a successful create. `Location` says where the new resource lives |
| `204 No Content` | a success with nothing to return (`DELETE`) |
| `400 Bad Request` | a request you can't make sense of: malformed JSON, a bad query parameter |
| `401` / `403` | not logged in / logged in but not allowed |
| `404 Not Found` | no such resource. Also use it for resources the user mustn't know exist |
| `409 Conflict` | conflicts with the current state: duplicate, wrong state transition |
| `412` / `428` | a stale `If-Match` / a missing required `If-Match` (see below) |
| `422 Unprocessable Content` | well-formed, but invalid: a failed validation |
| `429 Too Many Requests` + `Retry-After` | rate limited |
| `500` / `503` | your bug / temporarily unavailable. Clients may retry these |

The 4xx codes tell the client to change the request. The 5xx codes say it was
the server's fault. Retry logic depends on that difference, so never return
`200` with `{"error": ...}` in the body.

## One error format: problem+json

<<< ../../examples/web/api-design.mjs#problem{js}

[RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) defines `application/problem+json`:
`type`, `title`, `status` and `detail`, plus any extra members you need. Using it
everywhere means a client writes one error handler. Return **every** validation
error at once, each pointing at its field (a JSON Pointer such as `/quantity`),
so a form can show them all instead of one per attempt.

Never put stack traces, SQL or internal ids in an error body. Log those on the
server, under a request id that you also return to the client.

## Cursor pagination

<<< ../../examples/web/api-design.mjs#pagination{js}

`?offset=40&limit=20` has two problems. The database still reads and discards
the first 40 rows, so deep pages get slow. And when rows are added or removed
while someone is paging, every row shifts. The example adds an order while the
client is on page 1. With offsets, page 2 starts with a row page 1 already
showed. With a cursor ("the rows after this one") the client sees every order
exactly once.

- Sort by something **unique**. `created_at` alone isn't, because two rows can
  share a timestamp. `(created_at, id)` is. In SQL the cursor becomes
  `where (created_at, id) < ($1, $2) order by created_at desc, id desc`, backed
  by an index on those columns (see [composite indexes](/sql/indexes-and-explain#composite-indexes-column-order-matters)).
- Keep the cursor **opaque** (base64url), so you can change what's inside, and
  **validate** it when it comes back, because it's client input like any other.
- **Cap `limit`.** A client asking for `limit=1000000` is a denial-of-service
  attack, accidental or not.

## Idempotency keys

<<< ../../examples/web/api-design.mjs#idempotency{js}

If a `POST /orders` times out, the client can't know whether the order was
created. Retrying without protection risks a duplicate order. With an
`Idempotency-Key` header (a UUID the client generates once per operation), the
server stores the first response under that key and **replays** it for every
retry. Reusing a key with a different body is a client bug, which gets `422`.

In production, store the keys in the same database transaction as the order
itself, with a unique constraint and a TTL (24 hours is common). Then two
retries racing each other can't both get through (see
[upserts](/sql/transactions-and-concurrency#upserts)). `GET`, `PUT` and `DELETE`
are idempotent by definition and don't need keys.

## `ETag` and `If-Match`

<<< ../../examples/web/api-design.mjs#etag{js}

Two people open the same order and both save. Without a check, the second save
silently overwrites the first. With an `ETag` (here, the row's version), the
client sends back the version its edit was based on in `If-Match`, and an
outdated one gets `412 Precondition Failed`. The client then reloads and shows
the conflict. Returning `428` when `If-Match` is missing makes the check
impossible to forget. It's the HTTP form of the optimistic locking in
[lost updates](/sql/transactions-and-concurrency#lost-updates).
