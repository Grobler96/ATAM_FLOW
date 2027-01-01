-- Picking from stock (Daniel, 1 Jan 2027). The warehouse iPad lists the orders that use something we already have, says which bay each thing is in, and takes the answer:
-- got it, or so many are missing. An order that is only partly in stock is half picked and waits for the rest.
--
--   * waiting: DecoNetwork says the order is waiting for stock, and some of it is on our shelf. What is picked is reserved for the order, so only the rest is bought.
--   * taken:   DecoNetwork took the stock the moment the order was placed (the orders "Check the shelf" asks about). Picking answers that question too. If some are missing, the
--              job stops and only the missing ones go on the buying list.
--   * When a picker finds fewer than the count says, nothing more is promised from that count until the count changes. The count itself belongs to DecoNetwork: a person puts it right.
-- Nothing is written to DecoNetwork and nobody is notified.

create table flow.stock_picks (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references flow.orders(id) on delete cascade, kind text not null check (kind in ('waiting', 'taken')),
  picked_by text not null, picked_at timestamptz not null default clock_timestamp(), undone_at timestamptz, undone_by text);
create index stock_picks_order on flow.stock_picks (order_id) where undone_at is null;
create table flow.stock_pick_lines (
  id uuid primary key default gen_random_uuid(), pick_id uuid not null references flow.stock_picks(id) on delete cascade, order_line_id uuid not null references flow.order_lines(id) on delete cascade, sku text not null,
  qty_asked int not null check (qty_asked > 0), qty_picked int not null check (qty_picked between 0 and qty_asked), bay text, count_seen int not null);   -- count_seen: what the count said at the time
create index stock_pick_lines_pick on flow.stock_pick_lines (pick_id);
create index stock_pick_lines_line on flow.stock_pick_lines (order_line_id);
create index stock_pick_lines_sku on flow.stock_pick_lines (sku);
alter table flow.stock_picks enable row level security; alter table flow.stock_pick_lines enable row level security;
revoke all on flow.stock_picks, flow.stock_pick_lines from public, anon, authenticated;
grant all on flow.stock_picks, flow.stock_pick_lines to service_role;
-- The team can read them. Only the functions below write to them.
grant select on flow.stock_picks, flow.stock_pick_lines to authenticated;
create policy member_read on flow.stock_picks for select to authenticated using ((select flow.is_member()));
create policy member_read on flow.stock_pick_lines for select to authenticated using ((select flow.is_member()));

-- 1. Working things out ---------------------------------------------------------------------------------------------------------------------------
-- These run with the rights of whoever asks, so the usual row rules decide who sees anything.
-- Picked for an order DecoNetwork had already taken the stock for, while some of it is still missing. There is no count left to reserve it from, so the pick itself is the record.
create function flow.picked_off_shelf(p_line uuid) returns int language sql stable set search_path = flow, public as $$
  select coalesce(sum(l.qty_picked), 0)::int from flow.stock_pick_lines l join flow.stock_picks p on p.id = l.pick_id and p.undone_at is null and p.kind = 'taken'
  join flow.orders o on o.id = p.order_id and o.shelf_missing_at is not null where l.order_line_id = p_line $$;
-- Did the last picker find fewer than they needed, with the count unchanged since?
create function flow.stock_doubted(p_stock uuid) returns boolean language sql stable set search_path = flow, public as $$
  select coalesce((select x.short > 0 and x.count_seen = s.qty_on_hand + s.qty_pending_receipt
    from (select sum(l.qty_asked - l.qty_picked) as short, max(l.count_seen) as count_seen from flow.stock_pick_lines l join flow.stock_picks p on p.id = l.pick_id
          where l.sku = s.sku and p.undone_at is null group by p.id, p.picked_at order by p.picked_at desc limit 1) x), false)
  from flow.stock_items s where s.id = p_stock $$;
-- What the stock engine may promise. Of a doubted count, only what somebody has already picked or set aside by hand is real.
create function flow.stock_usable(p_stock uuid) returns int language sql stable security definer set search_path = flow, public as $$
  select case when flow.stock_doubted(s.id) then least(greatest(s.qty_on_hand + s.qty_pending_receipt, 0), coalesce((select sum(a.qty) from flow.allocations a where a.stock_item_id = s.id and a.status = 'active' and a.source = 'on_hand' and a.is_manual), 0))::int
    else greatest(s.qty_on_hand + s.qty_pending_receipt, 0) end from flow.stock_items s where s.id = p_stock $$;

