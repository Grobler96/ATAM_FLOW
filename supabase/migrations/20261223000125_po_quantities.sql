-- 23 Dec 2026: raise a purchase order for part of what the orders need.
--
-- Purchasing now leaves out items that are already on a late delivery, so nothing is bought twice. Until now a purchase order raised from customer orders always bought the full
-- amount every order needed; you could leave a whole item code out, but not half of it.
--
-- create_po_for_orders accepts options.quantities, for example {"RG142NAVYM": 12}: buy at most that many of each item code, and nothing that is not listed. The amount goes to the
-- orders due last, because the late delivery it is making room for is wanted by the orders due first. Each order line still keeps its own share, so every unit can be traced.
-- With no quantities given nothing changes.
--
-- A caller sends "skus": [] alongside quantities. A database without this change then answers "nothing left to order" instead of buying the full amount.

create or replace function flow.create_po_for_orders(p_supplier uuid, p_order_ids uuid[], p_actor text, p_opts jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare v_lines jsonb; v_res jsonb; v_want jsonb := case when jsonb_typeof(p_opts->'quantities') = 'object' then p_opts->'quantities' end;
begin
  select jsonb_agg(jsonb_build_object('sku', r.sku, 'qty', r.q, 'product_name', r.pn, 'garment_type', r.gt, 'brand', r.br, 'colour', r.col, 'size', r.sz, 'sources', r.src) order by r.sku)
    into v_lines
  from (select t.sku, sum(t.take)::int q, max(t.product_name) pn, max(t.garment_type) gt, max(t.brand) br, max(t.colour) col, max(t.size) sz,
               jsonb_agg(jsonb_build_object('order_line_id', t.order_line_id, 'qty', t.take)) src
        from (select q.*, case when v_want is null then q.qty_needed
                               else least(q.qty_needed, greatest((v_want->>q.sku)::int - coalesce(sum(q.qty_needed) over (partition by q.sku order by q.due_date desc nulls first, q.order_line_id
                                                                                                                 rows between unbounded preceding and 1 preceding), 0), 0))::int end as take
              from flow.po_requirements(p_order_ids) q
              where q.qty_needed > 0
                and case when v_want is not null then v_want ? q.sku else p_opts->'skus' is null or q.sku in (select jsonb_array_elements_text(p_opts->'skus')) end) t
        where t.take > 0
        group by t.sku) r;
  if v_lines is null then return jsonb_build_object('ok', false, 'error', 'nothing left to order for these orders (already allocated or already on a purchase order)'); end if;
  v_res := flow.create_purchase_order(p_supplier, v_lines, p_actor, p_opts);
  if coalesce((v_res->>'ok')::boolean, false) and lower(coalesce(p_opts->>'live', '')) in ('true', 't', '1', 'yes') then
    v_res := v_res || flow.po_go_live((v_res->>'po_id')::uuid, p_actor);
    if coalesce((v_res->>'live')::boolean, false) then v_res := v_res || jsonb_build_object('status', 'approved'); end if;
  end if;
  return v_res;
end $$;
