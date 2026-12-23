-- 24 Dec 2026: Making and sending. The day's plan can be agreed (and jobs moved between machines) in one go, and what has been made can be counted while a job is running.
-- Nothing here sends anything, changes DecoNetwork, or turns in-house production on.

-- 1. The agreed plan for a day -------------------------------------------------------------------------------------------------------------------
create table flow.make_plans (day date primary key, set_by text not null, set_at timestamptz not null default now());
alter table flow.make_plans enable row level security;
create policy make_plans_read on flow.make_plans for select to authenticated using (flow.is_member());
grant select on flow.make_plans to authenticated;
create view public.ui_make_plans with (security_invoker = true) as select day, set_by, set_at from flow.make_plans;
revoke all on public.ui_make_plans from anon; grant select on public.ui_make_plans to authenticated, service_role;

-- How many heads a machine has decides how long a job takes on it, so the page needs it.
create view public.ui_make_machines with (security_invoker = true) as
  select m.id, m.code, m.name, m.method_code, m.heads, m.is_active, coalesce(v.status, 'operational') as status from flow.machines m left join flow.v_machine_status v on v.machine_id = m.id;
revoke all on public.ui_make_machines from anon; grant select on public.ui_make_machines to authenticated, service_role;

-- How long some orders take when they are run together on one machine. Embroidery: one load for each full set of heads, ten minutes a load, longer above 7,500 stitches. Anything else keeps its own estimate.
create function flow.make_minutes(p_steps uuid[], p_machine uuid) returns numeric language sql stable set search_path = flow, public as $$
  with s as (select js.*, (select sum(l.stitches_per_piece::numeric * l.qty_required) / nullif(sum(l.qty_required), 0) from flow.order_lines l where l.order_id = js.order_id and l.is_active and js.method_code = any (l.decoration_methods) and l.stitches_per_piece is not null) as st
             from flow.job_steps js where js.id = any (p_steps)),
       m as (select greatest(coalesce(heads, 1), 1) as heads from flow.machines where id = p_machine),
       r as (select coalesce((flow.setting('embroidery.run_model')->>'base_stitches')::numeric, 7500) as bs, coalesce((flow.setting('embroidery.run_model')->>'base_minutes')::numeric, 10) as bm)
  select case when bool_and(s.method_code = 'embroidery' and s.st is not null)
              then ceil(sum(s.units)::numeric / (select heads from m)) * greatest((select bm from r), (select bm from r) * max(s.st) / (select bs from r))
              else coalesce(sum(s.est_minutes), 0) end from s
$$;
revoke all on function flow.make_minutes(uuid[], uuid) from public, anon, authenticated;

