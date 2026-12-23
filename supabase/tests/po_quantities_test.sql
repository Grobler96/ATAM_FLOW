-- Raising a purchase order for part of what the orders need (options.quantities). Runs after all migrations.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;

insert into flow.suppliers (code, name, email, lead_time_days, delivery_cost) values ('ZQT', 'Quantity SL', 'o@zqt.test', 2, 0);
select id as sup from flow.suppliers where code = 'ZQT' \gset
insert into flow.stock_items (sku, product_name, colour, size, qty_on_hand) values ('QT-A', 'Polo', 'Navy', 'M', 0), ('QT-B', 'Hoodie', 'Black', 'L', 0);
insert into flow.supplier_offers (supplier_id, sku, unit_cost, is_preferred) values (:'sup', 'QT-A', 4, true), (:'sup', 'QT-B', 10, true);
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, deco_status, stock_secured, total_units) values
  ('POQ-1', '#QT1', 'Early', '2026-12-01 12:00+00', 'awaiting_stock', 9, false, 25), ('POQ-2', '#QT2', 'Late', '2026-12-20 12:00+00', 'awaiting_stock', 9, false, 10);
insert into flow.order_lines (deco_workflow_item_id, order_id, sku, colour, size, product_name, qty_required, decoration_methods)
select v.wi, o.id, v.sku, v.c, v.s, v.pn, v.q, '{embroidery}' from (values ('POQ-W1','POQ-1','QT-A','Navy','M','Polo',20), ('POQ-W2','POQ-1','QT-B','Black','L','Hoodie',5), ('POQ-W3','POQ-2','QT-A','Navy','M','Polo',10)) v(wi, oid, sku, c, s, pn, q)
join flow.orders o on o.deco_order_id = v.oid;
select array_agg(id)::text as oids from flow.orders where deco_order_id in ('POQ-1', 'POQ-2') \gset
create temp table r (k text, j jsonb);

-- the shape the page sends: skus empty, quantities filled in
insert into r select 'a', flow.create_po_for_orders(:'sup', :'oids'::uuid[], 'tester', '{"live":true,"skus":[],"quantities":{"QT-A":12}}');
select (j->>'po_id')::uuid as po from r where k = 'a' \gset
select pg_temp.assert((select (j->>'ok')::bool and (j->>'live')::bool from r where k = 'a'), 'a part order goes live: ' || (select j::text from r where k = 'a'));
select pg_temp.assert((select count(*) from flow.po_lines where po_id = :'po') = 1 and (select qty_expected from flow.po_lines where po_id = :'po') = 12, 'only the listed item, only the amount asked for');
select pg_temp.assert((select s.qty from flow.po_line_sources s join flow.po_lines l on l.id = s.po_line_id join flow.order_lines ol on ol.id = s.order_line_id where l.po_id = :'po' and ol.deco_workflow_item_id = 'POQ-W3') = 10, 'the order due last is covered first');
select pg_temp.assert((select s.qty from flow.po_line_sources s join flow.po_lines l on l.id = s.po_line_id join flow.order_lines ol on ol.id = s.order_line_id where l.po_id = :'po' and ol.deco_workflow_item_id = 'POQ-W1') = 2, 'and the rest goes to the one before it');
select pg_temp.assert((select sum(qty_needed) from flow.po_requirements(:'oids'::uuid[]) where sku = 'QT-A') = 18, 'what was left out still shows as needed');

-- never more than the orders need, and nothing at all when every amount is nought
insert into r select 'b', flow.create_po_for_orders(:'sup', :'oids'::uuid[], 'tester', '{"skus":[],"quantities":{"QT-B":500,"QT-A":0}}');
select pg_temp.assert((select sum(qty_expected) from flow.po_lines where po_id = (select (j->>'po_id')::uuid from r where k = 'b')) = 5, 'asking for too many buys what is needed');
insert into r select 'c', flow.create_po_for_orders(:'sup', :'oids'::uuid[], 'tester', '{"skus":[],"quantities":{"QT-A":0}}');
select pg_temp.assert((select j->>'ok' = 'false' and j->>'error' like 'nothing left to order%' from r where k = 'c'), 'nothing asked for, nothing raised');
-- skus on its own still works, and an empty list still buys nothing (this is what protects an older database)
insert into r select 'd', flow.create_po_for_orders(:'sup', :'oids'::uuid[], 'tester', '{"skus":[]}');
select pg_temp.assert((select j->>'ok' = 'false' from r where k = 'd'), 'an empty list of items buys nothing');
insert into r select 'e', flow.create_po_for_orders(:'sup', :'oids'::uuid[], 'tester', '{"skus":["QT-A"]}');
select pg_temp.assert((select sum(qty_expected) from flow.po_lines where po_id = (select (j->>'po_id')::uuid from r where k = 'e')) = 18, 'without quantities the full amount is bought, as before');
select pg_temp.assert(not has_function_privilege('authenticated', 'flow.create_po_for_orders(uuid,uuid[],text,jsonb)', 'execute'), 'a browser login still cannot call it directly');

update flow.orders set is_active = false where deco_order_id in ('POQ-1', 'POQ-2');
\echo po quantities tests passed
