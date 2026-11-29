-- 29 Nov 2026: a clean slate for orders (APPLIED to the live project 29 Nov 2026 as "flow_clean_slate"; the run was done the same day, batch 0cd9ed7c-1892-48e4-9866-42d49267bd60).
-- Daniel asked to clear all current order data from Flow and start pulling in new orders only. Decided with Oliver: a true clean slate (live orders too),
-- starting from 30 Nov 2026, and nothing is lost: everything removed is first copied into a private archive schema (flow_archive), tagged with the run.
-- Why not just hide: the order sync switches an order back on whenever it sees it again, and 11 of the screens' lists do not look at "active" at all.
--   1. flow.intake_cutoff / flow.set_intake_start(): the date the order sync starts from. flow.sync_orders only pulls orders ordered on or after it
--      (no row = no limit, which is how it behaves today). Orders already in Flow are not touched by the sync filter.
--   2. flow.clean_slate(cutoff, actor, 'CLEAN SLATE', dry_run): archives then removes every order ordered before the cutoff and everything that hangs off it (found
--      by following the table links, so nothing is left pointing at a missing order): lines, allocations, artwork files and proofs, DTF prints, routes, job steps,
--      labels, parcels, QC, rework, changes, tags, pen cases and so on. Also the exceptions and notifications about those orders, the Drive file list, and DTF orders
--      left with no prints. It keeps stock, suppliers, prices, catalogue, purchase orders and their lines (only the "which order is this for" links go), users,
--      settings, emails sent, the audit trail, and the embroidery design register (designs just lose their link to the removed artwork file).
--      dry_run (the default) does all of it and then rolls back, reporting what it would have done in the error text.
-- To bring data back: the rows are in flow_archive.<table> with an archive_batch column; they would be put back parent-first by hand (no automatic restore).
create schema if not exists flow_archive;
revoke all on schema flow_archive from public, anon, authenticated;

create table if not exists flow.intake_cutoff (
  id boolean primary key default true check (id),
  start_at timestamptz not null,
  set_by text, set_at timestamptz not null default now());
alter table flow.intake_cutoff enable row level security;
revoke all on flow.intake_cutoff from public, anon, authenticated;

create table if not exists flow.clean_slates (
  id uuid primary key, cutoff timestamptz not null, run_by text not null, run_at timestamptz not null default now(), counts jsonb not null);
alter table flow.clean_slates enable row level security;
revoke all on flow.clean_slates from public, anon, authenticated;

create or replace function flow.set_intake_start(p_start timestamptz, p_actor text) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
begin
  if p_start is null then
    delete from flow.intake_cutoff;
  else
    insert into flow.intake_cutoff (id, start_at, set_by) values (true, p_start, p_actor)
    on conflict (id) do update set start_at = excluded.start_at, set_by = excluded.set_by, set_at = now();
  end if;
  insert into flow.audit_log (actor, action, entity, entity_id, after) values (p_actor, 'intake_start_set', 'intake_cutoff', 'orders', jsonb_build_object('start_at', p_start));
  return jsonb_build_object('ok', true, 'start_at', p_start);
end $$;

-- the order sync only pulls orders ordered on or after the start date
do $$
declare v text; v_new text;
begin
  v := pg_get_functiondef('flow.sync_orders(text)'::regprocedure);
  v_new := replace(v, E'from flow.v_src_orders s where s.is_active\n      on conflict (deco_order_id)',
    E'from flow.v_src_orders s where s.is_active\n        and s.date_ordered >= coalesce((select ic.start_at from flow.intake_cutoff ic limit 1), ''-infinity''::timestamptz)\n      on conflict (deco_order_id)');
  if v_new = v then raise exception 'patch anchor missing: sync_orders order select'; end if;
  execute v_new;
end $$;

