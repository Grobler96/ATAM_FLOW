-- The clean-slate archive tables (flow_archive.*) were copied from the live tables on 29 Nov 2026. Columns added to the live tables since then
-- (artwork facts, worksheet reading, DTF delivery, PO waiver and so on) were missing, which made a clean-slate run fail before it changed anything.
-- This adds any missing column to each archive table, with the same type, so a run can archive every column. Archive data is not touched.
do $s$
declare r record;
begin
  if to_regnamespace('flow_archive') is null then return; end if;
  for r in
    select c.table_name t, c.column_name col, format_type(a.atttypid, a.atttypmod) typ
    from information_schema.columns c
    join pg_attribute a on a.attrelid = format('flow.%I', c.table_name)::regclass and a.attname = c.column_name
    where c.table_schema = 'flow'
      and exists (select 1 from information_schema.tables x where x.table_schema = 'flow_archive' and x.table_name = c.table_name and x.table_type = 'BASE TABLE')
      and not exists (select 1 from information_schema.columns y where y.table_schema = 'flow_archive' and y.table_name = c.table_name and y.column_name = c.column_name)
  loop
    execute format('alter table flow_archive.%I add column %I %s', r.t, r.col, r.typ);
  end loop;
end $s$;
