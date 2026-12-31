-- Check the shelf. When DecoNetwork's own count says the garments are in stock it takes them for the order straight away, so Flow never buys them. If that count is wrong,
-- nobody finds out until the job reaches the machine. Flow now asks someone to look, and "it isn't there" stops the job and puts the order on the buying list.
-- Nothing is written to DecoNetwork and nobody is notified.
alter table flow.orders
  add column if not exists waited_for_stock_at timestamptz,   -- the first time DecoNetwork said this order was waiting for stock: such an order has been bought for, so it is never asked about
  add column if not exists shelf_checked_at timestamptz, add column if not exists shelf_checked_by text,
  add column if not exists shelf_missing_at timestamptz, add column if not exists shelf_missing_by text;

update flow.orders o set waited_for_stock_at = coalesce((select min(d.created_at) from flow.allocation_decisions d where d.order_id = o.id), now())
where o.is_active and o.waited_for_stock_at is null
  and (exists (select 1 from flow.allocation_decisions d where d.order_id = o.id)   -- only orders waiting for stock ever get one
       or exists (select 1 from flow.deco_status_map m where m.code = o.deco_status and m.maps_to = 'awaiting_stock'));

-- Remembers that an order waited, and keeps "it isn't there" in place while DecoNetwork carries on saying the stock is in (its hourly read writes that back every time).
-- The answer is cleared once DecoNetwork says it is waiting for stock, or the order is made, sent or closed: from then on it is handled as usual. A hold leaves it alone.
create or replace function flow.orders_shelf_keep() returns trigger language plpgsql set search_path = flow, public as $$
declare v_to text := (select m.maps_to::text from flow.deco_status_map m where m.code = new.deco_status);
begin
  if v_to = 'awaiting_stock' and new.waited_for_stock_at is null then new.waited_for_stock_at := now(); end if;
  if new.shelf_missing_at is null then return new; end if;
  if not new.is_active or v_to is null or v_to in ('awaiting_stock', 'ready_for_dispatch', 'dispatched') or new.order_status in ('in_production', 'quality_check', 'ready_for_dispatch', 'dispatched') then
    new.shelf_missing_at := null; new.shelf_missing_by := null; return new;
  end if;
  new.stock_secured := false;
  if new.order_status in ('stock_allocated', 'ready_for_production') then new.order_status := 'awaiting_stock'; end if;
  return new;
end $$;
drop trigger if exists orders_shelf_keep on flow.orders;
create trigger orders_shelf_keep before insert or update on flow.orders for each row execute function flow.orders_shelf_keep();   -- runs after orders_made_keep and orders_release_keep

-- Is there still time to look? Only before anything has been started, sent to a decorator or packed.
create or replace function flow.shelf_open(o flow.orders) returns boolean language sql stable set search_path = flow, public as $$
  select o.is_active and o.shipped_at is null and o.waited_for_stock_at is null and o.released_at is null
    and exists (select 1 from flow.deco_status_map m where m.code = o.deco_status and m.maps_to = 'ready_for_production')
    and (o.order_status = 'ready_for_production' or (o.order_status = 'ready_for_dispatch' and o.status_reason like 'Nothing to decorate%'))
    and exists (select 1 from flow.order_lines l where l.order_id = o.id and l.is_active and l.sku is not null and l.qty_required > l.qty_produced)
    and not exists (select 1 from flow.job_steps s where s.order_id = o.id and s.started_at is not null)
    and not exists (select 1 from flow.tp_movement_items i join flow.tp_movements m on m.id = i.movement_id where i.order_id = o.id and m.status::text <> 'cancelled')
    and not exists (select 1 from flow.dispatch_parcels p where p.order_id = o.id and p.status <> 'cancelled')
$$;

-- check = nobody has looked yet, found = someone looked and it is there, missing = it is not there and has to be bought.
create or replace view public.ui_shelf_check with (security_invoker = true) as
select o.id as order_id, o.order_ref, case when o.shelf_missing_at is not null then 'missing' when o.shelf_checked_at is not null then 'found' else 'check' end as state,
       coalesce(o.shelf_missing_at, o.shelf_checked_at) as answered_at
from flow.orders o
where o.is_active and flow.is_member() and (o.shelf_missing_at is not null or flow.shelf_open(o));

