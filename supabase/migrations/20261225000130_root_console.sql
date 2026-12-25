-- Root: the owner's private monitoring page (apps/dashboard/root.html). It only looks: nothing here changes orders, stock, invoices or workflows.
--
-- Who gets in: a login listed in flow.root_owners AND signed in with a phone code (the login token says aal2). Being a Flow admin is not enough.
-- Owners are added by hand on the live project, never in this repo.
--
-- Where the facts come from: every 5 minutes the root-monitor edge function (supabase/functions/root-monitor) reads n8n's own run history from outside n8n
-- and saves it with public.root_ingest. The page reads one report, public.root_overview().

create table if not exists flow.root_owners (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
create table if not exists flow.root_visits (
  session_id text primary key, user_id uuid not null,
  first_at timestamptz not null default now(), last_at timestamptz not null default now()
);
-- Every live workflow. The ones listed here have a time limit; any other live workflow is added by the monitor as soon as it sees it.
create table if not exists flow.root_workflows (
  workflow_id text primary key,
  name text not null,
  app text not null default 'GO' check (app in ('Flow', 'GO', 'Other')),
  node text not null default 'n8n',
  how_often text,
  max_gap_minutes int check (max_gap_minutes > 0),   -- the longest it may go without starting; null = only runs when something happens
  weekdays_only boolean not null default false,
  expect_live boolean not null default false,        -- say so if it is ever switched off
  alert_exempt boolean not null default false,       -- does not need the shared failure alert
  live boolean, has_alert boolean, saves_history boolean not null default true,
  first_seen timestamptz not null default now(), last_seen timestamptz
);
create table if not exists flow.root_runs (
  execution_id bigint primary key, workflow_id text not null, status text not null, mode text,
  started_at timestamptz not null, stopped_at timestamptz, node text, message text
);
create index if not exists root_runs_by_workflow on flow.root_runs (workflow_id, started_at desc);
create index if not exists root_runs_when on flow.root_runs (started_at desc);
create table if not exists flow.root_state (
  id int primary key default 1 check (id = 1),
  checked_at timestamptz, n8n_up boolean, n8n_ms int,
  history text not null default 'never' check (history in ('never', 'ok', 'no_key', 'refused', 'error')),
  history_at timestamptz, history_error text, sites jsonb not null default '[]'::jsonb
);
insert into flow.root_state (id) values (1) on conflict do nothing;

-- Locked: no policies and no grants, so only the functions below can read them.
alter table flow.root_owners enable row level security;
alter table flow.root_visits enable row level security;
alter table flow.root_workflows enable row level security;
alter table flow.root_runs enable row level security;
alter table flow.root_state enable row level security;
revoke all on flow.root_owners, flow.root_visits, flow.root_workflows, flow.root_runs, flow.root_state from public, anon, authenticated;

insert into flow.root_workflows (workflow_id, name, app, node, how_often, max_gap_minutes, weekdays_only, expect_live) values
  ('CdfptK05bxoJeGEq', 'Order sync', 'Flow', 'deco', 'Every hour', 90, false, true),
  ('15NSypPzcIXKcfPA', 'Stock sync', 'Flow', 'deco', 'Every 3 hours', 240, false, true),
  ('9mNTEKLk7lVV3d8h', 'Purchase order sync', 'Flow', 'deco', 'Every 3 hours', 240, false, true),
  ('IbZJlAMiEMSRL3ry', 'Order details', 'Flow', 'deco', 'Every hour', 90, false, true),
  ('TjgPA4edC6iBfIRX', 'Priority flags', 'Flow', 'deco', 'Every hour', 90, false, true),
  ('Suo7pqWysaZSXqyX', 'Stock allocation', 'Flow', 'flow', 'Every hour', 90, false, true),
  ('ZPEjWqfNDOqpDPCo', 'Problem finder', 'Flow', 'flow', 'Every 30 minutes', 60, false, true),
  ('9NPEGMStynVloDac', 'Artwork from Google Drive', 'Flow', 'drive', 'Every 15 minutes', 45, false, true),
  ('ir3bBIdrD4li6ot9', 'Artwork reader', 'Flow', 'drive', 'Every 15 minutes', 45, false, true),
  ('N9jCfCk2K2G3MGdI', 'Worksheet reader', 'Flow', 'drive', 'Every 15 minutes', 45, false, true),
  ('YRtYOdsh7SPLe7Mu', 'Ralawise orders', 'Flow', 'sup', 'Every 5 minutes', 20, false, true),
  ('cB3Se3PlpBAEYbxM', 'ORN orders', 'Flow', 'sup', 'Every 5 minutes', 20, false, true),
  ('yYSxxqdv20AQl8is', 'Prestige orders', 'Flow', 'sup', 'Every 5 minutes', 20, false, true),
  ('jtKw9WQmjPY8G3Vw', 'Approved emails sender', 'Flow', 'flow', 'Every 2 hours', 180, false, true),
  ('nkOanz4G48WKPv1k', 'Artwork buttons', 'Flow', 'flow', 'When pressed', null, false, true),
  ('K7aWo67bi7nqEqiQ', 'Exception buttons', 'Flow', 'flow', 'When pressed', null, false, true),
  ('Sei0y85f1MOiIzXf', 'Goods in buttons', 'Flow', 'flow', 'When pressed', null, false, true),
  ('pT0lTbUUD3KMJf3D', 'Decorator job buttons', 'Flow', 'flow', 'When pressed', null, false, true),
  ('UvnfNdHot39VL5FI', 'Order controls', 'Flow', 'flow', 'When pressed', null, false, true),
  ('dm7o6JZkUOFxkmep', 'Order rules buttons', 'Flow', 'flow', 'When pressed', null, false, true),
  ('4sk2X0uSf6szUB8H', 'Getting ready buttons', 'Flow', 'flow', 'When pressed', null, false, true),
  ('Lkj4z3RxQSzIw6Ek', 'Decorator settings buttons', 'Flow', 'flow', 'When pressed', null, false, true),
  ('0r4taz0NlJ3KOlO4', 'Purchasing buttons', 'Flow', 'flow', 'When pressed', null, false, true),
  ('5gw5MwH9CIgDFtdw', 'Quality buttons', 'Flow', 'flow', 'When pressed', null, false, true),
  ('yQV2Kio908Ec0ryU', 'Supplier buttons', 'Flow', 'flow', 'When pressed', null, false, true),
  ('4Xded7FvZRUeqr06', 'Warehouse buttons', 'Flow', 'flow', 'When pressed', null, false, true),
  ('lALM3G47uOizvD9t', 'Login check behind every button', 'Flow', 'flow', 'When pressed', null, false, true),
  ('5oK8u0HSPJgrd7pa', 'Upcoming orders', 'GO', 'deco', 'Every hour', 90, false, true),
  ('73Z2ZiwaVEyiKvjM', 'Order value sync', 'GO', 'deco', 'Every hour', 90, false, true),
  ('eETnQFhI5y5lBt0g', 'Production counting', 'GO', 'deco', 'Every 2 hours', 180, false, true),
  ('TSAdczE2ZD3aao3z', 'Stock levels', 'GO', 'deco', 'Every 3 hours', 240, false, true),
  ('HiGWYM6mBFfpj1lo', 'Working stock', 'GO', 'deco', 'Every 3 hours', 240, false, true),
  ('urol3WAfR909odVQ', 'Supplier costs', 'GO', 'deco', 'Every 3 hours', 240, false, true),
  ('HW0marEPYbMvIqzR', 'Purchase orders', 'GO', 'deco', 'Every 3 hours', 240, false, true),
  ('BOc4YPbNy6iCdcca', 'Stock value', 'GO', 'go', 'Every 3 hours', 240, false, true),
  ('9Cv22HZCq4j7VGuB', 'Quotes sync', 'GO', 'deco', 'Every 6 hours', 420, false, true),
  ('dxAUfb7RiwDPGk7X', 'Customer reorder data', 'GO', 'deco', 'Every night', 1560, false, true),
  ('YQrdOeip87jXXHyw', 'Ralawise stock', 'GO', 'sup', 'Every 6 hours', 420, false, true),
  ('XUToBw5yiqTUx1c1', 'Portwest stock', 'GO', 'sup', 'Every 6 hours', 420, false, true),
  ('8SP7xxQMJixzS5Ao', 'Supplier invoice inbox', 'GO', 'go', 'Every 5 minutes', 20, false, true),
  ('GpZTT3iz2lsQUqjf', 'Stuck invoice email check', 'GO', 'go', 'Every 2 hours', 180, false, true),
  ('UbL4DkXUAaeQjcPv', 'Invoice reading and matching', 'GO', 'go', 'When an invoice arrives', null, false, true),
  ('epZnToAuVLXDdUFF', 'Retry purchase order match', 'GO', 'go', 'When pressed', null, false, true),
  ('OhK2EuB9ZwXzngsD', 'Supplier invoices to Xero', 'GO', 'xero', 'Every day at 5pm', 1560, false, true),
  ('PuIT1ap0n839C7FD', 'Customer invoices to Xero', 'GO', 'xero', 'Through the working day', 1560, false, true),
  ('2nu3chdK7IAdvYzn', 'Xero sales sync', 'GO', 'xero', 'Every morning', 1560, false, true),
  ('cok0vzJlX0mvENQ4', 'Refresh invoices from Xero', 'GO', 'xero', 'When pressed', null, false, true),
  ('Iucsd3mqhBS09em0', 'Create Xero supplier', 'GO', 'xero', 'When pressed', null, false, true),
  ('wnPRUfjJX0qc9kBE', 'Customer reply check', 'GO', 'go', 'Every 30 minutes', 75, false, true),
  ('iPFyyUkJ3AbQH9iR', 'Quote and customer emails', 'GO', 'go', 'When pressed', null, false, true),
  ('ndvdmSXMPmP02hJw', 'Actions tab buttons', 'GO', 'go', 'When pressed', null, false, true),
  ('dKFUey6KxqyJelqo', 'Actions tab emails', 'GO', 'go', 'When pressed', null, false, true),
  ('tgGXabnIS10Fi5Rz', 'Dispatch confirm', 'GO', 'go', 'When pressed', null, false, true),
  ('JuhKhMdIb0KgxUyS', 'Daily production report', 'GO', 'go', 'When pressed', null, false, true),
  ('gGEjFHe4O7h66AqN', 'Phone alerts', 'GO', 'go', 'Every 2 hours', 180, false, true),
  ('GU1NQgG0hVuifqre', 'New suggestions email', 'GO', 'go', 'Weekday mornings', 1560, true, true),
  ('uAyQiatTWkw7p8JV', 'Data freshness check', 'GO', 'n8n', 'Every hour', 90, false, true),
  ('VXZ5k3Gs17uVoJBS', 'Failure alert itself', 'GO', 'n8n', 'When something fails', null, false, true)
on conflict (workflow_id) do nothing;
update flow.root_workflows set alert_exempt = true where workflow_id = 'VXZ5k3Gs17uVoJBS';   -- it cannot report its own failure
update flow.root_workflows set saves_history = false where workflow_id = 'gGEjFHe4O7h66AqN'; -- set not to keep its runs, so n8n's history never shows it

-- ---------- who is asking ----------
create or replace function flow.root_claims() returns jsonb language sql stable set search_path = '' as
$$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;

create or replace function flow.is_root() returns boolean language sql stable security definer set search_path = '' as
$$ select flow.root_claims() ->> 'aal' = 'aal2' and exists (select 1 from flow.root_owners where user_id = auth.uid()) $$;

-- The sign-in page asks this after the password. It says yes or no and nothing else.
create or replace function public.root_access() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_in boolean := flow.is_root(); v_sid text := flow.root_claims() ->> 'session_id';
begin
  if v_in and v_sid is not null then
    insert into flow.root_visits (session_id, user_id) values (v_sid, auth.uid()) on conflict (session_id) do update set last_at = now();
    delete from flow.root_visits where last_at < now() - interval '180 days';
  end if;
  return jsonb_build_object('owner', exists (select 1 from flow.root_owners where user_id = auth.uid()), 'in', v_in);
end $$;

-- ---------- the monitor ----------
-- Where the monitor should start reading: the oldest run it last saw unfinished, or the newest run it has.
create or replace function public.root_cursor() returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce((select min(execution_id) from flow.root_runs where status in ('running', 'new', 'waiting', 'unknown') and started_at > now() - interval '1 day'),
                  (select max(execution_id) from flow.root_runs), 0)
$$;

-- Is this the key the timer sends? It is made on the live project and kept in the vault, so it is never in the code.
create or replace function public.root_key_ok(p_key text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v text;
begin
  if to_regclass('vault.decrypted_secrets') is null or coalesce(p_key, '') = '' then return false; end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = ''root_monitor_key'' limit 1' into v;
  return v is not null and v = p_key;
end $$;

create or replace function public.root_ingest(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_runs int := 0; v_hist text := coalesce(p ->> 'history', 'error');
begin
  if jsonb_typeof(p -> 'workflows') = 'array' then
    insert into flow.root_workflows as w (workflow_id, name, app, live, has_alert, saves_history, alert_exempt, last_seen)
    select x ->> 'id', x ->> 'name',
           case when x ->> 'name' ilike 'ATAM_FLOW%' then 'Flow' when x ->> 'name' ilike 'AI by AO%' or x ->> 'name' ilike 'Lead agent%' then 'Other' else 'GO' end,
           true, coalesce((x ->> 'alert')::boolean, false), coalesce((x ->> 'saves')::boolean, true),
           x ->> 'name' ilike 'AI by AO%' or x ->> 'name' ilike 'Lead agent%', now()
    from jsonb_array_elements(p -> 'workflows') x where x ->> 'id' is not null and x ->> 'name' is not null
    on conflict (workflow_id) do update set live = true, has_alert = excluded.has_alert, saves_history = excluded.saves_history, last_seen = now();
    -- An empty list means the read went wrong, not that everything was switched off.
    if jsonb_array_length(p -> 'workflows') > 0 then
      update flow.root_workflows w set live = false
      where not exists (select 1 from jsonb_array_elements(p -> 'workflows') x where x ->> 'id' = w.workflow_id);
    end if;
  end if;
  if jsonb_typeof(p -> 'runs') = 'array' then
    insert into flow.root_runs as r (execution_id, workflow_id, status, mode, started_at, stopped_at, node, message)
    select distinct on ((x ->> 'id')::bigint) (x ->> 'id')::bigint, x ->> 'workflow_id', x ->> 'status', x ->> 'mode', (x ->> 'started_at')::timestamptz, (x ->> 'stopped_at')::timestamptz,
           left(x ->> 'node', 200), left(x ->> 'message', 500)
    from jsonb_array_elements(p -> 'runs') x where x ->> 'id' ~ '^\d+$' and x ->> 'started_at' is not null and x ->> 'workflow_id' is not null
    order by (x ->> 'id')::bigint, x ->> 'message' nulls last
    on conflict (execution_id) do update set status = excluded.status, stopped_at = excluded.stopped_at,
      node = coalesce(excluded.node, r.node), message = coalesce(excluded.message, r.message);
    get diagnostics v_runs = row_count;
  end if;
  delete from flow.root_runs where (status in ('success', 'canceled') and started_at < now() - interval '14 days') or started_at < now() - interval '90 days';
  update flow.root_state set checked_at = now(), n8n_up = (p ->> 'n8n_up')::boolean, n8n_ms = (p ->> 'n8n_ms')::int, history = v_hist,
    history_at = case when v_hist = 'ok' then now() else history_at end, history_error = left(p ->> 'history_error', 300), sites = coalesce(p -> 'sites', '[]'::jsonb)
  where id = 1;
  return jsonb_build_object('ok', true, 'runs', v_runs);
end $$;

-- The timer. It asks the monitor to look; the monitor lives outside n8n, so it still works when n8n is down.
create or replace function flow.root_ping() returns void language plpgsql security definer set search_path = '' as $$
declare v_key text;
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then return; end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = ''root_monitor_key'' limit 1' into v_key;
  if v_key is null then return; end if;
  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := $2, timeout_milliseconds := 60000)'
    using 'https://aobosyvlhgkxhjxkfzlz.supabase.co/functions/v1/root-monitor', jsonb_build_object('content-type', 'application/json', 'x-root-key', v_key);
end $$;

-- ---------- the report ----------
create or replace function public.root_overview() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  s flow.root_state; ck jsonb := '[]'::jsonb; fresh jsonb; hist boolean; mon boolean;
  n int; m int; t text; ts timestamptz; wf jsonb; fails jsonb; hours jsonb; src text;
begin
  if not flow.is_root() then raise exception 'not allowed'; end if;
  select * into s from flow.root_state where id = 1;
  mon := coalesce(s.checked_at > now() - interval '15 minutes', false);
  hist := mon and s.history = 'ok';

  -- one row per workflow, with how it is doing
  with last_run as (
    select w.workflow_id, r.* from flow.root_workflows w
    left join lateral (select status as last_status, started_at as last_start, message as last_message from flow.root_runs x
                       where x.workflow_id = w.workflow_id and coalesce(x.mode, '') <> 'manual' and x.status in ('success', 'error', 'crashed') order by x.started_at desc, x.execution_id desc limit 1) r on true
  ), counted as (
    select workflow_id, count(*) filter (where started_at > now() - interval '24 hours') as runs_24h,
           count(*) filter (where status in ('error', 'crashed') and started_at > now() - interval '24 hours') as fails_24h,
           count(*) filter (where status in ('error', 'crashed') and started_at > now() - interval '7 days') as fails_7d,
           max(started_at) filter (where coalesce(mode, '') <> 'manual') as last_any
    from flow.root_runs group by 1
  ), judged as (
    select w.*, l.last_status, l.last_start, l.last_message, coalesce(c.runs_24h, 0) runs_24h, coalesce(c.fails_24h, 0) fails_24h, coalesce(c.fails_7d, 0) fails_7d,
      case when not hist then 'unknown'
           when w.expect_live and w.live is false then 'off'
           when w.live is not true then 'retired'
           when not w.saves_history then 'unseen'
           when w.max_gap_minutes is not null and coalesce(c.last_any, w.first_seen) < now() - make_interval(mins => w.max_gap_minutes
                + case when w.weekdays_only and extract(isodow from now() at time zone 'Europe/London') in (6, 7, 1) then 2880 else 0 end) then 'overdue'
           when l.last_status in ('error', 'crashed') and (w.max_gap_minutes is not null or l.last_start > now() - interval '24 hours') then 'failing'
           when l.last_status is null and w.max_gap_minutes is not null then 'waiting'
           else 'ok' end as state
    from flow.root_workflows w left join last_run l using (workflow_id) left join counted c using (workflow_id)
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', workflow_id, 'name', name, 'app', app, 'node', node, 'how_often', how_often, 'state', state, 'last_start', last_start, 'last_status', last_status,
           'message', case when last_status in ('error', 'crashed') then last_message end, 'runs_24h', runs_24h, 'fails_24h', fails_24h, 'fails_7d', fails_7d,
           'no_alert', live is true and has_alert is false and not alert_exempt)
         order by array_position(array['off', 'overdue', 'failing', 'waiting', 'unseen', 'unknown', 'ok'], state), app, name) filter (where state <> 'retired'), '[]'::jsonb)
  into wf from judged;

  -- 1. the monitor and n8n
  ck := ck || jsonb_build_object('key', 'monitor', 'node', 'n8n', 'level', case when mon then 'ok' else 'bad' end, 'title', 'Root''s own monitor',
    'detail', case when s.checked_at is null then 'It has not checked in yet.' when mon then 'Checked in ' || flow.root_ago(s.checked_at) || '.' else 'Last checked in ' || flow.root_ago(s.checked_at) || '. Until it is back, Root cannot see new failures.' end);
  if mon then
    ck := ck || jsonb_build_object('key', 'n8n_up', 'node', 'n8n', 'level', case when s.n8n_up then 'ok' else 'bad' end, 'title', 'n8n is answering',
      'detail', case when s.n8n_up then 'Answered in ' || coalesce(s.n8n_ms, 0) || ' ms.' else 'n8n did not answer, so no workflow can run.' end);
    ck := ck || jsonb_build_object('key', 'n8n_history', 'node', 'n8n', 'level', case s.history when 'ok' then 'ok' when 'no_key' then 'look' else 'bad' end, 'title', 'n8n''s own run history',
      'detail', case s.history when 'ok' then 'Connected. Every saved run is read, whether or not it has an alert.' when 'no_key' then 'Not connected: the n8n key has not been added. Only failures that raised an alert can be seen.'
        when 'refused' then 'n8n refused the key. It may have expired or been removed.' else 'Could not be read: ' || coalesce(s.history_error, 'no reason given') || '.' end);
    ck := ck || coalesce((select jsonb_agg(jsonb_build_object('key', 'site_' || (x ->> 'key'), 'node', x ->> 'key', 'level', case when (x ->> 'up')::boolean then 'ok' else 'bad' end, 'title', (x ->> 'name') || ' is answering',
      'detail', case when (x ->> 'up')::boolean then 'Answered in ' || coalesce(x ->> 'ms', '0') || ' ms.' else (x ->> 'name') || ' did not answer: ' || coalesce(x ->> 'detail', 'no reply') || '.' end)) from jsonb_array_elements(s.sites) x), '[]'::jsonb);
  end if;

  -- 2. workflows
  if hist then
    select count(*), string_agg(x ->> 'name', ', ') into n, t from jsonb_array_elements(wf) x where x ->> 'state' = 'failing';
    ck := ck || jsonb_build_object('key', 'failing', 'node', 'n8n', 'level', case when n = 0 then 'ok' else 'bad' end, 'title', 'Workflows failing now', 'detail', case when n = 0 then 'The last run of every workflow finished.' else n || ' failed on their last run: ' || t || '.' end);
    select count(*), string_agg(x ->> 'name', ', ') into n, t from jsonb_array_elements(wf) x where x ->> 'state' = 'overdue';
    ck := ck || jsonb_build_object('key', 'overdue', 'node', 'n8n', 'level', case when n = 0 then 'ok' else 'bad' end, 'title', 'Workflows that should have run', 'detail', case when n = 0 then 'Every timed workflow has run when it should.' else n || ' have not started when they should: ' || t || '.' end);
    select count(*), string_agg(x ->> 'name', ', ') into n, t from jsonb_array_elements(wf) x where x ->> 'state' = 'off';
    ck := ck || jsonb_build_object('key', 'off', 'node', 'n8n', 'level', case when n = 0 then 'ok' else 'bad' end, 'title', 'Workflows switched off', 'detail', case when n = 0 then 'Everything that should be on is on.' else n || ' are switched off: ' || t || '.' end);
    select count(*), string_agg(x ->> 'name', ', ') into n, t from jsonb_array_elements(wf) x where (x ->> 'no_alert')::boolean;
    ck := ck || jsonb_build_object('key', 'alerts', 'node', 'n8n', 'level', case when n = 0 then 'ok' else 'look' end, 'title', 'Failure alerts', 'detail', case when n = 0 then 'Every live GO and Flow workflow sends an alert if it fails.' else n || ' would fail without an email: ' || t || '.' end);
    select count(*) into n from flow.root_runs r where status in ('error', 'crashed') and started_at > now() - interval '24 hours';
    select count(*) into m from jsonb_array_elements(wf) x where x ->> 'state' = 'failing';
    ck := ck || jsonb_build_object('key', 'failed_24h', 'node', 'n8n', 'level', case when n = 0 then 'ok' else 'look' end, 'title', 'Failed runs in the last 24 hours', 'detail', case when n = 0 then 'None.' when m = 0 then n || ', and every workflow has recovered since.' else n || ' in total.' end);
    select string_agg(x ->> 'name', ', ') into t from jsonb_array_elements(wf) x where x ->> 'state' = 'unseen';
    if t is not null then ck := ck || jsonb_build_object('key', 'unseen', 'node', 'n8n', 'level', 'note', 'title', 'Workflows that keep no history', 'detail', t || ': set not to save its runs, so Root only hears about it if it raises an alert.'); end if;
    select count(*) into n from flow.root_runs where status in ('running', 'new') and started_at between now() - interval '1 day' and now() - interval '30 minutes';
    ck := ck || jsonb_build_object('key', 'stuck_runs', 'node', 'n8n', 'level', case when n = 0 then 'ok' else 'look' end, 'title', 'Runs that never finished', 'detail', case when n = 0 then 'None.' else n || ' started over 30 minutes ago and have not finished.' end);
  end if;

  -- 3. did the work really arrive? A run can finish and still do nothing.
  begin
    if to_regprocedure('public.data_freshness_report()') is not null then
      execute 'select public.data_freshness_report()::jsonb' into fresh;
      n := (fresh ->> 'problem_count')::int;
      select string_agg((x ->> 'what') || ': ' || (x ->> 'detail'), '. ') into t from jsonb_array_elements(fresh -> 'problems') x;
      ck := ck || jsonb_build_object('key', 'go_data', 'node', 'go', 'level', case when n = 0 then 'ok' else 'bad' end, 'title', 'GO''s figures are fresh', 'detail', case when n = 0 then 'All ' || (fresh ->> 'tables_checked') || ' sets of figures are up to date, and no approved invoice is stuck.' else t || '.' end);
    end if;
  exception when others then ck := ck || jsonb_build_object('key', 'go_data', 'node', 'go', 'level', 'bad', 'title', 'GO''s figures are fresh', 'detail', 'This check could not run: ' || sqlerrm); end;

  select max(synced_at) into ts from public.upcoming_orders;
  ck := ck || jsonb_build_object('key', 'deco_read', 'node', 'deco', 'level', case when ts > now() - interval '2 hours' then 'ok' else 'bad' end, 'title', 'Orders read from DecoNetwork', 'detail', case when ts is null then 'Never.' else 'Last read ' || flow.root_ago(ts) || '.' end);
  -- the order sync says "success" even if it misses orders, so compare the two lists
  select count(*), string_agg('#' || order_id, ', ' order by order_id) into n, t from (
    select v.order_id from flow.v_src_orders v where v.is_active and v.synced_at > now() - interval '1 day'
      and v.date_ordered >= coalesce((select ic.start_at from flow.intake_cutoff ic limit 1), '-infinity'::timestamptz) and v.date_ordered < now() - interval '3 hours'
      and not exists (select 1 from flow.orders o where o.deco_order_id = v.order_id)) q;
  ck := ck || jsonb_build_object('key', 'orders_match', 'node', 'flow', 'level', case when n = 0 then 'ok' else 'bad' end, 'title', 'Every open order is in Flow', 'detail', case when n = 0 then 'DecoNetwork and Flow hold the same open orders.' else n || ' orders in DecoNetwork are not in Flow: ' || left(t, 200) || '.' end);
  select count(*), string_agg(distinct replace(workflow, '_', ' '), ', ') into n, t from flow.flow_runs f where status = 'failed' and started_at > now() - interval '24 hours'
    and not exists (select 1 from flow.flow_runs g where g.workflow = f.workflow and g.status = 'success' and g.started_at > f.started_at);
  ck := ck || jsonb_build_object('key', 'flow_jobs', 'node', 'flow', 'level', case when n = 0 then 'ok' else 'bad' end, 'title', 'Flow''s own jobs', 'detail', case when n = 0 then (select count(*) from flow.flow_runs where started_at > now() - interval '24 hours') || ' jobs ran in 24 hours and none are failing.' else 'Failing: ' || t || '.' end);
  select max(last_seen) into ts from flow.drive_files;
  ck := ck || jsonb_build_object('key', 'drive_read', 'node', 'drive', 'level', case when ts > now() - interval '90 minutes' then 'ok' else 'look' end, 'title', 'Artwork folder read', 'detail', case when ts is null then 'Never.' else 'Last read ' || flow.root_ago(ts) || '.' end);
  select count(*) into n from flow.po_transmissions where (status in ('queued', 'sending') and updated_at < now() - interval '30 minutes') or status = 'failed';
  ck := ck || jsonb_build_object('key', 'supplier_orders', 'node', 'sup', 'level', case when n = 0 then 'ok' else 'bad' end, 'title', 'Supplier orders going out', 'detail', case when n = 0 then 'None are stuck.' else n || ' approved supplier orders have not gone out.' end);
  select max(started_at) filter (where ok), count(*) filter (where not ok and started_at > now() - interval '24 hours') into ts, n from flow.danbot_runs;
  ck := ck || jsonb_build_object('key', 'danbot', 'node', 'dan', 'level', case when ts is null or ts < now() - interval '45 minutes' then 'bad' when n > 0 then 'look' else 'ok' end, 'title', 'Danbot is watching', 'detail', case when ts is null then 'No finished check found.' else 'Last finished check ' || flow.root_ago(ts) || case when n > 0 then ', with ' || n || ' failed in 24 hours.' else '.' end end);
  begin
    if to_regclass('public.pending_sales_invoices') is not null then
      execute 'select count(*) from public.pending_sales_invoices where post_error is not null and posted_at is null and status = ''approved''' into n;
      ck := ck || jsonb_build_object('key', 'xero_post', 'node', 'xero', 'level', case when n = 0 then 'ok' else 'bad' end, 'title', 'Invoices reaching Xero', 'detail', case when n = 0 then 'No approved customer invoice has been refused.' else n || ' approved customer invoices were refused.' end);
    end if;
  exception when others then ck := ck || jsonb_build_object('key', 'xero_post', 'node', 'xero', 'level', 'bad', 'title', 'Invoices reaching Xero', 'detail', 'This check could not run: ' || sqlerrm); end;
  n := (select count(*) from pg_stat_activity); m := current_setting('max_connections')::int;
  ck := ck || jsonb_build_object('key', 'database', 'node', 'db', 'level', case when n > m * 0.8 then 'look' else 'ok' end, 'title', 'Database', 'detail', 'Answering, with ' || n || ' of ' || m || ' connections in use.');

  -- 4. failures: n8n's own history, plus any alert it does not hold
  begin
    if to_regclass('public.n8n_failure_log') is not null then
      execute $q$
        with a as (
          select r.execution_id::text id, r.workflow_id, coalesce(w.name, r.workflow_id) as name, r.started_at at, coalesce(r.node, l.node_name) node, coalesce(r.message, l.message) message, r.mode = 'manual' by_hand, l.id is not null alerted
          from flow.root_runs r left join flow.root_workflows w using (workflow_id) left join lateral (select * from public.n8n_failure_log l where l.execution_id = r.execution_id::text limit 1) l on true
          where r.status in ('error', 'crashed') and r.started_at > now() - interval '30 days'
          union all
          select coalesce(l.execution_id, 'log' || l.id), l.workflow_id, coalesce(w.name, l.workflow_name), l.created_at, l.node_name, l.message, false, true
          from public.n8n_failure_log l left join flow.root_workflows w using (workflow_id)
          where l.created_at > now() - interval '30 days' and not exists (select 1 from flow.root_runs r where r.execution_id::text = l.execution_id))
        select coalesce(jsonb_agg(to_jsonb(a) || jsonb_build_object('recovered', exists (select 1 from flow.root_runs g where g.workflow_id = a.workflow_id and g.status = 'success' and g.started_at > a.at)) order by at desc), '[]'::jsonb)
        from (select * from a order by at desc limit 60) a $q$ into fails;
    end if;
  exception when others then ck := ck || jsonb_build_object('key', 'failure_list', 'node', 'n8n', 'level', 'bad', 'title', 'Failure list', 'detail', 'Could not be read: ' || sqlerrm); end;

  src := case when hist then 'n8n' else 'flow' end;
  select jsonb_agg(jsonb_build_object('at', h, 'runs', runs, 'failed', failed) order by h) into hours from (
    select h, case when hist then (select count(*) from flow.root_runs r where r.started_at >= h and r.started_at < h + interval '1 hour') else (select count(*) from flow.flow_runs f where f.started_at >= h and f.started_at < h + interval '1 hour') end runs,
      case when hist then (select count(*) from flow.root_runs r where r.started_at >= h and r.started_at < h + interval '1 hour' and r.status in ('error', 'crashed')) else (select count(*) from flow.flow_runs f where f.started_at >= h and f.started_at < h + interval '1 hour' and f.status = 'failed') end failed
    from generate_series(date_trunc('hour', now()) - interval '24 hours', date_trunc('hour', now()) - interval '1 hour', interval '1 hour') h) q;

  return jsonb_build_object('at', now(), 'history', case when hist then 'ok' when not mon then 'silent' else s.history end, 'checks', ck, 'workflows', wf, 'failures', coalesce(fails, '[]'::jsonb), 'hours', hours, 'hours_from', src,
    'recent', case when hist then (select coalesce(jsonb_agg(x order by at desc), '[]'::jsonb) from (select r.execution_id id, r.started_at at, coalesce(w.name, r.workflow_id) as name, r.status from flow.root_runs r left join flow.root_workflows w using (workflow_id) order by r.started_at desc limit 25) x)
                   else (select coalesce(jsonb_agg(x order by at desc), '[]'::jsonb) from (select id, started_at at, initcap(replace(workflow, '_', ' ')) as name, status::text from flow.flow_runs order by started_at desc limit 25) x) end,
    'numbers', jsonb_build_object('orders_open', (select count(*) from flow.orders where is_active), 'problems_open', (select count(*) from flow.exceptions where resolved_at is null),
      'runs_24h', (select sum((x ->> 'runs')::int) from jsonb_array_elements(hours) x), 'database_mb', pg_database_size(current_database()) / 1048576, 'workflows_live', (select count(*) from flow.root_workflows where live)),
    'visits', (select coalesce(jsonb_agg(x order by first_at desc), '[]'::jsonb) from (select first_at, last_at, session_id = flow.root_claims() ->> 'session_id' as this_one from flow.root_visits where user_id = auth.uid() order by first_at desc limit 10) x));