-- Saves the plan as it is on the page: which jobs each machine does, and in what order. p_lanes = [{"machine": id, "jobs": [[step, step], [step]]}]; steps in the same inner list are run together.
create function public.make_plan_save(p_day date, p_lanes jsonb) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_actor text := flow.catalogue_actor(); lane jsonb; job jsonb; m flow.machines; v_steps uuid[]; v_all uuid[] := '{}'; v_start timestamptz; v_at timestamptz; v_min numeric; v_setup numeric; v_units int; js flow.job_steps; v_part numeric; v_moved int := 0; v_ref text;
begin
  if not flow.has_role('admin', 'manager', 'production') then return jsonb_build_object('ok', false, 'error', 'Only a manager, admin or production planner can set the plan.'); end if;
  if p_day is null or jsonb_typeof(p_lanes) is distinct from 'array' then return jsonb_build_object('ok', false, 'error', 'There is no plan to save.'); end if;
  select array_agg(x::uuid) into v_all from jsonb_array_elements(p_lanes) l, jsonb_array_elements(l->'jobs') j, jsonb_array_elements_text(j) x;
  if coalesce(array_length(v_all, 1), 0) = 0 then return jsonb_build_object('ok', false, 'error', 'There are no jobs in this plan.'); end if;
  if (select count(distinct x) from unnest(v_all) x) < array_length(v_all, 1) then return jsonb_build_object('ok', false, 'error', 'The same job is in the plan twice. Reload the page and try again.'); end if;
  perform 1 from flow.job_steps where id = any (v_all) order by id for update;
  if (select count(*) from flow.job_steps where id = any (v_all)) < array_length(v_all, 1) then return jsonb_build_object('ok', false, 'error', 'The plan has changed since you opened this page. Reload it and try again.'); end if;
  select greatest(min(planned_start), (p_day + time '00:00') at time zone 'Europe/London') into v_start from flow.job_steps where id = any (v_all);
  v_start := coalesce(v_start, (p_day + time '08:00') at time zone 'Europe/London');
  for lane in select * from jsonb_array_elements(p_lanes) loop
    if jsonb_array_length(coalesce(lane->'jobs', '[]'::jsonb)) = 0 then continue; end if;
    select * into m from flow.machines where id = (lane->>'machine')::uuid;
    if m.id is null then raise exception 'Machine not found.'; end if;
    v_at := v_start;
    for job in select * from jsonb_array_elements(lane->'jobs') loop
      select array_agg(x::uuid) into v_steps from jsonb_array_elements_text(job) x;
      v_min := flow.make_minutes(v_steps, m.id);
      select max(coalesce(setup_minutes, 0)), sum(units) into v_setup, v_units from flow.job_steps where id = any (v_steps);
      for js in select s.* from flow.job_steps s where s.id = any (v_steps) order by array_position(v_steps, s.id) loop
        select order_ref into v_ref from flow.orders where id = js.order_id;
        v_part := round(v_min * js.units / greatest(v_units, 1), 1);
        if js.status in ('in_progress', 'complete') then
          if coalesce(js.machine_id, m.id) <> m.id then raise exception '% has already been started, so it stays on its machine.', v_ref; end if;
        else
          if m.method_code <> js.method_code then raise exception '% does %, not %.', m.name, replace(m.method_code, '_', ' '), replace(js.method_code, '_', ' '); end if;
          if not m.is_active then raise exception '% is switched off.', m.name; end if;
          if js.machine_id is distinct from m.id then
            v_moved := v_moved + 1;
            perform flow.wh_audit(v_actor, 'job_machine_set', 'order', v_ref, jsonb_build_object('method', js.method_code, 'machine', js.machine_id), jsonb_build_object('machine', m.id, 'code', m.code), 'Moved on Making today');
          end if;
          update flow.job_steps set machine_id = m.id, est_minutes = v_part, planned_start = v_at, planned_end = v_at + make_interval(secs => ((v_part + v_setup) * 60)::double precision),
            assigned_machine_id = case when js.machine_id is distinct from m.id then m.id else assigned_machine_id end, assignment_reason = case when js.machine_id is distinct from m.id then 'Moved on Making today' else assignment_reason end,
            assigned_by = case when js.machine_id is distinct from m.id then v_actor else assigned_by end, assigned_at = case when js.machine_id is distinct from m.id then now() else assigned_at end where id = js.id;
        end if;
        v_at := v_at + make_interval(secs => ((v_part + v_setup) * 60)::double precision); v_setup := 0;
      end loop;
    end loop;
  end loop;
  insert into flow.make_plans (day, set_by, set_at) values (p_day, v_actor, now()) on conflict (day) do update set set_by = excluded.set_by, set_at = excluded.set_at;
  perform flow.wh_audit(v_actor, 'day_plan_set', 'day', p_day::text, null, jsonb_build_object('jobs', array_length(v_all, 1), 'moved', v_moved), null);
  return jsonb_build_object('ok', true, 'moved', v_moved);
exception when raise_exception then return jsonb_build_object('ok', false, 'error', sqlerrm);
end $$;
revoke all on function public.make_plan_save(date, jsonb) from public, anon; grant execute on function public.make_plan_save(date, jsonb) to authenticated;

-- 2. Counting what has been made ------------------------------------------------------------------------------------------------------------------
-- p_steps are the orders run together, in order; p_made is how many are made across all of them. Each order is finished as its last piece is made, and the next one starts by itself.
-- p_finish ends the job with fewer than planned, which needs a few words.
create function public.make_count(p_steps uuid[], p_made int, p_finish boolean default false, p_note text default null) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_actor text := flow.catalogue_actor(); js flow.job_steps; v_left int := p_made; v_take int; v_total int; v_op uuid; r jsonb; v_sum numeric; v_units int; v_done text[] := '{}'; v_ref text;
begin
  if not flow.has_role('admin', 'manager', 'production', 'warehouse') then return jsonb_build_object('ok', false, 'error', 'Your login can look but not count.'); end if;
  if coalesce(array_length(p_steps, 1), 0) = 0 then return jsonb_build_object('ok', false, 'error', 'Choose a job.'); end if;
  perform 1 from flow.job_steps where id = any (p_steps) order by id for update;
  select sum(units) into v_total from flow.job_steps where id = any (p_steps);
  select operator_id into v_op from flow.job_steps where id = any (p_steps) and status = 'in_progress';
  if not found then return jsonb_build_object('ok', false, 'error', 'Start the job first.'); end if;
  if p_made is null or p_made < 0 or p_made > v_total then return jsonb_build_object('ok', false, 'error', 'This job is for ' || v_total || '. Count between 0 and ' || v_total || '.'); end if;
  if p_finish and p_made < v_total and length(btrim(coalesce(p_note, ''))) < 5 then return jsonb_build_object('ok', false, 'needs_reason', true, 'error', 'You made fewer than planned. Say why (at least a few words).'); end if;
  for js in select s.* from flow.job_steps s where s.id = any (p_steps) order by array_position(p_steps, s.id) loop
    v_take := least(js.units, v_left); v_left := v_left - v_take;
    select order_ref into v_ref from flow.orders where id = js.order_id;
    if js.status = 'complete' then
      if v_take < least(coalesce(js.units_done, js.units), js.units) then raise exception '% is already finished, so the count cannot go below it.', v_ref; end if;
      continue;
    end if;
    if js.status <> 'in_progress' then
      if v_take = 0 and (p_finish or exists (select 1 from flow.job_steps where id = any (p_steps) and status = 'in_progress')) then continue; end if;
      r := flow.fl_start(js.id, v_op, v_actor); if not coalesce((r->>'ok')::boolean, false) then raise exception '%', r->>'error'; end if;
    end if;
    if v_take >= js.units or p_finish then
      r := flow.fl_stop(js.id, v_take, true, p_note, v_actor); if not coalesce((r->>'ok')::boolean, false) then raise exception '%', r->>'error'; end if;
      v_done := v_done || v_ref;
    else update flow.job_steps set units_done = v_take where id = js.id; end if;
  end loop;
  -- The clock only ran on one order at a time, so share the time out by how many each one had.
  if array_length(p_steps, 1) > 1 and not exists (select 1 from flow.job_steps where id = any (p_steps) and status <> 'complete') then
    select sum(coalesce(actual_minutes, 0)), sum(coalesce(units_done, 0)) into v_sum, v_units from flow.job_steps where id = any (p_steps);
    if v_units > 0 then update flow.job_steps set actual_minutes = round(v_sum * coalesce(units_done, 0) / v_units, 1) where id = any (p_steps); end if;
  end if;
  return jsonb_build_object('ok', true, 'made', p_made, 'total', v_total, 'finished', not exists (select 1 from flow.job_steps where id = any (p_steps) and status = 'in_progress'), 'orders', to_jsonb(v_done));
