-- Staff holidays: who sees what, asking, answering, the days left, and what a yes does to the Crew plan. Everything is rolled back.
\set ON_ERROR_STOP on
begin;
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as $$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
create or replace function pg_temp.be(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000a14' || lpad(n::text, 2, '0'), false) $$;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000a14' || lpad(n::text, 2, '0'))::uuid, 'hol' || n || '@example.test' from generate_series(1, 5) n on conflict do nothing;
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000a1401', 'manager'), ('00000000-0000-0000-0000-0000000a1402', 'warehouse'), ('00000000-0000-0000-0000-0000000a1403', 'viewer'), ('00000000-0000-0000-0000-0000000a1404', 'admin') on conflict do nothing;
update flow.hol_people set approves = false;
-- A Monday a few weeks off, in a year with nothing else in it.
select (date_trunc('week', make_date(extract(year from now())::int + 2, 6, 10)))::date as mon \gset
delete from flow.hol_closed where day between :'mon'::date - 7 and :'mon'::date + 30;
select pg_temp.assert((select count(*) from flow.hol_people p join flow.operators o on o.id = p.operator_id) = (select count(*) from flow.operators), 'every production worker is on the list');

select pg_temp.be(1); set role authenticated;
select (public.hol_person_save(null, 'Ellie Test', 'pack', 5, '00000000-0000-0000-0000-0000000a1402', false, '{1,2,3,4,5}')->>'id') as ellie \gset
select (public.hol_person_save(null, 'Sam Test', 'pack', null, '00000000-0000-0000-0000-0000000a1403', false, '{1,2,3}')->>'id') as sam \gset
select (public.hol_person_save(null, 'Olive Test', 'office', 20, null, false, '{1,2,3,4,5}')->>'id') as olive \gset
select pg_temp.assert(not (public.hol_person_save(null, 'Twin', 'pack', 5, '00000000-0000-0000-0000-0000000a1402', false, '{1}')->>'ok')::bool, 'a login belongs to one person');
select pg_temp.assert(not (public.hol_person_save(:'ellie', 'Ellie Test', 'pack', 5, '00000000-0000-0000-0000-0000000a1402', true, '{1,2,3,4,5}')->>'ok')::bool, 'only a manager or admin login can be the one who says yes');
select pg_temp.assert(not (public.hol_person_save(null, 'Bad', 'pack', 5.3, null, false, '{1}')->>'ok')::bool, 'days are whole or half');
do $$ begin perform 1 from flow.hol_people; raise exception 'the tables can be read directly'; exception when insufficient_privilege then null; end $$;

-- asking
select pg_temp.be(2);
select pg_temp.assert((public.hol_page()->>'boss')::bool = false and jsonb_array_length(public.hol_page()->'people') = 2, 'staff see their own team only');
select pg_temp.assert(not (public.hol_ask(:'mon', :'mon', null, null, :'sam')->>'ok')::bool, 'staff cannot add days for somebody else');
select pg_temp.assert(not (public.hol_ask(current_date - 1, current_date - 1)->>'ok')::bool, 'a day that has gone is refused');
select pg_temp.assert(not (public.hol_ask(:'mon'::date + 5, :'mon'::date + 6)->>'ok')::bool, 'a weekend is not holiday');
select pg_temp.assert(not (public.hol_ask(:'mon', :'mon'::date + 7)->>'ok')::bool, 'six days out of five is refused');
select (public.hol_ask(:'mon', :'mon'::date + 3, null, 'Family trip')->>'id') as r1 \gset
select pg_temp.assert(not (public.hol_ask(:'mon'::date + 3, :'mon'::date + 3)->>'ok')::bool, 'the same day twice is refused');
select pg_temp.assert((public.hol_ask(:'mon'::date + 4, :'mon'::date + 4, 'am')->>'ok')::bool, 'half a day');
select pg_temp.assert(not (public.hol_ask(:'mon'::date + 7, :'mon'::date + 7)->>'ok')::bool and (public.hol_ask(:'mon'::date + 4, :'mon'::date + 4, 'pm')->>'ok')::bool, 'half a day is left, and the other half can be asked for');
select pg_temp.assert(not (public.hol_answer(:'r1', true)->>'ok')::bool and jsonb_array_length(public.hol_waiting()) = 0 and jsonb_array_length(public.hol_logins()) = 0, 'staff cannot answer, or list logins');
select pg_temp.assert(not (public.hol_setup('team', '{"code":"pack","n":0}')->>'ok')::bool, 'staff cannot change the setup');
-- a colleague sees nothing until it is agreed, and never the note
select pg_temp.be(3);
select pg_temp.assert(not exists (select 1 from jsonb_array_elements(public.hol_page()->'off') o where o->>'person_id' = :'ellie'), 'a waiting request is private');
select pg_temp.assert(not (public.hol_cancel(:'r1')->>'ok')::bool, 'nobody can cancel for a colleague');
select pg_temp.assert((public.hol_ask(:'mon', :'mon'::date + 27)->>'ok')::bool, 'no number of days set means nothing is refused');
select pg_temp.assert((select (o->>'days')::numeric = 12 from jsonb_array_elements(public.hol_page()->'off') o where o->>'person_id' = :'sam'), 'only the days they work are counted');

