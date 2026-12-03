-- Delivery option when raising a PO, and removing a line afterwards (supabase/migrations/20261203000101).
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
create temp table r (k text primary key, j jsonb);
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000b1', 'manager') on conflict do nothing;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);

insert into r select 'sup', public.supplier_save(null, '{"name": "Dtest Supplier", "order_method": "email", "email": "orders@dtest.test"}'::jsonb);
select j->>'id' as sup from r where k = 'sup' \gset
insert into r select 'o1', public.supplier_shipping_save(:'sup', null, '{"name": "Standard", "cost": "4.50", "free_over": "100", "lead_time_days": "3", "is_default": true}'::jsonb);
insert into r select 'o2', public.supplier_shipping_save(:'sup', null, '{"name": "Next day", "cost": "9.95", "lead_time_days": "1"}'::jsonb);
select j->>'id' as opt1 from r where k = 'o1' \gset
select j->>'id' as opt2 from r where k = 'o2' \gset
insert into flow.supplier_offers (supplier_id, sku, unit_cost) values (:'sup', 'DT-1', 10.00), (:'sup', 'DT-2', 5.00), (:'sup', 'DT-3', 2.00);

-- 1. raising with a delivery option takes its cost and lead time, and remembers it
insert into r select 'p1', flow.create_purchase_order(:'sup', '[{"sku":"DT-1","qty":5,"sources":[]},{"sku":"DT-2","qty":4,"sources":[]},{"sku":"DT-3","qty":10,"sources":[]}]'::jsonb, 'tester', jsonb_build_object('shipping_option_id', :'opt2'));
select j->>'po_id' as p1 from r where k = 'p1' \gset
select pg_temp.assert((select (j->>'ok')::bool and (j->>'delivery_cost')::numeric = 9.95 from r where k = 'p1'), 'Next day cost is used: ' || (select j::text from r where k = 'p1'));
select pg_temp.assert((select shipping_option_name = 'Next day' and shipping_option_id = :'opt2'::uuid from flow.purchase_orders where id = :'p1'), 'the option is kept on the PO');
select pg_temp.assert((select expected_date::date = current_date + 1 from flow.purchase_orders where id = :'p1'), 'expected date follows the option lead time');
-- free over: Standard over 100 is free (subtotal 5*10 + 4*5 + 10*2 = 90 -> not free; a bigger PO is)
insert into r select 'p2', flow.create_purchase_order(:'sup', '[{"sku":"DT-1","qty":20,"sources":[]}]'::jsonb, 'tester', jsonb_build_object('shipping_option_id', :'opt1'));
select pg_temp.assert((select (j->>'delivery_cost')::numeric = 0 from r where k = 'p2'), 'free over the amount');
insert into r select 'p3', flow.create_purchase_order(:'sup', '[{"sku":"DT-1","qty":2,"sources":[]}]'::jsonb, 'tester', jsonb_build_object('shipping_option_id', gen_random_uuid()));
select pg_temp.assert(not (select (j->>'ok')::bool from r where k = 'p3'), 'an option that is not the supplier''s is refused');
insert into r select 'p4', flow.create_purchase_order(:'sup', '[{"sku":"DT-1","qty":2,"sources":[]}]'::jsonb, 'tester');
select pg_temp.assert((select (j->>'ok')::bool from r where k = 'p4'), 'no option chosen still works as before');

-- 2. removing a line
select id as l2 from flow.po_lines where po_id = :'p1' and sku = 'DT-2' \gset
select id as l1 from flow.po_lines where po_id = :'p1' and sku = 'DT-1' \gset
select id as l3 from flow.po_lines where po_id = :'p1' and sku = 'DT-3' \gset
insert into r select 'rm0', flow.po_remove_line(:'l2', '', 'tester');
select pg_temp.assert(not (select (j->>'ok')::bool from r where k = 'rm0'), 'a reason is required');
select flow.approve_purchase_order(:'p1', 'tester');
insert into r select 'send', flow.send_purchase_order(:'p1', 'tester');
select pg_temp.assert((select (j->>'ok')::bool from r where k = 'send') and (select position('DT-2' in body_text) > 0 from flow.communications where entity_id = :'p1' and kind = 'po_send' and status <> 'cancelled'), 'the waiting email lists the line');
insert into r select 'rm1', flow.po_remove_line(:'l2', 'Supplier is out of it', 'tester');
select pg_temp.assert((select (j->>'ok')::bool and (j->>'already_sent')::bool = false and (j->>'email_replaced')::bool from r where k = 'rm1'), 'removed, and the waiting email was replaced: ' || (select j::text from r where k = 'rm1'));
select pg_temp.assert((select removed_at is not null and removed_qty = 4 and qty_expected = 0 and removed_reason = 'Supplier is out of it' from flow.po_lines where id = :'l2'), 'the line is kept with who/why and its quantity drops to nothing');
select pg_temp.assert((select subtotal = 70 and delivery_cost = 9.95 and total_cost = round(79.95 * 1.2, 2) from flow.purchase_orders where id = :'p1'), 'totals are worked out again');
select pg_temp.assert((select count(*) = 1 from flow.communications where entity_id = :'p1' and kind = 'po_send' and status in ('pending_review', 'approved', 'draft')), 'exactly one email is waiting');
select pg_temp.assert((select position('DT-2' in body_text) = 0 and position('DT-1' in body_text) > 0 from flow.communications where entity_id = :'p1' and kind = 'po_send' and status in ('pending_review', 'approved', 'draft')), 'the new email leaves the line out');
select pg_temp.assert((select count(*) = 1 from public.ui_po_lines where po_id = :'p1' and removed_at is not null), 'the removed line is still visible to the dashboard');
insert into r select 'rm2', flow.po_remove_line(:'l2', 'again', 'tester');
select pg_temp.assert(not (select (j->>'ok')::bool from r where k = 'rm2'), 'it cannot be removed twice');

