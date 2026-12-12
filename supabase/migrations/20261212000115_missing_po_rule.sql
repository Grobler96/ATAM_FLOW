-- 12 Dec 2026 (Daniel): "in GO we have the missing PO feature ... apply this to Flow, in the rules section: if an order is missing a PO it goes on hold and has to be
-- released or the PO entered."
--
-- A PO rule names a customer (matched by part of the name). An order from that customer with no real PO (blank, or a placeholder such as TBC) is "missing a PO".
-- Shadow mode (the start): the Order rules page only LISTS those orders; nothing is held. Live mode (a manager switches it on): flow.po_apply() holds them, with the
-- reason "Missing PO", using the same hold as everywhere else. A PO typed in Flow lifts a hold made for this reason. "Release without a PO" lifts it and marks the order
-- so the rule leaves it alone. The PO typed in Flow lives in its own column so the DecoNetwork sync can never overwrite it.

alter table flow.orders add column if not exists customer_po_flow text, add column if not exists po_waived_by text, add column if not exists po_waived_at timestamptz;

create table if not exists flow.po_rules (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  customer_match text not null check (length(btrim(customer_match)) >= 2),   -- part of the customer name, any capitals
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  created_by     text
);
create table if not exists flow.po_rule_settings (
  id         boolean primary key default true check (id),
  mode       text not null default 'shadow' check (mode in ('shadow', 'live')),
  changed_at timestamptz not null default now()
);
insert into flow.po_rule_settings (id) values (true) on conflict do nothing;
alter table flow.po_rules enable row level security; alter table flow.po_rule_settings enable row level security;
drop policy if exists po_rules_read on flow.po_rules; create policy po_rules_read on flow.po_rules for select to authenticated using (flow.is_member());
drop policy if exists po_settings_read on flow.po_rule_settings; create policy po_settings_read on flow.po_rule_settings for select to authenticated using (flow.is_member());

-- The accounts ATAM GO already treats as "must have a PO".
insert into flow.po_rules (name, customer_match, created_by)
select v.n, v.m, 'migration 115' from (values ('PPG accounts', 'ppg'), ('HH Associates', 'hh associates'), ('Bell Lighting', 'bell lighting'), ('i2i by Citipost', 'i2i')) v(n, m)
where not exists (select 1 from flow.po_rules);

-- a PO that is really there (not blank, not a placeholder)
create or replace function flow.po_is_real(p text) returns boolean language sql immutable as $$
  select length(btrim(coalesce(p, ''))) > 1
     and lower(btrim(p)) !~ '^(tbc|tba|n/?a|none|nil|pending|unknown|no po|nopo|po tbc|to follow|awaiting( po)?|-+|\.+|x+|\?+)$'
$$;
create or replace function flow.po_value(o flow.orders) returns text language sql immutable as $$
  select case when flow.po_is_real(o.customer_po_flow) then btrim(o.customer_po_flow) else o.customer_po end
$$;

create or replace view public.ui_po_rules with (security_invoker = true) as
  select r.id, r.name, r.customer_match, r.is_active, r.created_at,
         (select count(*) from flow.orders o where o.is_active and o.order_status <> 'dispatched' and lower(o.customer_name) like '%' || lower(btrim(r.customer_match)) || '%') as open_orders,
         (select mode from flow.po_rule_settings) as mode
  from flow.po_rules r order by r.created_at;

-- orders that must have a PO and do not (waived ones are left alone)
create or replace view public.ui_po_check with (security_invoker = true) as
  select o.id as order_id, o.order_ref, o.customer_name, o.customer_po, o.due_date, o.order_status::text as order_status, o.status_reason,
         r.name as rule_name,
         case when coalesce(btrim(flow.po_value(o)), '') = '' then 'missing' else 'placeholder' end as problem,
         (o.order_status = 'on_hold' and o.status_reason like 'Missing PO%') as held_for_po,
         (select mode from flow.po_rule_settings) as mode
  from flow.orders o
  join lateral (select r.name from flow.po_rules r where r.is_active and lower(o.customer_name) like '%' || lower(btrim(r.customer_match)) || '%' order by r.created_at limit 1) r on true
  where o.is_active and o.order_status <> 'dispatched' and o.shipped_at is null and o.po_waived_at is null and not flow.po_is_real(flow.po_value(o));

revoke all on public.ui_po_rules, public.ui_po_check from public, anon;
grant select on public.ui_po_rules, public.ui_po_check to authenticated;

create or replace function flow.po_actor() returns text language sql stable as $$ select coalesce('user ' || auth.uid()::text, 'system') $$;

-- add or change a rule (admin or manager)
create or replace function public.po_rule_save(p_id uuid, p_name text, p_match text, p_active boolean, p_reason text) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare v_id uuid; v_before jsonb;
begin
  if not flow.has_role('admin', 'manager') then return jsonb_build_object('ok', false, 'error', 'Only a manager or admin can change PO rules.'); end if;
  if length(btrim(coalesce(p_name, ''))) < 2 or length(btrim(coalesce(p_match, ''))) < 2 then return jsonb_build_object('ok', false, 'error', 'Give the rule a name and part of the customer name.'); end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then return jsonb_build_object('ok', false, 'error', 'Say why (at least a few words).'); end if;
  if p_id is null then
    insert into flow.po_rules (name, customer_match, is_active, created_by) values (btrim(p_name), btrim(p_match), coalesce(p_active, true), flow.po_actor()) returning id into v_id;
  else
    select to_jsonb(r) into v_before from flow.po_rules r where id = p_id;
    if v_before is null then return jsonb_build_object('ok', false, 'error', 'Rule not found.'); end if;
    update flow.po_rules set name = btrim(p_name), customer_match = btrim(p_match), is_active = coalesce(p_active, is_active) where id = p_id; v_id := p_id;
  end if;
  perform flow.wh_audit(flow.po_actor(), case when p_id is null then 'po_rule_added' else 'po_rule_changed' end, 'po_rule', v_id::text, v_before, jsonb_build_object('name', btrim(p_name), 'match', btrim(p_match), 'active', coalesce(p_active, true)), p_reason);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- shadow or live (admin or manager)
