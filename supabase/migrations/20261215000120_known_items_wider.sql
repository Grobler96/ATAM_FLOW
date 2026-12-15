-- The price-file loaders (Prestige in particular) match a supplier's rows to items Flow "knows". That list was only the items on active order lines,
-- so after the 15 Dec clean slate it held a handful of items and the loader could link almost nothing across suppliers.
-- Widen it: every stock item Flow holds, with its brand style code remembered from any order line that ever carried the same item.
-- The style codes are kept in a small table so they survive a clean slate. Same view columns as before; read-only; staff only.
create table if not exists flow.item_styles (sku text primary key, product_code text not null, updated_at timestamptz not null default now());
alter table flow.item_styles enable row level security;
revoke all on flow.item_styles from public, anon, authenticated;
grant select on flow.item_styles to authenticated;
drop policy if exists item_styles_staff_read on flow.item_styles;
create policy item_styles_staff_read on flow.item_styles for select to authenticated using (flow.is_member());

insert into flow.item_styles (sku, product_code)
select btrim(sku), max(btrim(product_code)) from flow.order_lines
where nullif(btrim(coalesce(sku, '')), '') is not null and nullif(btrim(coalesce(product_code, '')), '') is not null group by btrim(sku)
on conflict (sku) do nothing;

-- one-off backfill from the archive made by a clean slate; the archive only exists once a clean slate has been run, so it is skipped where it does not
do $b$ begin
  if to_regclass('flow_archive.order_lines') is not null then
    execute $q$insert into flow.item_styles (sku, product_code)
      select btrim(sku), max(btrim(product_code)) from flow_archive.order_lines
      where nullif(btrim(coalesce(sku, '')), '') is not null and nullif(btrim(coalesce(product_code, '')), '') is not null group by btrim(sku)
      on conflict (sku) do nothing$q$;
  end if;
end $b$;

create or replace view public.ui_known_item_lines with (security_invoker = true) as
select distinct l.sku, btrim(l.product_code) as product_code, btrim(l.colour) as colour, btrim(l.size) as size, btrim(l.supplier) as supplier
from flow.order_lines l
where flow.is_member() and l.is_active and nullif(btrim(coalesce(l.sku, '')), '') is not null and nullif(btrim(coalesce(l.product_code, '')), '') is not null
union
select btrim(si.sku), st.product_code, btrim(si.colour), btrim(si.size), btrim(si.supplier)
from flow.stock_items si join flow.item_styles st on st.sku = btrim(si.sku)
where flow.is_member() and nullif(btrim(coalesce(si.sku, '')), '') is not null and nullif(btrim(coalesce(si.colour, '')), '') is not null and nullif(btrim(coalesce(si.size, '')), '') is not null;
revoke all on public.ui_known_item_lines from public, anon;
grant select on public.ui_known_item_lines to authenticated;
