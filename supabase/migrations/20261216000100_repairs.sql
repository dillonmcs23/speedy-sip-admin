-- Repairs: a store reports something broken, the tech who covers that
-- district acknowledges it, plans the fix, logs hours and receipts, and marks
-- it fixed. Owners pay the tech from the Pay page.
-- Status: new -> ack (acknowledged) -> planned -> fixed.

create table public.repairs (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores (id),
  -- Key from the equipment list in src/lib/equipment.ts, or 'other'.
  item text not null,
  other_item text,
  problem text not null,
  urgency text not null default 'week' check (urgency in ('down', 'week', 'whenever')),
  photo_paths text[] not null default '{}',
  status text not null default 'new' check (status in ('new', 'ack', 'planned', 'fixed')),
  tech_id uuid references public.profiles (id) on delete set null,
  plan text,
  reported_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  ack_at timestamptz,
  fixed_at timestamptz,
  updated_at timestamptz not null default now()
);
create index repairs_store_idx on public.repairs (store_id, status);
create index repairs_tech_idx on public.repairs (tech_id);

-- New repairs go to the district's tech unless someone picked one.
create function private.route_repair()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.tech_id is null then
    select d.tech_id into new.tech_id
    from public.stores s join public.districts d on d.id = s.district_id
    where s.id = new.store_id;
  end if;
  return new;
end;
$$;
create trigger repairs_route before insert on public.repairs
  for each row execute function private.route_repair();

-- Stamps status times and keeps a history line for every change.
create table public.repair_events (
  id bigint generated always as identity primary key,
  repair_id uuid not null references public.repairs (id) on delete cascade,
  at timestamptz not null default now(),
  by uuid default auth.uid() references public.profiles (id) on delete set null,
  what text not null
);
create index repair_events_repair_idx on public.repair_events (repair_id);

create function private.track_repair()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.repair_events (repair_id, what) values (new.id, 'Reported');
    return new;
  end if;
  new.updated_at := now();
  if new.status is distinct from old.status then
    if new.status = 'ack' and new.ack_at is null then new.ack_at := now(); end if;
    if new.status = 'fixed' then new.fixed_at := now(); end if;
    if new.status <> 'fixed' then new.fixed_at := null; end if;
    insert into public.repair_events (repair_id, what)
    values (new.id, case new.status
      when 'ack' then 'Acknowledged'
      when 'planned' then 'Fix planned'
      when 'fixed' then 'Marked fixed'
      else 'Reopened' end);
  end if;
  if new.plan is distinct from old.plan and coalesce(new.plan, '') <> '' then
    insert into public.repair_events (repair_id, what) values (new.id, 'Plan: ' || left(new.plan, 200));
  end if;
  if new.tech_id is distinct from old.tech_id then
    insert into public.repair_events (repair_id, what) values (new.id, 'Reassigned');
  end if;
  return new;
end;
$$;
create trigger repairs_track_insert after insert on public.repairs
  for each row execute function private.track_repair();
create trigger repairs_track_update before update on public.repairs
  for each row execute function private.track_repair();

-- Hours and receipts the tech logs on a repair.
create table public.repair_work (
  id uuid primary key default gen_random_uuid(),
  repair_id uuid not null references public.repairs (id) on delete cascade,
  tech_id uuid not null default auth.uid() references public.profiles (id),
  work_date date not null default current_date,
  hours numeric(6, 2) not null default 0 check (hours >= 0),
  receipts numeric(10, 2) not null default 0 check (receipts >= 0),
  note text,
  receipt_paths text[] not null default '{}',
  -- Set when an owner records a payment that covers this line.
  payment_id uuid,
  paid_rate numeric(8, 2),
  created_at timestamptz not null default now()
);
create index repair_work_repair_idx on public.repair_work (repair_id);
create index repair_work_unpaid_idx on public.repair_work (tech_id) where payment_id is null;

-- Payments to a paid tech. Recording one marks their unpaid work as paid.
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  tech_id uuid not null references public.profiles (id),
  paid_on date not null default current_date,
  hours numeric(8, 2) not null,
  rate numeric(8, 2) not null,
  labor numeric(10, 2) not null,
  receipts numeric(10, 2) not null,
  total numeric(10, 2) not null,
  note text,
  recorded_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now()
);
alter table public.repair_work
  add constraint repair_work_payment_fkey foreign key (payment_id) references public.payments (id) on delete set null;

