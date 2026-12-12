-- Missing-PO rule: who is flagged, shadow vs live, entering a PO, releasing without one, and who may do what.
insert into flow.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000e1001', 'manager'),
  ('00000000-0000-0000-0000-0000000e1002', 'viewer')
on conflict do nothing;
insert into flow.orders (deco_order_id, order_ref, customer_name, customer_po, due_date, order_status, deco_status, stock_secured, total_units) values
  ('PO1', '#PO1', 'PPG Architectural Coatings UK Ltd', null, now() + interval '5 days', 'awaiting_stock', 1, false, 5),
  ('PO2', '#PO2', 'PPG Architectural Coatings UK Ltd', 'TBC', now() + interval '5 days', 'awaiting_stock', 1, false, 5),
  ('PO3', '#PO3', 'Bell Lighting', 'BL-4471', now() + interval '5 days', 'awaiting_stock', 1, false, 5),
  ('PO4', '#PO4', 'Some Other Customer', null, now() + interval '5 days', 'awaiting_stock', 1, false, 5);

do $$ declare n int; begin
  if flow.po_is_real(null) or flow.po_is_real('  ') or flow.po_is_real('tbc') or flow.po_is_real('N/A') or flow.po_is_real('-') then raise exception 'placeholder counted as a PO'; end if;
  if not flow.po_is_real('PO-12345') or not flow.po_is_real('BL4471') then raise exception 'real PO not accepted'; end if;
  select count(*) into n from public.ui_po_check;
  if n <> 2 then raise exception 'expected 2 flagged orders (blank and TBC on PPG), got %', n; end if;
  if exists (select 1 from public.ui_po_check where order_ref in ('#PO3', '#PO4')) then raise exception 'a good PO or an unlisted customer was flagged'; end if;
  -- shadow: nothing is held
  if (flow.po_apply('t')->>'held')::int <> 0 then raise exception 'shadow mode must not hold'; end if;
  if exists (select 1 from flow.orders where order_status = 'on_hold') then raise exception 'shadow mode held an order'; end if;
end $$;

-- a viewer cannot change rules, the mode, or waive; a manager can
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000e1002', false);
set role authenticated;
do $$ begin
  if (public.po_rule_set_mode('live', 'testing the switch')->>'ok')::boolean then raise exception 'viewer switched the mode'; end if;
  if (public.po_rule_save(null, 'X', 'xyz', true, 'testing reason')->>'ok')::boolean then raise exception 'viewer saved a rule'; end if;
  if (public.po_rule_waive((select id from flow.orders where order_ref = '#PO1'), 'testing reason')->>'ok')::boolean then raise exception 'viewer waived a PO'; end if;
end $$;
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000e1001', false);
set role authenticated;
do $$ declare r jsonb; o1 uuid; o2 uuid; s text; begin
  select id into o1 from flow.orders where order_ref = '#PO1'; select id into o2 from flow.orders where order_ref = '#PO2';
  if not (public.po_rule_save(null, 'Test rule', 'other customer', true, 'testing reason')->>'ok')::boolean then raise exception 'manager could not add a rule'; end if;
  if (select count(*) from public.ui_po_check) <> 3 then raise exception 'new rule did not flag the other customer'; end if;
  if not (public.po_rule_set_mode('live', 'testing live mode')->>'ok')::boolean then raise exception 'manager could not switch to live'; end if;
  r := public.po_rule_apply();
  if (r->>'held')::int <> 3 then raise exception 'live mode should hold 3, got %', r; end if;
  select order_status::text into s from flow.orders where id = o1; if s <> 'on_hold' then raise exception 'PO1 not held'; end if;
  -- a real PO typed in lifts the hold
  if not (public.po_rule_enter(o1, 'PPG-7788')->>'released')::boolean then raise exception 'entering a PO did not release'; end if;
  select order_status::text into s from flow.orders where id = o1; if s = 'on_hold' then raise exception 'PO1 still held'; end if;
  if public.po_rule_enter(o1, 'tbc')::jsonb->>'ok' = 'true' then raise exception 'a placeholder was accepted as a PO'; end if;
  -- releasing without a PO leaves the order alone from now on
  if not (public.po_rule_waive(o2, 'Customer confirmed no PO this time')->>'released')::boolean then raise exception 'waive did not release'; end if;
  perform public.po_rule_apply();
  select order_status::text into s from flow.orders where id = o2; if s = 'on_hold' then raise exception 'waived order was held again'; end if;
  if exists (select 1 from public.ui_po_check where order_ref in ('#PO1', '#PO2')) then raise exception 'fixed or waived orders still flagged'; end if;
end $$;
reset role;

-- anon cannot run any of it
do $$ begin
  if has_function_privilege('anon', 'public.po_rule_enter(uuid,text)', 'execute') or has_function_privilege('anon', 'public.po_rule_apply()', 'execute')
     or has_table_privilege('anon', 'public.ui_po_check', 'select') then raise exception 'anon can reach the PO rule'; end if;
end $$;
select 'po_rule ok';
