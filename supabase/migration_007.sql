-- Leader Directory, update 7: school calendar readings for the weekly import.
-- Run AFTER migration_006.sql. Safe to run more than once. Contains no personal data.
--
-- The school websites refuse requests from servers, so a weekly Claude task reads the
-- calendar pages in a normal browser and saves what it found here, one row per school
-- page and month. The school-import function then turns these into school events.
-- Only the database owner (and the service key) can read or write this table.

create table if not exists public.school_import_pages (
  host    text not null,
  month   text not null,               -- YYYY-MM
  ok      boolean not null default false,
  error   text,
  events  jsonb not null default '[]',
  read_at timestamptz not null default now(),
  primary key (host, month)
);
alter table public.school_import_pages enable row level security;
revoke all on public.school_import_pages from anon, authenticated;

-- The weekly task proves who it is with this token, which it reads from the database
-- each week (it is never written in code). Only the database owner can see it.
create table if not exists public.school_import_secret (
  id    int primary key default 1 check (id = 1),
  token uuid not null default gen_random_uuid()
);
insert into public.school_import_secret (id) values (1) on conflict (id) do nothing;
alter table public.school_import_secret enable row level security;
revoke all on public.school_import_secret from anon, authenticated;
