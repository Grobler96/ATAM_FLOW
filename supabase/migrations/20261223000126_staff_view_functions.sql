-- 23 Dec 2026: seven screens' lists could not load for anyone signed in ("permission denied for function ...").
--
-- The staff views run as the person looking at them (security_invoker), and a view needs that person to be allowed to run every function it calls. Five functions were closed to signed-in users by the blanket revoke in migration 4 (or later), so these views failed: ui_artwork_status, ui_job_packs, ui_tp_orders, ui_dtf_third_party,
-- ui_order_decorator, ui_order_decorator_named and ui_qc_standards.
--
-- Three of them ran with the owner's rights, which would have let any login (a decorator, or someone from another app on this project) read any order through them. They only
-- read tables the team can already read, so they now run with the caller's rights: the team sees everything, anyone else sees nothing. The engine and the service role are not
-- affected (their callers run as the owner, or bypass row security). flow.setting already runs with the caller's rights.
alter function flow.artwork_issues(uuid) security invoker;
alter function flow.order_artwork_sig(uuid) security invoker;
alter function flow.order_completion_check(uuid) security invoker;

do $$ declare f text; begin
  foreach f in array array['flow.artwork_issues(uuid)', 'flow.order_artwork_sig(uuid)', 'flow.order_completion_check(uuid)', 'flow.setting(text)'] loop
    execute format('revoke all on function %s from public, anon', f); execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- flow.dtf_decorator stays closed to browser logins (portal_dtf_test insists on it), so the third-party DTF list works the decorator out itself, by the same rule. Every row in this
-- view is a third-party order, so the rule is: the order's own decorator, else the default one. Same columns, same rows.
create or replace view public.ui_dtf_third_party with (security_invoker = true) as
  select i.id, i.order_id, o.order_ref, o.customer_name, o.due_date, i.deco_line_id, ln.product_name, i.area, i.qty, i.status,
         d.producer_id, p.name as producer_name,
         a.id as artwork_id, a.thumbnail_url, a.file_format, a.storage_status, a.content_hash, i.status_by, i.status_at, i.updated_at
  from flow.dtf_items i
  join flow.orders o on o.id = i.order_id
  cross join lateral (select coalesce(o.producer_id, nullif(flow.setting('third_party.default_producer')->>'producer_id', '')::uuid) as producer_id) d
  left join flow.producers p on p.id = d.producer_id
  left join lateral (select l.product_name from flow.order_lines l where l.order_id = i.order_id and l.deco_line_id = i.deco_line_id order by l.id limit 1) ln on true
  left join lateral (select x.* from flow.artwork_files x where x.order_id = i.order_id and coalesce(x.deco_line_id, '') = i.deco_line_id and x.area = regexp_replace(i.area, ' \(\d+\)$', '')
                       and lower(coalesce(x.process, '')) = 'dtf' and x.is_current order by x.version desc limit 1) a on true
  where i.is_current and o.is_active and i.batch_id is null and flow.order_scope(o) = 'third_party' and flow.is_member();
