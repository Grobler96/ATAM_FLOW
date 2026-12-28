-- The full colour and size range of the styles we already sell.
-- Flow used to keep a supplier's price only for item codes it had already seen on an order or in stock, so a product showed the handful of sizes that had been ordered and a new size arrived with no supplier.
-- The rest of each style's range now lives in its own table. It is NOT part of supplier_offers, so nothing that buys, counts stock or adds up prices can see it. It is used in two places only:
--   * the Catalogue page shows it, paler, as "not ordered yet"
--   * when DecoNetwork sends an item with no supplier, and exactly one line of a supplier's range is that item, the supplier is linked (the same certainty a price file load already uses)
create table if not exists flow.supplier_range (
  supplier_id uuid not null references flow.suppliers(id) on delete cascade, code text not null,   -- the supplier's own code
  alt_code text, style text not null, colour text not null default '', size text not null default '', cost numeric not null check (cost > 0), title text,
  style_key text not null, colour_key text not null, size_key text not null, batch uuid not null, updated_at timestamptz not null default now(),
  primary key (supplier_id, code)
);
create index if not exists supplier_range_option on flow.supplier_range (style_key, colour_key, size_key);
create index if not exists supplier_range_code on flow.supplier_range (code);
create index if not exists supplier_range_alt on flow.supplier_range (alt_code) where alt_code is not null;
alter table flow.supplier_range enable row level security;
revoke all on flow.supplier_range from public, anon, authenticated;
grant select on flow.supplier_range to authenticated;
drop policy if exists supplier_range_read on flow.supplier_range;
create policy supplier_range_read on flow.supplier_range for select to authenticated using (flow.is_member());

-- One way of writing a style, a colour and a size, so "Gray / Gray" is "grey" and "2X Large" is "2xl". Kept the same as rangeColour and rangeSize in lib/supplierRange.ts.
create or replace function flow.range_text_key(p text) returns text language sql immutable set search_path = flow, public as $$ select regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]', '', 'g') $$;
create or replace function flow.range_colour_key(p text) returns text language sql immutable set search_path = flow, public as $$
  select coalesce(string_agg(k, '' order by n), '') from (
    select k, n, lag(k) over (order by n) as before from (select replace(flow.range_text_key(part), 'gray', 'grey') as k, n from unnest(string_to_array(coalesce(p, ''), '/')) with ordinality u(part, n)) a where k <> '') b
  where k is distinct from before $$;
create or replace function flow.range_size_key(p text) returns text language sql immutable set search_path = flow, public as $$
  select case
    when k in ('', 'os', 'one', 'onesize') then 'one' when k in ('xxs', '2xs') then '2xs' when k in ('xs', 'xsmall', 'extrasmall') then 'xs' when k in ('s', 'sm', 'sml', 'small') then 's'
    when k in ('m', 'md', 'med', 'medium') then 'm' when k in ('l', 'lr', 'lg', 'lge', 'large') then 'l' when k in ('xl', 'xlarge', 'extralarge') then 'xl' when k in ('xxl', 'xxlarge') then '2xl' when k = 'xxxl' then '3xl' when k = 'xxxxl' then '4xl'
    when k ~ '^[2-8]xl(arge)?$' then left(k, 3) else k end
  from (select regexp_replace(regexp_replace(regexp_replace(regexp_replace(lower(coalesce(p, '')), '(\.\d*?)0+$', '\1'), '\.$', ''), '[^a-z0-9.]', '', 'g'), '^reg(?=[a-z0-9])', '') as k) x $$;

