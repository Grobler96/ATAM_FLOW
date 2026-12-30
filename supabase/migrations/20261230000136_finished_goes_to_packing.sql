-- Finishing the last job on an order in Flow now moves the order to packing. Before this only DecoNetwork could do it, so an order finished on My machine never reached Pack and send.

-- Every method still to be made on the order, how many are needed and how many have been finished in Flow. Garments DecoNetwork already counts as produced are left out.
create or replace function flow.order_made_lines(p_order uuid) returns table (method text, needed int, finished boolean, made int, step_id uuid)
language sql stable security definer set search_path = flow, public as $$
  select n.method, n.needed, coalesce(js.status = 'complete', false), case when js.status = 'complete' then coalesce(js.units_done, js.units, 0) else 0 end, js.id
  from (select m.method, sum(greatest(l.qty_required - l.qty_produced, 0))::int as needed
        from flow.order_lines l cross join lateral unnest(l.decoration_methods) m(method)
        where l.order_id = p_order and l.is_active and l.qty_required > l.qty_produced group by 1) n
  left join flow.job_steps js on js.order_id = p_order and js.method_code = n.method $$;

-- Made in Flow: at least one job was finished here, nothing is left to start or finish, and none of it is out with a decorator.
create or replace function flow.order_made(p_order uuid) returns boolean
language sql stable security definer set search_path = flow, public as $$
  select exists (select 1 from flow.job_steps s where s.order_id = p_order and s.status = 'complete')
     and not exists (select 1 from flow.job_steps s where s.order_id = p_order and s.status = 'in_progress')
     and not exists (select 1 from flow.order_made_lines(p_order) x where not x.finished)
     and not exists (select 1 from flow.production_routes r where r.order_id = p_order and r.kind = 'third_party' and r.route_status = 'confirmed') $$;

-- What was finished short, or added to the order afterwards, in plain words. Empty when all of it is made, or when DecoNetwork says production is complete.
create or replace function flow.order_made_short(p_order uuid) returns text
language sql stable security definer set search_path = flow, public as $$
  select string_agg(case when x.finished then format('Only %s of %s are made (%s)', x.made, x.needed, replace(x.method, '_', ' '))
                              || coalesce('. Reason given: ' || (select t.note from flow.job_time_log t where t.step_id = x.step_id and t.event = 'finish' order by t.at desc limit 1), '')
                         else format('The %s has not been made yet', replace(x.method, '_', ' ')) end, '; ' order by x.method)
  from flow.order_made_lines(p_order) x join flow.orders o on o.id = p_order
  where o.deco_status is distinct from 2 and x.made < x.needed
    and exists (select 1 from flow.job_steps s where s.order_id = p_order and s.status = 'complete') $$;

create or replace function flow.order_made_move(p_order uuid, p_actor text default 'Flow') returns boolean
language plpgsql security definer set search_path = flow, public as $$
declare o flow.orders;
begin
  select * into o from flow.orders where id = p_order for update;
  if o.id is null or not o.is_active or o.shipped_at is not null or o.order_status not in ('awaiting_stock', 'stock_allocated', 'ready_for_production', 'in_production') or not flow.order_made(p_order) then return false; end if;
  update flow.orders set order_status = 'ready_for_dispatch', status_reason = 'Finished in Flow: ready to pack' where id = p_order;
  perform flow.wh_audit(p_actor, 'made_to_dispatch', 'order', o.order_ref, jsonb_build_object('order_status', o.order_status), jsonb_build_object('order_status', 'ready_for_dispatch'), 'every job on the order is finished');
  return true;
end $$;

create or replace function flow.job_steps_made() returns trigger language plpgsql security definer set search_path = flow, public as $$
begin perform flow.order_made_move(new.order_id); return null; end $$;
drop trigger if exists job_steps_made on flow.job_steps;
create trigger job_steps_made after update of status on flow.job_steps for each row when (new.status = 'complete' and old.status is distinct from 'complete') execute function flow.job_steps_made();

