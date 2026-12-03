-- 3 Dec 2026: removing a purchase order line no longer wipes a delivery cost that was typed in by hand.
-- (Found in review of 20261203000101.) When a PO is raised the buyer can type a delivery cost that overrides the chosen option or the supplier's free-delivery rule.
-- Removing a line then worked the delivery out again from the rule and lost that figure. Now: if the PO's delivery cost is not what the rule gives at the
-- PO's current subtotal, it was set by hand and is kept; otherwise it follows the rule as before.
-- NOT APPLIED to the live project yet (written and tested in supabase/pending; apply only when told).

create or replace function pg_temp.patch_fn(p_sig text, p_from text, p_to text) returns void language plpgsql as $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef(p_sig::regprocedure);
  if position(p_from in v_def) = 0 then raise exception '%: the text to patch was not found: %', p_sig, p_from; end if;
  v_new := replace(v_def, p_from, p_to);
  execute v_new;
end $$;

select pg_temp.patch_fn('flow.po_remove_line(uuid,text,text)',
$a$if po.shipping_option_id is not null then
    select * into v_so from flow.supplier_shipping_options where id = po.shipping_option_id;$a$,
$b$if po.delivery_cost is not null and po.delivery_cost is distinct from (
       case when po.shipping_option_id is not null
              then (select case when o.free_over is not null and po.subtotal >= o.free_over then 0 else o.cost end from flow.supplier_shipping_options o where o.id = po.shipping_option_id)
            when s.free_delivery_over is not null then case when po.subtotal >= s.free_delivery_over then 0 else s.delivery_cost end
            else po.delivery_cost end) then
    v_del := po.delivery_cost;   -- typed in by hand when the PO was raised: keep it
  elsif po.shipping_option_id is not null then
    select * into v_so from flow.supplier_shipping_options where id = po.shipping_option_id;$b$);
