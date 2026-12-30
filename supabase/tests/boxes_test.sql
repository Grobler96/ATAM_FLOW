-- Packing box by box, and what a delivery note reads.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as $$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
create temp table r (k text primary key, j jsonb); grant all on r to authenticated;
insert into auth.users (id, email, email_confirmed_at) select ('00000000-0000-0000-0000-0000000b0' || x)::uuid, 'box' || x || '@box.test', now() from unnest(array['001', '002', '003']) x on conflict do nothing;
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000b0001', 'warehouse'), ('00000000-0000-0000-0000-0000000b0002', 'viewer') on conflict (user_id) do update set role = excluded.role;
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, total_units, decoration_methods, created_at, is_active)
select x, '#' || x, 'Box Co', now() + interval '9 days', s::flow.order_status, true, 2, 25, '{}', now(), true from (values ('BX1', 'ready_for_dispatch'), ('BX2', 'in_production')) v(x, s);
insert into flow.order_lines (order_id, deco_workflow_item_id, deco_line_id, sku, product_name, colour, size, qty_required, decoration_methods)
select o.id, 'BW-' || o.deco_order_id || l.n, l.n, l.sku, l.name, 'Navy', l.size, l.q, '{}' from flow.orders o, (values ('901', 'BX-COAT', 'Coat', 'L', 10), ('902', 'BX-POLO', 'Polo', 'M', 15)) l(n, sku, name, size, q) where o.customer_name = 'Box Co';
select id as o1 from flow.orders where deco_order_id = 'BX1' \gset
select id as o2 from flow.orders where deco_order_id = 'BX2' \gset
select id as coat from flow.order_lines where order_id = :'o1' and sku = 'BX-COAT' \gset
select id as polo from flow.order_lines where order_id = :'o1' and sku = 'BX-POLO' \gset
select id as other from flow.order_lines where order_id = :'o2' and sku = 'BX-COAT' \gset
create or replace function pg_temp.box(line uuid, q int) returns jsonb language sql as $$ select jsonb_build_object('line', line, 'qty', q) $$;
create or replace function pg_temp.err(k_ text) returns text language sql as $$ select j->>'error' from r where k = k_ $$;

-- who can pack
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000b0002', false); set role authenticated;
insert into r select 'viewer', public.dispatch_pack_boxes(:'o1', jsonb_build_array(jsonb_build_array(pg_temp.box(:'coat', 10), pg_temp.box(:'polo', 15)))); reset role;
select pg_temp.assert(pg_temp.err('viewer') like '%look but not pack%', 'a viewer cannot pack');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000b0001', false); set role authenticated;
insert into r select 'none', public.dispatch_pack_boxes(:'o1', null);
insert into r select 'junk', public.dispatch_pack_boxes(:'o1', '[[{"line":"x","qty":1}]]');
insert into r select 'scalar', public.dispatch_pack_boxes(:'o1', '[1]');
insert into r select 'left', public.dispatch_pack_boxes(:'o1', jsonb_build_array(jsonb_build_array(pg_temp.box(:'coat', 5)), jsonb_build_array(pg_temp.box(:'coat', 5), pg_temp.box(:'polo', 14))));
insert into r select 'empty', public.dispatch_pack_boxes(:'o1', jsonb_build_array(jsonb_build_array(pg_temp.box(:'coat', 10), pg_temp.box(:'polo', 15)), '[]'::jsonb));
insert into r select 'over', public.dispatch_pack_boxes(:'o1', jsonb_build_array(jsonb_build_array(pg_temp.box(:'coat', 6), pg_temp.box(:'polo', 15)), jsonb_build_array(pg_temp.box(:'coat', 5))));
insert into r select 'other', public.dispatch_pack_boxes(:'o1', jsonb_build_array(jsonb_build_array(pg_temp.box(:'other', 10), pg_temp.box(:'polo', 15))));
insert into r select 'minus', public.dispatch_pack_boxes(:'o1', jsonb_build_array(jsonb_build_array(pg_temp.box(:'coat', -1), pg_temp.box(:'polo', 15))));
insert into r select 'early', public.dispatch_pack_boxes(:'o2', jsonb_build_array((select jsonb_agg(pg_temp.box(id, qty_required)) from public.ui_order_lines where order_id = :'o2')));
reset role;
select pg_temp.assert(pg_temp.err('none') like 'Say what%' and pg_temp.err('junk') like '%could not be read%' and pg_temp.err('scalar') like '%could not be read%', 'nonsense is refused in plain words');
select pg_temp.assert(pg_temp.err('left') = '1 item still needs a box.', 'everything needs a box: ' || pg_temp.err('left'));
select pg_temp.assert(pg_temp.err('empty') = 'Box 2 is empty.', 'no empty boxes');
select pg_temp.assert(pg_temp.err('over') like 'There are more in the boxes than were ordered: Coat.', 'no more than was ordered');
select pg_temp.assert(pg_temp.err('other') like 'This order has changed%' and pg_temp.err('minus') like 'This order has changed%', 'only this order''s lines, and real numbers');
select pg_temp.assert(pg_temp.err('early') like 'Not ready to go out%', 'an order that is not ready is refused as before');
select pg_temp.assert(not exists (select 1 from flow.dispatch_parcels where order_id in (:'o1', :'o2')), 'a refusal packs nothing');

