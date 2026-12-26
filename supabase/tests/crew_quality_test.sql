-- 3PD DTF prints, Crew and Quality: ordered prints, one design for the rest of an order, cover for a day, hours for everyone, replacements looked at again, and the agreed checklist.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000c9001', 'manager'), ('00000000-0000-0000-0000-0000000c9002', 'viewer'), ('00000000-0000-0000-0000-0000000c9003', 'production') on conflict do nothing;
insert into flow.producers (code, name, address, contact_name, turnaround_days, can_direct_dispatch, capable_methods) values ('CQP', 'Crew Quality Prints', '1 Mill St', 'Sam', 7, false, '{dtf}');
select id as prod from flow.producers where code = 'CQP' \gset
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, total_units, decoration_methods, third_party_flag, producer_id, is_active)
  values ('CQ1', '#CQ1', 'CQ Co', now() + interval '20 days', 'awaiting_stock', false, 1, 3, '{dtf}', true, :'prod', true), ('CQ2', '#CQ2', 'CQ Co', now() + interval '20 days', 'ready_for_production', true, 1, 5, '{dtf}', false, null, true);
select id as o1 from flow.orders where deco_order_id = 'CQ1' \gset
select id as o2 from flow.orders where deco_order_id = 'CQ2' \gset
insert into flow.order_lines (order_id, deco_workflow_item_id, deco_line_id, sku, product_name, qty_required, decoration_methods) select :'o1', 'CQW' || n, 'cql' || n, 'CQ-TEE-' || n, 'Tee', 1, '{dtf}' from generate_series(1, 3) n;
insert into flow.dtf_items (order_id, deco_line_id, area, qty, status) select :'o1', 'cql' || n, case n when 2 then 'Back (2)' else 'Back' end, 1, 'required' from generate_series(1, 3) n;
insert into flow.artwork_files (order_id, deco_line_id, area, process, file_format, width_mm, height_mm, signature, source, storage_status, storage_path, content_hash, approval_status)
  values (:'o1', 'cql1', 'Back', 'dtf', 'png', 305, 405, 'cq', 'google_drive', 'stored', 'cq/one.png', 'cqhash', 'pending'), (:'o1', 'cql3', 'Back', 'dtf', null, null, null, 'cq3', 'deconetwork', 'failed', null, null, 'unknown');
select id as art from flow.artwork_files where signature = 'cq' \gset
select id as i1 from flow.dtf_items where order_id = :'o1' and deco_line_id = 'cql1' \gset
select id as i2 from flow.dtf_items where order_id = :'o1' and deco_line_id = 'cql2' \gset
select id as i3 from flow.dtf_items where order_id = :'o1' and deco_line_id = 'cql3' \gset
create temp table r (k text primary key, j jsonb); grant all on r to authenticated;

-- 1. ordered
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000c9002', false); set role authenticated;
insert into r values ('v1', public.dtf_third_party_ordered(array[:'i1']::uuid[], true)), ('v2', public.dtf_same_design(:'art', array[:'i2']::uuid[])), ('v3', public.crew_hours_standard()), ('v4', public.qc_checklist_agree()),
  ('v5', public.crew_cover_set((select id from flow.operators where name = 'Sam Trew'), 'uv', current_date, true)), ('v6', public.dtf_same_design_undo(array[:'art']::uuid[])); reset role;