-- Link items that have no supplier at all, where the match is certain: the item code is the supplier's code, or style, colour and size are all the same and only ONE line of that supplier fits.
-- Never changes an item that already has a supplier, and never brings back a match somebody said was wrong.
create or replace function flow.range_link(p_skus text[]) returns int language plpgsql security definer set search_path = flow, public as $$
declare v_skus text[]; v_before jsonb; v_hits jsonb;
begin
  if coalesce(cardinality(p_skus), 0) = 0 or not exists (select 1 from flow.supplier_range) then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('flow.catalogue_change'));
  with item as (
    select distinct on (btrim(l.sku)) btrim(l.sku) as sku, flow.range_text_key(coalesce(c.style, l.product_code)) as st, flow.range_colour_key(coalesce(c.colour, l.colour)) as co, flow.range_size_key(coalesce(c.size, l.size)) as si, nullif(btrim(coalesce(c.size, l.size)), '') is not null as sized
    from flow.order_lines l left join flow.catalogue_items c on c.sku = btrim(l.sku)
    where l.is_active and btrim(l.sku) = any(p_skus) and not coalesce(c.is_own, false) and not exists (select 1 from flow.supplier_offers o where o.sku = btrim(l.sku))
    order by btrim(l.sku), l.updated_at desc
  ), hit as (
    select r.supplier_id, i.sku, r.code, r.cost, r.title, true as by_code from item i join flow.supplier_range r on r.code = i.sku
    union select r.supplier_id, i.sku, r.code, r.cost, r.title, true from item i join flow.supplier_range r on r.alt_code = i.sku
    union select r.supplier_id, i.sku, r.code, r.cost, r.title, false from item i join flow.supplier_range r on r.style_key = i.st and r.colour_key = i.co and r.size_key = i.si where i.st <> '' and i.co <> '' and i.sized
  ), best as (
    select h.*, count(*) over (partition by h.supplier_id, h.sku) as n from hit h
    where h.by_code or not exists (select 1 from hit x where x.supplier_id = h.supplier_id and x.sku = h.sku and x.by_code)
  )
  select jsonb_agg(jsonb_build_object('supplier_id', b.supplier_id, 'sku', b.sku, 'code', b.code, 'cost', b.cost, 'title', b.title)), array_agg(distinct b.sku) into v_hits, v_skus from best b join flow.suppliers s on s.id = b.supplier_id and s.is_active
  where b.n = 1 and not exists (select 1 from flow.catalogue_rejections x where x.sku = b.sku and x.supplier_id = b.supplier_id and x.code in (b.code, b.sku));
  if v_skus is null then return 0; end if;
  v_before := flow.catalogue_snapshot(v_skus);
  insert into flow.supplier_offers (supplier_id, sku, supplier_sku, unit_cost, title) select supplier_id, sku, code, cost, title from jsonb_to_recordset(v_hits) as h(supplier_id uuid, sku text, code text, cost numeric, title text) on conflict (supplier_id, sku) do nothing;
  perform flow.catalogue_fill_usual(v_skus);
  insert into flow.audit_log (actor, action, entity, entity_id, before, after)   -- the same shape as catalogue_log, so the Catalogue page lists it and can undo it
  values ('Flow', 'catalogue_linked', 'catalogue', case when cardinality(v_skus) = 1 then v_skus[1] else v_skus[1] || ' +' || (cardinality(v_skus) - 1) end, v_before,
    flow.catalogue_snapshot(v_skus) || jsonb_build_object('skus', to_jsonb(v_skus), 'note', 'Linked from the supplier''s price file: same style, colour and size'));
  return cardinality(v_skus);
end $$;

-- New order lines. Whatever goes wrong here must never stop an order coming in.
create or replace function flow.range_link_new_lines() returns trigger language plpgsql security definer set search_path = flow, public as $$
begin
  begin
    perform flow.range_link((select array_agg(distinct btrim(n.sku)) from new_lines n where nullif(btrim(coalesce(n.sku, '')), '') is not null and not exists (select 1 from flow.supplier_offers o where o.sku = btrim(n.sku))));
  exception when others then raise warning 'range_link: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists order_lines_range_link on flow.order_lines;
create trigger order_lines_range_link after insert on flow.order_lines referencing new table as new_lines for each statement execute function flow.range_link_new_lines();

