-- Flight recorder part 1 (supabase/migrations/20261205000108): decisions keep their input, and scorecards compare predictions with what happened.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;

insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, deco_status, stock_secured, total_units, shipped_at) values
  ('FR1', '#FR1', 'Recorder Co', '2026-12-10 12:00+00', 'dispatched', 9, true, 5, '2026-12-09 15:00+00'),
  ('FR2', '#FR2', 'Recorder Co', '2026-12-10 12:00+00', 'dispatched', 9, true, 5, '2026-12-13 10:00+00'),
  ('FR3', '#FR3', 'Recorder Co', '2026-12-10 12:00+00', 'awaiting_stock', 1, false, 5, null);
select id as o1 from flow.orders where deco_order_id = 'FR1' \gset
select id as o2 from flow.orders where deco_order_id = 'FR2' \gset
select id as o3 from flow.orders where deco_order_id = 'FR3' \gset

-- a decision keeps the input it was made from
select flow.save_selection(:'o1', '{"version":"1","today":"2026-12-01","recommended_key":"k1","options":[{"key":"k1","supplier_plan":"Sup A","route":{"name":"In house"},"costs":{"total":100},"margin_pct":40,"risk":{"score":10},"timeline":{"ready_date":"2026-12-07","slack_days":3}}]}'::jsonb, 'test');
select flow.save_selection(:'o2', '{"version":"1","today":"2026-12-01","recommended_key":"k1","options":[{"key":"k1","supplier_plan":"Sup A","route":{"name":"In house"},"costs":{"total":120},"margin_pct":35,"risk":{"score":20},"timeline":{"ready_date":"2026-12-08","slack_days":2}}]}'::jsonb, 'test');
select flow.save_selection(:'o3', '{"version":"1","today":"2026-12-01","recommended_key":"k1","options":[{"key":"k1","supplier_plan":"Sup A","route":{"name":"In house"},"costs":{"total":90},"margin_pct":30,"risk":{"score":5},"timeline":{"ready_date":"2026-12-09","slack_days":1}}]}'::jsonb, 'test');
select pg_temp.assert((select input->'order'->>'order_ref' = '#FR1' and (input->>'ok')::boolean from flow.selection_runs where order_id = :'o1'), 'the full engine input is saved with the decision');
update flow.selection_runs set created_at = '2026-12-02 09:00+00' where order_id in (:'o1', :'o2', :'o3');
-- an unchanged picture is still not saved twice
select pg_temp.assert((flow.save_selection(:'o1', '{"version":"1","today":"2026-12-02","recommended_key":"k1","options":[]}'::jsonb, 'test')->>'unchanged')::boolean, 'an unchanged decision is still not saved twice');

-- the decision scorecard: shipped orders only, predicted against actual
select pg_temp.assert((select count(*) from public.ui_decision_scorecard where order_ref in ('#FR1', '#FR2', '#FR3')) = 2, 'only shipped orders are scored');
select pg_temp.assert((select shipped_on_time and days_late = -1 and shipped_days_after_ready = 2 and prediction_right and replayable and followed_recommendation and predicted_cost = 100 and predicted_slack_days = 3 from public.ui_decision_scorecard where order_ref = '#FR1'), 'an on-time order is scored as predicted');
select pg_temp.assert((select not shipped_on_time and days_late = 3 and not prediction_right from public.ui_decision_scorecard where order_ref = '#FR2'), 'a late order the engine thought safe is a wrong prediction');

-- suppliers: what the selector is told against what purchase orders did
insert into flow.suppliers (code, name, on_time_rate, lead_time_days) values ('FRS', 'Recorder Supplier', 96, 3);
select id as s1 from flow.suppliers where code = 'FRS' \gset
insert into flow.purchase_orders (deco_po_id, po_number, supplier, supplier_ref_id, delivery_status, date_raised, expected_date, received_date, is_active) values
  (-9101, 'FR-PO-1', 'Recorder Supplier', :'s1', 'received', '2026-11-25 10:00+00', '2026-12-01 12:00+00', '2026-11-30 12:00+00', false),
  (-9102, 'FR-PO-2', 'Recorder Supplier', :'s1', 'received', '2026-11-26 10:00+00', '2026-12-02 12:00+00', '2026-12-05 12:00+00', false),
  (-9103, 'FR-PO-3', 'Recorder Supplier', :'s1', 'expected', '2026-11-27 10:00+00', '2026-12-10 12:00+00', null, true);
select pg_temp.assert((select deliveries = 2 and measured_on_time_pct = 50.0 and avg_days_late = 1.0 and avg_actual_lead_days = 7.0 and told_on_time_pct = 96 from public.ui_supplier_scorecard where supplier = 'Recorder Supplier'), 'supplier scorecard: on-time rate, lateness and real lead time from received purchase orders');

-- producers: declared against real returns
insert into flow.producers (code, name, address, turnaround_days, capable_methods) values ('FRP', 'Recorder Producer', '1 Test St', 3, '{embroidery}');
select id as p1 from flow.producers where code = 'FRP' \gset
insert into flow.tp_movements (movement_code, producer_id, status, dispatch_date, expected_return_date, actual_return_date) values
  ('TP-FR-1', :'p1', 'returned', '2026-12-01', '2026-12-05', '2026-12-04'),
  ('TP-FR-2', :'p1', 'returned', '2026-12-02', '2026-12-05', '2026-12-08'),
  ('TP-FR-3', :'p1', 'dispatched', '2026-12-03', '2026-12-09', null);
select pg_temp.assert((select returns = 2 and measured_on_time_pct = 50.0 and avg_days_late = 1.0 and avg_actual_turnaround_days = 4.5 and told_turnaround_days = 3 from public.ui_producer_scorecard where producer = 'Recorder Producer'), 'producer scorecard: on-time rate, lateness and real turnaround from returned movements');

select pg_temp.assert(has_table_privilege('authenticated', 'public.ui_decision_scorecard', 'select') and not has_table_privilege('anon', 'public.ui_decision_scorecard', 'select'), 'scorecards are for signed-in staff only');

delete from flow.tp_movements where producer_id = :'p1'; delete from flow.producers where id = :'p1';
delete from flow.purchase_orders where deco_po_id in (-9101, -9102, -9103); delete from flow.suppliers where id = :'s1';
delete from flow.orders where deco_order_id in ('FR1', 'FR2', 'FR3');
select 'flight_recorder_test OK' as result;
