-- "Items to set up": every item on an order that still needs buying but has no supplier offer at all, one row per item,
-- with the orders it affects and the total quantity. Flow can't pick a supplier for these until someone links them (catalogue_save_offer).
-- Read-only view; staff only (flow.po_requirements already checks membership). Nothing else changes.
create or replace view public.ui_items_to_set_up with (security_invoker = true) as
select q.sku, max(l.product_code) as style, max(q.product_name) as product_name, q.colour, q.size,
       sum(q.qty_needed)::int as qty_needed, count(distinct q.order_id)::int as order_count,
       array_agg(distinct q.order_ref order by q.order_ref) as order_refs, max(l.supplier) as usual_supplier
from flow.po_requirements(null) q
join flow.order_lines l on l.id = q.order_line_id
where flow.is_member() and q.qty_needed > 0
  and not exists (select 1 from flow.supplier_offers o where o.sku = q.sku)
group by q.sku, q.colour, q.size;

do $g$ begin
  revoke all on public.ui_items_to_set_up from public, anon;
  grant select on public.ui_items_to_set_up to authenticated;
end $g$;
