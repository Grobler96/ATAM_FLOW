-- 23 Dec 2026: Getting work ready. One answer about a design now covers every order that uses the same file, a print design can be left out of the DTF order, and orders that are
-- on hold in DecoNetwork can be kept in their own list instead of in the holding pen. Nothing here sends anything or changes DecoNetwork.

-- 1. Designs ------------------------------------------------------------------------------------------------------------------------------------
-- The same file (same contents) turns up on many lines of many orders. This keeps what a person said about it, and enough of what was there before to take it back.
create table flow.design_answers (
  id         uuid primary key default gen_random_uuid(),
  design_key text not null,                       -- the file's content hash, or f:<artwork id> for a file with no hash yet
  answer     text not null check (answer in ('approve', 'swatch', 'customer', 'change', 'again')),
  note       text,
  actor      text not null,
  at         timestamptz not null default now(),
  before     jsonb not null default '{}'::jsonb,
  undone_at  timestamptz,
  undone_by  text
);
create index design_answers_key on flow.design_answers (design_key, at desc);
alter table flow.design_answers enable row level security;
create policy design_answers_read on flow.design_answers for select to authenticated using (flow.is_member());
grant select on flow.design_answers to authenticated;

create view public.ui_design_answers with (security_invoker = true) as
  select distinct on (d.design_key) d.id, d.design_key, d.answer, d.note, d.actor, d.at from flow.design_answers d where d.undone_at is null order by d.design_key, d.at desc, d.id;
revoke all on public.ui_design_answers from anon; grant select on public.ui_design_answers to authenticated, service_role;

-- Every current file with this key on an open order.
create function flow.design_files(p_key text) returns setof flow.artwork_files language sql stable set search_path = flow, public as $$
  select a.* from flow.artwork_files a join flow.orders o on o.id = a.order_id and o.is_active
  where a.is_current and (a.content_hash = p_key or (a.content_hash is null and p_key = 'f:' || a.id::text))
$$;
revoke all on function flow.design_files(text) from public, anon, authenticated;

-- Moves an embroidery logo to where the answer says, through the same steps (and the same history) as doing it by hand.
create function flow.design_answer_logo(a flow.artwork_files, p_key text, p_answer text, p_note text, p_actor text) returns void language plpgsql security definer set search_path = flow, public as $$
declare o flow.orders; d flow.emb_designs; v_line text := coalesce(a.deco_line_id, ''); v_id uuid; v_step text; v_steps text[]; r jsonb; v_name text;
begin
  select * into o from flow.orders where id = a.order_id;
  if o.customer_id is null then return; end if;      -- the register is kept by customer number; the file itself is still marked
  select x.* into d from flow.emb_links l join flow.emb_designs x on x.id = l.design_id where l.order_id = a.order_id and l.deco_line_id = v_line and l.area = a.area and l.is_active;
  if p_answer = 'again' then
    if d.id is not null then perform flow.emb_unlink(a.order_id, v_line, a.area, p_actor); end if;
    return;
  end if;
  if d.id is null then
    if p_answer = 'change' then return; end if;      -- nothing to change in the register: the file is marked instead
    select x.* into d from flow.emb_designs x join flow.emb_links l on l.design_id = x.id and l.is_active
      join flow.artwork_files b on b.order_id = l.order_id and coalesce(b.deco_line_id, '') = l.deco_line_id and b.area = l.area and b.is_current
      where x.customer_id = o.customer_id and b.content_hash = p_key order by x.created_at limit 1;
    if d.id is null then
      v_name := coalesce(o.customer_name, 'Customer') || ' · ' || a.area || ' · ' || o.order_ref; v_step := case when p_answer = 'approve' then 'known' else 'swatch_required' end;
      insert into flow.emb_designs (customer_id, customer_name, name, status, round, status_by, status_at, created_by) values (o.customer_id, o.customer_name, v_name, v_step, 1, p_actor, now(), p_actor) returning * into d;
      insert into flow.emb_events (design_id, event, to_status, round, actor, order_ref, note) values (d.id, 'created', v_step, 1, p_actor, o.order_ref, case when p_answer = 'approve' then 'Marked as done before' end);
      insert into flow.audit_log (actor, action, entity, entity_id, after) values (p_actor, 'emb_design_created', 'emb_designs', d.id::text, jsonb_build_object('order', o.order_ref, 'area', a.area, 'name', v_name, 'status', v_step));
    end if;
    insert into flow.emb_links (order_id, deco_line_id, area, design_id, linked_by) values (a.order_id, v_line, a.area, d.id, p_actor);
    insert into flow.emb_events (design_id, event, round, actor, order_ref, note) values (d.id, 'linked', d.round, p_actor, o.order_ref, a.area);
  end if;
  v_steps := case p_answer
    when 'approve' then case d.status when 'swatch_required' then '{known}' when 'swatch_in_progress' then '{approve}' when 'swatch_sent' then '{approve}' when 'changes_needed' then '{swatch_in_progress,approve}' else '{}' end
    when 'swatch' then case d.status when 'known' then '{swatch_required}' when 'swatch_approved' then '{swatch_required}' when 'changes_needed' then '{swatch_in_progress}' else '{}' end
    when 'customer' then case d.status when 'known' then '{swatch_required,swatch_in_progress,swatch_sent}' when 'swatch_approved' then '{swatch_required,swatch_in_progress,swatch_sent}' when 'swatch_required' then '{swatch_in_progress,swatch_sent}'
                                       when 'changes_needed' then '{swatch_in_progress,swatch_sent}' when 'swatch_in_progress' then '{swatch_sent}' else '{}' end
    else case d.status when 'swatch_required' then '{swatch_in_progress,changes_needed}' when 'changes_needed' then '{}' else '{changes_needed}' end end::text[];
  foreach v_step in array v_steps loop
    r := case when v_step = 'approve' then flow.emb_approve(d.id, a.order_id, v_line, a.area, p_actor, p_note) else flow.emb_set_status(d.id, v_step, p_actor, coalesce(p_note, case when v_step = 'swatch_required' then 'A swatch is needed' end)) end;
    if not coalesce((r->>'ok')::boolean, false) then raise exception '%', coalesce(r->>'error', 'That did not work.'); end if;
  end loop;