-- An order made in Flow stays made: a later change of status in DecoNetwork, or coming off hold, must not put it back in the queue to be made.
create or replace function flow.orders_made_keep() returns trigger language plpgsql security definer set search_path = flow, public as $$
begin
  if flow.order_made(new.id) then new.order_status := 'ready_for_dispatch'; new.status_reason := 'Finished in Flow: ready to pack'; end if;
  return new;
end $$;
drop trigger if exists orders_made_keep on flow.orders;
create trigger orders_made_keep before update of order_status on flow.orders for each row
  when (new.is_active and new.shipped_at is null and new.order_status is distinct from old.order_status and new.order_status in ('awaiting_stock', 'stock_allocated', 'ready_for_production', 'in_production')) execute function flow.orders_made_keep();

-- As before, plus: an order finished short says so and waits for a manager.
create or replace function flow.dispatch_state(p_order uuid) returns jsonb
language plpgsql stable security definer set search_path = flow, public as $$
declare o flow.orders; chk jsonb; exc jsonb; v_routed int; v_ready int; v_can boolean; v_partial boolean := false; v_block jsonb := '[]'::jsonb; e jsonb; a jsonb; v_short text;
begin
  if auth.uid() is not null and not flow.is_member() then return null; end if;
  select * into o from flow.orders where id = p_order; if o.id is null then return null; end if;
  a := flow.dispatch_address(p_order);
  chk := flow.order_completion_check(p_order); exc := flow.order_blocking_exceptions(p_order, 'dispatch');
  v_routed := coalesce((chk->>'routed_units')::int, 0); v_ready := coalesce((chk->>'ready_units')::int, 0);
  if v_routed > 0 then
    v_can := coalesce((chk->>'can_dispatch_partial')::boolean, false); v_partial := v_can and not coalesce((chk->>'can_dispatch_all')::boolean, false);
    if coalesce((chk->>'open_discrepancies')::int, 0) > 0 then v_block := v_block || to_jsonb(format('%s open discrepancy record(s) with a decorator', (chk->>'open_discrepancies')::int)); end if;
    if v_ready = 0 then
      v_block := v_block || to_jsonb(format('No checked units are waiting to go out yet (%s unit(s) still with a decorator, %s back but not yet checked)', coalesce((chk->>'with_producer_units')::int, 0), coalesce((chk->>'unchecked_units')::int, 0)));
    end if;
  else
    v_can := o.order_status = 'ready_for_dispatch' and jsonb_array_length(exc) = 0;
    if o.order_status <> 'ready_for_dispatch' then v_block := v_block || to_jsonb(format('The order is "%s", not ready for dispatch yet', replace(o.order_status::text, '_', ' ')));
    else v_short := flow.order_made_short(p_order); if v_short is not null then v_block := v_block || to_jsonb(v_short); end if; end if;
  end if;
  if flow.pp_pending(o) then v_block := v_block || to_jsonb('Needs person packing first: mark it packed on the Production board'::text); end if;
  for e in select * from jsonb_array_elements(exc) loop v_block := v_block || to_jsonb(coalesce(e->>'description', e->>'exc_ref')); end loop;
  if o.shipped_at is not null then v_can := false; v_block := v_block || to_jsonb('DecoNetwork already shows this order as shipped'::text); end if;
  return jsonb_build_object('can_pack', v_can and jsonb_array_length(v_block) = 0, 'partial', v_partial, 'blockers', v_block,
    'ready_units', v_ready, 'routed_units', v_routed, 'with_producer_units', coalesce((chk->>'with_producer_units')::int, 0), 'unchecked_units', coalesce((chk->>'unchecked_units')::int, 0),
    'ship_to', a->'ship_to', 'shipping_method', a->'shipping_method', 'ship_country', a->'ship_country', 'customer_po', a->'customer_po', 'is_collection', a->'is_collection');
end $$;

revoke all on function flow.order_made_lines(uuid), flow.order_made(uuid), flow.order_made_short(uuid), flow.order_made_move(uuid, text), flow.job_steps_made(), flow.orders_made_keep() from public, anon, authenticated;

-- Orders already finished in Flow and still waiting.
select flow.order_made_move(o.id) from flow.orders o where o.is_active and o.shipped_at is null and exists (select 1 from flow.job_steps s where s.order_id = o.id and s.status = 'complete');
