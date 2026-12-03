-- 3 Dec 2026: load the workwear supplier details from Daniel's "WW Supplier Details" sheet (one tab per supplier).
-- NOT APPLIED to the live project yet (written and tested in supabase/pending; apply only when told).
--
-- Only business details are loaded: account number, sales email, the problem-with-an-order email (kept in the supplier notes: there is no separate field), the free-delivery
-- level for deliveries to us or to DPS, and each delivery option with its charge. The sheet holds no logins or passwords, and none are stored anywhere in Flow.
-- Ralawise and ORN Workwear were loaded on 25 Nov and are not touched. Everything goes through the same audited saves the Suppliers page uses and can be run twice safely.
-- Charges that change with the order value are kept as a note on the option when they are not simply 'free over X'. Options priced 'POA' are not loaded.

create or replace function pg_temp.ww_opt(p_sup uuid, p_f jsonb) returns void language plpgsql as $$
declare v_id uuid; v_r jsonb;
begin
  select id into v_id from flow.supplier_shipping_options where supplier_id = p_sup and is_active and lower(name) = lower(p_f->>'name');
  v_r := flow.supplier_shipping_save(p_sup, v_id, p_f, 'data load: WW Supplier Details');
  if not coalesce((v_r->>'ok')::boolean, false) then raise exception 'delivery option %: %', p_f->>'name', v_r->>'error'; end if;
end $$;

create or replace function pg_temp.ww_sup(p_code text, p_name text, p_f jsonb, p_problem text, p_extra text) returns uuid language plpgsql as $$
declare v_id uuid; v_r jsonb; v_notes text; v_line text;
begin
  if p_code is not null then select id into v_id from flow.suppliers where code = p_code; end if;
  if v_id is null then select id into v_id from flow.suppliers where lower(name) = lower(p_name); end if;
  v_r := flow.supplier_save(v_id, case when v_id is null then p_f || jsonb_build_object('name', p_name) else p_f end, 'data load: WW Supplier Details');
  if not coalesce((v_r->>'ok')::boolean, false) then raise exception 'supplier %: %', p_name, v_r->>'error'; end if;
  v_id := (v_r->>'id')::uuid;
  if p_extra is not null then v_line := p_extra; select notes into v_notes from flow.suppliers where id = v_id; if v_notes is null or position(v_line in v_notes) = 0 then perform flow.supplier_save(v_id, jsonb_build_object('notes', concat_ws(E'\n', v_notes, v_line)), 'data load: WW Supplier Details'); end if; end if;
  if p_problem is not null then
    v_line := 'Problem with an order: ' || p_problem; select notes into v_notes from flow.suppliers where id = v_id;
    if v_notes is null or position(v_line in v_notes) = 0 then perform flow.supplier_save(v_id, jsonb_build_object('notes', concat_ws(E'\n', v_notes, v_line)), 'data load: WW Supplier Details'); end if;
  end if;
  return v_id;
end $$;

