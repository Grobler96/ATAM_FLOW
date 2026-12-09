-- 9 Dec 2026 (Daniel): "break the link between deco and flow when it comes to PO stock ordering ... make it easy to reconnect".
--
-- One switch, setting 'purchasing.deco_link' {"enabled": true|false}. While enabled (the default, today's behaviour) purchase orders that come from DecoNetwork count as stock
-- on order. When disabled, only purchase orders raised in ATAM_FLOW (origin 'atam_flow') count: the allocation engine, the shortage list and the overdue-PO list ignore DecoNetwork
-- POs, so "requires PO" / "awaiting stock" is decided by what Flow has ordered. Nothing is deleted or changed on the DecoNetwork POs, so switching back on reconnects them at once.
-- Allocations already reserved against a DecoNetwork PO are released by the next allocation run once the link is off (and re-made once it is back on).
-- Switch it from the dashboard (Purchasing, admin and manager) or with flow.set_deco_po_link(enabled, actor) as the service role; every change is audited.

insert into flow.flow_settings (key, value) values ('purchasing.deco_link', '{"enabled": true}'::jsonb) on conflict (key) do nothing;

create or replace function flow.deco_link_on() returns boolean language sql stable set search_path = flow, public as $$
  select coalesce((select (value->>'enabled')::boolean from flow.flow_settings where key = 'purchasing.deco_link'), true)
$$;
-- does a purchase order of this origin count as stock on order?
create or replace function flow.po_counts(p_origin text) returns boolean language sql stable set search_path = flow, public as $$
  select p_origin = 'atam_flow' or flow.deco_link_on()
$$;

create or replace function flow.set_deco_po_link(p_enabled boolean, p_actor text) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare v_before boolean := flow.deco_link_on();
begin
  if auth.uid() is not null and not flow.has_role('admin', 'manager') then return jsonb_build_object('ok', false, 'error', 'only an admin or manager can change this'); end if;
  if p_enabled is null then return jsonb_build_object('ok', false, 'error', 'enabled must be true or false'); end if;
  insert into flow.flow_settings (key, value) values ('purchasing.deco_link', jsonb_build_object('enabled', p_enabled))
    on conflict (key) do update set value = excluded.value;
  insert into flow.audit_log (actor, action, entity, entity_id, before, after, reason)
    values (coalesce(p_actor, 'unknown'), case when p_enabled then 'deco_po_link_on' else 'deco_po_link_off' end, 'setting', 'purchasing.deco_link',
            jsonb_build_object('enabled', v_before), jsonb_build_object('enabled', p_enabled), 'PO stock ordering link between DecoNetwork and ATAM_FLOW');
  return jsonb_build_object('ok', true, 'enabled', p_enabled, 'changed', v_before is distinct from p_enabled);
end $$;
revoke all on function flow.set_deco_po_link(boolean, text) from public, anon;
revoke all on function flow.set_deco_po_link(boolean, text) from authenticated;
grant execute on function flow.set_deco_po_link(boolean, text) to service_role;

create or replace function flow.allocation_input() returns jsonb
language sql stable security definer set search_path = flow, public as $$
  with demand as (
    select o.* from flow.orders o
    join flow.deco_status_map m on m.code = o.deco_status and m.maps_to = 'awaiting_stock'
    where o.is_active and not o.stock_secured and o.order_status in ('awaiting_stock','stock_allocated')
  ), dl as (
    select l.*, greatest(l.qty_required - l.qty_produced, 0) as need from flow.order_lines l
    join demand d on d.id = l.order_id
    where l.is_active and l.sku is not null and l.qty_required - l.qty_produced > 0
  ), skus as (select distinct sku from dl)
  select jsonb_build_object(
    'now', now(), 'today', (now() at time zone 'Europe/London')::date,
    'settings', jsonb_build_object(
      'weights', coalesce((select value from flow.flow_settings where key = 'allocation.weights'), '{}'::jsonb),
      'thresholds', coalesce((select value from flow.flow_settings where key = 'allocation.thresholds'), '{}'::jsonb)),
    'active_methods', coalesce((select jsonb_agg(distinct method_code) from flow.machines where is_active), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'order_ref', d.order_ref, 'customer', d.customer_name,
        'due_date', (d.due_date at time zone 'Europe/London')::date, 'order_date', d.order_date, 'priority', d.priority, 'is_vip', d.is_vip,
        'order_value', d.order_value, 'methods', d.decoration_methods, 'deco_status', d.deco_status,
        'lines', (select jsonb_agg(jsonb_build_object('id', x.id, 'sku', x.sku, 'need', x.need, 'product_name', x.product_name, 'colour', x.colour,
                  'size', x.size, 'stitches_per_piece', x.stitches_per_piece) order by x.sku, x.size) from dl x where x.order_id = d.id))
        order by d.order_ref) from demand d where exists (select 1 from dl where dl.order_id = d.id)), '[]'::jsonb),
    'stock', coalesce((select jsonb_agg(jsonb_build_object('sku', s.sku, 'on_hand', greatest(s.qty_on_hand + s.qty_pending_receipt, 0))) from flow.stock_items s where s.sku in (select sku from skus)), '[]'::jsonb),
    'incoming', coalesce((select jsonb_agg(jsonb_build_object('po_line_id', pl.id, 'po_number', coalesce(p.af_po_ref, p.po_number), 'supplier', p.supplier, 'sku', pl.sku,
        'outstanding', pl.qty_outstanding_eff, 'expected_date', coalesce(pl.replacement_expected_date, pl.expected_date, (p.expected_date at time zone 'Europe/London')::date)))
        from flow.po_lines pl join flow.purchase_orders p on p.id = pl.po_id and p.is_active and flow.po_counts(p.origin) where pl.qty_outstanding_eff > 0 and pl.sku in (select sku from skus)), '[]'::jsonb),
    'fixed_allocations', coalesce((select jsonb_agg(jsonb_build_object('order_line_id', a.order_line_id, 'sku', s.sku, 'source', a.source,
        'po_line_id', a.po_line_id, 'qty', a.qty)) from flow.allocations a join flow.stock_items s on s.id = a.stock_item_id
        where a.is_manual and a.status = 'active'), '[]'::jsonb)
  )
