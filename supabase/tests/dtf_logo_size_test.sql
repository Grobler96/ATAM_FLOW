-- The DTF email's Logo size column (supabase/pending/20261202000098).
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
select pg_temp.assert(flow.dtf_size_text('{"width_mm":250.6,"height_mm":108.2}'::jsonb, 10, 10) = '25.1 x 10.8 cm', 'the sheet size wins and is shown in cm');
select pg_temp.assert(flow.dtf_size_text(null, 300, 100) = '30 x 10 cm', 'else the file size, with no trailing zeros');
select pg_temp.assert(flow.dtf_size_text(null, null, null) is null and flow.dtf_size_text('{"width_mm":null}'::jsonb, null, 100) is null, 'no size known: nothing, never a guess');
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, total_units, decoration_methods, third_party_flag) values
 ('LS1', '#LS1', 'Size Co', now() + interval '9 days', 'awaiting_stock', false, 1, 3, '{dtf}', false);
select id as o1 from flow.orders where deco_order_id = 'LS1' \gset
select flow.dtf_sync(:'o1', '[{"deco_line_id":"S1","area":"Back","qty":1},{"deco_line_id":"S1","area":"Front","qty":1},{"deco_line_id":"S1","area":"Sleeve","qty":1}]'::jsonb);
insert into flow.artwork_files (order_id, deco_line_id, area, process, file_format, signature, storage_status, storage_path, content_hash, width_mm, height_mm) values
 (:'o1', 'S1', 'Back',   'dtf', 'png', 's1', 'stored', 'ls/o1/back.png',   'hash-S1', 400, 400),
 (:'o1', 'S1', 'Front',  'dtf', 'png', 's2', 'stored', 'ls/o1/front.png',  'hash-S2', 90, 60),
 (:'o1', 'S1', 'Sleeve', 'dtf', 'png', 's3', 'stored', 'ls/o1/sleeve.png', 'hash-S3', null, null);
insert into flow.drive_files (drive_file_id, name, kind, deco_order_id, status, imported_md5, storage_path, parsed_md5, parse_status) values ('ls-1', 'worksheet-LS1.pdf', 'worksheet', 'LS1', 'imported', 'm', 'drive/LS1/worksheet/ls-1.pdf', 'm', 'ok');
insert into flow.worksheet_designs (order_id, drive_file_id, deco_line_id, process, location, width_mm, height_mm) values (:'o1', 'ls-1', 'S1', 'print', 'Back', 250.6, 108.2), (:'o1', 'ls-1', 'S1', 'print', 'Neck', 40, 20);
create temp table r (k text primary key, j jsonb);
insert into r select 'b', flow.dtf_build_order(array[:'o1']::uuid[], jsonb_build_object('ls/o1/back.png', 'https://example.test/sign/back', 'ls/o1/front.png', 'https://example.test/sign/front', 'ls/o1/sleeve.png', 'https://example.test/sign/sleeve'), 'tester', null);
select pg_temp.assert((select (j->>'ok')::bool from r where k = 'b'), 'built: ' || (select j::text from r where k = 'b'));
select c.body_text, c.body_html from flow.communications c join flow.dtf_batches b on b.comm_id = c.id where b.id = (select (j->>'batch_id')::uuid from r where k = 'b') \gset
select pg_temp.assert(:'body_html' like '%>Design</th><th style="padding:6px;border:1px solid #ccc">Logo size</th><th style="padding:6px;border:1px solid #ccc">Quantity</th>%', 'one extra column, Logo size, between Design and Quantity');
select pg_temp.assert(:'body_html' like '%>25.1 x 10.8 cm</td>%', 'the Back print takes the size on the production sheet');
select pg_temp.assert(:'body_html' like '%>9 x 6 cm</td>%', 'the Front print has no sheet design here, so it uses the file size');
select pg_temp.assert(:'body_html' like '%>Not recorded</td>%', 'a print with no size at all says Not recorded');
select pg_temp.assert(:'body_text' like '%garment(s) - logo size 25.1 x 10.8 cm - for #LS1%', 'the plain-text version carries the size too');
select pg_temp.assert(:'body_text' like '%1 garment(s) - for #LS1%', 'and leaves it out where unknown');
select pg_temp.assert(:'body_html' like '%The quantity is the number of prints needed for each design.%' and :'body_html' like '%Download the file%', 'the rest of the email is unchanged');
select 'dtf_logo_size_test OK' as result;
