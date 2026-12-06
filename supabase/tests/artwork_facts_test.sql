-- Artwork facts read from the files, and one file format per area (supabase/pending/20261201000095).
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;

-- ---- the format ranking ----
select pg_temp.assert(flow.drive_rank('embroidery', 'dst') = 1 and flow.drive_rank('embroidery', 'DST') = 1 and flow.drive_rank('embroidery', 'emb') is null and flow.drive_rank('embroidery', 'pes') is null, 'embroidery: DST only');
select pg_temp.assert(flow.drive_rank('dtf', 'pdf') < flow.drive_rank('dtf', 'png') and flow.drive_rank('dtf', 'png') < flow.drive_rank('dtf', 'jpg') and flow.drive_rank('dtf', 'jpg') < flow.drive_rank('dtf', 'ai') and flow.drive_rank(null, 'pdf') = 1, 'print: PDF, then PNG, then JPG, then the rest');

-- ---- data: an order with an embroidery area and two print areas ----
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, deco_status, stock_secured, total_units) values ('900101', '#900101', 'Facts Co', '2026-12-10 12:00+00', 'ready_for_production', 1, true, 10);
select id as o1 from flow.orders where deco_order_id = '900101' \gset
insert into flow.order_lines (deco_workflow_item_id, deco_line_id, order_id, sku, colour, size, product_name, qty_required, decoration_methods)
values ('AFW1', '3700000001', :'o1', 'AF-SKU', 'Navy', 'M', 'Polo', 10, '{embroidery,dtf}');

create temp table r (k text primary key, j jsonb);
-- both an embroidery DST and a non-DST embroidery file, and a PNG then its PDF for the same print area
insert into r select 'plan1', flow.drive_plan('[
 {"id":"f-dst","name":"order-900101-3700000001-Front-Left_Chest-EMB.dst","md5":"e1","size":"21081"},
 {"id":"f-emb","name":"order-900101-3700000001-Front-Left_Chest-EMB.emb","md5":"e2","size":"30000"},
 {"id":"f-png","name":"order-900101-3700000001-Back-Collar:_Back-DTF.png","md5":"p1","size":"199643"}]'::jsonb);
select pg_temp.assert((select status from flow.drive_files where drive_file_id = 'f-emb') = 'ignored' and (select reason from flow.drive_files where drive_file_id = 'f-emb') like '%DST%', 'a non-DST embroidery file is ignored');
select pg_temp.assert((select status from flow.drive_files where drive_file_id = 'f-dst') = 'ready' and (select status from flow.drive_files where drive_file_id = 'f-png') = 'ready', 'the DST and the only print file are fetched');
-- the PDF turns up later: it is fetched too, and it replaces the PNG
insert into r select 'plan2', flow.drive_plan('[{"id":"f-png","name":"order-900101-3700000001-Back-Collar:_Back-DTF.png","md5":"p1","size":"199643"},{"id":"f-pdf","name":"order-900101-3700000001-Back-Collar:_Back-DTF.pdf","md5":"q1","size":"90000"}]'::jsonb);
select pg_temp.assert((select status from flow.drive_files where drive_file_id = 'f-pdf') = 'ready', 'the PDF is fetched');
insert into r select 'i1', flow.drive_import('f-png', 'drive/900101/3700000001/f-png.png');
insert into r select 'i2', flow.drive_import('f-pdf', 'drive/900101/3700000001/f-pdf.pdf');
select pg_temp.assert((select file_format from flow.artwork_files where order_id = :'o1' and area = 'Collar: Back' and is_current) = 'pdf', 'the PDF is the current file for the area');
-- a PNG changing afterwards cannot replace the PDF
insert into r select 'plan3', flow.drive_plan('[{"id":"f-png","name":"order-900101-3700000001-Back-Collar:_Back-DTF.png","md5":"p2","size":"199999"}]'::jsonb);
select pg_temp.assert((select status from flow.drive_files where drive_file_id = 'f-png') = 'ignored' and (select reason from flow.drive_files where drive_file_id = 'f-png') like '%better%', 'a changed PNG is ignored while a PDF exists');
-- and if it did arrive at the import, the import refuses it too
update flow.drive_files set status = 'ready', md5 = 'p3', reason = null where drive_file_id = 'f-png';
insert into r select 'i3', flow.drive_import('f-png', 'drive/900101/3700000001/f-png3.png');
select pg_temp.assert((select j->>'outcome' from r where k = 'i3') = 'kept_better_format' and (select file_format from flow.artwork_files where order_id = :'o1' and area = 'Collar: Back' and is_current) = 'pdf', 'the import will not put a PNG over a PDF');
insert into r select 'i4', flow.drive_import('f-dst', 'drive/900101/3700000001/f-dst.dst');
select pg_temp.assert((select j->>'outcome' from r where k = 'i4') = 'new_area', 'the DST is imported');