-- Garments the customer sent in are not ours to pick, and embroidery or printing bought from a decorator is work, not stock.
create function flow.is_shelf_item(p_sku text, p_name text) returns boolean language sql immutable as $$ select p_sku is not null and btrim(p_sku) !~* '^(emb|embroidery|print|dtf)$' and coalesce(p_name, '') !~* 'own (product )?supplied|own product' $$;

-- Every order line that can be picked now. Orders that are due first get the stock first; what the stock engine has set aside for an order stays with it.
create function flow.pick_lines() returns table (order_id uuid, order_line_id uuid, kind text, sku text, stock_item_id uuid, qty int, should_be int)
language sql stable set search_path = flow, public as $$
  with w as (
    select o.id as oid, l.id as lid, l.sku, s.id as sid, o.due_date, o.order_ref, s.qty_on_hand + s.qty_pending_receipt as cap,
      coalesce((select sum(a.qty) from flow.allocations a where a.order_line_id = l.id and a.status = 'active' and a.source = 'on_hand' and not a.is_manual), 0)::int as own,
      greatest(l.qty_required - l.qty_produced, 0)
        - coalesce((select sum(a.qty) from flow.allocations a where a.order_line_id = l.id and a.status = 'active' and a.source = 'on_hand' and a.is_manual), 0)
        - greatest(coalesce((select sum(a.qty) from flow.allocations a where a.order_line_id = l.id and a.status = 'active' and a.source = 'incoming_po'), 0),
                   coalesce((select sum(x.qty) from flow.po_line_sources x join flow.po_lines pl on pl.id = x.po_line_id and pl.removed_at is null join flow.purchase_orders p on p.id = pl.po_id
                             where x.order_line_id = l.id and coalesce(p.po_status::text, 'open') <> 'cancelled'), 0)) as need
    from flow.orders o join flow.deco_status_map m on m.code = o.deco_status and m.maps_to = 'awaiting_stock'
    join flow.order_lines l on l.order_id = o.id and l.is_active and l.qty_required > l.qty_produced join flow.stock_items s on s.sku = l.sku
    where o.is_active and not o.stock_secured and o.order_status in ('awaiting_stock', 'stock_allocated') and s.qty_on_hand + s.qty_pending_receipt > 0
      and flow.is_shelf_item(l.sku, l.product_name) and not flow.stock_doubted(s.id)
  ), r as (
    select w.*, greatest(w.need - w.own, 0) as more, coalesce(x.by_hand, 0)::int as by_hand, greatest(w.cap - coalesce(x.held, 0), 0) as free,
      coalesce(sum(greatest(w.need - w.own, 0)) over (partition by w.sid order by w.due_date nulls last, w.order_ref, w.lid rows between unbounded preceding and 1 preceding), 0) as before
    from w left join (select a.stock_item_id, sum(a.qty) as held, sum(a.qty) filter (where a.is_manual) as by_hand from flow.allocations a where a.status = 'active' and a.source = 'on_hand' group by 1) x on x.stock_item_id = w.sid
  ), q as (select r.*, (least(r.own, greatest(r.need, 0)) + least(r.more, greatest(r.free - r.before, 0)))::int as n from r)
  select q.oid, q.lid, 'waiting', q.sku, q.sid, q.n, greatest(q.cap - q.by_hand, 0) from q where q.n > 0
  union all
  select o.id, l.id, 'taken', l.sku, s.id, (l.qty_required - l.qty_produced)::int, null
  from flow.orders o join flow.order_lines l on l.order_id = o.id and l.is_active and l.qty_required > l.qty_produced join flow.stock_items s on s.sku = l.sku
  where o.is_active and o.shelf_missing_at is null and flow.shelf_open(o) and flow.is_shelf_item(l.sku, l.product_name)
    and not exists (select 1 from flow.stock_picks p where p.order_id = o.id and p.undone_at is null) $$;

