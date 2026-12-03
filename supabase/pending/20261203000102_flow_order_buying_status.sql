-- 3 Dec 2026: buying status for each order (Daniel, 2 Dec).
-- NOT APPLIED to the live project yet (written and tested in supabase/pending; apply only when told).
--
-- Daniel: "Show Requires PO, then Awaiting Stock once a PO is raised, then Partial Stock or Stock Received. The pre-production box is amber until a PO is raised and green once
-- all stock is booked in."  His answer on whether Partial Stock is judged per order or per line is still to come, so this is worked out PER ORDER (flagged to him):
--
--   requires_po : some of what the order still needs has no stock and no purchase order behind it (the same list the Raise purchase orders window works from)
--   awaiting    : everything is covered, some of it by purchase orders still to arrive, and nothing is on our shelf for this order yet
--   partial     : some of the order's stock is already on our shelf for it and the rest is still on purchase orders
--   received    : all the stock is in (secured), or covered from the shelf with nothing outstanding
--
-- One row per live order that has garments to supply. public.ui_order_buying is read-only and follows the same visibility as the other order views.

create or replace view public.ui_order_buying with (security_invoker = true) as
with l as (
  select a.order_id, sum(a.qty_needed)::int as needed, sum(a.qty_allocated_on_hand)::int as on_hand, sum(a.qty_allocated_incoming)::int as incoming
  from flow.v_order_line_alloc a group by a.order_id
), src as (   -- stock on a purchase order that has not arrived, for this order's lines (covers POs raised before allocation last ran)
  select ol.order_id, sum(s.qty)::int as on_order
  from flow.po_line_sources s join flow.po_lines pl on pl.id = s.po_line_id and pl.removed_at is null
  join flow.purchase_orders p on p.id = pl.po_id and coalesce(p.po_status::text, 'open') not in ('cancelled', 'closed', 'received')
  join flow.order_lines ol on ol.id = s.order_line_id
  group by ol.order_id
), b as (
  select q.order_id, sum(q.qty_needed)::int as to_buy from flow.po_requirements(null) q group by q.order_id
)
select o.id as order_id,
       l.needed as units_needed, l.on_hand as units_on_hand, greatest(l.incoming, coalesce(src.on_order, 0)) as units_on_order, coalesce(b.to_buy, 0) as units_to_buy,
       case
         when o.stock_secured or o.order_status in ('ready_for_production', 'in_production', 'quality_check', 'ready_for_dispatch') then 'received'
         when coalesce(b.to_buy, 0) > 0 then 'requires_po'
         when greatest(l.incoming, coalesce(src.on_order, 0)) > 0 and l.on_hand > 0 then 'partial'
         when greatest(l.incoming, coalesce(src.on_order, 0)) > 0 then 'awaiting'
         when l.needed > l.on_hand then 'requires_po'
         else 'received'
       end as buying_status
from flow.orders o join l on l.order_id = o.id and l.needed > 0
left join src on src.order_id = o.id left join b on b.order_id = o.id
where o.is_active and o.order_status <> 'dispatched' and flow.is_member();

revoke all on public.ui_order_buying from public, anon;
grant select on public.ui_order_buying to authenticated;
