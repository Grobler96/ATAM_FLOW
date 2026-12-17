-- An order DecoNetwork still calls "awaiting" can be released by hand; the release sticks across the hourly read, and can be put back.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000c7001', 'manager'), ('00000000-0000-0000-0000-0000000c7002', 'viewer') on conflict do nothing;
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, total_units) values ('RELP1', '#RELP1', 'Release', now() + interval '9 days', 'awaiting_stock', false, 8, 5);
select id as o1 from flow.orders where deco_order_id = 'RELP1' \gset

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000c7002', false);
set role authenticated;
select pg_temp.assert((public.order_release_to_production(:'o1', 'x')->>'ok')::boolean = false, 'a viewer cannot release an order');
reset role;
select pg_temp.assert((select order_status from flow.orders where id = :'o1') = 'awaiting_stock', 'and it stays in Awaiting stock');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000c7001', false);
set role authenticated;
select pg_temp.assert((public.order_release_to_production(:'o1', 'Stock is on the shelf')->>'ok')::boolean, 'a manager can release it');
select pg_temp.assert((public.order_release_to_production(:'o1', null)->>'ok')::boolean = false, 'a second release is refused');
select pg_temp.assert((select count(*) from public.ui_order_release where order_id = :'o1') = 1, 'the order screen can see the release');
reset role;
select pg_temp.assert((select order_status::text from flow.orders where id = :'o1') = 'ready_for_production', 'it is now Ready to produce');
select pg_temp.assert((select stock_secured from flow.orders where id = :'o1'), 'its stock counts as secured');

-- the hourly DecoNetwork read writes "awaiting" again: the release holds
update flow.orders set deco_status = 9, order_status = 'awaiting_stock', stock_secured = false where id = :'o1';
select pg_temp.assert((select order_status::text from flow.orders where id = :'o1') = 'ready_for_production', 'the release holds when DecoNetwork still says awaiting');
select pg_temp.assert((select count(*) from flow.po_requirements(null) where order_id = :'o1') = 0, 'and it no longer shows as needing stock bought');

-- put it back
set role authenticated;
select pg_temp.assert((public.order_unrelease(:'o1', 'no')->>'ok')::boolean = false, 'putting it back needs a reason');
select pg_temp.assert((public.order_unrelease(:'o1', 'Stock was not there after all')->>'ok')::boolean, 'a manager can put it back');
reset role;
select pg_temp.assert((select order_status::text from flow.orders where id = :'o1') = 'awaiting_stock' and not (select stock_secured from flow.orders where id = :'o1'), 'it is back in Awaiting stock');

-- release again, then DecoNetwork moves it on: DecoNetwork is in charge again
set role authenticated; select public.order_release_to_production(:'o1', null); reset role;
update flow.orders set deco_status = 1, stock_secured = true, order_status = 'ready_for_production' where id = :'o1';
select pg_temp.assert((select released_at from flow.orders where id = :'o1') is null, 'the release is cleared once DecoNetwork moves the order on');
select 'release_to_production_test OK' as result;
