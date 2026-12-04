-- Goods in shows the sales order each PO line is for (supabase/migrations/20261204000106).
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
create temp table r (k text primary key, j jsonb);
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000b1', 'manager') on conflict do nothing;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);

insert into r select 'sup', public.supplier_save(null, '{"name": "GIO Supplier", "order_method": "email", "email": "orders@gio.test"}'::jsonb);
select j->>'id' as sup from r where k = 'sup' \gset
insert into flow.supplier_offers (supplier_id, sku, unit_cost) values (:'sup', 'GIO-1', 10.00), (:'sup', 'GIO-2', 5.00);
insert into r select 'p1', flow.create_purchase_order(:'sup', '[{"sku":"GIO-1","qty":5,"sources":[]},{"sku":"GIO-2","qty":4,"sources":[]}]'::jsonb, 'tester');
select j->>'po_id' as p1 from r where k = 'p1' \gset
select id as l1 from flow.po_lines where po_id = :'p1' and sku = 'GIO-1' \gset
select id as l2 from flow.po_lines where po_id = :'p1' and sku = 'GIO-2' \gset

insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, total_units) values
  ('GIO1', '#GIO1', 'Cust A', now() + interval '5 days', 'awaiting_stock', false, 1, 3), ('GIO2', '#GIO2', 'Cust B', now() + interval '6 days', 'awaiting_stock', false, 1, 2);
select id as o1 from flow.orders where deco_order_id = 'GIO1' \gset
select id as o2 from flow.orders where deco_order_id = 'GIO2' \gset
insert into flow.order_lines (order_id, deco_workflow_item_id, sku, product_name, qty_required, is_active) values (:'o1', 9998001, 'GIO-1', 'Tee', 3, true), (:'o2', 9998002, 'GIO-1', 'Tee', 2, true);
select id as ol1 from flow.order_lines where order_id = :'o1' \gset
select id as ol2 from flow.order_lines where order_id = :'o2' \gset
insert into flow.po_line_sources (po_line_id, order_line_id, qty) values (:'l1', :'ol1', 3), (:'l1', :'ol2', 2);

select pg_temp.assert((select for_orders = array['#GIO1', '#GIO2'] from public.ui_po_lines where id = :'l1'), 'a line shows every sales order it is for, in order');
select pg_temp.assert((select for_orders is null from public.ui_po_lines where id = :'l2'), 'a line with no sources shows none');
select pg_temp.assert(has_table_privilege('authenticated', 'public.ui_po_lines', 'select'), 'logged-in users can still read the view');
select pg_temp.assert((select count(*) = 2 from public.ui_po_lines where po_id = :'p1'), 'no lines gained or lost');
\echo goods_in_sales_orders_test: OK
