-- Picking from stock: who gets it, half picked orders, missing stock, orders DecoNetwork had already taken the stock for, taking a pick back, and what happens afterwards.
\set ON_ERROR_STOP on
begin;   -- rolled back at the end, so later tests start from the same stock and orders
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000d7101', 'warehouse'), ('00000000-0000-0000-0000-0000000d7102', 'viewer') on conflict do nothing;
insert into flow.stock_items (sku, product_name, colour, size, qty_on_hand, is_placeholder) values ('PICK-1', 'Softshell', 'Black', '14', 5, false), ('PICK-2', 'Polo', 'Black', 'L', 9, false), ('PICK-3', 'Polo', 'Black', 'M', 0, false), ('PICK-OWN', 'Own Product Supplied - T-Shirt', 'Daisy', 'S', 999, false), ('PICK-4', 'Cap', 'Black', 'One size', 0, false), ('PICK-5', 'Bag', 'Black', 'One size', 4, false);
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, total_units, decoration_methods) values
 ('PCK1', '#PCK1', 'First', now() + interval '5 days', 'awaiting_stock', false, 9, 12, '{embroidery}'), ('PCK2', '#PCK2', 'Second', now() + interval '9 days', 'awaiting_stock', false, 9, 4, '{embroidery}'),
 ('PCK3', '#PCK3', 'Taken', now() + interval '9 days', 'ready_for_production', true, 1, 6, '{embroidery}'), ('PCK4', '#PCK4', 'Own', now() + interval '9 days', 'awaiting_stock', false, 9, 1, '{embroidery}'), ('PCK5', '#PCK5', 'Plain', now() + interval '9 days', 'ready_for_dispatch', true, 1, 2, '{}');
update flow.orders set status_reason = 'Nothing to decorate: sent straight to dispatch' where deco_order_id = 'PCK5';
select id as o1 from flow.orders where deco_order_id = 'PCK1' \gset
select id as o2 from flow.orders where deco_order_id = 'PCK2' \gset
select id as o3 from flow.orders where deco_order_id = 'PCK3' \gset
select id as o4 from flow.orders where deco_order_id = 'PCK4' \gset
select id as o5 from flow.orders where deco_order_id = 'PCK5' \gset
insert into flow.order_lines (order_id, deco_workflow_item_id, sku, product_name, qty_required, decoration_methods) values
 (:'o1', 'pck1a', 'PICK-1', 'Softshell', 1, '{embroidery}'), (:'o1', 'pck1b', 'PICK-1', 'Softshell', 2, '{embroidery}'), (:'o1', 'pck1c', 'PICK-3', 'Polo', 9, '{embroidery}'),
 (:'o2', 'pck2a', 'PICK-1', 'Softshell', 4, '{embroidery}'), (:'o3', 'pck3a', 'PICK-4', 'Cap', 4, '{embroidery}'), (:'o3', 'pck3b', 'PICK-2', 'Polo', 2, '{embroidery}'), (:'o4', 'pck4a', 'PICK-OWN', 'Own Product Supplied - T-Shirt', 1, '{embroidery}'), (:'o5', 'pck5a', 'PICK-5', 'Bag', 2, '{}');
