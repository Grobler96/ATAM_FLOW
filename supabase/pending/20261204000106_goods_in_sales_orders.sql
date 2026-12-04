-- 4 Dec 2026: goods in shows which sales order each PO line is for (Daniel, 3 Dec: "when booking stock in can we display the sales order number it relates to").
-- ui_po_lines gets one column on the end, for_orders: the order references this line is buying stock for (from the PO line's sources). Nothing else changes.
-- NOT APPLIED to the live project yet (written and tested in supabase/pending; apply only when told).
create or replace view public.ui_po_lines with (security_invoker = true) as
  select l.id, l.po_id, l.line_no, l.sku, l.product_name, l.colour, l.size, l.qty_expected, greatest(l.qty_received, l.qty_received_af) as qty_received, l.qty_outstanding_eff as qty_outstanding,
         l.qty_short, l.qty_damaged, l.qty_incorrect, l.qty_replacement_due, l.unit_cost, l.line_total, l.expected_date, l.received_date, l.discrepancy_status,
         l.removed_at, l.removed_by, l.removed_reason, l.removed_qty,
         (select array_agg(distinct o.order_ref order by o.order_ref) from flow.po_line_sources s join flow.order_lines ol on ol.id = s.order_line_id
            join flow.orders o on o.id = ol.order_id where s.po_line_id = l.id) as for_orders
  from flow.po_lines l;
grant select on public.ui_po_lines to authenticated;
