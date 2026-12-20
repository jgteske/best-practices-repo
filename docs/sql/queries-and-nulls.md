# Queries & NULLs

The queries that cause the most trouble are the ones that run fine and return
the wrong rows. Nearly all of them come down to `NULL` or to where a join's
condition is written.

Example: [`queries-and-nulls.sql`](https://github.com/jgteske/best-practices-repo/tree/main/examples/sql/queries-and-nulls.sql).
It uses three customers (Ada, Bob, and Cy with no orders) and four orders, one
of them a guest checkout with `customer_id = NULL`.

## NULL means "unknown"

<<< ../../examples/sql/queries-and-nulls.sql#null-logic{sql}

SQL uses three-valued logic: `true`, `false` and `unknown` (`NULL`). Any
comparison with `NULL` is `unknown`, and `WHERE` keeps only rows where the
condition is `true`. So `where x = null` matches nothing, ever. Use `is null`,
or `is not distinct from` to compare two values that may be `NULL`.

## The `NOT IN` trap

<<< ../../examples/sql/queries-and-nulls.sql#not-in{sql}

`id not in (1, 2, null)` means `id <> 1 and id <> 2 and id <> null`, and the
last part is `unknown` for every row. One `NULL` from the subquery and the
answer is empty, with no error. The data that triggers it (a guest order, a
soft-deleted row) often shows up months after the query was written.

**Use `not exists` for "rows with no match".** It's never wrong in this way,
and the planner handles it at least as well.

## `LEFT JOIN`: conditions on the right table go in `ON`

<<< ../../examples/sql/queries-and-nulls.sql#left-join{sql}

A `LEFT JOIN` keeps left rows with no match by filling the right side with
`NULL`s. A `WHERE` condition on a right-hand column (`o.status = 'paid'`) is
`unknown` for exactly those rows, so it throws them away again. The query
becomes an inner join, and the customers you joined to keep are gone.

- Conditions that decide **which right rows match** go in `ON`.
- Conditions that decide **which result rows you want** go in `WHERE`.

`coalesce(sum(...), 0)` is the other half of the fix. A customer with no
matches gets a `sum` of `NULL`, not 0.

## Counting and summing

<<< ../../examples/sql/queries-and-nulls.sql#aggregates{sql}

| Expression | Counts |
| --- | --- |
| `count(*)` | rows |
| `count(col)` | rows where `col` is not `NULL` |
| `count(distinct col)` | distinct non-`NULL` values |
| `sum(col)` over no rows | `NULL`, so wrap it: `coalesce(sum(col), 0)` |

`FILTER (WHERE ...)` computes several conditional aggregates in one pass,
instead of `sum(case when ... then 1 else 0 end)` or one query per status.

## Window functions

<<< ../../examples/sql/queries-and-nulls.sql#window{sql}

`GROUP BY` collapses rows into one row per group. A **window function** computes
across a group of related rows (its `partition by`) and keeps every row. Use one
for rankings, "latest per group", running totals, and comparing a row with the
previous one (`lag()`).

<<< ../../examples/sql/queries-and-nulls.sql#distinct-on{sql}

For "the first row of each group", Postgres also has `DISTINCT ON`. It's
shorter, but it isn't standard SQL, and its `order by` must start with the
`distinct on` columns. Use `row_number()` when you need the top *n* per group
or portable SQL.