insert into flow.job_steps (order_id, step_no, method_code, status, units) values (:'o3', 1, 'embroidery', 'ready', 6);

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000d7102', false);
set role authenticated;
select pg_temp.assert((select string_agg(sku || ' ' || qty || ' of ' || should_be || ' ' || kind, ',') from public.ui_pick_list where order_id = :'o1') = 'PICK-1 3 of 5 waiting', 'two lines of one item are picked once, and what is not in stock is not listed');
select pg_temp.assert((select order_units from public.ui_pick_list where order_id = :'o1') = 12, 'the order says how many it needs in all');
select pg_temp.assert((select qty from public.ui_pick_list where order_id = :'o2') = 2, 'the order due first gets the stock first, the next one what is left');
select pg_temp.assert((select count(*) || max(kind) from public.ui_pick_list where order_id = :'o3') = '2taken' and (select bool_and(should_be is null) from public.ui_pick_list where order_id = :'o3'), 'an order whose stock DecoNetwork already took is listed, with no count to promise');
select pg_temp.assert((select kind from public.ui_pick_list where order_id = :'o5') = 'taken', 'so is a plain one going straight to packing');
select pg_temp.assert(not exists (select 1 from public.ui_pick_list where order_id = :'o4'), 'garments the customer sent in are not ours to pick');
select pg_temp.assert(not (public.pick_finish(:'o1', '[{"sku":"PICK-1","asked":3,"picked":3}]')->>'ok')::boolean and not (public.pick_set_bay('PICK-1', 'A-A-1')->>'ok')::boolean and not (public.pick_undo(:'o1')->>'ok')::boolean, 'a viewer can look but not touch');
reset role;
select set_config('request.jwt.claim.sub', '', false);
-- a login that is not on the team (a decorator's, say) sees nothing
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000d7199', false);
set role authenticated;
select pg_temp.assert(not exists (select 1 from public.ui_pick_list) and not exists (select 1 from public.ui_stock_picks) and not exists (select 1 from public.ui_wrong_counts), 'somebody outside the team sees nothing');
do $$ begin insert into flow.stock_picks (order_id, kind, picked_by) select id, 'waiting', 'x' from flow.orders limit 1; raise exception 'ASSERT FAILED: picks are only written by picking'; exception when insufficient_privilege then null; end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);
set role anon;
do $$ begin perform 1 from public.ui_pick_list; raise exception 'ASSERT FAILED: nobody signed out can read the list'; exception when insufficient_privilege then null; end $$;
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000d7101', false);
set role authenticated;
-- bays
select pg_temp.assert(not (public.pick_set_bay('PICK-1', 'A1')->>'ok')::boolean, 'a bay has three parts');
select pg_temp.assert((public.pick_set_bay('PICK-1', ' b-a-12 ')->>'ok')::boolean, 'a bay is remembered for next time');
select pg_temp.assert((select bay from public.ui_pick_list where order_id = :'o1') = 'B-A-12', 'a bay is remembered for next time');
-- what is sent has to match the list
select pg_temp.assert((public.pick_finish(:'o1', '[{"sku":"PICK-1","asked":4,"picked":4}]')->>'changed')::boolean, 'a list that has changed is refused');
select pg_temp.assert(not (public.pick_finish(:'o1', '[{"sku":"PICK-1","asked":3,"picked":4}]')->>'ok')::boolean and not (public.pick_finish(:'o1', '[{"sku":"PICK-1","asked":3,"picked":-1}]')->>'ok')::boolean and not (public.pick_finish(:'o1', '[{"sku":"PICK-1","asked":3,"picked":2},{"sku":"PICK-1","asked":3,"picked":2}]')->>'ok')::boolean and not (public.pick_finish(:'o3', '[{"sku":"PICK-4","asked":4,"picked":4}]')->>'ok')::boolean, 'so are more than asked, less than none, the same thing twice, and half a list');
select pg_temp.assert(not (public.pick_finish(:'o4', '[{"sku":"PICK-OWN","asked":1,"picked":1}]')->>'ok')::boolean, 'and an order that is not on the list');
-- half picked
select public.pick_finish(:'o1', '[{"sku":"PICK-1","asked":3,"picked":3}]') as j \gset
select pg_temp.assert((:'j'::jsonb->>'ok')::boolean and (:'j'::jsonb->>'picked')::int = 3, 'picked');
select pg_temp.assert(not exists (select 1 from public.ui_pick_list where order_id = :'o1'), 'it leaves the list');
select pg_temp.assert((select picked || ' ' || missing || ' ' || to_come || ' ' || can_undo from public.ui_stock_picks where order_id = :'o1') = '3 0 9 true', 'and waits, half picked, for the other nine');
select pg_temp.assert((select sum(qty_needed) from flow.po_requirements(null) where order_id = :'o1') = 9, 'only the rest is bought');
select pg_temp.assert((select qty || ' of ' || should_be from public.ui_pick_list where order_id = :'o2') = '2 of 2', 'the next order is told what is really left in the bay');
reset role;
select pg_temp.assert((select payload->>'title' || ' ' || (payload->>'picked') || ' ' || (payload->>'to_come') || ' ' || (payload->'lines'->0->>'bay') from flow.labels where label_code = (:'j'::jsonb->>'label_code')) = 'HALF PICKED 3 9 B-A-12', 'its label says so');
select pg_temp.assert((flow.wh_label_payload('order', '#PCK1')->'payload'->>'title') = 'ORDER' and (flow.wh_label_payload('pick', '#PCK4')->'payload'->>'title') = 'PICK LIST', 'other labels are as they were');
select pg_temp.assert((select sum((f->>'qty')::int) from jsonb_array_elements(flow.allocation_input()->'fixed_allocations') f where f->>'sku' = 'PICK-1') = 3, 'the stock engine plans round it');
-- taken back, then picked again
set role authenticated;
select pg_temp.assert((public.pick_undo(:'o1')->>'ok')::boolean, 'a pick can be taken back');
select pg_temp.assert((select qty from public.ui_pick_list where order_id = :'o1') = 3, 'a pick can be taken back');
select pg_temp.assert(not exists (select 1 from public.ui_stock_picks where order_id = :'o1'), 'a pick can be taken back');
select pg_temp.assert(not (public.pick_undo(:'o1')->>'ok')::boolean, 'but only once');
-- some missing: the count says five, the picker finds one
select pg_temp.assert((public.pick_finish(:'o1', '[{"sku":"PICK-1","asked":3,"picked":1}]')->>'missing')::int = 2, 'two are missing');
select pg_temp.assert((select sum(qty_needed) from flow.po_requirements(null) where order_id = :'o1') = 11, 'and go back on the buying list');
select pg_temp.assert(not exists (select 1 from public.ui_pick_list where sku = 'PICK-1'), 'nobody else is sent to the empty bay');
select pg_temp.assert((select needed || ' ' || found || ' ' || count_says || ' ' || order_ref from public.ui_wrong_counts where sku = 'PICK-1') = '3 1 5 #PCK1', 'and somebody is told the count is wrong');
reset role;
select pg_temp.assert((select (s->>'on_hand')::int from jsonb_array_elements(flow.allocation_input()->'stock') s where s->>'sku' = 'PICK-1') = 1, 'the stock engine promises none of it');
update flow.stock_items set qty_on_hand = 7 where sku = 'PICK-1';
set role authenticated;
select pg_temp.assert((select qty || ' of ' || should_be from public.ui_pick_list where order_id = :'o1') = '2 of 6' and not exists (select 1 from public.ui_wrong_counts where sku = 'PICK-1'), 'a new count is believed again');
select pg_temp.assert((public.pick_finish(:'o1', '[{"sku":"PICK-1","asked":2,"picked":2}]')->>'ok')::boolean, 'the rest can be picked later');
select pg_temp.assert((select picked || ' ' || to_come from public.ui_stock_picks where order_id = :'o1') = '3 9', 'the rest can be picked later');
reset role;
select pg_temp.assert((select sum(qty) from flow.allocations where order_id = :'o1' and status = 'active') = 3, 'and is added to what was set aside');
-- what the stock engine set aside for an order is replaced by what was really picked
insert into flow.allocations (order_id, order_line_id, stock_item_id, source, qty, status) select :'o2', l.id, s.id, 'on_hand', 4, 'active' from flow.order_lines l, flow.stock_items s where l.order_id = :'o2' and s.sku = 'PICK-1';
set role authenticated;
select pg_temp.assert((public.pick_finish(:'o2', '[{"sku":"PICK-1","asked":4,"picked":4}]')->>'ok')::boolean, 'an order can be picked in full');
select pg_temp.assert((select picked || ' ' || to_come from public.ui_stock_picks where order_id = :'o2') = '4 0', 'an order can be picked in full');
reset role;
select pg_temp.assert((select string_agg(is_manual::text || qty, ',') from flow.allocations where order_id = :'o2' and status = 'active') = 'true4', 'and is set aside once');
-- DecoNetwork takes the stock itself: the reservation goes, the pick stays on record
update flow.orders set deco_status = 1, order_status = 'ready_for_production', stock_secured = true where id = :'o2';
select pg_temp.assert(not exists (select 1 from flow.allocations where order_id = :'o2' and status = 'active'), 'it is not counted twice once DecoNetwork has taken it');
set role authenticated;
select pg_temp.assert((select picked || ' ' || to_come || ' ' || can_undo from public.ui_stock_picks where order_id = :'o2') = '4 0 false' and not (public.pick_undo(:'o2')->>'ok')::boolean and not exists (select 1 from public.ui_pick_list where order_id = :'o2'), 'and it is past taking back');

