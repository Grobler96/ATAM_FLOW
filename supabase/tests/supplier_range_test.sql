-- The full range of the styles we sell: kept apart from the prices we buy at, and only ever linked when the match is certain.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000ca801', 'manager'), ('00000000-0000-0000-0000-0000000ca802', 'production') on conflict do nothing;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000ca801', false);
insert into flow.suppliers (code, name, is_active) values ('RGA', 'Range A', true), ('RGB', 'Range B', true), ('RGX', 'Range Off', false);
select id as a from flow.suppliers where code = 'RGA' \gset
select id as b from flow.suppliers where code = 'RGB' \gset

select pg_temp.assert(flow.range_colour_key('Black/Black') = 'black' and flow.range_colour_key('BLACK') = 'black' and flow.range_colour_key('Sports Gray') = 'sportsgrey' and flow.range_colour_key('Navy/White') = flow.range_colour_key('NAVY WHITE') and flow.range_colour_key(null) = '', 'colours written two ways are one colour');
select pg_temp.assert(flow.range_colour_key('Pink') <> flow.range_colour_key('Hot Pink'), 'two colours stay two colours');
select pg_temp.assert(flow.range_size_key('2X Large') = '2xl' and flow.range_size_key('XXL') = '2xl' and flow.range_size_key('LGE') = 'l' and flow.range_size_key('Reg L') = 'l' and flow.range_size_key('ONE SIZE') = 'one' and flow.range_size_key('16.0') = '16' and flow.range_size_key('10') = '10' and flow.range_size_key('15.5') = '15.5', 'sizes written two ways are one size');
select pg_temp.assert(flow.range_size_key('30') = '30' and flow.range_size_key('3XL') = '3xl' and flow.range_size_key('X Large') = 'xl', 'whole numbers keep their nought');

create temp table r (k text primary key, j jsonb);
insert into flow.orders (id, deco_order_id, order_ref) values ('00000000-0000-0000-0000-0000000ca8f1', 'RG-1', '#RG-1') on conflict do nothing;
insert into flow.order_lines (deco_workflow_item_id, order_id, sku, product_code, product_name, colour, size, qty_required, is_active) values
  ('rg-900_1', '00000000-0000-0000-0000-0000000ca8f1', '900_1', 'RG10', 'Range polo', 'Navy', 'Large', 3, true), ('rg-900_2', '00000000-0000-0000-0000-0000000ca8f1', '900_2', 'RG10', 'Range polo', 'Hot Pink', 'Large', 3, true), ('rg-900_3', '00000000-0000-0000-0000-0000000ca8f1', '900_3', 'RG10', 'Range polo', 'Red', 'Large', 3, true);

select count(*) as offers_before from flow.supplier_offers \gset
insert into r select 'one', public.catalogue_range_import('Range A', jsonb_build_array(
  jsonb_build_object('code', 'RG10NAVYL', 'style', 'RG10', 'colour', 'NAVY', 'size', 'L', 'cost', '5.50', 'title', 'Range polo'), jsonb_build_object('code', 'RG10NAVYM', 'style', 'RG10', 'colour', 'NAVY', 'size', 'M', 'cost', '5.50'),
  jsonb_build_object('code', 'RG10PINKL', 'style', 'RG10', 'colour', 'PINK', 'size', 'L', 'cost', '5.50')), '00000000-0000-0000-0000-00000000b001', false);
select pg_temp.assert((select (j->>'ok')::bool and (j->>'rows')::int = 3 and (j->>'linked')::int = 0 from r where k = 'one'), 'a first part saves and links nothing yet');
insert into r select 'two', public.catalogue_range_import('Range A', jsonb_build_array(jsonb_build_object('code', 'RG10REDAL', 'style', 'RG10', 'colour', 'Red', 'size', 'L', 'cost', 5), jsonb_build_object('code', 'RG10REDBL', 'style', 'RG10', 'colour', 'Red', 'size', 'L', 'cost', 6)), '00000000-0000-0000-0000-00000000b001', true);
select pg_temp.assert((select (j->>'ok')::bool and (j->>'linked')::int = 1 from r where k = 'two'), 'the last part links the one certain match');
select pg_temp.assert((select supplier_sku = 'RG10NAVYL' and unit_cost = 5.5 and is_preferred from flow.supplier_offers where sku = '900_1' and supplier_id = :'a'), 'it is linked with their code and price, as the usual supplier');
select pg_temp.assert(not exists (select 1 from flow.supplier_offers where sku in ('900_2', '900_3')), 'a different colour, or two lines that both fit, is left for a person');
select pg_temp.assert((select count(*) from flow.supplier_offers) = :offers_before + 1, 'the rest of the range is not a price we buy at');
select pg_temp.assert(not exists (select 1 from public.ui_catalogue where item_code like 'RG10%') and not exists (select 1 from public.ui_known_skus where sku like 'RG10%') and not exists (select 1 from public.ui_catalogue_items where sku like 'RG10%') and not exists (select 1 from flow.stock_items where sku like 'RG10%'), 'the range does not reach prices, stock or the item list');
select pg_temp.assert((select count(*) from public.ui_supplier_range where style_key = 'rg10') = 5 and (select options from public.ui_supplier_range_styles where style_key = 'rg10') = 4, 'staff can see the range');

