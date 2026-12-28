-- 2026 in stitches: adds up only 2026, by the month sent in UK time, and answers nobody without a Flow role. Everything is rolled back.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
create or replace function pg_temp.login(p_uid text) returns void language plpgsql as
$$ begin perform set_config('request.jwt.claim.sub', p_uid, false); perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, false); end $$;
begin;
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-0000000007a1', 'viewer@year.test', now()), ('00000000-0000-0000-0000-0000000007a2', 'nobody@year.test', now());
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000007a1', 'viewer') on conflict (user_id) do update set role = excluded.role;
select pg_temp.login('00000000-0000-0000-0000-0000000007a1');
select to_regclass('public.wip_orders') is null as missing \gset
\if :missing
  select pg_temp.assert(public.ui_year_in_stitches() is null, 'without the orders table there is no answer, and no error');
  create table public.wip_orders (order_id text, customer_name text, garment_qty integer, date_shipped timestamptz);
  grant select on public.wip_orders to authenticated;
\else
  delete from public.wip_orders;
\endif
insert into public.wip_orders (order_id, customer_name, garment_qty, date_shipped) values ('1', 'A', 10, '2025-12-31T23:59:00Z'), ('2', 'A', 20, '2026-01-01T00:01:00Z'), ('3', 'B', 5, '2026-07-31T23:30:00Z'), ('4', 'A', null, '2026-12-31T23:59:00Z'), ('5', 'C', 99, '2027-01-01T00:00:00Z'), ('6', 'D', 7, null);
set local role authenticated;
select public.ui_year_in_stitches() as y \gset
select pg_temp.assert((:'y'::jsonb)->>'orders' = '3' and (:'y'::jsonb)->>'garments' = '25' and (:'y'::jsonb)->>'customers' = '2', 'only what was sent in 2026 counts');
select pg_temp.assert((:'y'::jsonb)->'months' = '[20,0,0,0,0,0,0,5,0,0,0,0]'::jsonb, 'months follow UK time, so half past midnight on 1 August is August');
select pg_temp.login('00000000-0000-0000-0000-0000000007a2');
select pg_temp.assert(public.ui_year_in_stitches() is null, 'someone without a Flow role gets nothing');
reset role;
select pg_temp.assert(not has_function_privilege('anon', 'public.ui_year_in_stitches()', 'execute'), 'signed-out people cannot ask');
rollback;
select 'year_in_stitches_test OK' as result;