-- ---- reading the facts ----
-- isolate from files other tests left behind (a stored, unread DST from the exceptions test would otherwise be listed too)
update flow.artwork_files set facts_at = now(), facts_status = 'ok' where order_id <> :'o1' and facts_at is null;
select pg_temp.assert((select jsonb_array_length(flow.artwork_facts_todo(50))) = 1, 'only the DST waits to be read (the PDF is not a format Flow reads yet): ' || flow.artwork_facts_todo(50)::text);
select id as a_dst from flow.artwork_files where order_id = :'o1' and file_format = 'dst' and is_current \gset
select pg_temp.assert(flow.artwork_facts_todo(50)->0->>'id' = :'a_dst' and flow.artwork_facts_todo(50)->0->>'file_format' = 'dst', 'it lists the DST with its path');
select flow.artwork_facts_set(:'a_dst', '{"ok":true,"format":"dst","stitch_count":5231,"colour_changes":3,"width_mm":79.5,"height_mm":47.8,"px_width":null,"px_height":null}'::jsonb);
select pg_temp.assert((select stitch_count = 5231 and colour_changes = 3 and width_mm = 79.5 and height_mm = 47.8 and facts_status = 'ok' and facts_at is not null from flow.artwork_files where id = :'a_dst'), 'the facts are saved');
select pg_temp.assert((select stitch_count = 5231 and colour_changes = 3 from public.ui_artwork_files where id = :'a_dst'), 'and visible to staff in the view');
select pg_temp.assert((select jsonb_array_length(flow.artwork_facts_todo(50))) = 0, 'a file that has been read is not listed again');
-- a PNG: pixels only, an existing size is kept when the file has none
insert into flow.artwork_files (order_id, deco_line_id, area, process, file_format, signature, source, storage_status, storage_path, width_mm, approval_status, version)
values (:'o1', '3700000001', 'Neck', 'dtf', 'png', 'n1', 'google_drive', 'stored', 'drive/900101/neck.png', 40, 'pending', 1);
select id as a_png from flow.artwork_files where signature = 'n1' \gset
select flow.artwork_facts_set(:'a_png', '{"ok":true,"format":"png","stitch_count":null,"colour_changes":null,"width_mm":null,"height_mm":null,"px_width":800,"px_height":600}'::jsonb);
select pg_temp.assert((select px_width = 800 and px_height = 600 and width_mm = 40 and stitch_count is null from flow.artwork_files where id = :'a_png'), 'a PNG with no print resolution keeps any size already known');
-- an unreadable file is recorded once, with the reason, and not tried again
insert into flow.artwork_files (order_id, deco_line_id, area, process, file_format, signature, source, storage_status, storage_path, approval_status, version)
values (:'o1', '3700000001', 'Hem', 'embroidery', 'dst', 'h1', 'google_drive', 'stored', 'drive/900101/hem.dst', 'pending', 1);
select id as a_bad from flow.artwork_files where signature = 'h1' \gset
select flow.artwork_facts_set(:'a_bad', '{"ok":false,"error":"The DST header has no stitch count."}'::jsonb);
select pg_temp.assert((select facts_status = 'unreadable' and facts_error like '%no stitch count%' and facts_at is not null from flow.artwork_files where id = :'a_bad') and (select jsonb_array_length(flow.artwork_facts_todo(50))) = 0, 'unreadable is recorded with the reason and not retried');
select pg_temp.assert(not (flow.artwork_facts_set('00000000-0000-0000-0000-000000000000', '{"ok":true}'::jsonb)->>'ok')::bool, 'an unknown file is refused');
-- only the service can run these
select pg_temp.assert(not has_function_privilege('authenticated', 'public.flow_artwork_facts_set(uuid,jsonb,text)', 'execute') and has_function_privilege('service_role', 'public.flow_artwork_facts_todo(int)', 'execute') and not has_function_privilege('authenticated', 'flow.artwork_facts_todo(int)', 'execute'), 'only the service can run them');
delete from flow.drive_files where deco_order_id = '900101';
delete from flow.orders where deco_order_id = '900101';
select 'artwork_facts_test OK' as result;
