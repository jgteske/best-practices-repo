# Transactions & Concurrency

A single request is easy to get right. Bugs appear when two requests touch the
same rows at the same time, which never happens in a local test and always
happens in production eventually.

Example: [`transactions-and-concurrency.sql`](https://github.com/jgteske/best-practices-repo/tree/main/examples/sql/transactions-and-concurrency.sql).
Each race on this page really happens. The script opens a second connection
with `dblink` and runs its statements in between its own:

<<< ../../examples/sql/transactions-and-concurrency.sql#setup{sql}

## All or nothing

<<< ../../examples/sql/transactions-and-concurrency.sql#atomic{sql}

Put every change that must happen together (a debit and its credit, an order
and its items) in one transaction. If any statement fails, the transaction
rolls back and none of its changes are applied. Without `begin`, every
statement is its own transaction. Here, the `check_fails` helper wraps the
`do` block in a savepoint, and that is what gets rolled back.

## Lost updates

<<< ../../examples/sql/transactions-and-concurrency.sql#lost-update{sql}

The bug: read a value into the application, compute, write it back. If
another session writes in between, its change is overwritten. Postgres's
default isolation level, `READ COMMITTED`, does not prevent this.

The fixes, in order of preference:

1. **Do the arithmetic in the `UPDATE`.** `set balance = balance + 10` always
   works on the current row, so there's no window for another write.
2. **Lock the row before reading it** (next section), when the new value needs
   logic you can't express in SQL.
3. **Optimistic locking**: add a `version` column and
   `update ... set version = version + 1 where id = $1 and version = $2`. If
   it updates 0 rows, someone else got there first, so reload and retry.

## `SELECT ... FOR UPDATE`

<<< ../../examples/sql/transactions-and-concurrency.sql#for-update{sql}

`for update` locks the selected rows until the transaction ends. Any other
session that wants to change them waits. Keep these transactions **short**,
and never wait for a user or an HTTP call while holding the lock. To avoid
deadlocks, have every code path lock rows in the same order (for example, by
`id`). A session that waits too long should give up: set `lock_timeout`, and
treat SQLSTATE `55P03` as "busy, try again".

## Serialization failures are normal

<<< ../../examples/sql/transactions-and-concurrency.sql#serialization{sql}

Under `REPEATABLE READ`, a transaction works from one snapshot taken at its
first statement. That is what you want for a consistent report. Under
`SERIALIZABLE`, Postgres also guarantees that the result is the same as
running the transactions one at a time. Both levels keep that promise by
**aborting** a transaction with SQLSTATE `40001` when it can't be kept.

So code that uses these levels must **retry the whole transaction** on `40001`
(and on `40P01`, deadlock detected), from `begin` onwards, a few times with a
short backoff. Retrying only the failed statement doesn't help, because the
snapshot is the problem. Most drivers and ORMs leave this retry to you.

| Level | Sees | Use for |
| --- | --- | --- |
| `READ COMMITTED` (default) | a new snapshot for each statement | most requests, with the fixes above |
| `REPEATABLE READ` | one snapshot for the whole transaction | consistent reports and exports |
| `SERIALIZABLE` | as if transactions ran one at a time | invariants that span rows ("at most 3 bookings per day"), with retries |

## Upserts

<<< ../../examples/sql/transactions-and-concurrency.sql#upsert{sql}

"If the row exists, update it, otherwise insert it", written as a `select`
followed by an `insert` or `update`, is a race: two sessions both see no row
and both insert. `insert ... on conflict` does it in one statement, relying on
a unique constraint. `excluded` refers to the row you tried to insert. Use
`on conflict do nothing` for "insert if missing", for example to make a
request idempotent with a unique request id.

## A job queue with `SKIP LOCKED`

<<< ../../examples/sql/transactions-and-concurrency.sql#skip-locked{sql}

`for update skip locked` makes a table a safe work queue. Each worker claims
the first row that no one else holds, instead of everyone waiting on job 1.
Claim the job, do the work, and mark it done in the same transaction. If the
worker crashes, its transaction rolls back and the job becomes available again.
For anything bigger, a library built on this pattern (pg-boss, Procrastinate,
river) handles retries and scheduling for you.
