-- 3 Dec 2026: the artwork view also carries each stored file's content hash, so the production worksheet can group designs that use the identical file (Daniel, 2 Dec:
-- "group things via logo so we will only show the logo once if its the same then list the items having that logo").
-- flow.artwork_files already holds content_hash (the hash of the stored file's bytes). Only the view changes: one column added at the end, nothing else.
-- NOT APPLIED to the live project yet (written and tested in supabase/pending; apply only when told).
create or replace view public.ui_artwork_files with (security_invoker = true) as
select a.id, a.order_id, o.order_ref, o.customer_name, o.due_date, a.deco_line_id, a.area, a.process, a.version, a.is_current, a.source, a.approval_status, a.storage_status, a.storage_path,
       a.file_format, a.stitch_count, a.width_mm, a.height_mm, a.placement, a.readable, (a.proof_url is not null) as has_deconetwork_proof, a.proof_url, a.note, a.created_by, a.created_at, a.stored_at,
       a.thumbnail_url, a.colour_changes, a.px_width, a.px_height, a.facts_status, a.content_hash
from flow.artwork_files a join flow.orders o on o.id = a.order_id;
grant select on public.ui_artwork_files to authenticated;
