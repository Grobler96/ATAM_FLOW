-- Danbot: the always-watching assistant for Flow.
-- Stores what he has noticed (insights), what he has been told to remember (memory), each watch run, and every action he takes.
-- The worker reads and writes as a signed-in user, so row level security still applies.
create table if not exists flow.danbot_insights (
  id uuid primary key default gen_random_uuid(),
  fingerprint text not null unique,
  kind text not null check (kind in ('alert', 'suggestion', 'idea', 'win')),
  severity text not null default 'info' check (severity in ('urgent', 'warn', 'info', 'good')),
  area text not null default 'general',
  title text not null,
  detail text,
  why text,
  suggested jsonb not null default '{}'::jsonb,
  refs jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open', 'seen', 'done', 'dismissed', 'resolved')),
  source text not null default 'watcher' check (source in ('watcher', 'ai', 'chat')),
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  seen_count int not null default 1,
  handled_by text, handled_at timestamptz
);
create index if not exists danbot_insights_open on flow.danbot_insights (status, severity, last_seen desc);

create table if not exists flow.danbot_memory (
  id uuid primary key default gen_random_uuid(),
  topic text not null,
  note text not null,
  created_by text, created_at timestamptz not null default now(),
  is_active boolean not null default true
);

create table if not exists flow.danbot_runs (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'watch',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean, summary jsonb not null default '{}'::jsonb, error text
);
create index if not exists danbot_runs_when on flow.danbot_runs (started_at desc);

create table if not exists flow.danbot_actions (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  actor text, source text not null default 'chat',
  path text not null, action text not null,
  params jsonb not null default '{}'::jsonb,
  ok boolean, result jsonb not null default '{}'::jsonb
);
create index if not exists danbot_actions_when on flow.danbot_actions (at desc);

alter table flow.danbot_insights enable row level security;
alter table flow.danbot_memory enable row level security;
alter table flow.danbot_runs enable row level security;
alter table flow.danbot_actions enable row level security;
create policy danbot_insights_read on flow.danbot_insights for select to authenticated using (flow.is_member());
create policy danbot_memory_read on flow.danbot_memory for select to authenticated using (flow.is_member());
create policy danbot_runs_read on flow.danbot_runs for select to authenticated using (flow.is_member());
create policy danbot_actions_read on flow.danbot_actions for select to authenticated using (flow.is_member());

create or replace view public.ui_danbot_insights with (security_invoker = true) as
  select id, kind, severity, area, title, detail, why, suggested, refs, status, source, first_seen, last_seen, seen_count, handled_by, handled_at
  from flow.danbot_insights
  order by case severity when 'urgent' then 0 when 'warn' then 1 when 'info' then 2 else 3 end, last_seen desc;
create or replace view public.ui_danbot_memory with (security_invoker = true) as
  select id, topic, note, created_by, created_at from flow.danbot_memory where is_active order by created_at desc;
create or replace view public.ui_danbot_status with (security_invoker = true) as
  select (select max(started_at) from flow.danbot_runs where kind = 'watch') as last_watch_at,
         (select ok from flow.danbot_runs where kind = 'watch' order by started_at desc limit 1) as last_watch_ok,
         (select count(*) from flow.danbot_insights where status in ('open', 'seen')) as open_insights,
         (select count(*) from flow.danbot_insights where status in ('open', 'seen') and severity = 'urgent') as urgent_insights;
create or replace view public.ui_danbot_actions with (security_invoker = true) as
  select id, at, actor, source, path, action, params, ok, result from flow.danbot_actions order by at desc limit 200;
grant select on public.ui_danbot_insights, public.ui_danbot_memory, public.ui_danbot_status, public.ui_danbot_actions to authenticated;

