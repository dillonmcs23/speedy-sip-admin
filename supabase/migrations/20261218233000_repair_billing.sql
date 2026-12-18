-- Repair billing, version 2:
--  * receipts on the tech's own card (paid back) vs a company card (cost only)
--  * a per-job hourly rate an owner can set
--  * mileage at a rate owners set (IRS 2026: $0.76 from July 1)
--  * invoices wait for an owner (Dillon or Jim) to approve before AP gets them
--  * an after photo is needed to mark a repair fixed
--  * a monthly repair-spend email (pg_cron -> edge function repair-report)

-- Work lines
alter table public.repair_work
  add column company_receipts numeric(10, 2) not null default 0 check (company_receipts >= 0),
  add column miles numeric(8, 1) not null default 0 check (miles >= 0);
comment on column public.repair_work.receipts is 'Paid on the tech''s own card: paid back on the invoice.';
comment on column public.repair_work.company_receipts is 'Paid on a company card: repair cost only, not paid to the tech.';

-- Repairs: per-job rate and after photos
alter table public.repairs
  add column rate_override numeric(8, 2) check (rate_override >= 0),
  add column fixed_photo_paths text[] not null default '{}';

create function private.guard_repair_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if new.rate_override is distinct from (case when tg_op = 'UPDATE' then old.rate_override end)
     and not public.is_owner() then
    raise exception 'Only an owner can change the rate for a job';
  end if;
  if new.status = 'fixed' and (tg_op = 'INSERT' or old.status <> 'fixed')
     and coalesce(array_length(new.fixed_photo_paths, 1), 0) = 0 then
    raise exception 'Add an after photo to mark it fixed';
  end if;
  return new;
end;
$$;
create trigger repairs_guard before insert or update on public.repairs
  for each row execute function private.guard_repair_change();

-- Settings
alter table public.notify_settings
  add column approve_to text[] not null default '{}',
  add column report_to text[] not null default '{}',
  add column mileage_rate numeric(6, 3) not null default 0.76 check (mileage_rate >= 0);

-- Invoices: pending -> approved (emailed to AP) -> paid, or returned to the tech.
alter table public.invoices
  add column repair_id uuid references public.repairs (id) on delete set null,
  add column company_receipts numeric(10, 2) not null default 0,
  add column miles numeric(8, 1) not null default 0,
  add column mileage_rate numeric(6, 3) not null default 0,
  add column mileage numeric(10, 2) not null default 0,
  add column approved_at timestamptz,
  add column approved_by uuid references public.profiles (id),
  add column returned_reason text;
alter table public.invoices drop constraint invoices_status_check;
alter table public.invoices add constraint invoices_status_check check (status in ('pending', 'approved', 'paid', 'returned'));
alter table public.invoices alter column status set default 'pending';

-- The old bundle-everything function is replaced by create_repair_invoice.
revoke execute on function public.create_invoice(uuid, text) from authenticated;