-- the customer order line it was for needs buying again
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, total_units) values ('DT9', '#DT9', 'Cust', now() + interval '5 days', 'awaiting_stock', false, 1, 3);
select id as o9 from flow.orders where deco_order_id = 'DT9' \gset
insert into flow.order_lines (order_id, deco_workflow_item_id, sku, product_name, qty_required, is_active) values (:'o9', 9999001, 'DT-3', 'Cap', 3, true);
select id as ol9 from flow.order_lines where order_id = :'o9' \gset
insert into flow.po_line_sources (po_line_id, order_line_id, qty) values (:'l3', :'ol9', 3);
select pg_temp.assert(coalesce((select qty_needed from flow.po_requirements(array[:'o9'::uuid])), 0) = 0, 'the order line is covered by the PO');
insert into r select 'rm3', flow.po_remove_line(:'l3', 'Wrong item', 'tester');
select pg_temp.assert((select (j->>'ok')::bool from r where k = 'rm3'), 'removed: ' || (select j::text from r where k = 'rm3'));
select pg_temp.assert((select qty_needed from flow.po_requirements(array[:'o9'::uuid])) = 3, 'it goes back on the needs-buying list');

-- the last live line stays
insert into r select 'rm4', flow.po_remove_line(:'l1', 'x y z', 'tester');
select pg_temp.assert(not (select (j->>'ok')::bool from r where k = 'rm4') and (select j->>'error' like '%last line%' from r where k = 'rm4'), 'the last line cannot come off');

-- a received line stays
select id as pa from flow.purchase_orders where af_po_ref = (select j->>'af_po_ref' from r where k = 'p2') \gset
update flow.po_lines set qty_received = 2 where po_id = :'pa';
select id as la from flow.po_lines where po_id = :'pa' \gset
insert into r select 'rm5', flow.po_remove_line(:'la', 'x y z', 'tester');
select pg_temp.assert(not (select (j->>'ok')::bool from r where k = 'rm5'), 'a line with goods received cannot come off');

-- once it has gone to the supplier the answer says so
insert into r select 'p5', flow.create_purchase_order(:'sup', '[{"sku":"DT-1","qty":3,"sources":[]},{"sku":"DT-2","qty":3,"sources":[]}]'::jsonb, 'tester');
select j->>'po_id' as p5 from r where k = 'p5' \gset
update flow.purchase_orders set po_status = 'sent' where id = :'p5';
select id as l5 from flow.po_lines where po_id = :'p5' and sku = 'DT-2' \gset
insert into r select 'rm6', flow.po_remove_line(:'l5', 'Customer cancelled', 'tester');
select pg_temp.assert((select (j->>'ok')::bool and (j->>'already_sent')::bool and j->>'note' like '%Tell them%' from r where k = 'rm6'), 'a sent PO says to tell the supplier: ' || (select j::text from r where k = 'rm6'));

-- a PO raised in DecoNetwork is not ours to change
select pg_temp.assert(pg_get_functiondef('flow.send_purchase_order(uuid,text)'::regprocedure) like '%removed_at is null%', 'sending skips removed lines');
select pg_temp.assert(not has_function_privilege('authenticated', 'flow.po_remove_line(uuid,text,text)', 'execute'), 'logged-in users cannot call it directly');
select pg_temp.assert(has_function_privilege('service_role', 'public.flow_po_remove_line(uuid,text,text)', 'execute'), 'the Purchasing workflow can');
\echo po_delivery_and_removal_test: OK

-- 4. a delivery cost typed in by hand survives a line coming off (supabase/pending/20261203000105)
insert into r select 'pm', flow.create_purchase_order(:'sup', '[{"sku":"DT-1","qty":5,"sources":[]},{"sku":"DT-2","qty":4,"sources":[]}]'::jsonb, 'tester', jsonb_build_object('shipping_option_id', :'opt1', 'delivery_cost', '12.00'));
select j->>'po_id' as pm from r where k = 'pm' \gset
select id as lm2 from flow.po_lines where po_id = :'pm' and sku = 'DT-2' \gset
insert into r select 'rmm', flow.po_remove_line(:'lm2', 'Not needed', 'tester');
select pg_temp.assert((select (j->>'ok')::bool from r where k = 'rmm'), 'removed: ' || (select j::text from r where k = 'rmm'));
select pg_temp.assert((select delivery_cost = 12.00 from flow.purchase_orders where id = :'pm'), 'the hand-typed delivery cost is kept');
-- and one that followed the rule still follows it: 20 x 10 = 200 is free over 100; after a 12 x 10 = 120 line comes off 80 is not free
insert into r select 'pr', flow.create_purchase_order(:'sup', '[{"sku":"DT-1","qty":20,"sources":[]},{"sku":"DT-2","qty":2,"sources":[]}]'::jsonb, 'tester', jsonb_build_object('shipping_option_id', :'opt1'));
select j->>'po_id' as pr from r where k = 'pr' \gset
select id as lr1 from flow.po_lines where po_id = :'pr' and sku = 'DT-1' \gset
select pg_temp.assert((select delivery_cost = 0 from flow.purchase_orders where id = :'pr'), 'free to begin with');
insert into r select 'rmr', flow.po_remove_line(:'lr1', 'Not needed', 'tester');
select pg_temp.assert((select delivery_cost = 4.50 from flow.purchase_orders where id = :'pr'), 'a rule-based delivery cost still follows the rule: ' || (select delivery_cost::text from flow.purchase_orders where id = :'pr'));
