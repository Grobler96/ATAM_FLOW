-- One answer about a design covers every order that uses it, and can be taken back; print designs can be left out; on-hold orders can have their own list.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000d7001', 'production'), ('00000000-0000-0000-0000-0000000d7002', 'viewer'), ('00000000-0000-0000-0000-0000000d7003', 'manager') on conflict do nothing;
insert into flow.orders (deco_order_id, order_ref, customer_id, customer_name, due_date, order_status, stock_secured, deco_status, total_units, created_at, decoration_methods, is_active) values
 ('GR1', '#GR1', 'C-A', 'Alpha', now() + interval '9 days', 'awaiting_stock', true, 1, 8, now() - interval '3 days', '{embroidery}', true),
 ('GR2', '#GR2', 'C-A', 'Alpha', now() + interval '9 days', 'awaiting_stock', true, 1, 8, now() - interval '2 days', '{embroidery,dtf}', true),
 ('GR3', '#GR3', 'C-B', 'Beta',  now() + interval '9 days', 'awaiting_stock', true, 1, 8, now() - interval '1 days', '{embroidery}', true),
 ('GR4', '#GR4', 'C-B', 'Beta',  now() + interval '9 days', 'awaiting_stock', true, 1, 8, now(), '{embroidery}', false);
insert into flow.artwork_files (order_id, deco_line_id, area, process, file_format, signature, content_hash, storage_status, storage_path, approval_status, stitch_count, source)
  select o.id, 'L' || x.n, x.area, x.p, x.f, x.sig, x.h, 'stored', 'x/' || x.sig, 'pending', x.st, 'deconetwork' from flow.orders o join (values
    ('GR1', 1, 'Left Chest', 'embroidery', 'dst', 'gsig-1', 'hash-logo', 5200), ('GR1', 2, 'Left Chest', 'embroidery', 'dst', 'gsig-2', 'hash-logo', 5200), ('GR2', 1, 'Left Chest', 'embroidery', 'dst', 'gsig-3', 'hash-logo', 5200),
    ('GR3', 1, 'Left Chest', 'embroidery', 'dst', 'gsig-4', 'hash-logo', 5200), ('GR4', 1, 'Left Chest', 'embroidery', 'dst', 'gsig-5', 'hash-logo', 5200), ('GR2', 1, 'Back', 'dtf', 'png', 'gsig-6', 'hash-print', null)) x(r, n, area, p, f, sig, h, st) on x.r = o.deco_order_id;
create temp table r (k text primary key, j jsonb); grant all on r to authenticated;
create temp view logo as select a.*, o.order_ref from flow.artwork_files a join flow.orders o on o.id = a.order_id where a.content_hash = 'hash-logo';

-- 1. who may answer
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000d7002', false); set role authenticated;
insert into r select 'viewer', public.design_answer('hash-logo', 'approve'); insert into r select 'viewer2', public.dtf_leave_out('hash-print', true); insert into r select 'viewer3', public.pen_hold_list(true);
reset role;
select pg_temp.assert((select count(*) = 3 from r where k like 'viewer%' and not (j->>'ok')::boolean) and (select count(*) = 0 from flow.design_answers), 'someone who can only look cannot answer, leave out or move');

-- 2. yes once = every place on every open order, one entry in the register for each customer
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000d7001', false); set role authenticated;
insert into r select 'yes', public.design_answer('hash-logo', 'approve'); insert into r select 'none', public.design_answer('no-such-design', 'approve'); insert into r select 'nowhy', public.design_answer('hash-logo', 'change', '  '); insert into r select 'noswatch', public.design_answer('hash-print', 'swatch');
select pg_temp.assert((select count(*) = 1 from public.ui_design_answers where design_key = 'hash-logo' and answer = 'approve'), 'the team can see the answer');
reset role;
select pg_temp.assert((select (j->>'ok')::boolean and (j->>'files')::int = 4 and jsonb_array_length(j->'orders') = 3 from r where k = 'yes'), 'one answer covers four places on three orders: ' || (select j::text from r where k = 'yes'));
select pg_temp.assert((select count(*) = 3 from r where k in ('none', 'nowhy', 'noswatch') and not (j->>'ok')::boolean), 'a design nobody uses, a fault with no reason, and a swatch for a print are refused');
select pg_temp.assert((select count(*) filter (where approval_status = 'approved') = 4 and count(*) filter (where order_ref = '#GR4' and approval_status = 'pending') = 1 from logo), 'the closed order is left alone');
select pg_temp.assert((select count(*) = 2 and bool_and(status = 'known') from flow.emb_designs where customer_id in ('C-A', 'C-B')), 'one logo in the register for each customer, though the lines have different signatures');
select pg_temp.assert((select bool_and(embroidery = 'green') from public.ui_preproduction where order_ref in ('#GR1', '#GR2', '#GR3')), 'the embroidery light goes green on all three');
select pg_temp.assert((select approval_status = 'pending' from flow.artwork_files where content_hash = 'hash-print'), 'the print on the same order is still to check');

