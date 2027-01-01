-- 31 Dec 2026 (Daniel, "Manage Staff Holidays"): somebody asks for days off, a manager says yes or no, and it shows in one place for the whole company, with a warning when a day
-- would be left with too few people. Until now Flow only had days off for production workers (flow.operator_absence), typed in by hand on the Crew page.
--
--   * hol_people is everybody, office and sales included. A production worker is linked to their Crew entry; a person who asks for their own days is linked to their login.
--   * Saying yes to a production worker adds the same time away the Crew page uses, so planning already understands it, and puts their unstarted jobs back to be given out.
--   * Any manager or admin can answer, unless somebody is ticked as the person who says yes. Then only they can.
--   * Days each person gets are left empty until somebody fills them in. Nothing is refused for a person with no number.
-- Every read goes through hol_page(), which gives staff only their own details and which days their own team is off. Nothing here sends an email or a notification.

create table flow.hol_teams (code text primary key, name text not null, min_in int not null default 1 check (min_in between 0 and 50), sort int not null);
insert into flow.hol_teams (code, name, sort) values ('make', 'Making', 1), ('pack', 'Packing and sending', 2), ('office', 'Office', 3), ('sales', 'Sales', 4);
create table flow.hol_settings (id boolean primary key default true check (id), year_month int not null default 1 check (year_month between 1 and 12), year_day int not null default 1 check (year_day between 1 and 28));
insert into flow.hol_settings default values;
create table flow.hol_people (
  id uuid primary key default gen_random_uuid(), name text not null, team text not null references flow.hol_teams(code), user_id uuid, operator_id uuid references flow.operators(id),
  days numeric check (days between 0 and 100 and days * 2 = trunc(days * 2)), work_days int[] not null default '{1,2,3,4,5}' check (cardinality(work_days) > 0 and work_days <@ '{1,2,3,4,5,6,7}'::int[]),
  approves boolean not null default false, is_active boolean not null default true, created_at timestamptz not null default now());
create unique index hol_people_login on flow.hol_people (user_id) where is_active;
create unique index hol_people_worker on flow.hol_people (operator_id);
create table flow.hol_closed (day date primary key, name text not null, takes_day boolean not null default false);
create table flow.hol_requests (
  id uuid primary key default gen_random_uuid(), person_id uuid not null references flow.hol_people(id), from_date date not null, to_date date not null, half text check (half in ('am', 'pm')), note text,
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'declined', 'cancelled')), asked_by text, asked_at timestamptz not null default now(), decided_by text, decided_at timestamptz, answer text,
  absence_id uuid references flow.operator_absence(id), moved_jobs jsonb not null default '[]'::jsonb, check (to_date >= from_date), check (half is null or from_date = to_date));
create index hol_requests_person on flow.hol_requests (person_id, from_date);
create index hol_requests_absence on flow.hol_requests (absence_id) where absence_id is not null;
-- England and Wales bank holidays. A manager can take one off the list if you work it.
insert into flow.hol_closed (day, name) values
  ('2027-01-01', 'New Year''s Day'), ('2027-03-26', 'Good Friday'), ('2027-03-29', 'Easter Monday'), ('2027-05-03', 'Early May bank holiday'), ('2027-05-31', 'Spring bank holiday'), ('2027-08-30', 'Summer bank holiday'), ('2027-12-27', 'Christmas Day (in lieu)'), ('2027-12-28', 'Boxing Day (in lieu)'),
  ('2028-01-03', 'New Year''s Day (in lieu)'), ('2028-04-14', 'Good Friday'), ('2028-04-17', 'Easter Monday'), ('2028-05-01', 'Early May bank holiday'), ('2028-05-29', 'Spring bank holiday'), ('2028-08-28', 'Summer bank holiday'), ('2028-12-25', 'Christmas Day'), ('2028-12-26', 'Boxing Day');
insert into flow.hol_people (name, team, operator_id, is_active) select name, 'make', id, is_active from flow.operators;

alter table flow.hol_teams enable row level security; alter table flow.hol_settings enable row level security; alter table flow.hol_people enable row level security; alter table flow.hol_closed enable row level security; alter table flow.hol_requests enable row level security;
revoke all on flow.hol_teams, flow.hol_settings, flow.hol_people, flow.hol_closed, flow.hol_requests from public, anon, authenticated;
grant all on flow.hol_teams, flow.hol_settings, flow.hol_people, flow.hol_closed, flow.hol_requests to service_role;

