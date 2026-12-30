-- Finishing the last job on an order moves it to packing, and it stays there.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
create or replace function pg_temp.st(p text) returns text language sql as $$ select order_status::text from flow.orders where deco_order_id = p $$;
create or replace function pg_temp.finish(p text, p_method text, p_units int, p_note text default null) returns void language plpgsql as $$
declare s uuid; r jsonb; begin
  select js.id into s from flow.job_steps js join flow.orders o on o.id = js.order_id where o.deco_order_id = p and js.method_code = p_method;
  update flow.job_steps set status = 'in_progress', started_at = now() where id = s;
  r := flow.fl_stop(s, p_units, true, p_note, 'tester'); if not (r->>'ok')::boolean then raise exception '%', r; end if; end $$;
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, total_units, decoration_methods, is_active)
  select x, '#' || x, 'Finish Co', now() + interval '9 days', 'ready_for_production', true, 1, 6, m, true
  from (values ('FP1', '{embroidery}'::text[]), ('FP2', '{dtf,embroidery}'), ('FP3', '{embroidery}'), ('FP4', '{embroidery}'), ('FP5', '{embroidery}'), ('FP6', '{dtf,embroidery}')) v(x, m);
insert into flow.order_lines (order_id, deco_workflow_item_id, sku, product_name, qty_required, decoration_methods) select id, 'FW-' || deco_order_id, 'FP-TEE', 'Tee', 6, decoration_methods from flow.orders where customer_name = 'Finish Co';
-- FP6 has a print with no job in Flow (that method is switched off here), so Flow cannot call it made
insert into flow.job_steps (order_id, method_code, step_no, status, units) select o.id, m, 1, 'ready', 6 from flow.orders o, unnest(o.decoration_methods) m where o.customer_name = 'Finish Co' and not (o.deco_order_id = 'FP6' and m = 'dtf');
insert into flow.order_tags (order_id, tag_code) select id, 'person_packing' from flow.orders where deco_order_id = 'FP4';

select pg_temp.finish('FP1', 'embroidery', 6);
select pg_temp.assert(pg_temp.st('FP1') = 'ready_for_dispatch' and (select stage = 'ready' from public.ui_dispatch_queue where order_ref = '#FP1'), 'a finished order is ready to pack');
select pg_temp.assert(exists (select 1 from flow.audit_log where action = 'made_to_dispatch' and entity_id = '#FP1'), 'the move is recorded');
select pg_temp.finish('FP2', 'dtf', 6);
select pg_temp.assert(pg_temp.st('FP2') = 'ready_for_production' and not exists (select 1 from public.ui_dispatch_queue where order_ref = '#FP2'), 'an order with another job to do waits');
select pg_temp.finish('FP2', 'embroidery', 6);
select pg_temp.assert(pg_temp.st('FP2') = 'ready_for_dispatch', 'it moves when the last job is finished');
select pg_temp.finish('FP6', 'embroidery', 6);
select pg_temp.assert(pg_temp.st('FP6') = 'ready_for_production', 'a method Flow has no job for is not taken as made');

select pg_temp.finish('FP3', 'embroidery', 4, 'Two were faulty');
select pg_temp.assert((select stage = 'blocked' from public.ui_dispatch_queue where order_ref = '#FP3') and (select flow.dispatch_state(id)->'blockers'->>0 = 'Only 4 of 6 are made (embroidery). Reason given: Two were faulty' from flow.orders where deco_order_id = 'FP3'),
  'a short order is on the packing screen but cannot just be packed: ' || (select flow.dispatch_state(id)::text from flow.orders where deco_order_id = 'FP3'));
update flow.orders set deco_status = 2 where deco_order_id = 'FP3';
select pg_temp.assert((select stage = 'ready' from public.ui_dispatch_queue where order_ref = '#FP3'), 'DecoNetwork saying it is complete clears it');

select pg_temp.finish('FP4', 'embroidery', 6);
select pg_temp.assert(pg_temp.st('FP4') = 'ready_for_dispatch' and (select flow.pp_pending(o) from flow.orders o where deco_order_id = 'FP4') and (select waiting from public.ui_person_packing where order_id = (select id from flow.orders where deco_order_id = 'FP4')), 'names are packed by person first');

-- DecoNetwork moving on, and coming off hold, do not send a made order back
update flow.orders set deco_status = 9, order_status = 'awaiting_stock' where deco_order_id = 'FP1';
select pg_temp.assert(pg_temp.st('FP1') = 'ready_for_dispatch', 'a made order stays in packing');
update flow.orders set order_status = 'on_hold' where deco_order_id = 'FP1';
select pg_temp.assert(pg_temp.st('FP1') = 'on_hold', 'it can still be held');
update flow.orders set order_status = 'ready_for_production' where deco_order_id = 'FP1';
select pg_temp.assert(pg_temp.st('FP1') = 'ready_for_dispatch', 'and goes back to packing when it is let go');
update flow.orders set order_status = 'in_production' where deco_order_id = 'FP5';
select pg_temp.assert(pg_temp.st('FP5') = 'in_production', 'an order that is not made is left alone');
-- more added after it was finished
update flow.order_lines set qty_required = 8 where deco_workflow_item_id = 'FW-FP1';
select pg_temp.assert((select flow.dispatch_state(id)->'blockers'->>0 = 'Only 6 of 8 are made (embroidery)' from flow.orders where deco_order_id = 'FP1'), 'garments added afterwards are noticed');
-- already shipped
update flow.orders set shipped_at = now(), order_status = 'dispatched' where deco_order_id = 'FP2';
update flow.job_steps set status = 'ready' where order_id = (select id from flow.orders where deco_order_id = 'FP2') and method_code = 'dtf'; update flow.job_steps set status = 'complete' where order_id = (select id from flow.orders where deco_order_id = 'FP2');
select pg_temp.assert(pg_temp.st('FP2') = 'dispatched', 'a shipped order never comes back');
select pg_temp.assert(not has_function_privilege('authenticated', 'flow.order_made_move(uuid,text)', 'execute') and not has_function_privilege('anon', 'flow.order_made_move(uuid,text)', 'execute'), 'nobody can call the move directly');

delete from flow.order_tags where order_id in (select id from flow.orders where customer_name = 'Finish Co'); delete from flow.job_steps where order_id in (select id from flow.orders where customer_name = 'Finish Co'); delete from flow.order_lines where sku = 'FP-TEE'; delete from flow.orders where customer_name = 'Finish Co';
select 'finished to packing tests passed' as result;
