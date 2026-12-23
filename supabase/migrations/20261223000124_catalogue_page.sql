-- The Catalogue page (its own page in the side menu). Adds what the old Product catalogue tab could not do:
--   * change many sizes at once: link, unlink, make usual, hide, correct details, add our own products (managers and admins only)
--   * remember a wrong match, so the next price file does not bring it back
--   * a history of every change, and an undo that refuses when somebody has changed the same items since
-- Hiding and correcting details only change what the Catalogue page shows. They do not touch orders, stock or DecoNetwork.

-- Our own words for an item (blank = use what DecoNetwork or the supplier says), whether it is hidden, and whether we added it ourselves.
create table if not exists flow.catalogue_items (
  sku text primary key, style text, product_name text, garment_type text, brand text, colour text, size text,
  is_hidden boolean not null default false, is_own boolean not null default false,
  updated_by text, updated_at timestamptz not null default now()
);
-- "This supplier's item is not our item". `code` is the supplier's own code that was wrong.
create table if not exists flow.catalogue_rejections (
  id uuid primary key default gen_random_uuid(), sku text not null, supplier_id uuid not null references flow.suppliers(id) on delete cascade, code text not null,
  created_by text, created_at timestamptz not null default now(), unique (sku, supplier_id, code)
);
alter table flow.catalogue_items enable row level security;
alter table flow.catalogue_rejections enable row level security;
revoke all on flow.catalogue_items, flow.catalogue_rejections from public, anon, authenticated;
grant select on flow.catalogue_items, flow.catalogue_rejections to authenticated;
drop policy if exists catalogue_items_read on flow.catalogue_items;
create policy catalogue_items_read on flow.catalogue_items for select to authenticated using (flow.is_member());
drop policy if exists catalogue_rejections_read on flow.catalogue_rejections;
create policy catalogue_rejections_read on flow.catalogue_rejections for select to authenticated using (flow.is_member());

-- What we know about each item: our own words first, then stock, then the newest order line. on_orders = units on open orders.
create or replace view public.ui_catalogue_items with (security_invoker = true) as
with line as (
  select distinct on (btrim(l.sku)) btrim(l.sku) as sku, l.product_code, l.product_name, l.garment_type, l.brand, l.colour, l.size
  from flow.order_lines l where l.is_active and nullif(btrim(l.sku), '') is not null
  order by btrim(l.sku), l.updated_at desc
), want as (
  select btrim(l.sku) as sku, sum(greatest(coalesce(l.qty_required, 0), 0))::int as qty, count(distinct o.id)::int as orders
  from flow.order_lines l join flow.orders o on o.id = l.order_id
  where l.is_active and o.is_active and o.order_status <> 'dispatched' and nullif(btrim(l.sku), '') is not null
  group by 1
), stock as (
  select distinct on (btrim(sku)) btrim(sku) as sku, product_name, garment_type, brand, colour, size from flow.stock_items where nullif(btrim(sku), '') is not null order by btrim(sku), updated_at desc
), skus as (select sku from stock union select sku from line union select sku from flow.catalogue_items)
select k.sku,
       coalesce(c.style, nullif(btrim(t.product_code), ''), nullif(btrim(l.product_code), '')) as style,
       coalesce(c.product_name, nullif(btrim(s.product_name), ''), nullif(btrim(l.product_name), '')) as product_name,
       coalesce(c.garment_type, nullif(btrim(s.garment_type), ''), nullif(btrim(l.garment_type), '')) as garment_type,
       coalesce(c.brand, nullif(btrim(s.brand), ''), nullif(btrim(l.brand), '')) as brand,
       coalesce(c.colour, nullif(btrim(s.colour), ''), nullif(btrim(l.colour), '')) as colour,
       coalesce(c.size, nullif(btrim(s.size), ''), nullif(btrim(l.size), '')) as size,
       coalesce(c.is_hidden, false) as is_hidden, coalesce(c.is_own, false) as is_own,
       coalesce(w.qty, 0) as on_orders, coalesce(w.orders, 0) as order_count
