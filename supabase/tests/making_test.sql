-- The day's plan can be agreed with jobs moved between machines, and pieces are counted across orders that are made together.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000d8001', 'production'), ('00000000-0000-0000-0000-0000000d8002', 'viewer'), ('00000000-0000-0000-0000-0000000d8003', 'warehouse') on conflict do nothing;
select id as happy from flow.machines where code = 'HAPPY-6' \gset
select id as toyota from flow.machines where code = 'TOYOTA-1' \gset
select id as black from flow.machines where code = 'PRESS-BLACK' \gset
select id as gill from flow.operators where name = 'Gill Pick' \gset
update flow.machines set is_active = true where id in (:'happy', :'toyota', :'black'); update flow.machines set heads = 6 where id = :'happy';
update flow.job_steps set status = 'complete' where status = 'in_progress';
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, total_units, created_at, decoration_methods, is_active)
  select x, '#' || x, 'Making Co', now() + interval '9 days', 'ready_for_production', true, 1, u, now(), '{embroidery}', true from (values ('MK1', 21), ('MK2', 1), ('MK3', 3)) v(x, u);
insert into flow.order_lines (order_id, deco_workflow_item_id, sku, product_name, qty_required, decoration_methods, stitches_per_piece) select id, 'W-' || deco_order_id, 'MK-TEE', 'Tee', total_units, '{embroidery}', case deco_order_id when 'MK3' then 2586 else 8425 end from flow.orders where deco_order_id in ('MK1', 'MK2', 'MK3');
insert into flow.job_steps (order_id, method_code, step_no, status, machine_id, units, est_minutes, setup_minutes, planned_start, planned_end)
  select id, 'embroidery', 1, 'ready', :'happy', total_units, 60, 0, (current_date + 1 + time '09:00') at time zone 'Europe/London', (current_date + 1 + time '10:00') at time zone 'Europe/London' from flow.orders where deco_order_id in ('MK1', 'MK2', 'MK3');
select js.id as s1 from flow.job_steps js join flow.orders o on o.id = js.order_id where o.deco_order_id = 'MK1' \gset
select js.id as s2 from flow.job_steps js join flow.orders o on o.id = js.order_id where o.deco_order_id = 'MK2' \gset
select js.id as s3 from flow.job_steps js join flow.orders o on o.id = js.order_id where o.deco_order_id = 'MK3' \gset
create temp table r (k text primary key, j jsonb); grant all on r to authenticated;

-- 1. how long a job takes
select pg_temp.assert(round(flow.make_minutes(array[:'s1', :'s2']::uuid[], :'happy'), 1) = 44.9, 'twenty two together on six heads is four loads: ' || flow.make_minutes(array[:'s1', :'s2']::uuid[], :'happy'));
select pg_temp.assert(flow.make_minutes(array[:'s3']::uuid[], :'happy') = 10 and flow.make_minutes(array[:'s3']::uuid[], :'toyota') = 30, 'a small logo still takes ten minutes a load');

-- 2. setting the plan
select jsonb_build_array(jsonb_build_object('machine', :'happy', 'jobs', jsonb_build_array(jsonb_build_array(:'s1', :'s2'))), jsonb_build_object('machine', :'toyota', 'jobs', jsonb_build_array(jsonb_build_array(:'s3')))) as lanes \gset
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000d8002', false); set role authenticated;
insert into r select 'viewer', public.make_plan_save(current_date + 1, :'lanes'::jsonb); insert into r select 'viewer2', public.make_count(array[:'s1']::uuid[], 1); reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000d8003', false); set role authenticated; insert into r select 'warehouse', public.make_plan_save(current_date + 1, :'lanes'::jsonb); reset role;
select pg_temp.assert((select count(*) = 3 from r where not (j->>'ok')::boolean) and (select count(*) = 0 from flow.make_plans), 'only planners set the plan, and someone who can only look cannot count');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000d8001', false); set role authenticated;
insert into r select 'wrong', public.make_plan_save(current_date + 1, jsonb_build_array(jsonb_build_object('machine', :'toyota', 'jobs', jsonb_build_array(jsonb_build_array(:'s3'))), jsonb_build_object('machine', :'black', 'jobs', jsonb_build_array(jsonb_build_array(:'s1')))));
insert into r select 'twice', public.make_plan_save(current_date + 1, jsonb_build_array(jsonb_build_object('machine', :'toyota', 'jobs', jsonb_build_array(jsonb_build_array(:'s3', :'s3')))));
reset role;
select pg_temp.assert((select count(*) = 2 from r where k in ('wrong', 'twice') and not (j->>'ok')::boolean) and (select machine_id = :'happy' from flow.job_steps where id = :'s3'), 'a refused plan changes nothing at all: ' || (select j->>'error' from r where k = 'wrong'));
set role authenticated; insert into r select 'save', public.make_plan_save(current_date + 1, :'lanes'::jsonb); select pg_temp.assert((select count(*) = 1 from public.ui_make_plans where day = current_date + 1) and (select heads = 6 from public.ui_make_machines where code = 'HAPPY-6'), 'the team can see it is set'); reset role;
select pg_temp.assert((select (j->>'ok')::boolean and (j->>'moved')::int = 1 from r where k = 'save') and (select machine_id = :'toyota' and assigned_machine_id = :'toyota' and assignment_reason is not null and est_minutes = 30 from flow.job_steps where id = :'s3'), 'the moved job stays on its new machine when production is planned again: ' || (select j::text from r where k = 'save'));
select pg_temp.assert((select b.planned_start = a.planned_end and b.planned_end - a.planned_start between interval '44 minutes' and interval '46 minutes' from flow.job_steps a, flow.job_steps b where a.id = :'s1' and b.id = :'s2'), 'orders made together follow straight on');