-- 3. taking it back leaves no trace on the orders
set role authenticated; insert into r select 'undo', public.design_answer_undo((select (j->>'answer_id')::uuid from r where k = 'yes')); insert into r select 'undo2', public.design_answer_undo((select (j->>'answer_id')::uuid from r where k = 'yes')); reset role;
select pg_temp.assert((select (j->>'ok')::boolean from r where k = 'undo') and not (select (j->>'ok')::boolean from r where k = 'undo2'), 'it can be undone once: ' || (select j::text from r where k = 'undo'));
select pg_temp.assert((select bool_and(approval_status = 'pending' and note is null) from logo) and (select count(*) = 0 from flow.emb_designs where customer_id in ('C-A', 'C-B')) and (select count(*) = 0 from public.ui_design_answers where design_key = 'hash-logo'), 'files and register are as they were');

-- 4. the swatch road: sew, show, wrong, fixed, yes
set role authenticated; insert into r select 's1', public.design_answer('hash-logo', 'swatch'); reset role;
select pg_temp.assert((select bool_and(status = 'swatch_required') and count(*) = 2 from flow.emb_designs where customer_id in ('C-A', 'C-B')), 'a new logo waits for its swatch');
select pg_sleep(0.01); set role authenticated; insert into r select 's2', public.design_answer('hash-logo', 'customer'); reset role;
select pg_temp.assert((select bool_and(status = 'swatch_sent') from flow.emb_designs where customer_id in ('C-A', 'C-B')) and (select count(*) = 0 from flow.communications where subject ilike '%swatch%' and created_at > now() - interval '1 minute' and entity_id::text in (select id::text from flow.emb_designs where customer_id in ('C-A', 'C-B'))), 'it moves to the customer and no email is made');
set role authenticated; insert into r select 'old', public.design_answer_undo((select (j->>'answer_id')::uuid from r where k = 's1')); insert into r select 'back', public.design_answer_undo((select (j->>'answer_id')::uuid from r where k = 's2')); reset role;
select pg_temp.assert(not (select (j->>'ok')::boolean from r where k = 'old') and (select (j->>'ok')::boolean from r where k = 'back') and (select bool_and(status = 'swatch_required') from flow.emb_designs where customer_id in ('C-A', 'C-B')), 'only the last answer can be undone, and it goes back one step');
select pg_sleep(0.01); set role authenticated; insert into r select 's3', public.design_answer('hash-logo', 'change', 'Text too small'); reset role;
select pg_temp.assert((select bool_and(status = 'changes_needed') from flow.emb_designs where customer_id in ('C-A', 'C-B')) and (select count(*) = 4 from logo where approval_status = 'rejected'), 'something wrong is marked on the logo and on the files');
select pg_sleep(0.01); set role authenticated; insert into r select 's4', public.design_answer('hash-logo', 'approve'); reset role;
select pg_temp.assert((select (j->>'ok')::boolean from r where k = 's4') and (select bool_and(status = 'swatch_approved' and approved_artwork_id is not null and round = 2) from flow.emb_designs where customer_id in ('C-A', 'C-B')) and (select count(*) = 4 from logo where approval_status = 'approved'), 'then yes finishes it: ' || (select j::text from r where k = 's4'));
-- someone else moves the logo on: the answer cannot be undone over the top of that
select pg_sleep(0.01); select flow.emb_set_status((select id from flow.emb_designs where customer_id = 'C-A'), 'changes_needed', 'dashboard:other', 'Thread colour');
set role authenticated; insert into r select 'late', public.design_answer_undo((select (j->>'answer_id')::uuid from r where k = 's4')); reset role;
select pg_temp.assert(not (select (j->>'ok')::boolean from r where k = 'late'), 'an answer is not undone over somebody else''s change');
select pg_sleep(0.01); set role authenticated; insert into r select 'again', public.design_answer('hash-logo', 'again'); insert into r select 'print', public.design_answer('hash-print', 'approve'); reset role;
select pg_temp.assert((select count(*) = 4 from logo where approval_status = 'pending' and order_ref <> '#GR4') and (select count(*) = 0 from flow.emb_links l join flow.orders o on o.id = l.order_id where o.order_ref like '#GR%' and l.is_active), 'check it again puts it back to the start');
select pg_temp.assert((select approval_status = 'approved' from flow.artwork_files where content_hash = 'hash-print'), 'a print is approved the same way');

