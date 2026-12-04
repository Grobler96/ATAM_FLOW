-- Keep the file name DecoNetwork's production sheet gives each design (the name the team saved the artwork under), so the worksheet can show it.
-- Adds flow.worksheet_designs.file_name, fills it in flow.worksheet_facts_set, and shows it in public.ui_worksheet_designs.
alter table flow.worksheet_designs add column if not exists file_name text;

create or replace function flow.worksheet_facts_set(p_drive_file_id text, p_md5 text, p_facts jsonb, p_actor text default 'worksheet-facts') returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare d flow.drive_files; v_ord uuid; it jsonb; dg jsonb; v_n int := 0; v_note text;
begin
  select * into d from flow.drive_files where drive_file_id = p_drive_file_id and kind = 'worksheet' for update;
  if d.drive_file_id is null then return jsonb_build_object('ok', false, 'error', 'unknown worksheet'); end if;
  if p_md5 is distinct from d.imported_md5 then return jsonb_build_object('ok', false, 'error', 'the file changed while it was being read; it will be read again'); end if;
  if p_facts is null or jsonb_typeof(p_facts) <> 'object' then return jsonb_build_object('ok', false, 'error', 'facts must be an object'); end if;
  select id into v_ord from flow.orders where deco_order_id = d.deco_order_id;
  if v_ord is null then return jsonb_build_object('ok', false, 'error', 'order not in Flow'); end if;
  delete from flow.worksheet_designs where drive_file_id = d.drive_file_id;
  if not coalesce((p_facts->>'ok')::boolean, false) then
    update flow.drive_files set parsed_md5 = d.imported_md5, parse_status = 'unreadable', parse_note = left(coalesce(nullif(p_facts->>'error', ''), 'The sheet could not be read.'), 300), parsed_at = now() where drive_file_id = d.drive_file_id;
    return jsonb_build_object('ok', true, 'status', 'unreadable');
  end if;
  if nullif(p_facts->>'order', '') is not null and p_facts->>'order' <> d.deco_order_id then
    update flow.drive_files set parsed_md5 = d.imported_md5, parse_status = 'unreadable', parse_note = 'The sheet is for order ' || (p_facts->>'order') || ', not order ' || d.deco_order_id || '.', parsed_at = now() where drive_file_id = d.drive_file_id;
    return jsonb_build_object('ok', true, 'status', 'unreadable');
  end if;
  for it in select * from jsonb_array_elements(coalesce(p_facts->'items', '[]'::jsonb)) loop
    for dg in select * from jsonb_array_elements(coalesce(it->'designs', '[]'::jsonb)) loop
      insert into flow.worksheet_designs (order_id, drive_file_id, deco_line_id, product_code, product_name, side, process, process_label, location, size_text, width_mm, height_mm, top_mm, left_mm, stitch_count, file_name, thread_colours, image_colours)
      values (v_ord, d.drive_file_id, nullif(it->>'item_id', ''), nullif(it->>'product_code', ''), nullif(it->>'product_name', ''), nullif(dg->>'side', ''), coalesce(nullif(dg->>'process', ''), 'unknown'), nullif(dg->>'process_label', ''), nullif(dg->>'location', ''), nullif(dg->>'size_text', ''),
              nullif(dg->>'width_mm', '')::numeric, nullif(dg->>'height_mm', '')::numeric, nullif(dg->>'top_mm', '')::numeric, nullif(dg->>'left_mm', '')::numeric, nullif(dg->>'stitch_count', '')::int, left(nullif(btrim(dg->>'file_name'), ''), 200),
              case when jsonb_typeof(dg->'thread_colours') = 'array' then dg->'thread_colours' else '[]'::jsonb end, case when jsonb_typeof(dg->'image_colours') = 'array' then dg->'image_colours' else '[]'::jsonb end);
      v_n := v_n + 1;
    end loop;
  end loop;
  select string_agg(w, '; ') into v_note from jsonb_array_elements_text(coalesce(p_facts->'warnings', '[]'::jsonb)) w;
  update flow.drive_files set parsed_md5 = d.imported_md5, parse_status = 'ok', parse_note = left(v_note, 300), parsed_at = now() where drive_file_id = d.drive_file_id;
  return jsonb_build_object('ok', true, 'status', 'ok', 'designs', v_n);
end $$;


-- a view can only gain columns at the end, so it is dropped and rebuilt
drop view if exists public.ui_worksheet_designs;
create or replace view public.ui_worksheet_designs with (security_invoker = true) as
select w.id, w.order_id, o.order_ref, w.deco_line_id, w.product_code, w.product_name, w.side, w.process, w.process_label, w.location, w.size_text, w.width_mm, w.height_mm, w.top_mm, w.left_mm,
       w.stitch_count, w.file_name, w.thread_colours, w.image_colours
from flow.worksheet_designs w join flow.orders o on o.id = w.order_id;
revoke all on public.ui_worksheet_designs from public, anon;
grant select on public.ui_worksheet_designs to authenticated;
