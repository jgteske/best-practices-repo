# SQL & PostgreSQL

Most database bugs don't raise an error. A `NOT IN` with a `NULL` in its list
returns nothing, two requests read the same balance and one deposit
disappears, and a migration that ran in a second on a laptop locks the
production table for ten minutes. This guide covers the habits that prevent
these bugs: let the schema refuse bad data, know where `NULL` changes a query's
answer, check that a query uses the index you think it does, and change a live
schema in steps that don't stall traffic.

Everything here targets **PostgreSQL 18**. For SQLite from application code,
see the [Python](/python/sqlite) and [Node.js](/javascript/sqlite) pages.

## Every claim is checked

Every example is a real file under
[`examples/sql`](https://github.com/jgteske/best-practices-repo/tree/main/examples/sql).
`npm run check:sql` runs each one against a real Postgres server, in a fresh
database. Claims are written as calls to three small helpers, and psql stops at
the first one that fails:

<<< ../../examples/sql/_checks.sql#checks{sql}

So `select check_fails('...', '23505')` on a page means CI has seen that exact
statement fail with `unique_violation`. Where a race needs two sessions, the
script opens a second connection with
[`dblink`](https://www.postgresql.org/docs/current/dblink.html) and interleaves
the two by hand.

To run the checks yourself:

```bash
docker run -d --rm --name pg -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:18
PGHOST=localhost PGUSER=postgres PGPASSWORD=postgres npm run check:sql
```

## What's covered

<div class="vp-doc">

| Page | Focus |
| --- | --- |
| [Schema & Constraints](./schema-and-constraints) | Identity keys, `NOT NULL`/`CHECK`/`UNIQUE`/foreign keys, `ON DELETE`, `numeric` for money, `timestamptz`. |
| [Queries & NULLs](./queries-and-nulls) | Three-valued logic, the `NOT IN` trap, `LEFT JOIN` filters, aggregates and `FILTER`, window functions, `DISTINCT ON`. |
| [Indexes & EXPLAIN](./indexes-and-explain) | Reading a plan, composite index column order, expression and partial indexes. |
| [Transactions & Concurrency](./transactions-and-concurrency) | Atomicity, lost updates, `FOR UPDATE`, serialization failures and retries, upserts, `SKIP LOCKED` job queues. |
| [Safe Migrations](./safe-migrations) | Which `ALTER`s rewrite the table, `lock_timeout`, `NOT VALID` then `VALIDATE`, `CREATE INDEX CONCURRENTLY`, batched backfills. |

</div>
