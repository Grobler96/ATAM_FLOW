-- 24 Dec 2026: 3PD DTF prints, Crew and Quality. A decorator's prints can be marked as ordered, one design can be used for the rest of an order, somebody can cover a kind of work for a day,
-- hours can be set for everyone at once, new garments that replace spoiled ones are looked at again, and the quality checklist can be agreed in one go.
-- Nothing here sends anything, changes DecoNetwork, or turns in-house production on.

-- 1. The decorator has ordered the prints ---------------------------------------------------------------------------------------------------------
alter table flow.dtf_items add column if not exists ordered_at timestamptz, add column if not exists ordered_by text;
create or replace view public.ui_dtf_third_party with (security_invoker = true) as
  select i.id, i.order_id, o.order_ref, o.customer_name, o.due_date, i.deco_line_id, ln.product_name, i.area, i.qty, i.status,
         d.producer_id, p.name as producer_name,
         a.id as artwork_id, a.thumbnail_url, a.file_format, a.storage_status, a.content_hash, i.status_by, i.status_at, i.updated_at,
         a.width_mm, a.height_mm, a.storage_path, i.ordered_at, i.ordered_by
  from flow.dtf_items i
  join flow.orders o on o.id = i.order_id
  cross join lateral (select coalesce(o.producer_id, nullif(flow.setting('third_party.default_producer')->>'producer_id', '')::uuid) as producer_id) d
  left join flow.producers p on p.id = d.producer_id
  left join lateral (select l.product_name from flow.order_lines l where l.order_id = i.order_id and l.deco_line_id = i.deco_line_id order by l.id limit 1) ln on true
  left join lateral (select x.* from flow.artwork_files x where x.order_id = i.order_id and coalesce(x.deco_line_id, '') = i.deco_line_id and x.area = regexp_replace(i.area, ' \(\d+\)$', '')
                       and lower(coalesce(x.process, '')) = 'dtf' and x.is_current order by x.version desc limit 1) a on true
  where i.is_current and o.is_active and i.batch_id is null and flow.order_scope(o) = 'third_party' and flow.is_member();

create function public.dtf_third_party_ordered(p_item_ids uuid[], p_on boolean) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_ids uuid[]; v_who text := flow.catalogue_actor();
begin
  if not flow.has_role('admin', 'manager', 'production') then return jsonb_build_object('ok', false, 'error', 'Your role cannot change a decorator''s prints.'); end if;
  if p_item_ids is null or cardinality(p_item_ids) = 0 or cardinality(p_item_ids) > 500 then return jsonb_build_object('ok', false, 'error', 'Choose between 1 and 500 prints.'); end if;
  with c as (
    update flow.dtf_items i set ordered_at = case when p_on then now() end, ordered_by = case when p_on then v_who end, updated_at = now()
    from flow.orders o where i.id = any (p_item_ids) and o.id = i.order_id and i.is_current and o.is_active and i.batch_id is null and flow.order_scope(o) = 'third_party'
      and i.status = 'required' and (i.ordered_at is null) = coalesce(p_on, true) returning i.id)
  select array_agg(id) into v_ids from c;
  if v_ids is null then return jsonb_build_object('ok', false, 'error', 'Nothing was changed. These prints may already have moved on.'); end if;
  perform flow.wh_audit(v_who, case when p_on then 'staff_dtf_ordered' else 'staff_dtf_ordered_undo' end, 'dtf_items', v_ids[1]::text, null, jsonb_build_object('count', cardinality(v_ids), 'ids', v_ids), null);
  return jsonb_build_object('ok', true, 'changed', cardinality(v_ids));
end $$;

