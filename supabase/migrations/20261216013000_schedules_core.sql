-- Schedule & labor: weekly shift schedules per store, team availability,
-- time-off requests, wages and labor cost against sales.
--
-- Who does what:
-- - owner, dm, gm: build, edit and publish schedules for stores they can see;
--   approve time off; see labor cost totals and enter weekly sales.
-- - shift_lead, team_member: see published weeks at their store, set their
--   own availability, request time off.
-- - Wages: owners see and set everyone's; DMs see and set wages for people at
--   stores in their district; everyone sees their own. GMs see store totals only.

-- Shift leads and team members need the Schedule tab to see their shifts.
-- Keep in sync with ROLE_AREAS in src/lib/roles.ts.
create or replace function private.role_default_areas(r public.app_role)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case r
    when 'owner' then array['home', 'repairs', 'pay', 'checklists', 'schedule', 'inventory', 'training', 'announcements', 'numbers', 'stores', 'team']
    when 'dm' then array['home', 'repairs', 'checklists', 'schedule', 'inventory', 'training', 'announcements', 'numbers']
    when 'gm' then array['home', 'repairs', 'checklists', 'schedule', 'inventory', 'training', 'announcements', 'numbers']
    when 'shift_lead' then array['home', 'repairs', 'checklists', 'schedule', 'inventory', 'training', 'announcements']
    when 'tech' then array['home', 'repairs']
    else array['home', 'repairs', 'checklists', 'schedule', 'training', 'announcements']
  end;
$$;

-- Helpers -------------------------------------------------------------------

