# Safe Migrations

Every migration works on an empty development database. In production, the
table has millions of rows and a steady stream of queries. The same `ALTER`
can then copy the whole table, or wait behind one slow transaction while every
other query queues up behind the `ALTER`. This page covers which changes are
dangerous and how to make them in safe steps.

Example: [`safe-migrations.sql`](https://github.com/jgteske/best-practices-repo/tree/main/examples/sql/safe-migrations.sql).
It detects a table rewrite the way Postgres records it: the table gets a new
data file (`relfilenode`).

## Rewrite or not?

<<< ../../examples/sql/safe-migrations.sql#add-column{sql}

A rewrite copies every row into a new file while holding an `ACCESS EXCLUSIVE`
lock, which blocks even `select`s. It takes as long as copying the table.

| Change | Cost |
| --- | --- |
| add a nullable column, or one with a constant default | instant (catalog only) |
| add a column with a volatile default (`default random()`, `clock_timestamp()`) | rewrite |
| change a column's type (`int` → `bigint`, `text` → `int`) | rewrite, plus rebuilding its indexes |
| `varchar(50)` → `varchar(100)` or `text` | instant |
| `set not null` | full scan under an exclusive lock. Use the steps below |
| add a `CHECK` or foreign key | full scan, unless added `NOT VALID` |
| `create index` | blocks writes until done. Use `concurrently` |
| drop a column | instant (the column is hidden, and its space is reclaimed later) |

## Always set a `lock_timeout`

<<< ../../examples/sql/safe-migrations.sql#lock-timeout{sql}

Even an instant `ALTER` needs a brief exclusive lock. If a long transaction
(a report, an idle session left open by a script) holds the table, the `ALTER`
waits. While it waits, every new query on the table queues behind it, and the
site goes down. The `ALTER` itself would have taken milliseconds.

Start every migration with `set lock_timeout = '2s'` (or similar). It's
better for the migration to fail and retry than for the site to stall.
`statement_timeout` limits the total time in the same way.

## Constraints: `NOT VALID`, then `VALIDATE`

<<< ../../examples/sql/safe-migrations.sql#not-null{sql}

`NOT VALID` adds a constraint without checking the existing rows, so it's
instant, and new writes are checked from that moment on. `VALIDATE
CONSTRAINT` then checks the old rows under a lock that lets reads and writes
continue. The same two steps work for `CHECK` and foreign key constraints.

Before Postgres 18, `NOT NULL` couldn't be `NOT VALID`. The workaround was a
`check (col is not null) not valid`, then `validate`, then `set not null`
(which skips its scan when a valid check proves it), then dropping the check.

## `CREATE INDEX CONCURRENTLY`

<<< ../../examples/sql/safe-migrations.sql#concurrently{sql}

`concurrently` builds the index without blocking writes. It takes longer,
and it can't run inside a transaction block, so tools that wrap each migration
in a transaction need a per-migration opt-out (for example, Rails'
`disable_ddl_transaction!` or Django's `atomic = False`). If it fails partway,
it leaves an **invalid** index behind. Check `pg_index.indisvalid`, then drop
the index and try again.

## Backfill in batches

<<< ../../examples/sql/safe-migrations.sql#backfill{sql}

A single `update orders set ...` over millions of rows runs as one huge
transaction. It locks every row it touches until it ends, and it leaves a
dead copy of each row for vacuum to clean up. Batches with a `commit` in
between (allowed in a procedure since Postgres 11) keep each transaction
short. Walk the primary key in ranges rather than using `offset`, which gets
slower with every batch.

## Expand, migrate, contract

You can't rename a column or change its meaning in one deploy without breaking
the running version of the app, which still uses the old name. Split the
change over several deploys:

1. **Expand**: add the new column or table. The old code ignores it.
2. **Write both**: deploy code that writes old and new, then backfill
   existing rows in batches.
3. **Switch reads**: deploy code that reads the new column.
4. **Contract**: once nothing uses the old column, drop it.

Each step is backwards compatible with the code that's running when it lands,
so any one deploy can be rolled back on its own.
