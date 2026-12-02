-- Matching a production-sheet design to an artwork area (supabase/pending/20261202000097): same rules as the dashboard.
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, deco_status, stock_secured, total_units) values ('900301', '#900301', 'Match Co', now() + interval '9 days', 'ready_for_production', 1, true, 5);
select id as o1 from flow.orders where deco_order_id = '900301' \gset
insert into flow.drive_files (drive_file_id, name, kind, deco_order_id, status, imported_md5, storage_path, parsed_md5, parse_status) values ('ms-1', 'worksheet-900301.pdf', 'worksheet', '900301', 'imported', 'm', 'drive/900301/worksheet/ms-1.pdf', 'm', 'ok');
insert into flow.worksheet_designs (order_id, drive_file_id, deco_line_id, process, location, stitch_count) values
 (:'o1', 'ms-1', 'L1', 'embroidery', 'Left Chest', 1111), (:'o1', 'ms-1', 'L1', 'embroidery', 'Right Sleeve (Long)', 2222),
 (:'o1', 'ms-1', 'L1', 'print', 'Back', null), (:'o1', 'ms-1', 'L2', 'embroidery', 'Hem', 3333), (:'o1', 'ms-1', 'L2', 'embroidery', 'Neck', 4444);
select pg_temp.assert(flow.worksheet_match_json('#900301', 'L1', 'Left chest', 'embroidery')->>'stitch_count' = '1111', 'the location that equals the area, ignoring case');
select pg_temp.assert(flow.worksheet_match_json('#900301', 'L1', 'Right Sleeve', 'embroidery')->>'stitch_count' = '2222', 'an area name that sits inside the location');
select pg_temp.assert(flow.worksheet_match_json('#900301', 'L1', 'Collar: Back', 'dtf')->>'location' = 'Back', 'a print area whose name holds the location');
select pg_temp.assert(flow.worksheet_match_json('#900301', 'L1', 'Back', 'embroidery') is null or flow.worksheet_match_json('#900301', 'L1', 'Back', 'embroidery')->>'location' <> 'Back', 'embroidery is never matched to a print design');
select pg_temp.assert(flow.worksheet_match_json('#900301', 'L2', 'Somewhere', 'embroidery') is null, 'two designs and no fitting location: left unmatched, not guessed');
select pg_temp.assert(flow.worksheet_match_json('#900301', 'L1', 'Whatever', 'dtf')->>'location' = 'Back', 'the only print design on the item is taken');
select pg_temp.assert(flow.worksheet_match_json('#900301', 'L9', 'Left Chest', 'embroidery') is null and flow.worksheet_match_json('#NOPE', 'L1', 'Left Chest', 'embroidery') is null, 'another item or order matches nothing');
select pg_temp.assert(not has_function_privilege('authenticated', 'flow.worksheet_match_json(text,text,text,text)', 'execute'), 'only the portal function can run it');
delete from flow.drive_files where deco_order_id = '900301';
delete from flow.orders where deco_order_id = '900301';
select 'portal_sheet_test OK' as result;