from skus k
left join flow.catalogue_items c on c.sku = k.sku
left join stock s on s.sku = k.sku
left join line l on l.sku = k.sku
left join flow.item_styles t on t.sku = k.sku
left join want w on w.sku = k.sku
where flow.is_member();

create or replace view public.ui_catalogue_rejections with (security_invoker = true) as
select id, sku, supplier_id, code from flow.catalogue_rejections;

-- Changes made on the page in the last 180 days, for the history and the undo button.
create or replace view public.ui_catalogue_history with (security_invoker = true) as
select a.id, a.at, split_part(coalesce(a.actor, ''), '@', 1) as who, a.action, a.after->>'note' as note, a.after->'skus' as skus
from flow.audit_log a where a.entity = 'catalogue' and a.after ? 'note' and a.after ? 'skus' and a.at > now() - interval '180 days';

-- Everything the page can change about these items, as one value. Used to undo, and to tell whether anything changed since.
create or replace function flow.catalogue_snapshot(p_skus text[]) returns jsonb language sql stable security definer set search_path = flow, public as $$
  select jsonb_build_object(
    'offers', coalesce((select jsonb_agg(to_jsonb(o) order by o.sku, o.supplier_id) from flow.supplier_offers o where o.sku = any(p_skus)), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(to_jsonb(c) order by c.sku) from flow.catalogue_items c where c.sku = any(p_skus)), '[]'::jsonb),
    'rejections', coalesce((select jsonb_agg(to_jsonb(r) order by r.sku, r.supplier_id, r.code) from flow.catalogue_rejections r where r.sku = any(p_skus)), '[]'::jsonb)) $$;

-- The same value without dates and row numbers: a price file that confirms the same price is not a change.
create or replace function flow.catalogue_snapshot_core(p jsonb) returns jsonb language sql immutable set search_path = flow, public as $$
  select jsonb_build_object(
    'offers', (select coalesce(jsonb_agg(x - 'updated_at' - 'id' order by x->>'sku', x->>'supplier_id'), '[]'::jsonb) from jsonb_array_elements(p->'offers') x),
    'items', (select coalesce(jsonb_agg(x - 'updated_at' - 'updated_by' order by x->>'sku'), '[]'::jsonb) from jsonb_array_elements(p->'items') x),
    'rejections', (select coalesce(jsonb_agg(x - 'id' - 'created_at' - 'created_by' order by x->>'sku', x->>'supplier_id', x->>'code'), '[]'::jsonb) from jsonb_array_elements(p->'rejections') x)) $$;

create or replace function flow.catalogue_begin(p_skus text[]) returns jsonb language plpgsql security definer set search_path = flow, public as $$
begin
  if not flow.has_role('admin', 'manager') then return jsonb_build_object('ok', false, 'error', 'Only a manager or admin can change the catalogue.'); end if;
  if coalesce(cardinality(p_skus), 0) = 0 then return jsonb_build_object('ok', false, 'error', 'Pick at least one item.'); end if;
  if cardinality(p_skus) > 2000 then return jsonb_build_object('ok', false, 'error', 'Change at most 2,000 items at a time.'); end if;
  perform pg_advisory_xact_lock(hashtext('flow.catalogue_change'));
  return null;
end $$;

create or replace function flow.catalogue_log(p_action text, p_skus text[], p_before jsonb, p_note text) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_id bigint;
begin
  insert into flow.audit_log (actor, action, entity, entity_id, before, after)
  values (flow.catalogue_actor(), p_action, 'catalogue', case when cardinality(p_skus) = 1 then p_skus[1] else p_skus[1] || ' +' || (cardinality(p_skus) - 1) end,
          p_before, flow.catalogue_snapshot(p_skus) || jsonb_build_object('skus', to_jsonb(p_skus), 'note', p_note)) returning id into v_id;
  return jsonb_build_object('ok', true, 'change_id', v_id, 'items', cardinality(p_skus));
end $$;

-- An item with suppliers but no usual one gets its cheapest.
create or replace function flow.catalogue_fill_usual(p_skus text[]) returns void language sql security definer set search_path = flow, public as $$
  update flow.supplier_offers o set is_preferred = true
  from (select distinct on (x.sku) x.id from flow.supplier_offers x
        where x.sku = any(p_skus) and not exists (select 1 from flow.supplier_offers y where y.sku = x.sku and y.is_preferred)
        order by x.sku, x.unit_cost nulls last, x.updated_at) pick
  where o.id = pick.id $$;