-- 2. The rest of the order uses the same design ---------------------------------------------------------------------------------------------------
-- Points each print that has no file at the file already held for another print on the same order. A print that has its own file is left alone.
create function public.dtf_same_design(p_artwork uuid, p_item_ids uuid[]) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare a flow.artwork_files; i record; cur flow.artwork_files; v_id uuid; v_ids uuid[] := '{}'; v_who text := flow.catalogue_actor();
begin
  if not flow.has_role('admin', 'manager', 'production') then return jsonb_build_object('ok', false, 'error', 'Your role cannot choose print files.'); end if;
  if p_item_ids is null or cardinality(p_item_ids) = 0 or cardinality(p_item_ids) > 500 then return jsonb_build_object('ok', false, 'error', 'Choose between 1 and 500 prints.'); end if;
  select * into a from flow.artwork_files where id = p_artwork and is_current;
  if a.id is null or a.storage_path is null or a.storage_status not in ('stored', 'manual') or lower(coalesce(a.process, '')) <> 'dtf' then return jsonb_build_object('ok', false, 'error', 'Flow does not hold that print file.'); end if;
  for i in select distinct x.deco_line_id, regexp_replace(x.area, ' \(\d+\)$', '') as area from flow.dtf_items x where x.id = any (p_item_ids) and x.order_id = a.order_id and x.is_current and x.batch_id is null loop
    select * into cur from flow.artwork_files where order_id = a.order_id and coalesce(deco_line_id, '') = coalesce(i.deco_line_id, '') and area = i.area and is_current for update;
    continue when cur.storage_path is not null;
    if cur.id is not null then update flow.artwork_files set is_current = false, superseded_at = now() where id = cur.id; end if;
    insert into flow.artwork_files (order_id, deco_line_id, area, process, file_format, width_mm, height_mm, crop, placement, transfer, thumbnail_url, proof_url, approval_status, version, signature, source, storage_status, storage_path,
        content_hash, readable, stored_at, supersedes, note, created_by)
    values (a.order_id, i.deco_line_id, i.area, a.process, a.file_format, a.width_mm, a.height_mm, a.crop, a.placement, a.transfer, a.thumbnail_url, a.proof_url, a.approval_status, coalesce(cur.version, 0) + 1,
        md5(coalesce(a.content_hash, '') || '|' || a.storage_path), 'manual', a.storage_status, a.storage_path, a.content_hash, a.readable, now(), cur.id, 'Same design as another item on this order', v_who) returning id into v_id;
    v_ids := v_ids || v_id;
  end loop;
  if cardinality(v_ids) = 0 then return jsonb_build_object('ok', false, 'error', 'Nothing was changed. Those prints already have a file, or are on another order.'); end if;
  perform flow.wh_audit(v_who, 'artwork_same_design', 'artwork', a.id::text, null, jsonb_build_object('copies', v_ids), null);
  return jsonb_build_object('ok', true, 'changed', cardinality(v_ids), 'ids', v_ids);
end $$;
create function public.dtf_same_design_undo(p_ids uuid[]) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_old uuid[]; v_n int;
begin
  if not flow.has_role('admin', 'manager', 'production') then return jsonb_build_object('ok', false, 'error', 'Your role cannot choose print files.'); end if;
  with u as (update flow.artwork_files set is_current = false, superseded_at = now() where id = any (p_ids) and is_current and source = 'manual' and note = 'Same design as another item on this order' returning supersedes)
  select count(*), array_agg(supersedes) filter (where supersedes is not null) into v_n, v_old from u;
  if v_n = 0 then return jsonb_build_object('ok', false, 'error', 'There is nothing left to undo.'); end if;
  update flow.artwork_files set is_current = true, superseded_at = null where id = any (v_old);
  perform flow.wh_audit(flow.catalogue_actor(), 'artwork_same_design_undo', 'artwork', p_ids[1]::text, null, jsonb_build_object('copies', p_ids), null);
  return jsonb_build_object('ok', true, 'changed', v_n);
end $$;

-- 3. Covering a kind of work for one day ----------------------------------------------------------------------------------------------------------
create table flow.operator_cover (id uuid primary key default gen_random_uuid(), operator_id uuid not null references flow.operators(id), method_code text not null references flow.production_methods(code), day date not null,
  set_by text not null, set_at timestamptz not null default now(), removed_at timestamptz);
