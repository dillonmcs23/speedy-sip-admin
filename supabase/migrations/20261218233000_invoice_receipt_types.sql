-- Receipts paid on a company card (tracked as repair cost, not paid back),
-- a per-job rate an owner can set, and one invoice per repair.

alter table public.repair_work
  add column company_receipts numeric(10, 2) not null default 0 check (company_receipts >= 0);
comment on column public.repair_work.receipts is 'Paid on the tech''s own card: paid back on the invoice.';
comment on column public.repair_work.company_receipts is 'Paid on a company card: repair cost only, not paid to the tech.';

alter table public.repairs add column rate_override numeric(8, 2) check (rate_override >= 0);
comment on column public.repairs.rate_override is 'Hourly rate for this job when it differs from the tech''s normal rate. Owners only.';

alter table public.invoices
  add column repair_id uuid references public.repairs (id) on delete set null,
  add column company_receipts numeric(10, 2) not null default 0;

-- Only owners may set or change a job's rate.
create function private.guard_rate_override()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.rate_override is distinct from (case when tg_op = 'UPDATE' then old.rate_override end)
     and auth.uid() is not null and not public.is_owner() then
    raise exception 'Only an owner can change the rate for a job';
  end if;
  return new;
end;
$$;
create trigger repairs_guard_rate before insert or update on public.repairs
  for each row execute function private.guard_rate_override();

drop function public.create_invoice(uuid, text);

-- Bundle unbilled work into one invoice: everything for the tech, or only one
-- repair when p_repair is given. Hours are billed at the job's rate if an
-- owner set one, else the tech's normal rate. Only personal-card receipts are
-- added to the total. Returns the invoice id, or null if nothing to bill.
create function public.create_invoice(p_tech uuid default null, p_note text default null, p_repair uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tech uuid := coalesce(p_tech, auth.uid());
  v_rate numeric;
  v_hours numeric;
  v_labor numeric;
  v_receipts numeric;
  v_company numeric;
  v_id uuid;
begin
  if v_tech <> auth.uid() and not public.is_owner() then
    raise exception 'Only the tech or an owner can send this invoice';
  end if;
  select hourly_rate into v_rate from public.profiles where id = v_tech and is_paid and active;
  if v_rate is null then
    raise exception 'An owner needs to set the hourly rate on the Team page first';
  end if;
  select coalesce(sum(w.hours), 0),
         coalesce(sum(round(w.hours * coalesce(r.rate_override, v_rate), 2)), 0),
         coalesce(sum(w.receipts), 0),
         coalesce(sum(w.company_receipts), 0)
    into v_hours, v_labor, v_receipts, v_company
  from public.repair_work w join public.repairs r on r.id = w.repair_id
  where w.tech_id = v_tech and w.invoice_id is null and w.payment_id is null
    and (p_repair is null or w.repair_id = p_repair);
  if v_hours = 0 and v_receipts = 0 and v_company = 0 then
    return null;
  end if;
  if p_repair is not null then
    select coalesce(rate_override, v_rate) into v_rate from public.repairs where id = p_repair;
  end if;
  insert into public.invoices (tech_id, repair_id, hours, rate, labor, receipts, company_receipts, total, note)
  values (v_tech, p_repair, v_hours, v_rate, v_labor, v_receipts, v_company, v_labor + v_receipts, nullif(trim(p_note), ''))
  returning id into v_id;
  update public.repair_work w set invoice_id = v_id, paid_rate = coalesce(r.rate_override, (select hourly_rate from public.profiles where id = v_tech))
  from public.repairs r
  where r.id = w.repair_id and w.tech_id = v_tech and w.invoice_id is null and w.payment_id is null
    and (p_repair is null or w.repair_id = p_repair);
  return v_id;
end;
$$;
revoke execute on function public.create_invoice(uuid, text, uuid) from public, anon;
grant execute on function public.create_invoice(uuid, text, uuid) to authenticated;