-- 5. left out of the DTF order
insert into flow.dtf_items (order_id, deco_line_id, area, qty) select id, 'L1', 'Back', 5 from flow.orders where deco_order_id = 'GR2';
set role authenticated; insert into r select 'out', public.dtf_leave_out('hash-print', true); reset role;
select pg_temp.assert((select j2->'skipped'->0->>'reason' = 'Left out for now' and jsonb_array_length(j2->'included') = 0 from (select flow.dtf_plan(array(select id from flow.orders where deco_order_id = 'GR2')) j2) q), 'a design left out is not ordered, and says so');
set role authenticated; insert into r select 'in', public.dtf_leave_out('hash-print', false); reset role;
select pg_temp.assert((select jsonb_array_length(j2->'included') = 1 from (select flow.dtf_plan(array(select id from flow.orders where deco_order_id = 'GR2')) j2) q), 'put back, it is ordered again');

-- 6. on hold in DecoNetwork: their own list, only when a manager says so, and only those
insert into flow.pen_cases (case_key, deco_order_id, order_ref, source_status, defects) values ('s:GRH', 'GRH', '#GRH', 7, '[{"code":"not_synced","severity":"critical"}]'), ('s:GRN', 'GRN', '#GRN', 9, '[{"code":"not_synced","severity":"critical"}]');
select pg_temp.assert((select bool_or(on_hold) and not bool_or(set_aside) from public.ui_pen where case_key = 's:GRH') and not (select on_hold from public.ui_pen where case_key = 's:GRN'), 'the order on hold is known, and still in the pen');
set role authenticated; insert into r select 'prodhold', public.pen_hold_list(true); reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000d7003', false); set role authenticated; insert into r select 'hold', public.pen_hold_list(true); select pg_temp.assert((select set_aside from public.ui_pen where case_key = 's:GRH') and not (select set_aside from public.ui_pen where case_key = 's:GRN'), 'a manager moves the ones on hold, and nothing else'); reset role;
select pg_temp.assert(not (select (j->>'ok')::boolean from r where k = 'prodhold') and (select (j->>'ok')::boolean from r where k = 'hold'), 'only a manager or admin can');
delete from flow.pen_cases where case_key in ('s:GRH', 's:GRN'); update flow.flow_settings set value = '{"enabled": false}' where key = 'pen.on_hold_list';

-- 7. a reason on an order that is already on hold
update flow.orders set order_status = 'on_hold', status_reason = null where deco_order_id = 'GR3';
select id as gr3 from flow.orders where deco_order_id = 'GR3' \gset
select id as gr1 from flow.orders where deco_order_id = 'GR1' \gset
set role authenticated; insert into r select 'why', public.order_hold_reason(:'gr3', 'Waiting for payment'); insert into r select 'whyno', public.order_hold_reason(:'gr1', 'Waiting for payment'); insert into r select 'whyshort', public.order_hold_reason(:'gr3', ' ? '); reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000d7002', false); set role authenticated; insert into r select 'whyviewer', public.order_hold_reason(:'gr3', 'Nothing much'); reset role;
select pg_temp.assert((select (j->>'ok')::boolean from r where k = 'why') and (select count(*) = 3 from r where k in ('whyno', 'whyshort', 'whyviewer') and not (j->>'ok')::boolean) and (select status_reason = 'Waiting for payment' and order_status = 'on_hold' from flow.orders where deco_order_id = 'GR3'), 'the reason is saved, only on an order that is on hold, and it stays on hold');
select set_config('request.jwt.claim.sub', '', false);
select 'getting_ready_test OK' as result;
