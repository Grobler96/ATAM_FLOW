-- 28 Dec 2026: a Uneek garment arrives from DecoNetwork with DecoNetwork's own number, not Uneek's code, so Flow had no supplier or price for it (Dan's black UC101 polo should be 101BKSM).
-- Uneek's whole list is already held as prices, each line described as "UC101 - Black - Small - 220GSM Classic Poloshirt". This reads the style, colour and size out of those words,
-- so an item with no supplier can be linked the same careful way as the full range (migration 132). Nothing is ordered, and no price or existing link changes.

-- The lines of a supplier's own price list for some styles. "sure" is false where the words and the code disagree: Uneek's list has a few of those (612RD2XL, a red one, is described as Navy).
-- Those lines are still returned, because one that fits as well as another means a person has to choose.
create or replace function flow.price_list_lines(p_styles text[]) returns table (supplier_id uuid, code text, cost numeric, title text, style_key text, colour_key text, size_key text, sure boolean)
language sql stable security definer set search_path = flow, public as $$
  with line as (
    select o.supplier_id, o.sku as code, o.unit_cost, o.title, regexp_split_to_array(btrim(o.title), '\s*[-–]\s*') as p, regexp_match(upper(o.sku), '^(.*?)(ONE|2XS|XXS|XS|SML|SM|S|MED|MD|M|LGE|LR|LG|L|XXXL|XXL|XL|[2-8]XL|\d+[RLS]?)$') as c
    from flow.supplier_offers o join flow.suppliers s on s.id = o.supplier_id and s.is_active
    where o.sku = o.supplier_sku and o.unit_cost > 0 and flow.range_text_key(split_part(regexp_replace(o.title, '–', '-', 'g'), '-', 1)) = any (p_styles)
      and not exists (select 1 from flow.supplier_range r where r.supplier_id = o.supplier_id)   -- a supplier with a full range is matched from that
      and not exists (select 1 from flow.catalogue_items h where h.sku = o.sku and h.is_hidden)
  ), read as (
    select l.*, flow.range_text_key(p[1]) as st, flow.range_colour_key(p[2]) as co, case when c[2] = 'ONE' then 'one' else flow.range_size_key(p[3]) end as si from line l where cardinality(p) >= 3 or c[2] = 'ONE'
  ), told as (
    select r.*, count(*) over (partition by r.supplier_id, r.st, c[1]) as same_code, count(*) over (partition by r.supplier_id, r.st, c[1], r.co) as same_colour from read r
  )
  select t.supplier_id, t.code, t.unit_cost, t.title, t.st, t.co, t.si,
    coalesce(position(ltrim(regexp_replace(p[1], '\D', '', 'g'), '0') in c[1]) > 0   -- the style's number is in the code
      and same_colour * 2 > same_code                                                 -- the other sizes with this colour code are described as this colour
      and case when c[2] = 'ONE' then true when c[2] ~ '^\d+[RLS]?$' then (regexp_match(c[2], '^\d+'))[1] = (regexp_match(p[3], '^\d+'))[1] else flow.range_size_key(case c[2] when 'LR' then 'L' else c[2] end) = t.si end, false)
  from told t $$;
revoke all on function flow.price_list_lines(text[]) from public, anon, authenticated;

-- As migration 132, and now also from a supplier's own price list. Still only an item with no supplier at all, only when one line fits, and never a match somebody took off.
create or replace function flow.range_link(p_skus text[]) returns int language plpgsql security definer set search_path = flow, public as $$
declare v_skus text[]; v_before jsonb; v_hits jsonb;
begin
  if coalesce(cardinality(p_skus), 0) = 0 then return 0; end if;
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
    union select r.supplier_id, i.sku, r.code, r.cost, r.title, false from (select array_agg(distinct st) filter (where st <> '') as styles from item) w cross join lateral flow.price_list_lines(w.styles) r join item i on r.style_key = i.st and r.colour_key = i.co and r.size_key = i.si where i.co <> '' and i.sized
  ), best as (
    select h.*, count(*) over (partition by h.supplier_id, h.sku) as n from hit h
    where h.by_code or not exists (select 1 from hit x where x.supplier_id = h.supplier_id and x.sku = h.sku and x.by_code)
  )
  select jsonb_agg(jsonb_build_object('supplier_id', b.supplier_id, 'sku', b.sku, 'code', b.code, 'cost', b.cost, 'title', b.title)), array_agg(distinct b.sku) into v_hits, v_skus from best b join flow.suppliers s on s.id = b.supplier_id and s.is_active
  where b.n = 1 and not exists (select 1 from flow.price_list_lines(array(select distinct st from item where st <> '')) q where q.supplier_id = b.supplier_id and q.code = b.code and not q.sure) and not exists (select 1 from flow.catalogue_rejections x where x.sku = b.sku and x.supplier_id = b.supplier_id and x.code in (b.code, b.sku));
  if v_skus is null then return 0; end if;
  v_before := flow.catalogue_snapshot(v_skus);
  insert into flow.supplier_offers (supplier_id, sku, supplier_sku, unit_cost, title) select supplier_id, sku, code, cost, title from jsonb_to_recordset(v_hits) as h(supplier_id uuid, sku text, code text, cost numeric, title text) on conflict (supplier_id, sku) do nothing;
  perform flow.catalogue_fill_usual(v_skus);
  insert into flow.audit_log (actor, action, entity, entity_id, before, after)   -- the same shape as catalogue_log, so the Catalogue page lists it and can undo it
  values ('Flow', 'catalogue_linked', 'catalogue', case when cardinality(v_skus) = 1 then v_skus[1] else v_skus[1] || ' +' || (cardinality(v_skus) - 1) end, v_before,
    flow.catalogue_snapshot(v_skus) || jsonb_build_object('skus', to_jsonb(v_skus), 'note', 'Linked from the supplier''s price file: same style, colour and size'));
  return cardinality(v_skus);
end $$;
revoke all on function flow.range_link(text[]) from public, anon, authenticated;

-- The items already waiting. Each one is in the Catalogue page's Changes and can be undone.
do $$ begin
  perform flow.range_link((select array_agg(distinct btrim(l.sku)) from flow.order_lines l where l.is_active and nullif(btrim(coalesce(l.sku, '')), '') is not null and not exists (select 1 from flow.supplier_offers o where o.sku = btrim(l.sku))));
end $$;