-- 1. Working things out ---------------------------------------------------------------------------------------------------------------------------
create function flow.hol_today() returns date language sql stable set search_path = flow, public as $$ select (now() at time zone 'Europe/London')::date $$;
create function flow.hol_year_start(p_day date) returns date language sql stable security definer set search_path = flow, public as $$
  select case when p_day >= s then s else make_date(extract(year from p_day)::int - 1, year_month, year_day) end from (select make_date(extract(year from p_day)::int, year_month, year_day) as s, * from flow.hol_settings) x $$;
-- Days that come out of the allowance: only days the person works, and not days ATAM is closed.
create function flow.hol_count(p_person uuid, p_from date, p_to date, p_half text default null) returns numeric language sql stable security definer set search_path = flow, public as $$
  select count(*) * case when p_half is null then 1 else 0.5 end from flow.hol_people p cross join generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g
  where p.id = p_person and extract(isodow from g)::int = any (p.work_days) and not exists (select 1 from flow.hol_closed c where c.day = g::date) $$;
-- What is left in the holiday year that starts on p_start. Waiting requests count as used. Null when nobody has said how many days the person gets.
create function flow.hol_left(p_person uuid, p_start date) returns numeric language sql stable security definer set search_path = flow, public as $$
  select p.days - (select count(*) from flow.hol_closed c where c.takes_day and c.day >= p_start and c.day < p_start + interval '1 year' and extract(isodow from c.day)::int = any (p.work_days))
    - coalesce((select sum(flow.hol_count(p.id, greatest(r.from_date, p_start), least(r.to_date, (p_start + interval '1 year')::date - 1), r.half)) from flow.hol_requests r
        where r.person_id = p.id and r.status in ('waiting', 'approved') and r.to_date >= p_start and r.from_date < p_start + interval '1 year'), 0)
  from flow.hol_people p where p.id = p_person $$;
create function flow.hol_me() returns uuid language sql stable security definer set search_path = flow, public as $$ select id from flow.hol_people where user_id = auth.uid() and is_active and flow.is_member() $$;
-- Who can answer. Somebody ticked who has since lost their manager login does not count, so nobody is ever locked out.
create function flow.hol_boss() returns boolean language sql stable security definer set search_path = flow, public as $$
  select flow.has_role('admin', 'manager') and (coalesce((select approves from flow.hol_people where id = flow.hol_me()), false)
    or not exists (select 1 from flow.hol_people p join flow.user_roles u on u.user_id = p.user_id and u.role in ('admin', 'manager') where p.is_active and p.approves)) $$;
create function flow.hol_half_off(p_op uuid, p_day date) returns boolean language sql stable security definer set search_path = flow, public as $$
  select exists (select 1 from flow.hol_requests r join flow.hol_people p on p.id = r.person_id where p.operator_id = p_op and r.status = 'approved' and r.half is not null and r.from_date = p_day) $$;

-- Half a day off halves what the planner can give that person. The rest is as it was.
create or replace function flow.op_day_capacity(p_op uuid, p_day date) returns numeric language sql stable set search_path = flow, public as $$
  select coalesce(
    (select sum(extract(epoch from (end_time - start_time)) / 60) from flow.operator_shifts where operator_id = p_op and removed_at is null and weekday = extract(isodow from p_day)),
    case when exists (select 1 from flow.operator_shifts where operator_id = p_op and removed_at is null) then 0 else
      (select sum(extract(epoch from (end_time - start_time)) / 60) from flow.machine_shifts where machine_id is null and weekday = extract(isodow from p_day)) end, 0)
    * case when flow.hol_half_off(p_op, p_day) then 0.5 else 1 end $$;

-- 2. Keeping it in step with Crew -----------------------------------------------------------------------------------------------------------------
create function flow.hol_follow_worker() returns trigger language plpgsql security definer set search_path = flow, public as $$
begin
  if tg_op = 'INSERT' then insert into flow.hol_people (name, team, operator_id, is_active) values (new.name, 'make', new.id, new.is_active) on conflict do nothing;
  elsif new.is_active is distinct from old.is_active or new.name is distinct from old.name then update flow.hol_people set name = new.name, is_active = new.is_active, user_id = case when new.is_active then user_id end where operator_id = new.id; end if;
  return null;
