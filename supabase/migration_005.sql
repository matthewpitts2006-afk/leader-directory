-- Leader Directory, update 5: personal calendar subscription links.
-- Run AFTER migration_004.sql. Safe to run more than once. Contains no personal data.
-- Each signed-in leader can make one private link. The calendar-feed function reads
-- this table with the service key; leaders can see and change only their own row.

create table if not exists public.calendar_feeds (
  token      uuid primary key default gen_random_uuid(),
  email      text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists calendar_feeds_email on public.calendar_feeds (lower(email));

alter table public.calendar_feeds enable row level security;
revoke all on public.calendar_feeds from anon, authenticated;
grant select, insert, delete on public.calendar_feeds to authenticated;
drop policy if exists calendar_feeds_own on public.calendar_feeds;
create policy calendar_feeds_own on public.calendar_feeds for all to authenticated
  using (public.is_allowed() and lower(email) = lower(auth.jwt() ->> 'email'))
  with check (public.is_allowed() and lower(email) = lower(auth.jwt() ->> 'email'));
