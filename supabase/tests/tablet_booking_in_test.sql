-- DTF booking in by quantity, shortage email, goods-in issue note (supabase/pending/20261203000099).
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, total_units, decoration_methods, third_party_flag) values
 ('TB1', '#TB1', 'Tablet Co', now() + interval '9 days', 'awaiting_stock', false, 1, 10, '{dtf}', false);
select id as o1 from flow.orders where deco_order_id = 'TB1' \gset
select flow.dtf_sync(:'o1', '[{"deco_line_id":"T1","area":"Back","qty":5},{"deco_line_id":"T1","area":"Front","qty":3}]'::jsonb);
insert into flow.artwork_files (order_id, deco_line_id, area, process, file_format, signature, storage_status, storage_path, content_hash, width_mm, height_mm) values
 (:'o1', 'T1', 'Back',  'dtf', 'png', 't1', 'stored', 'tb/o1/back.png',  'hash-T1', 300, 200),
 (:'o1', 'T1', 'Front', 'dtf', 'png', 't2', 'stored', 'tb/o1/front.png', 'hash-T2', 90, 60);
create temp table r (k text primary key, j jsonb);
insert into r select 'b', flow.dtf_build_order(array[:'o1']::uuid[], jsonb_build_object('tb/o1/back.png', 'https://example.test/sign/back', 'tb/o1/front.png', 'https://example.test/sign/front'), 'tester', null, null);
select pg_temp.assert((select (j->>'ok')::bool from r where k = 'b'), 'built: ' || (select j::text from r where k = 'b'));
select (j->>'batch_id')::uuid as b1 from r where k = 'b' \gset
select pg_temp.assert((select links ->> 'tb/o1/back.png' from flow.dtf_batches where id = :'b1') = 'https://example.test/sign/back', 'the order keeps its file links');
-- not sent yet
select pg_temp.assert(not (flow.dtf_receive_qty(:'b1', '[]'::jsonb, 'wh', null, false)->>'ok')::bool, 'cannot receive before the order is sent');
update flow.dtf_batches set status = 'ordered', ordered_at = now() where id = :'b1';
select id as i_back from flow.dtf_items where batch_id = :'b1' and area = 'Back' \gset
select id as i_front from flow.dtf_items where batch_id = :'b1' and area = 'Front' \gset
-- over-receiving is refused, and nothing changes
select pg_temp.assert(not (flow.dtf_receive_qty(:'b1', jsonb_build_array(jsonb_build_object('item_id', :'i_back', 'qty', 6)), 'wh', null, false)->>'ok')::bool, 'more than ordered is refused');
select pg_temp.assert((select qty_received from flow.dtf_items where id = :'i_back') = 0, 'a refused booking changes nothing');
select pg_temp.assert(not (flow.dtf_receive_qty(:'b1', jsonb_build_array(jsonb_build_object('item_id', :'i_back', 'qty', -1)), 'wh', null, false)->>'ok')::bool, 'negative is refused');
-- short delivery: 3 of 5 back, all 3 front
select pg_temp.assert((flow.dtf_receive_qty(:'b1', jsonb_build_array(jsonb_build_object('item_id', :'i_back', 'qty', 3), jsonb_build_object('item_id', :'i_front', 'qty', 3)), 'wh', null, false)->>'ok')::bool, 'partial booking works');
select pg_temp.assert((select status from flow.dtf_items where id = :'i_back') = 'in_progress' and (select qty_received from flow.dtf_items where id = :'i_back') = 3, 'part-received stays open');
select pg_temp.assert((select status from flow.dtf_items where id = :'i_front') = 'done', 'fully received is done');
select pg_temp.assert((select status from flow.dtf_batches where id = :'b1') = 'ordered', 'the order stays open while prints are missing');
-- flag the shortage
insert into r select 's', flow.dtf_receive_qty(:'b1', '[]'::jsonb, 'wh', null, true);
select pg_temp.assert((select (j->>'ok')::bool from r where k = 's'), 'shortage flagged: ' || (select j::text from r where k = 's'));
select pg_temp.assert((select (j->>'prints_still_to_come')::int from r where k = 's') = 2, 'two prints still to come');
select c.body_text, c.body_html, c.status as st from flow.communications c where c.id = (select (j->>'comm_id')::uuid from r where k = 's') \gset
select pg_temp.assert(:'body_html' like '%were short the transfers below%' and :'body_html' like '%>Quantity short</th>%' and :'body_html' like '%<b>2</b>%', 'email lists the missing quantity');
select pg_temp.assert(:'body_html' like '%https://example.test/sign/back%' and :'body_html' not like '%/sign/front%', 'only what is missing, with its link');
select pg_temp.assert(:'body_html' like '%30 x 20 cm%' or :'body_html' like '%Not recorded%', 'carries logo size column');
select pg_temp.assert(:'body_text' like '%2 print(s) short%', 'plain text copy');
select pg_temp.assert(:'st' <> 'sent', 'queued, not sent from the database');
-- nothing more can be flagged once complete
select pg_temp.assert((flow.dtf_receive_qty(:'b1', jsonb_build_array(jsonb_build_object('item_id', :'i_back', 'qty', 2)), 'wh', null, false)->>'complete')::bool, 'receiving the rest completes the order');
select pg_temp.assert((select status from flow.dtf_batches where id = :'b1') = 'received', 'order is received');
select pg_temp.assert(not (flow.dtf_receive_qty(:'b1', '[]'::jsonb, 'wh', null, true)->>'ok')::bool, 'a received order cannot be flagged');
-- the old tick path counts prints as received
select pg_temp.assert(pg_get_functiondef('flow.dtf_receive(uuid,uuid[],text,text)'::regprocedure) like '%qty_received = qty%', 'old receive sets qty_received');
-- the view
select pg_temp.assert((select qty_received from public.ui_dtf_items where id = :'i_back') = 5, 'view shows qty_received');
-- goods-in issue note
select pg_temp.assert(exists (select 1 from information_schema.columns where table_schema = 'flow' and table_name = 'supplier_discrepancies' and column_name = 'issue_note'), 'issue_note column');
select pg_temp.assert(pg_get_functiondef('flow.book_in_goods(uuid,jsonb,text)'::regprocedure) like '%issue_note%', 'book_in_goods stores the note');
select pg_temp.assert(pg_get_functiondef('flow.compose_supplier_discrepancy_comms(uuid[])'::regprocedure) like '%Reported by our warehouse%', 'supplier email prints the note');
select 'tablet_booking_in_test OK' as result;