create or replace function public.po_rule_set_mode(p_mode text, p_reason text) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare v_before text;
begin
  if not flow.has_role('admin', 'manager') then return jsonb_build_object('ok', false, 'error', 'Only a manager or admin can switch this.'); end if;
  if p_mode not in ('shadow', 'live') then return jsonb_build_object('ok', false, 'error', 'Mode must be shadow or live.'); end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then return jsonb_build_object('ok', false, 'error', 'Say why (at least a few words).'); end if;
  select mode into v_before from flow.po_rule_settings;
  update flow.po_rule_settings set mode = p_mode, changed_at = now() where id;
  perform flow.wh_audit(flow.po_actor(), 'po_rule_mode', 'setting', 'po_rules', jsonb_build_object('mode', v_before), jsonb_build_object('mode', p_mode), p_reason);
  return jsonb_build_object('ok', true, 'mode', p_mode);
end $$;

-- live mode only: hold every order that is missing its PO (admin or manager, or the system with no user)
create or replace function flow.po_apply(p_actor text default 'system') returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare c record; r jsonb; v_held int := 0; v_skipped jsonb := '[]'::jsonb;
begin
  if auth.uid() is not null and not flow.has_role('admin', 'manager') then return jsonb_build_object('ok', false, 'error', 'Only a manager or admin can do this.'); end if;
  if (select mode from flow.po_rule_settings) <> 'live' then return jsonb_build_object('ok', true, 'held', 0, 'note', 'Shadow mode: nothing is held.'); end if;
  for c in select order_id, order_ref from public.ui_po_check where not held_for_po and order_status <> 'on_hold' loop
    r := flow.ov_hold_order(c.order_id, 'Missing PO: this customer must give a PO. Enter the PO or release the order without one.', coalesce(p_actor, 'system'));
    if (r->>'ok')::boolean then v_held := v_held + 1; else v_skipped := v_skipped || jsonb_build_object('order', c.order_ref, 'why', r->>'error'); end if;
  end loop;
  return jsonb_build_object('ok', true, 'held', v_held, 'skipped', v_skipped);
end $$;
create or replace function public.po_rule_apply() returns jsonb language sql security definer set search_path = flow, public as $$ select flow.po_apply(flow.po_actor()) $$;

-- type the PO in (any signed-in member); lifts a hold that was made for a missing PO
create or replace function public.po_rule_enter(p_order uuid, p_po text) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare o flow.orders; v_rel jsonb;
begin
  if not flow.is_member() then return jsonb_build_object('ok', false, 'error', 'Not allowed.'); end if;
  select * into o from flow.orders where id = p_order;
  if o.id is null then return jsonb_build_object('ok', false, 'error', 'Order not found.'); end if;
  if not flow.po_is_real(p_po) then return jsonb_build_object('ok', false, 'error', 'That does not look like a real PO number.'); end if;
  update flow.orders set customer_po_flow = btrim(p_po) where id = p_order;
  perform flow.wh_audit(flow.po_actor(), 'po_entered', 'order', o.order_ref, jsonb_build_object('customer_po', o.customer_po, 'flow_po', o.customer_po_flow), jsonb_build_object('flow_po', btrim(p_po)), 'PO entered in Flow');
  if o.order_status = 'on_hold' and o.status_reason like 'Missing PO%' then v_rel := flow.ov_release_order(p_order, 'PO entered: ' || btrim(p_po), flow.po_actor()); end if;
  return jsonb_build_object('ok', true, 'order_ref', o.order_ref, 'released', coalesce((v_rel->>'ok')::boolean, false));
end $$;

-- let it go without a PO (admin or manager); the rule leaves the order alone from now on
create or replace function public.po_rule_waive(p_order uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = flow, public as $$
declare o flow.orders; v_rel jsonb;
begin
  if not flow.has_role('admin', 'manager') then return jsonb_build_object('ok', false, 'error', 'Only a manager or admin can release an order without a PO.'); end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then return jsonb_build_object('ok', false, 'error', 'Say why it is going without a PO (at least a few words).'); end if;
  select * into o from flow.orders where id = p_order;
  if o.id is null then return jsonb_build_object('ok', false, 'error', 'Order not found.'); end if;
  update flow.orders set po_waived_by = flow.po_actor(), po_waived_at = now() where id = p_order;
  perform flow.wh_audit(flow.po_actor(), 'po_waived', 'order', o.order_ref, null, jsonb_build_object('waived', true), p_reason);
  if o.order_status = 'on_hold' and o.status_reason like 'Missing PO%' then v_rel := flow.ov_release_order(p_order, 'Released without a PO: ' || btrim(p_reason), flow.po_actor()); end if;
  return jsonb_build_object('ok', true, 'order_ref', o.order_ref, 'released', coalesce((v_rel->>'ok')::boolean, false));
end $$;

do $$ declare f text; begin
  foreach f in array array['public.po_rule_save(uuid,text,text,boolean,text)', 'public.po_rule_set_mode(text,text)', 'public.po_rule_apply()', 'public.po_rule_enter(uuid,text)', 'public.po_rule_waive(uuid,text)'] loop
    execute format('revoke all on function %s from public, anon', f); execute format('grant execute on function %s to authenticated', f);
  end loop;
  revoke all on function flow.po_apply(text) from public, anon, authenticated; grant execute on function flow.po_apply(text) to service_role;
end $$;
