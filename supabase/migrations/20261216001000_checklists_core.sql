-- Checklists: opening, mid-shift and closing lists for each store.
--
-- checklist_templates  a list of tasks for one shift. Applies to every store
--                      (no store or district), one district, or one store.
-- checklist_tasks      the tasks on a template. A task is a checkbox, or asks
--                      for a number (fridge temp, drawer count) or a note.
-- checklist_runs       one template at one store on one day. Made when someone
--                      opens it. completed_at is set once every required task
--                      is done; a shift lead or manager then signs it off.
-- checklist_entries    one task done on a run: who, when, number or note.
--
-- Who can do what (on top of private.can_use('checklists')):
-- - anyone who can see a store fills in its checklists (until signed off)
-- - shift leads, GMs, DMs and owners sign them off
-- - templates: owners edit all; DMs edit their district's and its stores';
--   GMs edit their store's. Everyone sees the templates for their stores.
--
-- Days and due times are Idaho time (America/Boise).

create table public.checklist_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  shift text not null default 'opening' check (shift in ('opening', 'mid', 'closing', 'other')),
  -- Both null: every store. Only one may be set.
  district_id text references public.districts (id) on delete cascade,
  store_id text references public.stores (id) on delete cascade,
  -- Days of the week it is used, 0 = Sunday.
  days smallint[] not null default '{0,1,2,3,4,5,6}' check (days <@ '{0,1,2,3,4,5,6}'::smallint[] and cardinality(days) > 0),
  -- Late if not finished by this time (Idaho time). Null: never late.
  due_time time,
  active boolean not null default true,
  sort int not null default 0,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint checklist_templates_one_scope check (district_id is null or store_id is null)
);
create index checklist_templates_store_idx on public.checklist_templates (store_id);
create index checklist_templates_district_idx on public.checklist_templates (district_id);

create table public.checklist_tasks (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.checklist_templates (id) on delete cascade,
  sort int not null default 0,
  label text not null check (length(trim(label)) > 0),
  -- check: tap to mark done. number: must type a number. note: must type text.
  kind text not null default 'check' check (kind in ('check', 'number', 'note')),
  required boolean not null default true,
  -- For numbers: the safe range, flagged in red when outside it.
  min_value numeric,
  max_value numeric,
  unit text,
  help text,
  created_at timestamptz not null default now()
);
create index checklist_tasks_template_idx on public.checklist_tasks (template_id, sort);

create table public.checklist_runs (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.checklist_templates (id) on delete cascade,
  store_id text not null references public.stores (id) on delete cascade,
  run_date date not null,
  opened_by uuid default auth.uid() references public.profiles (id) on delete set null,
  opened_at timestamptz not null default now(),
  completed_at timestamptz,
  signed_off_by uuid references public.profiles (id) on delete set null,
  signed_off_at timestamptz,
  sign_off_note text,
  unique (template_id, store_id, run_date)
);
create index checklist_runs_store_date_idx on public.checklist_runs (store_id, run_date);
create index checklist_runs_date_idx on public.checklist_runs (run_date);

create table public.checklist_entries (
  run_id uuid not null references public.checklist_runs (id) on delete cascade,
  task_id uuid not null references public.checklist_tasks (id) on delete cascade,
  value numeric,
  note text,
  done_by uuid default auth.uid() references public.profiles (id) on delete set null,
  done_at timestamptz not null default now(),
  primary key (run_id, task_id)
);
create index checklist_entries_task_idx on public.checklist_entries (task_id);

alter table public.checklist_templates enable row level security;
alter table public.checklist_tasks enable row level security;
alter table public.checklist_runs enable row level security;
alter table public.checklist_entries enable row level security;

-- Today in Idaho.
create function private.idaho_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'America/Boise')::date;
$$;

