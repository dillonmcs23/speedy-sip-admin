-- Training: role-based paths of lessons, recipe cards and SOPs. People mark
-- lessons done; a shift lead or above signs off hands-on skills in person.
--
-- Who can do what (enforced here, not just in the app):
-- - Everyone with the 'training' area reads active paths and lessons.
-- - Owners and DMs write content.
-- - You see your own progress. Shift leads and up also see people in their
--   stores who rank below them, and can sign those people off. Nobody signs
--   themselves off.
-- - GMs and up can assign an extra path to someone they coach.
-- - Progress only changes through the functions at the bottom, so a team
--   member can't write a sign-off by hand.

-- Paths: "New team member: first 2 weeks", "Shift lead", ...
create table public.training_paths (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  -- Everyone with one of these roles gets the path automatically.
  roles public.app_role[] not null default '{}',
  sort int not null default 0,
  active boolean not null default true,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Lessons, recipe cards and SOPs. A row with no path is library only.
create table public.training_lessons (
  id uuid primary key default gen_random_uuid(),
  path_id uuid references public.training_paths (id) on delete set null,
  kind text not null default 'lesson' check (kind in ('lesson', 'recipe', 'sop')),
  category text,
  title text not null,
  -- Plain text. Blank lines split paragraphs; lines starting "1." or "-" are steps.
  body text not null default '',
  video_url text check (video_url is null or video_url ~* '^https://'),
  minutes int check (minutes is null or minutes between 1 and 600),
  -- Needs a shift lead or above to watch it done before it counts.
  needs_signoff boolean not null default false,
  sort int not null default 0,
  active boolean not null default true,
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index training_lessons_path_idx on public.training_lessons (path_id, sort);

-- Extra paths for one person, on top of the ones their role gets.
create table public.training_assignments (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.profiles (id) on delete cascade,
  path_id uuid not null references public.training_paths (id) on delete cascade,
  due_date date,
  assigned_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (person_id, path_id)
);
create index training_assignments_path_idx on public.training_assignments (path_id);

-- One row per person and lesson once they start it.
create table public.training_progress (
  person_id uuid not null references public.profiles (id) on delete cascade,
  lesson_id uuid not null references public.training_lessons (id) on delete cascade,
  completed_at timestamptz,
  signed_off_by uuid references public.profiles (id) on delete set null,
  signed_off_at timestamptz,
  note text,
  updated_at timestamptz not null default now(),
  primary key (person_id, lesson_id)
);
create index training_progress_lesson_idx on public.training_progress (lesson_id);

alter table public.training_paths enable row level security;
alter table public.training_lessons enable row level security;
alter table public.training_assignments enable row level security;
alter table public.training_progress enable row level security;

-- Helpers ---------------------------------------------------------------

-- Higher number = more senior. Techs aren't in the store chain.
create function private.training_rank(r public.app_role)
returns int
language sql
immutable
set search_path = ''
as $$
  select case r
    when 'owner' then 5
    when 'dm' then 4
    when 'gm' then 3
    when 'shift_lead' then 2
    when 'team_member' then 1
    else 0
  end;
$$;

-- Owners and DMs write paths and lessons.
create function private.training_can_edit()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_use('training')
    and (public.is_owner() or coalesce(private.my_role() = 'dm', false));
$$;

-- The caller can see and sign off this person: a shift lead or above who
-- outranks them and can see their store (owners: anyone below owner).
-- Never yourself.
create function private.training_can_coach(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select target <> auth.uid()
    and private.can_use('training')
    and exists (
      select 1 from public.profiles me, public.profiles p
      where me.id = auth.uid()
        and me.active
        and p.id = target
        and p.active
        and private.training_rank(me.role) >= 2
        and private.training_rank(me.role) > private.training_rank(p.role)
        and (
          public.is_owner()
          -- DMs: GMs and below in their district.
          or (me.role = 'dm' and p.store_id is not null and private.can_see_store(p.store_id))
          -- GMs and shift leads: their own store.
          or (me.role in ('gm', 'shift_lead') and p.store_id = me.store_id)
        )
    );
$$;

-- GMs and up can hand someone an extra path.
create function private.training_can_assign(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.training_can_coach(target)
    and private.training_rank(coalesce(private.my_role(), 'team_member')) >= 3;
$$;

revoke execute on function private.training_rank(public.app_role) from public, anon;
revoke execute on function private.training_can_edit() from public, anon;
revoke execute on function private.training_can_coach(uuid) from public, anon;
revoke execute on function private.training_can_assign(uuid) from public, anon;
grant execute on function private.training_rank(public.app_role) to authenticated;
grant execute on function private.training_can_edit() to authenticated;
grant execute on function private.training_can_coach(uuid) to authenticated;
grant execute on function private.training_can_assign(uuid) to authenticated;

-- Policies --------------------------------------------------------------

create policy "Training paths read" on public.training_paths for select to authenticated
  using ((select private.can_use('training')) and (active or (select private.training_can_edit())));
create policy "Training paths write" on public.training_paths for insert to authenticated
  with check ((select private.training_can_edit()));
create policy "Training paths update" on public.training_paths for update to authenticated
  using ((select private.training_can_edit())) with check ((select private.training_can_edit()));
create policy "Training paths delete" on public.training_paths for delete to authenticated
  using ((select private.training_can_edit()));

create policy "Training lessons read" on public.training_lessons for select to authenticated
  using ((select private.can_use('training')) and (active or (select private.training_can_edit())));
create policy "Training lessons write" on public.training_lessons for insert to authenticated
  with check ((select private.training_can_edit()));
create policy "Training lessons update" on public.training_lessons for update to authenticated
  using ((select private.training_can_edit())) with check ((select private.training_can_edit()));
create policy "Training lessons delete" on public.training_lessons for delete to authenticated
  using ((select private.training_can_edit()));

create policy "Training assignments read" on public.training_assignments for select to authenticated
  using (
    (select private.can_use('training'))
    and (person_id = (select auth.uid()) or private.training_can_coach(person_id))
  );
create policy "Training assignments add" on public.training_assignments for insert to authenticated
  with check (private.training_can_assign(person_id) and assigned_by = (select auth.uid()));
create policy "Training assignments change" on public.training_assignments for update to authenticated
  using (private.training_can_assign(person_id)) with check (private.training_can_assign(person_id));
create policy "Training assignments remove" on public.training_assignments for delete to authenticated
  using (private.training_can_assign(person_id));

-- Read only from the app. Writes go through the functions below.
create policy "Training progress read" on public.training_progress for select to authenticated
  using (
    (select private.can_use('training'))
    and (person_id = (select auth.uid()) or private.training_can_coach(person_id))
  );

-- Keep updated_at current.
create function private.training_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger training_paths_touch before update on public.training_paths
  for each row execute function private.training_touch();
create trigger training_lessons_touch before update on public.training_lessons
  for each row execute function private.training_touch();

-- Progress functions ----------------------------------------------------

-- Mark one of your own lessons done (or not done). Undoing also clears a
-- sign-off, so it has to be watched again.
create function public.training_mark_done(lesson uuid, done boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.can_use('training') then
    raise exception 'Training is not turned on for you.';
  end if;
  if not exists (select 1 from public.training_lessons l where l.id = lesson and l.active) then
    raise exception 'That lesson is not there.';
  end if;
  if done then
    insert into public.training_progress (person_id, lesson_id, completed_at)
    values (auth.uid(), lesson, now())
    on conflict (person_id, lesson_id) do update
      set completed_at = coalesce(public.training_progress.completed_at, now()), updated_at = now();
  else
    delete from public.training_progress where person_id = auth.uid() and lesson_id = lesson;
  end if;
end;
$$;

-- Sign someone off on a lesson after watching them do it.
create function public.training_sign_off(person uuid, lesson uuid, note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.training_can_coach(person) then
    raise exception 'You can only sign off people you coach.';
  end if;
  if not exists (select 1 from public.training_lessons l where l.id = lesson and l.active) then
    raise exception 'That lesson is not there.';
  end if;
  insert into public.training_progress (person_id, lesson_id, completed_at, signed_off_by, signed_off_at, note)
  values (person, lesson, now(), auth.uid(), now(), nullif(trim(note), ''))
  on conflict (person_id, lesson_id) do update
    set completed_at = coalesce(public.training_progress.completed_at, now()),
        signed_off_by = auth.uid(),
        signed_off_at = now(),
        note = coalesce(nullif(trim(excluded.note), ''), public.training_progress.note),
        updated_at = now();
end;
$$;

-- Take a sign-off back (signed off by mistake).
create function public.training_undo_sign_off(person uuid, lesson uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.training_can_coach(person) then
    raise exception 'You can only change sign-offs for people you coach.';
  end if;
  update public.training_progress
  set signed_off_by = null, signed_off_at = null, updated_at = now()
  where person_id = person and lesson_id = lesson;
end;
$$;

-- People the caller coaches, with their role and store, for Team progress.
-- (profiles is owners-only to read, so this hands out just what's needed.)
create function public.training_team()
returns table (id uuid, name text, role public.app_role, store_id text, job_title text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, coalesce(nullif(p.full_name, ''), split_part(p.email, '@', 1)), p.role, p.store_id, p.job_title
  from public.profiles p
  where p.active and private.training_can_coach(p.id)
  order by p.store_id nulls last, private.training_rank(p.role) desc, 2;
$$;

revoke execute on function public.training_mark_done(uuid, boolean) from public, anon;
revoke execute on function public.training_sign_off(uuid, uuid, text) from public, anon;
revoke execute on function public.training_undo_sign_off(uuid, uuid) from public, anon;
revoke execute on function public.training_team() from public, anon;
grant execute on function public.training_mark_done(uuid, boolean) to authenticated;
grant execute on function public.training_sign_off(uuid, uuid, text) to authenticated;
grant execute on function public.training_undo_sign_off(uuid, uuid) to authenticated;
grant execute on function public.training_team() to authenticated;

grant select, insert, update, delete on public.training_paths, public.training_lessons, public.training_assignments to authenticated;
grant select on public.training_progress to authenticated;

-- Starter content. Placeholders only: replace with Swig Idaho's real recipe
-- cards and SOPs from Manage content.
with p as (
  insert into public.training_paths (title, description, roles, sort, created_by)
  values
    ('New team member: first 2 weeks', 'Everything a new team member needs before working a shift alone.', '{team_member}', 1, null),
    ('Shift lead', 'Running a shift: opening, closing, cash and the team.', '{shift_lead}', 2, null),
    ('General manager', 'Running the store: people, numbers and standards.', '{gm}', 3, null)
  returning id, sort
)
insert into public.training_lessons (path_id, kind, category, title, body, minutes, needs_signoff, sort, updated_by)
select p.id, l.kind, l.category, l.title, l.body, l.minutes, l.needs_signoff, l.sort, null
from p
join (
  values
    (1, 'lesson', 'Welcome', 'Welcome to Swig Idaho', 'Placeholder. Who we are, our stores, and what a great guest visit looks like.' || E'\n\n' || 'Replace this text in Manage content.', 10, false, 1),
    (1, 'sop', 'Food safety', 'Handwashing and food safety basics', 'Placeholder SOP.' || E'\n\n' || '1. When to wash hands' || E'\n' || '2. Glove use' || E'\n' || '3. Date labels and rotation', 10, true, 2),
    (1, 'lesson', 'Drinks', 'Reading a recipe card', 'Placeholder. How to read a Swig recipe card: size, base, syrups, add-ins, ice.', 10, false, 3),
    (1, 'recipe', 'Drinks', 'Make your first 5 drinks', 'Placeholder. Add the real recipe cards to the Library and link the five drinks every new hire learns first.', 30, true, 4),
    (1, 'sop', 'Guests', 'Taking an order at the window', 'Placeholder SOP for greeting, upselling and order accuracy.', 15, true, 5),
    (2, 'sop', 'Shift', 'Opening the store', 'Placeholder SOP.' || E'\n\n' || '1. Arrive and disarm' || E'\n' || '2. Equipment on and temps checked' || E'\n' || '3. Prep and cash count', 15, true, 1),
    (2, 'sop', 'Shift', 'Closing the store', 'Placeholder SOP for cleaning, cash and lock-up.', 15, true, 2),
    (2, 'lesson', 'People', 'Running breaks and positions', 'Placeholder. Placing people and keeping the line moving.', 10, false, 3),
    (2, 'lesson', 'Equipment', 'When something breaks', 'Use the Repairs tab: pick the store and equipment, say what is wrong, and add a photo. The tech for your store gets it right away.', 5, false, 4),
    (3, 'lesson', 'People', 'Hiring and onboarding', 'Placeholder. How we hire and how a new hire moves through their first two weeks.', 20, false, 1),
    (3, 'lesson', 'Numbers', 'Reading your store numbers', 'Placeholder. Sales, labor and food cost targets.', 20, false, 2),
    (3, 'sop', 'Standards', 'Store walk', 'Placeholder SOP for a daily walk of the store.', 15, true, 3)
) as l (path_sort, kind, category, title, body, minutes, needs_signoff, sort) on l.path_sort = p.sort;