-- Save a supplier's range. A big file comes in several parts sharing one p_batch; the last part takes out lines that are no longer in the supplier's file, then links what is waiting.
create or replace function public.catalogue_range_import(p_supplier text, p_rows jsonb, p_batch uuid, p_last boolean default true) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_sup uuid; v_n int; v_gone int := 0; v_linked int := 0; v_total int;
begin
  if not flow.has_role('admin', 'manager') then return jsonb_build_object('ok', false, 'error', 'Only a manager or admin can change the product catalogue.'); end if;
  if p_batch is null or p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then return jsonb_build_object('ok', false, 'error', 'There is nothing to save.'); end if;
  if jsonb_array_length(p_rows) > 5000 then return jsonb_build_object('ok', false, 'error', 'Send at most 5,000 lines at a time.'); end if;
  select id into v_sup from flow.suppliers where is_active and (lower(name) = lower(btrim(coalesce(p_supplier, ''))) or lower(code) = lower(btrim(coalesce(p_supplier, '')))) limit 1;
  if v_sup is null then return jsonb_build_object('ok', false, 'error', 'That supplier was not found, or is switched off.'); end if;
  begin
    insert into flow.supplier_range (supplier_id, code, alt_code, style, colour, size, cost, title, style_key, colour_key, size_key, batch)
    select distinct on (c) v_sup, c, nullif(nullif(left(btrim(coalesce(x->>'alt', '')), 60), ''), c), st, left(btrim(coalesce(x->>'colour', '')), 80), left(btrim(coalesce(x->>'size', '')), 40), (x->>'cost')::numeric, left(nullif(btrim(coalesce(x->>'title', '')), ''), 200),
      flow.range_text_key(st), flow.range_colour_key(x->>'colour'), flow.range_size_key(x->>'size'), p_batch
    from (select x, left(btrim(coalesce(x->>'code', '')), 60) as c, left(btrim(coalesce(x->>'style', '')), 60) as st, n from jsonb_array_elements(p_rows) with ordinality e(x, n)) q
    where c <> '' and st <> '' order by c, n desc
    on conflict (supplier_id, code) do update set alt_code = excluded.alt_code, style = excluded.style, colour = excluded.colour, size = excluded.size, cost = excluded.cost, title = excluded.title,
      style_key = excluded.style_key, colour_key = excluded.colour_key, size_key = excluded.size_key, batch = excluded.batch, updated_at = now();
    get diagnostics v_n = row_count;
  exception when invalid_text_representation or check_violation or not_null_violation or numeric_value_out_of_range then return jsonb_build_object('ok', false, 'error', 'Every line needs a price above zero.'); end;
  if p_last then
    delete from flow.supplier_range where supplier_id = v_sup and batch <> p_batch; get diagnostics v_gone = row_count;
    v_linked := flow.range_link((select array_agg(distinct btrim(l.sku)) from flow.order_lines l where l.is_active and nullif(btrim(coalesce(l.sku, '')), '') is not null and not exists (select 1 from flow.supplier_offers o where o.sku = btrim(l.sku))));
    select count(*) into v_total from flow.supplier_range where supplier_id = v_sup;
    perform flow.wh_audit(flow.catalogue_actor(), 'catalogue_range', 'catalogue', 'range', null, jsonb_build_object('supplier', v_sup, 'options', v_total, 'removed', v_gone, 'linked', v_linked), null);
  end if;
  return jsonb_build_object('ok', true, 'rows', v_n, 'removed', v_gone, 'linked', v_linked);
end $$;

create or replace view public.ui_supplier_range with (security_invoker = true) as
select r.supplier_id, s.name as supplier, r.code, r.style, r.style_key, r.colour, r.size, r.cost, r.title, r.updated_at from flow.supplier_range r join flow.suppliers s on s.id = r.supplier_id where flow.is_member() and s.is_active;
-- One line per style, for the product cards and the search.
create or replace view public.ui_supplier_range_styles with (security_invoker = true) as
select r.style_key, count(distinct (r.colour_key, r.size_key))::int as options, array_agg(distinct r.colour) as colours, array_agg(distinct r.size) as sizes from flow.supplier_range r join flow.suppliers s on s.id = r.supplier_id where flow.is_member() and s.is_active group by r.style_key;

revoke all on public.ui_supplier_range, public.ui_supplier_range_styles from public, anon;
grant select on public.ui_supplier_range, public.ui_supplier_range_styles to authenticated;
revoke all on function flow.range_text_key(text), flow.range_colour_key(text), flow.range_size_key(text), flow.range_link(text[]), flow.range_link_new_lines(), public.catalogue_range_import(text, jsonb, uuid, boolean) from public, anon, authenticated;
grant execute on function public.catalogue_range_import(text, jsonb, uuid, boolean) to authenticated;
