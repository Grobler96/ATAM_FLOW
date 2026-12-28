-- 28 Dec 2026: what Dan asked for on Designs. A design that has been approved does not have to be approved again when a new order brings exactly the same file,
-- and every design has a time for each garment (one minute unless somebody sets it), which a manager agrees when the person doing the work changes it.
-- Nothing here sends anything, changes DecoNetwork, or turns in-house production on.

-- 1. The same file, approved before -----------------------------------------------------------------------------------------------------------------
create table flow.design_repeats (artwork_id uuid primary key references flow.artwork_files(id) on delete cascade, answer_id uuid not null references flow.design_answers(id) on delete cascade, order_id uuid not null references flow.orders(id) on delete cascade, at timestamptz not null default now());
create index design_repeats_answer on flow.design_repeats (answer_id);
alter table flow.design_repeats enable row level security;
create policy design_repeats_read on flow.design_repeats for select to authenticated using (flow.is_member());
grant select on flow.design_repeats to authenticated;
create view public.ui_design_repeats with (security_invoker = true) as
  select r.artwork_id, w.design_key, r.order_id, o.order_ref, r.at from flow.design_repeats r join flow.design_answers w on w.id = r.answer_id and w.undone_at is null join flow.orders o on o.id = r.order_id and o.is_active;
revoke all on public.ui_design_repeats from anon; grant select on public.ui_design_repeats to authenticated, service_role;

-- Approves one file if the last thing anybody said about exactly this file was yes. Anything that has been marked wrong, or is having a swatch made, is left for a person.
create function flow.design_repeat(p_id uuid) returns boolean language plpgsql security definer set search_path = flow, public as $$
declare a flow.artwork_files; o flow.orders; w flow.design_answers;
begin
  select * into a from flow.artwork_files where id = p_id;
  if a.id is null or not a.is_current or a.content_hash is null or a.approval_status <> 'pending' then return false; end if;
  select * into w from flow.design_answers where design_key = a.content_hash and undone_at is null order by at desc, id limit 1;
  if w.id is null or w.answer <> 'approve' then return false; end if;
  select * into o from flow.orders where id = a.order_id; if not coalesce(o.is_active, false) then return false; end if;
  if exists (select 1 from flow.artwork_files x where x.content_hash = a.content_hash and x.is_current and x.approval_status = 'rejected') then return false; end if;
  if not pg_try_advisory_xact_lock(hashtext('flow.design_answer')) then return false; end if;   -- somebody is answering a design this second: it waits in To check
  if lower(coalesce(a.process, '')) = 'embroidery' then
    if exists (select 1 from flow.emb_designs d join flow.emb_links l on l.design_id = d.id and l.is_active join flow.artwork_files b on b.order_id = l.order_id and coalesce(b.deco_line_id, '') = l.deco_line_id and b.area = l.area and b.is_current
               where d.status not in ('known', 'swatch_approved') and (b.id = a.id or (d.customer_id = o.customer_id and b.content_hash = a.content_hash))) then return false; end if;
    perform flow.design_answer_logo(a, a.content_hash, 'approve', null, 'Flow');
  end if;
  update flow.artwork_files set approval_status = 'approved', note = concat_ws(E'\n', a.note, 'Flow: approved, because exactly this file was approved on ' || to_char(w.at at time zone 'Europe/London', 'FMDD Mon YYYY')) where id = a.id;
  insert into flow.design_repeats (artwork_id, answer_id, order_id) values (a.id, w.id, a.order_id) on conflict (artwork_id) do update set answer_id = excluded.answer_id, at = now();
  -- if the answer is taken back, this file goes back with it
  update flow.design_answers set before = jsonb_set(before, '{files}', coalesce(before->'files', '[]'::jsonb) || jsonb_build_object('id', a.id, 'status', a.approval_status, 'note', a.note)) where id = w.id;
  insert into flow.audit_log (actor, action, entity, entity_id, after) values ('Flow', 'design_repeat_approved', 'design', a.content_hash, jsonb_build_object('order', o.order_ref, 'area', a.area, 'answer', w.id, 'said_by', w.actor));
  return true;
end $$;
-- Never allowed to stop an artwork file coming in: if anything goes wrong the design simply waits in To check, as it did before.
create function flow.design_repeat_trg() returns trigger language plpgsql security definer set search_path = flow, public as $$
begin
  if new.is_current and new.content_hash is not null and new.approval_status = 'pending' then
    begin perform flow.design_repeat(new.id); exception when others then raise warning 'design_repeat %: %', new.id, sqlerrm; end;
  end if;
  return null;
