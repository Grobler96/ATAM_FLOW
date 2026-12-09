-- Regression guard for database permissions. Fails the build if a privileged function becomes callable from the browser
-- or a flow table loses row level security.
do $$
declare v_bad text;
begin
  -- 1. anon must never run a security definer function in flow, or the flow_ / ui_ wrappers in public
  select string_agg(p.oid::regprocedure::text, ', ') into v_bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.prokind = 'f' and p.prosecdef
    and (n.nspname = 'flow' or (n.nspname = 'public' and (left(p.proname, 5) = 'flow_' or left(p.proname, 3) = 'ui_')))
    and has_function_privilege('anon', p.oid, 'execute');
  if v_bad is not null then raise exception 'SECURITY: anon can execute: %', v_bad; end if;

  -- 2. logged-in users may only run the allow-listed helpers (write actions go through n8n with the service role).
  --    flow.portal_can_read_artwork(text) is the storage rule behind decorator job pack downloads: it runs as the logged-in user, only answers yes/no
  --    about files in that decorator's own current packs, and returns nothing else.
  --    flow.dispatch_address / dispatch_state feed the dispatch views, which run as the logged-in user; both return null unless the caller is a team member.
  select string_agg(p.oid::regprocedure::text, ', ') into v_bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.prokind = 'f' and p.prosecdef
    and (n.nspname = 'flow' or (n.nspname = 'public' and left(p.proname, 5) = 'flow_'))
    and has_function_privilege('authenticated', p.oid, 'execute')
    and p.oid::regprocedure::text not in ('flow.is_member()', 'flow.has_role(flow.app_role[])', 'flow.order_blocking_exceptions(uuid,text)', 'flow.portal_can_read_artwork(text)',
      'flow.dispatch_address(uuid)', 'flow.dispatch_state(uuid)',
      -- profit per order: security definer so it can read DecoNetwork's sale prices; returns nothing unless the caller is a team member
      'flow.order_profit()',
      -- read-only configuration helpers used inside views that staff query (they only return settings values)
      'flow.exc_digest_cfg()', 'flow.purchasing_rules()', 'flow.portal_security()',
      -- answers only "is the caller a decorator login": used by the storage rule that confines decorators to the portal's buckets
      'flow.is_portal_login()',
      -- the storage rule that limits how many files and bytes a decorator login may store in one job's folder: answers yes or no, nothing else
      'flow.portal_upload_allowed(text)',
      -- the storage rule that lets a decorator fetch only the current DTF files of their own assigned third-party orders: answers yes or no, nothing else
      'flow.portal_can_read_dtf(text)',
      -- what each open order still needs to buy (behind the Raise purchase orders screen): returns nothing unless the caller is a team member
      'flow.po_requirements(uuid[])');
  if v_bad is not null then raise exception 'SECURITY: logged-in users can execute: %', v_bad; end if;

  -- 3. every flow table has row level security switched on
  select string_agg(c.relname, ', ') into v_bad
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'flow' and c.relkind = 'r' and not c.relrowsecurity;
  if v_bad is not null then raise exception 'SECURITY: flow tables without RLS: %', v_bad; end if;

  raise notice 'permissions_test: OK';
end $$;

do $$ begin
  if has_function_privilege('authenticated', 'public.flow_catalogue_import(jsonb,text)', 'execute') or has_function_privilege('anon', 'public.flow_catalogue_import(jsonb,text)', 'execute') then
    raise exception 'SECURITY: the service-only catalogue import is callable by browser roles';
  end if;
  raise notice 'catalogue import service wrapper: OK';
end $$;
