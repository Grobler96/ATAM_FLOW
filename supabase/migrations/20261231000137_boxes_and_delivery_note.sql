-- Which items are in which box, and what a delivery note needs that Flow did not have (billing address, job name, who each item is for, full titles).

-- 1. What is in each parcel, as it was when it was packed. Null on parcels packed before this, or packed from the list.
alter table flow.dispatch_parcels add column contents jsonb check (contents is null or jsonb_typeof(contents) = 'array');

create or replace view public.ui_dispatch_parcels with (security_invoker = true) as
select p.id, p.order_id, o.order_ref, o.customer_name, o.due_date, p.parcel_no, p.parcels_total, p.label_code, p.kind, p.weight_kg, p.carrier, p.service, p.tracking_ref, p.status, p.note, p.override_reason,
       p.packed_by, p.packed_at, p.print_count, p.last_printed_at, p.last_printed_by, p.handed_by, p.handed_at, p.cancelled_at, p.cancel_reason,
       a->>'ship_to' as ship_to, a->>'shipping_method' as shipping_method, a->>'customer_po' as customer_po, a->>'ship_country' as ship_country, p.contents
from flow.dispatch_parcels p join flow.orders o on o.id = p.order_id
cross join lateral flow.dispatch_address(o.id) a
where p.status <> 'cancelled' or p.cancelled_at > now() - interval '7 days';

-- 2. Pack an order box by box. p_boxes is a list of boxes, each a list of {"line": order line id, "qty": n}.
-- Everything dispatch_pack checks still applies. There is no override here: sending an order that is not ready stays on the list page.
create or replace function public.dispatch_pack_boxes(p_order uuid, p_boxes jsonb) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare v_n int; v_empty int; v_bad int; v_over text; v_put int; v_all int; v_ready int; s jsonb; r jsonb;
begin
  if not flow.has_role('admin', 'manager', 'production', 'warehouse') then return jsonb_build_object('ok', false, 'error', 'Your login can look but not pack.'); end if;
  if p_boxes is null or jsonb_typeof(p_boxes) <> 'array' then return jsonb_build_object('ok', false, 'error', 'Say what is in each box.'); end if;
  v_n := jsonb_array_length(p_boxes);
  if v_n < 1 or v_n > 20 then return jsonb_build_object('ok', false, 'error', 'Use between 1 and 20 boxes.'); end if;
  perform 1 from flow.orders where id = p_order for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'Order not found.'); end if;

  create temp table if not exists pack_put (box int, line uuid, qty int) on commit drop; truncate pack_put;
  begin
    insert into pack_put select b.n, (x->>'line')::uuid, (x->>'qty')::int from jsonb_array_elements(p_boxes) with ordinality b(j, n), jsonb_array_elements(b.j) x;
  exception when others then return jsonb_build_object('ok', false, 'error', 'The boxes could not be read. Refresh the page and try again.'); end;

  select count(*) into v_bad from pack_put p where p.qty is null or p.qty < 1 or not exists (select 1 from flow.order_lines l where l.id = p.line and l.order_id = p_order and l.is_active);
  if v_bad > 0 then return jsonb_build_object('ok', false, 'error', 'This order has changed since you opened it. Refresh the page and pack it again.'); end if;
  select min(n) into v_empty from generate_series(1, v_n) n where not exists (select 1 from pack_put p where p.box = n);
  if v_empty is not null then return jsonb_build_object('ok', false, 'error', format('Box %s is empty.', v_empty)); end if;
  select l.product_name into v_over from flow.order_lines l join (select line, sum(qty) q from pack_put group by line) p on p.line = l.id where p.q > l.qty_required limit 1;
  if found then return jsonb_build_object('ok', false, 'error', format('There are more in the boxes than were ordered: %s.', coalesce(v_over, 'one item'))); end if;

  select sum(qty) into v_put from pack_put;
  select coalesce(sum(qty_required), 0) into v_all from flow.order_lines where order_id = p_order and is_active;
  s := flow.dispatch_state(p_order); v_ready := coalesce((s->>'ready_units')::int, 0);
  if coalesce((s->>'partial')::boolean, false) then
    if v_put > v_ready then return jsonb_build_object('ok', false, 'error', format('Only %s checked items can go now.', v_ready)); end if;
  elsif v_put < v_all then return jsonb_build_object('ok', false, 'error', format('%s still %s a box.', case when v_all - v_put = 1 then '1 item' else (v_all - v_put) || ' items' end, case when v_all - v_put = 1 then 'needs' else 'need' end)); end if;

  r := flow.dispatch_pack(p_order, v_n, null, null, null, null, null, 'dashboard:' || auth.uid());
  if not coalesce((r->>'ok')::boolean, false) then return r; end if;
  update flow.dispatch_parcels d set contents = c.items
  from (select p.box, jsonb_agg(jsonb_build_object('line', l.id, 'sku', l.sku, 'name', l.product_name, 'colour', l.colour, 'size', l.size, 'qty', p.qty) order by l.product_name, l.colour, l.size, l.id) items
        from (select box, line, sum(qty)::int qty from pack_put group by box, line) p join flow.order_lines l on l.id = p.line group by p.box) c
  where d.order_id = p_order and d.status = 'packed' and d.parcel_no = c.box;
  return r;
