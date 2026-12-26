-- Root: only a listed owner with a phone code gets in, and each kind of failure is noticed.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
create or replace function pg_temp.lvl(p_key text) returns text language sql as
$$ select x ->> 'level' from jsonb_array_elements(public.root_overview() -> 'checks') x where x ->> 'key' = p_key $$;
create or replace function pg_temp.st(p_id text) returns text language sql as
$$ select x ->> 'state' from jsonb_array_elements(public.root_overview() -> 'workflows') x where x ->> 'id' = p_id $$;
create or replace function pg_temp.login(p_sub text, p_aal text) returns void language sql as
$$ select set_config('request.jwt.claim.sub', p_sub, false), set_config('request.jwt.claims', json_build_object('sub', p_sub, 'aal', p_aal, 'session_id', 's-' || p_aal)::text, false) $$;

insert into auth.users (id) values ('00000000-0000-0000-0000-00000000aa01'), ('00000000-0000-0000-0000-00000000aa02') on conflict do nothing;
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-00000000aa01', 'admin'), ('00000000-0000-0000-0000-00000000aa02', 'admin') on conflict do nothing;
insert into flow.root_owners (user_id) values ('00000000-0000-0000-0000-00000000aa01');

select pg_temp.assert(not has_function_privilege('anon', 'public.root_overview()', 'execute') and not has_function_privilege('anon', 'public.root_access()', 'execute'), 'the public cannot call Root');
select pg_temp.assert(not has_function_privilege('authenticated', 'public.root_ingest(jsonb)', 'execute') and not has_function_privilege('authenticated', 'public.root_key_ok(text)', 'execute'), 'a login cannot feed the monitor');
select pg_temp.assert(not has_table_privilege('authenticated', 'flow.root_owners', 'select') and not has_table_privilege('authenticated', 'flow.root_runs', 'select'), 'a login cannot read Root''s tables');

create or replace function pg_temp.refused() returns boolean language plpgsql as
$$ begin perform public.root_overview(); return false; exception when others then return sqlerrm = 'not allowed'; end $$;
select pg_temp.login('00000000-0000-0000-0000-00000000aa02', 'aal2'); set role authenticated;
select pg_temp.assert(pg_temp.refused(), 'another admin is refused, even with a phone code');
select pg_temp.assert(public.root_access() = '{"owner": false, "in": false}'::jsonb, 'another admin is told no');
reset role; select pg_temp.login('00000000-0000-0000-0000-00000000aa01', 'aal1'); set role authenticated;
select pg_temp.assert(pg_temp.refused(), 'the owner is refused without a phone code');
select pg_temp.assert(public.root_access() = '{"owner": true, "in": false}'::jsonb, 'the owner is asked for the code');
reset role; select pg_temp.assert((select count(*) from flow.root_visits) = 0, 'only a full sign-in counts as a visit');
select pg_temp.login('00000000-0000-0000-0000-00000000aa01', 'aal2'); set role authenticated;
select pg_temp.assert((public.root_access() ->> 'in')::boolean, 'the owner with a code gets in');
select pg_temp.assert(pg_temp.lvl('monitor') = 'bad' and pg_temp.lvl('failing') is null, 'a silent monitor is a fault, and nothing is claimed about workflows');
reset role; select pg_temp.assert((select count(*) from flow.root_visits) = 1, 'the visit is written down');

-- no key yet: n8n up, but Root must not say the workflows are fine
select public.root_ingest('{"n8n_up":true,"n8n_ms":50,"history":"no_key","sites":[{"key":"dan","name":"Danbot","up":false,"detail":"timed out"}]}');
select pg_temp.assert(pg_temp.lvl('n8n_up') = 'ok' and pg_temp.lvl('n8n_history') = 'look' and pg_temp.lvl('overdue') is null and pg_temp.lvl('site_dan') = 'bad', 'without a key it says so');
select pg_temp.assert(pg_temp.st('CdfptK05bxoJeGEq') = 'unknown', 'without a key no workflow is called fine');

-- a full read: everything live and just run
create temp table wf as select jsonb_agg(jsonb_build_object('id', workflow_id, 'name', name, 'alert', workflow_id <> 'VXZ5k3Gs17uVoJBS', 'saves', workflow_id <> 'gGEjFHe4O7h66AqN')) j from flow.root_workflows;
create temp table rn as select jsonb_agg(jsonb_build_object('id', (1000 + n)::text, 'workflow_id', workflow_id, 'status', 'success', 'mode', 'trigger', 'started_at', now() - interval '10 minutes', 'stopped_at', now() - interval '9 minutes')) j
  from (select workflow_id, row_number() over (order by workflow_id) n from flow.root_workflows where max_gap_minutes is not null and saves_history) q;
