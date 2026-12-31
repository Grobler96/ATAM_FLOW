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
  if not exists (select 1 from public.ui_pen where order_ref = '#PO1' and codes like '%no_po%') then raise exception 'switching it on did not put PO1 in the pen'; end if;
  r := public.po_rule_apply();
  if (r->>'held')::int <> 3 then raise exception 'live mode should hold 3, got %', r; end if;
  select order_status::text into s from flow.orders where id = o1; if s <> 'awaiting_stock' then raise exception 'the pen must not change the order status, got %', s; end if;
  -- a real PO typed in lifts the hold
  if not (public.po_rule_enter(o1, 'PPG-7788')->>'released')::boolean then raise exception 'entering a PO did not release'; end if;
  if (select codes from public.ui_pen where order_id = o1) like '%no_po%' then raise exception 'PO1 still held'; end if;
  if public.po_rule_enter(o1, 'tbc')::jsonb->>'ok' = 'true' then raise exception 'a placeholder was accepted as a PO'; end if;
  -- releasing without a PO leaves the order alone from now on
  if not (public.po_rule_waive(o2, 'Customer confirmed no PO this time')->>'released')::boolean then raise exception 'waive did not release'; end if;
  perform public.po_rule_apply();
  if (select codes from public.ui_pen where order_id = o2) like '%no_po%' then raise exception 'waived order was held again'; end if;
  if exists (select 1 from public.ui_po_check where order_ref in ('#PO1', '#PO2')) then raise exception 'fixed or waived orders still flagged'; end if;
end $$;
reset role;

-- anon cannot run any of it
do $$ begin
  if has_function_privilege('anon', 'public.po_rule_enter(uuid,text)', 'execute') or has_function_privilege('anon', 'public.po_rule_apply()', 'execute')
     or has_table_privilege('anon', 'public.ui_po_check', 'select') then raise exception 'anon can reach the PO rule'; end if;
end $$;

