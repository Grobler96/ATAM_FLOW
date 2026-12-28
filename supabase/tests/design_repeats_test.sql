-- A file approved before is approved again by itself; one marked wrong is not. A design has a time for each garment, and a change from the shop floor waits for a manager.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000d9001', 'manager'), ('00000000-0000-0000-0000-0000000d9002', 'warehouse'), ('00000000-0000-0000-0000-0000000d9003', 'viewer') on conflict do nothing;
\set boss '00000000-0000-0000-0000-0000000d9001'
\set maker '00000000-0000-0000-0000-0000000d9002'
\set looker '00000000-0000-0000-0000-0000000d9003'
insert into flow.orders (deco_order_id, order_ref, customer_id, customer_name, due_date, order_status, stock_secured, deco_status, total_units, created_at, decoration_methods, is_active)
  select 'DR' || n, '#DR' || n, 'C-DR', 'Repeat Co', now() + interval '9 days', 'ready_for_production', true, 1, 10, now(), '{dtf}', n <> 5 from generate_series(1, 6) n;
create function pg_temp.f(o text, l text, a text, p text, s text, h text) returns uuid language sql as $$ insert into flow.artwork_files (order_id, deco_line_id, area, process, file_format, signature, content_hash, storage_status, storage_path, approval_status, source)
  select id, l, a, p, 'png', s, h, 'stored', 'x/' || s, 'pending', 'deconetwork' from flow.orders where deco_order_id = o returning id $$;
create temp table r (k text primary key, j jsonb); grant all on r to authenticated;
create temp view st as select f.signature as s, f.approval_status as a, f.id, f.note from flow.artwork_files f where f.signature like 'dr-%';
select pg_temp.f('DR1', 'L1', 'Back', 'dtf', 'dr-1', 'dr-print'); select pg_temp.f('DR1', 'L1', 'Left Chest', 'embroidery', 'dr-e1', 'dr-logo');

-- 1. approved once, then by itself
select set_config('request.jwt.claim.sub', :'boss', false); set role authenticated; insert into r select 'yes', public.design_answer('dr-print', 'approve'); insert into r select 'yese', public.design_answer('dr-logo', 'approve'); reset role;
select pg_temp.f('DR2', 'L1', 'Back', 'dtf', 'dr-2', 'dr-print'); select pg_temp.f('DR2', 'L1', 'Left Chest', 'embroidery', 'dr-e2', 'dr-logo'); select pg_temp.f('DR2', 'L2', 'Back', 'dtf', 'dr-3', 'dr-other'); select pg_temp.f('DR5', 'L1', 'Back', 'dtf', 'dr-5', 'dr-print');
select pg_temp.f('DR3', 'L1', 'Back', 'dtf', 'dr-4', null);
select pg_temp.assert((select a = 'approved' and note like '%exactly this file was approved on%' from st where s = 'dr-2') and (select a = 'approved' from st where s = 'dr-e2'), 'the same file on a new order is approved by itself');
select pg_temp.assert((select bool_and(a = 'pending') from st where s in ('dr-3', 'dr-4', 'dr-5')), 'a different file, one with no file yet, and a closed order are not');
update flow.artwork_files set content_hash = 'dr-print' where signature = 'dr-4';
select pg_temp.assert((select a = 'approved' from st where s = 'dr-4'), 'it also works when the file itself arrives later');
select pg_temp.assert((select count(*) = 1 and bool_and(status = 'known') from flow.emb_designs where customer_id = 'C-DR') and (select count(*) = 2 from flow.emb_links l join flow.emb_designs d on d.id = l.design_id where d.customer_id = 'C-DR' and l.is_active), 'one logo in the register, on both orders');
set role authenticated; select pg_temp.assert((select count(*) = 3 from public.ui_design_repeats where design_key in ('dr-print', 'dr-logo')), 'the team can see which were approved that way');
insert into r select 'undo', public.design_answer_undo((select (j->>'answer_id')::uuid from r where k = 'yes')); reset role;
select pg_temp.assert((select (j->>'ok')::boolean from r where k = 'undo') and (select bool_and(a = 'pending') and bool_and(note is null) from st where s in ('dr-1', 'dr-2', 'dr-4')), 'taking the answer back takes these back too: ' || (select j::text from r where k = 'undo'));
-- wrong stays wrong, and check it again means check it
set role authenticated; insert into r select 'yes2', public.design_answer('dr-print', 'approve'); reset role; select pg_sleep(0.01); set role authenticated; insert into r select 'bad', public.design_answer('dr-print', 'change', 'Wrong blue'); reset role;
select pg_temp.f('DR4', 'L1', 'Back', 'dtf', 'dr-6', 'dr-print'); select pg_temp.assert((select a = 'pending' from st where s = 'dr-6'), 'a design marked wrong is never approved by itself');
select pg_sleep(0.01); set role authenticated; insert into r select 'yes3', public.design_answer('dr-print', 'approve'); reset role; update flow.artwork_files set approval_status = 'rejected' where signature = 'dr-1';
select pg_temp.f('DR4', 'L2', 'Back', 'dtf', 'dr-7', 'dr-print'); select pg_temp.assert((select a = 'pending' from st where s = 'dr-7'), 'nor when it was turned down on one order since'); update flow.artwork_files set approval_status = 'approved' where signature = 'dr-1';
select flow.emb_set_status((select id from flow.emb_designs where customer_id = 'C-DR'), 'swatch_required', 'dashboard:x', 'Look again');
select pg_temp.f('DR3', 'L1', 'Left Chest', 'embroidery', 'dr-e3', 'dr-logo'); select pg_temp.assert((select a = 'pending' from st where s = 'dr-e3'), 'nor a logo that is having a swatch made');
select pg_sleep(0.01); set role authenticated; insert into r select 'again', public.design_answer('dr-print', 'again'); reset role;
select pg_temp.f('DR6', 'L1', 'Back', 'dtf', 'dr-8', 'dr-print'); select pg_temp.assert((select a = 'pending' from st where s = 'dr-8'), 'nor after Check it again');

