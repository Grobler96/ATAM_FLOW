-- 13 Dec 2026 (Daniel): the customer's own files in the DecoNetwork Drive folders (img_<name>.EMB / .pdf) should be named after the designer's
-- file for the placement they belong to, so the files for one placement sit together.
--
-- flow.drive_rename_plan(files) works out the new names. It changes nothing: the n8n workflow does the renaming in Google Drive.
--   Input:  [{"id": "<drive file id>", "name": "img_atam_80mm.EMB", "line": "<name of the item folder it sits in>"}, ...]
--   A file is matched to a placement by the file name the DecoNetwork production sheet lists for that item (flow.worksheet_designs.file_name,
--   compared ignoring case, spaces, punctuation and repeated underscores), then to the designer's file (edit_order-...) for the same placement.
--   New name = the designer's file name without its extension + "_customer" + the customer file's own extension, for example
--   img_atam_80mm.EMB -> edit_order-637085-3776153571-Front-Right_Chest-EMB_customer.EMB
--   The "_customer" marker stops Flow reading the renamed file as the designer's own file (it does not match the edit_order pattern).
--   A file is skipped, with the reason, when the sheet does not list it for that item, when it is listed for more than one placement,
--   or when the designer's file for the placement is not there yet.

create or replace function flow.drive_norm(p text) returns text language sql immutable as $$ select lower(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')) $$;

create or replace function flow.drive_rename_plan(p_files jsonb) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare f jsonb; v_name text; v_line text; v_ext text; v_match jsonb; v_n int; v_src text; v_new text;
        v_ren jsonb := '[]'::jsonb; v_skip jsonb := '[]'::jsonb;
begin
  if p_files is null or jsonb_typeof(p_files) <> 'array' then return jsonb_build_object('ok', false, 'error', 'files must be a list'); end if;
  for f in select * from jsonb_array_elements(p_files) loop
    v_name := f->>'name'; v_line := nullif(btrim(f->>'line'), '');
    if coalesce(f->>'id', '') = '' or v_name is null then continue; end if;
    if v_name !~* '^img_' then continue; end if;   -- only the customer's own files
    if v_line is null or v_line !~ '^[0-9]+$' then
      v_skip := v_skip || jsonb_build_array(jsonb_build_object('id', f->>'id', 'name', v_name, 'why', 'The file is not in an item folder'));
      continue;
    end if;
    v_ext := coalesce((regexp_match(v_name, '\.([A-Za-z0-9]+)$'))[1], '');
    -- the placements the sheet lists this file for, on this item
    select count(*), (array_agg(jsonb_build_object('side', side, 'location', location)))[1] into v_n, v_match from (
      select distinct side, location from flow.worksheet_designs
       where deco_line_id = v_line and file_name is not null
         and flow.drive_norm(file_name) = flow.drive_norm(regexp_replace(v_name, '^img_', '', 'i'))) d;
    if v_n = 0 then
      v_skip := v_skip || jsonb_build_array(jsonb_build_object('id', f->>'id', 'name', v_name, 'why', 'The production sheet does not list this file for item ' || v_line));
      continue;
    elsif v_n > 1 then
      v_skip := v_skip || jsonb_build_array(jsonb_build_object('id', f->>'id', 'name', v_name, 'why', 'The sheet lists this file for more than one placement on item ' || v_line));
      continue;
    end if;
    -- the designer's file for that placement
    select name into v_src from flow.drive_files
     where kind = 'source' and line_id = v_line and name ~ '^edit_order-'
       and flow.drive_norm(coalesce(location, '') || coalesce(area, '')) = flow.drive_norm(coalesce(v_match->>'side', '') || coalesce(v_match->>'location', ''))
     order by name limit 1;
    if v_src is null then
      v_skip := v_skip || jsonb_build_array(jsonb_build_object('id', f->>'id', 'name', v_name, 'why', 'The designer''s file for that placement is not there yet'));
      continue;
    end if;
    v_new := regexp_replace(v_src, '\.[^.]+$', '') || '_customer' || case when v_ext = '' then '' else '.' || v_ext end;
    v_ren := v_ren || jsonb_build_array(jsonb_build_object('id', f->>'id', 'old_name', v_name, 'new_name', v_new, 'line', v_line));
  end loop;
  return jsonb_build_object('ok', true, 'renames', v_ren, 'skipped', v_skip);
end $$;
revoke all on function flow.drive_rename_plan(jsonb) from public, anon, authenticated;
grant execute on function flow.drive_rename_plan(jsonb) to service_role;

create or replace function public.flow_drive_rename_plan(p_files jsonb) returns jsonb language sql security definer set search_path = flow, public as $$ select flow.drive_rename_plan(p_files) $$;
revoke all on function public.flow_drive_rename_plan(jsonb) from public, anon, authenticated;
grant execute on function public.flow_drive_rename_plan(jsonb) to service_role;
