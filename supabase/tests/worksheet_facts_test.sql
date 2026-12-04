-- Production worksheets from Drive: fetched, stored, read, and shown (supabase/pending/20261202000096).
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;

insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, deco_status, stock_secured, total_units) values ('900201', '#900201', 'Sheet Co', '2026-12-12 12:00+00', 'ready_for_production', 1, true, 5);
select id as o1 from flow.orders where deco_order_id = '900201' \gset
create temp table r (k text primary key, j jsonb);

-- a worksheet for an order in Flow is fetched; one for an order not in Flow waits
insert into r select 'plan', flow.drive_plan('[{"id":"w1","name":"worksheet-900201.pdf","md5":"s1","size":"160793"},{"id":"w2","name":"worksheet-999999.pdf","md5":"s2","size":"9000"}]'::jsonb);
select pg_temp.assert((select status from flow.drive_files where drive_file_id = 'w1') = 'ready' and (select status from flow.drive_files where drive_file_id = 'w2') = 'waiting', 'a worksheet is fetched when its order is in Flow, and waits when it is not: ' || (select j::text from r where k = 'plan'));
select pg_temp.assert((select j->'to_import'->0->>'storage_path' from r where k = 'plan') = 'drive/900201/worksheet/w1-worksheet-900201.pdf', 'it gets a safe storage path: ' || (select j->'to_import'->0->>'storage_path' from r where k = 'plan'));
-- storing it makes no artwork row
insert into r select 'imp', flow.drive_import('w1', 'drive/900201/worksheet/w1-worksheet-900201.pdf');
select pg_temp.assert((select (j->>'ok')::bool and j->>'outcome' = 'worksheet_stored' from r where k = 'imp') and (select status from flow.drive_files where drive_file_id = 'w1') = 'imported' and (select count(*) from flow.artwork_files where order_id = :'o1') = 0, 'stored, imported, and no artwork row is made: ' || (select j::text from r where k = 'imp'));
-- an unchanged sheet is left alone on the next run
insert into r select 'plan2', flow.drive_plan('[{"id":"w1","name":"worksheet-900201.pdf","md5":"s1","size":"160793"}]'::jsonb);
select pg_temp.assert((select status from flow.drive_files where drive_file_id = 'w1') = 'imported' and (select (j->>'already_imported')::int from r where k = 'plan2') = 1, 'an unchanged sheet is not fetched again');

-- reading
select pg_temp.assert(jsonb_array_length(flow.worksheet_facts_todo(10)) = 1 and flow.worksheet_facts_todo(10)->0->>'drive_file_id' = 'w1' and flow.worksheet_facts_todo(10)->0->>'md5' = 's1', 'the stored sheet waits to be read');
select flow.worksheet_facts_set('w1', 's1', '{"ok":true,"order":"900201","warnings":["Embroidery Left chest has no thread colours listed."],"items":[{"item_id":"3739277986","product_code":"BY454","product_name":"Vintage loose tee","designs":[
  {"side":"Front","process":"embroidery","process_label":"EMBROIDERY","location":"Left chest","size_text":"5.05cm x 1.14cm","width_mm":50.5,"height_mm":11.4,"top_mm":98.8,"left_mm":33.5,"stitch_count":1258,"thread_colours":[{"brand":"Madeira Classic 40","code":"1110"},{"brand":"Madeira Classic 40","code":"1278"}],"image_colours":[]},
  {"side":"Back","process":"print","process_label":"PRINTING","location":"Back","size_text":"3.03cm x 1.98cm","width_mm":30.3,"height_mm":19.8,"top_mm":9.6,"left_mm":139,"stitch_count":null,"thread_colours":[],"image_colours":["White","#F7942D"]}]}]}'::jsonb);
