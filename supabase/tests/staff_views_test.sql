-- Every staff view opens for a signed-in team member, and shows nothing to a login that is not on the team.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000b2601', 'viewer') on conflict do nothing;
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, total_units) values ('SV1', '#SV1', 'Staff views', now() + interval '9 days', 'awaiting_stock', false, 1, 2);
insert into flow.order_lines (deco_workflow_item_id, order_id, deco_line_id, sku, product_code, colour, size, supplier, qty_required, is_active, decoration_methods)
  select 'SVW1', id, 'SVL1', 'SV-SKU-1', 'SV1', 'Navy', 'M', 'Anyone', 2, true, '{embroidery}' from flow.orders where deco_order_id = 'SV1';

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000b2601', false);
set role authenticated;
do $$ declare v text; x text; bad text := ''; n int := 0; begin
  for v in select c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind = 'v' and c.relname like 'ui\_%' order by 1 loop
    n := n + 1;   -- every column is read: count(*) would let the planner drop the one that fails
    begin execute format('select t::text from public.%I t limit 1', v) into x; exception when others then bad := bad || v || ' (' || sqlerrm || '); '; end;
  end loop;
  if bad <> '' then raise exception 'ASSERT FAILED: a signed-in team member cannot open: %', bad; end if;
  if n < 100 then raise exception 'ASSERT FAILED: only % staff views were found to check', n; end if;
end $$;
select pg_temp.assert((select count(*) from flow.artwork_issues((select id from flow.orders where deco_order_id = 'SV1')) where issue = 'missing_artwork') = 1, 'a team member sees that the artwork is missing');
reset role;
select id as sv1 from flow.orders where deco_order_id = 'SV1' \gset
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000b2602', false);
set role authenticated;
select pg_temp.assert((select count(*) from public.ui_artwork_status) + (select count(*) from public.ui_tp_orders) + (select count(*) from public.ui_job_packs) + (select count(*) from public.ui_order_decorator) = 0, 'a login that is not on the team sees nothing');
select pg_temp.assert((select count(*) from flow.artwork_issues(:'sv1')) = 0, 'nor by calling the function directly');
select pg_temp.assert(flow.setting('artwork.options') is null, 'nor any setting');
reset role;
select 'staff_views_test OK' as result;
