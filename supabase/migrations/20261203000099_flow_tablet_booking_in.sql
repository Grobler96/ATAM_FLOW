-- 3 Dec 2026: booking DTF prints in by quantity, a "Flag shortage" email, and a reason on each goods-in problem (APPLIED to the live project 3 Dec 2026 as "flow_tablet_booking_in"; the DTF actions workflow was published the same day).
-- Daniel (booking in DTF prints): "allow to edit the qty received, if our printer sends in short then we can record this and request more transfers (ideally by a button that says
-- Flag shortage), same layout as the normal email but it says: We have received x order but were short the below transfers please send asap, then the normal table."
-- Daniel (goods in): "box at the end of each line to report an issue: dropdown, picking error, reason, so we can type in the box. We will then use this for our automated email."
--
--   1. flow.dtf_items.qty_received: how many prints of a placement have arrived so far (a print is "done" once all of them have). Placements already done count as fully received.
--      flow.dtf_batches.links: the 14-day file links made when the order was built (so a shortage email can carry the same pictures and download links while they last).
--   2. flow.dtf_receive_qty(batch, lines [{item_id, qty}], actor, note, flag_shortage): books in what arrived. Quantities are added to what has already arrived and cannot go over what was
--      ordered. When flag_shortage is true it also queues an email to the printer, in the same layout as the order email (Picture, Design, Logo size, Quantity, File), listing only what is still
--      missing. The email is queued for a person to approve in Purchasing, Emails; nothing is sent from here. The old flow.dtf_receive (tick the prints that arrived) is unchanged.
--   3. public.ui_dtf_items gains qty_received; public.flow_dtf_receive_qty is the service-role wrapper the n8n workflow calls.
--   4. flow.dtf_build_order keeps the links it was given.
--   5. flow.supplier_discrepancies.issue_note holds what the warehouse typed against the line (type and reason); flow.book_in_goods stores it from the receipt line's "issue" field and
--      flow.compose_supplier_discrepancy_comms prints it in the supplier email ("Reported by our warehouse: ...").
alter table flow.dtf_items add column if not exists qty_received integer not null default 0;
alter table flow.dtf_items drop constraint if exists dtf_items_qty_received_chk;
alter table flow.dtf_items add constraint dtf_items_qty_received_chk check (qty_received >= 0);
update flow.dtf_items set qty_received = qty where status = 'done' and qty_received = 0;
alter table flow.dtf_batches add column if not exists links jsonb not null default '{}'::jsonb;
alter table flow.supplier_discrepancies add column if not exists issue_note text;

create or replace view public.ui_dtf_items with (security_invoker = true) as
  select i.id, i.order_id, o.order_ref, o.customer_name, o.due_date, flow.order_scope(o) as scope, i.deco_line_id, ln.product_name, i.area, i.qty, i.status,
         a.id as artwork_id, a.thumbnail_url, a.file_format, a.storage_status, a.approval_status, a.content_hash, i.updated_at, i.batch_id, b.batch_ref, b.status as batch_status, i.status_by, i.status_at,
         i.qty_received
  from flow.dtf_items i join flow.orders o on o.id = i.order_id
  left join flow.dtf_batches b on b.id = i.batch_id
  left join lateral (select l.product_name from flow.order_lines l where l.order_id = i.order_id and l.deco_line_id = i.deco_line_id order by l.id limit 1) ln on true
  left join lateral (select x.id, x.thumbnail_url, x.file_format, x.storage_status, x.approval_status, x.content_hash from flow.artwork_files x
                     where x.order_id = i.order_id and coalesce(x.deco_line_id, '') = i.deco_line_id and x.area = regexp_replace(i.area, ' \(\d+\)$', '')
                       and lower(coalesce(x.process, '')) = 'dtf' and x.is_current order by x.version desc limit 1) a on true
  where i.is_current and o.is_active;
grant select on public.ui_dtf_items to authenticated;

