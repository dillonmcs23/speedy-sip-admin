-- Speedy Sip foundation, modeled on TCC Admin:
-- invite-only accounts, a profile per user with a role, owners need 2FA,
-- everyone else signs in with email + 6-digit PIN, and row-level security on
-- every table through a few helper functions.
--
-- Who sees which stores:
-- - owner: every store
-- - dm: every store in their district (profiles.district_id)
-- - gm, shift_lead, team_member: their own store (profiles.store_id)
-- - tech: every store in the districts routed to them (districts.tech_id),
--   plus their own district if set

create schema if not exists private;
grant usage on schema private to authenticated;

create type public.app_role as enum ('owner', 'dm', 'gm', 'shift_lead', 'team_member', 'tech');

-- Districts (Boise, Idaho Falls, Twin Falls) and stores.
create table public.districts (
  id text primary key,
  name text not null unique,
  sort int not null default 0,
  -- Who new repairs in this district go to. Set after people are added.
  tech_id uuid,
  created_at timestamptz not null default now()
);

create table public.stores (
  id text primary key,
  name text not null unique,
  district_id text not null references public.districts (id),
  -- False while a store is still being built.
  open boolean not null default true,
  address text,
  sort int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  role public.app_role not null default 'team_member',
  active boolean not null default true,
  -- App sections picked by an owner. Null means the defaults for the role.
  areas text[],
  job_title text,
  phone text,
  district_id text references public.districts (id),
  store_id text references public.stores (id),
  -- Only paid people show on the Pay page (today: Mark).
  is_paid boolean not null default false,
  hourly_rate numeric(8, 2),
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.districts
  add constraint districts_tech_id_fkey foreign key (tech_id) references public.profiles (id) on delete set null;

-- Emails that become owners the first time they sign in. Not readable from the app.
create table private.owner_emails (email text primary key);

alter table public.districts enable row level security;
alter table public.stores enable row level security;
alter table public.profiles enable row level security;

-- New users get a profile. Bootstrap owners become owners.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    lower(new.email),
    new.raw_user_meta_data ->> 'full_name',
    case when exists (select 1 from private.owner_emails o where o.email = lower(new.email))
      then 'owner'::public.app_role else 'team_member'::public.app_role end
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- The current user's role, or null if deactivated.
create function private.my_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where id = auth.uid() and active;
$$;

-- Owners need a 2FA code entered in the last 14 days. Everyone else just
-- needs to be signed in.
create function public.has_mfa()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(private.my_role() <> 'owner', false)
    or (
      coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      and exists (
        select 1
        from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) as m
        where m ->> 'method' = 'totp'
          and (m ->> 'timestamp')::bigint > extract(epoch from now())::bigint - 14 * 86400
      )
    );
$$;

create function public.is_owner()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(private.my_role() = 'owner', false) and public.has_mfa();
$$;

-- Default app sections per role. Keep in sync with ROLE_AREAS in src/lib/roles.ts.
create function private.role_default_areas(r public.app_role)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case r
    when 'owner' then array['home', 'repairs', 'pay', 'checklists', 'schedule', 'inventory', 'training', 'announcements', 'numbers', 'stores', 'team']
    when 'dm' then array['home', 'repairs', 'checklists', 'schedule', 'inventory', 'training', 'announcements', 'numbers']
    when 'gm' then array['home', 'repairs', 'checklists', 'schedule', 'inventory', 'training', 'announcements', 'numbers']
    when 'shift_lead' then array['home', 'repairs', 'checklists', 'inventory', 'training', 'announcements']
    when 'tech' then array['home', 'repairs']
    else array['home', 'repairs', 'checklists', 'training', 'announcements']
  end;
$$;

create function private.can_use(area text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_mfa() and exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.active
      and (p.role = 'owner' or area = any (coalesce(p.areas, private.role_default_areas(p.role))))
  );
$$;

