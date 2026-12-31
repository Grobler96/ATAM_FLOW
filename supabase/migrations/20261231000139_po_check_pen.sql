-- 31 Dec 2026 (Daniel, suggestions page): "add the PO rules that we have in ATAM GO into Flow when an order arrives, so we capture the problem before the order is
-- produced. If the rules are not met the order goes into the holding pen and we get a notification in the dashboard, so we can email the customer, add the PO, or override it."
--
-- Migration 115 made the rule and the list, but a missing PO used the "on hold" status and somebody had to press a button. From here a missing PO is a holding pen problem
-- (no_po), found by the same check that looks for every other problem, so it happens by itself. Still only in live mode: in shadow mode nothing is held.
--   * An order that is already being made, is finished, or has gone to a decorator is never pulled back; it is only listed. Once an order is held it stays held.
--   * While it is held it is left out of planning, cannot be started, sent to a decorator, or dispatched. Buying the garments is not stopped.
--   * Typing the PO in, or a manager letting it go without one, takes it out of the pen straight away.
-- Nothing here sends anything. The mode is not changed.

-- Too far along to hold for a PO.
create or replace function flow.po_too_late(p_order uuid, p_status text) returns boolean language sql stable set search_path = flow, public as $$
  select p_status not in ('awaiting_stock', 'stock_allocated', 'ready_for_production', 'blocked', 'on_hold')
      or exists (select 1 from flow.tp_movement_items i join flow.tp_movements m on m.id = i.movement_id
                 where i.order_id = p_order and m.status <> 'cancelled' and m.movement_type in ('outbound_to_producer', 'direct_dispatch_to_customer'))
$$;
create or replace function flow.pen_waits_for_po(p_order uuid) returns boolean language sql stable set search_path = flow, public as $$
  select exists (select 1 from flow.pen_cases c where c.order_id = p_order and c.cleared_at is null and c.defects @> '[{"code": "no_po"}]'::jsonb)
$$;

create or replace view public.ui_po_check with (security_invoker = true) as
  select o.id as order_id, o.order_ref, o.customer_name, o.customer_po, o.due_date, o.order_status::text as order_status, o.status_reason,
         r.name as rule_name,
         case when coalesce(btrim(flow.po_value(o)), '') = '' then 'missing' else 'placeholder' end as problem,
         (flow.pen_waits_for_po(o.id) or coalesce(o.order_status = 'on_hold' and o.status_reason like 'Missing PO%', false)) as held_for_po,
         (select mode from flow.po_rule_settings) as mode,
         flow.po_too_late(o.id, o.order_status::text) as too_late
  from flow.orders o
  join lateral (select r.name from flow.po_rules r where r.is_active and lower(o.customer_name) like '%' || lower(btrim(r.customer_match)) || '%' order by r.created_at limit 1) r on true
  where o.is_active and o.order_status <> 'dispatched' and o.shipped_at is null and o.po_waived_at is null and not flow.po_is_real(flow.po_value(o));

create or replace function flow.pen_defect_label(p_code text) returns text language sql immutable set search_path = flow, public as $$
  select case p_code
    when 'no_address' then 'No delivery address'
    when 'no_due_date' then 'No due date'
    when 'no_shipping_method' then 'No shipping method'
    when 'no_lines' then 'No order lines or units'
    when 'no_decoration' then 'Decoration process not recognised'
    when 'artwork' then 'Artwork not ready'
    when 'no_po' then 'No PO number'
    when 'unknown_status' then 'Unknown DecoNetwork status'
    when 'not_synced' then 'Not in ATAM_FLOW yet'
    else p_code end
$$;

