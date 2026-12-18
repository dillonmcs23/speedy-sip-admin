-- Repair emails. New reports are emailed to notify_settings.alert_to, but
-- while live is off (or a report is marked as a test) they go only to
-- test_to. The addresses are set in the database, not in this file.
alter table public.repairs
  add column is_test boolean not null default false,
  add column notified_at timestamptz;

create table public.notify_settings (
  id boolean primary key default true check (id),
  live boolean not null default false,
  test_to text[] not null default '{}',
  alert_to text[] not null default '{}',
  invoice_to text[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.notify_settings enable row level security;
create policy "Owners read email settings" on public.notify_settings for select to authenticated
  using ((select public.is_owner()));
create policy "Owners change email settings" on public.notify_settings for update to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));
insert into public.notify_settings default values;
