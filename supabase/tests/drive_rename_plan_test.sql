-- The customer's own Drive files (img_...) get the designer's file name for their placement plus _customer. Nothing is renamed by the database.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, deco_status, stock_secured, total_units) values ('900222', '#900222', 'Rename Co', '2026-12-20 12:00+00', 'awaiting_stock', 9, false, 4);
select id as o1 from flow.orders where deco_order_id = '900222' \gset
insert into flow.drive_files (drive_file_id, name, kind, deco_order_id, line_id, location, area, process_code, extension, status) values
 ('ws', 'worksheet-900222.pdf', 'worksheet', '900222', null, null, null, null, 'pdf', 'imported'),
 ('e1', 'edit_order-900222-7722000001-Front-Left_Chest-EMB.emb', 'source', '900222', '7722000001', 'Front', 'Left Chest', 'EMB', 'emb', 'imported'),
 ('e2', 'edit_order-900222-7722000001-Front-Right_Chest-EMB.emb', 'source', '900222', '7722000001', 'Front', 'Right Chest', 'EMB', 'emb', 'imported'),
 ('e3', 'edit_order-900222-7722000001-Back-Collar-_Back-DTF.pdf', 'source', '900222', '7722000001', 'Back-Collar', 'Back', 'DTF', 'pdf', 'imported');
insert into flow.worksheet_designs (order_id, drive_file_id, deco_line_id, side, process, location, file_name) values
 (:'o1', 'ws', '7722000001', 'Front', 'embroidery', 'Left Chest', 'New_Logo_Blue___use_this.EMB'),
 (:'o1', 'ws', '7722000001', 'Front', 'embroidery', 'Right Chest', 'atam_80mm.EMB'),
 (:'o1', 'ws', '7722000001', 'Back', 'print', 'Collar: Back', 'Selby_Back_Center.pdf'),
 (:'o1', 'ws', '7722000001', 'Back', 'print', 'Collar: Back', 'Selby_Back_Center.pdf'),
 (:'o1', 'ws', '7722000001', 'Front', 'embroidery', 'Left Chest', 'two_places.pdf'),
 (:'o1', 'ws', '7722000001', 'Front', 'embroidery', 'Right Chest', 'two_places.pdf'),
 (:'o1', 'ws', '7722000001', 'Front', 'embroidery', 'Left Sleeve', 'no_designer_file.pdf');
create temp table r (j jsonb);
insert into r select flow.drive_rename_plan('[
 {"id":"a","name":"img_New_Logo_Blue__use_this.EMB","line":"7722000001"},
 {"id":"b","name":"img_atam_80mm.EMB","line":"7722000001"},
 {"id":"c","name":"img_Selby_Back_Center.pdf","line":"7722000001"},
 {"id":"d","name":"img_two_places.pdf","line":"7722000001"},
 {"id":"e","name":"img_no_designer_file.pdf","line":"7722000001"},
 {"id":"f","name":"img_unknown.pdf","line":"7722000001"},
 {"id":"g","name":"img_atam_80mm.EMB","line":"Front"},
 {"id":"h","name":"order-900222-7722000001-Front-Left_Chest-EMB.dst","line":"7722000001"}]'::jsonb);
select pg_temp.assert((select (j->>'ok')::boolean from r), 'plan runs');
select pg_temp.assert((select j->'renames'->0->>'new_name' = 'edit_order-900222-7722000001-Front-Left_Chest-EMB_customer.EMB' from r), 'blue logo is named after the left chest designer file, ignoring the repeated underscores: ' || (select j::text from r));
select pg_temp.assert((select j->'renames'->1->>'new_name' = 'edit_order-900222-7722000001-Front-Right_Chest-EMB_customer.EMB' from r), 'atam file named after the right chest file');
select pg_temp.assert((select j->'renames'->2->>'new_name' = 'edit_order-900222-7722000001-Back-Collar-_Back-DTF_customer.pdf' from r), 'the print file keeps its own extension, and a duplicate sheet row for the same placement still counts as one');
select pg_temp.assert((select jsonb_array_length(j->'renames') = 3 from r), 'only three files can be renamed');
select pg_temp.assert((select count(*) = 4 from jsonb_array_elements((select j->'skipped' from r))), 'four are skipped with a reason (more than one placement, no designer file, not on the sheet, not in an item folder)');
select pg_temp.assert((select count(*) = 1 from jsonb_array_elements((select j->'skipped' from r)) s where s->>'why' like '%more than one placement%'), 'a file listed for two placements is skipped');
select pg_temp.assert((select count(*) = 0 from jsonb_array_elements((select j->'renames' from r)) s where s->>'id' = 'h'), 'a design file is never touched');
-- the renamed files are not read as the designer''s own file
select pg_temp.assert(flow.drive_parse_name('edit_order-900222-7722000001-Front-Left_Chest-EMB_customer.EMB')->>'kind' = 'other', 'the renamed file is not read as a designer file');
select pg_temp.assert(flow.drive_parse_name('edit_order-900222-7722000001-Back-Collar-_Back-DTF_customer.pdf')->>'kind' = 'other', 'the renamed print file is not read as a designer file');
select pg_temp.assert(not has_function_privilege('authenticated', 'public.flow_drive_rename_plan(jsonb)', 'execute'), 'signed-in users cannot call it');
select 'drive_rename_plan_test OK' as result;
