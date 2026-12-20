# Schema & Constraints

Application code checks its input in some places. The database sees every
write, from every service, script, migration and late-night `psql` session.
Rules about the data itself belong in the schema, where nothing can get around
them.

Example: [`schema-and-constraints.sql`](https://github.com/jgteske/best-practices-repo/tree/main/examples/sql/schema-and-constraints.sql).

## A schema that refuses bad data

<<< ../../examples/sql/schema-and-constraints.sql#tables{sql}

- **`bigint generated always as identity`** is the standard way to make a
  surrogate key. It replaces `serial`. `bigint` because running out of `int`
  (2.1 billion) on a busy table is a painful migration. `always` because the
  database owns the ids (see below).
- **`text` with a `CHECK`**, not `varchar(n)`. In Postgres, `varchar(n)` is
  `text` plus a length check. An arbitrary limit like 255 doesn't come from any
  real rule. Write the rule you actually mean.
- **`status` as `text` + `CHECK (... in (...))`** is easier to change than an
  `enum` type: a migration edits one constraint. A lookup table with a foreign
  key is the other good option, when the values need their own attributes.
- **Index your foreign keys.** Postgres indexes primary keys and unique
  constraints automatically, but not the referencing side of a foreign key.
  Without `orders_customer_id_idx`, every `delete from customers` scans
  `orders` to look for references.

## The database says no

<<< ../../examples/sql/schema-and-constraints.sql#refused{sql}

Each refused statement is a bug that never reaches the data. Your application
can catch these by **SQLSTATE** (`23505` and so on) and turn them into a
helpful message, for example "that email is already registered". For that,
the database must be the source of truth. A "check whether the email exists,
then insert" in application code still lets two concurrent sign-ups through.
The unique index doesn't.

The unique index is on `lower(email)`, so case variants count as the same
address. A plain `unique (email)` would accept `ADA@example.com` as a second
customer.

## What happens on delete

<<< ../../examples/sql/schema-and-constraints.sql#on-delete{sql}

| `ON DELETE` | Deleting the parent... | Use for |
| --- | --- | --- |
| `NO ACTION` (default) | fails if children exist (checked at the end of the statement, or at commit when deferred) | most references |
| `RESTRICT` | fails immediately, can't be deferred (SQLSTATE `23001`, not `23503`) | when you want that to be explicit |
| `CASCADE` | deletes the children too | parts that mean nothing alone: order items, memberships |
| `SET NULL` | sets the reference to `NULL` | optional links: "assigned to" |

Be careful with `CASCADE` on anything a person would miss. A `CASCADE` from
customers to orders turns deleting one test customer into deleting their order
history.

## Money and time

<<< ../../examples/sql/schema-and-constraints.sql#money{sql}

Use **`numeric(precision, scale)`** for money, or an integer number of the
smallest unit (cents). Never use `float8`/`real`. Postgres also has a `money`
type, but it depends on the server's locale setting. Avoid it.

<<< ../../examples/sql/schema-and-constraints.sql#timestamptz{sql}

Use **`timestamptz`** for "when did this happen". Despite the name, it stores
no time zone. It stores an instant (in UTC) and converts on the way in and out
using the session's `TimeZone`. Plain `timestamp` stores a wall-clock reading
with no zone, so `12:00+00` and `13:00+01` (the same moment) come out as two
different values. Use `timestamp`, or `date` + `time`, only for local times
that really are wall-clock times, like "the shop opens at 09:00".