-- 2. receiving by quantity, and flagging a shortage
create or replace function flow.dtf_receive_qty(p_batch uuid, p_lines jsonb, p_actor text, p_note text default null, p_flag_shortage boolean default false) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare
  b flow.dtf_batches; v_sup flow.suppliers; e jsonb; it flow.dtf_items; v_q int; v_in int := 0; v_left int; v_short_prints int; v_comm uuid; v_ref text;
  d record; n int := 0; v_text text := ''; v_rows text := ''; v_subj text; v_html text; v_link text; v_pic text; v_ordlist text; v_valid boolean;
begin
  select * into b from flow.dtf_batches where id = p_batch for update;
  if b.id is null then return jsonb_build_object('ok', false, 'error', 'That DTF order was not found.'); end if;
  if b.status <> 'ordered' then return jsonb_build_object('ok', false, 'error', case b.status when 'draft' then 'This DTF order has not been sent yet, so there is nothing to receive.' when 'received' then 'This DTF order has already been received.' else 'This DTF order was cancelled.' end); end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then return jsonb_build_object('ok', false, 'error', 'Say how many prints arrived.'); end if;
  if jsonb_array_length(p_lines) > 500 then return jsonb_build_object('ok', false, 'error', 'Too many lines at once.'); end if;
  for e in select * from jsonb_array_elements(p_lines) loop
    begin
      select * into it from flow.dtf_items where id = (e->>'item_id')::uuid and batch_id = p_batch for update;
    exception when others then it := null; end;
    if it.id is null then return jsonb_build_object('ok', false, 'error', 'One of the prints is not on this DTF order.'); end if;
    if coalesce(e->>'qty', '') !~ '^\d{1,6}$' then return jsonb_build_object('ok', false, 'error', 'Prints received must be a whole number, 0 or more.'); end if;
    v_q := (e->>'qty')::int;
    if v_q > it.qty - it.qty_received then return jsonb_build_object('ok', false, 'error', format('%s more prints were entered than are still to come (%s of %s have already arrived).', v_q - (it.qty - it.qty_received), it.qty_received, it.qty)); end if;
    if v_q > 0 then
      update flow.dtf_items set qty_received = qty_received + v_q, status = case when qty_received + v_q >= qty then 'done' else 'in_progress' end, status_by = p_actor, status_at = now(), updated_at = now() where id = it.id;
      v_in := v_in + v_q;
    end if;
  end loop;
  if v_in = 0 and not coalesce(p_flag_shortage, false) then return jsonb_build_object('ok', false, 'error', 'Enter how many prints arrived, or flag the shortage.'); end if;
  select count(*), coalesce(sum(qty - qty_received), 0) into v_left, v_short_prints from flow.dtf_items where batch_id = p_batch and status <> 'done';
  if v_left = 0 then update flow.dtf_batches set status = 'received', received_at = now() where id = p_batch; end if;
  if coalesce(p_flag_shortage, false) and v_left = 0 then return jsonb_build_object('ok', false, 'error', 'Nothing is short on this DTF order: every print has arrived.'); end if;

  if coalesce(p_flag_shortage, false) then
    select * into v_sup from flow.suppliers where id = b.supplier_id;
    v_valid := coalesce(b.created_at, now()) > now() - interval '13 days' and b.links <> '{}'::jsonb;   -- the file links last 14 days
    for d in
      select coalesce('h:' || a.content_hash, 'p:' || a.storage_path, 'i:' || i.id::text) as k, min(a.storage_path) as path, min(a.thumbnail_url) as thumb, min(a.file_format) as fmt,
             sum(i.qty - i.qty_received)::int as short_qty, string_agg(distinct o.order_ref, ', ' order by o.order_ref) as orders,
             nullif(string_agg(distinct flow.dtf_size_text(flow.worksheet_match_json(o.order_ref, i.deco_line_id, regexp_replace(i.area, ' \(\d+\)$', ''), 'dtf'), a.width_mm, a.height_mm), ' / '), '') as size_txt
      from flow.dtf_items i join flow.orders o on o.id = i.order_id
      left join lateral (select x.* from flow.artwork_files x where x.order_id = i.order_id and coalesce(x.deco_line_id, '') = i.deco_line_id and x.area = regexp_replace(i.area, ' \(\d+\)$', '')
                         and lower(coalesce(x.process, '')) = 'dtf' and x.is_current order by x.version desc limit 1) a on true
      where i.batch_id = p_batch and i.status <> 'done'
      group by 1 order by 5 desc, 2
    loop
      n := n + 1; v_link := case when v_valid then nullif(b.links ->> d.path, '') end; v_ordlist := d.orders;
      v_pic := coalesce(nullif(d.thumb, ''), case when lower(coalesce(d.fmt, '')) in ('png', 'jpg', 'jpeg', 'gif', 'webp') then v_link end);
      v_text := v_text || n || '. ' || coalesce(regexp_replace(d.path, '^.*/', ''), 'Design') || ' - ' || d.short_qty || ' print(s) short' || coalesce(' - logo size ' || d.size_txt, '') || ' - for ' || coalesce(v_ordlist, '') || coalesce(E'\n   Download: ' || v_link, '') || E'\n';
      v_rows := v_rows || '<tr><td style="padding:6px;border:1px solid #ccc;text-align:center">' || n || '</td><td style="padding:6px;border:1px solid #ccc">'
        || case when coalesce(v_pic, '') <> '' then '<img src="' || flow.dtf_html_esc(v_pic) || '" alt="" height="64" style="max-width:96px">' else '' end
        || '</td><td style="padding:6px;border:1px solid #ccc">' || flow.dtf_html_esc(coalesce(regexp_replace(d.path, '^.*/', ''), 'Design')) || '<br><small>' || flow.dtf_html_esc(coalesce(v_ordlist, '')) || '</small></td>'
        || '<td style="padding:6px;border:1px solid #ccc">' || flow.dtf_html_esc(coalesce(d.size_txt, 'Not recorded')) || '</td>'
        || '<td style="padding:6px;border:1px solid #ccc;text-align:right"><b>' || d.short_qty || '</b></td><td style="padding:6px;border:1px solid #ccc">'
        || case when v_link is not null then '<a href="' || flow.dtf_html_esc(v_link) || '">Download the file</a>' else 'Same file as the original order' end || '</td></tr>';
    end loop;
    v_subj := 'Short delivery on DTF order ' || b.batch_ref || ' (' || v_short_prints || ' print' || case when v_short_prints = 1 then '' else 's' end || ' still to come)';
    v_text := 'Hi Supa print,' || E'\n\n' || 'We have received DTF order ' || b.batch_ref || ' but were short the transfers below. Please send them asap.' || E'\n\n' || v_text
      || E'\nTotal still to come: ' || v_short_prints || E' prints.\n\nIf there are any problems, please don''t hesitate to contact us by replying to this email or by calling us on 0330 159 6344.\n\nThank you\nAtam Support Team\n';
    v_html := '<p>Hi Supa print,</p><p>We have received DTF order <b>' || flow.dtf_html_esc(b.batch_ref) || '</b> but were short the transfers below. <b>Please send them asap.</b></p>'
      || '<table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px"><thead><tr><th style="padding:6px;border:1px solid #ccc">#</th><th style="padding:6px;border:1px solid #ccc">Picture</th><th style="padding:6px;border:1px solid #ccc">Design</th><th style="padding:6px;border:1px solid #ccc">Logo size</th><th style="padding:6px;border:1px solid #ccc">Quantity short</th><th style="padding:6px;border:1px solid #ccc">File</th></tr></thead><tbody>'
      || v_rows || '</tbody></table><p><b>Total still to come: ' || v_short_prints || ' prints.</b></p><p>If there are any problems, please don''t hesitate to contact us by replying to this email or by calling us on 0330 159 6344.</p><p>Thank you<br>Atam Support Team</p>';
    v_comm := flow.queue_comm('other', case when coalesce(btrim(v_sup.email), '') = '' then '{}'::text[] else array[v_sup.email] end, v_subj, v_text, v_html, 'dtf_batch', b.id, v_sup.id, null, p_actor);
  end if;
  insert into flow.audit_log (actor, action, entity, entity_id, after, reason) values (p_actor, 'dtf_received', 'dtf_batches', p_batch::text,
    jsonb_build_object('received', v_in, 'left', v_left, 'prints_still_to_come', v_short_prints, 'shortage_flagged', coalesce(p_flag_shortage, false), 'comm_id', v_comm), nullif(btrim(coalesce(p_note, '')), ''));
  return jsonb_build_object('ok', true, 'batch_ref', b.batch_ref, 'received', v_in, 'left', v_left, 'prints_still_to_come', v_short_prints, 'complete', v_left = 0, 'shortage_flagged', coalesce(p_flag_shortage, false),
    'comm_id', v_comm, 'comm_ref', (select comm_ref from flow.communications where id = v_comm), 'no_recipient', v_comm is not null and coalesce(btrim(v_sup.email), '') = '');