end $$;
create trigger operators_holidays after insert or update on flow.operators for each row execute function flow.hol_follow_worker();
-- Put back in on the Crew page: the holiday is off, so the days are theirs again.
create function flow.hol_follow_absence() returns trigger language plpgsql security definer set search_path = flow, public as $$
begin
  if new.removed_at is not null and old.removed_at is null then update flow.hol_requests set status = 'cancelled', answer = 'Put back in on the Crew page', decided_at = now() where absence_id = new.id and status = 'approved'; end if;
  return null;
end $$;
create trigger operator_absence_holidays after update on flow.operator_absence for each row execute function flow.hol_follow_absence();

create function flow.hol_put_on(p_id uuid, p_actor text, p_answer text) returns int language plpgsql security definer set search_path = flow, public as $$
declare r flow.hol_requests; v_op uuid; v_abs uuid; v_moved jsonb := '[]'::jsonb; j record;
begin
  select * into r from flow.hol_requests where id = p_id; select operator_id into v_op from flow.hol_people where id = r.person_id;
  if v_op is not null and r.half is null then
    insert into flow.operator_absence (operator_id, from_date, to_date, reason, created_by) values (v_op, r.from_date, r.to_date, 'Holiday', p_actor) returning id into v_abs;
    for j in select js.id, js.order_id, js.method_code from flow.job_steps js where js.operator_id = v_op and js.status in ('pending', 'ready') and (js.planned_start at time zone 'Europe/London')::date between r.from_date and r.to_date loop
      if (flow.js_assign(j.order_id, j.method_code, null, null, null, p_actor)->>'ok')::boolean then v_moved := v_moved || jsonb_build_array(j.id); end if;
    end loop;
  end if;
  update flow.hol_requests set status = 'approved', decided_by = p_actor, decided_at = now(), answer = p_answer, absence_id = v_abs, moved_jobs = v_moved where id = p_id;
  return jsonb_array_length(v_moved);
end $$;
-- Takes an agreed holiday off again. Jobs go back to the person only if nobody else has been given them since.
create function flow.hol_take_off(p_id uuid, p_status text, p_actor text) returns void language plpgsql security definer set search_path = flow, public as $$
declare r flow.hol_requests; v_op uuid; j record;
begin
  select * into r from flow.hol_requests where id = p_id; select operator_id into v_op from flow.hol_people where id = r.person_id;
  update flow.hol_requests set status = p_status, decided_by = case when p_status = 'waiting' then null else p_actor end, decided_at = case when p_status = 'waiting' then null else now() end, answer = null, absence_id = null, moved_jobs = '[]'::jsonb where id = p_id;
  if r.absence_id is null then return; end if;
  update flow.operator_absence set removed_at = now() where id = r.absence_id and removed_at is null;
  for j in select js.order_id, js.method_code from flow.job_steps js join jsonb_array_elements_text(r.moved_jobs) m on m::uuid = js.id where js.operator_id is null and js.status in ('pending', 'ready') loop
    perform flow.js_assign(j.order_id, j.method_code, v_op, null, null, p_actor);
  end loop;
end $$;