create or replace function pg_temp.feed(p_wf jsonb, p_runs jsonb) returns void language sql as
$$ select public.root_ingest(jsonb_build_object('n8n_up', true, 'n8n_ms', 40, 'history', 'ok', 'workflows', p_wf, 'runs', p_runs)) $$;
select pg_temp.feed((select j from wf), (select j from rn));
select pg_temp.assert(pg_temp.lvl('failing') = 'ok' and pg_temp.lvl('overdue') = 'ok' and pg_temp.lvl('off') = 'ok' and pg_temp.lvl('alerts') = 'ok' and pg_temp.lvl('failed_24h') = 'ok', 'all well');
select pg_temp.assert(pg_temp.st('gGEjFHe4O7h66AqN') = 'unseen' and pg_temp.lvl('unseen') = 'note', 'a workflow that keeps no history is not called fine');

-- a failure with no alert is seen; a manual one does not count as the last run; a later success recovers it
select pg_temp.feed(null, '[{"id":"5001","workflow_id":"YRtYOdsh7SPLe7Mu","status":"error","mode":"trigger","started_at":"2000-01-01T00:00:00Z"}]'::jsonb || jsonb_build_array(jsonb_build_object('id', '5002', 'workflow_id', 'YRtYOdsh7SPLe7Mu', 'status', 'error', 'mode', 'trigger', 'started_at', now() - interval '3 minutes', 'message', 'timed out'), jsonb_build_object('id', '5003', 'workflow_id', 'CdfptK05bxoJeGEq', 'status', 'error', 'mode', 'manual', 'started_at', now() - interval '2 minutes')));
select pg_temp.assert(pg_temp.st('YRtYOdsh7SPLe7Mu') = 'failing' and pg_temp.lvl('failing') = 'bad', 'a failure that raised no alert is seen');
select pg_temp.assert(pg_temp.st('CdfptK05bxoJeGEq') = 'ok', 'a run started by hand does not turn a timed job red');
select pg_temp.assert(not exists (select 1 from flow.root_runs where execution_id = 5001), 'very old runs are cleared');
select pg_temp.feed(null, jsonb_build_array(jsonb_build_object('id', '5004', 'workflow_id', 'YRtYOdsh7SPLe7Mu', 'status', 'success', 'mode', 'trigger', 'started_at', now() - interval '1 minute')));
select pg_temp.assert(pg_temp.lvl('failing') = 'ok' and pg_temp.lvl('failed_24h') = 'look', 'it recovers, and the failure is still mentioned');

-- GO's own tables are not in the local database, so stand-ins with the same columns are used here
create table public.n8n_failure_log (id bigint generated always as identity, workflow_id text, workflow_name text, node_name text, message text, execution_id text, execution_url text, created_at timestamptz default now());
create table public.pending_sales_invoices (status text, post_error text, posted_at timestamptz);
create or replace function public.data_freshness_report() returns jsonb language sql as $$ select '{"problem_count":1,"tables_checked":9,"problems":[{"what":"Quotes","detail":"last updated 3 days ago"}]}'::jsonb $$;
insert into public.n8n_failure_log (workflow_id, workflow_name, node_name, message, execution_id, created_at) values
  ('YRtYOdsh7SPLe7Mu', 'raw name', 'Send', 'from the alert', '5002', now()), ('gGEjFHe4O7h66AqN', 'raw name', 'Push', 'phone alert broke', '7777', now() - interval '5 minutes'), ('gone', 'Old one', null, null, null, now() - interval '6 minutes');