end $$;
revoke all on function flow.design_answer_logo(flow.artwork_files, text, text, text, text) from public, anon, authenticated;

create function public.design_answer(p_key text, p_answer text, p_note text default null) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_actor text := flow.catalogue_actor(); v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_want text; v_before jsonb; a flow.artwork_files; v_n int; v_orders text[]; v_id uuid;
begin
  if not flow.has_role('admin', 'manager', 'production') then return jsonb_build_object('ok', false, 'error', 'Your role can look at designs but not check them.'); end if;
  if coalesce(p_answer, '') not in ('approve', 'swatch', 'customer', 'change', 'again') then return jsonb_build_object('ok', false, 'error', 'That is not an answer.'); end if;
  if p_answer = 'change' and v_note is null then return jsonb_build_object('ok', false, 'error', 'Say what is wrong with it.'); end if;
  perform pg_advisory_xact_lock(hashtext('flow.design_answer'));
  select count(*), array_agg(distinct o.order_ref order by o.order_ref) into v_n, v_orders from flow.design_files(p_key) f join flow.orders o on o.id = f.order_id;
  if v_n = 0 then return jsonb_build_object('ok', false, 'error', 'That design is not on any open order now. Refresh and try again.'); end if;
  if p_answer = 'swatch' and exists (select 1 from flow.design_files(p_key) f where lower(coalesce(f.process, '')) <> 'embroidery') then return jsonb_build_object('ok', false, 'error', 'Only an embroidered logo can have a swatch.'); end if;
  select jsonb_build_object(
    'files', (select jsonb_agg(jsonb_build_object('id', f.id, 'status', f.approval_status, 'note', f.note)) from flow.design_files(p_key) f),
    'links', coalesce((select jsonb_agg(l.id) from flow.design_files(p_key) f join flow.emb_links l on l.order_id = f.order_id and l.deco_line_id = coalesce(f.deco_line_id, '') and l.area = f.area and l.is_active), '[]'::jsonb),
    'designs', coalesce((select jsonb_agg(to_jsonb(d)) from flow.emb_designs d where d.id in (select l.design_id from flow.design_files(p_key) f join flow.emb_links l on l.order_id = f.order_id and l.deco_line_id = coalesce(f.deco_line_id, '') and l.area = f.area and l.is_active)), '[]'::jsonb)) into v_before;
  v_want := case p_answer when 'approve' then 'approved' when 'change' then 'rejected' else 'pending' end;
  begin
    for a in select f.* from flow.design_files(p_key) f join flow.orders o on o.id = f.order_id where lower(coalesce(f.process, '')) = 'embroidery' order by o.created_at, o.order_ref, f.area, f.id loop
      perform flow.design_answer_logo(a, p_key, p_answer, v_note, v_actor);
    end loop;
  exception when raise_exception then return jsonb_build_object('ok', false, 'error', sqlerrm); end;
  update flow.artwork_files f set approval_status = v_want, note = concat_ws(E'\n', f.note, v_actor || ': approval set to ' || v_want || ' - ' || coalesce(v_note, 'answered once for every order that uses this design'))
    where f.id in (select x.id from flow.design_files(p_key) x) and f.approval_status <> v_want;
  insert into flow.design_answers (design_key, answer, note, actor, before) values (p_key, p_answer, v_note, v_actor, v_before) returning id into v_id;
  insert into flow.audit_log (actor, action, entity, entity_id, after, reason) values (v_actor, 'design_answer', 'design', p_key, jsonb_build_object('answer', p_answer, 'files', v_n, 'orders', to_jsonb(v_orders)), v_note);
  return jsonb_build_object('ok', true, 'answer_id', v_id, 'files', v_n, 'orders', to_jsonb(v_orders));