-- Owner, DM or GM who can see the store: may build and publish its schedule.
create function private.can_schedule_store(s text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_use('schedule')
    and private.can_see_store(s)
    and coalesce(private.my_role() in ('owner', 'dm', 'gm'), false);
$$;

-- The home store of a person (profiles are not readable by most callers).
create function private.profile_store(uid uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select store_id from public.profiles where id = uid;
$$;

-- May manage this person's schedule things (availability, time off):
-- an owner, DM or GM over their home store.
create function private.can_schedule_person(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.my_role() = 'owner', false) and public.has_mfa()
    or coalesce(private.can_schedule_store(private.profile_store(uid)), false);
$$;

-- May see and set this person's wage: owners for anyone, DMs for people at
-- stores in their district.
create function private.can_see_wage(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_owner()
    or (
      coalesce(private.my_role() = 'dm', false)
      and private.can_use('schedule')
      and coalesce(private.can_see_store(private.profile_store(uid)), false)
    );
$$;

revoke execute on function private.can_schedule_store(text) from public, anon;
revoke execute on function private.profile_store(uuid) from public, anon;
revoke execute on function private.can_schedule_person(uuid) from public, anon;
revoke execute on function private.can_see_wage(uuid) from public, anon;
grant execute on function private.can_schedule_store(text) to authenticated;
grant execute on function private.profile_store(uuid) to authenticated;
grant execute on function private.can_schedule_person(uuid) to authenticated;
grant execute on function private.can_see_wage(uuid) to authenticated;

-- Weeks ---------------------------------------------------------------------

-- One schedule per store per week (weeks start Monday). Draft weeks are only
-- visible to managers; published weeks are visible to the store's team.
create table public.sched_weeks (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores (id),
  week_start date not null check (extract(isodow from week_start) = 1),
  status text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  published_by uuid references public.profiles (id) on delete set null,
  note text,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, week_start)
);

create function private.stamp_sched_week()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.store_id is distinct from old.store_id then
    raise exception 'A schedule week cannot move to another store';
  end if;
  if new.status = 'published' and (tg_op = 'INSERT' or old.status <> 'published') then
    new.published_at := now();
    new.published_by := auth.uid();
  end if;
  return new;
end;
$$;
create trigger sched_weeks_stamp before insert or update on public.sched_weeks
  for each row execute function private.stamp_sched_week();

-- Shifts --------------------------------------------------------------------

-- Times are store-local wall clock (Mountain time). A blank person is an open
-- shift. Shifts end the same day they start (stores close before midnight).
create table public.sched_shifts (
  id uuid primary key default gen_random_uuid(),
  week_id uuid not null references public.sched_weeks (id) on delete cascade,
  -- Copied from the week by a trigger so policies can check it directly.
  store_id text not null references public.stores (id),
  profile_id uuid references public.profiles (id) on delete set null,
  position text not null default 'Crew',
  shift_date date not null,
  start_time time not null,
  end_time time not null,
  break_minutes int not null default 0 check (break_minutes between 0 and 240),
  note text,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_time > start_time)
);
create index sched_shifts_week_idx on public.sched_shifts (week_id);
create index sched_shifts_person_idx on public.sched_shifts (profile_id, shift_date);
create index sched_shifts_store_idx on public.sched_shifts (store_id, shift_date);

create function private.check_sched_shift()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.sched_weeks;
begin
  select * into w from public.sched_weeks where id = new.week_id;
  new.store_id := w.store_id;
  new.updated_at := now();
  if new.shift_date < w.week_start or new.shift_date > w.week_start + 6 then
    raise exception 'Shift date % is outside the week of %', new.shift_date, w.week_start;
  end if;
  return new;
end;
$$;
create trigger sched_shifts_check before insert or update on public.sched_shifts
  for each row execute function private.check_sched_shift();

-- Hours worked for a shift, after the unpaid break.
create function public.shift_hours(s public.sched_shifts)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select round(greatest(extract(epoch from (s.end_time - s.start_time)) / 3600.0 - s.break_minutes / 60.0, 0)::numeric, 2);
$$;

-- Availability --------------------------------------------------------------

-- One row per person per weekday (1 = Monday ... 7 = Sunday). No row means
-- available any time. available = false means can't work that day. Times
-- blank means any time that day.
create table public.sched_availability (
  profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  available boolean not null default true,
  start_time time,
  end_time time,
  note text,
  updated_at timestamptz not null default now(),
  primary key (profile_id, weekday),
  check (start_time is null or end_time is null or end_time > start_time)
);

-- Time off ------------------------------------------------------------------

create table public.sched_time_off (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  start_date date not null,
  end_date date not null,
  reason text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index sched_time_off_person_idx on public.sched_time_off (profile_id, start_date);

-- The person asking can only change dates or reason while it is pending, and
-- cannot approve their own request.
create function private.check_time_off()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending' and not private.can_schedule_person(new.profile_id) then
      raise exception 'New time-off requests start as pending';
    end if;
    if new.status <> 'pending' then
      new.decided_by := auth.uid();
      new.decided_at := now();
    end if;
    return new;
  end if;
  if new.profile_id is distinct from old.profile_id then
    raise exception 'A time-off request cannot change person';
  end if;
  if new.status is distinct from old.status then
    if new.profile_id = auth.uid() and not public.is_owner() then
      raise exception 'Someone else needs to approve your time off';
    end if;
    new.decided_by := auth.uid();
    new.decided_at := now();
  elsif old.status <> 'pending' and (new.start_date, new.end_date) is distinct from (old.start_date, old.end_date)
        and not private.can_schedule_person(new.profile_id) then
    raise exception 'Only a manager can change a decided request';
  end if;
  return new;
end;
$$;
create trigger sched_time_off_check before insert or update on public.sched_time_off
  for each row execute function private.check_time_off();

-- Wages and sales -----------------------------------------------------------

-- Hourly wage per person, kept apart from profiles so it can have its own
-- access rules. One current rate per person.
create table public.labor_rates (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  hourly_rate numeric(8, 2) not null check (hourly_rate >= 0),
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

create function private.stamp_labor_rate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;
create trigger labor_rates_stamp before insert or update on public.labor_rates
  for each row execute function private.stamp_labor_rate();

-- Net sales per store per week, typed in by a manager (later: from the POS).
create table public.labor_sales (
  store_id text not null references public.stores (id),
  week_start date not null check (extract(isodow from week_start) = 1),
  net_sales numeric(10, 2) not null check (net_sales >= 0),
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (store_id, week_start)
);
create trigger labor_sales_stamp before insert or update on public.labor_sales
  for each row execute function private.stamp_labor_rate();

-- Row-level security --------------------------------------------------------

alter table public.sched_weeks enable row level security;
alter table public.sched_shifts enable row level security;
alter table public.sched_availability enable row level security;
alter table public.sched_time_off enable row level security;
alter table public.labor_rates enable row level security;
alter table public.labor_sales enable row level security;

create policy "Schedule weeks read" on public.sched_weeks for select to authenticated
  using (
    (select private.can_use('schedule'))
    and private.can_see_store(store_id)
    and (status = 'published' or private.can_schedule_store(store_id))
  );
create policy "Schedule weeks add" on public.sched_weeks for insert to authenticated
  with check (private.can_schedule_store(store_id));
create policy "Schedule weeks change" on public.sched_weeks for update to authenticated
  using (private.can_schedule_store(store_id)) with check (private.can_schedule_store(store_id));
create policy "Schedule weeks remove" on public.sched_weeks for delete to authenticated
  using (private.can_schedule_store(store_id) and status = 'draft');

create policy "Shifts read" on public.sched_shifts for select to authenticated
  using (
    (select private.can_use('schedule'))
    and private.can_see_store(store_id)
    and (
      private.can_schedule_store(store_id)
      or exists (select 1 from public.sched_weeks w where w.id = week_id and w.status = 'published')
    )
  );
-- The trigger copies store_id from the week before this check runs.
create policy "Shifts add" on public.sched_shifts for insert to authenticated
  with check (private.can_schedule_store(store_id));
create policy "Shifts change" on public.sched_shifts for update to authenticated
  using (private.can_schedule_store(store_id)) with check (private.can_schedule_store(store_id));
create policy "Shifts remove" on public.sched_shifts for delete to authenticated
  using (private.can_schedule_store(store_id));

create policy "Availability read" on public.sched_availability for select to authenticated
  using (
    (select public.has_mfa())
    and (profile_id = (select auth.uid()) or private.can_schedule_person(profile_id))
  );
create policy "Availability add" on public.sched_availability for insert to authenticated
  with check (
    (select public.has_mfa())
    and (profile_id = (select auth.uid()) or private.can_schedule_person(profile_id))
  );
create policy "Availability change" on public.sched_availability for update to authenticated
  using ((select public.has_mfa()) and (profile_id = (select auth.uid()) or private.can_schedule_person(profile_id)))
  with check ((select public.has_mfa()) and (profile_id = (select auth.uid()) or private.can_schedule_person(profile_id)));
create policy "Availability remove" on public.sched_availability for delete to authenticated
  using ((select public.has_mfa()) and (profile_id = (select auth.uid()) or private.can_schedule_person(profile_id)));

create policy "Time off read" on public.sched_time_off for select to authenticated
  using (
    (select public.has_mfa())
    and (profile_id = (select auth.uid()) or private.can_schedule_person(profile_id))
  );
create policy "Time off request" on public.sched_time_off for insert to authenticated
  with check (
    (select public.has_mfa())
    and (profile_id = (select auth.uid()) or private.can_schedule_person(profile_id))
  );
create policy "Time off change" on public.sched_time_off for update to authenticated
  using ((select public.has_mfa()) and (profile_id = (select auth.uid()) or private.can_schedule_person(profile_id)))
  with check ((select public.has_mfa()) and (profile_id = (select auth.uid()) or private.can_schedule_person(profile_id)));
-- People can withdraw their own pending request; managers can remove any.
create policy "Time off remove" on public.sched_time_off for delete to authenticated
  using (
    (select public.has_mfa())
    and ((profile_id = (select auth.uid()) and status = 'pending') or private.can_schedule_person(profile_id))
  );

create policy "Wages read" on public.labor_rates for select to authenticated
  using ((select public.has_mfa()) and (profile_id = (select auth.uid()) or private.can_see_wage(profile_id)));
create policy "Wages add" on public.labor_rates for insert to authenticated
  with check (private.can_see_wage(profile_id));
create policy "Wages change" on public.labor_rates for update to authenticated
  using (private.can_see_wage(profile_id)) with check (private.can_see_wage(profile_id));
create policy "Wages remove" on public.labor_rates for delete to authenticated
  using (private.can_see_wage(profile_id));

create policy "Sales read" on public.labor_sales for select to authenticated
  using (private.can_schedule_store(store_id));
create policy "Sales add" on public.labor_sales for insert to authenticated
  with check (private.can_schedule_store(store_id));
create policy "Sales change" on public.labor_sales for update to authenticated
  using (private.can_schedule_store(store_id)) with check (private.can_schedule_store(store_id));
create policy "Sales remove" on public.labor_sales for delete to authenticated
  using (private.can_schedule_store(store_id));

-- Functions the pages call --------------------------------------------------

-- People who can be put on a schedule: active people whose home store the
-- caller can see. Names and roles only.
create function public.schedule_people()
returns table (id uuid, name text, role public.app_role, store_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, coalesce(nullif(p.full_name, ''), split_part(p.email, '@', 1)), p.role, p.store_id
  from public.profiles p
  where p.active
    and p.store_id is not null
    and private.can_use('schedule')
    and private.can_see_store(p.store_id)
  order by 2;
$$;

-- Approved time off at stores the caller schedules, for marking the week
-- board. Dates only, no reasons.
create function public.schedule_time_off(from_date date, to_date date)
returns table (profile_id uuid, start_date date, end_date date)
language sql
stable
security definer
set search_path = ''
as $$
  select t.profile_id, t.start_date, t.end_date
  from public.sched_time_off t
  join public.profiles p on p.id = t.profile_id
  where t.status = 'approved'
    and t.start_date <= to_date
    and t.end_date >= from_date
    and private.can_schedule_store(p.store_id);
$$;

-- Scheduled hours and labor cost per store per week, plus sales and labor %.
-- Owners, DMs and GMs only, for the stores they schedule. Totals only, so GMs
-- never see one person's wage. Hours with no wage set are counted separately.
create function public.labor_summary(from_week date, to_week date)
returns table (
  store_id text,
  week_start date,
  status text,
  shifts int,
  hours numeric,
  cost numeric,
  unrated_hours numeric,
  open_hours numeric,
  net_sales numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  with weeks as (
    select w.* from public.sched_weeks w
    where w.week_start between from_week and to_week
      and private.can_schedule_store(w.store_id)
  ),
  totals as (
    select
      s.week_id,
      count(*)::int as shifts,
      sum(public.shift_hours(s)) as hours,
      sum(public.shift_hours(s) * r.hourly_rate) as cost,
      coalesce(sum(public.shift_hours(s)) filter (where s.profile_id is not null and r.hourly_rate is null), 0) as unrated_hours,
      coalesce(sum(public.shift_hours(s)) filter (where s.profile_id is null), 0) as open_hours
    from public.sched_shifts s
    join weeks w on w.id = s.week_id
    left join public.labor_rates r on r.profile_id = s.profile_id
    group by s.week_id
  ),
  keys as (
    select w.store_id, w.week_start from weeks w
    union
    select ls.store_id, ls.week_start from public.labor_sales ls
    where ls.week_start between from_week and to_week
      and private.can_schedule_store(ls.store_id)
  )
  select
    k.store_id,
    k.week_start,
    w.status,
    coalesce(t.shifts, 0),
    coalesce(t.hours, 0),
    coalesce(t.cost, 0),
    coalesce(t.unrated_hours, 0),
    coalesce(t.open_hours, 0),
    ls.net_sales
  from keys k
  left join weeks w on w.store_id = k.store_id and w.week_start = k.week_start
  left join totals t on t.week_id = w.id
  left join public.labor_sales ls on ls.store_id = k.store_id and ls.week_start = k.week_start
  order by k.week_start desc, k.store_id;
$$;

revoke execute on function public.schedule_people() from public, anon;
revoke execute on function public.schedule_time_off(date, date) from public, anon;
revoke execute on function public.labor_summary(date, date) from public, anon;
grant execute on function public.schedule_people() to authenticated;
grant execute on function public.schedule_time_off(date, date) to authenticated;
grant execute on function public.labor_summary(date, date) to authenticated;

revoke execute on function private.stamp_sched_week() from public, anon, authenticated;
revoke execute on function private.check_sched_shift() from public, anon, authenticated;
revoke execute on function private.check_time_off() from public, anon, authenticated;
revoke execute on function private.stamp_labor_rate() from public, anon, authenticated;