end $$;
create trigger artwork_design_repeat_new after insert on flow.artwork_files for each row execute function flow.design_repeat_trg();
create trigger artwork_design_repeat_file after update of content_hash, is_current on flow.artwork_files for each row when (new.content_hash is distinct from old.content_hash or (new.is_current and not old.is_current)) execute function flow.design_repeat_trg();
revoke all on function flow.design_repeat(uuid), flow.design_repeat_trg() from public, anon, authenticated;

-- 2. How long a design takes, for each garment --------------------------------------------------------------------------------------------------------
-- minutes null = go back to Flow's own estimate. Only an agreed row counts; one from the person doing the work waits for a manager.
create table flow.design_times (id uuid primary key default gen_random_uuid(), design_key text not null, minutes numeric(6,2) check (minutes between 0.1 and 240), was_minutes numeric(6,2), status text not null check (status in ('waiting', 'agreed', 'kept', 'replaced')),
  actor text not null, at timestamptz not null default now(), worker text, order_refs text[] not null default '{}', job_minutes numeric, job_units int, job_designs int, decided_by text, decided_at timestamptz);
create unique index design_times_waiting on flow.design_times (design_key) where status = 'waiting';
create index design_times_agreed on flow.design_times (design_key, decided_at desc) where status = 'agreed';
alter table flow.design_times enable row level security;
create policy design_times_read on flow.design_times for select to authenticated using (flow.is_member());
grant select on flow.design_times to authenticated;
create view public.ui_design_times with (security_invoker = true) as
  select id, design_key, minutes, was_minutes, status, actor, at, worker, order_refs, job_minutes, job_units, job_designs, decided_by, decided_at from flow.design_times where status = 'waiting'
  union all
  select * from (select distinct on (design_key) id, design_key, minutes, was_minutes, status, actor, at, worker, order_refs, job_minutes, job_units, job_designs, decided_by, decided_at from flow.design_times where status = 'agreed' order by design_key, decided_at desc, id) g;
revoke all on public.ui_design_times from anon; grant select on public.ui_design_times to authenticated, service_role;

create function flow.design_minutes(p_key text) returns numeric language sql stable security definer set search_path = flow, public as $$
  select minutes from flow.design_times where design_key = p_key and status = 'agreed' order by decided_at desc, id limit 1 $$;

-- Minutes for some of one line. Prints: one minute a design a garment, or the time agreed. Embroidery goes by its stitches unless every logo on the line has a time. Everything else is as it was.
create function flow.line_minutes(p_order uuid, p_line text, p_qty int, p_method text, p_stitches int, p_only_set boolean default false) returns numeric language plpgsql stable security definer set search_path = flow, public as $$
declare v_n int; v_set int; v_sum numeric; v_print boolean := p_method in ('dtf', 'dtg', 'uv', 'vinyl', 'screen_print');
begin
  if v_print or p_method = 'embroidery' then
    select count(*), count(t.m), sum(coalesce(t.m, 1)) into v_n, v_set, v_sum from flow.artwork_files f cross join lateral (select flow.design_minutes(coalesce(f.content_hash, 'f:' || f.id::text)) as m) t
      where f.order_id = p_order and coalesce(f.deco_line_id, '') = coalesce(p_line, '') and f.is_current and lower(coalesce(f.process, '')) = p_method;
    if v_print then return round(p_qty * coalesce(v_sum, 1), 1); end if;
    if v_n > 0 and v_set = v_n then return round(p_qty * v_sum, 1); end if;
  end if;
  return case when p_only_set then null else flow.est_minutes(p_qty, array[p_method], p_stitches) end;
end $$;
-- A whole job step, only when the time comes from its designs; null means the machine's own sum is used.
create function flow.step_minutes(p_step uuid) returns numeric language sql stable security definer set search_path = flow, public as $$
  select case when count(*) > 0 and count(*) = count(x.m) then round(sum(x.m) * max(x.units) / nullif(sum(x.qty_required), 0), 1) end
  from (select js.units, l.qty_required, flow.line_minutes(l.order_id, l.deco_line_id, l.qty_required, js.method_code, null, true) as m
        from flow.job_steps js join flow.order_lines l on l.order_id = js.order_id and l.is_active and l.qty_required > 0 and js.method_code = any (l.decoration_methods) where js.id = p_step) x $$;
