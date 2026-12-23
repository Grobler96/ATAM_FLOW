-- The Catalogue page: bulk link/unlink/usual/hide/details/own products, remembered wrong matches, history and undo.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000ca701', 'manager'), ('00000000-0000-0000-0000-0000000ca702', 'production') on conflict do nothing;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000ca701', false);
insert into flow.suppliers (code, name, is_active) values ('CPA', 'Cat Page A', true), ('CPB', 'Cat Page B', true), ('CPX', 'Cat Page Off', false);
select id as a from flow.suppliers where code = 'CPA' \gset
select id as b from flow.suppliers where code = 'CPB' \gset
select id as x from flow.suppliers where code = 'CPX' \gset
create temp table r (k text primary key, j jsonb);

-- linking many sizes in one go
insert into r select 'l1', public.catalogue_link(jsonb_build_array(jsonb_build_object('supplier_id', :'a', 'sku', 'CP-S', 'cost', 5, 'supplier_sku', 'AS'), jsonb_build_object('supplier_id', :'a', 'sku', 'CP-M', 'cost', 5, 'supplier_sku', 'AM')));
select pg_temp.assert((select (j->>'ok')::bool and (j->>'items')::int = 2 from r where k = 'l1'), 'two sizes linked at once');
select pg_temp.assert((select count(*) from flow.supplier_offers where sku in ('CP-S', 'CP-M') and is_preferred and supplier_id = :'a') = 2, 'the only supplier becomes the usual one');
insert into r select 'l2', public.catalogue_link(jsonb_build_array(jsonb_build_object('supplier_id', :'b', 'sku', 'CP-S', 'cost', 4)), false);
select pg_temp.assert((select supplier_id from flow.supplier_offers where sku = 'CP-S' and is_preferred) = :'a', 'a second supplier does not take over unless asked');
insert into r select 'l3', public.catalogue_link(jsonb_build_array(jsonb_build_object('supplier_id', :'a', 'sku', 'CP-S', 'cost', 6)));
select pg_temp.assert((select supplier_sku = 'AS' and unit_cost = 6 from flow.supplier_offers where sku = 'CP-S' and supplier_id = :'a'), 'a field that is left out stays as it was');
insert into r select 'l4', public.catalogue_link(jsonb_build_array(jsonb_build_object('supplier_id', :'a', 'sku', 'CP-M', 'cost', null)));
select pg_temp.assert((select unit_cost is null and supplier_sku = 'AM' from flow.supplier_offers where sku = 'CP-M' and supplier_id = :'a'), 'a cost sent as null is cleared');

-- all or nothing
insert into r select 'bad1', public.catalogue_link(jsonb_build_array(jsonb_build_object('supplier_id', :'a', 'sku', 'CP-NEW', 'cost', 5), jsonb_build_object('supplier_id', :'a', 'sku', 'CP-NEW2', 'cost', -1)));
select pg_temp.assert((select not (j->>'ok')::bool from r where k = 'bad1') and not exists (select 1 from flow.supplier_offers where sku like 'CP-NEW%'), 'one bad cost saves nothing');
select pg_temp.assert(not (public.catalogue_link(jsonb_build_array(jsonb_build_object('supplier_id', :'x', 'sku', 'CP-S', 'cost', 5)))->>'ok')::bool, 'a switched-off supplier is refused');
select pg_temp.assert(not (public.catalogue_link(jsonb_build_array(jsonb_build_object('supplier_id', :'a', 'sku', 'CP-S', 'cost', 'abc')))->>'ok')::bool, 'a cost that is not a number is refused');
select pg_temp.assert(not (public.catalogue_link('[]'::jsonb)->>'ok')::bool, 'nothing picked is refused');

