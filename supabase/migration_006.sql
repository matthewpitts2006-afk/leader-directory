-- Leader Directory, update 6: weekly import of events from the school websites.
-- Run AFTER migration_005.sql. Safe to run more than once. Contains no personal data.
--
-- The school-import Edge Function reads each school's public calendar page and copies the
-- events into school_events. Imported rows carry a source_key (which website event they
-- came from) so the next import can update or remove them. Events people add by hand have
-- no source_key and are never touched by the import.

alter table public.school_events add column if not exists source_key text;
alter table public.school_events add column if not exists imported_at timestamptz;
create unique index if not exists school_events_source_key on public.school_events (source_key);

-- One row per import run, so an admin can see when it last ran and what it changed.
create table if not exists public.import_runs (
  id          uuid primary key default gen_random_uuid(),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  ok          boolean,
  added       int not null default 0,
  updated     int not null default 0,
  removed     int not null default 0,
  found       int not null default 0,
  problems    text
);
alter table public.import_runs enable row level security;
revoke all on public.import_runs from anon, authenticated;
grant select on public.import_runs to authenticated;
drop policy if exists import_runs_admin on public.import_runs;
create policy import_runs_admin on public.import_runs for select to authenticated
  using (public.is_admin());
