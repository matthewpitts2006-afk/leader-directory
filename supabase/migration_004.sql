-- Leader Directory, update 4: team leads can add, edit and delete school events at their own schools.
-- Run AFTER migration_003.sql. Safe to run more than once. Contains no personal data.
--
-- This LOOSENS one rule on purpose (approved by the owner on Dec 14, 2026): before, only
-- admins could change school_events. Now a linked team lead can too, but only for events
-- whose schools are all their own: their school, the four high schools for the High School
-- Team, or any school for an All Schools lead. Admin rights are unchanged.

-- Who added each event, for the record. Filled in automatically.
alter table public.school_events add column if not exists created_by text default (auth.jwt() ->> 'email');

create or replace function public.can_edit_school_event(p_schools text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or (
    public.is_allowed()
    and coalesce(trim(p_schools), '') <> ''
    and exists (
      select 1 from public.leaders me
      where me.is_team_lead
        and lower(me.email) = lower(auth.jwt() ->> 'email')
        and (
          me.assignment = 'All Schools'
          or not exists (
            select 1 from unnest(string_to_array(p_schools, '|')) as s(name)
            where trim(s.name) <> me.assignment
              and not (me.assignment = 'High School Team'
                       and trim(s.name) in ('Central High', 'Northridge High', 'Hillcrest High', 'Tuscaloosa County High'))
          )
        )
    )
  );
$$;
revoke all on function public.can_edit_school_event(text) from public, anon;
grant execute on function public.can_edit_school_event(text) to authenticated;

-- Added alongside the admin rule; Postgres allows a change when either rule allows it.
drop policy if exists school_events_lead on public.school_events;
create policy school_events_lead on public.school_events for all to authenticated
  using (public.can_edit_school_event(schools)) with check (public.can_edit_school_event(schools));
