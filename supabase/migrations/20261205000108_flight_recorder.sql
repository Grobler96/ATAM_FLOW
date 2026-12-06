-- Flight recorder, part 1 (4 Dec 2026): keep what each decision was based on, and score the decisions against what really happened.
--  1. flow.selection_runs.input: the full engine input saved with each recommendation (it only kept a fingerprint before), so an old decision can be replayed exactly.
--     Runs saved before this change have no input and cannot be replayed; everything from now on can.
--  2. Three read-only scorecards that compare predictions with outcomes, using dates Flow already holds:
--       ui_decision_scorecard  one row per shipped order: predicted ready date / slack / cost / margin / risk against the date it was really shipped.
--       ui_supplier_scorecard  per supplier: the on-time rate and lead time the selector is told, against what purchase orders really did.
--       ui_producer_scorecard  per third-party producer: declared turnaround and on-time rate against real returns.
-- Nothing here changes how Flow decides. Applied to the live project on 6 Dec 2026.
alter table flow.selection_runs add column if not exists input jsonb;

create or replace function flow.save_selection(p_order uuid, p_result jsonb, p_actor text default 'engine') returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare v_hash text; cur flow.selection_runs; v_id uuid; v_in jsonb;
begin
  if p_result is null or p_result->>'version' is null then return jsonb_build_object('ok', false, 'error', 'not an engine result'); end if;
  v_in := flow.selection_input(p_order);
  v_hash := md5((v_in - 'today')::text);
  select * into cur from flow.selection_runs where order_id = p_order and status in ('proposed','confirmed');
  if found and cur.input_hash = v_hash then return jsonb_build_object('ok', true, 'unchanged', true, 'run_id', cur.id, 'status', cur.status); end if;
  if found and cur.status = 'confirmed' then
    -- keep the confirmed decision, but say that the picture has moved on underneath it
    perform flow.notify('selection_stale', 'warning', 'Confirmed supplier/producer choice may be out of date', 'Order ' || (select order_ref from flow.orders where id = p_order) || ': costs, stock or rates changed after the choice was confirmed. Review it.', 'order', p_order);
  end if;
  if found then update flow.selection_runs set status = 'superseded' where id = cur.id; end if;
  insert into flow.selection_runs (order_id, input_hash, as_of, result, recommended_key, selected_key, status, input)
  values (p_order, v_hash, (p_result->>'today')::date, p_result, p_result->>'recommended_key', p_result->>'selected_key', 'proposed', v_in) returning id into v_id;
  return jsonb_build_object('ok', true, 'run_id', v_id, 'recommended_key', p_result->>'recommended_key');
end $$;


create or replace view flow.v_decision_scorecard with (security_invoker = true) as
with last_run as (
  select distinct on (r.order_id) r.* from flow.selection_runs r join flow.orders o on o.id = r.order_id
  where r.created_at <= coalesce(o.shipped_at, now()) order by r.order_id, r.created_at desc)
select o.id as order_id, o.order_ref, o.customer_name, r.id as run_id, r.status as run_status, coalesce(r.selected_key, r.recommended_key) as chosen_key,
       (r.selected_key is null or r.selected_key = r.recommended_key) as followed_recommendation, (r.input is not null) as replayable,
       k.rec->>'supplier_plan' as supplier_plan, k.rec->'route'->>'name' as route_name,
       (k.rec->'costs'->>'total')::numeric as predicted_cost, (k.rec->>'margin_pct')::numeric as predicted_margin_pct, (k.rec->'risk'->>'score')::numeric as predicted_risk,
       (k.rec->'timeline'->>'ready_date')::date as predicted_ready_date, (k.rec->'timeline'->>'slack_days')::int as predicted_slack_days,
       (o.due_date at time zone 'Europe/London')::date as due_date, (o.shipped_at at time zone 'Europe/London')::date as shipped_date,
       ((o.shipped_at at time zone 'Europe/London')::date - (o.due_date at time zone 'Europe/London')::date) as days_late,
       ((o.shipped_at at time zone 'Europe/London')::date <= (o.due_date at time zone 'Europe/London')::date) as shipped_on_time,
       ((o.shipped_at at time zone 'Europe/London')::date - (k.rec->'timeline'->>'ready_date')::date) as shipped_days_after_ready,
       case when (k.rec->'timeline'->>'slack_days') is null then null
            else ((k.rec->'timeline'->>'slack_days')::int >= 0) = ((o.shipped_at at time zone 'Europe/London')::date <= (o.due_date at time zone 'Europe/London')::date) end as prediction_right
from flow.orders o join last_run r on r.order_id = o.id
left join lateral (select x from jsonb_array_elements(r.result->'options') x where x->>'key' = coalesce(r.selected_key, r.recommended_key) limit 1) k(rec) on true
where o.shipped_at is not null and o.due_date is not null;

create or replace view flow.v_supplier_scorecard with (security_invoker = true) as
select s.id as supplier_id, s.name as supplier, s.on_time_rate as told_on_time_pct, s.lead_time_days as told_lead_days,
       count(p.id) as deliveries,
       round(100.0 * count(p.id) filter (where p.received_date::date <= p.expected_date::date) / nullif(count(p.id), 0), 1) as measured_on_time_pct,
       round(avg(p.received_date::date - p.expected_date::date), 1) as avg_days_late,
       round(avg(p.received_date::date - coalesce(p.date_raised::date, p.po_date::date)), 1) as avg_actual_lead_days
from flow.suppliers s
left join flow.purchase_orders p on p.supplier_ref_id = s.id and p.received_date is not null and p.expected_date is not null
where s.is_active group by s.id, s.name, s.on_time_rate, s.lead_time_days;

create or replace view flow.v_producer_scorecard with (security_invoker = true) as
select pr.id as producer_id, pr.name as producer, pr.turnaround_days as told_turnaround_days, ps.on_time_rate as recorded_on_time_pct,
       count(m.id) as returns,
       round(100.0 * count(m.id) filter (where m.actual_return_date <= m.expected_return_date) / nullif(count(m.id), 0), 1) as measured_on_time_pct,
       round(avg(m.actual_return_date - m.expected_return_date), 1) as avg_days_late,
       round(avg(m.actual_return_date - m.dispatch_date) filter (where m.dispatch_date is not null), 1) as avg_actual_turnaround_days
from flow.producers pr left join flow.producer_stats ps on ps.producer_id = pr.id
left join flow.tp_movements m on m.producer_id = pr.id and m.actual_return_date is not null and m.expected_return_date is not null and m.status <> 'cancelled'
where pr.is_active group by pr.id, pr.name, pr.turnaround_days, ps.on_time_rate;

create or replace view public.ui_decision_scorecard with (security_invoker = true) as select * from flow.v_decision_scorecard;
create or replace view public.ui_supplier_scorecard with (security_invoker = true) as select * from flow.v_supplier_scorecard;
create or replace view public.ui_producer_scorecard with (security_invoker = true) as select * from flow.v_producer_scorecard;
do $$
declare v text;
begin
  foreach v in array array['ui_decision_scorecard','ui_supplier_scorecard','ui_producer_scorecard'] loop
    execute format('revoke all on public.%I from public, anon', v);
    execute format('grant select on public.%I to authenticated', v);
  end loop;
end $$;
grant select on flow.v_decision_scorecard, flow.v_supplier_scorecard, flow.v_producer_scorecard to authenticated;