revoke all on function flow.design_minutes(text), flow.line_minutes(uuid, text, int, text, int, boolean) from public, anon, authenticated;
revoke all on function flow.step_minutes(uuid) from public, anon, authenticated;
create function public.ui_step_minutes() returns jsonb language sql stable security definer set search_path = flow, public as $$
  select case when flow.is_member() then coalesce((select jsonb_agg(jsonb_build_object('step_id', s.id, 'minutes', s.m)) from (select js.id, flow.step_minutes(js.id) as m from flow.job_steps js where js.status <> 'complete' or js.finished_at > now() - interval '36 hours') s where s.m is not null), '[]'::jsonb) else '[]'::jsonb end $$;
revoke all on function public.ui_step_minutes() from public, anon; grant execute on function public.ui_step_minutes() to authenticated;

-- The day's plan uses it (the page works it out the same way from ui_step_minutes).
create or replace function flow.make_minutes(p_steps uuid[], p_machine uuid) returns numeric language sql stable set search_path = flow, public as $$
  with s as (select js.*, flow.step_minutes(js.id) as own, (select sum(l.stitches_per_piece::numeric * l.qty_required) / nullif(sum(l.qty_required), 0) from flow.order_lines l where l.order_id = js.order_id and l.is_active and js.method_code = any (l.decoration_methods) and l.stitches_per_piece is not null) as st
             from flow.job_steps js where js.id = any (p_steps)),
       m as (select greatest(coalesce(heads, 1), 1) as heads from flow.machines where id = p_machine),
       r as (select coalesce((flow.setting('embroidery.run_model')->>'base_stitches')::numeric, 7500) as bs, coalesce((flow.setting('embroidery.run_model')->>'base_minutes')::numeric, 10) as bm)
  select case when bool_and(s.own is not null) then sum(s.own)
              when bool_and(s.method_code = 'embroidery' and s.st is not null)
              then ceil(sum(s.units)::numeric / (select heads from m)) * greatest((select bm from r), (select bm from r) * max(s.st) / (select bs from r))
              else coalesce(sum(s.est_minutes), 0) end from s
$$;
revoke all on function flow.make_minutes(uuid[], uuid) from public, anon, authenticated;
-- and so does planning
do $$
declare v text := pg_get_functiondef('flow.scheduler_input()'::regprocedure); v_new text;
begin
  v_new := replace(v, 'flow.est_minutes(greatest(l.qty_required - l.qty_produced, 0), array[mth.method], l.stitches_per_piece)', 'flow.line_minutes(l.order_id, l.deco_line_id, greatest(l.qty_required - l.qty_produced, 0), mth.method, l.stitches_per_piece)');
  if v_new = v then raise exception 'patch anchor missing: scheduler_input'; end if;
  execute v_new;
end $$;

