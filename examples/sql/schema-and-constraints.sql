-- Schema design: let the database refuse bad data, instead of hoping every
-- code path that writes to it remembers the rules.

/* #region tables */
create table customers (
  id         bigint generated always as identity primary key,
  email      text not null,
  name       text not null check (name <> ''),
  created_at timestamptz not null default now()
);
-- Unique regardless of case: Ada@Example.com and ada@example.com are one customer.
create unique index customers_email_key on customers (lower(email));

create table orders (
  id          bigint generated always as identity primary key,
  customer_id bigint not null references customers on delete restrict,
  status      text not null default 'pending'
              check (status in ('pending', 'paid', 'shipped', 'cancelled')),
  total       numeric(12, 2) not null check (total >= 0),
  created_at  timestamptz not null default now()
);
-- Postgres indexes primary keys and unique constraints, but NOT foreign keys.
create index orders_customer_id_idx on orders (customer_id);

create table order_items (
  order_id   bigint not null references orders on delete cascade,
  sku        text not null,
  quantity   integer not null check (quantity > 0),
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  primary key (order_id, sku)
);
/* #endregion tables */

insert into customers (email, name) values ('ada@example.com', 'Ada');
insert into orders (customer_id, total) values (1, 30.00);
insert into order_items values (1, 'APPLE', 3, 10.00);

/* #region refused */
-- Each of these is a bug in some application code path. The database rejects
-- all of them, whichever service, script or psql session sends them.
select check_fails($$insert into customers (email, name) values ('ADA@example.com', 'Ada 2')$$,
                   '23505');  -- unique_violation: same email, different case
select check_fails($$insert into customers (email, name) values (null, 'Bob')$$,
                   '23502');  -- not_null_violation
select check_fails($$insert into orders (customer_id, total) values (999, 10)$$,
                   '23503');  -- foreign_key_violation: no customer 999
select check_fails($$insert into orders (customer_id, total, status) values (1, 10, 'payed')$$,
                   '23514');  -- check_violation: a typo in a status
select check_fails($$insert into order_items values (1, 'PEAR', 0, 1.00)$$,
                   '23514');  -- check_violation: zero quantity
select check_fails($$insert into customers (id, email, name) values (42, 'x@example.com', 'X')$$,
                   '428C9');  -- generated_always: ids come from the database
/* #endregion refused */

/* #region on-delete */
-- RESTRICT: a customer with orders can't be deleted out from under them.
-- (restrict_violation, 23001. The default, NO ACTION, raises 23503 instead.)
select check_fails('delete from customers where id = 1', '23001');
-- CASCADE: an order's items have no meaning without it, so they go with it.
delete from orders where id = 1;
select check_that(not exists (select from order_items where order_id = 1),
                  'items were deleted with their order');
/* #endregion on-delete */

/* #region money */
-- Floating point can't represent 0.1 exactly. numeric can, so use it for money.
select check_that(0.1::float8 + 0.2::float8 <> 0.3::float8, 'float8 is off by a rounding error');
select check_that(0.1::numeric + 0.2::numeric = 0.3::numeric, 'numeric is exact');
/* #endregion money */

/* #region timestamptz */
-- timestamptz stores an instant. The same instant written with two offsets is equal.
select check_that('2026-03-01 12:00+00'::timestamptz = '2026-03-01 13:00+01'::timestamptz,
                  'timestamptz compares instants');
-- timestamp (without time zone) drops the offset, so the instants come out unequal.
select check_that('2026-03-01 12:00+00'::timestamp <> '2026-03-01 13:00+01'::timestamp,
                  'timestamp ignores the offset');
/* #endregion timestamptz */