-- Orders that have been picked from, and what they still wait for.
create function flow.pick_state() returns table (order_id uuid, kind text, picked int, missing int, to_come int, picked_at timestamptz, can_undo boolean, items jsonb)
language sql stable set search_path = flow, public as $$
  select o.id, last.kind, t.picked, t.missing,
    case when last.kind = 'taken' then case when o.shelf_missing_at is null then 0 else t.missing end
         when o.stock_secured then 0 else greatest((select sum(greatest(l.qty_required - l.qty_produced, 0)) from flow.order_lines l where l.order_id = o.id and l.is_active)
           - coalesce((select sum(a.qty) from flow.allocations a where a.order_id = o.id and a.status = 'active' and a.source = 'on_hand'), 0), 0)::int end,
    last.picked_at,
    not exists (select 1 from flow.job_steps s where s.order_id = o.id and s.started_at is not null)
      and case when last.kind = 'waiting' then not o.stock_secured else o.shelf_missing_at is not null or flow.shelf_open(o) end,
    t.items
  from flow.orders o
  join lateral (select p.kind, p.picked_at from flow.stock_picks p where p.order_id = o.id and p.undone_at is null order by p.picked_at desc limit 1) last on true
  join lateral (select sum(g.picked)::int as picked, sum(g.short)::int as missing, jsonb_agg(jsonb_build_object('sku', g.sku, 'product', g.product_name, 'type', g.garment_type, 'colour', g.colour, 'size', g.size, 'bay', g.bay, 'picked', g.picked, 'short', g.short) order by g.bay nulls last, g.product_name, g.sku) as items
    from (select l.sku, max(ol.product_name) as product_name, max(ol.garment_type) as garment_type, max(ol.colour) as colour, max(ol.size) as size, max(l.bay) as bay, sum(l.qty_picked) as picked, sum(l.qty_asked - l.qty_picked) as short
          from flow.stock_picks p join flow.stock_pick_lines l on l.pick_id = p.id join flow.order_lines ol on ol.id = l.order_line_id where p.order_id = o.id and p.undone_at is null group by l.sku) g) t on true
  where o.is_active and o.shipped_at is null and o.order_status <> 'dispatched' $$;

-- 2. What the iPad reads --------------------------------------------------------------------------------------------------------------------------
-- One row for each thing to pick for an order: the same item on several lines of an order is picked once.
create view public.ui_pick_list with (security_invoker = true) as
select o.id as order_id, o.order_ref, o.customer_name, o.due_date, flow.order_scope(o) as scope, o.decoration_methods, k.kind, k.sku, max(l.product_name) as product_name, max(l.garment_type) as garment_type, max(l.colour) as colour, max(l.size) as size,
  sum(k.qty)::int as qty, max(k.should_be)::int as should_be, max(s.storage_location) as bay, (select sum(greatest(x.qty_required - x.qty_produced, 0)) from flow.order_lines x where x.order_id = o.id and x.is_active)::int as order_units
from flow.pick_lines() k join flow.orders o on o.id = k.order_id join flow.order_lines l on l.id = k.order_line_id join flow.stock_items s on s.id = k.stock_item_id group by o.id, k.kind, k.sku;
create view public.ui_stock_picks with (security_invoker = true) as
select o.id as order_id, o.order_ref, o.customer_name, o.due_date, flow.order_scope(o) as scope, o.decoration_methods, k.kind, k.picked, k.missing, k.to_come, k.picked_at, k.can_undo, k.items from flow.pick_state() k join flow.orders o on o.id = k.order_id;
-- Counts a picker found to be wrong, for somebody to put right in DecoNetwork. One leaves the list when its count changes.
create function flow.wrong_counts() returns table (sku text, product_name text, colour text, size text, needed int, found int, count_says int, order_ref text, found_at timestamptz) language sql stable set search_path = flow, public as $$
  select distinct on (s.sku) s.sku, s.product_name, s.colour, s.size, x.needed, x.found, x.says, o.order_ref, x.picked_at
  from (select l.sku, p.order_id, p.picked_at, sum(l.qty_asked)::int as needed, sum(l.qty_picked)::int as found, max(l.count_seen) as says from flow.stock_picks p join flow.stock_pick_lines l on l.pick_id = p.id where p.undone_at is null group by l.sku, p.id) x
  join flow.stock_items s on s.sku = x.sku join flow.orders o on o.id = x.order_id where x.found < x.needed and x.says > 0 and flow.stock_doubted(s.id) order by s.sku, x.picked_at desc $$;
create view public.ui_wrong_counts with (security_invoker = true) as select * from flow.wrong_counts();

-- 3. What the iPad does ---------------------------------------------------------------------------------------------------------------------------
-- Where something is kept: racking, shelf, spot (A-A-1).
create function public.pick_set_bay(p_sku text, p_bay text) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v text := upper(regexp_replace(coalesce(p_bay, ''), '\s', '', 'g'));
begin
  if not flow.has_role('admin', 'manager', 'production', 'warehouse') then return jsonb_build_object('ok', false, 'error', 'Your login can look but not change bays.'); end if;
  if v !~ '^[A-Z]-[A-Z]-[1-9][0-9]?$' then return jsonb_build_object('ok', false, 'error', 'A bay looks like A-A-1: racking, shelf, spot.'); end if;
  return flow.wh_set_stock_location(p_sku, v, flow.po_actor());
