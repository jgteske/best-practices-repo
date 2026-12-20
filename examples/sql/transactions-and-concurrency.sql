-- Transactions and concurrency. A race needs two sessions, so this script opens
-- a real second connection ("other") with dblink and interleaves the two by hand.

/* #region setup */
create extension dblink;
select dblink_connect('other', format('dbname=%s user=%s', current_database(), current_user));

create table accounts (
  id      bigint primary key,
  balance numeric(12, 2) not null check (balance >= 0)
);
insert into accounts values (1, 100), (2, 0);
/* #endregion setup */

/* #region atomic */
-- A transfer is two updates. If the second one fails, the first is undone too:
-- a transaction applies all of its changes or none of them.
select check_fails($$
  do $t$ begin
    update accounts set balance = balance + 500 where id = 2;
    update accounts set balance = balance - 500 where id = 1;  -- would go negative
  end $t$
$$, '23514');
select check_that((select balance from accounts where id = 2) = 0,
                  'the credit was rolled back with the failed debit');
/* #endregion atomic */

/* #region lost-update */
-- Read-modify-write in application code: both sessions read 100 and add 10.
do $$
declare
  seen numeric;
begin
  select balance into seen from accounts where id = 1;           -- this session reads 100
  perform dblink_exec('other',
    'update accounts set balance = 100 + 10 where id = 1');      -- the other reads 100, writes 110
  update accounts set balance = seen + 10 where id = 1;          -- this one writes 110 too
end $$;
select check_that((select balance from accounts where id = 1) = 110,
                  'two deposits of 10, but the balance only rose by 10');

-- Fix 1: let the database do the arithmetic. Each UPDATE reads the latest committed row.
update accounts set balance = 100 where id = 1;
select dblink_exec('other', 'update accounts set balance = balance + 10 where id = 1');
update accounts set balance = balance + 10 where id = 1;
select check_that((select balance from accounts where id = 1) = 120, 'both deposits counted');
/* #endregion lost-update */

/* #region for-update */
-- Fix 2, when the new value needs logic outside SQL: lock the row while you decide.
select dblink_exec('other', $$set lock_timeout = '200ms'$$);
begin;
select balance from accounts where id = 1 for update;
-- The other session now has to wait for this transaction. It gives up after its lock_timeout.
select check_fails($$select dblink_exec('other', 'update accounts set balance = 0 where id = 1')$$,
                   '55P03');  -- lock_not_available
update accounts set balance = balance - 20 where id = 1;
commit;
select check_that((select balance from accounts where id = 1) = 100, 'only the locked update applied');
/* #endregion for-update */

/* #region serialization */
-- REPEATABLE READ: the transaction sees one snapshot. If a row it updates was
-- changed by someone else after that snapshot, Postgres refuses rather than
-- silently overwrite it. The application must catch 40001 and retry the whole transaction.
begin isolation level repeatable read;
select balance from accounts where id = 1;                       -- snapshot taken: 100
select dblink_exec('other', 'update accounts set balance = balance + 1 where id = 1');
select check_fails('update accounts set balance = balance - 30 where id = 1',
                   '40001');  -- serialization_failure
rollback;
select check_that((select balance from accounts where id = 1) = 101,
                  'the other session''s update stands');
/* #endregion serialization */

/* #region upsert */
-- Insert-or-update in one statement: no "select, then insert" race between sessions.
create table page_views (
  path  text primary key,
  views bigint not null
);
insert into page_views values ('/home', 1)
on conflict (path) do update set views = page_views.views + excluded.views;
select dblink_exec('other', $$
  insert into page_views values ('/home', 1)
  on conflict (path) do update set views = page_views.views + excluded.views$$);
select check_that((select views from page_views where path = '/home') = 2, 'both views counted');
/* #endregion upsert */

/* #region skip-locked */
-- A job queue: each worker claims a different job without waiting on the others.
create table jobs (
  id   bigint primary key,
  done boolean not null default false
);
insert into jobs (id) select generate_series(1, 3);

begin;
select id from jobs where not done order by id limit 1 for update skip locked;   -- claims job 1
select check_that(
  (select id from dblink('other',
     'select id from jobs where not done order by id limit 1 for update skip locked')
   as t(id bigint)) = 2,
  'the second worker skips the locked job and gets job 2');
update jobs set done = true where id = 1;
commit;
/* #endregion skip-locked */

select dblink_disconnect('other');