end $$;

create or replace function flow.root_ago(p timestamptz) returns text language sql stable set search_path = '' as $$
  select case when p > now() - interval '90 seconds' then 'just now' when p > now() - interval '100 minutes' then round(extract(epoch from now() - p) / 60) || ' minutes ago'
              when p > now() - interval '36 hours' then round(extract(epoch from now() - p) / 3600) || ' hours ago' else round(extract(epoch from now() - p) / 86400) || ' days ago' end
$$;

revoke all on function flow.root_claims(), flow.is_root(), flow.root_ping(), flow.root_ago(timestamptz) from public, anon, authenticated;
revoke all on function public.root_access(), public.root_overview(), public.root_cursor(), public.root_key_ok(text), public.root_ingest(jsonb) from public, anon, authenticated;
grant execute on function public.root_access(), public.root_overview() to authenticated;
grant execute on function public.root_cursor(), public.root_key_ok(text), public.root_ingest(jsonb) to service_role;

-- Live project only: the key, web requests from the database and the 5-minute timer. A plain local Postgres has none of these.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') and to_regnamespace('vault') is not null and exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute 'create extension if not exists pg_net with schema extensions';
    if not exists (select 1 from vault.secrets where name = 'root_monitor_key') then
      perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'root_monitor_key', 'Sent by the 5-minute timer to the root-monitor function');
    end if;
    perform cron.schedule('root-monitor', '*/5 * * * *', 'select flow.root_ping()');
  end if;
end $$;