end $$;

-- 3. The rest of a delivery note, read from DecoNetwork by the same hourly job that reads the order facts. Kept apart because it holds a customer's address and phone number.
create table flow.delivery_facts (
  order_id uuid primary key references flow.orders(id) on delete cascade,
  facts    jsonb not null check (jsonb_typeof(facts) = 'object'),   -- {job, billing: {...}, shipping: {...}, seller: {...}, lines: {"<DecoNetwork line>": {title, note}}}
  read_at  timestamptz not null default now()
);
alter table flow.delivery_facts enable row level security;
create policy delivery_facts_read on flow.delivery_facts for select to authenticated using (flow.is_member());
revoke all on flow.delivery_facts from public, anon, authenticated; grant select on flow.delivery_facts to authenticated;
create or replace view public.ui_delivery_facts with (security_invoker = true) as select order_id, facts, read_at from flow.delivery_facts;
revoke all on public.ui_delivery_facts from public, anon, authenticated; grant select on public.ui_delivery_facts to authenticated;

-- As migration 73, plus the delivery part. An older reader that does not send it still works.
create or replace function flow.order_facts_ingest(p_items jsonb, p_triggered_by text default 'n8n') returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare v_run uuid; it jsonb; v_order uuid; v_read int := 0; v_unknown int := 0; v_bad int := 0; v_dec int;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then return jsonb_build_object('ok', false, 'error', 'Expected a list of orders.'); end if;
  insert into flow.flow_runs (workflow, triggered_by) values ('order_facts', p_triggered_by) returning id into v_run;
  for it in select * from jsonb_array_elements(p_items) loop
    select id into v_order from flow.orders where deco_order_id = it->>'order_id';
    if v_order is null then v_unknown := v_unknown + 1; continue; end if;
    begin v_dec := (it->>'decoration_count')::int; exception when others then v_dec := null; end;
    if v_dec is null or v_dec < 0 then v_bad := v_bad + 1; continue; end if;
    insert into flow.order_facts (order_id, decoration_count, custom_values, read_at)
    values (v_order, v_dec, flow.facts_clean(it->'custom_fields'), now())
    on conflict (order_id) do update set decoration_count = excluded.decoration_count, custom_values = excluded.custom_values, read_at = excluded.read_at;
    if jsonb_typeof(it->'delivery') = 'object' then
      insert into flow.delivery_facts (order_id, facts, read_at) values (v_order, it->'delivery', now())
      on conflict (order_id) do update set facts = excluded.facts, read_at = excluded.read_at;
    end if;
    perform flow.dtf_sync(v_order, it->'dtf');
    perform flow.rules_evaluate_order(v_order);
    v_read := v_read + 1;
  end loop;
  perform flow.skip_decoration_sweep('system');
  update flow.flow_runs set status = 'success', finished_at = now(), summary = jsonb_build_object('saved', v_read, 'not_in_flow', v_unknown, 'rejected', v_bad) where id = v_run;
  return jsonb_build_object('ok', true, 'run_id', v_run, 'saved', v_read, 'not_in_flow', v_unknown, 'rejected', v_bad);
end $$;

revoke all on function public.dispatch_pack_boxes(uuid, jsonb), flow.order_facts_ingest(jsonb, text) from public, anon, authenticated;
grant execute on function public.dispatch_pack_boxes(uuid, jsonb) to authenticated;