-- 3. Changing a time ----------------------------------------------------------------------------------------------------------------------------------
-- p_steps: the job that was just finished. How long it really took is read from its clock here, not from what the person says.
create function public.design_time_set(p_key text, p_minutes numeric, p_steps uuid[] default null) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_actor text := flow.catalogue_actor(); v_boss boolean := flow.has_role('admin', 'manager'); v_was numeric; v_id uuid; v_refs text[] := '{}'; v_min numeric; v_units int; v_who text; v_designs int; v_ready int; v_old uuid;
begin
  if not flow.has_role('admin', 'manager', 'production', 'warehouse') then return jsonb_build_object('ok', false, 'error', 'Your login can look but not change times.'); end if;
  if p_minutes is not null and (p_minutes < 0.1 or p_minutes > 240) then return jsonb_build_object('ok', false, 'error', 'Give a time between 0.1 and 240 minutes for each garment.'); end if;
  if not exists (select 1 from flow.artwork_files where content_hash = p_key or (content_hash is null and 'f:' || id::text = p_key)) then return jsonb_build_object('ok', false, 'error', 'Flow does not have that design.'); end if;
  if coalesce(array_length(p_steps, 1), 0) > 0 then
    select count(*), sum(js.actual_minutes), sum(js.units_done), array_agg(distinct o.order_ref), string_agg(distinct op.name, ', ') into v_ready, v_min, v_units, v_refs, v_who
      from flow.job_steps js join flow.orders o on o.id = js.order_id left join flow.operators op on op.id = js.operator_id where js.id = any (p_steps) and js.status = 'complete'
        and exists (select 1 from flow.artwork_files f where f.order_id = js.order_id and f.is_current and lower(coalesce(f.process, '')) = js.method_code and coalesce(f.content_hash, 'f:' || f.id::text) = p_key);
    if v_ready <> (select count(distinct x) from unnest(p_steps) x) then return jsonb_build_object('ok', false, 'error', 'That job is not finished, or does not use this design.'); end if;
    select count(distinct coalesce(f.content_hash, 'f:' || f.id::text)) into v_designs from flow.artwork_files f join flow.job_steps js on js.order_id = f.order_id and js.id = any (p_steps) and lower(coalesce(f.process, '')) = js.method_code where f.is_current;
  end if;
  perform pg_advisory_xact_lock(hashtext('flow.design_time.' || p_key));
  v_was := flow.design_minutes(p_key);
  if v_was is null and exists (select 1 from flow.artwork_files where (content_hash = p_key or 'f:' || id::text = p_key) and lower(coalesce(process, '')) <> 'embroidery') then v_was := 1; end if;
  if p_minutes is not distinct from v_was then
    if v_boss then update flow.design_times set status = 'kept', decided_by = v_actor, decided_at = now() where design_key = p_key and status = 'waiting' returning id into v_old; end if;
    if v_old is null then return jsonb_build_object('ok', false, 'error', 'That is already the time for this design.'); end if;
    return jsonb_build_object('ok', true, 'id', v_old, 'waiting', false);
  end if;
  update flow.design_times set status = 'replaced', decided_by = v_actor, decided_at = now() where design_key = p_key and status = 'waiting';
  insert into flow.design_times (design_key, minutes, was_minutes, status, actor, worker, order_refs, job_minutes, job_units, job_designs, decided_by, decided_at)
    values (p_key, p_minutes, v_was, case when v_boss then 'agreed' else 'waiting' end, v_actor, v_who, coalesce(v_refs, '{}'), v_min, v_units, v_designs, case when v_boss then v_actor end, case when v_boss then clock_timestamp() end) returning id into v_id;
  insert into flow.audit_log (actor, action, entity, entity_id, before, after) values (v_actor, case when v_boss then 'design_time_set' else 'design_time_asked' end, 'design', p_key, jsonb_build_object('minutes', v_was), jsonb_build_object('minutes', p_minutes, 'orders', to_jsonb(v_refs), 'job_minutes', v_min, 'job_units', v_units));
  return jsonb_build_object('ok', true, 'id', v_id, 'waiting', not v_boss);
end $$;
-- p_ok true = use the new time, false = keep the old one, null = take that decision back so it waits again
create function public.design_time_decide(p_id uuid, p_ok boolean) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare t flow.design_times; v_actor text := flow.catalogue_actor();
begin
  if not flow.has_role('admin', 'manager') then return jsonb_build_object('ok', false, 'error', 'Only a manager or admin can agree a time.'); end if;
  select * into t from flow.design_times where id = p_id; if t.id is null then return jsonb_build_object('ok', false, 'error', 'That change has gone.'); end if;
  perform pg_advisory_xact_lock(hashtext('flow.design_time.' || t.design_key));
  select * into t from flow.design_times where id = p_id for update;
  if p_ok is not null and t.status <> 'waiting' then return jsonb_build_object('ok', false, 'error', 'Somebody has already dealt with that one.'); end if;
  if p_ok is null and (t.status not in ('agreed', 'kept') or exists (select 1 from flow.design_times n where n.design_key = t.design_key and n.id <> t.id and (n.status = 'waiting' or n.decided_at > t.decided_at))) then return jsonb_build_object('ok', false, 'error', 'The time has been changed again since, so that cannot be undone.'); end if;
  update flow.design_times set status = case when p_ok is null then 'waiting' when p_ok then 'agreed' else 'kept' end, decided_by = case when p_ok is not null then v_actor end, decided_at = case when p_ok is not null then clock_timestamp() end where id = p_id;
  insert into flow.audit_log (actor, action, entity, entity_id, before, after) values (v_actor, case when p_ok is null then 'design_time_undone' when p_ok then 'design_time_agreed' else 'design_time_kept' end, 'design', t.design_key, jsonb_build_object('minutes', t.was_minutes), jsonb_build_object('minutes', t.minutes, 'asked_by', t.actor));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.design_time_set(text, numeric, uuid[]), public.design_time_decide(uuid, boolean) from public, anon;
grant execute on function public.design_time_set(text, numeric, uuid[]), public.design_time_decide(uuid, boolean) to authenticated;
