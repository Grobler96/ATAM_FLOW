-- 1 Dec 2026: artwork facts from the files, and one file format per area (APPLIED to the live project 1 Dec 2026 as "flow_artwork_facts"; the n8n workflow "ATAM_FLOW · Artwork facts" was published the same day).
-- Daniel (30 Nov): for each order's artwork, Flow should know the image size, stitch count and colours, always use the DST file for embroidery, and for print files use the
-- PDF first and the PNG only if there is no PDF.
--   1. flow.artwork_files gains colour_changes, px_width, px_height and facts_status / facts_error / facts_at. stitch_count, width_mm and height_mm already existed but were empty.
--   2. flow.artwork_facts_todo(limit) lists the stored DST and PNG files that have not been read yet; flow.artwork_facts_set(id, facts) saves what an n8n job read from
--      the first bytes of each file (a DST header holds the stitch count, colour changes and extents; a PNG holds its pixel size and usually its print resolution).
--      A file that cannot be read is marked unreadable with the reason and is not tried again. Nothing is guessed. A DST does not name thread colours.
--   3. flow.drive_rank(process, extension): embroidery uses DST only; print uses PDF, then PNG, then JPG, then anything else. The Drive plan ignores embroidery files that
--      are not DST and print files for which a better format already exists for the same area, and the import refuses to replace a better format with a worse one.
--   4. public.ui_artwork_files also shows colour_changes, px_width, px_height and facts_status.
alter table flow.artwork_files
  add column if not exists colour_changes int,
  add column if not exists px_width int,
  add column if not exists px_height int,
  add column if not exists facts_status text check (facts_status in ('ok', 'unreadable')),
  add column if not exists facts_error text,
  add column if not exists facts_at timestamptz;

-- 3. one format per area ------------------------------------------------------------------------------------------------------------
create or replace function flow.drive_rank(p_process text, p_ext text) returns int language sql immutable as $$
  select case
    when lower(coalesce(p_process, '')) = 'embroidery' then case when lower(coalesce(p_ext, '')) = 'dst' then 1 else null end
    else case lower(coalesce(p_ext, '')) when 'pdf' then 1 when 'png' then 2 when 'jpg' then 3 when 'jpeg' then 3 else 4 end
  end $$;

do $$
declare v text; v_new text;
begin
  -- the Drive plan
  v := pg_get_functiondef('flow.drive_plan(jsonb,integer)'::regprocedure);
  v_new := replace(v, E'elsif pr->>''kind'' = ''other'' then v_status := ''ignored''; v_reason := ''The file name is not one Flow recognises'';',
    E'elsif pr->>''kind'' = ''other'' then v_status := ''ignored''; v_reason := ''The file name is not one Flow recognises'';\n    elsif flow.drive_rank(flow.drive_process(pr->>''process''), pr->>''ext'') is null then v_status := ''ignored''; v_reason := ''Embroidery uses the DST file only'';');
  if v_new = v then raise exception 'patch anchor missing: drive_plan other'; end if;
  v := v_new;
  v_new := replace(v, E'v_reason := cur.reason;\n    else\n      select id into v_ord',
    E'v_reason := cur.reason;\n    elsif exists (select 1 from flow.drive_files o where o.drive_file_id <> f->>''id'' and o.kind = ''design'' and o.deco_order_id = pr->>''order'' and o.line_id = pr->>''line''\n                    and lower(coalesce(o.area, '''')) = lower(coalesce(pr->>''area'', '''')) and o.status in (''ready'', ''waiting'', ''imported'')\n                    and flow.drive_rank(flow.drive_process(o.process_code), o.extension) < flow.drive_rank(flow.drive_process(pr->>''process''), pr->>''ext'')) then\n      v_status := ''ignored''; v_reason := ''A better file format is used for this area (PDF before PNG)'';\n    else\n      select id into v_ord');
  if v_new = v then raise exception 'patch anchor missing: drive_plan better'; end if;
  execute v_new;
  -- the Drive import
  v := pg_get_functiondef('flow.drive_import(text,text,text)'::regprocedure);
  v_new := replace(v, E'  if cur.id is not null and cur.source = ''google_drive'' and cur.content_hash is not distinct from d.md5 then',
    E'  if flow.drive_rank(v_proc, d.extension) is null then\n    update flow.drive_files set status = ''ignored'', reason = ''Embroidery uses the DST file only'', storage_path = p_storage_path where drive_file_id = d.drive_file_id;\n    return jsonb_build_object(''ok'', true, ''outcome'', ''wrong_format'');\n  end if;\n  if cur.id is not null and cur.source = ''google_drive'' and flow.drive_rank(coalesce(v_proc, cur.process), cur.file_format) < flow.drive_rank(v_proc, d.extension) then\n    update flow.drive_files set status = ''ignored'', reason = ''A better file format is already used for this area (PDF before PNG)'', storage_path = p_storage_path where drive_file_id = d.drive_file_id;\n    return jsonb_build_object(''ok'', true, ''outcome'', ''kept_better_format'');\n  end if;\n  if cur.id is not null and cur.source = ''google_drive'' and cur.content_hash is not distinct from d.md5 then');
  if v_new = v then raise exception 'patch anchor missing: drive_import'; end if;
  execute v_new;