-- 3. The page -------------------------------------------------------------------------------------------------------------------------------------
create function public.hol_page() returns jsonb language plpgsql stable security definer set search_path = flow, public as $$
declare v_me uuid := flow.hol_me(); v_boss boolean := flow.hol_boss(); v_team text; v_start date := flow.hol_year_start(flow.hol_today()); v_next date := (v_start + interval '1 year')::date;
begin
  if not flow.is_member() then return jsonb_build_object('ok', false, 'error', 'This login has no role in Flow.'); end if;
  select team into v_team from flow.hol_people where id = v_me;
  return jsonb_build_object('ok', true, 'me', v_me, 'boss', v_boss, 'today', flow.hol_today(), 'year_start', v_start, 'next_start', v_next,
    'year', (select jsonb_build_object('month', year_month, 'day', year_day) from flow.hol_settings),
    'teams', (select jsonb_agg(jsonb_build_object('code', code, 'name', name, 'min_in', min_in) order by sort) from flow.hol_teams where v_boss or code = v_team),
    'closed', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'name', name, 'takes_day', takes_day) order by day) from flow.hol_closed where day >= v_start), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'team', p.team, 'work_days', p.work_days)
        || case when v_boss or p.id = v_me then jsonb_build_object('days', p.days, 'left', flow.hol_left(p.id, v_start), 'left_next', flow.hol_left(p.id, v_next)) else '{}'::jsonb end
        || case when v_boss then jsonb_build_object('user_id', p.user_id, 'worker', p.operator_id is not null, 'approves', p.approves) else '{}'::jsonb end order by p.name)
      from flow.hol_people p where p.is_active and (v_boss or p.team = v_team)), '[]'::jsonb),
    'off', coalesce((select jsonb_agg(x.j order by x.f) from (
      select r.from_date as f, jsonb_build_object('id', r.id, 'person_id', r.person_id, 'from', r.from_date, 'to', r.to_date, 'half', r.half, 'status', r.status)
          || case when v_boss or r.person_id = v_me then jsonb_build_object('note', r.note, 'answer', r.answer, 'days', flow.hol_count(r.person_id, r.from_date, r.to_date, r.half)) else '{}'::jsonb end as j
        from flow.hol_requests r join flow.hol_people p on p.id = r.person_id
        where p.is_active and r.to_date >= v_start - 366 and (v_boss or r.person_id = v_me or (p.team = v_team and r.status = 'approved'))
      union all   -- days off typed in on the Crew page
      select a.from_date, jsonb_build_object('id', a.id, 'person_id', p.id, 'from', a.from_date, 'to', a.to_date, 'half', null, 'status', 'approved', 'crew', true)
        from flow.operator_absence a join flow.hol_people p on p.operator_id = a.operator_id
        where p.is_active and a.removed_at is null and a.to_date >= v_start - 366 and (v_boss or p.team = v_team) and not exists (select 1 from flow.hol_requests r where r.absence_id = a.id)) x), '[]'::jsonb));
end $$;
-- For the menu and the Command Centre: what is waiting for this login to answer.
create function public.hol_waiting() returns jsonb language sql stable security definer set search_path = flow, public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', p.name) order by r.asked_at), '[]'::jsonb) from flow.hol_requests r join flow.hol_people p on p.id = r.person_id where flow.hol_boss() and p.is_active and r.status = 'waiting' $$;

-- Somebody asks for their own days. A manager can also add days for a person, which is agreed straight away.
create function public.hol_ask(p_from date, p_to date, p_half text default null, p_note text default null, p_person uuid default null) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_boss boolean := flow.hol_boss(); v_me uuid := flow.hol_me(); v_for boolean := p_person is not null; p flow.hol_people; v_id uuid; v_who text := flow.catalogue_actor(); y date; v_need numeric; v_left numeric; v_moved int := 0;
begin
  if v_for and not v_boss then return jsonb_build_object('ok', false, 'error', 'Only a manager can add days off for somebody else.'); end if;
  if not v_for and v_me is null then return jsonb_build_object('ok', false, 'error', 'Your login is not linked to a person yet. Ask a manager to link it.'); end if;
  select * into p from flow.hol_people where id = coalesce(p_person, v_me) and is_active for update;
  if p.id is null then return jsonb_build_object('ok', false, 'error', 'That person is not on the list.'); end if;
  if p_from is null or p_to is null or p_to < p_from or p_to > p_from + 366 then return jsonb_build_object('ok', false, 'error', 'Choose the first and last day.'); end if;
  if p_half is not null and (p_half not in ('am', 'pm') or p_from <> p_to) then return jsonb_build_object('ok', false, 'error', 'Half a day has to be on one day.'); end if;
  if not v_for and p_from < flow.hol_today() then return jsonb_build_object('ok', false, 'error', 'That day has gone. Ask a manager to add it.'); end if;
  if flow.hol_count(p.id, p_from, p_to, p_half) = 0 then return jsonb_build_object('ok', false, 'error', 'None of those are working days.'); end if;
  if exists (select 1 from flow.hol_requests r where r.person_id = p.id and r.status in ('waiting', 'approved') and r.from_date <= p_to and r.to_date >= p_from and not (r.half is not null and p_half is not null and r.half <> p_half)) then
    return jsonb_build_object('ok', false, 'error', 'Some of those days are already asked for.'); end if;
  if not v_for then
    y := flow.hol_year_start(p_from);
    while y <= p_to loop
      v_need := flow.hol_count(p.id, greatest(p_from, y), least(p_to, (y + interval '1 year')::date - 1), p_half); v_left := flow.hol_left(p.id, y);
      if v_left is not null and v_need > v_left then return jsonb_build_object('ok', false, 'error', 'There are not enough days left for that.'); end if;
      y := (y + interval '1 year')::date;
    end loop;
  end if;
  insert into flow.hol_requests (person_id, from_date, to_date, half, note, asked_by) values (p.id, p_from, p_to, p_half, nullif(left(btrim(coalesce(p_note, '')), 300), ''), v_who) returning id into v_id;
  if v_for then v_moved := flow.hol_put_on(v_id, v_who, null); end if;
  perform flow.wh_audit(v_who, case when v_for then 'holiday_added' else 'holiday_asked' end, 'holiday', v_id::text, null, jsonb_build_object('person', p.name, 'from', p_from, 'to', p_to, 'half', p_half), null);
  return jsonb_build_object('ok', true, 'id', v_id, 'jobs', v_moved);