-- Link or change suppliers. p_rows: [{supplier_id, sku, cost?, supplier_sku?, min_qty?, stock?}]. A field that is left out stays as it was; one sent as null is cleared.
create or replace function public.catalogue_link(p_rows jsonb, p_make_usual boolean default false) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_skus text[]; v_err jsonb; v_before jsonb; r record; v_name text; v_n int;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then return jsonb_build_object('ok', false, 'error', 'Pick at least one item.'); end if;
  select array_agg(distinct btrim(x->>'sku')) into v_skus from jsonb_array_elements(p_rows) x where nullif(btrim(coalesce(x->>'sku', '')), '') is not null;
  v_err := flow.catalogue_begin(v_skus); if v_err is not null then return v_err; end if;
  for r in select x from jsonb_array_elements(p_rows) x loop
    if nullif(btrim(coalesce(r.x->>'sku', '')), '') is null then return jsonb_build_object('ok', false, 'error', 'An item code is missing.'); end if;
    if not exists (select 1 from flow.suppliers s where s.id::text = r.x->>'supplier_id' and s.is_active) then return jsonb_build_object('ok', false, 'error', 'That supplier was not found, or is switched off.'); end if;
    begin
      if (r.x->>'cost')::numeric <= 0 or (r.x->>'cost')::numeric = 'NaN' then return jsonb_build_object('ok', false, 'error', 'The cost has to be more than zero.'); end if;
      if (r.x->>'min_qty')::int < 1 then return jsonb_build_object('ok', false, 'error', 'The minimum quantity has to be 1 or more.'); end if;
      if (r.x->>'stock')::int < 0 then return jsonb_build_object('ok', false, 'error', 'Stock cannot be below zero.'); end if;
    exception when others then return jsonb_build_object('ok', false, 'error', 'Cost, minimum quantity and stock have to be numbers.'); end;
  end loop;
  v_before := flow.catalogue_snapshot(v_skus);
  for r in select x, (x->>'supplier_id')::uuid as sup, btrim(x->>'sku') as sku, nullif(left(btrim(coalesce(x->>'supplier_sku', '')), 60), '') as code from jsonb_array_elements(p_rows) x loop
    insert into flow.supplier_offers (supplier_id, sku, supplier_sku, unit_cost, min_qty, stock_available)
    values (r.sup, r.sku, r.code, (r.x->>'cost')::numeric, coalesce((r.x->>'min_qty')::int, 1), (r.x->>'stock')::int)
    on conflict (supplier_id, sku) do update set
      supplier_sku = case when r.x ? 'supplier_sku' then r.code else flow.supplier_offers.supplier_sku end,
      unit_cost = case when r.x ? 'cost' then (r.x->>'cost')::numeric else flow.supplier_offers.unit_cost end,
      min_qty = case when r.x ? 'min_qty' then coalesce((r.x->>'min_qty')::int, 1) else flow.supplier_offers.min_qty end,
      stock_available = case when r.x ? 'stock' then (r.x->>'stock')::int else flow.supplier_offers.stock_available end,
      updated_at = now();
    delete from flow.catalogue_rejections where sku = r.sku and supplier_id = r.sup;   -- a person linked it by hand, so it is no longer "wrong"
    if p_make_usual then
      update flow.supplier_offers set is_preferred = false where sku = r.sku and is_preferred and supplier_id <> r.sup;
      update flow.supplier_offers set is_preferred = true where sku = r.sku and supplier_id = r.sup and not is_preferred;
    end if;
  end loop;
  perform flow.catalogue_fill_usual(v_skus);
  select count(distinct x->>'supplier_id'), max(s.name) into v_n, v_name from jsonb_array_elements(p_rows) x join flow.suppliers s on s.id::text = x->>'supplier_id';
  return flow.catalogue_log('catalogue_linked', v_skus, v_before, case when v_n = 1 then v_name else v_n || ' suppliers' end || ' saved');
end $$;