do $$
declare v uuid;
begin
  -- Prestige Leisure
  v := pg_temp.ww_sup('PRESTIGE-801', 'Prestige Leisure', '{"account_number": "C31132", "email": "sales@prestigeleisure.com", "free_delivery_over": 175.0}'::jsonb, 'sales@prestigeleisure.com', null);
  perform pg_temp.ww_opt(v, '{"name": "Next Day", "cost": 8.6, "free_over": 175.0}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "2 Day", "cost": 4.99, "free_over": 175.0}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Next Day before 10.00am", "cost": 20.75, "notes": "Charge by order value: Under \u00a3175: \u00a320.75; \u00a3175 or over: \u00a313.25"}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Next Day Before 12pm (Noon)", "cost": 13.75, "notes": "Charge by order value: Under \u00a3175: \u00a313.75; \u00a3175 or over: \u00a36.25"}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Saturday Delivery", "cost": 23.75, "notes": "Charge by order value: Under \u00a3175: \u00a323.75; \u00a3175 or over: \u00a316.25"}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Collection", "cost": 0.0}'::jsonb);
  -- BTC
  v := pg_temp.ww_sup('BTCACTIV-773', 'BTC activewear', '{"account_number": "CPIOFF", "email": "salesteam@btcactivewear.co.uk", "free_delivery_over": 175.0}'::jsonb, 'csteam@btcactivewear.co.uk', null);
  perform pg_temp.ww_opt(v, '{"name": "Next Day", "cost": 8.5}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "2 Day", "cost": 4.95}'::jsonb);
  -- not loaded: Next Day before 10.30am (POA)
  perform pg_temp.ww_opt(v, '{"name": "Next Day Before 12pm", "cost": 9.95}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Collection", "cost": 0.0}'::jsonb);
  -- Pencarrie
  v := pg_temp.ww_sup('PENCARRI-207', 'PenCarrie', '{"account_number": "CPIL", "email": "sales@pencarrie.com", "free_delivery_over": 175.0}'::jsonb, 'customersupport@pencarrie.com', null);
  perform pg_temp.ww_opt(v, '{"name": "Next Day", "cost": 8.95}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "2 Day", "cost": 5.35}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Next Day before 10.30am", "cost": 17.5, "notes": "Charge by order value: Under \u00a3250: \u00a317.5; Over \u00a3250: \u00a310; Over \u00a3500: \u00a37"}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Next Day Before 12pm", "cost": 10.75, "notes": "Charge by order value: Under \u00a3250: \u00a310.75; Over \u00a3250: \u00a36.75"}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Sat Before 12pm", "cost": 20.0, "notes": "Charge by order value: Under \u00a3250: \u00a320; Over \u00a3250: \u00a312.50"}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Saturday", "cost": 15.0, "notes": "Charge by order value: Under \u00a3250: \u00a315; Over \u00a3250: \u00a312.50"}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Sunday Before 12pm", "cost": 20.0, "notes": "Charge by order value: Under \u00a3250: \u00a320; Over \u00a3250: \u00a312.50"}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Sunday", "cost": 15.0, "notes": "Charge by order value: Under \u00a3250: \u00a315; Over \u00a3250: \u00a312.50"}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Collection", "cost": 0.0}'::jsonb);
  -- Portwest
  v := pg_temp.ww_sup('PORTWEST-441', 'Portwest Clothing Ltd', '{"account_number": "6089", "free_delivery_over": 150.0}'::jsonb, 'customerservice@portwest.co.uk', null);
  perform pg_temp.ww_opt(v, '{"name": "Next Day (order before 2pm)", "cost": 7.5}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Guaranteed Next Day (order before 2pm)", "cost": 12.5}'::jsonb);
  -- Uneek
  v := pg_temp.ww_sup('UNEEKCLO-268', 'Uneek Clothing Limited Ltd', '{"email": "info@uneekclothing.com", "free_delivery_over": 150.0}'::jsonb, 'info@uneekclothing.com', null);
  perform pg_temp.ww_opt(v, '{"name": "Next Day - Including pre 12", "cost": 6.95}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Next Day before 10.30am", "cost": 11.0}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Sat Before 12pm", "cost": 12.5}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Saturday", "cost": 11.0}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Collection", "cost": 5.0}'::jsonb);
  -- Beeswift
  v := pg_temp.ww_sup(null, 'Beeswift', '{"account_number": "BC1052", "email": "sales@beeswift.com", "free_delivery_over": 150.0}'::jsonb, 'sales@beeswift.com', null);
  perform pg_temp.ww_opt(v, '{"name": "Next Day", "cost": 6.95, "free_over": 150.0, "notes": "Charge by order value: Under \u00a350: \u00a310.95; Under \u00a3150: \u00a36.95; free at \u00a3150 or over"}'::jsonb);
  -- Absolute Apparel
  v := pg_temp.ww_sup(null, 'Absolute Apparel', '{"account_number": "COR006", "email": "sales@absoluteapparel.co.uk", "free_delivery_over": 150.0}'::jsonb, 'sales@absoluteapparel.co.uk', null);
  perform pg_temp.ww_opt(v, '{"name": "Next Day - Including pre 12", "cost": 7.8}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Next Day before 10.30am", "cost": 12.0}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Saturday Delivery", "cost": 7.8}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Sat Before 12pm", "cost": 12.5}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Sat Before 10.30am", "cost": 15.0}'::jsonb);
  perform pg_temp.ww_opt(v, '{"name": "Collection", "cost": 0.0}'::jsonb);
end $$;