create or replace function public.shelf_answer(p_order uuid, p_there boolean) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare o flow.orders; c_why constant text := 'not on the shelf, it has to be bought';
begin
  if not flow.has_role('admin', 'manager', 'production', 'warehouse') then return jsonb_build_object('ok', false, 'error', 'Your login can look but not answer this.'); end if;
  if p_there is null then return jsonb_build_object('ok', false, 'error', 'Say whether it is there.'); end if;
  select * into o from flow.orders where id = p_order and is_active for update;
  if o.id is null then return jsonb_build_object('ok', false, 'error', 'Order not found.'); end if;
  if o.shelf_missing_at is null and not flow.shelf_open(o) then return jsonb_build_object('ok', false, 'error', 'This order has already moved on, so there is nothing to check.'); end if;
  if o.shelf_missing_at is not null and not p_there then return jsonb_build_object('ok', true, 'order_ref', o.order_ref, 'state', 'missing'); end if;   -- two people pressed it
  if p_there then
    update flow.orders set shelf_checked_at = now(), shelf_checked_by = flow.po_actor(), shelf_missing_at = null, shelf_missing_by = null,
      stock_secured = case when o.shelf_missing_at is null then stock_secured else exists (select 1 from flow.deco_status_map m where m.code = o.deco_status and m.stock_secured) end,
      order_status = case when o.shelf_missing_at is not null and order_status = 'awaiting_stock' then 'ready_for_production'::flow.order_status else order_status end
    where id = p_order;
    update flow.job_steps set status = 'ready', blocked_reason = null where order_id = p_order and status = 'blocked' and blocked_reason = c_why;
  else
    update flow.orders set shelf_missing_at = now(), shelf_missing_by = flow.po_actor(), shelf_checked_at = null, shelf_checked_by = null,
      stock_secured = false, order_status = 'awaiting_stock', status_reason = null where id = p_order;
    update flow.job_steps set status = 'blocked', blocked_reason = c_why where order_id = p_order and status in ('pending', 'ready');   -- nobody can start it while the next plan is being worked out
  end if;
  perform flow.wh_audit(flow.po_actor(), case when p_there then 'shelf_found' else 'shelf_missing' end, 'order', o.order_ref, jsonb_build_object('order_status', o.order_status),
    jsonb_build_object('order_status', (select x.order_status from flow.orders x where x.id = p_order)), case when p_there then 'someone looked: it is there' else 'someone looked: it is not there' end);
  return jsonb_build_object('ok', true, 'order_ref', o.order_ref, 'state', case when p_there then 'found' else 'missing' end);
end $$;

-- The planner holds the order, and the buying lists include it even though DecoNetwork says its stock is in. A purchase order raised for it since still counts once it has been
-- received, so it is not bought twice while someone puts the delivery away. Patched in place from the live text; stops if a line is not found.
do $p$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('flow.scheduler_input()'::regprocedure);
  v_new := replace(v_def, $a$case when o.order_status = 'on_hold' then 'Held in ATAM_FLOW: '$a$, $b$case when o.shelf_missing_at is not null then 'not on the shelf, it has to be bought' when o.order_status = 'on_hold' then 'Held in ATAM_FLOW: '$b$);
  if v_new = v_def then raise exception 'scheduler_input: the hold rule was not found, nothing changed'; end if;
  execute v_new;
  v_def := pg_get_functiondef('flow.po_requirements(uuid[])'::regprocedure);
  v_new := replace(v_def, $a$where m.code = o.deco_status and m.maps_to = 'awaiting_stock')$a$, $b$where m.code = o.deco_status and (m.maps_to = 'awaiting_stock' or o.shelf_missing_at is not null))$b$);
  if v_new = v_def then raise exception 'po_requirements: the status rule was not found, nothing changed'; end if;
  v_def := v_new;
  v_new := replace(v_def, $a$coalesce(p.po_status::text, 'open') not in ('cancelled','closed','received'))$a$, $b$(coalesce(p.po_status::text, 'open') not in ('cancelled','closed','received') or (p.po_status::text in ('received','closed') and p.created_at >= o.shelf_missing_at)))$b$);
  if v_new = v_def then raise exception 'po_requirements: the purchase order rule was not found, nothing changed'; end if;
  execute v_new;
  v_def := pg_get_viewdef('flow.v_shortages'::regclass);
  v_new := replace(v_def, $a$(m.maps_to = 'awaiting_stock'::flow.order_status)$a$, $b$((m.maps_to = 'awaiting_stock'::flow.order_status) OR (o.shelf_missing_at IS NOT NULL))$b$);
  if v_new = v_def then raise exception 'v_shortages: the status rule was not found, nothing changed'; end if;
  execute 'create or replace view flow.v_shortages with (security_invoker = true) as ' || v_new;
  v_def := pg_get_viewdef('public.ui_order_buying'::regclass);
  v_new := replace(v_def, $a$WHEN (l.needed > l.on_hand) THEN 'requires_po'::text$a$, $b$WHEN (o.shelf_missing_at IS NOT NULL) THEN 'awaiting'::text WHEN (l.needed > l.on_hand) THEN 'requires_po'::text$b$);
  if v_new = v_def then raise exception 'ui_order_buying: the last rule was not found, nothing changed'; end if;
  execute 'create or replace view public.ui_order_buying with (security_invoker = true) as ' || v_new;
end $p$;

do $g$ begin
  revoke all on function public.shelf_answer(uuid, boolean), flow.shelf_open(flow.orders) from public, anon;
  grant execute on function public.shelf_answer(uuid, boolean), flow.shelf_open(flow.orders) to authenticated;
  revoke all on public.ui_shelf_check from public, anon;
  grant select on public.ui_shelf_check to authenticated;
end $g$;
