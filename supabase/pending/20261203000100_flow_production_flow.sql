-- 3 Dec 2026: Person packing step, Dispatch naming support, and "nothing to decorate" orders go straight to dispatch.
-- NOT APPLIED to the live project yet (written and tested in supabase/pending; apply only when told).
--
-- Daniel (3 Dec, "Flow Production Question"): "Once an order has been produced can we add a section called Person packing; orders go into this section if they
-- require person packing. Once they have gone through this section they then go to dispatch. We sometimes get orders that require no decoration, like trousers, so we
-- send them straight out: will the system recognise this, so move it straight to dispatch?"
--
-- How an order moves today (checked 3 Dec): Flow never moves an in-house order into "In production" itself. A decorator starting a job only changes the job (job_steps), not the order.
-- The order becomes "ready for dispatch" when DecoNetwork says production is complete (its status 2, "Ready for shipping"), or when a third-party order has come back and been checked.
-- So on the Production board "In progress" = a job on the order is running (or the order is with a third-party producer) and "Complete" = ready for dispatch.
--
--   1. Person packing. The existing order tag "Requires person packing" (rule: the "Uniform For" field has names on it) now decides it. An order that is ready for dispatch and
--      carries that tag waits in Person packing until someone marks it packed (person_packed_at / person_packed_by). The dispatch queue shows it as blocked ("Needs person packing
--      first") so parcels cannot be made for it early. Marking it packed can be undone (with a reason) until a parcel has been made.
--   2. Nothing to decorate. An order whose facts from DecoNetwork say it has no decorations (a facts row exists and the count is 0), has no decoration methods, and is "ready for
--      production" (DecoNetwork has taken its stock) is moved to ready for dispatch, with the reason written on it. It runs every time the order facts are read (hourly). Orders with no
--      facts yet are never moved, so a missing read cannot send an order out by mistake.
--   3. public.ui_person_packing: one row per live order with the tag, for the board.
--
-- Nothing here is applied until Oliver says so. Wrappers are service-role only (called by the Operations actions workflow).

alter table flow.orders add column if not exists person_packed_at timestamptz;
alter table flow.orders add column if not exists person_packed_by text;

-- 1. Person packing ------------------------------------------------------------------------------------------------------------
create or replace function flow.pp_needed(p_order uuid) returns boolean
language sql stable security definer set search_path = flow, public as $$
  select exists (select 1 from flow.order_tags t where t.order_id = p_order and t.tag_code = 'person_packing') $$;

-- Waiting in Person packing: finished (ready for dispatch), needs it, and nobody has marked it packed yet.
create or replace function flow.pp_pending(o flow.orders) returns boolean
language sql stable security definer set search_path = flow, public as $$
  select o.order_status = 'ready_for_dispatch' and o.shipped_at is null and o.person_packed_at is null and flow.pp_needed(o.id) $$;

create or replace function flow.pp_mark_packed(p_order uuid, p_actor text) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare o flow.orders;
begin
  select * into o from flow.orders where id = p_order;
  if o.id is null or not o.is_active then return jsonb_build_object('ok', false, 'error', 'Order not found.'); end if;
  if o.shipped_at is not null or o.order_status = 'dispatched' then return jsonb_build_object('ok', false, 'error', 'That order has already shipped.'); end if;
  if not flow.pp_needed(o.id) then return jsonb_build_object('ok', false, 'error', o.order_ref || ' does not need person packing.'); end if;
  if o.person_packed_at is not null then return jsonb_build_object('ok', true, 'order_ref', o.order_ref, 'already', true); end if;
  if o.order_status <> 'ready_for_dispatch' then return jsonb_build_object('ok', false, 'error', o.order_ref || ' is not finished yet. Person packing starts once production is complete.'); end if;
  update flow.orders set person_packed_at = now(), person_packed_by = coalesce(nullif(btrim(p_actor), ''), 'unknown') where id = o.id;
  perform flow.wh_audit(p_actor, 'person_packed', 'order', o.order_ref, null, jsonb_build_object('person_packed', true), null);
  return jsonb_build_object('ok', true, 'order_ref', o.order_ref);
end $$;

create or replace function flow.pp_undo(p_order uuid, p_reason text, p_actor text) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare o flow.orders; v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into o from flow.orders where id = p_order;
  if o.id is null or not o.is_active then return jsonb_build_object('ok', false, 'error', 'Order not found.'); end if;
  if length(v_reason) < 3 then return jsonb_build_object('ok', false, 'error', 'Say why it is going back to person packing.'); end if;
  if o.person_packed_at is null then return jsonb_build_object('ok', false, 'error', o.order_ref || ' is not marked as packed.'); end if;
  if o.shipped_at is not null or o.order_status = 'dispatched' then return jsonb_build_object('ok', false, 'error', 'That order has already shipped.'); end if;
  if exists (select 1 from flow.dispatch_parcels p where p.order_id = o.id and p.status <> 'cancelled') then
    return jsonb_build_object('ok', false, 'error', 'Parcels have already been made for ' || o.order_ref || '. Cancel them in Dispatch first.');
  end if;
  update flow.orders set person_packed_at = null, person_packed_by = null where id = o.id;
  perform flow.wh_audit(p_actor, 'person_packed_undone', 'order', o.order_ref, jsonb_build_object('person_packed', true), jsonb_build_object('person_packed', false), v_reason);
  return jsonb_build_object('ok', true, 'order_ref', o.order_ref);
end $$;

-- Dispatch cannot start until person packing is done (patched in place so the rest of the dispatch checks are untouched).
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('flow.dispatch_state(uuid)'::regprocedure);
  v_new := replace(v_def, $a$  for e in select * from jsonb_array_elements(exc) loop v_block$a$, $b$  if flow.pp_pending(o) then v_block := v_block || to_jsonb('Needs person packing first: mark it packed on the Production board'::text); end if;
  for e in select * from jsonb_array_elements(exc) loop v_block$b$);
  if v_new = v_def then raise exception 'dispatch_state: the line to patch was not found'; end if;
  execute v_new;
end $$;

create or replace view public.ui_person_packing with (security_invoker = true) as
select o.id as order_id, o.order_ref, o.customer_name, o.due_date, o.total_units as units, t.quantity as names,
       o.person_packed_at, o.person_packed_by,
       (o.order_status = 'ready_for_dispatch' and o.shipped_at is null and o.person_packed_at is null) as waiting   -- same test as flow.pp_pending (the tag join is already here)
from flow.orders o join flow.order_tags t on t.order_id = o.id and t.tag_code = 'person_packing'
where o.is_active and o.order_status <> 'dispatched';

-- 2. Nothing to decorate: straight to dispatch ------------------------------------------------------------------------------------
create or replace function flow.skip_decoration_sweep(p_actor text default 'system') returns int
language plpgsql security definer set search_path = flow, public as $$
declare o record; n int := 0;
begin
  for o in
    select x.id, x.order_ref from flow.orders x join flow.order_facts f on f.order_id = x.id
    where x.is_active and x.shipped_at is null and x.order_status = 'ready_for_production' and f.decoration_count = 0 and cardinality(x.decoration_methods) = 0
      and not exists (select 1 from flow.job_steps js where js.order_id = x.id)
      and not exists (select 1 from flow.production_routes r where r.order_id = x.id and r.kind = 'third_party' and r.route_status = 'confirmed')
    for update of x skip locked
  loop
    update flow.orders set order_status = 'ready_for_dispatch', status_reason = 'Nothing to decorate: sent straight to dispatch' where id = o.id;
    perform flow.wh_audit(p_actor, 'no_decoration_to_dispatch', 'order', o.order_ref, jsonb_build_object('order_status', 'ready_for_production'), jsonb_build_object('order_status', 'ready_for_dispatch'), 'no decorations on the order');
    n := n + 1;
  end loop;
  return n;
end $$;

-- the hourly facts read also sends nothing-to-decorate orders to dispatch (patched in place)
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('flow.order_facts_ingest(jsonb,text)'::regprocedure);
  v_new := replace(v_def, $a$  update flow.flow_runs set status = 'success'$a$, $b$  perform flow.skip_decoration_sweep('system');
  update flow.flow_runs set status = 'success'$b$);
  if v_new = v_def then raise exception 'order_facts_ingest: the line to patch was not found'; end if;
  execute v_new;
end $$;

-- 3. Wrappers and grants ---------------------------------------------------------------------------------------------------------
create or replace function public.flow_pp_mark_packed(p_order uuid, p_actor text) returns jsonb language sql security definer set search_path = flow, public as $$ select flow.pp_mark_packed(p_order, p_actor) $$;
create or replace function public.flow_pp_undo(p_order uuid, p_reason text, p_actor text) returns jsonb language sql security definer set search_path = flow, public as $$ select flow.pp_undo(p_order, p_reason, p_actor) $$;

do $$
declare f text;
begin
  foreach f in array array['public.flow_pp_mark_packed(uuid,text)', 'public.flow_pp_undo(uuid,text,text)']
  loop execute format('revoke all on function %s from public, anon, authenticated', f); execute format('grant execute on function %s to service_role', f); end loop;
  foreach f in array array['flow.pp_needed(uuid)', 'flow.pp_pending(flow.orders)', 'flow.pp_mark_packed(uuid,text)', 'flow.pp_undo(uuid,text,text)', 'flow.skip_decoration_sweep(text)']
  loop execute format('revoke all on function %s from public, anon, authenticated', f); end loop;
  revoke all on public.ui_person_packing from public, anon; grant select on public.ui_person_packing to authenticated;
end $$;