end $$;

create function public.hol_answer(p_id uuid, p_yes boolean, p_answer text default null) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare r flow.hol_requests; v_who text := flow.catalogue_actor(); v_say text := nullif(left(btrim(coalesce(p_answer, '')), 300), ''); v_moved int := 0;
begin
  if not flow.hol_boss() then return jsonb_build_object('ok', false, 'error', 'You cannot answer holiday requests.'); end if;
  select * into r from flow.hol_requests where id = p_id for update; if r.id is null then return jsonb_build_object('ok', false, 'error', 'That request was not found.'); end if;
  if r.status <> 'waiting' then return jsonb_build_object('ok', false, 'error', 'That request is not waiting any more.'); end if;
  if p_yes is null then return jsonb_build_object('ok', false, 'error', 'Say yes or no.'); end if;
  if p_yes then v_moved := flow.hol_put_on(p_id, v_who, v_say);
  else
    if length(coalesce(v_say, '')) < 3 then return jsonb_build_object('ok', false, 'error', 'Say why, so they know.'); end if;
    update flow.hol_requests set status = 'declined', decided_by = v_who, decided_at = now(), answer = v_say where id = p_id;
  end if;
  perform flow.wh_audit(v_who, case when p_yes then 'holiday_approved' else 'holiday_declined' end, 'holiday', p_id::text, jsonb_build_object('status', 'waiting'), jsonb_build_object('from', r.from_date, 'to', r.to_date), v_say);
  return jsonb_build_object('ok', true, 'jobs', v_moved);
end $$;
-- Take an answer back: the request waits again.
create function public.hol_unanswer(p_id uuid) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare r flow.hol_requests; v_who text := flow.catalogue_actor();
begin
  if not flow.hol_boss() then return jsonb_build_object('ok', false, 'error', 'You cannot answer holiday requests.'); end if;
  select * into r from flow.hol_requests where id = p_id for update; if r.id is null or r.status not in ('approved', 'declined') then return jsonb_build_object('ok', false, 'error', 'There is no answer to take back.'); end if;
  if exists (select 1 from flow.hol_requests o where o.person_id = r.person_id and o.id <> r.id and o.status in ('waiting', 'approved') and o.from_date <= r.to_date and o.to_date >= r.from_date and not (o.half is not null and r.half is not null and o.half <> r.half)) then return jsonb_build_object('ok', false, 'error', 'They have asked for those days again since.'); end if;
  perform flow.hol_take_off(p_id, 'waiting', v_who);
  perform flow.wh_audit(v_who, 'holiday_answer_undone', 'holiday', p_id::text, jsonb_build_object('status', r.status), jsonb_build_object('status', 'waiting'), null);
  return jsonb_build_object('ok', true);