-- 2. times: one minute a design a garment for prints, stitches for embroidery
insert into flow.order_lines (order_id, deco_workflow_item_id, deco_line_id, sku, product_name, qty_required, decoration_methods, stitches_per_piece) select id, 'W-' || deco_order_id, 'L1', 'DR-TEE', 'Tee', 10, '{dtf,embroidery}', 8000 from flow.orders where deco_order_id in ('DR1', 'DR2');
select pg_temp.f('DR1', 'L1', 'Left Sleeve', 'dtf', 'dr-9', 'dr-sleeve');
insert into flow.job_steps (order_id, method_code, step_no, status, units, est_minutes, setup_minutes) select o.id, m.c, m.n, 'ready', 10, 99, 0 from flow.orders o, (values ('dtf', 1), ('embroidery', 2)) m(c, n) where o.deco_order_id in ('DR1', 'DR2');
create temp view js as select s.*, o.deco_order_id as d from flow.job_steps s join flow.orders o on o.id = s.order_id where o.deco_order_id like 'DR%'; grant select on js to authenticated;
select id as p1 from js where d = 'DR1' and method_code = 'dtf' \gset
select id as p2 from js where d = 'DR2' and method_code = 'dtf' \gset
select id as e1 from js where d = 'DR1' and method_code = 'embroidery' \gset
select id as happy from flow.machines where code = 'HAPPY-6' \gset
select pg_temp.assert(flow.step_minutes(:'p1') = 20 and flow.step_minutes(:'p2') = 10 and flow.step_minutes(:'e1') is null, 'ten garments with two prints is twenty minutes: ' || coalesce(flow.step_minutes(:'p1')::text, 'null'));
select pg_temp.assert(flow.make_minutes(array[:'p1', :'p2']::uuid[], null) = 30 and flow.make_minutes(array[:'e1']::uuid[], :'happy') > 20, 'the plan uses it, and embroidery still goes by its stitches');
select pg_temp.assert(flow.line_minutes((select order_id from js where id = :'e1'), 'L1', 10, 'embroidery', 8000) = flow.est_minutes(10, '{embroidery}', 8000) and flow.line_minutes((select order_id from js where id = :'e1'), 'L1', 10, 'packing', null) = flow.est_minutes(10, '{packing}', null), 'and everything else is as it was');

