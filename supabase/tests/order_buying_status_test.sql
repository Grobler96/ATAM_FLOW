-- Buying status per order (supabase/migrations/20261203000102).
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000b1', 'manager') on conflict do nothing;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, total_units) values
 ('BS1', '#BS1', 'A', now() + interval '9 days', 'awaiting_stock', false, 1, 5),
 ('BS2', '#BS2', 'B', now() + interval '9 days', 'awaiting_stock', false, 1, 5),
 ('BS3', '#BS3', 'C', now() + interval '9 days', 'awaiting_stock', false, 1, 5),
 ('BS4', '#BS4', 'D', now() + interval '9 days', 'ready_for_production', true, 1, 5);
select id as o1 from flow.orders where deco_order_id = 'BS1' \gset
select id as o2 from flow.orders where deco_order_id = 'BS2' \gset
select id as o3 from flow.orders where deco_order_id = 'BS3' \gset
select id as o4 from flow.orders where deco_order_id = 'BS4' \gset
insert into flow.order_lines (order_id, deco_workflow_item_id, sku, product_name, qty_required, is_active) values
 (:'o1', 9100001, 'BS-A', 'Polo', 5, true), (:'o2', 9100002, 'BS-A', 'Polo', 5, true), (:'o3', 9100003, 'BS-B', 'Cap', 5, true), (:'o4', 9100004, 'BS-A', 'Polo', 5, true);
select id as l2 from flow.order_lines where order_id = :'o2' \gset
select id as l3 from flow.order_lines where order_id = :'o3' \gset
insert into flow.suppliers (code, name, email) values ('BSS', 'Bs Supplier', 'bs@test.test') on conflict do nothing;
select id as sup from flow.suppliers where code = 'BSS' \gset

select pg_temp.assert((select buying_status from public.ui_order_buying where order_id = :'o1') = 'requires_po', 'nothing bought yet: requires PO');
select pg_temp.assert((select buying_status from public.ui_order_buying where order_id = :'o4') = 'received', 'a secured order has its stock');

-- a PO is raised for order 2: awaiting stock
insert into flow.purchase_orders (deco_po_id, po_number, supplier, supplier_ref_id, delivery_status, date_raised, is_active, origin, af_po_ref, po_status, po_date, currency)
 values (-91, 'BS-PO-1', 'Bs Supplier', :'sup', 'draft', now(), true, 'atam_flow', 'BS-PO-1', 'sent', current_date, 'GBP') returning id as p1 \gset
insert into flow.po_lines (po_id, line_no, sku, qty_expected, unit_cost) values (:'p1', 1, 'BS-A', 5, 3) returning id as pl1 \gset
insert into flow.po_line_sources (po_line_id, order_line_id, qty) values (:'pl1', :'l2', 5);
select pg_temp.assert((select buying_status from public.ui_order_buying where order_id = :'o2') = 'awaiting', 'a PO is raised and nothing is here yet: awaiting stock');
select pg_temp.assert((select buying_status from public.ui_order_buying where order_id = :'o1') = 'requires_po', 'an order with no PO is still requires PO');

-- some of order 3 is on the shelf, the rest on a PO: partial
insert into flow.stock_items (sku, qty_on_hand) values ('BS-B', 5) on conflict do nothing;
select id as st from flow.stock_items where sku = 'BS-B' limit 1 \gset
insert into flow.allocations (order_id, order_line_id, stock_item_id, source, qty, status) values (:'o3', :'l3', :'st', 'on_hand', 2, 'active');
insert into flow.po_lines (po_id, line_no, sku, qty_expected, unit_cost) values (:'p1', 2, 'BS-B', 3, 3) returning id as pl2 \gset
insert into flow.po_line_sources (po_line_id, order_line_id, qty) values (:'pl2', :'l3', 3);
select pg_temp.assert((select buying_status from public.ui_order_buying where order_id = :'o3') = 'partial', 'some on the shelf and the rest on order: partial stock');

-- the PO arrives and is fully covered from the shelf
delete from flow.po_line_sources where po_line_id = :'pl2';
update flow.allocations set qty = 5 where order_line_id = :'l3';
update flow.purchase_orders set po_status = 'received' where id = :'p1';
select pg_temp.assert((select buying_status from public.ui_order_buying where order_id = :'o3') = 'received', 'all booked in: stock received');
select pg_temp.assert(has_table_privilege('authenticated', 'public.ui_order_buying', 'select') and not has_table_privilege('anon', 'public.ui_order_buying', 'select'), 'only signed-in users read it');
\echo order_buying_status_test: OK
