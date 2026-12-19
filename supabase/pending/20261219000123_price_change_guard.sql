-- Price-change guard (NOT YET APPLIED to the live project: it waits for the database tool to be confirmed).
-- Every time a supplier's catalogue cost for an item changes (for example when a price file is loaded), the old and new cost are kept.
-- A view then lists open orders that contain an item whose preferred-supplier cost changed in the last 30 days, and what that does to the order's cost.
-- It only records and reports. It changes no prices, orders or purchase orders, and sends nothing.

create table if not exists flow.supplier_price_changes (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid,
  supplier_id uuid,
  sku text not null,
  is_preferred boolean not null default false,
  old_cost numeric not null,
  new_cost numeric not null,
  changed_at timestamptz not null default clock_timestamp()
);
create index if not exists supplier_price_changes_sku_idx on flow.supplier_price_changes (sku, changed_at desc);
create index if not exists supplier_price_changes_at_idx on flow.supplier_price_changes (changed_at desc);
alter table flow.supplier_price_changes enable row level security;
drop policy if exists supplier_price_changes_read on flow.supplier_price_changes;
create policy supplier_price_changes_read on flow.supplier_price_changes for select to authenticated using (flow.is_member());
grant select on flow.supplier_price_changes to authenticated;

create or replace function flow.log_price_change() returns trigger language plpgsql security definer set search_path = flow, public as $$
begin
  if old.unit_cost is not null and new.unit_cost is not null and old.unit_cost is distinct from new.unit_cost then
    insert into flow.supplier_price_changes (offer_id, supplier_id, sku, is_preferred, old_cost, new_cost) values (new.id, new.supplier_id, new.sku, coalesce(new.is_preferred, false), old.unit_cost, new.unit_cost);
  end if;
  return new;
end $$;
revoke execute on function flow.log_price_change() from public, anon, authenticated;
drop trigger if exists supplier_offers_log_price on flow.supplier_offers;
create trigger supplier_offers_log_price after update of unit_cost on flow.supplier_offers for each row execute function flow.log_price_change();

-- What changed lately, newest first (team members only).
create or replace view public.ui_price_changes with (security_invoker = true) as
select c.id, c.sku, s.name as supplier, c.is_preferred, c.old_cost, c.new_cost, round(c.new_cost - c.old_cost, 4) as change,
       case when c.old_cost > 0 then round(100 * (c.new_cost - c.old_cost) / c.old_cost, 1) end as change_pct, c.changed_at
from flow.supplier_price_changes c left join flow.suppliers s on s.id = c.supplier_id
where c.changed_at >= now() - interval '60 days';

-- Open orders hit by a change to their preferred supplier's cost in the last 30 days.
-- extra_cost is positive when the stock now costs more than before. Only the latest change per item counts.
create or replace view public.ui_price_change_impact with (security_invoker = true) as
with latest as (
  select distinct on (c.sku) c.sku, c.old_cost, c.new_cost, c.changed_at
  from flow.supplier_price_changes c
  where c.is_preferred and c.changed_at >= now() - interval '30 days'
  order by c.sku, c.changed_at desc
)
select o.id as order_id, o.order_ref, o.customer_name,
       (count(*))::int as lines_hit,
       round(sum(greatest(coalesce(ol.qty_required, 0), 0) * (l.new_cost - l.old_cost)), 2) as extra_cost,
       max(l.changed_at) as last_changed
from flow.orders o
join flow.order_lines ol on ol.order_id = o.id and ol.is_active
join latest l on l.sku = ol.sku
where o.is_active and o.order_status <> 'dispatched' and flow.is_member()
group by o.id, o.order_ref, o.customer_name;
grant select on public.ui_price_changes, public.ui_price_change_impact to authenticated;
