-- 2 Dec 2026: read thread colours, print colours and sizes from the DecoNetwork production worksheet (APPLIED to the live project 2 Dec 2026 as "flow_worksheet_facts").
-- Daniel (1 Dec): the thread colours live in the production sheet that DecoNetwork puts in each order's Drive folder (worksheet-<order>.pdf). The sheet is real text and lists,
-- per item and design: embroidery or printing, size, location, top/left position, and in "OTHER DETAILS" the thread colours ("[Madeira Classic 40]: (1110)") and stitch count,
-- or the mapped print colours (white, or hex codes).
--   1. The Drive plan used to ignore worksheets. It now fetches them like design files (stored in the private artwork bucket); the same 15-minute Drive job does it, unchanged.
--      The import stores a worksheet and marks it imported; it makes no artwork row.
--   2. flow.worksheet_designs holds what the sheet says per item and design. flow.worksheet_facts_todo lists stored sheets not read yet (or changed since); flow.worksheet_facts_set
--      replaces what is known for one sheet. A sheet that cannot be read, or is for another order, is marked unreadable with the reason and not tried again until the file changes.
--   3. public.ui_worksheet_designs lets staff read it.
alter table flow.drive_files
  add column if not exists parsed_md5 text,
  add column if not exists parse_status text check (parse_status in ('ok', 'unreadable')),
  add column if not exists parse_note text,
  add column if not exists parsed_at timestamptz;

create table if not exists flow.worksheet_designs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references flow.orders(id) on delete cascade,
  drive_file_id text not null references flow.drive_files(drive_file_id) on delete cascade,
  deco_line_id text,                 -- DecoNetwork's item number: the same number the artwork files hang off
  product_code text, product_name text,
  side text,                         -- "Front", "Back", ...
  process text not null,             -- embroidery, print, or the sheet's own word
  process_label text,
  location text,
  size_text text, width_mm numeric, height_mm numeric, top_mm numeric, left_mm numeric,
  stitch_count int,
  thread_colours jsonb not null default '[]'::jsonb,   -- [{brand, code}]
  image_colours jsonb not null default '[]'::jsonb,    -- ["White", "#F7942D", ...]
  created_at timestamptz not null default now());
create index if not exists worksheet_designs_order on flow.worksheet_designs (order_id);
create index if not exists worksheet_designs_file on flow.worksheet_designs (drive_file_id);
alter table flow.worksheet_designs enable row level security;
revoke all on flow.worksheet_designs from public, anon;
grant select on flow.worksheet_designs to authenticated;
create policy worksheet_designs_read on flow.worksheet_designs for select to authenticated using (flow.is_member());

