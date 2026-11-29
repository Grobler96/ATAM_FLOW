-- The clean slate: everything ordered before the start date is archived and removed with all that hangs off it; newer orders and shared data stay;
-- the sync only pulls orders from the start date on.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;

insert into flow.orders (deco_order_id, order_ref, customer_name, order_date, due_date, order_status, stock_secured, deco_status, total_units, decoration_methods, third_party_flag) values
 ('CSOLD', '#CSOLD', 'Old Co', '2026-11-20', now() + interval '9 days', 'awaiting_stock', false, 1, 3, '{dtf}', false),
 ('CSNEW', '#CSNEW', 'New Co', '2026-11-30 09:00+00', now() + interval '9 days', 'awaiting_stock', false, 1, 3, '{dtf}', false);
select id as o_old from flow.orders where deco_order_id = 'CSOLD' \gset
select id as o_new from flow.orders where deco_order_id = 'CSNEW' \gset
insert into flow.stock_items (sku, product_name, colour, size, qty_on_hand) values ('CS-SKU-1', 'Polo', 'Navy', 'M', 50);
insert into flow.order_lines (deco_workflow_item_id, order_id, deco_line_id, sku, product_code, colour, size, supplier, qty_required, is_active) values
 ('CSW1', :'o_old', 'CSL1', 'CS-SKU-1', 'CS1', 'Navy', 'M', 'Anyone', 3, true),
 ('CSW2', :'o_new', 'CSL2', 'CS-SKU-1', 'CS1', 'Navy', 'M', 'Anyone', 3, true);
select id as l_old from flow.order_lines where deco_workflow_item_id = 'CSW1' \gset
insert into flow.allocations (order_id, order_line_id, stock_item_id, qty, reason) values (:'o_old', :'l_old', (select id from flow.stock_items where sku = 'CS-SKU-1'), 3, 'cs');
select flow.dtf_sync(:'o_old', '[{"deco_line_id":"CSL1","area":"Back","qty":1}]'::jsonb);
select flow.dtf_sync(:'o_new', '[{"deco_line_id":"CSL2","area":"Back","qty":1}]'::jsonb);
insert into flow.artwork_files (order_id, deco_line_id, area, process, file_format, signature, storage_status, storage_path, content_hash) values
 (:'o_old', 'CSL1', 'Back', 'dtf', 'png', 'cs1', 'stored', 'cs/1.png', 'hash-CS1'),
 (:'o_new', 'CSL2', 'Back', 'dtf', 'png', 'cs2', 'stored', 'cs/2.png', 'hash-CS2');
select id as a_old from flow.artwork_files where signature = 'cs1' \gset
-- an embroidery design whose approved artwork is the old file: the design must survive
insert into flow.emb_designs (customer_id, name, status, round, deco_status, approved_artwork_id) values ('cs-cust', 'CS design', 'known', 1, 'in_sync', :'a_old');
-- an exception and a notification about the old order, and one about a purchase order
insert into flow.exceptions (exc_ref, type_code, dedupe_key, severity, status, description, detected_by, response_deadline) values
 ('CS-EXC-1', 'order_at_risk', 'cs-old', 'high', 'open', 'old order', 'automation', now()), ('CS-EXC-2', 'order_at_risk', 'cs-new', 'high', 'open', 'new order', 'automation', now()), ('CS-EXC-3', 'po_late', 'cs-po', 'high', 'open', 'a po', 'automation', now());
insert into flow.exception_links (exception_id, link_type, ref_id) values
 ((select id from flow.exceptions where exc_ref = 'CS-EXC-1'), 'order', :'o_old'), ((select id from flow.exceptions where exc_ref = 'CS-EXC-2'), 'order', :'o_new');
insert into flow.notifications (kind, severity, title, body, entity_type, entity_id) values ('exception', 'warning', 'old', 'x', 'order', :'o_old'), ('exception', 'warning', 'new', 'x', 'order', :'o_new');
insert into flow.drive_files (drive_file_id, name, deco_order_id, status) values ('cs-d1', 'cs.png', 'CSOLD', 'waiting');
select count(*) as before_all from flow.orders \gset

-- safety rails
select pg_temp.assert(not (flow.clean_slate('2026-11-30', 'tester', 'nope', false)->>'ok')::bool, 'it refuses without the confirmation words');
select pg_temp.assert(not (flow.clean_slate('2030-01-01', 'tester', 'CLEAN SLATE', false)->>'ok')::bool, 'it refuses a start date far in the future');
-- a dry run reports and changes nothing
do $$ begin
  begin perform flow.clean_slate('2026-11-30', 'tester', 'CLEAN SLATE', true); raise exception 'ASSERT FAILED: the dry run did not stop';
  exception when others then
    if sqlerrm not like 'DRY RUN (nothing was changed)%' or sqlerrm not like '%"orders": 1%' then raise exception 'ASSERT FAILED: unexpected dry-run result: %', sqlerrm; end if;
  end;