select pg_temp.assert((select bool_and(not (j->>'ok')::bool) and count(*) = 6 from r), 'a viewer cannot do any of it');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000c9003', false); set role authenticated;
insert into r values ('ord', public.dtf_third_party_ordered(array[:'i1', :'i2', :'i3']::uuid[], true)), ('p-hours', public.crew_hours_standard()), ('p-agree', public.qc_checklist_agree());
select pg_temp.assert((select count(*) = 3 and bool_and(ordered_at is not null and status = 'required') from public.ui_dtf_third_party where order_id = :'o1'), 'ordered shows in the view and does not move the print on');
insert into r values ('ord2', public.dtf_third_party_ordered(array[:'i1']::uuid[], true)), ('undo', public.dtf_third_party_ordered(array[:'i1', :'i2', :'i3']::uuid[], false)); reset role;
select pg_temp.assert((select (j->>'changed')::int = 3 from r where k = 'ord') and not (select (j->>'ok')::bool from r where k = 'ord2') and (select (j->>'changed')::int = 3 from r where k = 'undo'), 'three marked, no repeat, all taken back');
select pg_temp.assert(not (select (j->>'ok')::bool from r where k = 'p-hours') and not (select (j->>'ok')::bool from r where k = 'p-agree'), 'hours and the checklist are for managers');
select public.dtf_third_party_ordered(array[:'i1']::uuid[], true); select flow.dtf_sync(:'o1', '[{"deco_line_id":"cql1","area":"Back","qty":1},{"deco_line_id":"cql2","area":"Back (2)","qty":1},{"deco_line_id":"cql3","area":"Back","qty":1}]'::jsonb);
select pg_temp.assert((select ordered_at is not null from flow.dtf_items where id = :'i1'), 'an order read again from DecoNetwork keeps the ordered mark');

-- 2. the same design
set role authenticated;
insert into r values ('same', public.dtf_same_design(:'art', array[:'i1', :'i2', :'i3']::uuid[]));
select pg_temp.assert((select (j->>'changed')::int = 2 from r where k = 'same'), 'only the two without a file change: ' || (select j::text from r where k = 'same'));
select pg_temp.assert((select count(*) = 3 and bool_and(content_hash = 'cqhash' and width_mm = 305 and storage_path = 'cq/one.png') from public.ui_dtf_third_party where order_id = :'o1'), 'all three now have the design');
insert into r values ('again', public.dtf_same_design(:'art', array[:'i2']::uuid[])); reset role;
select pg_temp.assert(not (select (j->>'ok')::bool from r where k = 'again'), 'a print with a file is left alone');
select pg_temp.assert((select approval_status = 'pending' from flow.artwork_files where order_id = :'o1' and deco_line_id = 'cql2' and is_current), 'using a design does not approve it');
set role authenticated; insert into r select 'sameundo', public.dtf_same_design_undo((select array_agg(x::uuid) from jsonb_array_elements_text((select j->'ids' from r where k = 'same')) x)); reset role;
select pg_temp.assert(not exists (select 1 from flow.artwork_files where order_id = :'o1' and deco_line_id = 'cql2' and is_current) and (select storage_status = 'failed' from flow.artwork_files where order_id = :'o1' and deco_line_id = 'cql3' and is_current), 'undo puts back what was there');

-- 3. cover
insert into flow.operators (name, is_active) values ('Cover Tester', true); select id as cov from flow.operators where name = 'Cover Tester' \gset
select flow.wk_skill_set(:'cov', 'method', 'embroidery', 2, 't'), flow.wk_skill_set(:'cov', 'method', 'uv', 0, 't');
select (date_trunc('week', now()) + interval '7 days' + interval '9 hours') as mon \gset
insert into flow.job_steps (order_id, method_code, step_no, status, units, est_minutes, setup_minutes, planned_start) values (:'o2', 'dtf', 1, 'ready', 5, 30, 0, :'mon'); select id as s1 from flow.job_steps where order_id = :'o2' \gset
select pg_temp.assert(not (flow.rec_score(:'s1', :'cov')->>'eligible')::bool, 'not set up for prints');
set role authenticated; insert into r values ('cov', public.crew_cover_set(:'cov', 'dtf', (:'mon'::timestamptz at time zone 'Europe/London')::date, true)), ('covno', public.crew_cover_set(:'cov', 'uv', current_date, true));
select pg_temp.assert((select count(*) = 1 from public.ui_operator_cover where operator_id = :'cov'), 'cover shows'); reset role;
select pg_temp.assert((flow.rec_score(:'s1', :'cov')->>'eligible')::bool and flow.rec_score(:'s1', :'cov')->'reasons' @> to_jsonb('Covering dtf for the day.'::text), 'cover makes them eligible that day');
select pg_temp.assert(not (select (j->>'ok')::bool from r where k = 'covno'), 'somebody who is not allowed cannot cover');
update flow.job_steps set planned_start = planned_start + interval '1 day' where id = :'s1'; select pg_temp.assert(not (flow.rec_score(:'s1', :'cov')->>'eligible')::bool, 'cover is for one day only');
set role authenticated; insert into r values ('covoff', public.crew_cover_set(:'cov', 'dtf', (:'mon'::timestamptz at time zone 'Europe/London')::date, false)); select pg_temp.assert(not exists (select 1 from public.ui_operator_cover where operator_id = :'cov'), 'cover taken back'); reset role;