create unique index operator_cover_uq on flow.operator_cover (operator_id, method_code, day) where removed_at is null;
alter table flow.operator_cover enable row level security;
create policy operator_cover_read on flow.operator_cover for select to authenticated using (flow.is_member());
grant select on flow.operator_cover to authenticated;
create view public.ui_operator_cover with (security_invoker = true) as select id, operator_id, method_code, day from flow.operator_cover where removed_at is null;
revoke all on public.ui_operator_cover from anon; grant select on public.ui_operator_cover to authenticated, service_role;

create function public.crew_cover_set(p_operator uuid, p_method text, p_day date, p_on boolean) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare op flow.operators; v_who text := flow.catalogue_actor();
begin
  if not flow.has_role('admin', 'manager', 'production') then return jsonb_build_object('ok', false, 'error', 'Your role cannot choose who covers.'); end if;
  select * into op from flow.operators where id = p_operator and is_active; if op.id is null then return jsonb_build_object('ok', false, 'error', 'That person is not an active worker.'); end if;
  if p_day is null or not exists (select 1 from flow.production_methods where code = p_method) then return jsonb_build_object('ok', false, 'error', 'Choose the kind of work and the day.'); end if;
  if p_on then
    if exists (select 1 from flow.operator_skills where operator_id = p_operator and kind = 'method' and ref = p_method and level = 0 and removed_at is null) then return jsonb_build_object('ok', false, 'error', op.name || ' is not allowed to do that work. Change it on Skills and hours first.'); end if;
    insert into flow.operator_cover (operator_id, method_code, day, set_by) values (p_operator, p_method, p_day, v_who) on conflict (operator_id, method_code, day) where removed_at is null do nothing;
  else update flow.operator_cover set removed_at = now() where operator_id = p_operator and method_code = p_method and day = p_day and removed_at is null; end if;
  perform flow.wh_audit(v_who, case when p_on then 'worker_cover' else 'worker_cover_undo' end, 'worker', op.name, null, jsonb_build_object('method', p_method, 'day', p_day), null);
  return jsonb_build_object('ok', true);
end $$;

-- The suggestion treats cover as being able to do the work that day. Everything else is as it was.
create or replace function flow.rec_score(p_step uuid, p_op uuid, p_extra_load numeric default 0) returns jsonb
language plpgsql stable security definer set search_path = flow, public as $$
declare js flow.job_steps; o flow.orders; op flow.operators; v_day date; v_machine uuid; v_mname text; v_method text; v_level int; v_mlevel int; v_has_skills boolean;
  v_cap numeric; v_load numeric; v_need numeric; v_free numeric; v_hist record; v_cust int := 0; v_manual int; v_same_order int; v_n_act int; v_ratio numeric;
  v_q record; v_team numeric; v_score numeric := 0; v_reasons text[] := '{}'; v_warn text[] := '{}'; v_elig boolean := true; v_urgent boolean; v_pts numeric; v_abs record;