$$;

create or replace view flow.v_shortages with (security_invoker = true) as
select l.sku, max(l.product_name) as product_name, max(l.colour) as colour, max(l.size) as size,
       sum(greatest(l.qty_required - l.qty_produced, 0))::int as units_demanded,
       coalesce(sum(a.reserved), 0)::int as units_reserved,
       (sum(greatest(l.qty_required - l.qty_produced, 0)) - coalesce(sum(a.reserved), 0))::int as units_short,
       count(distinct o.id) as orders_affected, min(o.due_date)::date as earliest_due, array_agg(distinct o.order_ref order by o.order_ref) as order_refs,
       max(s.qty_on_hand + s.qty_pending_receipt) as on_hand,
       (select coalesce(sum(pl.qty_outstanding_eff), 0) from flow.po_lines pl join flow.purchase_orders p on p.id = pl.po_id and p.is_active and flow.po_counts(p.origin) where pl.sku = l.sku)::int as on_order
from flow.order_lines l
join flow.orders o on o.id = l.order_id and o.is_active and not o.stock_secured
join flow.deco_status_map m on m.code = o.deco_status and m.maps_to = 'awaiting_stock'
left join flow.stock_items s on s.sku = l.sku
left join lateral (select sum(a1.qty) as reserved from flow.allocations a1 where a1.order_line_id = l.id and a1.status = 'active') a on true
where l.is_active and l.sku is not null and l.qty_required - l.qty_produced > 0
group by l.sku
having sum(greatest(l.qty_required - l.qty_produced, 0)) - coalesce(sum(a.reserved), 0) > 0;

create or replace view flow.v_overdue_pos with (security_invoker = true) as
select p.id as po_id, coalesce(p.af_po_ref, p.po_number) as po_number, p.supplier, p.expected_date::date as expected_date,
       (current_date - p.expected_date::date) as days_overdue,
       case when current_date - p.expected_date::date > 30 then 'over a month late: probably received but not booked in, or lost'
            when current_date - p.expected_date::date > 14 then '2-4 weeks late: chase the supplier'
            else 'recently late' end as suggestion,
       (select count(*) from flow.po_lines x where x.po_id = p.id and x.qty_outstanding_eff > 0)::int as lines,
       (select coalesce(sum(x.qty_outstanding_eff), 0) from flow.po_lines x where x.po_id = p.id)::int as units_outstanding,
       (select coalesce(sum(al.qty), 0) from flow.allocations al join flow.po_lines x on x.id = al.po_line_id where x.po_id = p.id and al.status = 'active')::int as units_promised_to_orders,
       (select array_agg(distinct o.order_ref order by o.order_ref) from flow.allocations al join flow.po_lines x on x.id = al.po_line_id
         join flow.orders o on o.id = al.order_id where x.po_id = p.id and al.status = 'active') as orders_waiting
from flow.purchase_orders p
where p.is_active and flow.po_counts(p.origin) and p.expected_date::date < current_date
  and exists (select 1 from flow.po_lines x where x.po_id = p.id and x.qty_outstanding_eff > 0);

-- Dashboard access: read the switch, and flip it.
create or replace view public.ui_deco_po_link with (security_invoker = true) as
select flow.deco_link_on() as enabled, (select max(updated_at) from flow.flow_settings where key = 'purchasing.deco_link') as changed_at,
       (select count(*) from flow.purchase_orders p where p.origin = 'deconetwork' and p.is_active)::int as deco_pos_active
where flow.is_member();
revoke all on public.ui_deco_po_link from public, anon;
grant select on public.ui_deco_po_link to authenticated;
create or replace function public.flow_set_deco_po_link(p_enabled boolean, p_actor text) returns jsonb language sql security definer set search_path = flow, public as $$ select flow.set_deco_po_link(p_enabled, p_actor) $$;
-- writes go through n8n with the service role (Purchasing actions webhook, admin and manager only), never straight from the browser
revoke all on function public.flow_set_deco_po_link(boolean, text) from public, anon, authenticated;
grant execute on function public.flow_set_deco_po_link(boolean, text) to service_role;