-- Unlink a supplier. Its code is remembered as wrong for that item, so a price file cannot bring the same link back.
create or replace function public.catalogue_unlink(p_supplier uuid, p_skus text[]) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_skus text[]; v_err jsonb; v_before jsonb;
begin
  v_err := flow.catalogue_begin(p_skus); if v_err is not null then return v_err; end if;
  select array_agg(distinct sku) into v_skus from flow.supplier_offers where supplier_id = p_supplier and sku = any(p_skus);
  if v_skus is null then return jsonb_build_object('ok', false, 'error', 'That supplier is not linked to these items.'); end if;
  v_before := flow.catalogue_snapshot(v_skus);
  insert into flow.catalogue_rejections (sku, supplier_id, code, created_by)
    select sku, supplier_id, coalesce(nullif(btrim(supplier_sku), ''), sku), flow.catalogue_actor() from flow.supplier_offers where supplier_id = p_supplier and sku = any(v_skus)
    on conflict do nothing;
  delete from flow.supplier_offers where supplier_id = p_supplier and sku = any(v_skus);
  perform flow.catalogue_fill_usual(v_skus);
  return flow.catalogue_log('catalogue_unlinked', v_skus, v_before, (select name from flow.suppliers where id = p_supplier) || ' unlinked');
end $$;

create or replace function public.catalogue_make_usual(p_supplier uuid, p_skus text[]) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_skus text[]; v_err jsonb; v_before jsonb;
begin
  v_err := flow.catalogue_begin(p_skus); if v_err is not null then return v_err; end if;
  select array_agg(distinct sku) into v_skus from flow.supplier_offers where supplier_id = p_supplier and sku = any(p_skus);
  if v_skus is null then return jsonb_build_object('ok', false, 'error', 'That supplier is not linked to these items.'); end if;
  v_before := flow.catalogue_snapshot(v_skus);
  update flow.supplier_offers set is_preferred = false where sku = any(v_skus) and is_preferred and supplier_id <> p_supplier;
  update flow.supplier_offers set is_preferred = true where sku = any(v_skus) and supplier_id = p_supplier and not is_preferred;
  return flow.catalogue_log('catalogue_usual', v_skus, v_before, (select name from flow.suppliers where id = p_supplier) || ' made the usual supplier');
end $$;

-- "Not this one" on the matching screen.
create or replace function public.catalogue_reject(p_supplier uuid, p_sku text, p_code text) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_err jsonb; v_before jsonb; v_sku text := btrim(coalesce(p_sku, '')); v_code text := btrim(coalesce(p_code, ''));
begin
  v_err := flow.catalogue_begin(array[v_sku]); if v_err is not null then return v_err; end if;
  if v_sku = '' or v_code = '' or not exists (select 1 from flow.suppliers where id = p_supplier) then return jsonb_build_object('ok', false, 'error', 'Give the item, the supplier and their code.'); end if;
  v_before := flow.catalogue_snapshot(array[v_sku]);
  insert into flow.catalogue_rejections (sku, supplier_id, code, created_by) values (v_sku, p_supplier, v_code, flow.catalogue_actor()) on conflict do nothing;
  return flow.catalogue_log('catalogue_rejected', array[v_sku], v_before, (select name from flow.suppliers where id = p_supplier) || ' ' || v_code || ' marked as not a match');
end $$;

create or replace function public.catalogue_hide(p_skus text[], p_hidden boolean) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_skus text[]; v_err jsonb; v_before jsonb;
begin
  select array_agg(distinct btrim(x)) into v_skus from unnest(p_skus) x where nullif(btrim(x), '') is not null;
  v_err := flow.catalogue_begin(v_skus); if v_err is not null then return v_err; end if;
  v_before := flow.catalogue_snapshot(v_skus);
  insert into flow.catalogue_items (sku, is_hidden, updated_by) select x, coalesce(p_hidden, true), flow.catalogue_actor() from unnest(v_skus) x
    on conflict (sku) do update set is_hidden = excluded.is_hidden, updated_by = excluded.updated_by, updated_at = now();
  return flow.catalogue_log('catalogue_hidden', v_skus, v_before, case when coalesce(p_hidden, true) then 'Hidden from the catalogue' else 'Put back in the catalogue' end);
