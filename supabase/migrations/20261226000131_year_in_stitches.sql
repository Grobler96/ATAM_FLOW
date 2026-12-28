-- 2026 in stitches: the totals behind the New Year look, shown once on 4 and 5 January. Read only.
-- It counts orders by the day they were sent, for people who have a role in Flow. Anyone else gets nothing.
-- It gives totals only: no order, customer or price leaves the database through it.
create or replace function public.ui_year_in_stitches() returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare r jsonb;
begin
  if public.ui_my_role() is null or to_regclass('public.wip_orders') is null then return null; end if;
  with sent as (
    select extract(month from date_shipped at time zone 'Europe/London')::int m, coalesce(garment_qty, 0) g, customer_name
    from public.wip_orders
    where date_shipped >= timestamp '2026-01-01' at time zone 'Europe/London' and date_shipped < timestamp '2027-01-01' at time zone 'Europe/London'
  )
  select jsonb_build_object('orders', (select count(*) from sent), 'garments', (select coalesce(sum(g), 0) from sent), 'customers', (select count(distinct customer_name) from sent),
    'months', (select jsonb_agg(coalesce((select sum(s.g) from sent s where s.m = k), 0) order by k) from generate_series(1, 12) k)) into r;
  return r;
end $$;
revoke all on function public.ui_year_in_stitches() from public, anon;
grant execute on function public.ui_year_in_stitches() to authenticated;
