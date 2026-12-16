-- Inventory: item list, par levels per store, counts, and orders.
--
-- Who does what (on top of the 'inventory' area and store scope):
--   items       read: anyone with Inventory. change: owners.
--   par levels  read: the store. change: owner, DM, GM of the store.
--   counts      submit: anyone with Inventory at the store (via submit_inventory_count).
--               delete a mistaken count: owner, DM, GM.
--   orders      start/edit a draft: shift lead and up at the store.
--               submit or cancel: owner, DM, GM. receive: shift lead and up.

-- Owner, DM or GM of this store, with the Inventory area.
create function private.inv_manager(s text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_use('inventory')
    and private.can_see_store(s)
    and coalesce(private.my_role() in ('owner', 'dm', 'gm'), false);
$$;

-- Shift lead or up at this store, with the Inventory area.
create function private.inv_orderer(s text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_use('inventory')
    and private.can_see_store(s)
    and coalesce(private.my_role() in ('owner', 'dm', 'gm', 'shift_lead'), false);
$$;

revoke execute on function private.inv_manager(text) from public, anon;
revoke execute on function private.inv_orderer(text) from public, anon;
grant execute on function private.inv_manager(text) to authenticated;
grant execute on function private.inv_orderer(text) to authenticated;

-- What a store stocks. Counted in count_unit (a sleeve, a bottle, a bag);
-- ordered in cases of per_case count units.
create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  category text not null default 'Other',
  count_unit text not null default 'each',
  per_case numeric(10, 2) not null default 1 check (per_case > 0),
  vendor text,
  sku text,
  case_cost numeric(10, 2) check (case_cost >= 0),
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

-- How much of each item a store should have on hand after a delivery.
create table public.inventory_pars (
  store_id text not null references public.stores (id) on delete cascade,
  item_id uuid not null references public.inventory_items (id) on delete cascade,
  par numeric(10, 2) not null check (par >= 0),
  updated_by uuid default auth.uid() references public.profiles (id),
  updated_at timestamptz not null default now(),
  primary key (store_id, item_id)
);

create table public.inventory_counts (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores (id) on delete cascade,
  counted_by uuid not null references public.profiles (id),
  note text,
  created_at timestamptz not null default now()
);
create index inventory_counts_store_idx on public.inventory_counts (store_id, created_at desc);

create table public.inventory_count_lines (
  count_id uuid not null references public.inventory_counts (id) on delete cascade,
  item_id uuid not null references public.inventory_items (id) on delete cascade,
  qty numeric(10, 2) not null check (qty >= 0),
  primary key (count_id, item_id)
);

create table public.inventory_orders (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores (id) on delete cascade,
  vendor text,
  status text not null default 'draft' check (status in ('draft', 'submitted', 'received', 'cancelled')),
  note text,
  from_count_id uuid references public.inventory_counts (id) on delete set null,
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  submitted_by uuid references public.profiles (id),
  submitted_at timestamptz,
  received_by uuid references public.profiles (id),
  received_at timestamptz
);
create index inventory_orders_store_idx on public.inventory_orders (store_id, created_at desc);

create table public.inventory_order_lines (
  order_id uuid not null references public.inventory_orders (id) on delete cascade,
  item_id uuid not null references public.inventory_items (id),
  cases numeric(10, 2) not null check (cases >= 0),
  -- Case cost when the line was added, so old orders keep their totals.
  case_cost numeric(10, 2),
  received_cases numeric(10, 2) check (received_cases >= 0),
  primary key (order_id, item_id)
);

-- Status changes on orders: who may make them, and stamp who and when.
create function private.guard_inventory_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.store_id is distinct from old.store_id or new.created_by is distinct from old.created_by then
    raise exception 'An order cannot move stores';
  end if;
  if new.status is distinct from old.status then
    if old.status = 'draft' and new.status = 'submitted' and private.inv_manager(new.store_id) then
      new.submitted_by := auth.uid();
      new.submitted_at := now();
    elsif old.status = 'submitted' and new.status = 'received' and private.inv_orderer(new.store_id) then
      new.received_by := auth.uid();
      new.received_at := now();
    elsif old.status in ('draft', 'submitted') and new.status = 'cancelled'
      and (private.inv_manager(new.store_id) or (old.status = 'draft' and old.created_by = auth.uid())) then
      null;
    else
      raise exception 'You can''t move this order from % to %', old.status, new.status;
    end if;
  elsif old.status <> 'draft' and (new.vendor is distinct from old.vendor or new.note is distinct from old.note) then
    raise exception 'Only draft orders can be changed';
  end if;
  return new;
end;
$$;
create trigger inventory_orders_guard before update on public.inventory_orders
  for each row execute function private.guard_inventory_order();

alter table public.inventory_items enable row level security;
alter table public.inventory_pars enable row level security;
alter table public.inventory_counts enable row level security;
alter table public.inventory_count_lines enable row level security;
alter table public.inventory_orders enable row level security;
alter table public.inventory_order_lines enable row level security;

-- Items
create policy "Inventory items read" on public.inventory_items for select to authenticated
  using ((select private.can_use('inventory')));
create policy "Owners add items" on public.inventory_items for insert to authenticated
  with check ((select public.is_owner()));
create policy "Owners change items" on public.inventory_items for update to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));
create policy "Owners delete items" on public.inventory_items for delete to authenticated
  using ((select public.is_owner()));