-- 3. counting
set role authenticated; insert into r select 'early', public.make_count(array[:'s1', :'s2']::uuid[], 6); reset role;
select pg_temp.assert((select not (j->>'ok')::boolean from r where k = 'early'), 'a job is started before it is counted');
insert into r select 'start', flow.fl_start(:'s1', :'gill', 't'); insert into r select 'two', flow.fl_start(:'s3', :'gill', 't'); insert into r select 'same', flow.fl_start(:'s2', :'gill', 't');
select pg_temp.assert((select (j->>'ok')::boolean from r where k = 'two') and not (select (j->>'ok')::boolean from r where k = 'same'), 'one person can mind both embroidery machines, but a machine still does one job at a time'); update flow.job_time_log set at = now() - interval '44 minutes' where step_id = :'s1';
set role authenticated; insert into r select 'c6', public.make_count(array[:'s1', :'s2']::uuid[], 6); insert into r select 'c99', public.make_count(array[:'s1', :'s2']::uuid[], 99); insert into r select 'short', public.make_count(array[:'s1', :'s2']::uuid[], 6, true); reset role;
select pg_temp.assert((select units_done = 6 and status = 'in_progress' from flow.job_steps where id = :'s1') and (select count(*) = 2 from r where k in ('c99', 'short') and not (j->>'ok')::boolean), 'six made and still running; too many, or stopping short with no reason, is refused');
set role authenticated; insert into r select 'c21', public.make_count(array[:'s1', :'s2']::uuid[], 21); reset role;
select pg_temp.assert((select status = 'complete' from flow.job_steps where id = :'s1') and (select status = 'in_progress' and operator_id = :'gill' from flow.job_steps where id = :'s2'), 'the first order is finished and the next one starts by itself: ' || (select j::text from r where k = 'c21'));
set role authenticated; insert into r select 'back', public.make_count(array[:'s1', :'s2']::uuid[], 12); insert into r select 'c22', public.make_count(array[:'s1', :'s2']::uuid[], 22); reset role;
select pg_temp.assert((select not (j->>'ok')::boolean from r where k = 'back') and (select (j->>'finished')::boolean from r where k = 'c22') and (select count(*) = 2 from flow.job_steps where id in (:'s1', :'s2') and status = 'complete'), 'both are finished');
select pg_temp.assert((select a.actual_minutes between 41 and 43 and b.actual_minutes between 1.9 and 2.1 from flow.job_steps a, flow.job_steps b where a.id = :'s1' and b.id = :'s2'), 'the time is shared by how many each order had: ' || (select string_agg(actual_minutes::text, ', ') from flow.job_steps where id in (:'s1', :'s2')));
set role authenticated; insert into r select 'less', public.make_count(array[:'s3']::uuid[], 2, true, 'One was faulty'); reset role;
select pg_temp.assert((select status = 'complete' and units_done = 2 from flow.job_steps where id = :'s3'), 'a job can end short with a reason');

-- 4. nobody outside the team
set role anon; select pg_temp.assert(not has_function_privilege('anon', 'public.make_count(uuid[],int,boolean,text)', 'execute') and not has_function_privilege('anon', 'public.make_plan_save(date,jsonb)', 'execute') and not has_table_privilege('anon', 'public.ui_make_plans', 'select'), 'nobody who is signed out can use any of it'); reset role;
delete from flow.job_steps where id in (:'s1', :'s2', :'s3'); delete from flow.order_lines where sku = 'MK-TEE'; delete from flow.orders where deco_order_id in ('MK1', 'MK2', 'MK3'); delete from flow.make_plans;
select 'making tests passed' as result;
