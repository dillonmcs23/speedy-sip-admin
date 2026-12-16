-- Store numbers: weekly sales and labor per store, goals, and repair spend.
-- Speedy Sip, LLC proprietary and confidential.
--
-- Who sees what (enforced here, not just in the app):
--   read   : anyone with the 'numbers' area, for stores they can see
--            (owner all, DM their district, GM their store)
--   enter  : owner, DM or GM for a store they can see
--   goals  : owners set them; everyone with 'numbers' reads them for their stores
--   repair spend: through public.numbers_repair_spend(), which checks the same
--            rules, because repair_work itself is owners + tech only.

-- One row per store per week. Weeks start on Monday.
create table public.store_weekly_numbers (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores (id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  net_sales numeric(12, 2) not null default 0 check (net_sales >= 0),
  transactions integer check (transactions >= 0),
  labor_hours numeric(8, 2) check (labor_hours >= 0),
  labor_cost numeric(12, 2) check (labor_cost >= 0),
  source text not null default 'manual' check (source in ('manual', 'csv', 'import')),
  note text,
  entered_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, week_start)
);
create index store_weekly_numbers_week_idx on public.store_weekly_numbers (week_start);

-- Goals per store. The newest row on or before a week applies to that week.
create table public.store_goals (
  store_id text not null references public.stores (id) on delete cascade,
  effective_from date not null check (extract(isodow from effective_from) = 1),
  weekly_sales_goal numeric(12, 2) check (weekly_sales_goal >= 0),
  labor_pct_target numeric(5, 2) check (labor_pct_target >= 0 and labor_pct_target <= 100),
  set_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  primary key (store_id, effective_from)
);

-- Keep updated_at and entered_by honest on edits.
create function private.numbers_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.entered_by := coalesce(auth.uid(), new.entered_by);
  return new;
end;
$$;
create trigger store_weekly_numbers_touch before update on public.store_weekly_numbers
  for each row execute function private.numbers_touch();

-- True when the caller may enter numbers for this store.
create function private.can_enter_numbers(s text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_use('numbers')
    and private.can_see_store(s)
    and coalesce(private.my_role() in ('owner', 'dm', 'gm'), false);
$$;
revoke execute on function private.can_enter_numbers(text) from public, anon;
grant execute on function private.can_enter_numbers(text) to authenticated;

alter table public.store_weekly_numbers enable row level security;
alter table public.store_goals enable row level security;

create policy "Numbers read" on public.store_weekly_numbers for select to authenticated
  using ((select private.can_use('numbers')) and private.can_see_store(store_id));
create policy "Numbers add" on public.store_weekly_numbers for insert to authenticated
  with check (private.can_enter_numbers(store_id) and entered_by = (select auth.uid()));
create policy "Numbers change" on public.store_weekly_numbers for update to authenticated
  using (private.can_enter_numbers(store_id))
  with check (private.can_enter_numbers(store_id));
create policy "Owners delete numbers" on public.store_weekly_numbers for delete to authenticated
  using ((select public.is_owner()));

create policy "Goals read" on public.store_goals for select to authenticated
  using ((select private.can_use('numbers')) and private.can_see_store(store_id));
create policy "Owners add goals" on public.store_goals for insert to authenticated
  with check ((select public.is_owner()));
create policy "Owners change goals" on public.store_goals for update to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));
create policy "Owners delete goals" on public.store_goals for delete to authenticated
  using ((select public.is_owner()));

grant select, insert, update, delete on public.store_weekly_numbers to authenticated;
grant select, insert, update, delete on public.store_goals to authenticated;

-- Repair spend per store per week (Monday start), for the stores the caller
-- can see. Spend = hours * (paid rate, or the tech's current rate) + receipts.
create function public.numbers_repair_spend(p_from date, p_to date)
returns table (store_id text, week_start date, spend numeric, hours numeric, receipts numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select r.store_id,
         date_trunc('week', w.work_date)::date as week_start,
         sum(w.hours * coalesce(w.paid_rate, p.hourly_rate, 0) + w.receipts) as spend,
         sum(w.hours) as hours,
         sum(w.receipts) as receipts
  from public.repair_work w
  join public.repairs r on r.id = w.repair_id
  left join public.profiles p on p.id = w.tech_id
  where w.work_date between p_from and p_to
    and private.can_use('numbers')
    and private.can_see_store(r.store_id)
  group by r.store_id, date_trunc('week', w.work_date)::date;
$$;
revoke execute on function public.numbers_repair_spend(date, date) from public, anon;
grant execute on function public.numbers_repair_spend(date, date) to authenticated;