-- Par levels
create policy "Pars read" on public.inventory_pars for select to authenticated
  using ((select private.can_use('inventory')) and private.can_see_store(store_id));
create policy "Pars add" on public.inventory_pars for insert to authenticated
  with check (private.inv_manager(store_id));
create policy "Pars change" on public.inventory_pars for update to authenticated
  using (private.inv_manager(store_id)) with check (private.inv_manager(store_id));
create policy "Pars delete" on public.inventory_pars for delete to authenticated
  using (private.inv_manager(store_id));

-- Counts: read at your stores. New counts only through submit_inventory_count,
-- so a count can't be edited after it's in. Managers can delete a bad one.
create policy "Counts read" on public.inventory_counts for select to authenticated
  using ((select private.can_use('inventory')) and private.can_see_store(store_id));
create policy "Counts delete" on public.inventory_counts for delete to authenticated
  using (private.inv_manager(store_id));
create policy "Count lines read" on public.inventory_count_lines for select to authenticated
  using (exists (
    select 1 from public.inventory_counts c
    where c.id = count_id and (select private.can_use('inventory')) and private.can_see_store(c.store_id)
  ));

-- Orders
create policy "Orders read" on public.inventory_orders for select to authenticated
  using ((select private.can_use('inventory')) and private.can_see_store(store_id));
create policy "Orders start" on public.inventory_orders for insert to authenticated
  with check (
    private.inv_orderer(store_id) and status = 'draft' and created_by = (select auth.uid())
    and submitted_at is null and received_at is null
  );
-- The trigger above decides which status changes are allowed.
create policy "Orders change" on public.inventory_orders for update to authenticated
  using (private.inv_orderer(store_id)) with check (private.inv_orderer(store_id));
create policy "Orders delete drafts" on public.inventory_orders for delete to authenticated
  using (status = 'draft' and (private.inv_manager(store_id) or (created_by = (select auth.uid()) and private.inv_orderer(store_id))));

create policy "Order lines read" on public.inventory_order_lines for select to authenticated
  using (exists (
    select 1 from public.inventory_orders o
    where o.id = order_id and (select private.can_use('inventory')) and private.can_see_store(o.store_id)
  ));
-- Lines change while the order is a draft; received amounts while it's submitted.
create policy "Order lines add" on public.inventory_order_lines for insert to authenticated
  with check (exists (
    select 1 from public.inventory_orders o
    where o.id = order_id and o.status = 'draft' and private.inv_orderer(o.store_id)
  ));
create policy "Order lines change" on public.inventory_order_lines for update to authenticated
  using (exists (
    select 1 from public.inventory_orders o
    where o.id = order_id and o.status in ('draft', 'submitted') and private.inv_orderer(o.store_id)
  ))
  with check (exists (
    select 1 from public.inventory_orders o
    where o.id = order_id and o.status in ('draft', 'submitted') and private.inv_orderer(o.store_id)
  ));
