-- The same design read twice from a sheet counts once when matching.
-- Decorator zip pack: give the portal job pack what it needs to put ONE file per design in a zip.
-- The worksheet match now also returns the designer's file name and the garment; each pack artwork entry now carries the file's content hash and its order line.
create or replace function flow.worksheet_match_json(p_order_ref text, p_line text, p_area text, p_process text)
returns jsonb language plpgsql stable security definer set search_path = flow, public as $f$
declare v_area text := trim(regexp_replace(lower(coalesce(p_area, '')), '[^a-z0-9]+', ' ', 'g')); v_id uuid; w flow.worksheet_designs;
begin
  with c as (
    select distinct on (trim(regexp_replace(lower(coalesce(d.location, '')), '[^a-z0-9]+', ' ', 'g')), d.file_name, d.width_mm, d.height_mm, d.stitch_count) d.id, trim(regexp_replace(lower(coalesce(d.location, '')), '[^a-z0-9]+', ' ', 'g')) as loc
    from flow.worksheet_designs d join flow.orders o on o.id = d.order_id
    where o.order_ref = p_order_ref and coalesce(d.deco_line_id, '') = coalesce(p_line, '') and (lower(d.process) = 'embroidery') = (lower(coalesce(p_process, '')) = 'embroidery')),
  e as (select id from c where loc = v_area),
  pt as (select id from c where loc <> '' and (position(' ' || loc || ' ' in ' ' || v_area || ' ') > 0 or position(' ' || v_area || ' ' in ' ' || loc || ' ') > 0))
  select case when (select count(*) from e) = 1 then (select id from e)
              when (select count(*) from pt) = 1 then (select id from pt)
              when (select count(*) from c) = 1 then (select id from c) end into v_id;
  if v_id is null then return null; end if;
  select * into w from flow.worksheet_designs where id = v_id;
  return jsonb_build_object('location', w.location, 'width_mm', w.width_mm, 'height_mm', w.height_mm, 'top_mm', w.top_mm, 'left_mm', w.left_mm, 'stitch_count', w.stitch_count,
                            'thread_colours', w.thread_colours, 'image_colours', w.image_colours, 'file_name', w.file_name, 'product_name', w.product_name);
end $f$;

create or replace function public.portal_job_pack(p_code text)
returns jsonb language plpgsql security definer set search_path = flow, public as $f$
declare pu flow.producer_users; m flow.tp_movements;
begin
  pu := flow.portal_ctx(); m := flow.portal_own(p_code, pu.producer_id);
  if m.portal_declined_at is not null then return jsonb_build_object('ok', true, 'packs', '[]'::jsonb); end if;
  return jsonb_build_object('ok', true, 'packs', coalesce((
    select jsonb_agg(jsonb_build_object(
      'pack_ref', p.pack_ref, 'version', p.version, 'order_ref', p.contents->>'order_ref', 'due_date', p.contents->>'due_date',
      'instructions', p.contents->>'special_instructions',
      'lines', coalesce((select jsonb_agg(jsonb_build_object('product', l->>'product', 'sku_base', l->>'sku_base', 'colour', l->>'colour', 'methods', l->'methods',
            'placement', l->>'placement', 'sizes', coalesce((select jsonb_agg(jsonb_build_object('size', z->>'size', 'qty', z->'qty')) from jsonb_array_elements(coalesce(l->'sizes', '[]'::jsonb)) z), '[]'::jsonb),
            'total_qty', l->'total_qty') order by l->>'product', l->>'colour')
          from jsonb_array_elements(coalesce(p.contents->'lines', '[]'::jsonb)) l), '[]'::jsonb),
      'artwork', coalesce((select jsonb_agg(jsonb_build_object(
            'area', a->>'area', 'process', a->>'process', 'version', a->'version', 'file_format', a->>'file_format', 'file', a->>'file',
            'file_name', case when a->>'file' is null then null else regexp_replace(a->>'file', '^.*/', '') end,
            'stitch_count', a->'stitch_count', 'width_mm', a->'width_mm', 'height_mm', a->'height_mm', 'placement', a->>'placement', 'approval', a->>'approval',
            'deco_line_id', a->>'deco_line_id',
            'content_hash', case when a->>'file' is null then null else (select af.content_hash from flow.artwork_files af where af.storage_path = a->>'file' limit 1) end,
            'sheet', flow.worksheet_match_json(p.contents->>'order_ref', a->>'deco_line_id', a->>'area', a->>'process')) order by a->>'area')
          from jsonb_array_elements(coalesce(p.contents->'artwork', '[]'::jsonb)) a), '[]'::jsonb))
      order by p.contents->>'order_ref')
    from flow.portal_packs(m) p), '[]'::jsonb));
end $f$;