-- usual supplier, unlink, and undo
insert into r select 'u1', public.catalogue_make_usual(:'b', array['CP-S', 'CP-M']);
select pg_temp.assert((select supplier_id from flow.supplier_offers where sku = 'CP-S' and is_preferred) = :'b' and (select supplier_id from flow.supplier_offers where sku = 'CP-M' and is_preferred) = :'a', 'usual changes only where that supplier sells the item');
insert into r select 'x1', public.catalogue_unlink(:'b', array['CP-S']);
select pg_temp.assert((select count(*) from flow.supplier_offers where sku = 'CP-S') = 1 and (select supplier_id from flow.supplier_offers where sku = 'CP-S' and is_preferred) = :'a', 'unlinking the usual supplier promotes the one left');
select pg_temp.assert(exists (select 1 from public.ui_catalogue_rejections where sku = 'CP-S' and supplier_id = :'b' and code = 'CP-S'), 'the unlinked code is remembered');
insert into r select 'i1', public.catalogue_import('[{"supplier":"Cat Page B","item_code":"CP-S","cost":"4.10","preferred":"yes"},{"supplier":"Cat Page B","item_code":"CP-M","cost":"4.10"}]'::jsonb);
select pg_temp.assert((select (j->>'rows')::int = 1 and (j->>'left_out')::int = 1 from r where k = 'i1') and not exists (select 1 from flow.supplier_offers where sku = 'CP-S' and supplier_id = :'b'), 'a price file does not bring an unlinked item back');
select pg_temp.assert((select supplier_id from flow.supplier_offers where sku = 'CP-S' and is_preferred) = :'a', 'and does not leave the item without a usual supplier');
insert into r select 'i2', public.catalogue_import('[{"supplier":"Cat Page B","item_code":"CP-S","cost":"4.10","supplier_sku":"DIFFERENT"}]'::jsonb);
select pg_temp.assert((select (j->>'rows')::int from r where k = 'i2') = 1, 'a different code from the same supplier is still allowed');
delete from flow.supplier_offers where sku = 'CP-S' and supplier_id = :'b';
insert into r select 'z1', public.catalogue_undo((select (j->>'change_id')::bigint from r where k = 'x1'));
select pg_temp.assert((select (j->>'ok')::bool from r where k = 'z1') and (select supplier_id from flow.supplier_offers where sku = 'CP-S' and is_preferred) = :'b' and (select unit_cost from flow.supplier_offers where sku = 'CP-S' and supplier_id = :'b') = 4
  and not exists (select 1 from flow.catalogue_rejections where sku = 'CP-S'), 'undo puts the supplier, its price and the usual supplier back, and forgets the rejection');
select pg_temp.assert(not (public.catalogue_undo((select (j->>'change_id')::bigint from r where k = 'x1'))->>'ok')::bool, 'the same change cannot be undone twice');
select pg_temp.assert(not (public.catalogue_undo((select (j->>'change_id')::bigint from r where k = 'l1'))->>'ok')::bool, 'an old change is refused once the items have changed since');
select pg_temp.assert(not (public.catalogue_undo(-1)->>'ok')::bool, 'an unknown change is refused');
insert into r select 'z2', public.catalogue_undo((select (j->>'change_id')::bigint from r where k = 'z1'));
select pg_temp.assert((select (j->>'ok')::bool from r where k = 'z2') and not exists (select 1 from flow.supplier_offers where sku = 'CP-S' and supplier_id = :'b'), 'an undo can itself be undone');

-- not this one
insert into r select 'n1', public.catalogue_reject(:'a', 'CP-L', 'AL');
select pg_temp.assert(exists (select 1 from flow.catalogue_rejections where sku = 'CP-L' and code = 'AL'), 'a wrong suggestion is remembered');
insert into r select 'n2', public.catalogue_link(jsonb_build_array(jsonb_build_object('supplier_id', :'a', 'sku', 'CP-L', 'supplier_sku', 'AL')));
select pg_temp.assert(not exists (select 1 from flow.catalogue_rejections where sku = 'CP-L'), 'linking it by hand forgets that it was wrong');

