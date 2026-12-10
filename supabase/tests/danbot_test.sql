-- Danbot: who can do what, and that the watch cycle saves and tidies insights.
insert into flow.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000d1001', 'manager'),
  ('00000000-0000-0000-0000-0000000d1002', 'viewer')
on conflict do nothing;

-- anon cannot run any Danbot function
do $$ begin
  if has_function_privilege('anon', 'public.danbot_upsert_insights(jsonb)', 'execute')
     or has_function_privilege('anon', 'public.danbot_pulse()', 'execute')
     or has_function_privilege('anon', 'public.danbot_remember(text,text)', 'execute')
     or has_function_privilege('anon', 'public.danbot_views()', 'execute') then
    raise exception 'anon can run Danbot functions';
  end if;
end $$;

-- a manager can save insights, repeat saves count, and ones not seen again are resolved
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000d1001', false);
set role authenticated;
do $$ declare n int; r int; c int; s text;
begin
  n := public.danbot_upsert_insights('[{"fingerprint":"t:1","kind":"alert","severity":"urgent","title":"One"},{"fingerprint":"t:2","kind":"suggestion","title":"Two"}]'::jsonb);
  if n <> 2 then raise exception 'expected 2 saved, got %', n; end if;
  perform public.danbot_upsert_insights('[{"fingerprint":"t:1","kind":"alert","severity":"urgent","title":"One"}]'::jsonb);
  select seen_count into c from flow.danbot_insights where fingerprint = 't:1';
  if c <> 2 then raise exception 'seen_count should be 2, got %', c; end if;
  r := public.danbot_resolve_missing('watcher', array['t:1']);
  select status into s from flow.danbot_insights where fingerprint = 't:2';
  if r <> 1 or s <> 'resolved' then raise exception 'resolve_missing failed (% %)', r, s; end if;
  perform public.danbot_remember('rule', 'Hello');
  if (select count(*) from public.ui_danbot_memory) <> 1 then raise exception 'memory not saved'; end if;
  perform public.danbot_log_run('watch', true, '{}'::jsonb, null);
  if public.danbot_pulse() is null then raise exception 'pulse empty'; end if;
  if public.danbot_views() -> 'ui_danbot_insights' is null then raise exception 'views list missing danbot view'; end if;
end $$;
reset role;

-- a viewer can read and mark things seen, but cannot save or remember
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000d1002', false);
set role authenticated;
do $$ declare ok boolean := false; id1 uuid;
begin
  select id into id1 from public.ui_danbot_insights where title = 'One';
  if id1 is null then raise exception 'viewer cannot read insights'; end if;
  perform public.danbot_set_insight(id1, 'seen');
  begin perform public.danbot_upsert_insights('[]'::jsonb); exception when others then ok := true; end;
  if not ok then raise exception 'viewer could save insights'; end if;
  ok := false;
  begin perform public.danbot_remember('x', 'y'); exception when others then ok := true; end;
  if not ok then raise exception 'viewer could add memory'; end if;
end $$;
reset role;

-- a signed-in person with no role sees nothing
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000d1003', false);
set role authenticated;
do $$ begin if (select count(*) from public.ui_danbot_insights) <> 0 then raise exception 'non-member can read insights'; end if; end $$;
reset role;
select 'danbot ok' as result;