-- Does this template apply to this store?
create function private.template_fits_store(t public.checklist_templates, s text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (t.store_id is null and t.district_id is null)
    or t.store_id = s
    or (t.district_id is not null and exists (
      select 1 from public.stores st where st.id = s and st.district_id = t.district_id));
$$;

-- Can the signed-in person see this template (it applies to a store they see)?
create function private.can_see_checklist_template(t_store text, t_district text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_use('checklists') and (
    (t_store is null and t_district is null)
    or (t_store is not null and private.can_see_store(t_store))
    or (t_district is not null and exists (
      select 1 from public.stores st where st.district_id = t_district and private.can_see_store(st.id)))
  );
$$;

-- Can the signed-in person change this template and its tasks?
create function private.can_edit_checklist_template(t_store text, t_district text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_use('checklists') and (
    public.is_owner()
    or (
      private.my_role() = 'dm' and exists (
        select 1 from public.profiles p
        where p.id = auth.uid()
          and p.district_id is not null
          and (
            p.district_id = t_district
            or (t_store is not null and exists (
              select 1 from public.stores st where st.id = t_store and st.district_id = p.district_id))
          )
      )
    )
    or (private.my_role() = 'gm' and t_store is not null and private.can_see_store(t_store))
  );
$$;

-- Can the signed-in person fill in this run? Signed-off runs are closed,
-- except to the people who can sign off (to fix a mistake).
create function private.can_fill_checklist_run(r uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.checklist_runs cr
    where cr.id = r
      and private.can_use('checklists')
      and private.can_see_store(cr.store_id)
      and cr.run_date >= private.idaho_today() - 1
      and (cr.signed_off_at is null or private.my_role() in ('owner', 'dm', 'gm', 'shift_lead'))
  );
$$;

revoke execute on function private.idaho_today() from public, anon;
revoke execute on function private.template_fits_store(public.checklist_templates, text) from public, anon;
revoke execute on function private.can_see_checklist_template(text, text) from public, anon;
revoke execute on function private.can_edit_checklist_template(text, text) from public, anon;
revoke execute on function private.can_fill_checklist_run(uuid) from public, anon;
grant execute on function private.idaho_today() to authenticated;
grant execute on function private.template_fits_store(public.checklist_templates, text) to authenticated;
grant execute on function private.can_see_checklist_template(text, text) to authenticated;
grant execute on function private.can_edit_checklist_template(text, text) to authenticated;
grant execute on function private.can_fill_checklist_run(uuid) to authenticated;

-- Templates
create policy "Checklist templates read" on public.checklist_templates for select to authenticated
  using (private.can_see_checklist_template(store_id, district_id));
create policy "Checklist templates add" on public.checklist_templates for insert to authenticated
  with check (private.can_edit_checklist_template(store_id, district_id));
create policy "Checklist templates change" on public.checklist_templates for update to authenticated
  using (private.can_edit_checklist_template(store_id, district_id))
  with check (private.can_edit_checklist_template(store_id, district_id));
create policy "Checklist templates delete" on public.checklist_templates for delete to authenticated
  using (private.can_edit_checklist_template(store_id, district_id));

-- Tasks follow their template.
create policy "Checklist tasks read" on public.checklist_tasks for select to authenticated
  using (exists (select 1 from public.checklist_templates t where t.id = template_id
    and private.can_see_checklist_template(t.store_id, t.district_id)));
create policy "Checklist tasks add" on public.checklist_tasks for insert to authenticated
  with check (exists (select 1 from public.checklist_templates t where t.id = template_id
    and private.can_edit_checklist_template(t.store_id, t.district_id)));
create policy "Checklist tasks change" on public.checklist_tasks for update to authenticated
  using (exists (select 1 from public.checklist_templates t where t.id = template_id
    and private.can_edit_checklist_template(t.store_id, t.district_id)))
  with check (exists (select 1 from public.checklist_templates t where t.id = template_id
    and private.can_edit_checklist_template(t.store_id, t.district_id)));
create policy "Checklist tasks delete" on public.checklist_tasks for delete to authenticated
  using (exists (select 1 from public.checklist_templates t where t.id = template_id
    and private.can_edit_checklist_template(t.store_id, t.district_id)));

-- Runs: read for your stores. Made and signed off only through the functions below.
create policy "Checklist runs read" on public.checklist_runs for select to authenticated
  using ((select private.can_use('checklists')) and private.can_see_store(store_id));
create policy "Owners delete checklist runs" on public.checklist_runs for delete to authenticated
  using ((select public.is_owner()));

-- Entries: read for your stores, fill in while the run is open.
create policy "Checklist entries read" on public.checklist_entries for select to authenticated
  using (exists (select 1 from public.checklist_runs cr where cr.id = run_id
    and private.can_use('checklists') and private.can_see_store(cr.store_id)));
create policy "Checklist entries add" on public.checklist_entries for insert to authenticated
  with check (private.can_fill_checklist_run(run_id));
create policy "Checklist entries change" on public.checklist_entries for update to authenticated
  using (private.can_fill_checklist_run(run_id))
  with check (private.can_fill_checklist_run(run_id));
create policy "Checklist entries undo" on public.checklist_entries for delete to authenticated
  using (private.can_fill_checklist_run(run_id));

grant select, insert, update, delete on public.checklist_templates to authenticated;
grant select, insert, update, delete on public.checklist_tasks to authenticated;
grant select, delete on public.checklist_runs to authenticated;
grant select, insert, update, delete on public.checklist_entries to authenticated;

-- Templates: keep updated_at.
create function private.touch_checklist_template()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger checklist_templates_touch before update on public.checklist_templates
  for each row execute function private.touch_checklist_template();

-- Entries: always stamped with who and when; number and note tasks need a value.
create function private.stamp_checklist_entry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text;
begin
  select t.kind into k from public.checklist_tasks t
  join public.checklist_runs r on r.template_id = t.template_id
  where t.id = new.task_id and r.id = new.run_id;
  if k is null then
    raise exception 'That task is not on this checklist';
  end if;
  if k = 'number' and new.value is null then
    raise exception 'Enter a number for this task';
  end if;
  if k = 'note' and coalesce(trim(new.note), '') = '' then
    raise exception 'Write a note for this task';
  end if;
  new.done_by := auth.uid();
  new.done_at := now();
  return new;
end;
$$;
create trigger checklist_entries_stamp before insert or update on public.checklist_entries
  for each row execute function private.stamp_checklist_entry();

-- A run is complete once every required task has an entry.
create function private.refresh_checklist_run(r uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  missing int;
begin
  select count(*) into missing
  from public.checklist_runs cr
  join public.checklist_tasks t on t.template_id = cr.template_id and t.required
  left join public.checklist_entries e on e.run_id = cr.id and e.task_id = t.id
  where cr.id = r and e.task_id is null;

  update public.checklist_runs
  set completed_at = case when missing = 0 then coalesce(completed_at, now()) else null end,
      signed_off_at = case when missing = 0 then signed_off_at else null end,
      signed_off_by = case when missing = 0 then signed_off_by else null end
  where id = r;
end;
$$;
revoke execute on function private.refresh_checklist_run(uuid) from public, anon, authenticated;

create function private.after_checklist_entry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.refresh_checklist_run(coalesce(new.run_id, old.run_id));
  return null;
end;
$$;
create trigger checklist_entries_refresh after insert or update or delete on public.checklist_entries
  for each row execute function private.after_checklist_entry();

-- Open (or find) today's run of a template at a store. Yesterday's can still
-- be opened, to finish a late close.
create function public.open_checklist(p_template uuid, p_store text, p_date date default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.checklist_templates;
  d date := coalesce(p_date, private.idaho_today());
  rid uuid;
begin
  if not private.can_use('checklists') or not private.can_see_store(p_store) then
    raise exception 'You can''t open checklists for this store';
  end if;
  if d < private.idaho_today() - 1 or d > private.idaho_today() then
    raise exception 'Checklists can only be opened for today or yesterday';
  end if;
  select * into t from public.checklist_templates where id = p_template;
  if t.id is null or not t.active or not private.template_fits_store(t, p_store) then
    raise exception 'That checklist is not used at this store';
  end if;

  insert into public.checklist_runs (template_id, store_id, run_date)
  values (p_template, p_store, d)
  on conflict (template_id, store_id, run_date) do nothing
  returning id into rid;
  if rid is null then
    select id into rid from public.checklist_runs
    where template_id = p_template and store_id = p_store and run_date = d;
  end if;
  -- Picks up a template that has no required tasks.
  perform private.refresh_checklist_run(rid);
  return rid;
end;
$$;

-- Shift leads and managers sign off a finished checklist.
create function public.sign_off_checklist(p_run uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.checklist_runs;
begin
  select * into r from public.checklist_runs where id = p_run;
  if r.id is null or not private.can_use('checklists') or not private.can_see_store(r.store_id)
    or coalesce(private.my_role() not in ('owner', 'dm', 'gm', 'shift_lead'), true) then
    raise exception 'Only shift leads and managers can sign off';
  end if;
  if r.completed_at is null then
    raise exception 'Finish every required task first';
  end if;
  update public.checklist_runs
  set signed_off_by = auth.uid(), signed_off_at = now(), sign_off_note = nullif(trim(p_note), '')
  where id = p_run;
end;
$$;

-- Managers reopen a signed-off checklist.
create function public.reopen_checklist(p_run uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.checklist_runs;
begin
  select * into r from public.checklist_runs where id = p_run;
  if r.id is null or not private.can_use('checklists') or not private.can_see_store(r.store_id)
    or coalesce(private.my_role() not in ('owner', 'dm', 'gm'), true) then
    raise exception 'Only managers can reopen a checklist';
  end if;
  update public.checklist_runs set signed_off_by = null, signed_off_at = null, sign_off_note = null
  where id = p_run;
end;
$$;

revoke execute on function public.open_checklist(uuid, text, date) from public, anon;
revoke execute on function public.sign_off_checklist(uuid, text) from public, anon;
revoke execute on function public.reopen_checklist(uuid) from public, anon;
grant execute on function public.open_checklist(uuid, text, date) to authenticated;
grant execute on function public.sign_off_checklist(uuid, text) to authenticated;
grant execute on function public.reopen_checklist(uuid) to authenticated;

-- Starter lists for every store. Owners can edit or replace them in the app.
do $$
declare
  t uuid;
begin
  insert into public.checklist_templates (name, shift, due_time, sort, created_by)
  values ('Opening', 'opening', '07:00', 1, null) returning id into t;
  insert into public.checklist_tasks (template_id, sort, label, kind, required, min_value, max_value, unit, help) values
    (t, 1, 'Walk the lot and drive-thru lane, pick up trash', 'check', true, null, null, null, null),
    (t, 2, 'Count the starting cash drawer', 'number', true, null, null, '$', 'Enter the amount counted.'),
    (t, 3, 'Walk-in cooler temperature', 'number', true, 33, 41, '°F', 'Safe range is 33 to 41°F. Tell your manager if it is outside.'),
    (t, 4, 'Reach-in fridge temperatures checked', 'number', true, 33, 41, '°F', 'Write the warmest one.'),
    (t, 5, 'Ice machines full and clean', 'check', true, null, null, null, null),
    (t, 6, 'Soda fountain: CO2 and syrups full, test every valve', 'check', true, null, null, null, null),
    (t, 7, 'Sanitizer buckets set up', 'number', true, 200, 400, 'ppm', 'Quat sanitizer test strip.'),
    (t, 8, 'Cookies baked and in the case', 'check', true, null, null, null, null),
    (t, 9, 'Fruit, purées and creams prepped and dated', 'check', true, null, null, null, null),
    (t, 10, 'Registers, iPads and headsets on and working', 'check', true, null, null, null, null),
    (t, 11, 'Anything broken? Report it in Repairs', 'check', false, null, null, null, null),
    (t, 12, 'Notes for the next shift', 'note', false, null, null, null, null);

  insert into public.checklist_templates (name, shift, due_time, sort, created_by)
  values ('Mid-shift', 'mid', '15:00', 2, null) returning id into t;
  insert into public.checklist_tasks (template_id, sort, label, kind, required, min_value, max_value, unit, help) values
    (t, 1, 'Walk-in cooler temperature', 'number', true, 33, 41, '°F', null),
    (t, 2, 'Change sanitizer buckets', 'number', true, 200, 400, 'ppm', null),
    (t, 3, 'Restock cups, lids, straws and ice', 'check', true, null, null, null, null),
    (t, 4, 'Wipe counters, fountain and drive-thru window', 'check', true, null, null, null, null),
    (t, 5, 'Empty trash', 'check', true, null, null, null, null),
    (t, 6, 'Cash drop done', 'check', false, null, null, null, null);

  insert into public.checklist_templates (name, shift, due_time, sort, created_by)
  values ('Closing', 'closing', '23:30', 3, null) returning id into t;
  insert into public.checklist_tasks (template_id, sort, label, kind, required, min_value, max_value, unit, help) values
    (t, 1, 'Count the cash drawer', 'number', true, null, null, '$', null),
    (t, 2, 'Deposit bagged and in the safe', 'check', true, null, null, null, null),
    (t, 3, 'Walk-in cooler temperature', 'number', true, 33, 41, '°F', null),
    (t, 4, 'Leftover food labeled, dated, or thrown out', 'check', true, null, null, null, null),
    (t, 5, 'Soda fountain nozzles and diffusers soaked and cleaned', 'check', true, null, null, null, null),
    (t, 6, 'Blenders, tins and utensils washed', 'check', true, null, null, null, null),
    (t, 7, 'Floors swept and mopped', 'check', true, null, null, null, null),
    (t, 8, 'Trash out and dumpster closed', 'check', true, null, null, null, null),
    (t, 9, 'Order needs written down for the manager', 'note', false, null, null, null, null),
    (t, 10, 'Doors locked, alarm set, lights off', 'check', true, null, null, null, null);
end;
$$;