exception when raise_exception then return jsonb_build_object('ok', false, 'error', sqlerrm);
end $$;
revoke all on function public.make_count(uuid[], int, boolean, text) from public, anon; grant execute on function public.make_count(uuid[], int, boolean, text) to authenticated;

-- 3. One person can look after two embroidery machines ----------------------------------------------------------------------------------------------
-- The machines sew by themselves, and Gill runs both. Until now, starting the second one was refused. Everything else about starting a job is as it was.
create or replace function flow.fl_start(p_step uuid, p_operator uuid, p_actor text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'flow', 'public'
AS $function$
declare js flow.job_steps; o flow.orders; op flow.operators; v_machine uuid; v_level int; v_busy text;
begin
  select * into js from flow.job_steps where id = p_step; if js.id is null then return jsonb_build_object('ok', false, 'error', 'Job not found.'); end if;
  select * into o from flow.orders where id = js.order_id; select * into op from flow.operators where id = p_operator;
  if op.id is null or not op.is_active then return jsonb_build_object('ok', false, 'error', 'Choose a worker.'); end if;
  if js.status = 'in_progress' then return jsonb_build_object('ok', false, 'error', 'That job is already running.'); end if;
  if js.status not in ('pending', 'ready') then return jsonb_build_object('ok', false, 'error', 'That job cannot be started: it is ' || js.status || '.'); end if;
  if o.order_status = 'on_hold' then return jsonb_build_object('ok', false, 'error', o.order_ref || ' is on hold.'); end if;
  if js.blocked_reason is not null then return jsonb_build_object('ok', false, 'error', 'That job is blocked: ' || js.blocked_reason); end if;
  select level into v_level from flow.operator_skills where operator_id = p_operator and kind = 'method' and ref = js.method_code and removed_at is null;
  if v_level = 0 then return jsonb_build_object('ok', false, 'error', op.name || ' is not allowed to run ' || replace(js.method_code, '_', ' ') || '.'); end if;
  v_machine := coalesce(js.assigned_machine_id, js.machine_id);
  if v_machine is null then return jsonb_build_object('ok', false, 'error', 'This job has no machine yet. Re-plan production or choose one.'); end if;
  select o2.order_ref into v_busy from flow.job_steps j2 join flow.orders o2 on o2.id = j2.order_id where j2.status = 'in_progress' and j2.operator_id = p_operator
    and not (js.method_code = 'embroidery' and j2.method_code = 'embroidery' and coalesce(j2.assigned_machine_id, j2.machine_id) is distinct from v_machine) limit 1;   -- one person can mind two embroidery machines
  if v_busy is not null then return jsonb_build_object('ok', false, 'error', op.name || ' is already running ' || v_busy || '. Stop that job first.'); end if;
  select o2.order_ref into v_busy from flow.job_steps j2 join flow.orders o2 on o2.id = j2.order_id where j2.status = 'in_progress' and coalesce(j2.assigned_machine_id, j2.machine_id) = v_machine limit 1;
  if v_busy is not null then return jsonb_build_object('ok', false, 'error', 'That machine is already running ' || v_busy || '.'); end if;
  update flow.job_steps set status = 'in_progress', started_at = coalesce(started_at, now()), operator_id = p_operator, machine_id = v_machine where id = p_step;
  insert into flow.job_time_log (step_id, operator_id, machine_id, event, actor) values (p_step, p_operator, v_machine, 'start', p_actor);
  perform flow.wh_audit(p_actor, 'job_started', 'order', o.order_ref, null, jsonb_build_object('method', js.method_code, 'operator', op.name), null);
  return jsonb_build_object('ok', true, 'order_ref', o.order_ref);
end $function$;