end $$;
create function public.hol_cancel(p_id uuid) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare r flow.hol_requests; v_who text := flow.catalogue_actor(); v_boss boolean := flow.hol_boss();
begin
  select * into r from flow.hol_requests where id = p_id for update;
  if r.id is null or not (v_boss or r.person_id is not distinct from flow.hol_me()) then return jsonb_build_object('ok', false, 'error', 'That request was not found.'); end if;
  if r.status not in ('waiting', 'approved') then return jsonb_build_object('ok', false, 'error', 'That one is already off.'); end if;
  if r.status = 'approved' and r.from_date <= flow.hol_today() and not v_boss then return jsonb_build_object('ok', false, 'error', 'It has already started. Ask a manager to change it.'); end if;
  perform flow.hol_take_off(p_id, 'cancelled', v_who);
  perform flow.wh_audit(v_who, 'holiday_cancelled', 'holiday', p_id::text, jsonb_build_object('status', r.status), jsonb_build_object('from', r.from_date, 'to', r.to_date), null);
  return jsonb_build_object('ok', true);
end $$;

-- 4. Setting it up --------------------------------------------------------------------------------------------------------------------------------
create function public.hol_logins() returns jsonb language sql stable security definer set search_path = flow, public as $$
  select coalesce(jsonb_agg(jsonb_build_object('user_id', q.user_id, 'name', q.name, 'senior', q.senior) order by q.name), '[]'::jsonb) from (
    select r.user_id, coalesce(nullif(btrim(max(p.full_name)), ''), max(u.email), 'Login') as name, bool_or(r.role in ('admin', 'manager')) as senior
    from flow.user_roles r join auth.users u on u.id = r.user_id left join public.profiles p on p.id = r.user_id where flow.hol_boss() group by r.user_id) q $$;
create function public.hol_person_save(p_id uuid, p_name text, p_team text, p_days numeric, p_user uuid, p_approves boolean, p_work_days int[], p_active boolean default true) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_who text := flow.catalogue_actor(); v_name text := btrim(coalesce(p_name, '')); v_id uuid; p flow.hol_people; r record;
begin
  if not flow.hol_boss() then return jsonb_build_object('ok', false, 'error', 'You cannot change who is on the list.'); end if;
  if length(v_name) < 2 then return jsonb_build_object('ok', false, 'error', 'Enter their name.'); end if;
  if not exists (select 1 from flow.hol_teams where code = p_team) then return jsonb_build_object('ok', false, 'error', 'Choose a team.'); end if;
  if p_days is not null and (p_days not between 0 and 100 or p_days * 2 <> trunc(p_days * 2)) then return jsonb_build_object('ok', false, 'error', 'Days can be whole or half days, up to 100.'); end if;
  if coalesce(cardinality(p_work_days), 0) = 0 or not p_work_days <@ '{1,2,3,4,5,6,7}'::int[] then return jsonb_build_object('ok', false, 'error', 'Choose the days they work.'); end if;
  if p_user is not null and not exists (select 1 from flow.user_roles where user_id = p_user) then return jsonb_build_object('ok', false, 'error', 'That login has no role in Flow.'); end if;
  if p_user is not null and exists (select 1 from flow.hol_people where user_id = p_user and is_active and id is distinct from p_id) then return jsonb_build_object('ok', false, 'error', 'That login is already linked to somebody else.'); end if;
  if coalesce(p_approves, false) and not exists (select 1 from flow.user_roles where user_id = p_user and role in ('admin', 'manager')) then return jsonb_build_object('ok', false, 'error', 'To say yes to holidays they need a manager or admin login linked.'); end if;
  if p_id is null then
    insert into flow.hol_people (name, team, days, user_id, approves, work_days) values (v_name, p_team, p_days, p_user, coalesce(p_approves, false), p_work_days) returning id into v_id;
  else
    select * into p from flow.hol_people where id = p_id for update; if p.id is null then return jsonb_build_object('ok', false, 'error', 'That person was not found.'); end if;
    if p.operator_id is not null and (v_name <> p.name or not coalesce(p_active, true)) then return jsonb_build_object('ok', false, 'error', 'They are a production worker, so change their name or take them off on the Crew page.'); end if;
    if not coalesce(p_active, true) then for r in select id from flow.hol_requests where person_id = p_id and status in ('waiting', 'approved') and to_date >= flow.hol_today() loop perform flow.hol_take_off(r.id, 'cancelled', v_who); end loop; end if;
    update flow.hol_people set name = v_name, team = p_team, days = p_days, user_id = case when coalesce(p_active, true) then p_user end, approves = coalesce(p_approves, false) and coalesce(p_active, true), work_days = p_work_days, is_active = coalesce(p_active, true) where id = p_id; v_id := p_id;
  end if;
  perform flow.wh_audit(v_who, case when p_id is null then 'holiday_person_added' else 'holiday_person_changed' end, 'holiday_person', v_id::text, case when p_id is not null then jsonb_build_object('team', p.team, 'days', p.days, 'approves', p.approves) end, jsonb_build_object('name', v_name, 'team', p_team, 'days', p_days, 'approves', p_approves, 'active', p_active), null);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