-- 3. who can change it, and what waits
select set_config('request.jwt.claim.sub', :'looker', false); set role authenticated; insert into r select 'look', public.design_time_set('dr-print', 3); reset role;
select set_config('request.jwt.claim.sub', :'maker', false); set role authenticated;
insert into r select 'toolong', public.design_time_set('dr-print', 999); insert into r select 'nothing', public.design_time_set('no-such', 2); insert into r select 'same', public.design_time_set('dr-print', 1); insert into r select 'notdone', public.design_time_set('dr-print', 2, array[:'p1']::uuid[]); reset role;
select pg_temp.assert((select count(*) = 5 from r where k in ('look', 'toolong', 'nothing', 'same', 'notdone') and not (j->>'ok')::boolean) and (select count(*) = 0 from flow.design_times), 'someone who can only look, a silly time, no design, no change and an unfinished job are refused');
update flow.job_steps set status = 'complete', actual_minutes = 14, units_done = 10, started_at = now(), finished_at = now(), operator_id = (select id from flow.operators where name = 'Gill Pick') where id = :'p2';
set role authenticated; insert into r select 'ask1', public.design_time_set('dr-print', 5); insert into r select 'ask', public.design_time_set('dr-print', 3, array[:'p2']::uuid[]); insert into r select 'self', public.design_time_decide((select (j->>'id')::uuid from r where k = 'ask'), true); reset role;
select pg_temp.assert((select (j->>'waiting')::boolean from r where k = 'ask') and not (select (j->>'ok')::boolean from r where k = 'self') and flow.step_minutes(:'p1') = 20, 'a time from the shop floor waits, cannot be agreed by the person who asked, and changes nothing yet');
select pg_temp.assert((select count(*) = 1 and bool_and(minutes = 3 and was_minutes = 1 and job_minutes = 14 and job_units = 10 and worker = 'Gill Pick' and order_refs = '{#DR2}') from public.ui_design_times where design_key = 'dr-print'), 'the manager sees the last ask, and what the clock really said');
select set_config('request.jwt.claim.sub', :'boss', false); set role authenticated; insert into r select 'ok', public.design_time_decide((select (j->>'id')::uuid from r where k = 'ask'), true); insert into r select 'ok2', public.design_time_decide((select (j->>'id')::uuid from r where k = 'ask'), false); reset role;
select pg_temp.assert((select (j->>'ok')::boolean from r where k = 'ok') and not (select (j->>'ok')::boolean from r where k = 'ok2') and flow.step_minutes(:'p1') = 40, 'once agreed it counts: 3 + 1 minutes for ten');
set role authenticated; select pg_temp.assert((select (e->>'minutes')::numeric = 40 from jsonb_array_elements(public.ui_step_minutes()) e where e->>'step_id' = :'p1'), 'the page reads the same number');
insert into r select 'back', public.design_time_decide((select (j->>'id')::uuid from r where k = 'ask'), null); insert into r select 'keep', public.design_time_decide((select (j->>'id')::uuid from r where k = 'ask'), false); reset role;
select pg_temp.assert((select count(*) = 2 from r where k in ('back', 'keep') and (j->>'ok')::boolean) and flow.step_minutes(:'p1') = 20, 'it can be taken back, and turned down');
set role authenticated; insert into r select 'logo', public.design_time_set('dr-logo', 2.5); reset role;
select pg_temp.assert(not (select (j->>'waiting')::boolean from r where k = 'logo') and flow.step_minutes(:'e1') = 25 and flow.make_minutes(array[:'e1']::uuid[], :'happy') = 25, 'a manager''s own time counts at once, for embroidery too');
set role authenticated; insert into r select 'clear', public.design_time_set('dr-logo', null); reset role;
select pg_temp.assert((select (j->>'ok')::boolean from r where k = 'clear') and flow.step_minutes(:'e1') is null, 'and it can go back to the stitches');
select pg_temp.assert(pg_get_functiondef('flow.scheduler_input()'::regprocedure) like '%flow.line_minutes(%', 'planning uses it');

-- 4. nobody outside the team
select pg_temp.assert(not has_function_privilege('anon', 'public.design_time_set(text,numeric,uuid[])', 'execute') and not has_function_privilege('anon', 'public.design_time_decide(uuid,boolean)', 'execute') and not has_table_privilege('anon', 'public.ui_design_times', 'select') and not has_table_privilege('anon', 'public.ui_design_repeats', 'select') and not has_function_privilege('anon', 'public.ui_step_minutes()', 'execute')
  and not has_function_privilege('authenticated', 'flow.design_repeat(uuid)', 'execute'), 'nobody who is signed out can use any of it');
delete from flow.job_steps where id in (select id from js); delete from flow.order_lines where sku = 'DR-TEE'; delete from flow.design_times; delete from flow.artwork_files where signature like 'dr-%'; delete from flow.emb_links where design_id in (select id from flow.emb_designs where customer_id = 'C-DR'); delete from flow.emb_events where design_id in (select id from flow.emb_designs where customer_id = 'C-DR'); delete from flow.emb_designs where customer_id = 'C-DR';
delete from flow.design_answers where design_key like 'dr-%'; delete from flow.orders where deco_order_id like 'DR%';
select 'design repeats and times tests passed' as result;
