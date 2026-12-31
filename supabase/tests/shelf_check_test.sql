-- DecoNetwork says the stock is in, but is it on the shelf? Asked once, only for orders that never waited for stock; "it isn't there" holds the job, gets it bought and survives the hourly read.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000c8001', 'warehouse'), ('00000000-0000-0000-0000-0000000c8002', 'viewer') on conflict do nothing;
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, total_units, decoration_methods, scope_override) values
 ('SHF1', '#SHF1', 'Shelf', now() + interval '9 days', 'ready_for_production', true, 1, 3, '{embroidery}', 'in_house'),
 ('SHF2', '#SHF2', 'Waited', now() + interval '9 days', 'awaiting_stock', false, 9, 3, '{embroidery}', null),
 ('SHF3', '#SHF3', 'Plain', now() + interval '9 days', 'ready_for_dispatch', true, 1, 3, '{}', null);
update flow.orders set status_reason = 'Nothing to decorate: sent straight to dispatch' where deco_order_id = 'SHF3';
select id as o1 from flow.orders where deco_order_id = 'SHF1' \gset
select id as o2 from flow.orders where deco_order_id = 'SHF2' \gset
select id as o3 from flow.orders where deco_order_id = 'SHF3' \gset
insert into flow.order_lines (order_id, deco_workflow_item_id, sku, product_name, qty_required, decoration_methods) values (:'o1', 'shf1', 'SHELF-1', 'T-shirt', 3, '{embroidery}'), (:'o2', 'shf2', 'SHELF-1', 'T-shirt', 3, '{embroidery}'), (:'o3', 'shf3', 'SHELF-1', 'T-shirt', 3, '{}');
insert into flow.job_steps (order_id, step_no, method_code, status, units) values (:'o1', 1, 'embroidery', 'ready', 3);
update flow.orders set deco_status = 1, order_status = 'ready_for_production', stock_secured = true where id = :'o2';

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000c8002', false);
set role authenticated;
select pg_temp.assert((select state from public.ui_shelf_check where order_id = :'o1') = 'check', 'an order whose stock was there from the start is asked about');
select pg_temp.assert((select state from public.ui_shelf_check where order_id = :'o3') = 'check', 'so is a plain one waiting to be packed');
select pg_temp.assert(not exists (select 1 from public.ui_shelf_check where order_id = :'o2'), 'an order that waited for its stock is not');
select pg_temp.assert(not (public.shelf_answer(:'o1', false)->>'ok')::boolean, 'a viewer cannot answer');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000c8001', false);
set role authenticated;
select pg_temp.assert((public.shelf_answer(:'o1', true)->>'ok')::boolean, 'the warehouse can say it is there');
select pg_temp.assert((select state from public.ui_shelf_check where order_id = :'o1') = 'found', 'and that is remembered');
select pg_temp.assert((select count(*) from flow.po_requirements(null) where order_id = :'o1') = 0, 'and nothing is bought');
select pg_temp.assert((public.shelf_answer(:'o1', false)->>'ok')::boolean, 'or that it is not, even afterwards');
select pg_temp.assert((select state from public.ui_shelf_check where order_id = :'o1') = 'missing', 'and that is remembered too');
select pg_temp.assert((public.shelf_answer(:'o1', false)->>'ok')::boolean, 'pressing it twice does no harm');
select pg_temp.assert(not (public.shelf_answer(:'o2', false)->>'ok')::boolean, 'an order that is not being asked about cannot be answered');
select pg_temp.assert((select qty_needed from flow.po_requirements(null) where order_id = :'o1') = 3, 'all of it is on the buying list');
select pg_temp.assert((select buying_status from public.ui_order_buying where order_id = :'o1') = 'requires_po', 'the order says it needs a purchase order');
reset role;
select pg_temp.assert((select units_demanded from flow.v_shortages where sku = 'SHELF-1') = 3, 'it counts as a shortage');
select pg_temp.assert((select status || blocked_reason from flow.job_steps where order_id = :'o1') = 'blockednot on the shelf, it has to be bought', 'the job cannot be started');
select pg_temp.assert((select e->>'hold_reason' from jsonb_array_elements(flow.scheduler_input()->'orders') e where e->>'id' = :'o1') = 'not on the shelf, it has to be bought', 'and the planner holds it');

-- the hourly read says the stock is in again, and a hold comes and goes
update flow.orders set stock_secured = true, order_status = 'ready_for_production' where id = :'o1';
select pg_temp.assert((select order_status::text || stock_secured from flow.orders where id = :'o1') = 'awaiting_stockfalse', 'the hourly read does not undo it');
update flow.orders set deco_status = 7, order_status = 'on_hold', stock_secured = false where id = :'o1';
update flow.orders set deco_status = 1, order_status = 'ready_for_production', stock_secured = true where id = :'o1';
select pg_temp.assert((select order_status::text || stock_secured from flow.orders where id = :'o1') = 'awaiting_stockfalse', 'nor does a hold');

-- bought, delivered, then on the shelf
insert into flow.purchase_orders (deco_po_id, po_number, supplier, is_active, origin, po_status) values ('-990138', 'SHF-PO', 'Shelf supplier', true, 'atam_flow', 'sent') returning id as po \gset
insert into flow.po_lines (po_id, line_no, sku, qty_expected) values (:'po', 1, 'SHELF-1', 3) returning id as pl \gset
insert into flow.po_line_sources (po_line_id, order_line_id, qty) select :'pl', id, 3 from flow.order_lines where order_id = :'o1';
select pg_temp.assert((select count(*) from flow.po_requirements(null) where order_id = :'o1' and qty_needed > 0) = 0, 'once ordered it is off the buying list');
update flow.purchase_orders set po_status = 'received' where id = :'po';
select pg_temp.assert((select count(*) from flow.po_requirements(null) where order_id = :'o1' and qty_needed > 0) = 0, 'a received delivery is not bought again');
set role authenticated;
select pg_temp.assert((select buying_status from public.ui_order_buying where order_id = :'o1') = 'awaiting', 'the order waits for someone to say it is here');
select pg_temp.assert((public.shelf_answer(:'o1', true)->>'ok')::boolean, 'it is here now');
reset role;
select pg_temp.assert((select order_status::text || stock_secured from flow.orders where id = :'o1') = 'ready_for_productiontrue', 'it can be made again');
select pg_temp.assert((select status from flow.job_steps where order_id = :'o1') = 'ready' and (select blocked_reason from flow.job_steps where order_id = :'o1') is null, 'and its job is free');

-- once a job has started nobody is asked, and DecoNetwork saying "waiting" takes over
update flow.job_steps set started_at = now() where order_id = :'o1';
set role authenticated;
select pg_temp.assert(not exists (select 1 from public.ui_shelf_check where order_id = :'o1') and not (public.shelf_answer(:'o1', false)->>'ok')::boolean, 'a started job is past checking');
select pg_temp.assert((public.shelf_answer(:'o3', false)->>'ok')::boolean, 'a plain order can be missing too');
reset role;
select pg_temp.assert((select order_status::text from flow.orders where id = :'o3') = 'awaiting_stock', 'and it leaves the packing list');
update flow.orders set deco_status = 9, order_status = 'awaiting_stock', stock_secured = false where id = :'o3';
select pg_temp.assert((select shelf_missing_at is null and waited_for_stock_at is not null from flow.orders where id = :'o3'), 'DecoNetwork is in charge again once it says waiting');
select pg_temp.assert((select count(*) from flow.audit_log where action in ('shelf_found', 'shelf_missing') and entity_id = '#SHF1') = 3, 'every answer is in the audit trail');
select 'shelf_check_test OK' as result;