-- Archive, then remove, the rows of p_table that match p_where, after doing the same for every table that points at them.
create or replace function flow._archive_tree(p_table regclass, p_where text, p_batch uuid, p_path regclass[], p_counts jsonb) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare k record; v_cols text; v_n bigint; v_name text := (select relname from pg_class where oid = p_table); v_child_where text; t record;
begin
  for k in
    select c.conrelid, c.conrelid::regclass as child, c.confdeltype, a.attname as child_col, r.attname as ref_col, array_length(c.conkey, 1) as ncols, a.attnotnull
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    join pg_attribute r on r.attrelid = c.confrelid and r.attnum = c.confkey[1]
    where c.contype = 'f' and c.confrelid = p_table and c.conrelid <> p_table and c.confdeltype <> 'n' and not (c.conrelid = any (p_path))
  loop
    if k.ncols <> 1 then raise exception 'clean slate: % has a multi-column link to %', k.child, p_table; end if;
    v_child_where := format('%I in (select %I from %s where %s)', k.child_col, k.ref_col, p_table, p_where);
    if k.conrelid = 'flow.emb_designs'::regclass then
      -- the embroidery design register is kept: it only lets go of the removed artwork file
      if k.attnotnull then raise exception 'clean slate: % cannot let go of %', k.child, p_table; end if;
      execute format('update %s set %I = null where %s', k.child, k.child_col, v_child_where);
    else
      p_counts := flow._archive_tree(k.conrelid::regclass, v_child_where, p_batch, p_path || p_table, p_counts);
    end if;
  end loop;
  execute format('create table if not exists flow_archive.%I (like flow.%I)', v_name, v_name);
  execute format('alter table flow_archive.%I add column if not exists archive_batch uuid, add column if not exists archived_at timestamptz default now()', v_name);
  execute format('alter table flow_archive.%I enable row level security', v_name);
  execute format('revoke all on flow_archive.%I from public, anon, authenticated', v_name);
  select string_agg(quote_ident(attname), ', ' order by attnum) into v_cols from pg_attribute where attrelid = p_table and attnum > 0 and not attisdropped and attgenerated = '';
  execute format('insert into flow_archive.%I (%s, archive_batch) select %s, %L from %s where %s', v_name, v_cols, v_cols, p_batch, p_table, p_where);
  get diagnostics v_n = row_count;
  -- the append-only ledgers (exception actions, custody events) refuse deletes by design: for this one run, with the rows already copied to the archive, the guard is lifted and put back
  for t in select tgname from pg_trigger where tgrelid = p_table and not tgisinternal and tgname like '%immutable%' loop
    execute format('alter table %s disable trigger %I', p_table, t.tgname);
  end loop;
  execute format('delete from %s where %s', p_table, p_where);
  for t in select tgname from pg_trigger where tgrelid = p_table and not tgisinternal and tgname like '%immutable%' loop
    execute format('alter table %s enable trigger %I', p_table, t.tgname);
  end loop;
  return jsonb_set(p_counts, array[v_name], to_jsonb(coalesce((p_counts ->> v_name)::bigint, 0) + v_n));
end $$;

create or replace function flow.clean_slate(p_cutoff timestamptz, p_actor text, p_confirm text, p_dry_run boolean default true) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare v_batch uuid := gen_random_uuid(); v_counts jsonb := '{}'::jsonb; v_orders text; v_exc text;
begin
  if p_confirm is distinct from 'CLEAN SLATE' then return jsonb_build_object('ok', false, 'error', 'Type CLEAN SLATE to confirm.'); end if;
  if p_cutoff is null or p_cutoff > now() + interval '2 days' then return jsonb_build_object('ok', false, 'error', 'The start date must be today or tomorrow at the latest.'); end if;
  if coalesce(btrim(p_actor), '') = '' then return jsonb_build_object('ok', false, 'error', 'Say who is doing this.'); end if;
  perform pg_advisory_xact_lock(hashtext('flow.sync_orders'));   -- never run alongside the order sync
  v_orders := format('coalesce(order_date, ''-infinity''::timestamptz) < %L::timestamptz', p_cutoff);
  -- decide which exceptions go BEFORE anything is removed (their links are what identify them, and the links are removed first)
  v_exc := format('source_type = ''order_change'' or id in (select exception_id from flow.exception_links where link_type = ''order'' and ref_id in (select id from flow.orders where %s))', v_orders);
  drop table if exists cs_exc_ids; drop table if exists cs_batch_ids;
  execute format('create temp table cs_exc_ids on commit drop as select id from flow.exceptions where %s', v_exc);
  -- about the orders being removed: notifications and exceptions first (they point at the orders), then Drive files, then the orders and all that hangs off them
  v_counts := flow._archive_tree('flow.notifications'::regclass, format('entity_id in (select id from flow.orders where %s) or entity_id in (select id from cs_exc_ids)', v_orders), v_batch, '{}', v_counts);
  v_counts := flow._archive_tree('flow.exceptions'::regclass, 'id in (select id from cs_exc_ids)', v_batch, '{}', v_counts);
  v_counts := flow._archive_tree('flow.drive_files'::regclass, 'true', v_batch, '{}', v_counts);
  v_counts := flow._archive_tree('flow.orders'::regclass, v_orders, v_batch, '{}', v_counts);
  execute 'create temp table cs_batch_ids on commit drop as select b.id from flow.dtf_batches b where not exists (select 1 from flow.dtf_items i where i.batch_id = b.id)';
  v_counts := flow._archive_tree('flow.dtf_batches'::regclass, 'id in (select id from cs_batch_ids)', v_batch, '{}', v_counts);
  if p_dry_run then
    raise exception 'DRY RUN (nothing was changed): would archive and remove %', v_counts::text;
  end if;
  insert into flow.clean_slates (id, cutoff, run_by, counts) values (v_batch, p_cutoff, p_actor, v_counts);
  insert into flow.audit_log (actor, action, entity, entity_id, after, reason) values (p_actor, 'clean_slate', 'orders', v_batch::text, jsonb_build_object('cutoff', p_cutoff, 'counts', v_counts), 'All orders before the start date archived and removed (Daniel''s request).');
  return jsonb_build_object('ok', true, 'batch', v_batch, 'cutoff', p_cutoff, 'counts', v_counts);
end $$;

revoke all on function flow.set_intake_start(timestamptz, text), flow._archive_tree(regclass, text, uuid, regclass[], jsonb), flow.clean_slate(timestamptz, text, text, boolean) from public, anon, authenticated;