-- DecoNetwork had taken the stock already, and one cap is missing
select pg_temp.assert((public.pick_finish(:'o3', '[{"sku":"PICK-4","asked":4,"picked":3},{"sku":"PICK-2","asked":2,"picked":2}]')->>'ok')::boolean, 'one is missing');
select pg_temp.assert((select string_agg(sku || qty_needed, ',') from flow.po_requirements(null) where order_id = :'o3' and qty_needed > 0) = 'PICK-41', 'only that one is bought');
select pg_temp.assert((select picked || ' ' || missing || ' ' || to_come from public.ui_stock_picks where order_id = :'o3') = '5 1 1' and (select state from public.ui_shelf_check where order_id = :'o3') = 'missing', 'the order waits for it');
reset role;
select pg_temp.assert((select units_short from flow.v_shortages where sku = 'PICK-4') = 1 and not exists (select 1 from flow.v_shortages where sku = 'PICK-2'), 'one is short');
select pg_temp.assert((select status::text from flow.job_steps where order_id = :'o3') = 'blocked', 'and its job waits');
set role authenticated;
select pg_temp.assert((public.pick_undo(:'o3')->>'ok')::boolean, 'that can be taken back too');
select pg_temp.assert((select state from public.ui_shelf_check where order_id = :'o3') = 'check', 'that can be taken back too');
select pg_temp.assert((select count(*) from public.ui_pick_list where order_id = :'o3') = 2, 'that can be taken back too');
select pg_temp.assert((public.pick_finish(:'o3', '[{"sku":"PICK-4","asked":4,"picked":4},{"sku":"PICK-2","asked":2,"picked":2}]')->>'ok')::boolean, 'picking all of it answers "check the shelf"');
select pg_temp.assert((select state from public.ui_shelf_check where order_id = :'o3') = 'found', 'picking all of it answers "check the shelf"');
select pg_temp.assert((select to_come from public.ui_stock_picks where order_id = :'o3') = 0, 'picking all of it answers "check the shelf"');
select pg_temp.assert((public.shelf_answer(:'o3', false)->>'ok')::boolean, 'somebody saying none of it is there overrules the pick');
select pg_temp.assert(not exists (select 1 from public.ui_stock_picks where order_id = :'o3'), 'somebody saying none of it is there overrules the pick');
select pg_temp.assert((select sum(qty_needed) from flow.po_requirements(null) where order_id = :'o3') = 6, 'somebody saying none of it is there overrules the pick');
-- the missing one turns up
select pg_temp.assert((public.pick_finish(:'o5', '[{"sku":"PICK-5","asked":2,"picked":1}]')->>'ok')::boolean, 'when the missing one turns up the order is complete');
select pg_temp.assert((public.shelf_answer(:'o5', true)->>'ok')::boolean, 'when the missing one turns up the order is complete');
select pg_temp.assert((select to_come from public.ui_stock_picks where order_id = :'o5') = 0, 'when the missing one turns up the order is complete');
reset role;
update flow.orders set is_active = false where id = :'o1';
select pg_temp.assert(not exists (select 1 from flow.allocations where order_id = :'o1' and status = 'active'), 'a closed order gives its stock back');
select pg_temp.assert((select count(*) from flow.audit_log where action in ('stock_picked', 'stock_pick_undone') and entity_id = '#PCK1') = 4, 'every pick is in the audit trail');
rollback;
select 'pick_from_stock_test OK' as result;
