-- Indexes: which ones a query can use, proven by asking the planner (plan_uses).
-- The data is generated, not random, so the plans are the same on every run.

/* #region data */
create table events (
  id         bigint generated always as identity primary key,
  account_id integer not null,
  kind       text not null,
  created_at timestamptz not null
);
-- 200,000 events across 2,000 accounts; 1 in 20 is a purchase.
insert into events (account_id, kind, created_at)
select i % 2000,
       case when i % 20 = 0 then 'purchase' else 'click' end,
       '2026-01-01'::timestamptz + i * interval '1 minute'
from generate_series(1, 200000) as i;

create table users (
  id    bigint generated always as identity primary key,
  email text not null
);
insert into users (email) select 'User' || i || '@Example.com' from generate_series(1, 50000) i;

-- The planner decides from statistics. After a bulk load, collect them.
analyze events, users;
/* #endregion data */

/* #region first-index */
-- No index on account_id: the only option is to read the whole table.
select check_that(plan_uses('select * from events where account_id = 42', 'Seq Scan'),
                  'no index: sequential scan');

create index events_account_idx on events (account_id);
analyze events;

-- About 100 of 200,000 rows match, so now the planner goes through the index.
select check_that(
  plan_uses('select * from events where account_id = 42', 'Bitmap Index Scan')
  or plan_uses('select * from events where account_id = 42', 'Index Scan'),
  'with an index: index scan');
/* #endregion first-index */

/* #region composite */
-- "An account's latest 10 events." With only (account_id), Postgres finds the
-- account's rows and then has to sort them.
select check_that(
  plan_uses('select * from events where account_id = 42 order by created_at desc limit 10', 'Sort'),
  'single-column index: needs a Sort');

-- With (account_id, created_at) the rows are already stored in that order, so
-- it walks the index backwards and stops after 10. There's no Sort step.
create index events_account_created_idx on events (account_id, created_at);
select check_that(
  not plan_uses('select * from events where account_id = 42 order by created_at desc limit 10', 'Sort'),
  'composite index: no Sort');

-- The composite index also covers queries on account_id alone (its leading
-- column), so the single-column one is now redundant: drop it.
drop index events_account_idx;
select check_that(
  not plan_uses('select * from events where account_id = 42', 'Seq Scan'),
  'leading column alone still uses the composite index');
/* #endregion composite */

/* #region expression */
create index users_email_idx on users (email);
-- The index stores email, not lower(email), so this query can't use it.
select check_that(
  plan_uses($$select * from users where lower(email) = 'user42@example.com'$$, 'Seq Scan'),
  'a function on the column hides it from a plain index');

-- Index the expression the query actually filters on.
create index users_email_lower_idx on users (lower(email));
analyze users;
select check_that(
  not plan_uses($$select * from users where lower(email) = 'user42@example.com'$$, 'Seq Scan'),
  'expression index is used');
/* #endregion expression */

/* #region partial */
-- Queries only ever look up recent purchases. A partial index holds just
-- those rows, so it's a fraction of the size of an index over every event.
create index events_purchases_idx on events (created_at) where kind = 'purchase';
create index events_created_idx on events (created_at);
select check_that(
  pg_relation_size('events_purchases_idx') * 10 < pg_relation_size('events_created_idx'),
  'partial index is under a tenth of the full one');
drop index events_created_idx;

select check_that(
  plan_uses($$select * from events where kind = 'purchase'
              and created_at > '2026-04-01' order by created_at limit 20$$, 'Index Scan'),
  'the partial index serves its query');
/* #endregion partial */
