-- Person packing step and "nothing to decorate goes straight to dispatch" (supabase/migrations/20261203000100).
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, total_units, decoration_methods, third_party_flag) values
 ('PF1', '#PF1', 'Names Co',   now() + interval '5 days', 'ready_for_production', true, 1, 10, '{embroidery}', false),
 ('PF2', '#PF2', 'Trousers Co', now() + interval '5 days', 'ready_for_production', true, 1, 6,  '{}',           false),
 ('PF3', '#PF3', 'Plain Co',    now() + interval '5 days', 'ready_for_production', true, 1, 4,  '{}',           false),
 ('PF4', '#PF4', 'Busy Co',     now() + interval '5 days', 'ready_for_production', true, 1, 4,  '{embroidery}', false);
select id as o1 from flow.orders where deco_order_id = 'PF1' \gset
select id as o2 from flow.orders where deco_order_id = 'PF2' \gset
select id as o3 from flow.orders where deco_order_id = 'PF3' \gset
select id as o4 from flow.orders where deco_order_id = 'PF4' \gset
insert into flow.order_tags (order_id, tag_code, quantity) values (:'o1', 'person_packing', 4), (:'o2', 'person_packing', 2);
insert into flow.order_facts (order_id, decoration_count) values (:'o2', 0), (:'o4', 0);   -- PF3 has no facts yet; PF4 says 0 decorations but has an embroidery method

-- nothing to decorate: only an order with facts saying 0, no methods, and ready for production moves
select pg_temp.assert(flow.skip_decoration_sweep('test') = 1, 'exactly one order is sent straight to dispatch');
select pg_temp.assert((select order_status from flow.orders where id = :'o2') = 'ready_for_dispatch', 'PF2 moved to dispatch');
select pg_temp.assert((select status_reason from flow.orders where id = :'o2') like 'Nothing to decorate%', 'the reason is written on the order');
select pg_temp.assert((select order_status from flow.orders where id = :'o3') = 'ready_for_production', 'no facts yet: left alone');
select pg_temp.assert((select order_status from flow.orders where id = :'o4') = 'ready_for_production', 'has a decoration method: left alone');
select pg_temp.assert((select order_status from flow.orders where id = :'o1') = 'ready_for_production', 'order without facts: left alone');
select pg_temp.assert(flow.skip_decoration_sweep('test') = 0, 'running it again changes nothing');
select pg_temp.assert(exists (select 1 from flow.audit_log where action = 'no_decoration_to_dispatch' and entity_id = '#PF2'), 'the move is audited');
select pg_temp.assert(pg_get_functiondef('flow.order_facts_ingest(jsonb,text)'::regprocedure) like '%skip_decoration_sweep%', 'the hourly facts read runs the sweep');

-- an order on hold or awaiting stock never moves
update flow.orders set order_status = 'on_hold' where id = :'o3';
insert into flow.order_facts (order_id, decoration_count) values (:'o3', 0);
select pg_temp.assert(flow.skip_decoration_sweep('test') = 0, 'on hold: left alone');

-- person packing: PF2 is finished and tagged, so it waits
select pg_temp.assert((select waiting from public.ui_person_packing where order_id = :'o2'), 'PF2 waits in person packing');
select pg_temp.assert((select names from public.ui_person_packing where order_id = :'o2') = 2, 'board shows the number of names');
select pg_temp.assert(not exists (select 1 from public.ui_person_packing where order_id = :'o3'), 'untagged orders are not on the packing list');
select pg_temp.assert((flow.dispatch_state(:'o2')->'blockers')::text like '%person packing%', 'dispatch is blocked until it is packed');
select pg_temp.assert(not (flow.dispatch_state(:'o2')->>'can_pack')::boolean, 'cannot pack parcels yet');
-- not finished yet: refused
select pg_temp.assert(not (flow.pp_mark_packed(:'o1', 'wh')->>'ok')::bool, 'cannot be marked packed before production is finished');
-- an untagged order cannot be marked
select pg_temp.assert(not (flow.pp_mark_packed(:'o4', 'wh')->>'ok')::bool, 'an order without the tag cannot be marked');
-- mark packed
select pg_temp.assert((flow.pp_mark_packed(:'o2', 'wh')->>'ok')::bool, 'marked packed');
select pg_temp.assert((flow.pp_mark_packed(:'o2', 'wh')->>'already')::bool, 'marking twice is harmless');
select pg_temp.assert(not (select waiting from public.ui_person_packing where order_id = :'o2'), 'no longer waiting');
select pg_temp.assert((select person_packed_by from flow.orders where id = :'o2') = 'wh', 'who packed it is kept');
select pg_temp.assert(not ((flow.dispatch_state(:'o2')->'blockers')::text like '%person packing%'), 'dispatch no longer blocked by person packing');
select pg_temp.assert(exists (select 1 from flow.audit_log where action = 'person_packed' and entity_id = '#PF2'), 'audited');
-- undo needs a reason
select pg_temp.assert(not (flow.pp_undo(:'o2', '', 'wh')->>'ok')::bool, 'undo needs a reason');
select pg_temp.assert((flow.pp_undo(:'o2', 'one box missed', 'wh')->>'ok')::bool, 'undo works');
select pg_temp.assert((select waiting from public.ui_person_packing where order_id = :'o2'), 'back in person packing');
-- no undo once shipped
update flow.orders set person_packed_at = now(), shipped_at = now() where id = :'o2';
select pg_temp.assert(not (flow.pp_undo(:'o2', 'too late', 'wh')->>'ok')::bool, 'no undo after shipping');
-- grants: service role only
select pg_temp.assert(not has_function_privilege('authenticated', 'public.flow_pp_mark_packed(uuid,text)', 'execute'), 'wrapper is not open to signed-in users');
select pg_temp.assert(has_function_privilege('service_role', 'public.flow_pp_mark_packed(uuid,text)', 'execute'), 'the workflow can call it');
select 'production_flow_test OK' as result;