begin
  select * into js from flow.job_steps where id = p_step; select * into o from flow.orders where id = js.order_id; select * into op from flow.operators where id = p_op;
  v_method := js.method_code; v_machine := coalesce(js.assigned_machine_id, js.machine_id); select name into v_mname from flow.machines where id = v_machine;
  v_day := coalesce((js.planned_start at time zone 'Europe/London')::date, current_date);
  v_urgent := coalesce(js.is_late, false) or (o.due_date is not null and o.due_date < now() + interval '3 days');
  if op.id is null or not op.is_active then return jsonb_build_object('operator_id', p_op, 'name', op.name, 'eligible', false, 'score', 0, 'reasons', '[]'::jsonb, 'warnings', jsonb_build_array('Not an active worker.')); end if;
  select * into v_abs from flow.operator_absence where operator_id = p_op and removed_at is null and v_day between from_date and to_date limit 1;
  if v_abs.id is not null then v_elig := false; v_warn := v_warn || ('Away on ' || to_char(v_day, 'DD Mon') || coalesce(' (' || v_abs.reason || ')', '') || '.'); end if;
  v_cap := flow.op_day_capacity(p_op, v_day);
  if v_cap <= 0 then v_elig := false; v_warn := v_warn || ('Not on shift on ' || to_char(v_day, 'Dy DD Mon') || '.'); end if;
  select exists (select 1 from flow.operator_skills where operator_id = p_op and removed_at is null) into v_has_skills;
  select level into v_level from flow.operator_skills where operator_id = p_op and kind = 'method' and ref = v_method and removed_at is null;
  if v_level is null and exists (select 1 from flow.operator_cover where operator_id = p_op and method_code = v_method and day = v_day and removed_at is null) then v_score := v_score + 5; v_reasons := v_reasons || ('Covering ' || replace(v_method, '_', ' ') || ' for the day.');
  elsif v_has_skills and v_level is null then v_elig := false; v_warn := v_warn || ('Not set up to run ' || replace(v_method, '_', ' ') || '.');
  elsif v_level = 0 then v_elig := false; v_warn := v_warn || ('Not allowed to run ' || replace(v_method, '_', ' ') || '.');
  elsif v_level is not null then v_pts := v_level * 10 * case when v_urgent then 1.25 else 1 end; v_score := v_score + v_pts; v_reasons := v_reasons || (case v_level when 3 then 'Expert' when 2 then 'Competent' else 'Still learning' end || ' at ' || replace(v_method, '_', ' ') || '.');
  else v_warn := v_warn || 'No skills recorded for this worker yet: set them on the Crew page.'::text; end if;
  if v_machine is not null then
    select level into v_mlevel from flow.operator_skills where operator_id = p_op and kind = 'machine' and ref = v_machine::text and removed_at is null;
    if v_mlevel = 0 then v_elig := false; v_warn := v_warn || ('Not cleared for ' || coalesce(v_mname, 'that machine') || '.');
    elsif v_mlevel is not null then v_score := v_score + v_mlevel * 3; v_reasons := v_reasons || ('Knows ' || coalesce(v_mname, 'the machine') || ' (' || case v_mlevel when 3 then 'expert' when 2 then 'competent' else 'learning' end || ').'); end if;
  end if;
  select * into v_hist from flow.v_operator_history where operator_id = p_op and method_code = v_method;
  if v_hist.operator_id is not null then
    v_pts := least(15, round((4 * ln(1 + v_hist.records / 10.0))::numeric, 1)); v_score := v_score + v_pts; v_reasons := v_reasons || format('%s past %s records (%s units over %s days).', v_hist.records, replace(v_method, '_', ' '), v_hist.units, v_hist.days);
    if v_hist.last_done >= current_date - 30 then v_score := v_score + 5; v_reasons := v_reasons || 'Did this kind of work in the last 30 days.'::text; end if;
  end if;
  select coalesce(sum(records), 0) into v_cust from flow.v_operator_customer_history where operator_id = p_op and method_code = v_method and customer_key = lower(btrim(coalesce(o.customer_name, '')));
  if v_cust > 0 then v_pts := least(10, round((3 * ln(1 + v_cust))::numeric, 1)); v_score := v_score + v_pts; v_reasons := v_reasons || format('Has done %s earlier job(s) for %s.', v_cust, o.customer_name); end if;
  select count(*), coalesce(sum(js2.actual_minutes), 0) / nullif(sum(js2.est_minutes + coalesce(js2.setup_minutes, 0)), 0) into v_n_act, v_ratio
    from flow.job_steps js2 where js2.operator_id = p_op and js2.method_code = v_method and js2.status = 'complete' and js2.actual_minutes is not null and js2.est_minutes > 0;
  if v_n_act >= 3 and v_ratio is not null then v_pts := greatest(-10, least(15, round((1.2 - v_ratio) * 30, 1))) * case when v_urgent and v_ratio < 1 then 1.25 else 1 end; v_score := v_score + v_pts;
    v_reasons := v_reasons || format('%s their recent jobs (%s of the estimated time).', case when v_ratio <= 1 then 'Quicker than the estimate on' else 'Slower than the estimate on' end, to_char(round(v_ratio * 100), 'FM999') || '%'); end if;
  select * into v_q from flow.v_operator_quality where operator_id = p_op and method_code = v_method;
  if v_q.operator_id is not null and v_q.checks >= 3 and v_q.units_checked >= 20 then
    select round(sum(units_failed)::numeric / nullif(sum(units_checked), 0) * 100, 1) into v_team from flow.v_operator_quality where method_code = v_method;
    v_pts := greatest(-10, least(10, round((coalesce(v_team, v_q.fail_pct) - v_q.fail_pct) * 1.5, 1))); v_score := v_score + v_pts;
    if v_q.fail_pct <= coalesce(v_team, v_q.fail_pct) then v_reasons := v_reasons || format('Few quality problems: %s%% of checked units failed (team average %s%%).', v_q.fail_pct, coalesce(v_team, v_q.fail_pct));
    else v_warn := v_warn || format('More quality problems than the team on this process: %s%% of checked units failed against %s%%.', v_q.fail_pct, v_team); end if;
  end if;
  select coalesce(sum(coalesce(est_minutes, 0) + coalesce(setup_minutes, 0)), 0) into v_load from flow.job_steps where operator_id = p_op and id <> p_step and status in ('pending', 'ready', 'in_progress') and (planned_start at time zone 'Europe/London')::date = v_day;
  v_load := v_load + coalesce(p_extra_load, 0); v_need := coalesce(js.est_minutes, 0) + coalesce(js.setup_minutes, 0); v_free := v_cap - v_load;
  if v_cap > 0 then
    v_pts := greatest(-25, least(20, round(20 * (v_free - v_need) / v_cap, 1))); v_score := v_score + v_pts;
    if v_free < v_need then v_warn := v_warn || format('Already booked for %s of %s minutes that day; this job needs %s.', round(v_load), round(v_cap), round(v_need));
    else v_reasons := v_reasons || format('Free: %s of %s minutes still open on %s.', round(v_free), round(v_cap), to_char(v_day, 'Dy DD Mon')); end if;
  end if;
  select count(*) into v_same_order from flow.job_steps where order_id = js.order_id and operator_id = p_op and id <> p_step;
  if v_same_order > 0 then v_score := v_score + 5; v_reasons := v_reasons || 'Already working on another step of this order.'::text; end if;
  select count(*) into v_manual from flow.assignment_log where operator_id = p_op and method_code = v_method and source in ('manual', 'override') and at > now() - interval '90 days';
  if v_manual > 0 then v_score := v_score + least(8, v_manual); v_reasons := v_reasons || format('You picked them for %s similar job(s) recently.', v_manual); end if;
  return jsonb_build_object('operator_id', p_op, 'name', op.name, 'eligible', v_elig, 'score', round(v_score, 1), 'reasons', to_jsonb(v_reasons), 'warnings', to_jsonb(v_warn), 'free_minutes', round(coalesce(v_free, 0)));
