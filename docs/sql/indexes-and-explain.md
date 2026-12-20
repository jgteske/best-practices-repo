# Indexes & EXPLAIN

An index helps only if the planner can use it for the query you actually run.
The way to know is to ask: `EXPLAIN` shows the plan Postgres chose. The checks
on this page ask the same question through `plan_uses()`, so every "uses the
index" below is the planner's real answer on 200,000 rows.

Example: [`indexes-and-explain.sql`](https://github.com/jgteske/best-practices-repo/tree/main/examples/sql/indexes-and-explain.sql).

<<< ../../examples/sql/indexes-and-explain.sql#data{sql}

The planner chooses from **statistics** about each table. After a bulk load,
or a change in what the data looks like, run `analyze`. Autovacuum does it
eventually, but a plan made before then is a plan based on outdated
statistics.

## Reading a plan

<<< ../../examples/sql/indexes-and-explain.sql#first-index{sql}

Without the index:

```
 Seq Scan on events
   Filter: (account_id = 42)
```

With it, run as `explain (analyze, costs off, timing off, summary off, buffers off)`:

```
 Bitmap Heap Scan on events (actual rows=100.00 loops=1)
   Recheck Cond: (account_id = 42)
   Heap Blocks: exact=100
   ->  Bitmap Index Scan on events_account_idx (actual rows=100.00 loops=1)
         Index Cond: (account_id = 42)
         Index Searches: 1
```

Read a plan from the innermost (most indented) node outwards. Here the index
finds the 100 matching rows, then Postgres reads the table pages they're on.
`Heap Blocks: exact=100` shows that the 100 rows are spread over 100 different
pages, one page per row.

| Node | Means |
| --- | --- |
| `Seq Scan` | reads the whole table. Fine for small tables or when most rows match |
| `Index Scan` | walks the index, fetching each row from the table as it goes |
| `Index Only Scan` | answers from the index alone (every column it needs is in the index) |
| `Bitmap Index Scan` + `Bitmap Heap Scan` | collects matches from the index, then reads the pages in physical order. Used for medium-sized result sets |
| `Sort` | sorts in memory, or on disk when the result is too big for `work_mem` |

`explain` shows the plan. `explain analyze` **runs the query** and adds real
row counts and times. Compare the planner's estimated `rows=` with the actual
ones: a large gap usually means outdated or missing statistics. Don't run
`explain analyze` on an `update` or `delete` you don't want to happen, unless
it's inside a transaction you roll back.

## Composite indexes: column order matters

<<< ../../examples/sql/indexes-and-explain.sql#composite{sql}

The plan for "this account's latest 10 events", with only `(account_id)`:

```
 Limit
   ->  Sort
         Sort Key: created_at DESC
         ->  Bitmap Heap Scan on events
               Recheck Cond: (account_id = 42)
               ->  Bitmap Index Scan on events_account_idx
                     Index Cond: (account_id = 42)
```

And with `(account_id, created_at)`:

```
 Limit
   ->  Index Scan Backward using events_account_created_idx on events
         Index Cond: (account_id = 42)
```

An index on `(a, b)` is sorted by `a`, then by `b` within each `a`, like a phone
book sorted by last name, then first name. That lets it serve:

- `where a = ?`, and `where a = ? and b = ?`
- `where a = ? order by b` (no sort step), and `where a = ? and b > ?`

The rule of thumb: put **equality columns first**, then the column you sort or
range-filter on. A query on `b` alone can't use this order efficiently. Postgres
18 can sometimes *skip-scan* it when `a` has few distinct values, but don't
design around that. If a query filters on `b` alone, give it its own index.

Each index slows every write and takes disk space. Once `(account_id,
created_at)` exists, an index on `(account_id)` alone is redundant.

## Expression indexes

<<< ../../examples/sql/indexes-and-explain.sql#expression{sql}

An index on `email` stores `email` values. It can't answer a question about
`lower(email)`. This is the most common reason a query "ignores the index".
Index the exact expression the query uses, or store the value already
normalised. The same goes for `created_at::date`, `coalesce(...)` and
`col + 1`.

## Partial indexes

<<< ../../examples/sql/indexes-and-explain.sql#partial{sql}

When queries only ever look at a small slice of a table (unprocessed jobs,
purchases, non-deleted rows), index only that slice. The planner uses a partial
index when the query's `WHERE` implies the index's `WHERE`, so write the
condition the same way in both. A partial unique index also enforces rules
like "one *active* subscription per user":
`create unique index on subscriptions (user_id) where active`.