create policy "Order lines delete" on public.inventory_order_lines for delete to authenticated
  using (exists (
    select 1 from public.inventory_orders o
    where o.id = order_id and o.status = 'draft' and private.inv_orderer(o.store_id)
  ));

-- Once submitted, only received_cases may change on a line.
create function private.guard_inventory_order_line()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select status from public.inventory_orders where id = old.order_id) <> 'draft'
    and (new.cases is distinct from old.cases or new.case_cost is distinct from old.case_cost
         or new.item_id is distinct from old.item_id or new.order_id is distinct from old.order_id) then
    raise exception 'This order is already submitted';
  end if;
  return new;
end;
$$;
create trigger inventory_order_lines_guard before update on public.inventory_order_lines
  for each row execute function private.guard_inventory_order_line();

-- Submit a whole count at once. p_lines: [{"item_id": "...", "qty": 3}, ...]
-- Returns the new count id.
create function public.submit_inventory_count(p_store text, p_lines jsonb, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not (private.can_use('inventory') and private.can_see_store(p_store)) then
    raise exception 'You can''t count this store';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Count at least one item';
  end if;
  insert into public.inventory_counts (store_id, counted_by, note)
  values (p_store, auth.uid(), nullif(trim(p_note), ''))
  returning id into v_id;
  insert into public.inventory_count_lines (count_id, item_id, qty)
  select v_id, (l ->> 'item_id')::uuid, (l ->> 'qty')::numeric
  from jsonb_array_elements(p_lines) as l
  where l ->> 'qty' is not null
  on conflict (count_id, item_id) do update set qty = excluded.qty;
  return v_id;
end;
$$;
revoke execute on function public.submit_inventory_count(text, jsonb, text) from public, anon;
grant execute on function public.submit_inventory_count(text, jsonb, text) to authenticated;

-- Starter item list so stores have something to count on day one.
-- Owners should fix names, case sizes, vendors and costs on the Items page.
insert into public.inventory_items (name, category, count_unit, per_case, sort) values
  ('16 oz cups', 'Cups and lids', 'sleeve', 20, 10),
  ('24 oz cups', 'Cups and lids', 'sleeve', 20, 11),
  ('32 oz cups', 'Cups and lids', 'sleeve', 20, 12),
  ('44 oz cups', 'Cups and lids', 'sleeve', 20, 13),
  ('Lids', 'Cups and lids', 'sleeve', 20, 14),
  ('Straws', 'Cups and lids', 'box', 4, 15),
  ('Cup carriers', 'Cups and lids', 'bundle', 4, 16),
  ('Dr Pepper syrup (bag in box)', 'Soda syrup', 'box', 1, 20),
  ('Diet Dr Pepper syrup (bag in box)', 'Soda syrup', 'box', 1, 21),
  ('Coke syrup (bag in box)', 'Soda syrup', 'box', 1, 22),
  ('Diet Coke syrup (bag in box)', 'Soda syrup', 'box', 1, 23),
  ('Sprite syrup (bag in box)', 'Soda syrup', 'box', 1, 24),
  ('Flavor syrups', 'Flavors and add-ins', 'bottle', 6, 30),
  ('Coconut cream', 'Flavors and add-ins', 'bottle', 6, 31),
  ('Half and half', 'Dairy', 'carton', 6, 40),
  ('Sugar cookies', 'Treats', 'dozen', 4, 50),
  ('Napkins', 'Paper and cleaning', 'pack', 12, 60),
  ('Cookie boxes', 'Paper and cleaning', 'sleeve', 10, 61),
  ('Gloves', 'Paper and cleaning', 'box', 10, 62),
  ('Sanitizer', 'Paper and cleaning', 'bottle', 4, 63),
  ('Trash bags', 'Paper and cleaning', 'roll', 6, 64),
  ('Receipt paper', 'Paper and cleaning', 'roll', 50, 65);