-- The pen check looks for a missing PO too, and nobody can start a job on an order that waits for one. Patched on the live definitions.
do $$
declare v_def text; v_new text; v_anchor text;
begin
  v_def := pg_get_functiondef('flow.pen_refresh()'::regprocedure);
  if v_def not like '%no_po%' then
    v_anchor := 'u.order_id is not null and coalesce(btrim(u.shipping_method), '''') = '''')';
    v_new := replace(v_def, v_anchor, v_anchor || ',
                     (7, ''no_po'', ''high'', (select c.rule_name || '' must give a PO number. '' || case when c.problem = ''placeholder'' then ''This order says "'' || btrim(c.customer_po) || ''".'' else ''There is not one on this order.'' end from public.ui_po_check c where c.order_id = o.id),
                        exists (select 1 from public.ui_po_check c where c.order_id = o.id and c.mode = ''live'' and (c.held_for_po or not c.too_late)))');
    if v_new = v_def then raise exception 'pen_refresh anchor not found; update migration'; end if;
    execute v_new;
  end if;
  v_def := pg_get_functiondef('flow.fl_start(uuid,uuid,text)'::regprocedure);
  if v_def not like '%pen_waits_for_po%' then
    v_anchor := 'if o.order_status = ''on_hold'' then return jsonb_build_object(''ok'', false, ''error'', o.order_ref || '' is on hold.''); end if;';
    v_new := replace(v_def, v_anchor, v_anchor || '
  if flow.pen_waits_for_po(o.id) then return jsonb_build_object(''ok'', false, ''error'', o.order_ref || '' is waiting for a PO number from the customer.''); end if;');
    if v_new = v_def then raise exception 'fl_start anchor not found; update migration'; end if;
    execute v_new;
  end if;
end $$;

-- An order that waits for a PO cannot be put on a consignment to a decorator.
create or replace function flow.guard_movement_po() returns trigger language plpgsql set search_path = flow, public as $$
begin
  if flow.pen_waits_for_po(new.order_id) and exists (select 1 from flow.tp_movements m where m.id = new.movement_id and m.movement_type in ('outbound_to_producer', 'direct_dispatch_to_customer')) then
    raise exception '% is waiting for a PO number from the customer. Add it, or a manager can let the order go without one.', (select order_ref from flow.orders where id = new.order_id);
  end if;
  return new;
end $$;
drop trigger if exists tp_movement_items_po on flow.tp_movement_items;
create trigger tp_movement_items_po before insert on flow.tp_movement_items for each row execute function flow.guard_movement_po();

-- "Check now": the same check, straight away.
create or replace function flow.po_apply(p_actor text default 'system') returns jsonb
language plpgsql security definer set search_path = flow, public as $$
begin
  if auth.uid() is not null and not flow.has_role('admin', 'manager') then return jsonb_build_object('ok', false, 'error', 'Only a manager or admin can do this.'); end if;
  perform flow.pen_refresh();
  if (select mode from flow.po_rule_settings) <> 'live' then return jsonb_build_object('ok', true, 'held', 0, 'note', 'Shadow mode: nothing is held.'); end if;
  return jsonb_build_object('ok', true, 'held', (select count(*) from public.ui_po_check where held_for_po));
end $$;

-- Changing a rule, the mode, a PO or a release takes effect in the pen at once. Rebased on migration 115 with one line added to each.
do $$
declare v_def text; v_new text; f text;
begin
  foreach f in array array['public.po_rule_save(uuid,text,text,boolean,text)', 'public.po_rule_set_mode(text,text)', 'public.po_rule_enter(uuid,text)', 'public.po_rule_waive(uuid,text)'] loop
    v_def := pg_get_functiondef(f::regprocedure);
    if v_def like '%pen_refresh%' then continue; end if;
    if f like '%enter%' or f like '%waive%' then
      v_new := replace(v_def, 'return jsonb_build_object(''ok'', true, ''order_ref'', o.order_ref, ''released'', coalesce((v_rel->>''ok'')::boolean, false));',
        case when f like '%waive%' then 'if v_held then insert into flow.pen_log (case_key, order_ref, kind, actor, detail) values (''o:'' || o.id, o.order_ref, ''waived'', flow.po_actor(), ''No PO number: '' || btrim(p_reason)); end if;
  ' else '' end || 'perform flow.pen_refresh();
  return jsonb_build_object(''ok'', true, ''order_ref'', o.order_ref, ''released'', coalesce((v_rel->>''ok'')::boolean, false) or (v_held and not flow.pen_waits_for_po(p_order)));');
      v_new := replace(v_new, 'declare o flow.orders; v_rel jsonb;', 'declare o flow.orders; v_rel jsonb; v_held boolean := flow.pen_waits_for_po(p_order);');
      if v_new not like '%v_held boolean%' then raise exception '% declare line not found; update migration', f; end if;
    elsif f like '%set_mode%' then v_new := replace(v_def, 'return jsonb_build_object(''ok'', true, ''mode'', p_mode);', 'perform flow.pen_refresh();
  return jsonb_build_object(''ok'', true, ''mode'', p_mode);');
    else v_new := replace(v_def, 'return jsonb_build_object(''ok'', true, ''id'', v_id);', 'perform flow.pen_refresh();
  return jsonb_build_object(''ok'', true, ''id'', v_id);');
    end if;
    if v_new not like '%perform flow.pen_refresh%' then raise exception '% anchor not found; update migration', f; end if;
    execute v_new;
  end loop;
end $$;

-- Who placed the order, for the email a person writes to ask for the PO. Only for an order that is missing one, and not for a view-only login. Nothing is sent.
create or replace function public.po_ask_who(p_order uuid) returns jsonb language plpgsql stable security definer set search_path = flow, public as $$
begin
  if not flow.has_role('admin', 'manager', 'production', 'warehouse') then return jsonb_build_object('ok', false, 'error', 'Your role cannot see customer contacts.'); end if;
  if not exists (select 1 from public.ui_po_check where order_id = p_order) then return jsonb_build_object('ok', false, 'error', 'That order is not missing a PO.'); end if;
  return (select jsonb_build_object('ok', true, 'name', u.buyer_name, 'email', u.buyer_email) from flow.orders o left join public.upcoming_orders u on u.order_id = o.deco_order_id where o.id = p_order);
end $$;
revoke all on function public.po_ask_who(uuid) from public, anon; grant execute on function public.po_ask_who(uuid) to authenticated;
revoke all on function flow.po_apply(text) from public, anon, authenticated; grant execute on function flow.po_apply(text) to service_role;