-- a new order line for a size nobody had ordered
insert into flow.order_lines (deco_workflow_item_id, order_id, sku, product_code, product_name, colour, size, qty_required, is_active) values ('rg-900_4', '00000000-0000-0000-0000-0000000ca8f1', '900_4', 'RG10', 'Range polo', 'navy', 'Medium', 2, true), ('rg-RG10PINKL', '00000000-0000-0000-0000-0000000ca8f1', 'RG10PINKL', null, 'Range polo', null, null, 2, true);
select pg_temp.assert((select supplier_sku from flow.supplier_offers where sku = '900_4') = 'RG10NAVYM', 'a new size arrives with its supplier and price');
select pg_temp.assert((select unit_cost from flow.supplier_offers where sku = 'RG10PINKL') = 5.5, 'the supplier''s own code is enough on its own');
select pg_temp.assert((select count(*) from flow.audit_log where action = 'catalogue_linked' and after->>'note' like 'Linked from the supplier%' and actor = 'Flow' and after->'skus' ? '900_4') = 1, 'it is in the history');

-- undone, it stays undone
insert into r select 'un', public.catalogue_unlink(:'a', array['900_4']);
select pg_temp.assert(flow.range_link(array['900_4']) = 0 and not exists (select 1 from flow.supplier_offers where sku = '900_4'), 'a match somebody took off does not come back');
-- an item that has a supplier is never touched
insert into r select 'b', public.catalogue_range_import('RGB', jsonb_build_array(jsonb_build_object('code', 'B-NAVY-L', 'style', 'RG10', 'colour', 'Navy', 'size', 'Large', 'cost', 1), jsonb_build_object('code', 'B-RED-L', 'alt', '900_9', 'style', 'RG10', 'colour', 'Red', 'size', 'Large', 'cost', 1)), '00000000-0000-0000-0000-00000000b002');
select pg_temp.assert((select count(*) from flow.supplier_offers where sku = '900_1') = 1, 'an item that already has a supplier is left alone');
select pg_temp.assert((select supplier_id from flow.supplier_offers where sku = '900_3') = :'b', 'another supplier with one certain line is linked');
insert into flow.order_lines (deco_workflow_item_id, order_id, sku, product_code, product_name, qty_required, is_active) values ('rg-900_9', '00000000-0000-0000-0000-0000000ca8f1', '900_9', 'RG10', 'Range polo', 1, true);
select pg_temp.assert((select supplier_sku from flow.supplier_offers where sku = '900_9') = 'B-RED-L', 'the brand''s code works too, and the supplier''s own code is what gets ordered');

-- a newer file replaces the range
insert into r select 'new', public.catalogue_range_import('Range A', jsonb_build_array(jsonb_build_object('code', 'RG10NAVYL', 'style', 'RG10', 'colour', 'Navy', 'size', 'L', 'cost', 6)), '00000000-0000-0000-0000-00000000b003');
select pg_temp.assert((select (j->>'removed')::int = 4 from r where k = 'new') and (select count(*) from flow.supplier_range where supplier_id = :'a') = 1 and (select count(*) from flow.supplier_range where supplier_id = :'b') = 2, 'lines no longer in the file go, other suppliers stay');
select pg_temp.assert((select unit_cost from flow.supplier_offers where sku = '900_1') = 5.5, 'the range never changes a price we already hold');

-- what is refused
select pg_temp.assert(not (public.catalogue_range_import('Range A', '[{"code":"Z1","style":"Z","cost":"0"}]', gen_random_uuid())->>'ok')::bool and not (public.catalogue_range_import('Range A', '[{"code":"Z1","style":"Z","cost":"abc"}]', gen_random_uuid())->>'ok')::bool and (select count(*) from flow.supplier_range where supplier_id = :'a') = 1, 'a price that is not a price saves nothing');
select pg_temp.assert(not (public.catalogue_range_import('Range Off', '[{"code":"Z1","style":"Z","cost":"1"}]', gen_random_uuid())->>'ok')::bool and not (public.catalogue_range_import('Range A', '[]', gen_random_uuid())->>'ok')::bool, 'a switched-off supplier or an empty file is refused');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000ca802', false);
select pg_temp.assert(not (public.catalogue_range_import('Range A', '[{"code":"Z1","style":"Z","cost":"1"}]', gen_random_uuid())->>'ok')::bool, 'only a manager or admin can load a range');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000ca8ff', false);
select pg_temp.assert(not exists (select 1 from public.ui_supplier_range) and not exists (select 1 from public.ui_supplier_range_styles), 'somebody who is not staff sees nothing');
select pg_temp.assert(not has_function_privilege('anon', 'public.catalogue_range_import(text, jsonb, uuid, boolean)', 'execute') and not has_table_privilege('anon', 'public.ui_supplier_range', 'select') and not has_function_privilege('authenticated', 'flow.range_link(text[])', 'execute') and not has_table_privilege('authenticated', 'flow.supplier_range', 'insert'), 'signed out gets nothing, and nobody can write around the function');
select 'supplier_range_test OK' as result;