alter table public.repairs enable row level security;
alter table public.repair_events enable row level security;
alter table public.repair_work enable row level security;
alter table public.payments enable row level security;

-- Repairs: read and report at the stores you can see. Owners, DM, GM and
-- the tech can change them. Only owners delete.
create policy "Repairs read" on public.repairs for select to authenticated
  using ((select private.can_use('repairs')) and private.can_see_store(store_id));
create policy "Repairs report" on public.repairs for insert to authenticated
  with check (
    (select private.can_use('repairs')) and private.can_see_store(store_id)
    and reported_by = (select auth.uid()) and status = 'new'
  );
create policy "Repairs manage" on public.repairs for update to authenticated
  using ((select private.can_use('repairs')) and private.can_manage_store(store_id))
  with check ((select private.can_use('repairs')) and private.can_manage_store(store_id));
create policy "Owners delete repairs" on public.repairs for delete to authenticated
  using ((select public.is_owner()));

create policy "Repair history read" on public.repair_events for select to authenticated
  using (exists (
    select 1 from public.repairs r
    where r.id = repair_id and (select private.can_use('repairs')) and private.can_see_store(r.store_id)
  ));

-- Work and money: owners, and the tech for their own lines. Techs add and
-- fix their own unpaid lines; owners can fix anything.
create policy "Work read" on public.repair_work for select to authenticated
  using ((select public.is_owner()) or (tech_id = (select auth.uid()) and (select private.can_use('repairs'))));
create policy "Work add" on public.repair_work for insert to authenticated
  with check (
    payment_id is null
    and exists (select 1 from public.repairs r where r.id = repair_id and private.can_manage_store(r.store_id))
    and ((select public.is_owner()) or (tech_id = (select auth.uid()) and (select private.my_role()) = 'tech'))
  );
create policy "Work change" on public.repair_work for update to authenticated
  using ((select public.is_owner()) or (tech_id = (select auth.uid()) and payment_id is null))
  with check ((select public.is_owner()) or (tech_id = (select auth.uid()) and payment_id is null));
create policy "Work delete" on public.repair_work for delete to authenticated
  using ((select public.is_owner()) or (tech_id = (select auth.uid()) and payment_id is null));

create policy "Payments read" on public.payments for select to authenticated
  using ((select public.is_owner()) or tech_id = (select auth.uid()));

-- Owners record a payment: everything unpaid for that tech, at their rate.
-- Returns the payment id, or null if there was nothing to pay.
create function public.record_payment(p_tech uuid, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rate numeric;
  v_hours numeric;
  v_receipts numeric;
  v_id uuid;
begin
  if not public.is_owner() then
    raise exception 'Owners only';
  end if;
  select hourly_rate into v_rate from public.profiles where id = p_tech and is_paid;
  if v_rate is null then
    raise exception 'Set an hourly rate for this person first';
  end if;
  select coalesce(sum(hours), 0), coalesce(sum(receipts), 0) into v_hours, v_receipts
  from public.repair_work where tech_id = p_tech and payment_id is null;
  if v_hours = 0 and v_receipts = 0 then
    return null;
  end if;
  insert into public.payments (tech_id, hours, rate, labor, receipts, total, note)
  values (p_tech, v_hours, v_rate, round(v_hours * v_rate, 2), v_receipts, round(v_hours * v_rate, 2) + v_receipts, p_note)
  returning id into v_id;
  update public.repair_work set payment_id = v_id, paid_rate = v_rate
  where tech_id = p_tech and payment_id is null;
  return v_id;
end;
$$;
revoke execute on function public.record_payment(uuid, text) from public, anon;
grant execute on function public.record_payment(uuid, text) to authenticated;

-- Photos of broken things: <store id>/<file>. Anyone who can see the store.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('repair-photos', 'repair-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);

create policy "Repair photos read" on storage.objects for select to authenticated
  using (bucket_id = 'repair-photos' and private.can_see_store((storage.foldername(name))[1]));
create policy "Repair photos upload" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'repair-photos'
    and (select private.can_use('repairs'))
    and private.can_see_store((storage.foldername(name))[1])
  );

-- Receipt photos: <tech user id>/<file>. That tech and owners.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 15728640, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']);

create policy "Receipts read" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and ((select public.is_owner()) or (storage.foldername(name))[1] = (select auth.uid())::text));
create policy "Receipts upload" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'receipts'
    and (select private.can_use('repairs'))
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