-- a missing PO in the holding pen: who is held, what it stops, and what is left alone. Complete orders, so a missing PO is the only thing wrong.
insert into public.upcoming_orders (order_id, customer_name, order_status, date_due, total_quantity, processes, synced_at, shipping_method, shipping_address, buyer_name, buyer_email)
select v, 'Bell Lighting', 9, now() + interval '8 days', 10, '{WEMB}', now(), 'Courier', 'Bell Lighting, 1 High Street, Leeds, LS1 4AB, GB', 'Sam Buyer', 'sam@example.test' from unnest(array['PO5','PO6','PO7','PO8']) v;
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, deco_status, stock_secured, total_units, decoration_methods)
select v, '#' || v, 'Bell Lighting', now() + interval '8 days', (case v when 'PO6' then 'in_production' else 'ready_for_production' end)::flow.order_status, 1, true, 10, '{embroidery}' from unnest(array['PO5','PO6','PO7','PO8']) v;
insert into flow.order_lines (deco_workflow_item_id, order_id, sku, colour, size, product_name, qty_required, decoration_methods)
select 'L-' || deco_order_id, id, 'PO-POLO-M', 'Navy', 'M', 'Polo', 10, '{embroidery}' from flow.orders where deco_order_id in ('PO5','PO6','PO7','PO8');
insert into flow.producers (code, name, is_active) values ('POTEST', 'PO test decorator', true);
create or replace function pg_temp.pid(p text) returns uuid language sql as $$ select id from flow.orders where deco_order_id = p $$;
create or replace function pg_temp.pen(p text) returns text language sql as $$ select coalesce((select string_agg(d->>'code', ',') from public.ui_pen, jsonb_array_elements(defects) d where order_id = pg_temp.pid(p) and d->>'code' <> 'artwork'), '') $$;   -- artwork is only noted on a case, it never holds an order
create or replace function pg_temp.must(ok boolean, msg text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'PO pen: %', msg; end if; end $$;
create or replace function pg_temp.send(p text) returns jsonb language sql as $$ select flow.create_outbound_movement((select id from flow.producers where name = 'PO test decorator'),
  (select jsonb_agg(jsonb_build_object('order_line_id', id, 'qty', 1)) from flow.order_lines where order_id = pg_temp.pid(p)), 't') $$;
-- PO8 went out before the check ever saw it
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.send('PO8') as sent8 \gset
select pg_temp.must((:'sent8'::jsonb->>'ok')::boolean, 'PO8 could not be sent: ' || :'sent8');
-- nobody presses anything: the ordinary half-hourly check finds it
select flow.exceptions_detect_all();
select pg_temp.must(pg_temp.pen('PO5') = 'no_po' and pg_temp.pen('PO7') = 'no_po', 'a new order with no PO goes into the pen by itself');
select pg_temp.must(pg_temp.pen('PO6') = '' and pg_temp.pen('PO8') = '', 'an order being made or already with a decorator is left alone');
select pg_temp.must((select bool_and(too_late and not held_for_po) and count(*) = 2 from public.ui_po_check where order_ref in ('#PO6', '#PO8')), 'they are still listed');
select pg_temp.must(not exists (select 1 from jsonb_array_elements(flow.scheduler_input()->'orders') x where x->>'id' = pg_temp.pid('PO5')::text), 'held order is not planned');
select pg_temp.send('PO5') as sent5 \gset
select pg_temp.must(not (:'sent5'::jsonb->>'ok')::boolean and :'sent5' like '%PO number%', 'held order cannot go to a decorator: ' || :'sent5');
insert into flow.operators (name, is_active) values ('PO tester', true);
insert into flow.job_steps (order_id, step_no, method_code, status) values (pg_temp.pid('PO5'), 1, 'embroidery', 'ready');
select flow.fl_start((select id from flow.job_steps where order_id = pg_temp.pid('PO5')), (select id from flow.operators where name = 'PO tester'), 't') as st5 \gset
select pg_temp.must(not (:'st5'::jsonb->>'ok')::boolean and :'st5' like '%PO number%', 'a job on it cannot be started: ' || :'st5');
-- once held it stays held, even if the status moves on
update flow.orders set order_status = 'in_production' where deco_order_id = 'PO7'; select flow.pen_refresh();
select pg_temp.must(pg_temp.pen('PO7') = 'no_po', 'a held order does not slip out when its status changes');
-- a PO arriving from DecoNetwork lets it go
update flow.orders set customer_po = 'BL-9001' where deco_order_id = 'PO7'; select flow.pen_refresh();
select pg_temp.must(pg_temp.pen('PO7') = '', 'a PO from DecoNetwork releases it');
-- who to ask: staff yes, view only no
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000e1002', false);
set role authenticated; select public.po_ask_who((select id from flow.orders where order_ref = '#PO5')) as who_v \gset
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000e1001', false);
set role authenticated; select public.po_ask_who((select id from flow.orders where order_ref = '#PO5')) as who_m \gset
select public.po_ask_who((select id from flow.orders where order_ref = '#PO7')) as who_n \gset
select public.po_rule_waive((select id from flow.orders where order_ref = '#PO5'), 'Urgent, they will send it later') as w5 \gset
reset role;
select pg_temp.must(:'who_v' not like '%example.test%' and :'who_m' like '%sam@example.test%' and :'who_n' not like '%example.test%', 'contact only for staff, only when the PO is missing');
select pg_temp.must((:'w5'::jsonb->>'released')::boolean and pg_temp.pen('PO5') = '', 'letting it go takes it out of the pen');
select pg_temp.must(exists (select 1 from flow.pen_log where order_ref = '#PO5' and kind = 'waived' and detail like '%Urgent%'), 'and is written in the pen history');
select pg_temp.must(not has_function_privilege('anon', 'public.po_ask_who(uuid)', 'execute'), 'anon can see contacts');
-- back to shadow: the pen lets go of everything held only for a PO
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, deco_status, total_units, decoration_methods) values ('PO9', '#PO9', 'Bell Lighting', now() + interval '8 days', 'awaiting_stock', 1, 10, '{embroidery}');
select flow.pen_refresh(); select pg_temp.must(pg_temp.pen('PO9') like '%no_po%', 'PO9 held');
set role authenticated; select public.po_rule_set_mode('shadow', 'testing the switch back'); reset role;
select pg_temp.must(pg_temp.pen('PO9') not like '%no_po%', 'shadow mode holds nothing for a PO');
select 'po_rule ok';