-- 1. fetch worksheets instead of ignoring them ------------------------------------------------------------------------------------------
do $$
declare v text; v_new text;
begin
  v := pg_get_functiondef('flow.drive_plan(jsonb,integer)'::regprocedure);
  v_new := replace(v, E'if pr->>''kind'' = ''worksheet'' then v_status := ''ignored''; v_reason := ''Job worksheet: not imported'';',
    E'if pr->>''kind'' = ''worksheet'' and cur.drive_file_id is not null and cur.status = ''imported'' and cur.imported_md5 is not distinct from nullif(f->>''md5'', '''') then v_status := ''imported''; v_reason := null;\n    elsif pr->>''kind'' = ''worksheet'' then\n      if exists (select 1 from flow.orders where deco_order_id = pr->>''order'' and is_active) then v_status := ''ready''; v_reason := null; else v_status := ''waiting''; v_reason := ''Order '' || (pr->>''order'') || '' is not in Flow yet''; end if;');
  if v_new = v then raise exception 'patch anchor missing: drive_plan worksheet'; end if;
  v := v_new;
  v_new := replace(v, E'''/'' || cur.line_id || ''/''', E'''/'' || coalesce(cur.line_id, ''worksheet'') || ''/''');
  if v_new = v then raise exception 'patch anchor missing: drive_plan storage path'; end if;
  execute v_new;

  v := pg_get_functiondef('flow.drive_import(text,text,text)'::regprocedure);
  v_new := replace(v, E'if d.kind <> ''design'' then return jsonb_build_object(''ok'', false, ''error'', ''not a design file''); end if;',
                      E'if d.kind not in (''design'', ''worksheet'') then return jsonb_build_object(''ok'', false, ''error'', ''not a design or worksheet file''); end if;');
  if v_new = v then raise exception 'patch anchor missing: drive_import kind'; end if;
  v := v_new;
  v_new := replace(v, E'  select id into v_ord from flow.orders where deco_order_id = d.deco_order_id and is_active;\n',
    E'  if d.kind = ''worksheet'' then\n    select id into v_ord from flow.orders where deco_order_id = d.deco_order_id and is_active;\n    if v_ord is null then\n      update flow.drive_files set status = ''waiting'', reason = ''The order is not in Flow yet'' where drive_file_id = d.drive_file_id;\n      return jsonb_build_object(''ok'', false, ''error'', ''order not in Flow'');\n    end if;\n    update flow.drive_files set status = ''imported'', reason = null, imported_md5 = d.md5, imported_at = now(), storage_path = p_storage_path where drive_file_id = d.drive_file_id;\n    return jsonb_build_object(''ok'', true, ''outcome'', ''worksheet_stored'');\n  end if;\n  select id into v_ord from flow.orders where deco_order_id = d.deco_order_id and is_active;\n');
  if v_new = v then raise exception 'patch anchor missing: drive_import worksheet'; end if;
  execute v_new;
end $$;

-- 2. reading the sheets ---------------------------------------------------------------------------------------------------------------
create or replace function flow.worksheet_facts_todo(p_limit int default 10) returns jsonb language sql stable security definer set search_path = flow, public as $$
  select coalesce(jsonb_agg(jsonb_build_object('drive_file_id', t.drive_file_id, 'storage_path', t.storage_path, 'md5', t.imported_md5) order by t.imported_at), '[]'::jsonb)
  from (select drive_file_id, storage_path, imported_md5, imported_at from flow.drive_files
        where kind = 'worksheet' and status = 'imported' and storage_path is not null and parsed_md5 is distinct from imported_md5
        order by imported_at limit greatest(coalesce(p_limit, 10), 1)) t $$;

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
      insert into flow.worksheet_designs (order_id, drive_file_id, deco_line_id, product_code, product_name, side, process, process_label, location, size_text, width_mm, height_mm, top_mm, left_mm, stitch_count, thread_colours, image_colours)
      values (v_ord, d.drive_file_id, nullif(it->>'item_id', ''), nullif(it->>'product_code', ''), nullif(it->>'product_name', ''), nullif(dg->>'side', ''), coalesce(nullif(dg->>'process', ''), 'unknown'), nullif(dg->>'process_label', ''), nullif(dg->>'location', ''), nullif(dg->>'size_text', ''),
              nullif(dg->>'width_mm', '')::numeric, nullif(dg->>'height_mm', '')::numeric, nullif(dg->>'top_mm', '')::numeric, nullif(dg->>'left_mm', '')::numeric, nullif(dg->>'stitch_count', '')::int,
              case when jsonb_typeof(dg->'thread_colours') = 'array' then dg->'thread_colours' else '[]'::jsonb end, case when jsonb_typeof(dg->'image_colours') = 'array' then dg->'image_colours' else '[]'::jsonb end);
      v_n := v_n + 1;
    end loop;
  end loop;
  select string_agg(w, '; ') into v_note from jsonb_array_elements_text(coalesce(p_facts->'warnings', '[]'::jsonb)) w;
  update flow.drive_files set parsed_md5 = d.imported_md5, parse_status = 'ok', parse_note = left(v_note, 300), parsed_at = now() where drive_file_id = d.drive_file_id;
  return jsonb_build_object('ok', true, 'status', 'ok', 'designs', v_n);
end $$;

create or replace function public.flow_worksheet_facts_todo(p_limit int default 10) returns jsonb language sql security definer set search_path = flow, public as $$ select flow.worksheet_facts_todo(p_limit) $$;
create or replace function public.flow_worksheet_facts_set(p_drive_file_id text, p_md5 text, p_facts jsonb, p_actor text default 'worksheet-facts') returns jsonb language sql security definer set search_path = flow, public as $$ select flow.worksheet_facts_set(p_drive_file_id, p_md5, p_facts, p_actor) $$;

do $$
declare f text;
begin
  foreach f in array array['flow.worksheet_facts_todo(int)', 'flow.worksheet_facts_set(text,text,jsonb,text)', 'public.flow_worksheet_facts_todo(int)', 'public.flow_worksheet_facts_set(text,text,jsonb,text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f like 'public.%' then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;

-- 3. the staff view -------------------------------------------------------------------------------------------------------------------
create or replace view public.ui_worksheet_designs with (security_invoker = true) as
select w.id, w.order_id, o.order_ref, w.deco_line_id, w.product_code, w.product_name, w.side, w.process, w.process_label, w.location, w.size_text, w.width_mm, w.height_mm, w.top_mm, w.left_mm,
       w.stitch_count, w.thread_colours, w.image_colours
from flow.worksheet_designs w join flow.orders o on o.id = w.order_id;
revoke all on public.ui_worksheet_designs from public, anon;
grant select on public.ui_worksheet_designs to authenticated;
