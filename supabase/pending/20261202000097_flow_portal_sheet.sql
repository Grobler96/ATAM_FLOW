-- 2 Dec 2026: the decorator's job pack also shows what DecoNetwork's production sheet says about each design (NOT APPLIED yet).
-- The thread colours, print colours, size on the garment and position that Flow reads from the production sheet (migration 96) are what a decorator needs to make the job, so the
-- portal's job pack now carries them, per design, next to the file to download.
--   flow.worksheet_match_json(order_ref, item, area, process) finds the sheet's design for one artwork area, with the same rules the dashboard uses: same order and item, embroidery
--   with embroidery and print with print, then the location that equals the area, then the one location that fits inside the area name or the other way round, then the only design
--   there is. If it cannot tell, it returns null rather than guess. public.portal_job_pack adds that as "sheet" on each artwork entry (read when the pack is shown, so it is always the
--   latest reading of the sheet). Only the specification is passed on: no file names, costs or internal ids.
create or replace function flow.worksheet_match_json(p_order_ref text, p_line text, p_area text, p_process text) returns jsonb
language plpgsql stable security definer set search_path = flow, public as $$
declare v_area text := trim(regexp_replace(lower(coalesce(p_area, '')), '[^a-z0-9]+', ' ', 'g')); v_id uuid; w flow.worksheet_designs;
begin
  with c as (
    select d.id, trim(regexp_replace(lower(coalesce(d.location, '')), '[^a-z0-9]+', ' ', 'g')) as loc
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
                            'thread_colours', w.thread_colours, 'image_colours', w.image_colours);
end $$;
revoke all on function flow.worksheet_match_json(text, text, text, text) from public, anon, authenticated;

do $$
declare v text; v_new text;
begin
  v := pg_get_functiondef('public.portal_job_pack(text)'::regprocedure);
  v_new := replace(v, E'''placement'', a->>''placement'', ''approval'', a->>''approval'') order by a->>''area'')',
                      E'''placement'', a->>''placement'', ''approval'', a->>''approval'',\n            ''sheet'', flow.worksheet_match_json(p.contents->>''order_ref'', a->>''deco_line_id'', a->>''area'', a->>''process'')) order by a->>''area'')');
  if v_new = v then raise exception 'patch anchor missing: portal_job_pack artwork'; end if;
  execute v_new;
end $$;
