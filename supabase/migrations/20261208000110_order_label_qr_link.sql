-- 8 Dec 2026: the QR on an order label opens the order. Daniel: "when we scan the QR code on tablet can it open https://grobler96.github.io/ATAM_FLOW/#/ih-orders/637042 ... the order number will change every time".
-- Until now the link stem (labels.base_url) was empty, so every order QR held plain text ("order:#637042") that a phone or tablet camera cannot open.
--   * an order label's QR always holds a link: the labels.base_url setting when one is set, otherwise the dashboard's address. (Consignment, bin and stock QR codes are not changed.)
--   * the order QR links to #/ih-orders/<number>, or #/tp-orders/<number> for a third-party order (both open the same order screen); pick and dispatch labels follow the same rule.
--   * a label already printed keeps its old QR until it is generated again; generating notices the change and bumps the label's version so it is reprinted.
--   * the DTF order email's design pictures go from 64 px high to 128 px (Daniel: "can we make the logo in the email body bigger").
do $$
declare v text; v_new text;
begin
  v := pg_get_functiondef('flow.wh_label_payload(text,text)'::regprocedure);
  v_new := replace(v, $q$case when v_base <> '' then v_base || '/#/orders/' || replace(o.order_ref, '#', '') else 'order:' || o.order_ref end$q$,
    $q$coalesce(nullif(v_base, ''), 'https://grobler96.github.io/ATAM_FLOW') || case when flow.order_scope(o) = 'third_party' then '/#/tp-orders/' else '/#/ih-orders/' end || replace(o.order_ref, '#', '')$q$);
  if v_new = v then raise exception 'patch anchor missing: wh_label_payload'; end if;
  execute v_new;

  v := pg_get_functiondef('flow.dtf_build_order(uuid[],jsonb,text,text,text)'::regprocedure);
  v_new := replace(v, 'height="64" style="max-width:96px"', 'height="128" style="max-width:192px"');
  if v_new = v then raise exception 'patch anchor missing: dtf_build_order picture'; end if;
  execute v_new;

  v := pg_get_functiondef('flow.dtf_receive_qty(uuid,jsonb,text,text,boolean)'::regprocedure);
  v_new := replace(v, 'height="64" style="max-width:96px"', 'height="128" style="max-width:192px"');
  if v_new = v then raise exception 'patch anchor missing: dtf_receive_qty picture'; end if;
  execute v_new;
end $$;
