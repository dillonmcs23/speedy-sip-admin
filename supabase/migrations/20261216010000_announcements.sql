-- Announcements: owners, DMs and GMs post to the people who need them, and
-- see who has read each post.
--
-- Audience: target_districts, target_stores and target_roles. Empty district
-- and store lists mean every store; an empty role list means every role.
-- A person is in the audience when their role matches and their store (or
-- district, for DMs and techs) is targeted.
--
-- Who can post to whom:
-- - owner: anyone
-- - dm: only their own district, or stores in it
-- - gm: only their own store
-- - shift_lead, team_member, tech: read only

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 140),
  body text not null default '',
  priority text not null default 'normal' check (priority in ('normal', 'important', 'urgent')),
  pinned boolean not null default false,
  -- Ask people to tap "I've read this" (policy or recipe changes).
  requires_ack boolean not null default false,
  target_districts text[] not null default '{}',
  target_stores text[] not null default '{}',
  target_roles public.app_role[] not null default '{}',
  publish_at timestamptz not null default now(),
  expires_at timestamptz,
  author_id uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_at is null or expires_at > publish_at)
);
create index announcements_live_idx on public.announcements (publish_at desc);
create index announcements_author_idx on public.announcements (author_id);

create table public.announcement_reads (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  person_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  read_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  primary key (announcement_id, person_id)
);
create index announcement_reads_person_idx on public.announcement_reads (person_id);

alter table public.announcements enable row level security;
alter table public.announcement_reads enable row level security;

-- Target ids must be real districts and stores.
create function private.check_announcement_targets()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from unnest(new.target_districts) t where t not in (select id from public.districts)) then
    raise exception 'Unknown district in audience';
  end if;
  if exists (select 1 from unnest(new.target_stores) t where t not in (select id from public.stores)) then
    raise exception 'Unknown store in audience';
  end if;
  if tg_op = 'UPDATE' then
    new.author_id := old.author_id;
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;
  return new;
end;
$$;
create trigger announcements_targets before insert or update on public.announcements
  for each row execute function private.check_announcement_targets();

-- True when person pid is in this audience.
create function private.in_audience(pid uuid, roles public.app_role[], dists text[], stos text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    left join public.stores ps on ps.id = p.store_id
    where p.id = pid
      and p.active
      and (cardinality(roles) = 0 or p.role = any (roles))
      and (
        (cardinality(dists) = 0 and cardinality(stos) = 0)
        or p.store_id = any (stos)
        or coalesce(p.district_id, ps.district_id) = any (dists)
        or (p.role = 'tech' and exists (
          select 1 from public.districts d where d.id = any (dists) and d.tech_id = p.id
        ))
      )
  );
$$;

