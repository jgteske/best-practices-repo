-- Schema migrations on a live table: which changes rewrite the table, which take
-- locks that stall traffic, and the multi-step versions that avoid both.

create extension dblink;
select dblink_connect('other', format('dbname=%s user=%s', current_database(), current_user));

create table orders (
  id    bigint generated always as identity primary key,
  total integer not null,
  note  text
);
insert into orders (total, note)
select i % 500, case when i % 1000 = 0 then null else 'ok' end
from generate_series(1, 100000) as i;

-- relfilenode names the table's data file on disk. A new one means Postgres
-- copied every row into a new file (a rewrite), holding an exclusive lock the whole time.
create function data_file(t regclass) returns oid language sql
as $$ select relfilenode from pg_class where oid = t $$;

/* #region add-column */
-- Adding a column with a constant default only updates the catalog (since Postgres 11).
select data_file('orders') as before \gset
alter table orders add column currency text not null default 'EUR';
select check_that(data_file('orders') = :before, 'add column + default: no rewrite');

-- Changing a column's type rewrites the whole table.
alter table orders alter column total type bigint;
select check_that(data_file('orders') <> :before, 'alter column type: table rewritten');
/* #endregion add-column */

-- The rest of the table on the page, checked but not shown there.
alter table orders add column ref varchar(50);
select data_file('orders') as before \gset
alter table orders alter column ref type varchar(100);
select check_that(data_file('orders') = :before, 'widening varchar: no rewrite');
alter table orders alter column ref type text;
select check_that(data_file('orders') = :before, 'varchar -> text: no rewrite');
alter table orders drop column ref;
select check_that(data_file('orders') = :before, 'drop column: no rewrite');
alter table orders add column token float8 default random();
select check_that(data_file('orders') <> :before, 'volatile default: rewrite');
alter table orders drop column token;

/* #region not-null */
-- SET NOT NULL scans every row under an exclusive lock. Do it in two steps instead:
-- 1. Add the rule as NOT VALID (Postgres 18+): instant. Existing rows aren't
--    checked, but new ones are.
alter table orders add constraint orders_note_not_null not null note not valid;
select check_fails($$insert into orders (total, note) values (1, null)$$, '23502');

-- 2. VALIDATE scans the table, but with a lock that lets reads and writes go on.
--    It fails while old rows still break the rule...
select check_fails('alter table orders validate constraint orders_note_not_null', '23502');
-- ...so backfill them first, then validate.
update orders set note = '' where note is null;
alter table orders validate constraint orders_note_not_null;
select check_that(
  (select attnotnull from pg_attribute where attrelid = 'orders'::regclass and attname = 'note'),
  'note is now NOT NULL');
/* #endregion not-null */

/* #region lock-timeout */
-- A long-running transaction elsewhere holds a lock on the table...
select dblink_exec('other', 'begin');
select * from dblink('other', 'select count(*) from orders') as t(n bigint);

-- ...so ALTER TABLE must wait for it. Every query that arrives meanwhile queues
-- behind the ALTER, and the site stalls. A lock_timeout makes the migration give
-- up instead, so it can be retried later.
set lock_timeout = '200ms';
select check_fails('alter table orders add column paid_at timestamptz', '55P03');
reset lock_timeout;
select dblink_exec('other', 'rollback');
/* #endregion lock-timeout */

/* #region concurrently */
-- CREATE INDEX blocks writes to the table until it finishes.
-- CONCURRENTLY builds the index while writes go on, but it can't run in a transaction...
select check_fails('create index concurrently orders_total_idx on orders (total)', '25001');
-- ...so a migration tool must run it outside one (psql here is in autocommit mode).
create index concurrently orders_total_idx on orders (total);
select check_that(
  (select indisvalid from pg_index where indexrelid = 'orders_total_idx'::regclass),
  'concurrent index built and valid');
/* #endregion concurrently */

/* #region backfill */
-- Backfill a new column in batches, committing as you go, so no single
-- transaction holds locks on every row or bloats the table in one go.
alter table orders add column total_cents bigint;

create procedure backfill_total_cents(batch integer) language plpgsql as $$
declare
  last_id bigint := 0;
begin
  loop
    update orders set total_cents = total * 100
    where id > last_id and id <= last_id + batch;
    exit when not found;
    last_id := last_id + batch;
    commit;
  end loop;
end $$;

call backfill_total_cents(10000);
select check_that(not exists (select from orders where total_cents is null), 'every row backfilled');
/* #endregion backfill */

select dblink_disconnect('other');
