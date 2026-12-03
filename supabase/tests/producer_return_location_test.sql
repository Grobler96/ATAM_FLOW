-- After a producer order comes back and is booked in, the order must stop saying "With producer" (flow.v_order_accountability).
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
update flow.flow_settings set value = jsonb_set(value, '{enforce_before_dispatch}', 'false') where key = 'artwork.options';

insert into flow.producers (code, name, address, contact_name, turnaround_days, can_direct_dispatch, capable_methods)
  values ('PRL', 'Return Loc Embroidery', '3 Mill Lane', 'Rae', 3, true, '{embroidery}');
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, priority, total_units)
  values ('PRL1', '#PRL1', 'Return Loc FC', '2026-12-20 12:00+00', 'ready_for_production', true, 1, 0, 20);
insert into flow.order_lines (deco_workflow_item_id, order_id, sku, colour, size, garment_type, product_name, qty_required, decoration_methods)
  select 'PRLL1', o.id, 'PRL-BLK-M', 'Black', 'M', 'Polos', 'Polo shirt', 20, '{embroidery}' from flow.orders o where o.deco_order_id = 'PRL1';
select flow.generate_bins('OUT', 'OUT', 3);
select id as prl from flow.producers where code = 'PRL' \gset
select id as ol from flow.order_lines where deco_workflow_item_id = 'PRLL1' \gset
select id as oid from flow.orders where deco_order_id = 'PRL1' \gset
create temp table r (k text primary key, j jsonb);

insert into r select 'c', flow.create_outbound_movement(:'prl', jsonb_build_array(jsonb_build_object('order_line_id', :'ol', 'qty', 20)), 'tester');
select j->>'movement_code' as mv from r where k = 'c' \gset
select id as mvid from flow.tp_movements where movement_code = :'mv' \gset
select flow.tp_scan(:'mv', 'picked', 'tester');
select flow.tp_scan(:'mv', 'packed', 'tester', '{"cartons": 1}');
select flow.tp_scan(:'mv', 'dispatched', 'tester', '{"date": "2026-12-01", "carrier": "DPD"}');
select pg_temp.assert((select location like 'With producer: Return Loc Embroidery' from flow.v_order_accountability where order_id = :'oid'), 'in transit to producer shows With producer');
select flow.tp_scan(:'mv', 'received_by_producer', 'producer');
select flow.tp_scan(:'mv', 'production_started', 'producer');
select pg_temp.assert((select location like 'With producer%' from flow.v_order_accountability where order_id = :'oid'), 'at producer shows With producer');

-- part comes back: the rest is still with the producer
select id as it from flow.tp_movement_items where movement_id = :'mvid' \gset
select flow.tp_record_return(:'mv', jsonb_build_array(jsonb_build_object('item_id', :'it', 'qty_received', 8)), 'tester');
select pg_temp.assert((select sum(qty) from flow.stock_custody where order_line_id = :'ol' and location_state = 'returned_to_warehouse') = 8, '8 units booked back into the warehouse');
select pg_temp.assert((select location like 'With producer%' from flow.v_order_accountability where order_id = :'oid'), 'partial return: 12 units still with the producer');

-- the rest comes back: nothing left with the producer
select flow.tp_record_return(:'mv', jsonb_build_array(jsonb_build_object('item_id', :'it', 'qty_received', 12)), 'tester');
select pg_temp.assert((select sum(qty) from flow.stock_custody where order_line_id = :'ol' and location_state = 'returned_to_warehouse') = 20, 'all 20 units booked back');
select pg_temp.assert(not exists (select 1 from flow.stock_custody where order_line_id = :'ol' and qty > 0 and location_state in ('at_producer','in_production_at_producer','in_transit_to_producer','in_transit_back')), 'no custody left at the producer');
select pg_temp.assert((select coalesce(location, '') not like 'With producer%' from flow.v_order_accountability where order_id = :'oid'), 'booked back in: no longer With producer, now: ' || coalesce((select location from flow.v_order_accountability where order_id = :'oid'), 'null'));

-- goods-in check passes them: ready for dispatch, still not with the producer
select flow.tp_check_return(:'mv', jsonb_build_array(jsonb_build_object('item_id', :'it', 'qty_ok', 20, 'qty_rejected', 0)), 'tester');
select pg_temp.assert((select coalesce(location, '') not like 'With producer%' from flow.v_order_accountability where order_id = :'oid'), 'after goods-in check: not With producer');
\echo producer_return_location_test OK
