-- Catalogue matching page: managers can add or change a supplier's match for an item (cost, supplier's own code, minimum quantity, stock).
-- The catalogue view also shows minimum quantity, stock and the supplier's own code so Create PO can weigh them up.
-- Only flow.supplier_offers is touched. Existing rows and columns keep working: the view only gains columns at the end.

create or replace view public.ui_catalogue with (security_invoker = true) as
select o.id, o.supplier_id, s.name as supplier, o.sku as item_code, o.unit_cost as cost, o.is_preferred, o.updated_at,
       (select si.product_name from flow.stock_items si where si.sku = o.sku limit 1) as product_name,
       o.title, o.min_qty, o.stock_available, o.supplier_sku
from flow.supplier_offers o join flow.suppliers s on s.id = o.supplier_id;

-- Add or change one supplier's match for one item. A blank value leaves that field as it was; the cost must be above zero when given.
create or replace function public.catalogue_save_offer(p_supplier uuid, p_sku text, p_cost numeric default null, p_min_qty int default null, p_stock int default null, p_supplier_sku text default null, p_make_preferred boolean default false)
returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_sku text := btrim(coalesce(p_sku, '')); v_new boolean;
begin
  if not flow.has_role('admin', 'manager') then return jsonb_build_object('ok', false, 'error', 'Only a manager or admin can change the product catalogue.'); end if;
  if v_sku = '' then return jsonb_build_object('ok', false, 'error', 'Give the item code.'); end if;
  if not exists (select 1 from flow.suppliers where id = p_supplier) then return jsonb_build_object('ok', false, 'error', 'That supplier was not found.'); end if;
  if p_cost is not null and p_cost <= 0 then return jsonb_build_object('ok', false, 'error', 'The cost has to be more than zero.'); end if;
  if p_min_qty is not null and p_min_qty < 1 then return jsonb_build_object('ok', false, 'error', 'The minimum quantity has to be 1 or more.'); end if;
  if p_stock is not null and p_stock < 0 then return jsonb_build_object('ok', false, 'error', 'Stock cannot be below zero.'); end if;
  v_new := not exists (select 1 from flow.supplier_offers where supplier_id = p_supplier and sku = v_sku);
  insert into flow.supplier_offers (supplier_id, sku, supplier_sku, unit_cost, min_qty, stock_available, updated_at)
  values (p_supplier, v_sku, nullif(btrim(coalesce(p_supplier_sku, '')), ''), p_cost, coalesce(p_min_qty, 1), p_stock, now())
  on conflict (supplier_id, sku) do update set
    unit_cost = coalesce(p_cost, flow.supplier_offers.unit_cost),
    min_qty = coalesce(p_min_qty, flow.supplier_offers.min_qty),
    stock_available = coalesce(p_stock, flow.supplier_offers.stock_available),
    supplier_sku = coalesce(nullif(btrim(coalesce(p_supplier_sku, '')), ''), flow.supplier_offers.supplier_sku),
    updated_at = now();
  if p_make_preferred or not exists (select 1 from flow.supplier_offers where sku = v_sku and is_preferred) then
    update flow.supplier_offers set is_preferred = false where sku = v_sku and is_preferred and supplier_id <> p_supplier;
    update flow.supplier_offers set is_preferred = true where sku = v_sku and supplier_id = p_supplier;
  end if;
  perform flow.wh_audit(flow.catalogue_actor(), case when v_new then 'catalogue_match_added' else 'catalogue_match_changed' end, 'catalogue', v_sku, null, jsonb_build_object('supplier_id', p_supplier, 'cost', p_cost, 'min_qty', p_min_qty, 'stock', p_stock), null);
  return jsonb_build_object('ok', true, 'added', v_new);
end $$;

do $g$ begin
  revoke all on function public.catalogue_save_offer(uuid, text, numeric, int, int, text, boolean) from public, anon;
  grant execute on function public.catalogue_save_offer(uuid, text, numeric, int, int, text, boolean) to authenticated;
  revoke all on public.ui_catalogue from public, anon;
  grant select on public.ui_catalogue to authenticated;
end $g$;