-- Danbot's own watch run saves what it found. Admin or manager only.
create or replace function public.danbot_upsert_insights(p_items jsonb) returns int
language plpgsql security definer set search_path = flow, public as $$
declare it jsonb; n int := 0;
begin
  if not flow.has_role('admin', 'manager') then raise exception 'not allowed'; end if;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    insert into flow.danbot_insights (fingerprint, kind, severity, area, title, detail, why, suggested, refs, source)
    values (it->>'fingerprint', coalesce(it->>'kind', 'alert'), coalesce(it->>'severity', 'info'), coalesce(it->>'area', 'general'),
            it->>'title', it->>'detail', it->>'why', coalesce(it->'suggested', '{}'::jsonb), coalesce(it->'refs', '{}'::jsonb),
            coalesce(it->>'source', 'watcher'))
    on conflict (fingerprint) do update set
      severity = excluded.severity, title = excluded.title, detail = excluded.detail, why = excluded.why,
      suggested = excluded.suggested, refs = excluded.refs, last_seen = now(), seen_count = flow.danbot_insights.seen_count + 1,
      status = case when flow.danbot_insights.status in ('resolved') then 'open' else flow.danbot_insights.status end;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Anything a watcher raised that it did not see this time has sorted itself out.
create or replace function public.danbot_resolve_missing(p_source text, p_keep text[]) returns int
language plpgsql security definer set search_path = flow, public as $$
declare n int;
begin
  if not flow.has_role('admin', 'manager') then raise exception 'not allowed'; end if;
  update flow.danbot_insights set status = 'resolved', handled_by = 'danbot', handled_at = now()
   where source = p_source and status in ('open', 'seen') and kind in ('alert', 'suggestion', 'idea') and not (fingerprint = any (coalesce(p_keep, '{}')));
  get diagnostics n = row_count;
  return n;
end $$;

-- Any signed-in team member can mark one seen, done or dismissed.
create or replace function public.danbot_set_insight(p_id uuid, p_status text) returns boolean
language plpgsql security definer set search_path = flow, public as $$
begin
  if not flow.is_member() then raise exception 'not allowed'; end if;
  if p_status not in ('open', 'seen', 'done', 'dismissed') then raise exception 'bad status'; end if;
  update flow.danbot_insights set status = p_status, handled_by = auth.uid()::text, handled_at = now() where id = p_id;
  return found;
end $$;

create or replace function public.danbot_log_action(p_source text, p_path text, p_action text, p_params jsonb, p_ok boolean, p_result jsonb) returns void
language plpgsql security definer set search_path = flow, public as $$
begin
  if not flow.is_member() then raise exception 'not allowed'; end if;
  insert into flow.danbot_actions (actor, source, path, action, params, ok, result)
  values (auth.uid()::text, coalesce(p_source, 'chat'), p_path, p_action, coalesce(p_params, '{}'::jsonb), p_ok, coalesce(p_result, '{}'::jsonb));
end $$;

create or replace function public.danbot_log_run(p_kind text, p_ok boolean, p_summary jsonb, p_error text) returns void
language plpgsql security definer set search_path = flow, public as $$
begin
  if not flow.has_role('admin', 'manager') then raise exception 'not allowed'; end if;
  insert into flow.danbot_runs (kind, finished_at, ok, summary, error) values (coalesce(p_kind, 'watch'), now(), p_ok, coalesce(p_summary, '{}'::jsonb), p_error);
end $$;

create or replace function public.danbot_remember(p_topic text, p_note text) returns uuid
language plpgsql security definer set search_path = flow, public as $$
declare v uuid;
begin
  if not flow.has_role('admin', 'manager') then raise exception 'not allowed'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'nothing to remember'; end if;
  insert into flow.danbot_memory (topic, note, created_by) values (coalesce(nullif(trim(p_topic), ''), 'general'), p_note, auth.uid()::text) returning id into v;
  return v;
end $$;

create or replace function public.danbot_forget(p_id uuid) returns boolean
language plpgsql security definer set search_path = flow, public as $$
begin
  if not flow.has_role('admin', 'manager') then raise exception 'not allowed'; end if;
  update flow.danbot_memory set is_active = false where id = p_id;
  return found;
end $$;

