-- Invoices for paid repair techs (Mark). The tech logs hours and receipts on
-- each repair, then sends everything not yet billed as one invoice. The
-- invoice is emailed to notify_settings.invoice_to (AP). An owner marks it
-- paid. Billed lines are locked.

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  number integer generated always as identity unique,
  tech_id uuid not null references public.profiles (id),
  hours numeric(8, 2) not null,
  rate numeric(8, 2) not null,
  labor numeric(10, 2) not null,
  receipts numeric(10, 2) not null,
  total numeric(10, 2) not null,
  note text,
  status text not null default 'sent' check (status in ('sent', 'paid')),
  sent_at timestamptz not null default now(),
  emailed_at timestamptz,
  paid_at timestamptz,
  paid_by uuid references public.profiles (id)
);
alter table public.invoices enable row level security;
create policy "Invoices read" on public.invoices for select to authenticated
  using ((select public.is_owner()) or tech_id = (select auth.uid()));
create index invoices_tech_idx on public.invoices (tech_id, sent_at desc);

alter table public.repair_work add column invoice_id uuid references public.invoices (id) on delete set null;
create index repair_work_unbilled_idx on public.repair_work (tech_id) where invoice_id is null;

-- Billed lines are locked for the tech; owners can still fix them.
drop policy "Work change" on public.repair_work;
drop policy "Work delete" on public.repair_work;
create policy "Work change" on public.repair_work for update to authenticated
  using ((select public.is_owner()) or (tech_id = (select auth.uid()) and payment_id is null and invoice_id is null))
  with check ((select public.is_owner()) or (tech_id = (select auth.uid()) and payment_id is null and invoice_id is null));
create policy "Work delete" on public.repair_work for delete to authenticated
  using ((select public.is_owner()) or (tech_id = (select auth.uid()) and payment_id is null and invoice_id is null));

-- Logging work at any stage: a tech can log on repairs routed to them too.
drop policy "Work add" on public.repair_work;
create policy "Work add" on public.repair_work for insert to authenticated
  with check (
    payment_id is null and invoice_id is null
    and exists (select 1 from public.repairs r where r.id = repair_id and private.can_manage_store(r.store_id))
    and ((select public.is_owner()) or (tech_id = (select auth.uid()) and (select private.my_role()) = 'tech'))
  );

-- Bundle everything unbilled for a tech into one invoice. The tech calls it
-- for themself; an owner may call it for any paid tech. Returns the invoice id,
-- or null when there is nothing to bill.
create function public.create_invoice(p_tech uuid default null, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tech uuid := coalesce(p_tech, auth.uid());
  v_rate numeric;
  v_hours numeric;
  v_receipts numeric;
  v_id uuid;
begin
  if v_tech <> auth.uid() and not public.is_owner() then
    raise exception 'Only the tech or an owner can send this invoice';
  end if;
  select hourly_rate into v_rate from public.profiles where id = v_tech and is_paid and active;
  if v_rate is null then
    raise exception 'An owner needs to set your hourly rate on the Team page first';
  end if;
  select coalesce(sum(hours), 0), coalesce(sum(receipts), 0) into v_hours, v_receipts
  from public.repair_work where tech_id = v_tech and invoice_id is null and payment_id is null;
  if v_hours = 0 and v_receipts = 0 then
    return null;
  end if;
  insert into public.invoices (tech_id, hours, rate, labor, receipts, total, note)
  values (v_tech, v_hours, v_rate, round(v_hours * v_rate, 2), v_receipts, round(v_hours * v_rate, 2) + v_receipts, nullif(trim(p_note), ''))
  returning id into v_id;
  update public.repair_work set invoice_id = v_id, paid_rate = v_rate
  where tech_id = v_tech and invoice_id is null and payment_id is null;
  return v_id;
end;
$$;
revoke execute on function public.create_invoice(uuid, text) from public, anon;
grant execute on function public.create_invoice(uuid, text) to authenticated;

-- Owners mark an invoice paid (or undo it).
create function public.set_invoice_paid(p_invoice uuid, p_paid boolean default true)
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
  set status = case when p_paid then 'paid' else 'sent' end,
      paid_at = case when p_paid then now() end,
      paid_by = case when p_paid then auth.uid() end
  where id = p_invoice;
end;
$$;
revoke execute on function public.set_invoice_paid(uuid, boolean) from public, anon;
grant execute on function public.set_invoice_paid(uuid, boolean) to authenticated;

-- Techs get the Invoices page (area 'pay').
create or replace function private.role_default_areas(r public.app_role)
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
    when 'tech' then array['home', 'repairs', 'pay']
    else array['home', 'repairs', 'checklists', 'training', 'announcements']
  end;
$$;
