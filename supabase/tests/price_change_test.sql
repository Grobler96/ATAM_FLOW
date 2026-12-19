-- Price-change guard: costs are logged on change, and open orders hit by a change are listed.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;

insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000b2', 'manager') on conflict do nothing;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);

insert into flow.suppliers (code, name, is_active) values ('PCGSUP', 'Price Guard Supplier', true) on conflict (code) do nothing;
select id as sup from flow.suppliers where code = 'PCGSUP' \gset
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, deco_status, stock_secured, total_units, third_party_flag) values
  ('PCG1', '#PCG1', 'Open Co', '2026-12-01 12:00+00', 'awaiting_stock', 9, false, 10, false),
  ('PCG2', '#PCG2', 'Shipped Co', '2026-12-01 12:00+00', 'dispatched', 9, false, 10, false);
insert into flow.order_lines (deco_workflow_item_id, order_id, sku, colour, size, product_name, qty_required, decoration_methods)
select v.wi, o.id, v.sku, 'Navy', 'M', 'Polo', v.q, '{embroidery}' from (values ('PCW1', 'PCG1', 'PCG-A', 10), ('PCW2', 'PCG1', 'PCG-B', 5), ('PCW3', 'PCG2', 'PCG-A', 10)) v(wi, oid, sku, q)
join flow.orders o on o.deco_order_id = v.oid;
insert into flow.supplier_offers (supplier_id, sku, unit_cost, is_preferred) values (:'sup', 'PCG-A', 3.00, true), (:'sup', 'PCG-B', 4.00, true);

-- 1. nothing logged for the first load
select pg_temp.assert((select count(*) = 0 from public.ui_price_changes where sku in ('PCG-A', 'PCG-B')), 'a first price is not a change');
-- 2. a price rise is logged and hits only the open order
update flow.supplier_offers set unit_cost = 3.50 where sku = 'PCG-A' and supplier_id = :'sup';
update flow.supplier_offers set unit_cost = 4.00 where sku = 'PCG-B' and supplier_id = :'sup';
select pg_temp.assert((select count(*) = 1 and bool_and(old_cost = 3.00 and new_cost = 3.50 and change_pct = 16.7) from public.ui_price_changes where sku = 'PCG-A'), 'the rise is logged with old, new and percent');
select pg_temp.assert((select count(*) = 0 from public.ui_price_changes where sku = 'PCG-B'), 'an unchanged price is not logged');
select pg_temp.assert((select lines_hit = 1 and extra_cost = 5.00 from public.ui_price_change_impact where order_ref = '#PCG1'), 'open order gets 10 x 0.50 extra');
select pg_temp.assert((select count(*) = 0 from public.ui_price_change_impact where order_ref = '#PCG2'), 'a dispatched order is left out');
-- 3. a price fall shows as a saving
update flow.supplier_offers set unit_cost = 3.20 where sku = 'PCG-A' and supplier_id = :'sup';
select pg_temp.assert((select extra_cost = -3.00 from public.ui_price_change_impact where order_ref = '#PCG1'), 'only the latest change counts: 3.50 to 3.20 is a saving of 0.30 x 10');
select 'price_change_test ok' as result;