-- One call that returns the whole state of the operation, so Danbot can answer straight away.
create or replace function public.danbot_pulse() returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'generated_at', now(),
    'headline', (select to_jsonb(h) from public.ui_metric_headline h limit 1),
    'orders_by_status', coalesce((select jsonb_object_agg(order_status, c) from (select order_status::text order_status, count(*) c from public.ui_orders group by 1) s), '{}'::jsonb),
    'orders_overdue', (select count(*) from public.ui_orders where is_overdue),
    'orders_due_today', (select count(*) from public.ui_orders where is_due_today),
    'orders_at_risk', coalesce((select jsonb_agg(x) from (select order_ref, customer_name, due_date, order_status, risk_score, units_short, is_vip from public.ui_orders where risk_score is not null order by risk_score desc nulls last limit 8) x), '[]'::jsonb),
    'orders_due_soon', coalesce((select jsonb_agg(x) from (select order_ref, customer_name, due_date, days_to_due, order_status, alloc_state, units_short from public.ui_orders where days_to_due is not null and days_to_due <= 3 and order_status <> 'ready_for_dispatch' order by days_to_due, order_ref limit 12) x), '[]'::jsonb),
    'exceptions_by_severity', coalesce((select jsonb_object_agg(severity, c) from (select severity, count(*) c from public.ui_exceptions where status not in ('resolved', 'closed') group by 1) s), '{}'::jsonb),
    'exceptions_top', coalesce((select jsonb_agg(x) from (select exc_ref, type_code, severity, description, owner, is_blocking, age_hours, order_refs, recommended_action from public.ui_exceptions where status not in ('resolved', 'closed') order by severity_rank, age_hours desc nulls last limit 10) x), '[]'::jsonb),
    'exceptions_unowned', (select count(*) from public.ui_exceptions where status not in ('resolved', 'closed') and needs_owner),
    'overdue_pos', coalesce((select jsonb_agg(x) from (select po_number, supplier, expected_date, days_overdue, units_outstanding, orders_waiting from public.ui_overdue_pos order by days_overdue desc limit 8) x), '[]'::jsonb),
    'shortages_top', coalesce((select jsonb_agg(x) from (select sku, product_name, units_short, orders_affected, earliest_due, on_order from public.ui_shortages order by earliest_due nulls last, units_short desc limit 10) x), '[]'::jsonb),
    'dispatch_ready', (select count(*) from public.ui_dispatch_queue where can_pack),
    'sync', coalesce((select jsonb_agg(jsonb_build_object('workflow', workflow, 'last_ok_at', last_ok_at, 'status', last_status, 'error', last_error)) from public.ui_sync_runs), '[]'::jsonb),
    'insights_open', (select count(*) from public.ui_danbot_insights where status in ('open', 'seen'))
  )
$$;
-- The list of Flow screens (ui_ views) and their columns, so Danbot always knows what exists as the app grows.
create or replace function public.danbot_views() returns jsonb
language sql stable set search_path = public as $$
  select coalesce(jsonb_object_agg(table_name, cols), '{}'::jsonb) from (
    select table_name::text as table_name, jsonb_agg(column_name::text order by ordinal_position) as cols
    from information_schema.columns where table_schema = 'public' and table_name like 'ui\_%' group by table_name) s
$$;

grant execute on function public.danbot_pulse() to authenticated;
grant execute on function public.danbot_views() to authenticated;

grant execute on function public.danbot_upsert_insights(jsonb), public.danbot_resolve_missing(text, text[]), public.danbot_set_insight(uuid, text),
  public.danbot_log_action(text, text, text, jsonb, boolean, jsonb), public.danbot_log_run(text, boolean, jsonb, text),
  public.danbot_remember(text, text), public.danbot_forget(uuid) to authenticated;
revoke execute on function public.danbot_upsert_insights(jsonb), public.danbot_resolve_missing(text, text[]), public.danbot_set_insight(uuid, text),
  public.danbot_log_action(text, text, text, jsonb, boolean, jsonb), public.danbot_log_run(text, boolean, jsonb, text),
  public.danbot_remember(text, text), public.danbot_forget(uuid), public.danbot_pulse(), public.danbot_views() from anon, public;
