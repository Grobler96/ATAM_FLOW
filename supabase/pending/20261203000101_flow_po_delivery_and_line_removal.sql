-- 3 Dec 2026: choose a delivery option when raising a purchase order, and take a line off a purchase order after it has been raised.
-- NOT APPLIED to the live project yet (written and tested in supabase/pending; apply only when told).
--
-- Daniel (3 Dec): "when raising a PO we need to be able to pick a delivery option (Standard, Next day, Pallet...) and to remove a line from a PO after it has been raised."
--
--   1. Delivery option. create_purchase_order accepts options.shipping_option_id (one of the supplier's active options from the supplier card). The PO then takes that option's
--      cost (free once the goods total reaches the option's "free over" amount) and its lead time for the expected date. The choice is kept on the PO (shipping_option_id / name) so the
--      electronic order carries it. With no choice made nothing changes: the supplier's own delivery cost and the default option apply as before.
--   2. Removing a line. flow.po_remove_line takes a line off a live PO with a reason. Nothing is deleted: the line stays visible, struck through, with who removed it and why. Its
--      quantity drops to nothing (so it no longer counts as stock on order), the customer order lines it was meant for go back on the "needs buying" list, and the PO totals are
--      worked out again. Rules: not once any of that line has been received, not the last live line (cancel the PO instead), not on a PO that is received, closed or cancelled.
--        - the email to the supplier has not gone yet: it is cancelled and a corrected one is queued (nothing to tell the supplier);
--        - the PO has already gone to the supplier: the line is removed here and the answer says "already sent, tell the supplier" so it is never missed.
--   3. Sending, the electronic order and approval all skip removed lines.
--
-- Nothing here is applied until Oliver says so. Wrappers are service-role only (called by the Purchasing actions workflow).

alter table flow.po_lines add column if not exists removed_at timestamptz;
alter table flow.po_lines add column if not exists removed_by text;
alter table flow.po_lines add column if not exists removed_reason text;
alter table flow.po_lines add column if not exists removed_qty int;
alter table flow.purchase_orders add column if not exists shipping_option_id uuid references flow.supplier_shipping_options(id);
alter table flow.purchase_orders add column if not exists shipping_option_name text;

-- helper used to patch function bodies in place; stops loudly if the line to change has moved
create or replace function pg_temp.patch_fn(p_sig text, p_from text, p_to text) returns void language plpgsql as $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef(p_sig::regprocedure);
  if position(p_from in v_def) = 0 then raise exception '%: the text to patch was not found: %', p_sig, p_from; end if;
  v_new := replace(v_def, p_from, p_to);
  execute v_new;
end $$;

-- 1. Delivery option when raising -----------------------------------------------------------------------------------------------
select pg_temp.patch_fn('flow.create_purchase_order(uuid,jsonb,text,jsonb)', $a$v_nocost int := 0;$a$, $b$v_nocost int := 0; v_so flow.supplier_shipping_options;$b$);
select pg_temp.patch_fn('flow.create_purchase_order(uuid,jsonb,text,jsonb)', $a$v_n := nextval('flow.af_po_seq');$a$, $b$if nullif(p_opts->>'shipping_option_id', '') is not null then
      select * into v_so from flow.supplier_shipping_options where id = (p_opts->>'shipping_option_id')::uuid and supplier_id = p_supplier and is_active;
      if not found then raise exception 'that delivery option is not available for this supplier'; end if;
    end if;
    v_n := nextval('flow.af_po_seq');$b$);
select pg_temp.patch_fn('flow.create_purchase_order(uuid,jsonb,text,jsonb)', $a$ceil(s.lead_time_days)$a$, $b$ceil(coalesce(v_so.lead_time_days, s.lead_time_days))$b$);
select pg_temp.patch_fn('flow.create_purchase_order(uuid,jsonb,text,jsonb)', $a$v_del := coalesce(nullif(p_opts->>'delivery_cost', '')::numeric,$a$,
  $b$v_del := coalesce(nullif(p_opts->>'delivery_cost', '')::numeric, case when v_so.id is not null then (case when v_so.free_over is not null and v_sub >= v_so.free_over then 0 else v_so.cost end) end,$b$);
select pg_temp.patch_fn('flow.create_purchase_order(uuid,jsonb,text,jsonb)', $a$qty_received = 0, receipt_status = 'none' where id = v_po;$a$,
  $b$qty_received = 0, receipt_status = 'none', shipping_option_id = v_so.id, shipping_option_name = v_so.name where id = v_po;$b$);

-- the electronic order carries the option chosen on the PO (else the supplier's default), and ignores removed lines
select pg_temp.patch_fn('flow.po_tx_payload(uuid)', $a$from flow.supplier_shipping_options where supplier_id = s.id and is_active and is_default limit 1;$a$,
  $b$from flow.supplier_shipping_options where id = po.shipping_option_id or (po.shipping_option_id is null and supplier_id = s.id and is_active and is_default) limit 1;$b$);
select pg_temp.patch_fn('flow.po_tx_payload(uuid)', $a$if not exists (select 1 from flow.po_lines where po_id = p_po) then$a$, $b$if not exists (select 1 from flow.po_lines where po_id = p_po and removed_at is null) then$b$);
select pg_temp.patch_fn('flow.po_tx_payload(uuid)', $a$if exists (select 1 from flow.po_lines where po_id = p_po and (qty_expected is null or qty_expected <= 0)) then$a$,
  $b$if exists (select 1 from flow.po_lines where po_id = p_po and removed_at is null and (qty_expected is null or qty_expected <= 0)) then$b$);
select pg_temp.patch_fn('flow.po_tx_payload(uuid)', $a$from flow.po_lines l where l.po_id = p_po));$a$, $b$from flow.po_lines l where l.po_id = p_po and l.removed_at is null));$b$);

-- 3. The email and approval skip removed lines
select pg_temp.patch_fn('flow.send_purchase_order(uuid,text)', $a$from flow.po_lines l where l.po_id = p_po;$a$, $b$from flow.po_lines l where l.po_id = p_po and l.removed_at is null;$b$);
select pg_temp.patch_fn('flow.approve_purchase_order(uuid,text)', $a$where po_id = p_po and unit_cost is null$a$, $b$where po_id = p_po and removed_at is null and unit_cost is null$b$);

-- 2. Removing a line -----------------------------------------------------------------------------------------------------------
create or replace function flow.po_remove_line(p_line uuid, p_reason text, p_actor text) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare
  l flow.po_lines; po flow.purchase_orders; s flow.suppliers; v_reason text := btrim(coalesce(p_reason, ''));
  v_opt jsonb := coalesce(flow.setting('purchasing.options'), '{}'::jsonb); v_vat numeric := coalesce((v_opt->>'vat_rate')::numeric, 0.2);
  v_so flow.supplier_shipping_options; v_sub numeric; v_del numeric; v_c record; v_requeued boolean := false; v_sent boolean; v_res jsonb;
begin
  select * into l from flow.po_lines where id = p_line for update;
  if l.id is null then return jsonb_build_object('ok', false, 'error', 'That line was not found.'); end if;
  select * into po from flow.purchase_orders where id = l.po_id for update;
  if po.origin <> 'atam_flow' then return jsonb_build_object('ok', false, 'error', 'This purchase order was raised in DecoNetwork. Change it there.'); end if;
  if length(v_reason) < 3 then return jsonb_build_object('ok', false, 'error', 'Say why the line is coming off.'); end if;
  if l.removed_at is not null then return jsonb_build_object('ok', false, 'error', 'That line has already been removed.'); end if;
  if po.po_status in ('received', 'closed', 'cancelled') then return jsonb_build_object('ok', false, 'error', po.af_po_ref || ' is ' || po.po_status || ', so it cannot be changed.'); end if;
  if greatest(l.qty_received, coalesce(l.qty_received_af, 0)) > 0 then return jsonb_build_object('ok', false, 'error', 'Some of ' || l.sku || ' has already been received, so the line cannot come off.'); end if;
  if not exists (select 1 from flow.po_lines x where x.po_id = po.id and x.id <> l.id and x.removed_at is null) then
    return jsonb_build_object('ok', false, 'error', 'That is the last line on ' || po.af_po_ref || '. Cancel the purchase order instead.');
  end if;

  v_sent := po.po_status in ('sent', 'acknowledged', 'partially_received', 'short_shipped');
  update flow.po_lines set removed_at = now(), removed_by = coalesce(nullif(btrim(p_actor), ''), 'unknown'), removed_reason = v_reason, removed_qty = qty_expected, qty_expected = 0, updated_at = now() where id = l.id;
  delete from flow.po_line_sources where po_line_id = l.id;   -- the customer order lines it was for need buying again

  -- totals worked out again (delivery follows the chosen option, else the supplier's free-delivery rule)
  select * into s from flow.suppliers where id = po.supplier_ref_id;
  select coalesce(sum(line_total), 0) into v_sub from flow.po_lines where po_id = po.id;
  if po.shipping_option_id is not null then
    select * into v_so from flow.supplier_shipping_options where id = po.shipping_option_id;
    v_del := case when v_so.free_over is not null and v_sub >= v_so.free_over then 0 else v_so.cost end;
  elsif s.free_delivery_over is not null then
    v_del := case when v_sub >= s.free_delivery_over then 0 else s.delivery_cost end;
  else v_del := coalesce(po.delivery_cost, 0); end if;
  update flow.purchase_orders set subtotal = v_sub, delivery_cost = v_del, tax = round((v_sub + v_del) * v_vat, 2), total_cost = v_sub + v_del + round((v_sub + v_del) * v_vat, 2),
    qty_expected = (select coalesce(sum(qty_expected), 0) from flow.po_lines where po_id = po.id) where id = po.id;

  -- an email still waiting to go is replaced by a corrected one
  for v_c in select id from flow.communications where entity_id = po.id and kind = 'po_send' and status in ('draft', 'pending_review', 'approved') loop
    perform flow.comm_cancel(v_c.id, p_actor); v_requeued := true;
  end loop;
  if v_requeued and po.po_status = 'approved' then v_res := flow.send_purchase_order(po.id, p_actor); end if;
  -- an email already on its way out cannot be changed, so the supplier has to be told by hand
  if exists (select 1 from flow.communications where entity_id = po.id and kind = 'po_send' and status = 'sending') then v_sent := true; end if;

  perform flow.wh_audit(p_actor, 'po_line_removed', 'purchase_order', po.af_po_ref, jsonb_build_object('sku', l.sku, 'qty', l.qty_expected), jsonb_build_object('removed', true), v_reason);
  return jsonb_build_object('ok', true, 'po_ref', po.af_po_ref, 'sku', l.sku, 'qty_removed', l.qty_expected, 'new_total', (select total_cost from flow.purchase_orders where id = po.id),
    'already_sent', v_sent, 'email_replaced', v_requeued and coalesce((v_res->>'ok')::boolean, false),
    'note', case when v_sent then po.af_po_ref || ' has already gone to the supplier. Tell them ' || l.sku || ' is off the order.'
                 when v_requeued and coalesce((v_res->>'ok')::boolean, false) then 'The email that was waiting has been replaced with a corrected one.'
                 when v_requeued then 'The email that was waiting has been cancelled but a corrected one could not be queued (' || coalesce(v_res->>'error', 'see the PO') || '). Prepare the email again.' else null end);
end $$;

create or replace view public.ui_po_lines with (security_invoker = true) as
  select l.id, l.po_id, l.line_no, l.sku, l.product_name, l.colour, l.size, l.qty_expected, greatest(l.qty_received, l.qty_received_af) as qty_received, l.qty_outstanding_eff as qty_outstanding,
         l.qty_short, l.qty_damaged, l.qty_incorrect, l.qty_replacement_due, l.unit_cost, l.line_total, l.expected_date, l.received_date, l.discrepancy_status,
         l.removed_at, l.removed_by, l.removed_reason, l.removed_qty
  from flow.po_lines l;

-- the delivery option on each PO, for the drawer
create or replace view public.ui_po_shipping with (security_invoker = true) as
select p.id as po_id, p.shipping_option_id, p.shipping_option_name, p.delivery_cost
from flow.purchase_orders p where p.origin = 'atam_flow';

-- Wrappers and grants ---------------------------------------------------------------------------------------------------------------
create or replace function public.flow_po_remove_line(p_line uuid, p_reason text, p_actor text) returns jsonb language sql security definer set search_path = flow, public as $$ select flow.po_remove_line(p_line, p_reason, p_actor) $$;

do $$
begin
  revoke all on function public.flow_po_remove_line(uuid,text,text) from public, anon, authenticated;
  grant execute on function public.flow_po_remove_line(uuid,text,text) to service_role;
  revoke all on function flow.po_remove_line(uuid,text,text) from public, anon, authenticated;
  revoke all on public.ui_po_shipping from public, anon;
  grant select on public.ui_po_shipping to authenticated;
end $$;