select pg_temp.assert((select count(*) from flow.worksheet_designs where order_id = :'o1') = 2 and (select parse_status from flow.drive_files where drive_file_id = 'w1') = 'ok' and (select parse_note from flow.drive_files where drive_file_id = 'w1') like '%no thread colours%', 'two designs saved, the warning kept');
select pg_temp.assert((select jsonb_array_length(thread_colours) = 2 and stitch_count = 1258 and width_mm = 50.5 and deco_line_id = '3739277986' and order_ref = '#900201' from public.ui_worksheet_designs where process = 'embroidery' and order_id = :'o1'), 'staff see it in the view');
select pg_temp.assert((select image_colours = '["White", "#F7942D"]'::jsonb from public.ui_worksheet_designs where process = 'print' and order_id = :'o1'), 'print colours kept in order');
select pg_temp.assert(jsonb_array_length(flow.worksheet_facts_todo(10)) = 0, 'a sheet that has been read is not listed again');
-- reading it again replaces, never doubles
select flow.worksheet_facts_set('w1', 's1', '{"ok":true,"order":"900201","items":[{"item_id":"3739277986","designs":[{"process":"embroidery","location":"Left chest","thread_colours":[],"image_colours":[]}]}]}'::jsonb);
select pg_temp.assert((select count(*) from flow.worksheet_designs where order_id = :'o1') = 1, 'a re-read replaces what was there');
-- a changed file is read again; a stale result is refused
insert into r select 'plan3', flow.drive_plan('[{"id":"w1","name":"worksheet-900201.pdf","md5":"s9","size":"170000"}]'::jsonb);
select pg_temp.assert((select status from flow.drive_files where drive_file_id = 'w1') = 'ready', 'a changed sheet is fetched again');
insert into r select 'imp2', flow.drive_import('w1', 'drive/900201/worksheet/w1-worksheet-900201.pdf');
select pg_temp.assert(jsonb_array_length(flow.worksheet_facts_todo(10)) = 1 and flow.worksheet_facts_todo(10)->0->>'md5' = 's9', 'and read again');
select pg_temp.assert(not (flow.worksheet_facts_set('w1', 's1', '{"ok":true,"items":[]}'::jsonb)->>'ok')::bool, 'a result for the old version of the file is refused');
-- the wrong order, and an unreadable sheet
select flow.worksheet_facts_set('w1', 's9', '{"ok":true,"order":"123456","items":[{"item_id":"1","designs":[]}]}'::jsonb);
select pg_temp.assert((select parse_status = 'unreadable' and parse_note like '%for order 123456%' from flow.drive_files where drive_file_id = 'w1') and (select count(*) from flow.worksheet_designs where order_id = :'o1') = 0, 'a sheet for another order is unreadable and keeps nothing');
select pg_temp.assert(jsonb_array_length(flow.worksheet_facts_todo(10)) = 0, 'and is not retried until the file changes');
select flow.worksheet_facts_set('w1', 's9', '{"ok":false,"error":"The sheet has no items on it that Flow can read."}'::jsonb);
select pg_temp.assert((select parse_status = 'unreadable' and parse_note like '%no items%' from flow.drive_files where drive_file_id = 'w1'), 'a sheet with nothing readable is recorded with the reason');
select pg_temp.assert(not has_function_privilege('authenticated', 'public.flow_worksheet_facts_set(text,text,jsonb,text)', 'execute') and has_function_privilege('service_role', 'public.flow_worksheet_facts_todo(int)', 'execute') and not has_function_privilege('authenticated', 'flow.worksheet_facts_todo(int)', 'execute'), 'only the service can run them');
-- the file name the sheet gives a design is kept (supabase/pending/20261204000107)
select flow.worksheet_facts_set('w1', 's9', '{"ok":true,"order":"900201","items":[{"item_id":"3739277986","designs":[{"process":"embroidery","location":"Left chest","file_name":"  stockteam.EMB ","thread_colours":[],"image_colours":[]},{"process":"print","location":"Back","thread_colours":[],"image_colours":[]}]}]}'::jsonb);
select pg_temp.assert((select file_name from public.ui_worksheet_designs where process = 'embroidery' and order_id = :'o1') = 'stockteam.EMB', 'the design file name is kept, trimmed');
select pg_temp.assert((select file_name is null from public.ui_worksheet_designs where process = 'print' and order_id = :'o1'), 'no file name stays empty');

delete from flow.drive_files where deco_order_id in ('900201', '999999');
delete from flow.orders where deco_order_id = '900201';
select 'worksheet_facts_test OK' as result;