end $$;
select pg_temp.assert((select count(*) from flow.orders where deco_order_id in ('CSOLD', 'CSNEW')) = 2, 'a dry run removed nothing');

-- the real run
create temp table r (j jsonb);
insert into r select flow.clean_slate('2026-11-30', 'tester', 'CLEAN SLATE', false);
select pg_temp.assert((select (j->>'ok')::bool from r), 'the run succeeded: ' || (select j::text from r));
select pg_temp.assert((select count(*) from flow.orders where deco_order_id = 'CSOLD') = 0, 'the old order is gone');
select pg_temp.assert((select count(*) from flow.orders where deco_order_id = 'CSNEW') = 1, 'the new order stays');
select pg_temp.assert((select count(*) from flow.order_lines where deco_workflow_item_id = 'CSW1') = 0 and (select count(*) from flow.order_lines where deco_workflow_item_id = 'CSW2') = 1, 'lines go and stay with their order');
select pg_temp.assert((select count(*) from flow.allocations where order_id = :'o_old') = 0, 'allocations go');
select pg_temp.assert((select count(*) from flow.dtf_items where order_id = :'o_old') = 0 and (select count(*) from flow.dtf_items where order_id = :'o_new') = 1, 'DTF prints go and stay');
select pg_temp.assert((select count(*) from flow.artwork_files where signature = 'cs1') = 0 and (select count(*) from flow.artwork_files where signature = 'cs2') = 1, 'artwork files go and stay');
select pg_temp.assert((select count(*) from flow.emb_designs where name = 'CS design' and approved_artwork_id is null) = 1, 'the embroidery design is kept, only unlinked from the removed file');
select pg_temp.assert((select count(*) from flow.exceptions where exc_ref = 'CS-EXC-1') = 0 and (select count(*) from flow.exceptions where exc_ref in ('CS-EXC-2', 'CS-EXC-3')) = 2, 'only the exception about the old order goes');
select pg_temp.assert((select count(*) from flow.exception_links where exception_id not in (select id from flow.exceptions)) = 0, 'no link is left pointing at a removed exception');
select pg_temp.assert((select count(*) from flow.notifications where entity_id = :'o_old') = 0 and (select count(*) from flow.notifications where entity_id = :'o_new') = 1, 'notifications about the old order go');
select pg_temp.assert((select count(*) from flow.drive_files where drive_file_id = 'cs-d1') = 0, 'the Drive file list is cleared');
select pg_temp.assert((select qty_on_hand from flow.stock_items where sku = 'CS-SKU-1') = 50, 'stock levels are untouched');
-- nothing lost: it is all in the archive
select pg_temp.assert((select count(*) from flow_archive.orders where deco_order_id = 'CSOLD') = 1 and (select count(*) from flow_archive.order_lines where deco_workflow_item_id = 'CSW1') = 1
  and (select count(*) from flow_archive.allocations where order_id = :'o_old') = 1 and (select count(*) from flow_archive.exceptions where exc_ref = 'CS-EXC-1') = 1, 'the removed rows are in the archive');
select pg_temp.assert((select count(distinct archive_batch) from flow_archive.orders) = 1 and (select id::text from flow.clean_slates) = (select (j->>'batch') from r), 'the run is recorded with its batch');
select pg_temp.assert((select count(*) from flow.audit_log where action = 'clean_slate') = 1, 'and written to the audit trail');
select pg_temp.assert(not has_table_privilege('authenticated', 'flow_archive.orders', 'select') and not has_function_privilege('authenticated', 'flow.clean_slate(timestamptz,text,text,boolean)', 'execute'), 'only the service can read the archive or run this');

-- the sync starts from the start date
insert into public.upcoming_orders (order_id, customer_name, order_status, date_due, date_ordered, total_quantity, processes, is_production_complete, synced_at, billable_amount, payment_status, date_shipped, dismissed_at) values
 ('CS-SRC-OLD', 'Before', 7, now() + interval '5 days', '2026-11-25', 5, '{DTF}', false, now(), 40, 5, null, null),
 ('CS-SRC-NEW', 'After',  7, now() + interval '5 days', '2026-12-01', 5, '{DTF}', false, now(), 40, 5, null, null);
select flow.set_intake_start('2026-11-30', 'tester');
select pg_temp.assert((flow.sync_orders('test')->>'ok')::bool, 'sync ok with a start date');
select pg_temp.assert((select count(*) from flow.orders where deco_order_id = 'CS-SRC-OLD') = 0, 'an order from before the start date is not pulled in');
select pg_temp.assert((select count(*) from flow.orders where deco_order_id = 'CS-SRC-NEW') = 1, 'an order from after it is');
select flow.set_intake_start(null, 'tester');
select pg_temp.assert((select count(*) from flow.intake_cutoff) = 0, 'clearing the start date removes the limit');
delete from flow.orders where deco_order_id in ('CS-SRC-OLD', 'CS-SRC-NEW', 'CSNEW');
delete from public.upcoming_orders where order_id in ('CS-SRC-OLD', 'CS-SRC-NEW');
select 'clean_slate_test OK' as result;
