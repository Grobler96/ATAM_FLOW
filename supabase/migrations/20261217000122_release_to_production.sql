-- Release to production: a manager or admin can take an order out of Awaiting stock by hand when DecoNetwork still says it is waiting
-- (for example the stock is in hand, or the purchase order has been dealt with). Nothing is written back to DecoNetwork.
-- The release sticks while DecoNetwork still says "awaiting"; once DecoNetwork moves the order on, DecoNetwork is in charge again.
alter table flow.orders add column if not exists released_at timestamptz, add column if not exists released_by text, add column if not exists release_reason text;

-- While released and DecoNetwork still says awaiting: the stock counts as secured (so it drops off the buying lists) and the order stays Ready to produce,
-- even though the hourly DecoNetwork read keeps writing "awaiting". When DecoNetwork says anything else, the release is cleared.
create or replace function flow.orders_release_keep() returns trigger language plpgsql set search_path = flow, public as $$
begin
  if new.released_at is null then return new; end if;
  if exists (select 1 from flow.deco_status_map m where m.code = new.deco_status and m.maps_to = 'awaiting_stock') then
    new.stock_secured := true;
    if new.order_status in ('awaiting_stock', 'stock_allocated') then new.order_status := 'ready_for_production'; end if;
  else
    new.released_at := null; new.released_by := null; new.release_reason := null;
  end if;
  return new;
end $$;
drop trigger if exists orders_release_keep on flow.orders;
create trigger orders_release_keep before update on flow.orders for each row execute function flow.orders_release_keep();

-- The planner must not hold a released order for "awaiting stock" (it still holds for hold and awaiting artwork).
do $p$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('flow.scheduler_input()'::regprocedure);
  v_new := replace(v_def, $a$where m.code = o.deco_status and m.blocks_production)$a$, $b$where m.code = o.deco_status and m.blocks_production and not (o.released_at is not null and m.maps_to = 'awaiting_stock'))$b$);
  if v_new = v_def then raise exception 'scheduler_input: the hold rule was not found, nothing changed'; end if;
  execute v_new;
end $p$;

create or replace function public.order_release_to_production(p_order uuid, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare o flow.orders; v_r text := coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'Released by hand');
begin
  if not flow.has_role('admin', 'manager') then return jsonb_build_object('ok', false, 'error', 'Only a manager or admin can release an order to production.'); end if;
  select * into o from flow.orders where id = p_order and is_active;
  if o.id is null then return jsonb_build_object('ok', false, 'error', 'Order not found.'); end if;
  if o.released_at is not null then return jsonb_build_object('ok', false, 'error', 'This order has already been released.'); end if;
  if o.order_status not in ('awaiting_stock', 'stock_allocated') then return jsonb_build_object('ok', false, 'error', 'This order is not in Awaiting stock, so there is nothing to release.'); end if;
  if not exists (select 1 from flow.deco_status_map m where m.code = o.deco_status and m.maps_to = 'awaiting_stock') then return jsonb_build_object('ok', false, 'error', 'DecoNetwork does not say this order is waiting for stock, so there is nothing to release.'); end if;
  update flow.orders set released_at = now(), released_by = flow.po_actor(), release_reason = v_r, stock_secured = true, order_status = 'ready_for_production' where id = p_order;
  perform flow.wh_audit(flow.po_actor(), 'order_released_to_production', 'order', o.order_ref, jsonb_build_object('order_status', o.order_status, 'deco_status', o.deco_status), jsonb_build_object('order_status', 'ready_for_production'), v_r);
  return jsonb_build_object('ok', true, 'order_ref', o.order_ref);
end $$;

-- Put it back to Awaiting stock (a reason is needed). Not possible once a job on the order has been started.
create or replace function public.order_unrelease(p_order uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare o flow.orders;
begin
  if not flow.has_role('admin', 'manager') then return jsonb_build_object('ok', false, 'error', 'Only a manager or admin can put an order back.'); end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then return jsonb_build_object('ok', false, 'error', 'Say why it is going back (at least a few words).'); end if;
  select * into o from flow.orders where id = p_order and is_active;
  if o.id is null then return jsonb_build_object('ok', false, 'error', 'Order not found.'); end if;
  if o.released_at is null then return jsonb_build_object('ok', false, 'error', 'This order was not released by hand.'); end if;
  if exists (select 1 from flow.job_steps s where s.order_id = p_order and s.started_at is not null) then return jsonb_build_object('ok', false, 'error', 'A job on this order has already been started, so it cannot go back to Awaiting stock.'); end if;
  update flow.orders set released_at = null, released_by = null, release_reason = null, stock_secured = false, order_status = 'awaiting_stock' where id = p_order;
  perform flow.wh_audit(flow.po_actor(), 'order_release_undone', 'order', o.order_ref, jsonb_build_object('order_status', o.order_status), jsonb_build_object('order_status', 'awaiting_stock'), btrim(p_reason));
  return jsonb_build_object('ok', true, 'order_ref', o.order_ref);
end $$;

-- What the order screen reads: which orders were released by hand, by whom and why.
create or replace view public.ui_order_release with (security_invoker = true) as
select o.id as order_id, o.released_at, o.released_by, o.release_reason
from flow.orders o where o.released_at is not null and flow.is_member();

do $g$ begin
  revoke all on function public.order_release_to_production(uuid, text), public.order_unrelease(uuid, text) from public, anon;
  grant execute on function public.order_release_to_production(uuid, text), public.order_unrelease(uuid, text) to authenticated;
  revoke all on public.ui_order_release from public, anon;
  grant select on public.ui_order_release to authenticated;
end $g$;