-- Bundle unbilled work into one invoice that waits for approval: everything
-- for the tech, or one repair when p_repair is given. Hours bill at the job's
-- rate if an owner set one, else the tech's rate. Total = labor + own-card
-- receipts + miles x mileage rate. Company-card receipts are listed only.
create function public.create_repair_invoice(p_tech uuid default null, p_note text default null, p_repair uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tech uuid := coalesce(p_tech, auth.uid());
  v_rate numeric;
  v_mrate numeric;
  v_hours numeric;
  v_labor numeric;
  v_receipts numeric;
  v_company numeric;
  v_miles numeric;
  v_id uuid;
begin
  if v_tech <> auth.uid() and not public.is_owner() then
    raise exception 'Only the tech or an owner can make this invoice';
  end if;
  select hourly_rate into v_rate from public.profiles where id = v_tech and is_paid and active;
  if v_rate is null then
    raise exception 'An owner needs to set the hourly rate on the Team page first';
  end if;
  select mileage_rate into v_mrate from public.notify_settings;
  select coalesce(sum(w.hours), 0),
         coalesce(sum(round(w.hours * coalesce(r.rate_override, v_rate), 2)), 0),
         coalesce(sum(w.receipts), 0),
         coalesce(sum(w.company_receipts), 0),
         coalesce(sum(w.miles), 0)
    into v_hours, v_labor, v_receipts, v_company, v_miles
  from public.repair_work w join public.repairs r on r.id = w.repair_id
  where w.tech_id = v_tech and w.invoice_id is null and w.payment_id is null
    and (p_repair is null or w.repair_id = p_repair);
  if v_hours = 0 and v_receipts = 0 and v_company = 0 and v_miles = 0 then
    return null;
  end if;
  if p_repair is not null then
    select coalesce(rate_override, v_rate) into v_rate from public.repairs where id = p_repair;
  end if;
  insert into public.invoices (tech_id, repair_id, status, hours, rate, labor, receipts, company_receipts, miles, mileage_rate, mileage, total, note)
  values (v_tech, p_repair, 'pending', v_hours, v_rate, v_labor, v_receipts, v_company, v_miles, coalesce(v_mrate, 0),
          round(v_miles * coalesce(v_mrate, 0), 2), v_labor + v_receipts + round(v_miles * coalesce(v_mrate, 0), 2), nullif(trim(p_note), ''))
  returning id into v_id;
  update public.repair_work w
  set invoice_id = v_id, paid_rate = coalesce(r.rate_override, (select hourly_rate from public.profiles where id = v_tech))
  from public.repairs r
  where r.id = w.repair_id and w.tech_id = v_tech and w.invoice_id is null and w.payment_id is null
    and (p_repair is null or w.repair_id = p_repair);
  return v_id;
end;
$$;
revoke execute on function public.create_repair_invoice(uuid, text, uuid) from public, anon;
grant execute on function public.create_repair_invoice(uuid, text, uuid) to authenticated;

-- Owners approve (then it is emailed to AP) or send it back to the tech,
-- which frees the lines to be fixed and billed again.
create function public.review_invoice(p_invoice uuid, p_approve boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_owner() then
    raise exception 'Only an owner can approve invoices';
  end if;
  if not exists (select 1 from public.invoices where id = p_invoice and status = 'pending') then
    raise exception 'That invoice is not waiting for approval';
  end if;
  if p_approve then
    update public.invoices set status = 'approved', approved_at = now(), approved_by = auth.uid() where id = p_invoice;
  else
    update public.invoices set status = 'returned', returned_reason = nullif(trim(p_reason), '') where id = p_invoice;
    update public.repair_work set invoice_id = null, paid_rate = null where invoice_id = p_invoice;
  end if;
end;
$$;
revoke execute on function public.review_invoice(uuid, boolean, text) from public, anon;
grant execute on function public.review_invoice(uuid, boolean, text) to authenticated;

-- Mark paid only after approval.
create or replace function public.set_invoice_paid(p_invoice uuid, p_paid boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_owner() then
    raise exception 'Owners only';
  end if;
  update public.invoices
  set status = case when p_paid then 'paid' else 'approved' end,
      paid_at = case when p_paid then now() end,
      paid_by = case when p_paid then auth.uid() end
  where id = p_invoice and status in ('approved', 'paid');
end;
$$;

-- Monthly report: pg_cron calls the repair-report edge function with a
-- random secret kept in Vault; the function checks it with cron_secret_ok.
create extension if not exists pg_net;
create extension if not exists pg_cron;
select vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'repair_report_secret', 'Checks that monthly repair report calls come from pg_cron');

create function public.cron_secret_ok(p_secret text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'repair_report_secret' and decrypted_secret = p_secret);
$$;
revoke execute on function public.cron_secret_ok(text) from public, anon, authenticated;
grant execute on function public.cron_secret_ok(text) to service_role;

-- 1st of each month at 15:00 UTC (8 AM Denver in winter, 9 AM in summer).
select cron.schedule('monthly-repair-report', '0 15 1 * *', $cron$
  select net.http_post(
    url := 'https://zgivkipogqyozdsooccj.supabase.co/functions/v1/repair-report',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'repair_report_secret')),
    body := '{}'::jsonb
  );
$cron$);