end $$;

-- Takes the last answer back, exactly: only if nothing about the design has moved on since.
create function public.design_answer_undo(p_id uuid) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare w flow.design_answers; v_actor text := flow.catalogue_actor(); v_want text; v_files uuid[]; v_links uuid[]; v_made uuid[]; v_new uuid[]; x jsonb; v_id uuid;
begin
  if not flow.has_role('admin', 'manager', 'production') then return jsonb_build_object('ok', false, 'error', 'Your role can look at designs but not check them.'); end if;
  perform pg_advisory_xact_lock(hashtext('flow.design_answer'));
  select * into w from flow.design_answers where id = p_id for update;
  if w.id is null or w.undone_at is not null then return jsonb_build_object('ok', false, 'error', 'There is nothing to undo.'); end if;
  if exists (select 1 from flow.design_answers n where n.design_key = w.design_key and n.undone_at is null and n.id <> w.id and n.at > w.at) then return jsonb_build_object('ok', false, 'error', 'This design has been answered again since. Change it from the design instead.'); end if;
  v_want := case w.answer when 'approve' then 'approved' when 'change' then 'rejected' else 'pending' end;
  select array_agg((e->>'id')::uuid) into v_files from jsonb_array_elements(w.before->'files') e;
  select coalesce(array_agg(e::uuid), '{}') into v_links from jsonb_array_elements_text(w.before->'links') e;
  select coalesce(array_agg((e->>'id')::uuid), '{}') into v_made from jsonb_array_elements(w.before->'designs') e;
  select coalesce(array_agg(l.id), '{}') into v_new from flow.artwork_files f join flow.emb_links l on l.order_id = f.order_id and l.deco_line_id = coalesce(f.deco_line_id, '') and l.area = f.area and l.is_active
    where f.id = any (v_files) and lower(coalesce(f.process, '')) = 'embroidery' and not (l.id = any (v_links));
  if exists (select 1 from flow.artwork_files f where f.id = any (v_files) and (f.approval_status <> v_want or not f.is_current))
     or exists (select 1 from flow.emb_events v where v.at > w.at and v.design_id in (select design_id from flow.emb_links where id = any (v_new) union select unnest(v_made))) then
    return jsonb_build_object('ok', false, 'error', 'Something about this design has changed since, so it cannot be undone. Change it from the design instead.'); end if;
  update flow.artwork_files f set approval_status = e->>'status', note = e->>'note' from jsonb_array_elements(w.before->'files') e where f.id = (e->>'id')::uuid;
  update flow.emb_links set is_active = false, unlinked_by = v_actor, unlinked_at = now() where id = any (v_new);
  update flow.emb_links set is_active = true, unlinked_by = null, unlinked_at = null where id = any (v_links) and not is_active;
  for x in select e from jsonb_array_elements(w.before->'designs') e loop
    update flow.emb_designs d set status = o.status, round = o.round, status_by = o.status_by, status_at = o.status_at, approved_artwork_id = o.approved_artwork_id, approved_signature = o.approved_signature, approved_by = o.approved_by, approved_at = o.approved_at,
        deco_signature = o.deco_signature, deco_status = o.deco_status, deco_updated_by = o.deco_updated_by, deco_updated_at = o.deco_updated_at
      from jsonb_populate_record(null::flow.emb_designs, x) o where d.id = o.id;
    insert into flow.emb_events (design_id, event, to_status, round, actor, note) values ((x->>'id')::uuid, 'undone', x->>'status', (x->>'round')::int, v_actor, 'The last answer was taken back');
  end loop;
  -- a logo that only existed because of this answer goes, with its links
  for v_id in select distinct l.design_id from flow.emb_links l where l.id = any (v_new) and not (l.design_id = any (v_made)) loop
    if not exists (select 1 from flow.emb_links l where l.design_id = v_id and not (l.id = any (v_new))) and not exists (select 1 from flow.emb_swatches s where s.design_id = v_id) then
      delete from flow.emb_links where design_id = v_id; delete from flow.emb_events where design_id = v_id; delete from flow.emb_designs where id = v_id;
    end if;
  end loop;
  update flow.design_answers set undone_at = now(), undone_by = v_actor where id = w.id;
  insert into flow.audit_log (actor, action, entity, entity_id, before) values (v_actor, 'design_answer_undone', 'design', w.design_key, jsonb_build_object('answer', w.answer));
  return jsonb_build_object('ok', true);