end $$;

-- Correct an item's details, or add our own product (p_new). p_rows: [{sku, style?, product_name?, garment_type?, brand?, colour?, size?}]. Sent as null = go back to what DecoNetwork says.
create or replace function public.catalogue_save_items(p_rows jsonb, p_new boolean default false) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_skus text[]; v_err jsonb; v_before jsonb; r record; v_taken text;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then return jsonb_build_object('ok', false, 'error', 'Pick at least one item.'); end if;
  select array_agg(distinct btrim(x->>'sku')) into v_skus from jsonb_array_elements(p_rows) x where nullif(btrim(coalesce(x->>'sku', '')), '') is not null;
  v_err := flow.catalogue_begin(v_skus); if v_err is not null then return v_err; end if;
  if cardinality(v_skus) <> jsonb_array_length(p_rows) then return jsonb_build_object('ok', false, 'error', 'Every item needs its own item code.'); end if;
  if exists (select 1 from unnest(v_skus) x where length(x) > 80) then return jsonb_build_object('ok', false, 'error', 'An item code can be at most 80 characters.'); end if;
  if p_new then
    select x into v_taken from unnest(v_skus) x where exists (select 1 from flow.stock_items s where btrim(s.sku) = x) or exists (select 1 from flow.supplier_offers o where o.sku = x)
      or exists (select 1 from flow.catalogue_items c where c.sku = x) or exists (select 1 from flow.order_lines l where btrim(l.sku) = x) limit 1;
    if v_taken is not null then return jsonb_build_object('ok', false, 'error', v_taken || ' is already in the catalogue.'); end if;
    if exists (select 1 from jsonb_array_elements(p_rows) x where nullif(btrim(coalesce(x->>'product_name', '')), '') is null) then return jsonb_build_object('ok', false, 'error', 'Give the product a name.'); end if;
  end if;
  v_before := flow.catalogue_snapshot(v_skus);
  for r in select x, btrim(x->>'sku') as sku, nullif(left(btrim(coalesce(x->>'style', '')), 60), '') as style, nullif(left(btrim(coalesce(x->>'product_name', '')), 200), '') as product_name,
      nullif(left(btrim(coalesce(x->>'garment_type', '')), 60), '') as garment_type, nullif(left(btrim(coalesce(x->>'brand', '')), 60), '') as brand,
      nullif(left(btrim(coalesce(x->>'colour', '')), 80), '') as colour, nullif(left(btrim(coalesce(x->>'size', '')), 40), '') as size from jsonb_array_elements(p_rows) x loop
    insert into flow.catalogue_items (sku, style, product_name, garment_type, brand, colour, size, is_own, updated_by)
    values (r.sku, r.style, r.product_name, r.garment_type, r.brand, r.colour, r.size, p_new, flow.catalogue_actor())
    on conflict (sku) do update set
      style = case when r.x ? 'style' then r.style else flow.catalogue_items.style end,
      product_name = case when r.x ? 'product_name' then r.product_name else flow.catalogue_items.product_name end,
      garment_type = case when r.x ? 'garment_type' then r.garment_type else flow.catalogue_items.garment_type end,
      brand = case when r.x ? 'brand' then r.brand else flow.catalogue_items.brand end,
      colour = case when r.x ? 'colour' then r.colour else flow.catalogue_items.colour end,
      size = case when r.x ? 'size' then r.size else flow.catalogue_items.size end,
      updated_by = flow.catalogue_actor(), updated_at = now();
  end loop;
  return flow.catalogue_log(case when p_new then 'catalogue_added' else 'catalogue_details' end, v_skus, v_before, case when p_new then 'Added to the catalogue' else 'Details changed' end);
end $$;