-- True when the signed-in person may see this store.
create function private.can_see_store(s text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_mfa() and exists (
    select 1
    from public.profiles p
    join public.stores st on st.id = s
    left join public.districts d on d.id = st.district_id
    where p.id = auth.uid()
      and p.active
      and (
        p.role = 'owner'
        or (p.role = 'dm' and p.district_id = st.district_id)
        or (p.role in ('gm', 'shift_lead', 'team_member') and p.store_id = st.id)
        or (p.role = 'tech' and (d.tech_id = p.id or p.district_id = st.district_id))
      )
  );
$$;

-- True when the signed-in person can work repairs at this store:
-- acknowledge, plan, assign and mark fixed. Owners, the store's DM and GM,
-- and the tech who covers it.
create function private.can_manage_store(s text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_see_store(s) and coalesce(private.my_role() in ('owner', 'dm', 'gm', 'tech'), false);
$$;

revoke execute on function private.my_role() from public, anon;
revoke execute on function public.has_mfa() from public, anon;
revoke execute on function public.is_owner() from public, anon;
revoke execute on function private.role_default_areas(public.app_role) from public, anon;
revoke execute on function private.can_use(text) from public, anon;
revoke execute on function private.can_see_store(text) from public, anon;
revoke execute on function private.can_manage_store(text) from public, anon;
grant execute on function private.my_role() to authenticated;
grant execute on function public.has_mfa() to authenticated;
grant execute on function public.is_owner() to authenticated;
grant execute on function private.role_default_areas(public.app_role) to authenticated;
grant execute on function private.can_use(text) to authenticated;
grant execute on function private.can_see_store(text) to authenticated;
grant execute on function private.can_manage_store(text) to authenticated;

-- Profiles: read your own, owners read all. Only owners change them.
create policy "Read own profile or all as owner"
  on public.profiles for select to authenticated
  using ((select public.has_mfa()) and (id = (select auth.uid()) or (select public.is_owner())));
create policy "Owners update profiles"
  on public.profiles for update to authenticated
  using ((select public.is_owner()))
  with check ((select public.is_owner()));

-- Names only, so pages can show who reported or fixed something.
create function public.team_names()
returns table (id uuid, name text, role public.app_role)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, coalesce(nullif(p.full_name, ''), split_part(p.email, '@', 1)), p.role
  from public.profiles p
  where public.has_mfa() and private.my_role() is not null;
$$;
revoke execute on function public.team_names() from public, anon;
grant execute on function public.team_names() to authenticated;

-- Last time each person opened the app, for the Team page.
create function public.mark_seen()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles
  set last_seen_at = now()
  where id = auth.uid()
    and (last_seen_at is null or last_seen_at < now() - interval '10 minutes');
$$;
revoke execute on function public.mark_seen() from public, anon;
grant execute on function public.mark_seen() to authenticated;

-- Districts and stores: everyone signed in can read; owners change them.
create policy "Signed in read districts" on public.districts for select to authenticated
  using ((select public.has_mfa()) and (select private.my_role()) is not null);
create policy "Owners change districts" on public.districts for all to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));
create policy "Signed in read stores" on public.stores for select to authenticated
  using ((select public.has_mfa()) and (select private.my_role()) is not null);
create policy "Owners change stores" on public.stores for all to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));

insert into public.districts (id, name, sort) values
  ('boise', 'Boise', 1),
  ('idaho-falls', 'Idaho Falls', 2),
  ('twin-falls', 'Twin Falls', 3);

insert into public.stores (id, name, district_id, open, sort) values
  ('nampa', 'Swig Nampa', 'boise', true, 1),
  ('chinden', 'Swig Chinden', 'boise', true, 2),
  ('garden-city', 'Swig Garden City', 'boise', true, 3),
  ('cherry-crossing', 'Swig Cherry Crossing', 'boise', true, 4),
  ('ten-mile', 'Swig Ten Mile', 'boise', true, 5),
  ('eagle', 'Swig Eagle', 'boise', true, 6),
  ('ammon', 'Swig Ammon', 'idaho-falls', true, 10),
  ('rexburg', 'Swig Rexburg', 'idaho-falls', true, 11),
  ('if-utah-ave', 'Swig Idaho Falls Utah Ave', 'idaho-falls', false, 12),
  ('if-west', 'Swig Idaho Falls West', 'idaho-falls', false, 13),
  ('foothills', 'Swig Foothills', 'idaho-falls', false, 14),
  ('twin-falls', 'Swig Twin Falls', 'twin-falls', true, 20);