end $$;

-- 2. DTF prints: leaving a design out of the order for now ------------------------------------------------------------------------------------------
create table flow.dtf_left_out (content_hash text primary key, left_by text not null, left_at timestamptz not null default now());
alter table flow.dtf_left_out enable row level security;
create policy dtf_left_out_read on flow.dtf_left_out for select to authenticated using (flow.is_member());
grant select on flow.dtf_left_out to authenticated;
create view public.ui_dtf_left_out with (security_invoker = true) as select content_hash, left_by, left_at from flow.dtf_left_out;
revoke all on public.ui_dtf_left_out from anon; grant select on public.ui_dtf_left_out to authenticated, service_role;

create function public.dtf_leave_out(p_hash text, p_out boolean) returns jsonb language plpgsql security definer set search_path = flow, public as $$
begin
  if not flow.has_role('admin', 'manager', 'production') then return jsonb_build_object('ok', false, 'error', 'Your role cannot change what is ordered.'); end if;
  if coalesce(p_hash, '') = '' or p_out is null then return jsonb_build_object('ok', false, 'error', 'Choose a design.'); end if;
  if p_out then insert into flow.dtf_left_out (content_hash, left_by) values (p_hash, flow.catalogue_actor()) on conflict (content_hash) do nothing; else delete from flow.dtf_left_out where content_hash = p_hash; end if;
  if found then insert into flow.audit_log (actor, action, entity, entity_id) values (flow.catalogue_actor(), case when p_out then 'dtf_design_left_out' else 'dtf_design_put_back' end, 'design', p_hash); end if;
  return jsonb_build_object('ok', true);
end $$;