create function public.hol_setup(p_kind text, p jsonb) returns jsonb language plpgsql security definer set search_path = flow, public as $$
declare v_who text := flow.catalogue_actor(); v_day date := nullif(p->>'day', '')::date; v_n int := case when p->>'n' ~ '^\d{1,2}$' then (p->>'n')::int end;
begin
  if not flow.hol_boss() then return jsonb_build_object('ok', false, 'error', 'You cannot change how holidays work.'); end if;
  case p_kind
    when 'team' then if v_n is null or v_n > 50 then return jsonb_build_object('ok', false, 'error', 'Enter how many people you need in.'); end if; update flow.hol_teams set min_in = v_n where code = p->>'code'; if not found then return jsonb_build_object('ok', false, 'error', 'Choose a team.'); end if;
    when 'closed' then if v_day is null or length(btrim(coalesce(p->>'name', ''))) < 2 then return jsonb_build_object('ok', false, 'error', 'Enter the day and what it is for.'); end if;
      insert into flow.hol_closed (day, name, takes_day) values (v_day, left(btrim(p->>'name'), 80), coalesce((p->>'takes_day')::boolean, false)) on conflict (day) do update set name = excluded.name, takes_day = excluded.takes_day;
    when 'open' then delete from flow.hol_closed where day = v_day; if not found then return jsonb_build_object('ok', false, 'error', 'That day is not on the list.'); end if;
    when 'year' then if v_n is null or v_n not between 1 and 12 then return jsonb_build_object('ok', false, 'error', 'Choose a month.'); end if; update flow.hol_settings set year_month = v_n, year_day = 1 where id;
    else return jsonb_build_object('ok', false, 'error', 'Nothing to change.');
  end case;
  perform flow.wh_audit(v_who, 'holiday_setup', 'holiday_setup', p_kind, null, p, null);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function flow.hol_today(), flow.hol_year_start(date), flow.hol_count(uuid, date, date, text), flow.hol_left(uuid, date), flow.hol_me(), flow.hol_boss(), flow.hol_half_off(uuid, date), flow.hol_follow_worker(), flow.hol_follow_absence(), flow.hol_put_on(uuid, text, text), flow.hol_take_off(uuid, text, text) from public, anon, authenticated;
revoke all on function flow.op_day_capacity(uuid, date) from public, anon, authenticated; grant execute on function flow.op_day_capacity(uuid, date), flow.hol_half_off(uuid, date) to service_role;   -- only ever asked by the Crew functions, which run as the owner
revoke all on function public.hol_page(), public.hol_waiting(), public.hol_ask(date, date, text, text, uuid), public.hol_answer(uuid, boolean, text), public.hol_unanswer(uuid), public.hol_cancel(uuid), public.hol_logins(), public.hol_person_save(uuid, text, text, numeric, uuid, boolean, int[], boolean), public.hol_setup(text, jsonb) from public, anon;
grant execute on function public.hol_page(), public.hol_waiting(), public.hol_ask(date, date, text, text, uuid), public.hol_answer(uuid, boolean, text), public.hol_unanswer(uuid), public.hol_cancel(uuid), public.hol_logins(), public.hol_person_save(uuid, text, text, numeric, uuid, boolean, int[], boolean), public.hol_setup(text, jsonb) to authenticated;