-- True when the signed-in person may post to (and manage posts for) this audience.
create function private.can_post_to(dists text[], stos text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_owner() or coalesce((
    select
      public.has_mfa()
      and cardinality(dists) + cardinality(stos) > 0
      and case p.role
        when 'dm' then
          p.district_id is not null
          and not exists (select 1 from unnest(dists) d where d is distinct from p.district_id)
          and not exists (
            select 1 from unnest(stos) s
            left join public.stores st on st.id = s
            where st.district_id is distinct from p.district_id
          )
        when 'gm' then
          p.store_id is not null
          and cardinality(dists) = 0
          and not exists (select 1 from unnest(stos) s where s is distinct from p.store_id)
        else false
      end
    from public.profiles p
    where p.id = auth.uid() and p.active
  ), false);
$$;

-- True when the signed-in person can see this post: they wrote it, they can
-- manage its audience, or it is live and meant for them.
create function private.can_see_announcement(aid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_use('announcements') and exists (
    select 1 from public.announcements a
    where a.id = aid
      and (
        a.author_id = auth.uid()
        or private.can_post_to(a.target_districts, a.target_stores)
        or (
          a.publish_at <= now()
          and (a.expires_at is null or a.expires_at > now())
          and private.in_audience(auth.uid(), a.target_roles, a.target_districts, a.target_stores)
        )
      )
  );
$$;

revoke execute on function private.check_announcement_targets() from public, anon, authenticated;
revoke execute on function private.in_audience(uuid, public.app_role[], text[], text[]) from public, anon;
revoke execute on function private.can_post_to(text[], text[]) from public, anon;
revoke execute on function private.can_see_announcement(uuid) from public, anon;
grant execute on function private.in_audience(uuid, public.app_role[], text[], text[]) to authenticated;
grant execute on function private.can_post_to(text[], text[]) to authenticated;
grant execute on function private.can_see_announcement(uuid) to authenticated;

create policy "Announcements read" on public.announcements for select to authenticated
  using (private.can_see_announcement(id));
create policy "Announcements post" on public.announcements for insert to authenticated
  with check (
    (select private.can_use('announcements'))
    and author_id = (select auth.uid())
    and private.can_post_to(target_districts, target_stores)
  );
create policy "Announcements edit" on public.announcements for update to authenticated
  using (
    (select private.can_use('announcements'))
    and (author_id = (select auth.uid()) or (select public.is_owner()))
  )
  with check (private.can_post_to(target_districts, target_stores));
create policy "Announcements delete" on public.announcements for delete to authenticated
  using (
    (select private.can_use('announcements'))
    and (author_id = (select auth.uid()) or (select public.is_owner()))
  );

-- Your own read rows only. Writes go through mark_announcement_read().
create policy "Own announcement reads" on public.announcement_reads for select to authenticated
  using ((select public.has_mfa()) and person_id = (select auth.uid()));

-- Marks a post read, and acknowledged when ack is true. Keeps the first times.
create function public.mark_announcement_read(aid uuid, ack boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.can_see_announcement(aid) then
    raise exception 'Not found';
  end if;
  insert into public.announcement_reads (announcement_id, person_id, acknowledged_at)
  values (aid, auth.uid(), case when ack then now() end)
  on conflict (announcement_id, person_id) do update
    set acknowledged_at = coalesce(public.announcement_reads.acknowledged_at, excluded.acknowledged_at);
end;
$$;

-- Live posts meant for the signed-in person (and their own), with their read state.
create function public.announcement_feed()
returns table (
  id uuid, title text, body text, priority text, pinned boolean, requires_ack boolean,
  publish_at timestamptz, expires_at timestamptz, author_id uuid,
  read_at timestamptz, acknowledged_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.title, a.body, a.priority, a.pinned, a.requires_ack,
    a.publish_at, a.expires_at, a.author_id, r.read_at, r.acknowledged_at
  from public.announcements a
  left join public.announcement_reads r on r.announcement_id = a.id and r.person_id = auth.uid()
  where private.can_use('announcements')
    and a.publish_at <= now()
    and (a.expires_at is null or a.expires_at > now())
    and (
      a.author_id = auth.uid()
      or private.in_audience(auth.uid(), a.target_roles, a.target_districts, a.target_stores)
    )
  order by a.pinned desc, a.publish_at desc
  limit 200;
$$;

-- Posts the signed-in person wrote or can manage, with read counts.
create function public.announcement_manage()
returns table (
  id uuid, title text, priority text, pinned boolean, requires_ack boolean,
  target_districts text[], target_stores text[], target_roles public.app_role[],
  publish_at timestamptz, expires_at timestamptz, author_id uuid,
  audience int, read int, acknowledged int
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.title, a.priority, a.pinned, a.requires_ack,
    a.target_districts, a.target_stores, a.target_roles,
    a.publish_at, a.expires_at, a.author_id,
    c.audience, c.read, c.acknowledged
  from public.announcements a
  cross join lateral (
    select
      count(*)::int as audience,
      count(r.read_at)::int as read,
      count(r.acknowledged_at)::int as acknowledged
    from public.profiles p
    left join public.announcement_reads r on r.announcement_id = a.id and r.person_id = p.id
    where p.id <> a.author_id
      and private.in_audience(p.id, a.target_roles, a.target_districts, a.target_stores)
  ) c
  where private.can_use('announcements')
    and (a.author_id = auth.uid() or private.can_post_to(a.target_districts, a.target_stores))
  order by a.publish_at desc
  limit 200;
$$;

-- Who has and hasn't read one post. Only for its author and people who manage its audience.
create function public.announcement_receipts(aid uuid)
returns table (
  person_id uuid, name text, role public.app_role, store_id text, district_id text,
  read_at timestamptz, acknowledged_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, coalesce(nullif(p.full_name, ''), split_part(p.email, '@', 1)), p.role,
    p.store_id, coalesce(p.district_id, ps.district_id), r.read_at, r.acknowledged_at
  from public.announcements a
  join public.profiles p
    on p.id <> a.author_id
    and private.in_audience(p.id, a.target_roles, a.target_districts, a.target_stores)
  left join public.stores ps on ps.id = p.store_id
  left join public.announcement_reads r on r.announcement_id = a.id and r.person_id = p.id
  where a.id = aid
    and private.can_use('announcements')
    and (a.author_id = auth.uid() or private.can_post_to(a.target_districts, a.target_stores))
  order by r.read_at nulls first, 2;
$$;

revoke execute on function public.mark_announcement_read(uuid, boolean) from public, anon;
revoke execute on function public.announcement_feed() from public, anon;
revoke execute on function public.announcement_manage() from public, anon;
revoke execute on function public.announcement_receipts(uuid) from public, anon;
grant execute on function public.mark_announcement_read(uuid, boolean) to authenticated;
grant execute on function public.announcement_feed() to authenticated;
grant execute on function public.announcement_manage() to authenticated;
grant execute on function public.announcement_receipts(uuid) to authenticated;