end $$;

-- The pick for one order: p_items is [{"sku": "...", "asked": 4, "picked": 3}]. All of it is saved, or none of it.
create function public.pick_finish(p_order uuid, p_items jsonb) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare o flow.orders; v_kind text; v_pick uuid; v_now jsonb; i record; r record; a flow.allocations; v_left int; v_n int; v_short int := 0; v_got int := 0; j jsonb; v_who text := flow.po_actor();
begin
  if not flow.has_role('admin', 'manager', 'production', 'warehouse') then return jsonb_build_object('ok', false, 'error', 'Your login can look but not pick.'); end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then return jsonb_build_object('ok', false, 'error', 'Nothing was picked.'); end if;
  perform pg_advisory_xact_lock(hashtext('flow.apply_allocation'));   -- the stock engine waits, and so does a second picker
  select * into o from flow.orders where id = p_order and is_active for update;
  if o.id is null then return jsonb_build_object('ok', false, 'error', 'Order not found.'); end if;
  select min(k.kind), jsonb_agg(jsonb_build_object('order_line_id', k.order_line_id, 'sku', k.sku, 'stock_item_id', k.stock_item_id, 'qty', k.qty)) into v_kind, v_now from flow.pick_lines() k where k.order_id = p_order;
  -- The screen has to match what is there now: every item asked for, once, in the same number.
  if v_kind is null or exists (select 1 from (select n.sku, sum(n.qty) as qty from jsonb_to_recordset(v_now) as n(sku text, qty int) group by 1) n full join (select x.sku, count(*) as times, max(x.asked) as asked, max(x.picked) as picked from jsonb_to_recordset(p_items) as x(sku text, asked int, picked int) group by 1) x on x.sku = n.sku
      where n.sku is null or x.sku is null or x.times <> 1 or x.asked is distinct from n.qty or x.picked is null or x.picked < 0 or x.picked > x.asked) then
    return jsonb_build_object('ok', false, 'changed', true, 'error', 'This order has changed since you opened it. Check the list and finish it again.');
  end if;
  select sum(x.picked), sum(x.asked - x.picked) into v_got, v_short from jsonb_to_recordset(p_items) as x(sku text, asked int, picked int);
  if v_kind = 'taken' then
    j := public.shelf_answer(p_order, v_short = 0);
    if not coalesce((j->>'ok')::boolean, false) then return j; end if;
  end if;
  insert into flow.stock_picks (order_id, kind, picked_by) values (p_order, v_kind, v_who) returning id into v_pick;
  for i in select * from jsonb_to_recordset(p_items) as x(sku text, asked int, picked int) loop
    v_left := i.picked;
    for r in select n.*, s.qty_on_hand + s.qty_pending_receipt as says, s.storage_location from jsonb_to_recordset(v_now) as n(order_line_id uuid, sku text, stock_item_id uuid, qty int) join flow.stock_items s on s.id = n.stock_item_id where n.sku = i.sku order by n.order_line_id loop
      v_n := least(v_left, r.qty); v_left := v_left - v_n;
      insert into flow.stock_pick_lines (pick_id, order_line_id, sku, qty_asked, qty_picked, bay, count_seen) values (v_pick, r.order_line_id, r.sku, r.qty, v_n, r.storage_location, r.says);
      if v_kind = 'waiting' then
        for a in select * from flow.allocations where order_line_id = r.order_line_id and status = 'active' and source = 'on_hand' and not is_manual loop
          perform flow.release_allocation(a.id, v_who, 'picked from stock');
        end loop;
        if v_n > 0 then
          select * into a from flow.allocations where order_line_id = r.order_line_id and stock_item_id = r.stock_item_id and status = 'active' and source = 'on_hand';
          if a.id is null then insert into flow.allocations (order_id, order_line_id, stock_item_id, source, qty, status, is_manual, reason, created_by) values (p_order, r.order_line_id, r.stock_item_id, 'on_hand', v_n, 'active', true, 'Picked from stock', v_who) returning * into a;
          else update flow.allocations set qty = qty + v_n where id = a.id; end if;
          insert into flow.stock_movements (stock_item_id, movement_type, qty, ref_type, ref_id, note) values (r.stock_item_id, 'allocated', v_n, 'allocation', a.id::text, 'picked from stock');
        end if;
      end if;
    end loop;
  end loop;
  perform flow.wh_audit(v_who, 'stock_picked', 'order', o.order_ref, null, jsonb_build_object('picked', v_got, 'missing', v_short, 'items', p_items), null);
  j := null;
  if v_got > 0 then j := flow.wh_generate_label('pick', o.order_ref, v_who); end if;   -- nothing found, nothing to put a label on
  return jsonb_build_object('ok', true, 'order_ref', o.order_ref, 'picked', v_got, 'missing', v_short, 'label_code', j->>'label_code');