-- What can be ordered, with that one extra reason. (Re-made from the version in use, so nothing else about it changes.)
do $$ declare v_old text := pg_get_functiondef('flow.dtf_plan(uuid[])'::regprocedure); v_new text; begin
  v_new := replace(v_old, 'when c.qty <= 0 then ''No garments''', 'when c.qty <= 0 then ''No garments''
                     when c.content_hash is not null and exists (select 1 from flow.dtf_left_out lo where lo.content_hash = c.content_hash) then ''Left out for now''');
  if v_new = v_old then raise exception 'flow.dtf_plan is not the version this change expects'; end if;
  execute v_new;
end $$;

-- 3. Holding pen: orders on hold in DecoNetwork in their own list ------------------------------------------------------------------------------------
-- Off until a manager says so. It only changes which list they are shown in: they stay out of planning either way.
insert into flow.flow_settings (key, value) values ('pen.on_hold_list', '{"enabled": false}'::jsonb) on conflict (key) do nothing;
create or replace view public.ui_pen with (security_invoker = true) as
select c.case_key, c.order_id, c.order_ref, c.deco_order_id, c.customer_name, c.due_date, c.units, c.order_value, c.source_status, c.ship_address, c.shipping_method,
       c.defects, jsonb_array_length(c.defects) as problem_count,
       (select max(case d->>'severity' when 'critical' then 4 when 'high' then 3 when 'medium' then 2 else 1 end) from jsonb_array_elements(c.defects) d) as severity_rank,
       (select string_agg(d->>'code', ',') from jsonb_array_elements(c.defects) d) as codes,
       (c.order_id is not null) as in_flow, c.first_seen_at, round(extract(epoch from (now() - c.first_seen_at)) / 3600, 1) as age_hours,
       c.owner, c.note, c.note_by, c.note_at,
       (c.due_date is not null and c.due_date < now()) as is_overdue,
       coalesce((select jsonb_agg(jsonb_build_object('defect', w.defect, 'reason', w.reason, 'by', w.waived_by, 'at', w.waived_at)) from flow.pen_waivers w where w.order_id = c.order_id and w.revoked_at is null), '[]'::jsonb) as waived,
       (c.order_id is null and m.maps_to = 'on_hold') as on_hold,
       (c.order_id is null and m.maps_to = 'on_hold' and coalesce((s.value->>'enabled')::boolean, false)) as set_aside
from flow.pen_cases c left join flow.deco_status_map m on m.code = c.source_status left join flow.flow_settings s on s.key = 'pen.on_hold_list' where c.cleared_at is null;

create function public.pen_hold_list(p_on boolean) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_was boolean := coalesce((select (value->>'enabled')::boolean from flow.flow_settings where key = 'pen.on_hold_list'), false);
begin
  if not flow.has_role('admin', 'manager') then return jsonb_build_object('ok', false, 'error', 'Only a manager or admin can change this.'); end if;
  if p_on is null then return jsonb_build_object('ok', false, 'error', 'Say on or off.'); end if;
  insert into flow.flow_settings (key, value) values ('pen.on_hold_list', jsonb_build_object('enabled', p_on)) on conflict (key) do update set value = excluded.value;
  insert into flow.audit_log (actor, action, entity, entity_id, before, after) values (flow.catalogue_actor(), case when p_on then 'pen_on_hold_list_on' else 'pen_on_hold_list_off' end, 'setting', 'pen.on_hold_list', jsonb_build_object('enabled', v_was), jsonb_build_object('enabled', p_on));
  return jsonb_build_object('ok', true, 'on', p_on);
end $$;

-- 4. Exceptions: an order that is already on hold with no reason could not be given one, because holding it again is refused. This writes the reason and nothing else.
create function public.order_hold_reason(p_order uuid, p_reason text) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare o flow.orders; v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not flow.has_role('admin', 'manager', 'production', 'warehouse') then return jsonb_build_object('ok', false, 'error', 'Your role can look at orders but not change them.'); end if;
  select * into o from flow.orders where id = p_order for update;
  if o.id is null then return jsonb_build_object('ok', false, 'error', 'Order not found.'); end if;
  if o.order_status <> 'on_hold' then return jsonb_build_object('ok', false, 'error', o.order_ref || ' is not on hold any more.'); end if;
  if length(v_reason) < 5 then return jsonb_build_object('ok', false, 'error', 'Say why it is on hold (at least a few words).'); end if;
  update flow.orders set status_reason = v_reason where id = p_order;
  insert into flow.audit_log (actor, action, entity, entity_id, before, after, reason) values (flow.catalogue_actor(), 'order_hold_reason', 'order', o.order_ref, jsonb_build_object('reason', o.status_reason), jsonb_build_object('reason', v_reason), v_reason);
  return jsonb_build_object('ok', true, 'order_ref', o.order_ref);
end $$;

do $$ declare f text; begin
  foreach f in array array['public.order_hold_reason(uuid, text)', 'public.design_answer(text, text, text)', 'public.design_answer_undo(uuid)', 'public.dtf_leave_out(text, boolean)', 'public.pen_hold_list(boolean)'] loop
    execute format('revoke all on function %s from public, anon', f); execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