end $$;
create or replace function public.flow_dtf_receive_qty(p_batch uuid, p_lines jsonb, p_actor text, p_note text default null, p_flag_shortage boolean default false) returns jsonb
language sql security definer set search_path = flow, public as $$ select flow.dtf_receive_qty(p_batch, p_lines, p_actor, p_note, p_flag_shortage) $$;
revoke all on function flow.dtf_receive_qty(uuid, jsonb, text, text, boolean), public.flow_dtf_receive_qty(uuid, jsonb, text, text, boolean) from public, anon, authenticated;
grant execute on function public.flow_dtf_receive_qty(uuid, jsonb, text, text, boolean) to service_role;

do $$
declare v text; v_new text;
begin
  -- the old "tick what arrived" path counts those prints as fully received
  v := pg_get_functiondef('flow.dtf_receive(uuid,uuid[],text,text)'::regprocedure);
  v_new := replace(v, $q$set status = 'done', updated_at = now() where batch_id = p_batch$q$, $q$set status = 'done', qty_received = qty, updated_at = now() where batch_id = p_batch$q$);
  if v_new = v then raise exception 'patch anchor missing: dtf_receive'; end if;
  execute v_new;
  -- 4. keep the links the order was built with
  v := pg_get_functiondef('flow.dtf_build_order(uuid[],jsonb,text,text,text)'::regprocedure);
  v_new := replace(v, 'created_by, delivery) values (', 'created_by, delivery, links) values (');
  if v_new = v then raise exception 'patch anchor missing: dtf_build_order insert columns'; end if;
  v := v_new;
  v_new := replace(v, $q$coalesce(nullif(p_delivery, ''), 'standard')) returning id into v_id;$q$, $q$coalesce(nullif(p_delivery, ''), 'standard'), coalesce(p_links, '{}'::jsonb)) returning id into v_id;$q$);
  if v_new = v then raise exception 'patch anchor missing: dtf_build_order insert values'; end if;
  execute v_new;

  -- 5. the warehouse's reason goes onto the discrepancy and into the supplier email
  v := pg_get_functiondef('flow.book_in_goods(uuid,jsonb,text)'::regprocedure);
  v_new := replace(v, 'requested_action, required_by, affected_orders, evidence, opened_by)', 'requested_action, required_by, affected_orders, evidence, opened_by, issue_note)');
  if v_new = v then raise exception 'patch anchor missing: book_in_goods columns'; end if;
  v := v_new;
  v_new := replace(v, 'flow.disc_required_by(v_aff), v_aff, v_ev, p_actor)', $q$flow.disc_required_by(v_aff), v_aff, v_ev, p_actor, nullif(left(btrim(coalesce(e->>'issue', '')), 500), ''))$q$);
  if v_new = v then raise exception 'patch anchor missing: book_in_goods values'; end if;
  execute v_new;

  v := pg_get_functiondef('flow.compose_supplier_discrepancy_comms(uuid[])'::regprocedure);
  v_new := replace(v, 'v_qty_total := v_qty_total + d.qty;', $q$v_qty_total := v_qty_total + d.qty;
      if coalesce(d.issue_note, '') <> '' then
        v_blocks := v_blocks || E'Reported by our warehouse: ' || d.issue_note || E'\n\n';
        v_hblocks := v_hblocks || '<p><b>Reported by our warehouse:</b> ' || flow.html_escape(d.issue_note) || '</p>';
      end if;$q$);
  if v_new = v then raise exception 'patch anchor missing: compose_supplier_discrepancy_comms'; end if;
  execute v_new;
end $$;