-- answering
select pg_temp.be(1);
select pg_temp.assert(jsonb_array_length(public.hol_waiting()) >= 4, 'a manager has requests to answer');
select pg_temp.assert(not (public.hol_answer(:'r1', false, ' ')->>'ok')::bool, 'a no needs a reason');
select pg_temp.assert((public.hol_answer(:'r1', true)->>'ok')::bool and not (public.hol_answer(:'r1', true)->>'ok')::bool, 'yes, once');
select pg_temp.assert((select o->>'note' = 'Family trip' from jsonb_array_elements(public.hol_page()->'off') o where o->>'id' = :'r1'), 'the manager sees the note');
select pg_temp.be(3);
select pg_temp.assert((select o->>'status' = 'approved' and not o ? 'note' and not o ? 'days' from jsonb_array_elements(public.hol_page()->'off') o where o->>'id' = :'r1'), 'a colleague sees the days, not the note');
select pg_temp.assert(not exists (select 1 from jsonb_array_elements(public.hol_page()->'people') o where o->>'id' = :'ellie' and o ? 'left'), 'a colleague does not see how many days somebody has left');
select pg_temp.be(1);
select pg_temp.assert((public.hol_unanswer(:'r1')->>'ok')::bool and (public.hol_answer(:'r1', false, 'Sam is off')->>'ok')::bool, 'an answer can be taken back and changed');
select pg_temp.be(2); select pg_temp.assert((public.hol_ask(:'mon', :'mon')->>'ok')::bool, 'a no gives the days back');
select pg_temp.be(1); select pg_temp.assert(not (public.hol_unanswer(:'r1')->>'ok')::bool, 'an old no cannot come back over days asked for again');

-- one person says yes
select pg_temp.assert((public.hol_person_save(null, 'Boss Test', 'office', null, '00000000-0000-0000-0000-0000000a1404', true, '{1,2,3,4,5}')->>'ok')::bool, 'choose who says yes');
select pg_temp.assert(not (public.hol_page()->>'boss')::bool and not (public.hol_setup('year', '{"n":4}')->>'ok')::bool, 'then other managers cannot');
select pg_temp.be(4); select pg_temp.assert((public.hol_page()->>'boss')::bool, 'and they can');
reset role; update flow.user_roles set role = 'viewer' where user_id = '00000000-0000-0000-0000-0000000a1404'; set role authenticated;
select pg_temp.be(1); select pg_temp.assert((public.hol_page()->>'boss')::bool, 'if they lose their manager login, managers can answer again');

-- the setup
select pg_temp.assert((public.hol_ask(:'mon', :'mon'::date + 4, null, null, :'olive')->>'ok')::bool, 'a manager adds days for somebody with no login');
select pg_temp.assert((public.hol_setup('closed', jsonb_build_object('day', :'mon'::date + 1, 'name', 'Shutdown', 'takes_day', true))->>'ok')::bool, 'a shutdown day');
reset role;
select pg_temp.assert(flow.hol_left(:'olive', flow.hol_year_start(:'mon')) = 20 - 1 - 4, 'a shutdown day that comes out of the days is counted once');
select pg_temp.assert(flow.hol_year_start('2027-02-01') = '2027-01-01', 'the year starts in January');
set role authenticated; select public.hol_setup('year', '{"n":4}'); reset role;
select pg_temp.assert(flow.hol_year_start('2027-02-01') = '2026-04-01' and flow.hol_year_start('2027-04-01') = '2027-04-01', 'the year can start in April');
select pg_temp.assert(not has_function_privilege('anon', 'public.hol_page()', 'execute'), 'not for people who are not signed in');

-- a production worker: the plan knows, and their jobs go back
insert into flow.operators (name) values ('Holly Worker') returning id as op \gset
select id as holly from flow.hol_people where operator_id = :'op' \gset
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, total_units) values ('HOL1', '#HOL1', 'Hol Co', now() + interval '20 days', 'ready_for_production', true, 1, 5) returning id as o \gset
insert into flow.job_steps (order_id, method_code, step_no, status, units, est_minutes, planned_start, operator_id) values (:'o', 'embroidery', 1, 'ready', 5, 30, (:'mon'::date + 2) + time '10:00', :'op') returning id as js \gset
set role authenticated;
select r->>'id' as h1, r->>'jobs' as jobs from public.hol_ask(:'mon', :'mon'::date + 4, null, null, :'holly') r \gset
reset role;
select pg_temp.assert(:'jobs' = '1' and (select operator_id is null from flow.job_steps where id = :'js'), 'their job goes back to be given out');
select pg_temp.assert(exists (select 1 from flow.operator_absence where operator_id = :'op' and removed_at is null and from_date = :'mon'), 'the Crew page has them off');
select pg_temp.assert((select count(*) = 1 from jsonb_array_elements(public.hol_page()->'off') o where o->>'person_id' = :'holly'), 'and it is on the calendar once');
set role authenticated; select public.hol_cancel(:'h1'); reset role;
select pg_temp.assert((select operator_id = :'op' from flow.job_steps where id = :'js') and not exists (select 1 from flow.operator_absence where operator_id = :'op' and removed_at is null), 'cancelling puts it all back');
set role authenticated; select (public.hol_ask(:'mon', :'mon', null, null, :'holly')->>'id') as h2 \gset
reset role; select flow.wk_absence_remove((select absence_id from flow.hol_requests where id = :'h2'), 't');
select pg_temp.assert((select status = 'cancelled' from flow.hol_requests where id = :'h2'), 'put back in on Crew: the holiday is off too');
select flow.op_day_capacity(:'op', :'mon') as cap \gset
set role authenticated; select public.hol_ask(:'mon', :'mon', 'pm', null, :'holly'); reset role;
select pg_temp.assert(:'cap'::numeric > 0 and flow.op_day_capacity(:'op', :'mon') = :'cap'::numeric / 2, 'half a day off is half a day of work');
update flow.operators set is_active = false where id = :'op'; select pg_temp.assert((select not is_active from flow.hol_people where id = :'holly'), 'somebody who leaves is off the list');
select 'holidays ok' as result;
rollback;
select set_config('request.jwt.claim.sub', '', false);