create or replace function pg_temp.f(p_id text) returns jsonb language sql as $$ select x from jsonb_array_elements(public.root_overview() -> 'failures') x where x ->> 'id' = p_id $$;
select pg_temp.assert(pg_temp.lvl('failure_list') is null and jsonb_array_length(public.root_overview() -> 'failures') = 4, 'history and alerts make one list, with nothing twice');
select pg_temp.assert(pg_temp.f('5002') @> '{"name":"Ralawise orders","message":"timed out","node":"Send","alerted":true,"recovered":true,"by_hand":false}', 'a failure in both is joined');
select pg_temp.assert(pg_temp.f('5003') @> '{"alerted":false,"by_hand":true}', 'a failure that raised no alert says so');
select pg_temp.assert(pg_temp.f('7777') @> '{"name":"Phone alerts","alerted":true,"recovered":false}', 'an alert from a workflow that keeps no history is still shown');
select pg_temp.assert(pg_temp.lvl('go_data') = 'bad' and pg_temp.lvl('xero_post') = 'ok', 'stale GO figures are seen');
insert into public.pending_sales_invoices values ('approved', 'refused', null);
select pg_temp.assert(pg_temp.lvl('xero_post') = 'bad', 'an invoice Xero refused is seen');
drop table public.n8n_failure_log, public.pending_sales_invoices; drop function public.data_freshness_report();

-- a run that never happened
update flow.root_runs set started_at = now() - interval '2 hours' where workflow_id = 'CdfptK05bxoJeGEq';
select pg_temp.assert(pg_temp.st('CdfptK05bxoJeGEq') = 'overdue' and pg_temp.lvl('overdue') = 'bad', 'a missed run is seen');
-- switched off, no alert, and a brand new one
select pg_temp.feed((select jsonb_agg(x || case when x ->> 'id' = 'ZPEjWqfNDOqpDPCo' then '{"alert":false}' else '{}' end::jsonb) from wf, jsonb_array_elements(j) x where x ->> 'id' <> '15NSypPzcIXKcfPA') || '[{"id":"new1","name":"ATAM_FLOW · Brand new","alert":false,"saves":true},{"id":"new2","name":"AI by AO: something","alert":false}]'::jsonb, null);
select pg_temp.assert(pg_temp.st('15NSypPzcIXKcfPA') = 'off' and pg_temp.lvl('off') = 'bad', 'a workflow that was switched off is seen');
select pg_temp.assert(pg_temp.lvl('alerts') = 'look' and (select count(*) = 2 from jsonb_array_elements(public.root_overview() -> 'workflows') x where (x ->> 'no_alert')::boolean), 'missing alerts are listed, and only for GO and Flow');
select pg_temp.assert(pg_temp.st('new1') = 'ok' and (select app = 'Flow' from flow.root_workflows where workflow_id = 'new1'), 'a new workflow appears by itself');
-- an empty list is a bad read, not everything switched off
select pg_temp.feed('[]'::jsonb, null);
select pg_temp.assert(pg_temp.st('CdfptK05bxoJeGEq') = 'overdue', 'an empty workflow list changes nothing');

-- where to read from next: an unfinished run is read again
select pg_temp.assert(public.root_cursor() = 5004, 'reads on from the newest run');
select pg_temp.feed(null, jsonb_build_array(jsonb_build_object('id', '4500', 'workflow_id', 'new1', 'status', 'running', 'mode', 'trigger', 'started_at', now() - interval '40 minutes')));
select pg_temp.assert(public.root_cursor() = 4500 and pg_temp.lvl('stuck_runs') = 'look', 'an unfinished run is read again and mentioned');

-- the order sync said success but an order never arrived
insert into public.upcoming_orders (order_id, customer_name, order_status, date_ordered, date_due, synced_at, total_quantity) values ('ROOT1', 'Missed Co', 1, now() - interval '5 hours', now() + interval '5 days', now(), 3);
select pg_temp.assert(pg_temp.lvl('orders_match') = 'bad', 'an order missing from Flow is seen');
delete from public.upcoming_orders where order_id = 'ROOT1';

-- n8n down, then the monitor itself goes quiet
select public.root_ingest('{"n8n_up":false,"history":"error","history_error":"no answer"}');
select pg_temp.assert(pg_temp.lvl('n8n_up') = 'bad' and pg_temp.lvl('n8n_history') = 'bad', 'n8n being down is seen');
update flow.root_state set checked_at = now() - interval '20 minutes';
select pg_temp.assert(pg_temp.lvl('monitor') = 'bad' and public.root_overview() ->> 'history' = 'silent', 'a monitor that stops is seen');
select pg_temp.assert(not public.root_key_ok('x') and not public.root_key_ok(null), 'a wrong or empty key is refused');

delete from flow.root_owners; delete from flow.root_visits; delete from flow.root_runs;
delete from flow.user_roles where user_id in ('00000000-0000-0000-0000-00000000aa01', '00000000-0000-0000-0000-00000000aa02');
select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
select 'root ok' as result;