end $$;

-- 2. reading the facts ----------------------------------------------------------------------------------------------------------------
create or replace function flow.artwork_facts_todo(p_limit int default 25) returns jsonb language sql stable security definer set search_path = flow, public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'storage_path', t.storage_path, 'file_format', lower(t.file_format)) order by t.created_at), '[]'::jsonb)
  from (select id, storage_path, file_format, created_at from flow.artwork_files
        where is_current and storage_status = 'stored' and storage_path is not null and facts_at is null and lower(coalesce(file_format, '')) in ('dst', 'png')
        order by created_at limit greatest(coalesce(p_limit, 25), 1)) t $$;

create or replace function flow.artwork_facts_set(p_id uuid, p_facts jsonb, p_actor text default 'artwork-facts') returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare a flow.artwork_files;
begin
  select * into a from flow.artwork_files where id = p_id for update;
  if a.id is null then return jsonb_build_object('ok', false, 'error', 'unknown artwork file'); end if;
  if p_facts is null or jsonb_typeof(p_facts) <> 'object' then return jsonb_build_object('ok', false, 'error', 'facts must be an object'); end if;
  if coalesce((p_facts->>'ok')::boolean, false) then
    update flow.artwork_files set
      stitch_count = coalesce(nullif(p_facts->>'stitch_count', '')::int, stitch_count),
      colour_changes = coalesce(nullif(p_facts->>'colour_changes', '')::int, colour_changes),
      width_mm = coalesce(nullif(p_facts->>'width_mm', '')::numeric, width_mm),
      height_mm = coalesce(nullif(p_facts->>'height_mm', '')::numeric, height_mm),
      px_width = coalesce(nullif(p_facts->>'px_width', '')::int, px_width),
      px_height = coalesce(nullif(p_facts->>'px_height', '')::int, px_height),
      facts_status = 'ok', facts_error = null, facts_at = now()
    where id = p_id;
  else
    update flow.artwork_files set facts_status = 'unreadable', facts_error = left(coalesce(nullif(p_facts->>'error', ''), 'The file could not be read.'), 300), facts_at = now() where id = p_id;
  end if;
  return jsonb_build_object('ok', true, 'id', p_id, 'status', case when coalesce((p_facts->>'ok')::boolean, false) then 'ok' else 'unreadable' end);
end $$;

create or replace function public.flow_artwork_facts_todo(p_limit int default 25) returns jsonb language sql security definer set search_path = flow, public as $$ select flow.artwork_facts_todo(p_limit) $$;
create or replace function public.flow_artwork_facts_set(p_id uuid, p_facts jsonb, p_actor text default 'artwork-facts') returns jsonb language sql security definer set search_path = flow, public as $$ select flow.artwork_facts_set(p_id, p_facts, p_actor) $$;

do $$
declare f text;
begin
  foreach f in array array['flow.artwork_facts_todo(int)', 'flow.artwork_facts_set(uuid,jsonb,text)', 'flow.drive_rank(text,text)', 'public.flow_artwork_facts_todo(int)', 'public.flow_artwork_facts_set(uuid,jsonb,text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f like 'public.%' then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;

-- 4. the staff view -----------------------------------------------------------------------------------------------------------------
create or replace view public.ui_artwork_files with (security_invoker = true) as
select a.id, a.order_id, o.order_ref, o.customer_name, o.due_date, a.deco_line_id, a.area, a.process, a.version, a.is_current, a.source, a.approval_status, a.storage_status, a.storage_path,
       a.file_format, a.stitch_count, a.width_mm, a.height_mm, a.placement, a.readable, (a.proof_url is not null) as has_deconetwork_proof, a.proof_url, a.note, a.created_by, a.created_at, a.stored_at,
       a.thumbnail_url, a.colour_changes, a.px_width, a.px_height, a.facts_status
from flow.artwork_files a join flow.orders o on o.id = a.order_id;
grant select on public.ui_artwork_files to authenticated;