end $$;

-- 4. Hours for everyone who has none --------------------------------------------------------------------------------------------------------------
-- p_undo takes back the hours one earlier call added.
create function public.crew_hours_standard(p_undo uuid[] default null) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_ids uuid[]; v_who text := flow.catalogue_actor();
begin
  if not flow.has_role('admin', 'manager') then return jsonb_build_object('ok', false, 'error', 'Only a manager or admin can change hours.'); end if;
  if p_undo is not null then
    with u as (update flow.operator_shifts set removed_at = now() where id = any (p_undo) and removed_at is null returning id) select array_agg(id) into v_ids from u;
  else
    with n as (insert into flow.operator_shifts (operator_id, weekday, start_time, end_time)
      select op.id, d, '08:30', '16:30' from flow.operators op cross join generate_series(1, 5) d where op.is_active and not exists (select 1 from flow.operator_shifts s where s.operator_id = op.id and s.removed_at is null) returning id)
    select array_agg(id) into v_ids from n;
  end if;
  if v_ids is null then return jsonb_build_object('ok', false, 'error', 'Nothing was changed. Everyone already has hours.'); end if;
  perform flow.wh_audit(v_who, case when p_undo is null then 'worker_hours_standard' else 'worker_hours_undo' end, 'worker', 'everyone', null, jsonb_build_object('shifts', v_ids), null);
  return jsonb_build_object('ok', true, 'ids', v_ids);
