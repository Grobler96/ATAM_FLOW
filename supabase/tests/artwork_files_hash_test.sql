-- The artwork view carries the stored file's content hash (supabase/pending/20261203000104).
\set ON_ERROR_STOP on
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as
$$ begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;
insert into flow.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000b1', 'manager') on conflict do nothing;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
insert into flow.orders (deco_order_id, order_ref, customer_name, due_date, order_status, stock_secured, deco_status, total_units) values ('AH1', '#AH1', 'A', now() + interval '9 days', 'awaiting_stock', false, 1, 5);
select id as o1 from flow.orders where deco_order_id = 'AH1' \gset
insert into flow.artwork_files (order_id, deco_line_id, area, process, file_format, signature, source, storage_status, storage_path, approval_status, version, content_hash)
values (:'o1', '111', 'Left chest', 'embroidery', 'dst', 'sig-ah1', 'google_drive', 'stored', 'x/order-1-111-Front-Left_Chest-EMB.dst', 'approved', 1, 'hash-ah1');
select pg_temp.assert((select content_hash from public.ui_artwork_files where order_id = :'o1') = 'hash-ah1', 'the view shows the stored file hash');
select pg_temp.assert(not has_table_privilege('anon', 'public.ui_artwork_files', 'select'), 'anon cannot read the artwork view');
\echo artwork_files_hash_test: OK
