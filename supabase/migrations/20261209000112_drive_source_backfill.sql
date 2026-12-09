-- 9 Dec 2026 (follow-up to migration 111): the original files that are no longer in the Drive list were never picked up.
-- The Drive job only lists recent files, so the ~630 older "edit_order-…" rows already in flow.drive_files stayed "ignored" (kind 'other') because nothing re-read their names.
--   1. flow.drive_parse_name also reads names whose area contains dashes, e.g. edit_order-636999-3756340091-Front-Right_Leg_-Long--EMB.emb (Drive turns "Right Leg (Long)" into
--      "Right_Leg_-Long-"). Only the "edit_" names get this lenient reading: the location is the first part, the area is what is between it and the process.
--   2. The existing "edit_" rows are re-read and queued ("waiting"); the recheck then fetches those whose order and line exist and sets aside those whose order has shipped.
--   3. The recheck fetches waiting designs before waiting originals, so a backlog of originals never delays a new design.
do $$
declare v text; v_new text;
begin
  v := pg_get_functiondef('flow.drive_parse_name(text)'::regprocedure);
  v_new := replace(v, E'  m := regexp_match(coalesce(p_name, \'\'), \'^worksheet-',
    E'  m := regexp_match(coalesce(p_name, \'\'), \'^edit_order-([0-9]+)-([0-9]+)-([^-]+)-(.+)-([A-Za-z0-9]+)\\.([A-Za-z0-9]+)$\');\n  if m is not null then\n    return jsonb_build_object(\'kind\', \'source\', \'order\', m[1], \'line\', m[2], \'location\', nullif(btrim(replace(m[3], \'_\', \' \')), \'\'), \'area\', nullif(btrim(replace(btrim(m[4], \'-_ \'), \'_\', \' \')), \'\'), \'process\', upper(m[5]), \'ext\', lower(m[6]));\n  end if;\n  m := regexp_match(coalesce(p_name, \'\'), \'^worksheet-');
  if v_new = v then raise exception 'patch anchor missing: drive_parse_name lenient'; end if;
  execute v_new;

  v := pg_get_functiondef('flow.drive_recheck(text[],integer)'::regprocedure);
  v_new := replace(v, E'order by first_seen limit 500', E'order by (kind = \'source\'), first_seen limit 500');
  if v_new = v then raise exception 'patch anchor missing: drive_recheck order'; end if;
  execute v_new;
end $$;

update flow.drive_files f
   set kind = p.j->>'kind', deco_order_id = p.j->>'order', line_id = p.j->>'line', location = p.j->>'location', area = p.j->>'area', process_code = p.j->>'process', extension = p.j->>'ext',
       status = 'waiting', reason = null, attempts = 0
  from (select drive_file_id, flow.drive_parse_name(name) as j from flow.drive_files where name like 'edit\_order-%' and kind = 'other') p
 where f.drive_file_id = p.drive_file_id and p.j->>'kind' = 'source';