end $$;

-- 5. New garments that replace spoiled ones are looked at again -----------------------------------------------------------------------------------
create or replace function flow.qc_rework_update(p_id uuid, p_action text, p_payload jsonb, p_actor text) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare r flow.rework_jobs; o flow.orders; v_fixed int; v_scrap int; v_note text := nullif(btrim(coalesce(p_payload->>'note', '')), ''); v_recheck uuid; v_ref text; v_status text;
begin
  select * into r from flow.rework_jobs where id = p_id;
  if r.id is null then return jsonb_build_object('ok', false, 'error', 'Rework job not found.'); end if;
  select * into o from flow.orders where id = r.order_id;
  case p_action
  when 'start' then
    if r.status <> 'open' then return jsonb_build_object('ok', false, 'error', r.rework_ref || ' is ' || r.status || ', not waiting to start.'); end if;
    update flow.rework_jobs set status = 'in_progress', started_at = now(), assigned_to = coalesce(nullif(btrim(coalesce(p_payload->>'assigned_to', '')), ''), assigned_to, p_actor) where id = p_id;
  when 'assign' then
    if r.status not in ('open', 'in_progress') then return jsonb_build_object('ok', false, 'error', 'That job has finished.'); end if;
    if length(btrim(coalesce(p_payload->>'assigned_to', ''))) < 2 then return jsonb_build_object('ok', false, 'error', 'Say who it is assigned to.'); end if;
    update flow.rework_jobs set assigned_to = btrim(p_payload->>'assigned_to') where id = p_id;
  when 'complete' then
    if r.status not in ('open', 'in_progress') then return jsonb_build_object('ok', false, 'error', r.rework_ref || ' has already finished.'); end if;
    v_fixed := coalesce((p_payload->>'units_fixed')::int, 0); v_scrap := coalesce((p_payload->>'units_scrapped')::int, 0);
    if v_fixed < 0 or v_scrap < 0 or v_fixed + v_scrap <> r.units then return jsonb_build_object('ok', false, 'error', format('Fixed (%s) plus scrapped (%s) must add up to the %s unit(s) in this job.', v_fixed, v_scrap, r.units)); end if;
    if v_scrap > 0 and coalesce((p_payload->>'no_replacement')::boolean, false) and v_note is null then return jsonb_build_object('ok', false, 'error', 'If no replacement is needed for the scrapped units, say why.'); end if;
    update flow.rework_jobs set status = 'complete', units_fixed = v_fixed, units_scrapped = v_scrap, completed_by = p_actor, completed_at = now(), started_at = coalesce(started_at, now()),
      replacement_status = case when v_scrap > 0 and not coalesce((p_payload->>'no_replacement')::boolean, false) then 'needed' else replacement_status end,
      notes = coalesce(v_note, notes) where id = p_id;
    if v_fixed > 0 then
      v_ref := 'QC-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('flow.qc_seq')::text, 5, '0');
      insert into flow.qc_checks (check_ref, order_id, order_line_id, movement_id, producer_id, gate, status, units_checked, due_by, created_by, notes)
      values (v_ref, r.order_id, r.order_line_id, r.movement_id, r.producer_id, 'recheck', 'pending', v_fixed, now() + make_interval(hours => coalesce((flow.setting('qc.options')->>'pending_hours')::int, 24)), p_actor, 'Re-check after ' || r.rework_ref) returning id into v_recheck;
    end if;
  when 'cancel' then
    if r.status not in ('open', 'in_progress') then return jsonb_build_object('ok', false, 'error', 'That job has already finished.'); end if;
    if length(btrim(coalesce(p_payload->>'reason', ''))) < 3 then return jsonb_build_object('ok', false, 'needs_reason', true, 'error', 'Say why this rework is being cancelled.'); end if;
    update flow.rework_jobs set status = 'cancelled', cancel_reason = btrim(p_payload->>'reason'), completed_by = p_actor, completed_at = now() where id = p_id;
  when 'replacement' then
    v_status := p_payload->>'status';
    if v_status not in ('not_needed', 'ordered', 'received') then return jsonb_build_object('ok', false, 'error', 'Replacement status must be not_needed, ordered or received.'); end if;
    if r.replacement_status = 'not_needed' and r.status <> 'complete' then return jsonb_build_object('ok', false, 'error', 'No replacement has been called for on this job.'); end if;
    if v_status = 'not_needed' and v_note is null then return jsonb_build_object('ok', false, 'error', 'If no replacement is needed, say why.'); end if;
    update flow.rework_jobs set replacement_status = v_status, replacement_note = coalesce(v_note, replacement_note) where id = p_id;
    -- The new garments still have to be looked at. An open job makes its own second check when it is finished, so this is only for a finished one.
    if v_status = 'received' and r.replacement_status <> 'received' and r.status = 'complete' and coalesce(r.units_scrapped, 0) > 0 then
      v_ref := 'QC-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('flow.qc_seq')::text, 5, '0');
      insert into flow.qc_checks (check_ref, order_id, order_line_id, movement_id, producer_id, gate, status, units_checked, due_by, created_by, notes)
      values (v_ref, r.order_id, r.order_line_id, r.movement_id, r.producer_id, 'recheck', 'pending', r.units_scrapped, now() + make_interval(hours => coalesce((flow.setting('qc.options')->>'pending_hours')::int, 24)), p_actor, 'Replacements for ' || r.rework_ref) returning id into v_recheck;
    end if;
  else return jsonb_build_object('ok', false, 'error', 'Unknown rework action.');
  end case;
  perform flow.wh_audit(p_actor, 'rework_' || p_action, 'order', o.order_ref, jsonb_build_object('status', r.status, 'replacement', r.replacement_status), p_payload, coalesce(v_note, p_payload->>'reason'));
  return jsonb_build_object('ok', true, 'rework_ref', r.rework_ref, 'recheck_id', v_recheck, 'recheck_ref', v_ref);
