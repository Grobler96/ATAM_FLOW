-- Prestige price file loader: match Prestige's rows to ANY item Flow knows from an order line (not only DecoNetwork-numbered ones), by style, colour and size.
-- public.ui_known_item_lines: one row per distinct active order-line item code with the style code, colour, size and supplier DecoNetwork recorded for it. Staff only.
-- Read-only view: nothing existing changes.
create or replace view public.ui_known_item_lines with (security_invoker = true) as
  select distinct l.sku, btrim(l.product_code) as product_code, btrim(l.colour) as colour, btrim(l.size) as size, btrim(l.supplier) as supplier
  from flow.order_lines l
  where flow.is_member() and l.is_active and nullif(btrim(coalesce(l.sku, '')), '') is not null and nullif(btrim(coalesce(l.product_code, '')), '') is not null;

do $g$ begin
  revoke all on public.ui_known_item_lines from public, anon;
  grant select on public.ui_known_item_lines to authenticated;
end $g$;
