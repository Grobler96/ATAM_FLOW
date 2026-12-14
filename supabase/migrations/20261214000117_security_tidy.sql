-- Security tidy-up from the 14 Dec audit. Nothing here changes what a normal Flow user sees.
--
-- 1. Dispatch webhook: a database check the webhook can call to ask "is this login allowed to mark orders dispatched?".
--    Allowed: anyone with a Flow role (admin, manager, ...) and ATAM GO superusers. Everyone else (decorator portal logins,
--    accounts with no role) is refused. Only the automation (service role) can call it.
-- 2. Helper functions get a fixed search path, so they cannot be pointed at look-alike objects.
-- 3. Four views that ran with their owner's permissions now run with the caller's, so they follow the table policies.
--    Superusers see the same rows as before; a login with no access to a customer's rows no longer sees them.
--    To undo any one: alter view public.<name> set (security_invoker = false);

create or replace function flow.dispatch_caller_ok(p_user uuid)
returns boolean language sql stable security definer set search_path = flow, public as $$
  select p_user is not null and (
    exists (select 1 from flow.user_roles r where r.user_id = p_user)
    or exists (select 1 from public.profiles p where p.id = p_user and p.is_superuser is true)
  )
$$;
revoke all on function flow.dispatch_caller_ok(uuid) from public, anon, authenticated;
grant execute on function flow.dispatch_caller_ok(uuid) to service_role;

create or replace function public.flow_dispatch_caller_ok(p_user uuid)
returns boolean language sql stable security definer set search_path = flow, public as $$
  select flow.dispatch_caller_ok(p_user)
$$;
revoke all on function public.flow_dispatch_caller_ok(uuid) from public, anon, authenticated;
grant execute on function public.flow_dispatch_caller_ok(uuid) to service_role;

do $t$
declare r record;
begin
  for r in
    select p.oid::regprocedure as fn
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where ((n.nspname = 'flow' and p.proname in ('exc_unresolved','po_is_real','po_value','po_actor','html_escape','text_to_html','drive_rank',
             'block_count_log_mutation','block_exception_log_mutation','exc_sev_rank','dtf_size_text','drive_process','dtf_html_esc',
             'artwork_signature','emb_actor','emb_html_esc','drive_parse_name','hist_method'))
        or (n.nspname = 'public' and p.proname = 'wb_norm'))
      and p.proconfig is null
  loop
    execute format('alter function %s set search_path = flow, public, pg_temp', r.fn);
  end loop;
end $t$;

do $v$
declare v text;
begin
  foreach v in array array['customer_spend_facts','customer_spend_lines','po_line_cost_fallback','sales_lines_outstanding'] loop
    -- these views belong to ATAM GO; a database without them (such as the test build) is simply skipped
    if to_regclass('public.' || v) is not null then
      execute format('alter view public.%I set (security_invoker = true)', v);
    end if;
  end loop;
end $v$;
