-- Leader Directory, update 3: leaders can ask for an account; an admin approves it.
-- Run AFTER migration_002.sql. Safe to run more than once. Contains no personal data.
-- Nothing here drops or empties an existing table, and no existing rule is loosened.

create table if not exists public.access_requests (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  email       text not null,
  phone       text,
  note        text,
  status      text not null default 'pending',
  created_at  timestamptz not null default now(),
  decided_by  text,
  decided_at  timestamptz
);
alter table public.access_requests drop constraint if exists access_requests_status_check;
alter table public.access_requests add constraint access_requests_status_check
  check (status in ('pending', 'approved', 'declined'));
-- One waiting request per email; asking again just updates it.
create unique index if not exists access_requests_pending_email
  on public.access_requests (lower(email)) where status = 'pending';

-- Only admins can see or change requests. Nobody writes the table directly:
-- a new request comes in only through request_access() below.
alter table public.access_requests enable row level security;
revoke all on public.access_requests from anon, authenticated;
grant select, update, delete on public.access_requests to authenticated;
drop policy if exists access_requests_admin on public.access_requests;
create policy access_requests_admin on public.access_requests for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Called from the sign-in page by someone without an account. It always answers
-- the same way, so it never reveals whether an email already has an account.
create or replace function public.request_access(p_name text, p_email text, p_phone text, p_note text)
returns text language plpgsql security definer set search_path = public as $$
declare
  e text := lower(trim(coalesce(p_email, '')));
  n text := left(trim(coalesce(p_name, '')), 100);
begin
  if e !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(e) > 200 then
    raise exception 'That does not look like an email address.';
  end if;
  if length(n) < 2 then
    raise exception 'Please type your name.';
  end if;
  if exists (select 1 from public.allowed_emails where lower(email) = e) then
    return 'requested';
  end if;
  if (select count(*) from public.access_requests where status = 'pending') >= 50 then
    raise exception 'Too many requests are waiting right now. Please contact an admin directly.';
  end if;
  insert into public.access_requests (name, email, phone, note)
  values (n, e, nullif(left(trim(coalesce(p_phone, '')), 40), ''), nullif(left(trim(coalesce(p_note, '')), 500), ''))
  on conflict (lower(email)) where status = 'pending'
  do update set name = excluded.name, phone = excluded.phone, note = excluded.note, created_at = now();
  return 'requested';
end;
$$;
revoke all on function public.request_access(text, text, text, text) from public;
grant execute on function public.request_access(text, text, text, text) to anon, authenticated;