-- Put the items back exactly as they were before one change. Refused when anything about them has changed since.
create or replace function public.catalogue_undo(p_change bigint) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare a flow.audit_log; v_skus text[]; v_err jsonb; v_now jsonb;
begin
  if not flow.has_role('admin', 'manager') then return jsonb_build_object('ok', false, 'error', 'Only a manager or admin can change the catalogue.'); end if;
  select * into a from flow.audit_log where id = p_change and entity = 'catalogue' and after ? 'skus' and after ? 'offers' and before ? 'offers';
  if a.id is null then return jsonb_build_object('ok', false, 'error', 'That change cannot be undone.'); end if;
  select array_agg(x) into v_skus from jsonb_array_elements_text(a.after->'skus') x;
  v_err := flow.catalogue_begin(v_skus); if v_err is not null then return v_err; end if;
  v_now := flow.catalogue_snapshot(v_skus);
  if flow.catalogue_snapshot_core(v_now) <> flow.catalogue_snapshot_core(a.after) then return jsonb_build_object('ok', false, 'error', 'These items have changed since, so this cannot be undone. Change them by hand instead.'); end if;
  update flow.supplier_offers set is_preferred = false where sku = any(v_skus) and is_preferred;
  delete from flow.supplier_offers o where o.sku = any(v_skus) and not exists (select 1 from jsonb_array_elements(a.before->'offers') b where b->>'sku' = o.sku and b->>'supplier_id' = o.supplier_id::text);
  insert into flow.supplier_offers (id, supplier_id, sku, supplier_sku, unit_cost, min_qty, stock_available, lead_time_days, updated_at, is_preferred, title)
    select b.id, b.supplier_id, b.sku, b.supplier_sku, b.unit_cost, b.min_qty, b.stock_available, b.lead_time_days, b.updated_at, b.is_preferred, b.title from jsonb_populate_recordset(null::flow.supplier_offers, a.before->'offers') b
    on conflict (supplier_id, sku) do update set supplier_sku = excluded.supplier_sku, unit_cost = excluded.unit_cost, min_qty = excluded.min_qty, stock_available = excluded.stock_available,
      lead_time_days = excluded.lead_time_days, updated_at = excluded.updated_at, is_preferred = excluded.is_preferred, title = excluded.title;
  delete from flow.catalogue_items where sku = any(v_skus);
  insert into flow.catalogue_items select * from jsonb_populate_recordset(null::flow.catalogue_items, a.before->'items');
  delete from flow.catalogue_rejections where sku = any(v_skus);
  insert into flow.catalogue_rejections select * from jsonb_populate_recordset(null::flow.catalogue_rejections, a.before->'rejections');
  return flow.catalogue_log('catalogue_undone', v_skus, v_now, 'Undone: ' || coalesce(a.after->>'note', 'a change'));
end $$;

