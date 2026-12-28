-- Uneek garments: linked to the supplier's own code from the words in its price list, and only when the words and the code agree.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000cb801', 'manager') on conflict do nothing;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000cb801', false);
insert into flow.suppliers (code, name, is_active) values ('PLU', 'List Clothing', true);
select id as u from flow.suppliers where code = 'PLU' \gset
insert into flow.supplier_offers (supplier_id, sku, supplier_sku, unit_cost, title, is_preferred) select :'u', c, c, 2.8, t, true from (values
  ('9101BKSM', 'UC9101 - Black - Small - 220GSM Classic Poloshirt'), ('9101BKMD', 'UC9101 - Black - Med - 220GSM Classic Poloshirt'), ('9101BKLR', 'UC9101 - Black - Large - 220GSM Classic Poloshirt'), ('9101BK2XL', 'UC9101 - Black - XXL - 220GSM Classic Poloshirt'),
  ('9101SBLR', 'UC9101 - Sapphire Blue-LR- 220GSM Classic Poloshirt'), ('9101SBMD', 'UC9101 - Sapphire Blue-MD- 220GSM Classic Poloshirt'),
  -- mistakes of the kind in the real list: a red code described as Navy, and a 4XL code described as 3XL
  ('9612RDSM', 'UC9612 - Red - S - Jacket'), ('9612RDLR', 'UC9612 - Red - L - Jacket'), ('9612RDMD', 'UC9612 - Navy - M - Jacket'), ('9612BK4XL', 'UC9612 - Black - 5XL - Jacket'), ('9612BKLR', 'UC9612 - Black - L - Jacket'),
  ('9612GY3XL', 'UC9612 - Grey - 3XL - Jacket'), ('9612GY4XL', 'UC9612 - Grey - 3XL - Jacket'),
  ('9410MRONE', 'UC9410 - Maroon - Heavyweight Cuffed Beanie'), ('9116RD9', 'UC9116 – Red – 9/10 YRS – Childrens Polo'), ('9901BK36R', 'UC9901R - Black - 36" - Workwear Trouser - Reg'), ('9101GNSM', 'UC9101 - Green - Small - Poloshirt')) x(c, t);
insert into flow.catalogue_items (sku, is_hidden) values ('9101GNSM', true) on conflict (sku) do update set is_hidden = true;
select count(*) as offers_before from flow.supplier_offers \gset

insert into flow.orders (id, deco_order_id, order_ref) values ('00000000-0000-0000-0000-0000000cb8f1', 'PL-1', '#PL-1') on conflict do nothing;
insert into flow.order_lines (deco_workflow_item_id, order_id, sku, product_code, product_name, colour, size, qty_required, is_active)
select 'pl-' || s, '00000000-0000-0000-0000-0000000cb8f1', s, st, 'Garment', co, si, 1, true from (values
  ('77_1', 'UC9101', 'Black', 'Small'), ('77_2', 'uc9101', 'Black/Black', '2X Large'), ('77_3', 'UC9101', 'Sapphire Blue', 'Large'), ('77_4', 'UC9410', 'Maroon', 'ONE SIZE'), ('77_5', 'UC9116', 'Red', '9/10 yrs'), ('77_6', 'UC9901R', 'Black', '36'),
  ('78_1', 'UC9101', 'White', 'Small'), ('78_2', 'UC9101', 'Black', null), ('78_3', 'UC9612', 'Navy', 'Medium'), ('78_4', 'UC9612', 'Black', '5XL'), ('78_5', 'UC9612', 'Grey', '3XL'), ('78_6', 'UC9101', 'Green', 'Small'), ('78_7', 'UC9999', 'Black', 'Small')) x(s, st, co, si);

select pg_temp.assert((select string_agg(sku || '>' || supplier_sku, ' ' order by sku) from flow.supplier_offers where sku like '77\_%') = '77_1>9101BKSM 77_2>9101BK2XL 77_3>9101SBLR 77_4>9410MRONE 77_5>9116RD9 77_6>9901BK36R', 'the supplier''s own code is found from the style, colour and size');
select pg_temp.assert((select bool_and(unit_cost = 2.8 and is_preferred and supplier_id = :'u') from flow.supplier_offers where sku like '77\_%'), 'with their price, as the usual supplier');
select pg_temp.assert(not exists (select 1 from flow.supplier_offers where sku in ('78_1', '78_2', '78_7')), 'another colour, no size or another style is left for a person');
select pg_temp.assert(not exists (select 1 from flow.supplier_offers where sku in ('78_3', '78_4', '78_5')), 'where the words and the code disagree, or two lines fit, it is left for a person');
select pg_temp.assert(not exists (select 1 from flow.supplier_offers where sku = '78_6'), 'a hidden product is not used');
select pg_temp.assert((select count(*) from flow.supplier_offers) = :offers_before + 6 and (select count(*) from flow.audit_log where action = 'catalogue_linked' and actor = 'Flow' and after->'skus' ? '77_1') = 1, 'nothing else changed, and it is in the history');

-- undone, it stays undone; one with a supplier is never touched
select public.catalogue_unlink(:'u', array['77_1']);
select pg_temp.assert(flow.range_link(array['77_1', '77_2']) = 0 and not exists (select 1 from flow.supplier_offers where sku = '77_1'), 'a match somebody took off does not come back');
select pg_temp.assert(not has_function_privilege('authenticated', 'flow.price_list_lines(text[])', 'execute') and not has_function_privilege('authenticated', 'flow.range_link(text[])', 'execute') and not has_function_privilege('anon', 'flow.price_list_lines(text[])', 'execute'), 'nobody can call it directly');
select 'price_list_codes_test OK' as result;
