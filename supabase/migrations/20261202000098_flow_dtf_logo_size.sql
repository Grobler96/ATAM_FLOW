-- 2 Dec 2026: the DTF order email to Super Print gets a "Logo size" column (APPLIED to the live project 2 Dec 2026 as "flow_dtf_logo_size"). Daniel: "can we add 1 extra column to the table that is logo size?"
-- The size is what DecoNetwork's production sheet says for that print (migration 96/97 matching), else the artwork file's own size when Flow holds one, else blank ("Not recorded").
-- A file that only has pixel dimensions gives no size: the print size is unknown there, and a wrong size on a printer's order costs more than a blank.
--   flow.dtf_size_text(sheet, file width mm, file height mm)  the text, e.g. "25.1 x 10.8 cm"
--   flow.dtf_plan                 each included placement and each design now carries "size"
--   flow.dtf_build_order          the email table: # | Picture | Design | Logo size | Quantity | File, and the plain-text line says "logo size ..."
create or replace function flow.dtf_size_text(p_sheet jsonb, p_w numeric, p_h numeric) returns text
language sql immutable as $$
  select case
    when coalesce((p_sheet->>'width_mm')::numeric, 0) > 0 and coalesce((p_sheet->>'height_mm')::numeric, 0) > 0
      then trim_scale(round((p_sheet->>'width_mm')::numeric / 10, 1))::text || ' x ' || trim_scale(round((p_sheet->>'height_mm')::numeric / 10, 1))::text || ' cm'
    when coalesce(p_w, 0) > 0 and coalesce(p_h, 0) > 0
      then trim_scale(round(p_w / 10, 1))::text || ' x ' || trim_scale(round(p_h / 10, 1))::text || ' cm'
  end $$;
revoke all on function flow.dtf_size_text(jsonb, numeric, numeric) from public, anon, authenticated;

do $$
declare v text; v_new text;
begin
  v := pg_get_functiondef('flow.dtf_plan(uuid[])'::regprocedure);
  v_new := replace(v, $q$a.content_hash, a.storage_status,$q$,
    $q$a.content_hash, a.storage_status,
           flow.dtf_size_text(flow.worksheet_match_json(o.order_ref, i.deco_line_id, regexp_replace(i.area, ' \(\d+\)$', ''), 'dtf'), a.width_mm, a.height_mm) as size_txt,$q$);
  if v_new = v then raise exception 'patch anchor missing: dtf_plan candidates'; end if;
  v := v_new;
  v_new := replace(v, $q$'file_format', file_format, 'design_key',$q$, $q$'file_format', file_format, 'size', size_txt, 'design_key',$q$);
  if v_new = v then raise exception 'patch anchor missing: dtf_plan placements'; end if;
  v := v_new;
  v_new := replace(v, $q$'file_format', min(x.file_format), 'qty'$q$, $q$'file_format', min(x.file_format), 'size', nullif(string_agg(distinct x.size_txt, ' / '), ''), 'qty'$q$);
  if v_new = v then raise exception 'patch anchor missing: dtf_plan designs'; end if;
  v := v_new;
  v_new := replace(v, $q$e->>'file_format' as file_format, (e->>'qty')::int$q$, $q$e->>'file_format' as file_format, e->>'size' as size_txt, (e->>'qty')::int$q$);
  if v_new = v then raise exception 'patch anchor missing: dtf_plan design rows'; end if;
  execute v_new;

  v := pg_get_functiondef('flow.dtf_build_order(uuid[],jsonb,text,text,text)'::regprocedure);
  v_new := replace(v, $q$' garment(s) - for '$q$, $q$' garment(s)' || coalesce(' - logo size ' || nullif(d->>'size', ''), '') || ' - for '$q$);
  if v_new = v then raise exception 'patch anchor missing: dtf_build_order text'; end if;
  v := v_new;
  v_new := replace(v, $q$flow.dtf_html_esc(coalesce(v_ordlist, '')) || '</small></td>'$q$,
    $q$flow.dtf_html_esc(coalesce(v_ordlist, '')) || '</small></td><td style="padding:6px;border:1px solid #ccc">' || flow.dtf_html_esc(coalesce(nullif(d->>'size', ''), 'Not recorded')) || '</td>'$q$);
  if v_new = v then raise exception 'patch anchor missing: dtf_build_order row'; end if;
  v := v_new;
  v_new := replace(v, $q$Design</th><th style="padding:6px;border:1px solid #ccc">Quantity</th>$q$, $q$Design</th><th style="padding:6px;border:1px solid #ccc">Logo size</th><th style="padding:6px;border:1px solid #ccc">Quantity</th>$q$);
  if v_new = v then raise exception 'patch anchor missing: dtf_build_order header'; end if;
  execute v_new;
end $$;
