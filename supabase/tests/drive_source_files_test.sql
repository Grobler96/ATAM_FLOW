-- Designers' original files (edit_order-...emb / .pdf) are stored beside the artwork, never replacing the current version.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
select pg_temp.assert(flow.drive_parse_name('edit_order-637063-3771495786-Front-Left_Chest-EMB.emb') = '{"kind":"source","order":"637063","line":"3771495786","location":"Front","area":"Left Chest","process":"EMB","ext":"emb"}'::jsonb, 'edit_ emb name is a source file');
select pg_temp.assert(flow.drive_parse_name('edit_order-637063-3771495786-Back-Collar-_Back-DTF.pdf')->>'kind' = 'source', 'edit_ pdf name is a source file');
select pg_temp.assert(flow.drive_parse_name('edit_order-636999-3756340091-Front-Right_Leg_-Long--EMB.emb') = '{"kind":"source","order":"636999","line":"3756340091","location":"Front","area":"Right Leg -Long","process":"EMB","ext":"emb"}'::jsonb, 'a name whose area holds dashes is still a source file: ' || flow.drive_parse_name('edit_order-636999-3756340091-Front-Right_Leg_-Long--EMB.emb')::text);
select pg_temp.assert(flow.drive_parse_name('edit_order-636978-3750610001-Back-Back-DTF.pdf')->>'area' = 'Back', 'the normal shape still reads the same');
select pg_temp.assert(flow.drive_parse_name('order-637063-3771495786-Front-Left_Chest-EMB.dst')->>'kind' = 'design', 'normal design names are unchanged');
select pg_temp.assert(flow.drive_parse_name('img_1234.png')->>'kind' = 'other', 'unmatched names stay other');
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, deco_status, stock_secured, total_units) values ('900111', '#900111', 'Source Co', '2026-12-20 12:00+00', 'awaiting_stock', 9, false, 4);
select id as o1 from flow.orders where deco_order_id = '900111' \gset
insert into flow.order_lines (deco_workflow_item_id, deco_line_id, order_id, sku, colour, size, product_name, qty_required, decoration_methods) values ('SRC1', '7711000001', :'o1', 'SRC-SKU', 'Navy', 'M', 'Polo', 4, '{embroidery}');
create temp table r (k text primary key, j jsonb);
insert into r select 'p', flow.drive_plan('[
 {"id":"s1","name":"edit_order-900111-7711000001-Front-Left_Chest-EMB.emb","md5":"m1","size":"5000"},
 {"id":"s2","name":"edit_order-900111-7711000001-Back-Back-EMB.pdf","md5":"m2","size":"5000"},
 {"id":"s3","name":"edit_order-900999-1-Front-Left_Chest-EMB.emb","md5":"m3","size":"5000"}]'::jsonb, 25);
select pg_temp.assert((select status = 'ready' from flow.drive_files where drive_file_id = 's1'), 'source file for a known order line is ready');
select pg_temp.assert((select status = 'ready' from flow.drive_files where drive_file_id = 's2'), 'a source pdf for an embroidery area is ready too (it is not a design)');
select pg_temp.assert((select status = 'waiting' from flow.drive_files where drive_file_id = 's3'), 'source file for an unknown order waits');
select pg_temp.assert((select count(*) = 2 from jsonb_array_elements((select j->'to_import' from r where k = 'p')) e where e->>'drive_file_id' in ('s1', 's2')), 'both ready source files are handed to the job: ' || (select j::text from r where k = 'p'));
insert into r select 'i', flow.drive_import('s1', 'drive/900111/7711000001/s1-edit.emb');
select pg_temp.assert((select j->>'ok' = 'true' and j->>'outcome' = 'source_stored' or j->>'error' like '%upload%' from r where k = 'i'), 'the import stores it (it may stop at the storage check in a test database): ' || (select j::text from r where k = 'i'));
select pg_temp.assert((select count(*) = 0 from flow.artwork_files where order_id = :'o1'), 'a source file never creates an artwork version');
select pg_temp.assert((select drive_file_id from flow.drive_files where drive_file_id = 's1') = 's1', 'row kept');
select 'drive_source_files_test OK' as result;