-- ten coats, five in each box
set role authenticated;
insert into r select 'ok', public.dispatch_pack_boxes(:'o1', jsonb_build_array(jsonb_build_array(pg_temp.box(:'coat', 5)), jsonb_build_array(pg_temp.box(:'coat', 5), pg_temp.box(:'polo', 15))));
insert into r select 'twice', public.dispatch_pack_boxes(:'o1', jsonb_build_array(jsonb_build_array(pg_temp.box(:'coat', 10), pg_temp.box(:'polo', 15))));
select pg_temp.assert((select array_agg(contents order by parcel_no) from public.ui_dispatch_parcels where order_id = :'o1')
  = array[jsonb_build_array(jsonb_build_object('line', :'coat', 'sku', 'BX-COAT', 'name', 'Coat', 'colour', 'Navy', 'size', 'L', 'qty', 5)),
          jsonb_build_array(jsonb_build_object('line', :'coat', 'sku', 'BX-COAT', 'name', 'Coat', 'colour', 'Navy', 'size', 'L', 'qty', 5), jsonb_build_object('line', :'polo', 'sku', 'BX-POLO', 'name', 'Polo', 'colour', 'Navy', 'size', 'M', 'qty', 15))], 'each box remembers what is in it');
reset role;
select pg_temp.assert((select (j->>'ok')::bool and (j->>'parcels')::int = 2 from r where k = 'ok'), 'it is packed in two boxes');
select pg_temp.assert(pg_temp.err('twice') like '%already packed%', 'and not twice');
select pg_temp.assert((select packed_by = 'dashboard:00000000-0000-0000-0000-0000000b0001' from flow.dispatch_parcels where order_id = :'o1' limit 1), 'it says who packed it');

-- the delivery note facts
select flow.order_facts_ingest('[{"order_id":"BX1","decoration_count":1,"delivery":{"job":"Spring kit","lines":{"901":{"title":"Coat, embroidered","note":"Uniform For: Sam"}}}},{"order_id":"BX2","decoration_count":0}]', 'test');
select pg_temp.assert((select facts->>'job' = 'Spring kit' from flow.delivery_facts where order_id = :'o1') and not exists (select 1 from flow.delivery_facts where order_id = :'o2'), 'the delivery part is saved, and a reader that does not send it still works');
select flow.order_facts_ingest('[{"order_id":"BX1","decoration_count":1}]', 'test');
select pg_temp.assert(exists (select 1 from flow.delivery_facts where order_id = :'o1'), 'and nothing is lost when it is missing');
set role authenticated; select pg_temp.assert((select count(*) = 1 from public.ui_delivery_facts where order_id = :'o1'), 'staff can read it'); reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000b0003', false); set role authenticated;
select pg_temp.assert((select count(*) = 0 from public.ui_delivery_facts), 'someone who is not staff cannot'); reset role;
select pg_temp.assert(not has_table_privilege('anon', 'public.ui_delivery_facts', 'select') and not has_function_privilege('anon', 'public.dispatch_pack_boxes(uuid,jsonb)', 'execute') and not has_function_privilege('authenticated', 'flow.order_facts_ingest(jsonb,text)', 'execute'), 'and nobody signed out can do either');

delete from flow.dispatch_parcels where order_id in (:'o1', :'o2'); delete from flow.order_lines where order_id in (:'o1', :'o2'); delete from flow.orders where id in (:'o1', :'o2'); delete from flow.user_roles where user_id in ('00000000-0000-0000-0000-0000000b0001', '00000000-0000-0000-0000-0000000b0002');
select set_config('request.jwt.claim.sub', '', false);
select 'boxes tests passed' as result;