exception when check_violation then
  return jsonb_build_object('ok', false, 'changed', true, 'error', 'Somebody else has just taken some of that stock. Check the list and finish it again.');
end $$;

-- Takes the last pick of an order back, so it can be picked again.
create function public.pick_undo(p_order uuid) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare o flow.orders; p flow.stock_picks; l record; a flow.allocations; j jsonb; v_who text := flow.po_actor();
begin
  if not flow.has_role('admin', 'manager', 'production', 'warehouse') then return jsonb_build_object('ok', false, 'error', 'Your login can look but not pick.'); end if;
  perform pg_advisory_xact_lock(hashtext('flow.apply_allocation'));
  select * into o from flow.orders where id = p_order and is_active for update;
  select * into p from flow.stock_picks where order_id = p_order and undone_at is null order by picked_at desc limit 1;
  if o.id is null or p.id is null then return jsonb_build_object('ok', false, 'error', 'There is no pick to take back.'); end if;
  if not coalesce((select k.can_undo from flow.pick_state() k where k.order_id = p_order), false) then return jsonb_build_object('ok', false, 'error', 'This order has already moved on, so its pick stays as it is.'); end if;
  if p.kind = 'taken' then
    if o.shelf_missing_at is not null then
      j := public.shelf_answer(p_order, true);
      if not coalesce((j->>'ok')::boolean, false) then return j; end if;
    end if;
    update flow.orders set shelf_checked_at = null, shelf_checked_by = null where id = p_order;
  else
    for l in select * from flow.stock_pick_lines where pick_id = p.id and qty_picked > 0 loop
      select * into a from flow.allocations where order_line_id = l.order_line_id and status = 'active' and source = 'on_hand' and is_manual;
      if a.id is null then continue; end if;
      if a.qty <= l.qty_picked then perform flow.release_allocation(a.id, v_who, 'pick taken back');
      else
        update flow.allocations set qty = qty - l.qty_picked where id = a.id;
        insert into flow.stock_movements (stock_item_id, movement_type, qty, ref_type, ref_id, note) values (a.stock_item_id, 'released', -l.qty_picked, 'allocation', a.id::text, 'pick taken back');
      end if;
    end loop;
  end if;
  update flow.stock_picks set undone_at = now(), undone_by = v_who where id = p.id;
  perform flow.wh_audit(v_who, 'stock_pick_undone', 'order', o.order_ref, null, null, null);
  return jsonb_build_object('ok', true, 'order_ref', o.order_ref);
end $$;

-- 4. Keeping it true afterwards -------------------------------------------------------------------------------------------------------------------
-- Once DecoNetwork has taken the stock itself, or the order is closed, the reservation would count it twice. And somebody saying "it isn't there" about the whole order overrules its pick.
create function flow.orders_pick_keep() returns trigger language plpgsql security definer set search_path = flow, public as $$
declare a record;
begin
  if new.shelf_missing_at is not null and old.shelf_missing_at is null then update flow.stock_picks set undone_at = now(), undone_by = 'system' where order_id = new.id and kind = 'taken' and undone_at is null; end if;
  if (not new.is_active or exists (select 1 from flow.deco_status_map m where m.code = new.deco_status and m.stock_secured)) and (new.is_active, new.deco_status) is distinct from (old.is_active, old.deco_status) then
    for a in select x.id from flow.allocations x where x.order_id = new.id and x.status = 'active' and x.source = 'on_hand' and x.is_manual and exists (select 1 from flow.stock_picks p join flow.stock_pick_lines l on l.pick_id = p.id where p.order_id = new.id and p.kind = 'waiting' and p.undone_at is null and l.order_line_id = x.order_line_id) loop
      perform flow.release_allocation(a.id, 'system', 'DecoNetwork has taken the stock, or the order is closed');
    end loop;
  end if;
  return null;
