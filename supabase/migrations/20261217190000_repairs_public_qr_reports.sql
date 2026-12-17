-- Store QR codes let anyone in the store report a repair without signing in.
-- Each store has a secret report token in its QR link; reports come in
-- through the report-repair edge function (service role), which checks the
-- token, a honeypot field and a per-IP rate limit.

alter table public.stores
  add column report_token text not null default encode(extensions.gen_random_bytes(12), 'hex');
create unique index stores_report_token_idx on public.stores (report_token);

-- Public reports have no account behind them, just the name they typed.
alter table public.repairs alter column reported_by drop not null;
alter table public.repairs alter column reported_by drop default;
alter table public.repairs add column reporter_name text;
alter table public.repairs add column via_qr boolean not null default false;

create table private.report_hits (
  id bigint generated always as identity primary key,
  ip text not null,
  store_id text,
  at timestamptz not null default now()
);
create index report_hits_ip_idx on private.report_hits (ip, at);

create function public.qr_store(p_token text)
returns table (id text, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.name from public.stores s where s.report_token = p_token and s.active;
$$;
revoke execute on function public.qr_store(text) from public, anon, authenticated;
grant execute on function public.qr_store(text) to service_role;

create function public.qr_hit(p_ip text, p_store text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare n integer;
begin
  delete from private.report_hits where at < now() - interval '1 day';
  insert into private.report_hits (ip, store_id) values (p_ip, p_store);
  select count(*) into n from private.report_hits where ip = p_ip and at > now() - interval '1 hour';
  return n;
end;
$$;
revoke execute on function public.qr_hit(text, text) from public, anon, authenticated;
grant execute on function public.qr_hit(text, text) to service_role;

create function public.new_report_token(p_store text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare t text := encode(extensions.gen_random_bytes(12), 'hex');
begin
  if not public.is_owner() then raise exception 'Owners only'; end if;
  update public.stores set report_token = t where id = p_store;
  return t;
end;
$$;
revoke execute on function public.new_report_token(text) from public, anon;
grant execute on function public.new_report_token(text) to authenticated;
