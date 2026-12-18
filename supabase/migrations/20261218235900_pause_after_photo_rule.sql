-- Temporary: the live site still runs the old screens (Netlify production
-- deploys paused for lack of credits) and they cannot upload an after photo.
-- Keep the owner-only rate rule; skip the after-photo rule. Once the new
-- screens are live, restore guard_repair_change from 20261218233000_repair_billing.sql.
create or replace function private.guard_repair_change()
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
  return new;
end;
$$;
