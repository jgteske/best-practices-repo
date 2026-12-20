-- Querying: the NULL rules and join mistakes that return wrong rows without any error.

create table customers (
  id   bigint primary key,
  name text not null
);
create table orders (
  id          bigint primary key,
  customer_id bigint references customers,  -- null for a guest checkout
  status      text not null,
  total       numeric(12, 2) not null,
  created_at  timestamptz not null
);
insert into customers values (1, 'Ada'), (2, 'Bob'), (3, 'Cy');
insert into orders values
  (1, 1,    'paid',    30.00, '2026-01-05'),
  (2, 1,    'paid',    20.00, '2026-02-10'),
  (3, 2,    'pending', 15.00, '2026-01-20'),
  (4, null, 'paid',    50.00, '2026-01-25');  -- guest

/* #region null-logic */
-- NULL means "unknown", so comparing with it gives unknown (NULL), not true or false.
select check_that((null = null) is null, 'null = null is null, not true');
select check_that((1 <> null) is null, '1 <> null is null, not true');
-- IS [NOT] DISTINCT FROM treats NULL as a value you can compare.
select check_that(null is not distinct from null, 'two nulls are not distinct');
select check_that(1 is distinct from null, '1 is distinct from null');
/* #endregion null-logic */

/* #region not-in */
-- "Customers who never ordered." NOT IN returns NO rows here: the guest order's
-- NULL customer_id makes every `id <> null` unknown, so no row passes the filter.
select check_that(
  (select count(*) from customers
   where id not in (select customer_id from orders)) = 0,
  'NOT IN with a NULL in the list matches nothing');

-- NOT EXISTS asks the question you meant, and gives the right answer.
select check_that(
  (select array_agg(name) from customers c
   where not exists (select from orders o where o.customer_id = c.id)) = array['Cy'],
  'NOT EXISTS finds Cy');
/* #endregion not-in */

/* #region left-join */
-- "Every customer with their paid total." Filtering the right-hand table in
-- WHERE removes the NULL-extended rows, so the LEFT JOIN behaves like an INNER JOIN.
select check_that(
  (select count(*) from customers c
   left join orders o on o.customer_id = c.id
   where o.status = 'paid') = 2,
  'WHERE on the right table drops Bob and Cy');

-- Put the condition in ON, and every customer stays.
select check_that(
  (select array_agg(name || '=' || paid order by name) from (
     select c.name, coalesce(sum(o.total), 0) as paid
     from customers c
     left join orders o on o.customer_id = c.id and o.status = 'paid'
     group by c.name) t) = array['Ada=50.00', 'Bob=0', 'Cy=0'],
  'ON keeps customers without paid orders');
/* #endregion left-join */

/* #region aggregates */
select check_that((select count(*) from orders) = 4, 'count(*) counts rows');
select check_that((select count(customer_id) from orders) = 3, 'count(col) skips nulls');
-- sum() over no rows is NULL, not 0.
select check_that((select sum(total) from orders where status = 'refunded') is null,
                  'sum of nothing is null');
-- FILTER: several conditional aggregates in one pass over the table.
select check_that(
  (select row(count(*) filter (where status = 'paid'),
              count(*) filter (where status = 'pending'))::text from orders) = '(3,1)',
  'FILTER counts per status');
/* #endregion aggregates */

/* #region window */
-- Window functions compute across related rows and keep every row.
-- Latest order per customer: number each customer's orders newest first and keep row 1.
with ranked as (
  select o.*, row_number() over (partition by customer_id order by created_at desc) as n
  from orders o
  where customer_id is not null
)
select check_that(
  (select array_agg(id order by id) from ranked where n = 1) = array[2, 3]::bigint[],
  'latest order: #2 for Ada, #3 for Bob');

-- Running total over time.
select check_that(
  (select array_agg(running order by created_at) from (
     select created_at, sum(total) over (order by created_at) as running
     from orders) t) = array[30.00, 45.00, 95.00, 115.00]::numeric[],
  'running total');
/* #endregion window */

/* #region distinct-on */
-- Postgres-only shortcut for "first row per group": DISTINCT ON + ORDER BY.
select check_that(
  (select array_agg(id order by id) from (
     select distinct on (customer_id) id
     from orders
     where customer_id is not null
     order by customer_id, created_at desc) t) = array[2, 3]::bigint[],
  'DISTINCT ON gives the same answer');
/* #endregion distinct-on */