end $$;
create trigger orders_pick_keep after update on flow.orders for each row execute function flow.orders_pick_keep();

-- 5. The buying list, the stock engine and the label ----------------------------------------------------------------------------------------------
-- What the pick label says once an order has been picked from. Before that it is the plain pick list it always was.
create function flow.pick_label_extra(p_order uuid) returns jsonb language sql stable security definer set search_path = flow, public as $$
  select coalesce((select jsonb_build_object('title', case when k.to_come > 0 then 'HALF PICKED' else 'PICKED' end, 'picked', k.picked, 'to_come', k.to_come, 'lines', k.items) from flow.pick_state() k where k.order_id = p_order and k.picked > 0), '{}'::jsonb) $$;

-- Patched in place from the live text; stops if a line is not found.
do $p$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('flow.po_requirements(uuid[])'::regprocedure);
  v_new := replace(v_def, $a$a.status = 'active' and a.source = 'on_hand'), 0)$a$, $b$a.status = 'active' and a.source = 'on_hand'), 0) - flow.picked_off_shelf(l.id)$b$);
  if v_new = v_def then raise exception 'po_requirements: the reserved rule was not found, nothing changed'; end if;
  execute v_new;
  v_def := pg_get_viewdef('flow.v_shortages'::regclass);
  v_new := replace(v_def, 'SELECT sum(a1.qty) AS reserved', 'SELECT (COALESCE(sum(a1.qty), 0) + flow.picked_off_shelf(l.id)) AS reserved');
  if v_new = v_def then raise exception 'v_shortages: the reserved rule was not found, nothing changed'; end if;
  execute 'create or replace view flow.v_shortages with (security_invoker = true) as ' || v_new;
  v_def := pg_get_viewdef('flow.v_order_line_alloc'::regclass);
  v_new := replace(v_def, 'COALESCE(a.on_hand, 0)', '(COALESCE(a.on_hand, 0) + flow.picked_off_shelf(ol.id))');
  if v_new = v_def then raise exception 'v_order_line_alloc: the reserved rule was not found, nothing changed'; end if;
  execute 'create or replace view flow.v_order_line_alloc with (security_invoker = true) as ' || v_new;
  v_def := pg_get_functiondef('flow.allocation_input()'::regprocedure);
  v_new := replace(v_def, 'greatest(s.qty_on_hand + s.qty_pending_receipt, 0)', 'flow.stock_usable(s.id)');
  if v_new = v_def then raise exception 'allocation_input: the stock rule was not found, nothing changed'; end if;
  execute v_new;
  v_def := pg_get_functiondef('flow.wh_label_payload(text,text)'::regprocedure);
  v_new := replace(v_def, $a$'bins', v_bins, 'lines', v_lines));$a$, $b$'bins', v_bins, 'lines', v_lines) || case when p_type = 'pick' then flow.pick_label_extra(o.id) else '{}'::jsonb end);$b$);
  if v_new = v_def then raise exception 'wh_label_payload: the order label was not found, nothing changed'; end if;
  execute v_new;
end $p$;

do $g$ begin
  revoke all on function flow.is_shelf_item(text, text), flow.picked_off_shelf(uuid), flow.stock_doubted(uuid), flow.stock_usable(uuid), flow.pick_lines(), flow.pick_state(), flow.wrong_counts(), flow.pick_label_extra(uuid), flow.orders_pick_keep(), public.pick_set_bay(text, text), public.pick_finish(uuid, jsonb), public.pick_undo(uuid) from public, anon;
  revoke all on function flow.stock_usable(uuid), flow.pick_label_extra(uuid), flow.orders_pick_keep() from authenticated;
  grant execute on function flow.is_shelf_item(text, text), flow.picked_off_shelf(uuid), flow.stock_doubted(uuid), flow.pick_lines(), flow.pick_state(), flow.wrong_counts(), public.pick_set_bay(text, text), public.pick_finish(uuid, jsonb), public.pick_undo(uuid) to authenticated;
  grant execute on function flow.picked_off_shelf(uuid), flow.stock_doubted(uuid), flow.stock_usable(uuid), flow.pick_lines(), flow.pick_state(), flow.wrong_counts(), flow.pick_label_extra(uuid) to service_role;
  revoke all on public.ui_pick_list, public.ui_stock_picks, public.ui_wrong_counts from public, anon;
  grant select on public.ui_pick_list, public.ui_stock_picks, public.ui_wrong_counts to authenticated;
end $g$;