-- 4. hours for everyone
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000c9001', false);
create temp table before as select id from flow.operator_shifts where removed_at is null;
set role authenticated; insert into r values ('hours', public.crew_hours_standard()); insert into r values ('hours2', public.crew_hours_standard()); reset role;
select pg_temp.assert(flow.op_day_capacity(:'cov', (:'mon'::timestamptz at time zone 'Europe/London')::date) = 480 and flow.op_day_capacity(:'cov', (:'mon'::timestamptz at time zone 'Europe/London')::date + 5) = 0, 'eight hours on a Monday, none on a Saturday');
select pg_temp.assert(not (select (j->>'ok')::bool from r where k = 'hours2') and not exists (select 1 from before b join flow.operator_shifts s using (id) where s.removed_at is not null), 'people who had hours keep them');
set role authenticated; insert into r select 'hoursundo', public.crew_hours_standard((select array_agg(x::uuid) from jsonb_array_elements_text((select j->'ids' from r where k = 'hours')) x)); reset role;
select pg_temp.assert((select count(*) from flow.operator_shifts where removed_at is null) = (select count(*) from before), 'undo takes back only the ones added');

-- 5. replacements are looked at again
insert into r select 'rw', flow.qc_open_rework(:'o2', null, 3, 'garment_damage', 'operator', 'redo', null, null, 't'); select j->>'rework_id' as rw from r where k = 'rw' \gset
insert into r values ('done', flow.qc_rework_update(:'rw', 'complete', '{"units_fixed": 1, "units_scrapped": 2}', 't')), ('sent', flow.qc_rework_update(:'rw', 'replacement', '{"status": "ordered"}', 't')), ('here', flow.qc_rework_update(:'rw', 'replacement', '{"status": "received"}', 't')), ('here2', flow.qc_rework_update(:'rw', 'replacement', '{"status": "received"}', 't'));
select pg_temp.assert((select array_agg(units_checked order by units_checked) = '{1,2}' from flow.qc_checks where order_id = :'o2' and gate = 'recheck' and status = 'pending'), 'one second look for the mended one and one for the two new ones, never twice');

-- 6. the checklist
set role authenticated; insert into r values ('agree', public.qc_checklist_agree()); select pg_temp.assert((select is_confirmed from public.ui_qc_standards), 'agreed in one go'); reset role;
select pg_temp.assert((select (j->>'ok')::bool from r where k = 'agree') and not exists (select 1 from flow.qc_criteria where is_active and is_placeholder), 'no examples left in use');
select flow.qc_criterion_save(jsonb_build_object('name', 'Loose threads trimmed CQ', 'required', false, 'active', true, 'gates', '[]'::jsonb), 't'); select pg_temp.assert((select not is_confirmed from public.ui_qc_standards), 'a change has to be agreed again');

select pg_temp.assert(not has_function_privilege('anon', 'public.dtf_same_design(uuid,uuid[])', 'execute') and not has_table_privilege('anon', 'public.ui_operator_cover', 'select'), 'nothing here is open to someone signed out');
select 'crew_quality_test OK' as result;