-- details, own products, hiding
insert into flow.stock_items (sku, product_name, garment_type, colour, size) values ('CP-S', 'Deco name', 'Polos', 'Navy', 'Small');
select pg_temp.assert((select product_name = 'Deco name' and style is null and not is_hidden from public.ui_catalogue_items where sku = 'CP-S'), 'an item shows what DecoNetwork calls it');
insert into r select 'd1', public.catalogue_save_items('[{"sku":"CP-S","style":"CP1","product_name":"Our name"}]'::jsonb);
select pg_temp.assert((select product_name = 'Our name' and style = 'CP1' and colour = 'Navy' from public.ui_catalogue_items where sku = 'CP-S'), 'our own words win, the rest stays');
insert into r select 'd2', public.catalogue_save_items('[{"sku":"CP-S","product_name":null}]'::jsonb);
select pg_temp.assert((select product_name = 'Deco name' and style = 'CP1' from public.ui_catalogue_items where sku = 'CP-S'), 'clearing our name goes back to the DecoNetwork one');
insert into r select 'o1', public.catalogue_save_items('[{"sku":"OWN-1","product_name":"Our mug","garment_type":"Promo & merchandise"}]'::jsonb, true);
select pg_temp.assert((select is_own and product_name = 'Our mug' from public.ui_catalogue_items where sku = 'OWN-1'), 'an own product shows in the catalogue');
select pg_temp.assert(not (public.catalogue_save_items('[{"sku":"CP-S","product_name":"X"}]'::jsonb, true)->>'ok')::bool, 'an own product cannot take a code that is in use');
select pg_temp.assert(not (public.catalogue_save_items('[{"sku":"OWN-2"}]'::jsonb, true)->>'ok')::bool, 'an own product needs a name');
insert into r select 'h1', public.catalogue_hide(array['CP-S', 'OWN-1'], true);
select pg_temp.assert((select count(*) from public.ui_catalogue_items where sku in ('CP-S', 'OWN-1') and is_hidden) = 2 and exists (select 1 from flow.supplier_offers where sku = 'CP-S'), 'hiding keeps the suppliers');
insert into r select 'h2', public.catalogue_undo((select (j->>'change_id')::bigint from r where k = 'h1'));
select pg_temp.assert((select count(*) from public.ui_catalogue_items where sku in ('CP-S', 'OWN-1') and is_hidden) = 0 and (select style from public.ui_catalogue_items where sku = 'CP-S') = 'CP1', 'undoing a hide keeps the other details');
select pg_temp.assert(exists (select 1 from public.ui_catalogue_history where skus ? 'OWN-1' and note = 'Hidden from the catalogue'), 'the history lists the change with its items');

-- what is on open orders
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, total_units) values ('CP1', '#CP1', 'Cat', now() + interval '9 days', 'awaiting_stock', false, 9, 7);
insert into flow.order_lines (deco_workflow_item_id, order_id, deco_line_id, sku, product_code, product_name, colour, size, qty_required, is_active) select 'CPW1', id, 'CPL1', 'CP-LINE', 'CP9', 'Line only', 'Red', 'XL', 7, true from flow.orders where deco_order_id = 'CP1';
select pg_temp.assert((select on_orders = 7 and order_count = 1 and style = 'CP9' from public.ui_catalogue_items where sku = 'CP-LINE'), 'an item only known from an order line is listed with what orders need');

-- who can do what
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000ca702', false);
select pg_temp.assert(not (public.catalogue_link(jsonb_build_array(jsonb_build_object('supplier_id', :'a', 'sku', 'CP-S', 'cost', 1)))->>'ok')::bool and not (public.catalogue_unlink(:'a', array['CP-S'])->>'ok')::bool and not (public.catalogue_make_usual(:'a', array['CP-S'])->>'ok')::bool
  and not (public.catalogue_reject(:'a', 'CP-S', 'q')->>'ok')::bool and not (public.catalogue_hide(array['CP-S'], true)->>'ok')::bool and not (public.catalogue_save_items('[{"sku":"CP-S"}]'::jsonb)->>'ok')::bool
  and not (public.catalogue_undo((select (j->>'change_id')::bigint from r where k = 'h2'))->>'ok')::bool, 'production staff can look but not change anything');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000ca7ff', false);
select pg_temp.assert((select count(*) from public.ui_catalogue_items) = 0, 'somebody who is not staff sees nothing');
select pg_temp.assert(not has_function_privilege('anon', 'public.catalogue_link(jsonb,boolean)', 'execute') and not has_function_privilege('authenticated', 'flow.catalogue_log(text,text[],jsonb,text)', 'execute') and not has_table_privilege('authenticated', 'flow.catalogue_items', 'insert'), 'the tables and helpers are closed to direct use');
select 'catalogue_page_test OK' as result;
