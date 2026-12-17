-- Store numbers, part 2: monthly financials and checks against corporate apps.
-- Speedy Sip, LLC proprietary and confidential.
--
-- Our books: the CPA's monthly income statement and balance sheet per store.
-- Corporate figures: Crisp net sales, the Altametrics Inventory Summary
-- report, and Swig IQ labor %. The app compares them each month and flags
-- stores that don't match. Owners only: this is profit and balance sheet data.

-- How each outside system names our stores.
create table public.numbers_store_codes (
  store_id text primary key references public.stores (id) on delete cascade,
  -- The CPA's store number, e.g. '701' (Nampa).
  books_code text unique,
  -- Altametrics Site ID, e.g. '900002' (Nampa).
  alta_site_id text unique,
  updated_at timestamptz not null default now()
);

-- Known codes from the November 2026 files. Only stores that exist are added.
-- 708 "Bridges at Lakemoor" is assumed to be Eagle; owners can change it.
insert into public.numbers_store_codes (store_id, books_code, alta_site_id)
select v.store_id, v.books_code, v.alta_site_id
from (values
  ('nampa', '701', '900002'),
  ('twin-falls', '702', '900003'),
  ('garden-city', '703', '900007'),
  ('chinden', '704', '900015'),
  ('cherry-crossing', '705', '900020'),
  ('rexburg', '706', '900037'),
  ('ten-mile', '707', '900069'),
  ('eagle', '708', '900041'),
  ('ammon', '709', '900100')
) as v (store_id, books_code, alta_site_id)
join public.stores s on s.id = v.store_id
on conflict (store_id) do nothing;

-- One store's month from our books. month = first day of the month.
create table public.store_month_books (
  store_id text not null references public.stores (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  net_revenue numeric(12, 2),
  cogs numeric(12, 2),
  labor numeric(12, 2),
  occupancy numeric(12, 2),
  card_fees numeric(12, 2),
  other_expenses numeric(12, 2),
  total_expenses numeric(12, 2),
  slebitda numeric(12, 2),
  net_income numeric(12, 2),
  py_net_revenue numeric(12, 2),
  py_net_income numeric(12, 2),
  ytd_net_revenue numeric(14, 2),
  ytd_net_income numeric(14, 2),
  inventory_end numeric(12, 2),
  cash_end numeric(12, 2),
  -- Every P&L line as the CPA wrote it: { "Labor": {"mtd": .., "py": .., "ytd": .., "pytd": ..}, ... }
  lines jsonb not null default '{}',
  source_file text,
  uploaded_by uuid not null default auth.uid() references public.profiles (id),
  updated_at timestamptz not null default now(),
  primary key (store_id, month)
);

-- One store's month as the corporate apps report it. Each column is
-- optional, so owners can fill in what they have.
create table public.store_month_corporate (
  store_id text not null references public.stores (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  crisp_net_sales numeric(12, 2),
  alta_net_sales numeric(12, 2),
  alta_opening numeric(12, 2),
  alta_deliveries numeric(12, 2),
  alta_transfer_in numeric(12, 2),
  alta_transfer_out numeric(12, 2),
  alta_actual_usage numeric(12, 2),
  alta_closing numeric(12, 2),
  alta_status text,
  -- Sum of the month's finalized vendor invoices, to check Altametrics deliveries.
  invoice_total numeric(12, 2),
  -- Swig IQ hourly labor %, as a percent (e.g. 21.5).
  swigiq_labor_pct numeric(5, 2),
  note text,
  updated_by uuid not null default auth.uid() references public.profiles (id),
  updated_at timestamptz not null default now(),
  primary key (store_id, month)
);

-- Limits for the red flags. One row.
create table public.numbers_check_settings (
  id boolean primary key default true check (id),
  sales_tolerance_pct numeric(5, 2) not null default 2,
  dollars_tolerance numeric(10, 2) not null default 50,
  cogs_goal_pct numeric(5, 2) not null default 33,
  updated_at timestamptz not null default now()
);
insert into public.numbers_check_settings (id) values (true) on conflict do nothing;

create function private.numbers_fin_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger store_month_books_touch before update on public.store_month_books
  for each row execute function private.numbers_fin_touch();
create trigger store_month_corporate_touch before update on public.store_month_corporate
  for each row execute function private.numbers_fin_touch();
create trigger numbers_store_codes_touch before update on public.numbers_store_codes
  for each row execute function private.numbers_fin_touch();
create trigger numbers_check_settings_touch before update on public.numbers_check_settings
  for each row execute function private.numbers_fin_touch();

alter table public.numbers_store_codes enable row level security;
alter table public.store_month_books enable row level security;
alter table public.store_month_corporate enable row level security;
alter table public.numbers_check_settings enable row level security;

-- Owners only, for reading and writing.
create policy "Owners manage store codes" on public.numbers_store_codes for all to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));
create policy "Owners manage books" on public.store_month_books for all to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));
create policy "Owners manage corporate figures" on public.store_month_corporate for all to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));
create policy "Owners read check settings" on public.numbers_check_settings for select to authenticated
  using ((select public.is_owner()));
create policy "Owners change check settings" on public.numbers_check_settings for update to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));

grant select, insert, update, delete on public.numbers_store_codes to authenticated;
grant select, insert, update, delete on public.store_month_books to authenticated;
grant select, insert, update, delete on public.store_month_corporate to authenticated;
grant select, update on public.numbers_check_settings to authenticated;
