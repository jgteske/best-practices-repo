-- Loaded by scripts/check-sql.sh before every example. Each claim on the SQL
-- pages is written as one of these calls, so a wrong claim fails the build.

/* #region checks */
-- Fails with `message` unless `condition` is true.
create function check_that(condition boolean, message text) returns void
language plpgsql as $$
begin
  if condition is not true then
    raise exception 'check failed: %', message;
  end if;
end $$;

-- Runs `statement` and fails unless it raises an error with this SQLSTATE
-- (for example 23505 unique_violation). The statement's effects are rolled back.
create function check_fails(statement text, expected_sqlstate text) returns void
language plpgsql as $$
begin
  execute statement;
  raise exception 'check failed: expected % from: %', expected_sqlstate, statement;
exception
  when others then
    if sqlstate = 'P0001' and sqlerrm like 'check failed:%' then
      raise;
    elsif sqlstate <> expected_sqlstate then
      raise exception 'check failed: expected %, got % (%) from: %',
        expected_sqlstate, sqlstate, sqlerrm, statement;
    end if;
end $$;

-- True if the planner's plan for `query` contains a node of this type
-- ('Index Scan', 'Seq Scan', 'Bitmap Heap Scan', ...).
create function plan_uses(query text, node_type text) returns boolean
language plpgsql as $$
declare
  plan json;
begin
  execute 'explain (format json) ' || query into plan;
  return plan::text like format('%%"Node Type": "%s"%%', node_type);
end $$;
/* #endregion checks */

-- The helpers have to catch their own mistakes, or every page built on them is unproven.
select check_that(true, 'passes');
do $$
begin
  perform check_that(false, 'must fail');
  raise exception 'check_that(false) did not fail';
exception when raise_exception then
  if sqlerrm <> 'check failed: must fail' then raise; end if;
end $$;
select check_fails('select 1/0', '22012');
do $$
begin
  perform check_fails('select 1', '22012');
  raise exception 'check_fails() accepted a statement that succeeded';
exception when raise_exception then
  if sqlerrm not like 'check failed: expected 22012%' then raise; end if;
end $$;
do $$
begin
  perform check_fails('select 1/0', '23505');
  raise exception 'check_fails() accepted the wrong error';
exception when raise_exception then
  if sqlerrm not like 'check failed: expected 23505, got 22012%' then raise; end if;
end $$;
select check_that(plan_uses('select 1', 'Result'), 'plan_uses sees the Result node');
