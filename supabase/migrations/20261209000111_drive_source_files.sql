-- 9 Dec 2026: keep the designers' original files (.emb, .pdf and any other format) from the Drive artwork folder.
-- Daniel's designers save edited files as "edit_order-<order>-<line>-<location>-<area>-<PROCESS>.<ext>" (.emb for embroidery, .pdf for print). The Drive sync used to
-- ignore them ("name not recognised"). They are now stored as SOURCE files: kept in the artwork bucket and listed on the order, but they never become the current artwork
-- version, so the DST (embroidery) and PDF/PNG (print) rule in flow.drive_rank is unchanged.
--   1. flow.drive_files.kind gains 'source'.
--   2. flow.drive_parse_name recognises the "edit_" names as kind 'source'.
--   3. flow.drive_plan / flow.drive_recheck treat 'source' like a design for waiting/ready (needs the order and line in Flow); sources get at most half of each run's slots,
--      so a big backlog of originals never holds up new designs.
--   4. flow.drive_import stores a source file (checks size, that the upload arrived and that the order line exists) and marks it imported.
--   5. public.ui_artwork_source_files lists them for the Artwork drawer. The files already seen as "ignored" are picked up by the next plan run (it re-reads every name).
alter table flow.drive_files drop constraint if exists drive_files_kind_check;
alter table flow.drive_files add constraint drive_files_kind_check check (kind in ('design', 'worksheet', 'source', 'other'));

do $$
declare v text; v_new text;
begin
  -- 2. names
  v := pg_get_functiondef('flow.drive_parse_name(text)'::regprocedure);
  v_new := replace(v, E'  m := regexp_match(coalesce(p_name, \'\'), \'^worksheet-',
    E'  m := regexp_match(coalesce(p_name, \'\'), \'^edit_order-([0-9]+)-([0-9]+)-(.+)-([^-]+)-([A-Za-z0-9]+)\\.([A-Za-z0-9]+)$\');\n  if m is not null then\n    return jsonb_build_object(\'kind\', \'source\', \'order\', m[1], \'line\', m[2], \'location\', nullif(btrim(replace(m[3], \'_\', \' \')), \'\'), \'area\', btrim(replace(m[4], \'_\', \' \')), \'process\', upper(m[5]), \'ext\', lower(m[6]));\n  end if;\n  m := regexp_match(coalesce(p_name, \'\'), \'^worksheet-');
  if v_new = v then raise exception 'patch anchor missing: drive_parse_name'; end if;
  execute v_new;

  -- 3a. plan
  v := pg_get_functiondef('flow.drive_plan(jsonb,integer)'::regprocedure);
  v_new := replace(v, E'    elsif pr->>\'kind\' = \'other\' then',
    E'    elsif pr->>\'kind\' = \'source\' then\n      if cur.drive_file_id is not null and cur.status = \'imported\' and cur.imported_md5 is not distinct from nullif(f->>\'md5\', \'\') then v_status := \'imported\'; v_reason := null;\n      elsif cur.drive_file_id is not null and cur.status = \'failed\' and cur.attempts >= 5 and cur.md5 is not distinct from nullif(f->>\'md5\', \'\') then v_status := \'failed\'; v_reason := cur.reason;\n      else\n        select id into v_ord from flow.orders where deco_order_id = pr->>\'order\' and is_active;\n        if v_ord is null then v_status := \'waiting\'; v_reason := \'Order \' || (pr->>\'order\') || \' is not in Flow yet\';\n        elsif not exists (select 1 from flow.order_lines where order_id = v_ord and deco_line_id = pr->>\'line\') then v_status := \'waiting\'; v_reason := \'Order line \' || (pr->>\'line\') || \' is not on the order in Flow yet\';\n        else v_status := \'ready\'; v_reason := null; end if;\n      end if;\n    elsif pr->>\'kind\' = \'other\' then');
  if v_new = v then raise exception 'patch anchor missing: drive_plan source'; end if;
  v := v_new;
  v_new := replace(v, E'if v_n < greatest(p_limit, 1) then',
    E'if v_n < greatest(p_limit, 1) - (pr->>\'kind\' = \'source\')::int * (greatest(p_limit, 1) / 2) then');
  if v_new = v then raise exception 'patch anchor missing: drive_plan limit'; end if;
  execute v_new;

  -- 3b. recheck
  v := pg_get_functiondef('flow.drive_recheck(text[],integer)'::regprocedure);
  v_new := replace(v, E'where kind = \'design\' and status in', E'where kind in (\'design\', \'source\') and status in');
  if v_new = v then raise exception 'patch anchor missing: drive_recheck'; end if;
  execute v_new;

  -- 4. import
  v := pg_get_functiondef('flow.drive_import(text,text,text)'::regprocedure);
  v_new := replace(v, E'd.kind not in (\'design\', \'worksheet\')', E'd.kind not in (\'design\', \'worksheet\', \'source\')');
  if v_new = v then raise exception 'patch anchor missing: drive_import kind'; end if;
  v := v_new;
  v_new := replace(v, E'  if d.kind = \'worksheet\' then\n',
    E'  if d.kind = \'source\' then\n    select id into v_ord from flow.orders where deco_order_id = d.deco_order_id and is_active;\n    if v_ord is null or not exists (select 1 from flow.order_lines where order_id = v_ord and deco_line_id = d.line_id) then\n      update flow.drive_files set status = \'waiting\', reason = \'The order or order line is not in Flow yet\' where drive_file_id = d.drive_file_id;\n      return jsonb_build_object(\'ok\', false, \'error\', \'order or order line not in Flow\');\n    end if;\n    update flow.drive_files set status = \'imported\', reason = null, imported_md5 = d.md5, imported_at = now(), storage_path = p_storage_path where drive_file_id = d.drive_file_id;\n    return jsonb_build_object(\'ok\', true, \'outcome\', \'source_stored\');\n  end if;\n  if d.kind = \'worksheet\' then\n');
  if v_new = v then raise exception 'patch anchor missing: drive_import source'; end if;
  execute v_new;
end $$;

-- 5. for the screen ---------------------------------------------------------------------------------------------------------------------
create or replace view public.ui_artwork_source_files with (security_invoker = true) as
select f.drive_file_id as id, o.id as order_id, f.line_id as deco_line_id, f.location, f.area, f.process_code as process, f.extension as file_format, f.name, f.size_bytes, f.storage_path, f.web_link, f.imported_at, f.modified_at
from flow.drive_files f join flow.orders o on o.deco_order_id = f.deco_order_id
where f.kind = 'source' and f.status = 'imported' and f.storage_path is not null;
grant select on public.ui_artwork_source_files to authenticated;
