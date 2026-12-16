# Speedy Sip Admin

The Speedy Sip, LLC team app for our Swig stores in Idaho. Built the same way
as TCC Admin: React + TypeScript + Vite, hosted on Netlify, Supabase for
sign-in, data and photos. Speedy Sip, LLC proprietary and confidential.

- Supabase project: `speedy-sip-admin` (`zgivkipogqyozdsooccj`, us-west-1, TCC org)
- Netlify builds `main` with `npm run build` and publishes `dist` (see `netlify.toml`)
- Local: `cp .env.example .env.local && npm install && npm run dev`

## Sign-in and roles

Invite only. Owners add people on the Team page with an email and a 6-digit
PIN (edge function `team-admin`). Owners also need an authenticator app 2FA
code every 14 days; everyone else signs in with email + PIN.

Roles (`public.app_role`): `owner`, `dm`, `gm`, `shift_lead`, `team_member`, `tech`.

Store scope:

| Role | Sees |
| --- | --- |
| owner | every store |
| dm | stores in `profiles.district_id` |
| gm, shift_lead, team_member | `profiles.store_id` |
| tech | districts where `districts.tech_id` is them, plus `profiles.district_id` |

`profiles.is_paid` + `hourly_rate` put someone on the Repair pay page (today: Mark).

## Database

Tables: `districts (id text, name, tech_id)`, `stores (id text, name, district_id, open, active, sort)`,
`profiles (id, email, full_name, role, active, areas, job_title, phone, district_id, store_id, is_paid, hourly_rate)`,
`repairs`, `repair_events`, `repair_work`, `payments`. Store ids are slugs like `nampa`, `ten-mile`.

RLS helpers. Use these in every policy, and never trust the UI to hide data:

- `public.has_mfa()`: signed in strongly enough (owners need 2FA).
- `public.is_owner()`: owner with 2FA.
- `private.my_role()`: the caller's role, null if deactivated.
- `private.can_use(area text)`: the caller may use this app area (role defaults or `profiles.areas`).
- `private.can_see_store(store_id text)`: the caller may see this store.
- `private.can_manage_store(store_id text)`: owner, DM, GM or tech who can see the store.
- `public.team_names()`: id, name, role for everyone (names only), for "who did this".

Typical module policy:

```sql
create policy "Checklists read" on public.checklist_runs for select to authenticated
  using ((select private.can_use('checklists')) and private.can_see_store(store_id));
```

Never put the service role key in the repo. Edge function secrets live in Supabase only.

## Adding a module

Each section of the app is a module in its own folder. No shared file needs editing.

1. Make `src/modules/<name>/module.tsx` with a default-export `ModuleDef`
   (`src/modules/types.ts`): `{ area, path, label, description, icon, element }`.
   It is found automatically by `src/modules/registry.ts` and added to the menu
   and router for anyone whose role can use `area`. `element` is mounted at
   `/<path>/*`, so use nested `<Routes>` inside it for sub-pages.
2. Area keys are already set up in `src/lib/roles.ts` (`AREA_ORDER`, `ROLE_AREAS`)
   and in `private.role_default_areas()`: `repairs`, `checklists`, `schedule`,
   `inventory`, `training`, `announcements`, `numbers`, `pay`. A new key needs both
   updated (one migration + one line in roles.ts).
3. Database changes go in `supabase/migrations/<YYYYMMDDHHMMSS>_<module>_<what>.sql`.
   Reference `public.stores(id)` and `public.profiles(id)` with foreign keys; don't
   alter shared tables except by adding columns in your own migration.
4. Shared helpers: `useAuth()` (profile), `useOrg()` (districts, stores, names),
   `supabase`, `shrinkImage`, `PageHead`, `Icon`.
5. Branch from `main`, open a PR into `main`.

Module owners: Repairs + Pay + foundation (this thread), Design (`src/design`),
Checklists, Schedule & labor, Inventory, Training, Announcements, Store numbers.

## Repairs

Store QR codes open `/repairs/new?store=<id>`. Flow: `new` → `ack` → `planned` → `fixed`.
New repairs go to `districts.tech_id`. Techs log hours and receipts in `repair_work`;
owners record payments with `public.record_payment(tech)`, which marks the lines paid.
Repair spend for a store = sum over `repair_work` joined to `repairs` of
`hours * coalesce(paid_rate, profiles.hourly_rate) + receipts`.

## Schedule & labor

Module in `src/modules/schedules`, tables in `supabase/migrations/20261216013000_schedules_core.sql`.

- `sched_weeks` (one per store per Monday, `draft` or `published`) and `sched_shifts` (person or open shift, date, start/end, unpaid break, position). Team members only see published weeks.
- `sched_availability` (one row per person per weekday) and `sched_time_off` (pending → approved/denied; nobody but an owner approves their own).
- `labor_rates` (hourly wage per person) and `labor_sales` (net sales per store per week, typed in for now). Owners see every wage, DMs see wages in their district, everyone sees their own. GMs only see totals.
- RPCs: `schedule_people()`, `schedule_time_off(from, to)`, `labor_summary(from_week, to_week)` (hours, cost, sales per store per week).
- Helpers: `private.can_schedule_store(store)` (owner/DM/GM over the store), `private.can_schedule_person(uid)`, `private.can_see_wage(uid)`.
- Shift leads and team members now get the `schedule` area by default so they can see their shifts.