end $$;

-- 6. Agreeing the checklist -----------------------------------------------------------------------------------------------------------------------
-- The examples that came with Flow count as agreed once a manager says they are right, so nobody has to open and save each one.
create function public.qc_checklist_agree() returns jsonb language plpgsql security definer set search_path = flow, public as $$
begin
  if not flow.has_role('admin', 'manager') then return jsonb_build_object('ok', false, 'error', 'Only a manager or admin can agree the checklist.'); end if;
  update flow.qc_criteria set is_placeholder = false where is_active and is_placeholder;
  return flow.qc_confirm_checklist(null, flow.catalogue_actor());
end $$;

revoke all on function public.dtf_third_party_ordered(uuid[], boolean), public.dtf_same_design(uuid, uuid[]), public.dtf_same_design_undo(uuid[]), public.crew_cover_set(uuid, text, date, boolean), public.crew_hours_standard(uuid[]), public.qc_checklist_agree() from public, anon;
grant execute on function public.dtf_third_party_ordered(uuid[], boolean), public.dtf_same_design(uuid, uuid[]), public.dtf_same_design_undo(uuid[]), public.crew_cover_set(uuid, text, date, boolean), public.crew_hours_standard(uuid[]), public.qc_checklist_agree() to authenticated;

-- 7. Photos on a quality check --------------------------------------------------------------------------------------------------------------------
-- The same rule as migration 64, which was never put live: staff can add a photo under qc/ in the private evidence bucket, and nowhere else in it.
do $$
begin
  if to_regclass('storage.objects') is not null and not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'qc_evidence_staff_insert') then
    execute $p$create policy qc_evidence_staff_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'producer-evidence' and (storage.foldername(name))[1] = 'qc' and flow.has_role('admin', 'manager', 'production', 'warehouse'))$p$;
  end if;
end $$;