-- The import, as before, except that it leaves out a supplier's item that somebody has unlinked or marked as not a match, and says how many.
create or replace function flow.catalogue_import(p_rows jsonb, p_actor text) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare r jsonb; i int := 0; v_sup uuid; v_cost numeric; v_code text; v_errs jsonb := '[]'::jsonb; v_n int := 0; v_pref int := 0; v_skip int := 0; s record;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then return jsonb_build_object('ok', false, 'error', 'There are no rows to import.'); end if;
  if jsonb_array_length(p_rows) > 20000 then return jsonb_build_object('ok', false, 'error', 'Import at most 20,000 rows at a time.'); end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1; v_code := btrim(coalesce(r->>'item_code', ''));
    select id into v_sup from flow.suppliers where is_active and (lower(name) = lower(btrim(coalesce(r->>'supplier', ''))) or lower(code) = lower(btrim(coalesce(r->>'supplier', '')))) limit 1;
    begin v_cost := nullif(btrim(coalesce(r->>'cost', '')), '')::numeric; exception when others then v_cost := -1; end;
    if v_sup is null then v_errs := v_errs || jsonb_build_array(format('Row %s: supplier "%s" is not one of our suppliers.', i, coalesce(r->>'supplier', '')));
    elsif v_code = '' then v_errs := v_errs || jsonb_build_array(format('Row %s: the item code is empty.', i));
    elsif v_cost is null or v_cost < 0 then v_errs := v_errs || jsonb_build_array(format('Row %s: the cost for %s is missing or not a number.', i, v_code));
    end if;
    exit when jsonb_array_length(v_errs) >= 25;
  end loop;
  if jsonb_array_length(v_errs) > 0 then return jsonb_build_object('ok', false, 'error', 'Nothing was imported. Fix these and try again.', 'problems', v_errs); end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    select id into v_sup from flow.suppliers where is_active and (lower(name) = lower(btrim(r->>'supplier')) or lower(code) = lower(btrim(r->>'supplier'))) limit 1;
    if exists (select 1 from flow.catalogue_rejections x where x.sku = btrim(r->>'item_code') and x.supplier_id = v_sup and x.code = coalesce(left(nullif(btrim(coalesce(r->>'supplier_sku', '')), ''), 60), btrim(r->>'item_code')))
      and not exists (select 1 from flow.supplier_offers o where o.sku = btrim(r->>'item_code') and o.supplier_id = v_sup) then v_skip := v_skip + 1; continue; end if;
    insert into flow.supplier_offers (supplier_id, sku, unit_cost, title, supplier_sku) values (v_sup, btrim(r->>'item_code'), (r->>'cost')::numeric, left(nullif(btrim(coalesce(r->>'title', '')), ''), 200), left(nullif(btrim(coalesce(r->>'supplier_sku', '')), ''), 60))
      on conflict (supplier_id, sku) do update set unit_cost = excluded.unit_cost, title = coalesce(excluded.title, flow.supplier_offers.title), supplier_sku = coalesce(excluded.supplier_sku, flow.supplier_offers.supplier_sku), updated_at = now();
    v_n := v_n + 1;
  end loop;
  for r in select * from jsonb_array_elements(p_rows) where lower(coalesce(value->>'preferred', '')) in ('yes', 'y', 'true', '1') loop
    select id into v_sup from flow.suppliers where is_active and (lower(name) = lower(btrim(r->>'supplier')) or lower(code) = lower(btrim(r->>'supplier'))) limit 1;
    continue when not exists (select 1 from flow.supplier_offers where sku = btrim(r->>'item_code') and supplier_id = v_sup);
    update flow.supplier_offers set is_preferred = false where sku = btrim(r->>'item_code') and is_preferred and supplier_id <> v_sup;
    update flow.supplier_offers set is_preferred = true where sku = btrim(r->>'item_code') and supplier_id = v_sup;
  end loop;
  for s in select distinct btrim(value->>'item_code') as sku from jsonb_array_elements(p_rows) loop
    if not exists (select 1 from flow.supplier_offers where sku = s.sku and is_preferred) then
      update flow.supplier_offers set is_preferred = true where id = (select id from flow.supplier_offers where sku = s.sku and unit_cost is not null order by unit_cost, updated_at limit 1);
      v_pref := v_pref + 1;
    end if;
  end loop;
  perform flow.wh_audit(p_actor, 'catalogue_import', 'catalogue', 'import', null, jsonb_build_object('rows', v_n, 'left_out', v_skip), null);
  return jsonb_build_object('ok', true, 'rows', v_n, 'preferred_set', v_pref, 'left_out', v_skip);
end $$;

do $g$ declare f text; begin
  revoke all on public.ui_catalogue_items, public.ui_catalogue_rejections, public.ui_catalogue_history from public, anon;
  grant select on public.ui_catalogue_items, public.ui_catalogue_rejections, public.ui_catalogue_history to authenticated;
  foreach f in array array['flow.catalogue_snapshot(text[])', 'flow.catalogue_snapshot_core(jsonb)', 'flow.catalogue_begin(text[])', 'flow.catalogue_log(text,text[],jsonb,text)', 'flow.catalogue_fill_usual(text[])'] loop
    execute 'revoke all on function ' || f || ' from public, anon, authenticated'; end loop;
  foreach f in array array['public.catalogue_link(jsonb,boolean)', 'public.catalogue_unlink(uuid,text[])', 'public.catalogue_make_usual(uuid,text[])', 'public.catalogue_reject(uuid,text,text)', 'public.catalogue_hide(text[],boolean)', 'public.catalogue_save_items(jsonb,boolean)', 'public.catalogue_undo(bigint)'] loop
    execute 'revoke all on function ' || f || ' from public, anon'; execute 'grant execute on function ' || f || ' to authenticated'; end loop;
end $g$;
