-- UPSA events, registrations, notifications, and expanded member account data.
-- Review and apply in staging before production. This migration is not run automatically.

alter table public.member_profiles
  add column if not exists full_name text not null default ''
    check (char_length(full_name) <= 160),
  add column if not exists organization text not null default ''
    check (char_length(organization) <= 160),
  add column if not exists phone text not null default ''
    check (char_length(phone) <= 80),
  add column if not exists address text not null default ''
    check (char_length(address) <= 500),
  add column if not exists philippine_region text not null default ''
    check (philippine_region in ('', 'Luzon', 'Visayas', 'Mindanao')),
  add column if not exists notify_events boolean not null default true,
  add column if not exists notify_rankings boolean not null default true;

update public.member_profiles
set full_name = display_name
where full_name = '';

alter table public.events
  add column if not exists registration_opens_at timestamptz,
  add column if not exists registration_closes_at timestamptz,
  add column if not exists timezone text not null default 'Asia/Manila'
    check (timezone = 'Asia/Manila'),
  add column if not exists source_type text not null default 'website_sync'
    check (source_type in ('website_sync', 'admin'));

alter table public.events
  alter column source_type set default 'website_sync';

alter table public.events
  drop constraint if exists events_registration_window_valid,
  add constraint events_registration_window_valid
    check (
      registration_opens_at is null
      or registration_closes_at is null
      or registration_opens_at < registration_closes_at
    );

create index if not exists events_registration_window_idx
  on public.events (publication_status, registration_opens_at, registration_closes_at);

create table public.event_registrations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  member_user_id uuid not null references auth.users(id) on delete cascade,
  source_athlete_id text not null
    check (source_athlete_id ~ '^[A-Za-z0-9._-]{1,80}$'),
  athlete_profile_key text not null
    check (athlete_profile_key = 'id:' || source_athlete_id),
  participant_name text not null check (char_length(participant_name) between 1 and 160),
  participant_address text not null check (char_length(participant_address) between 1 and 500),
  participant_home_break text not null default '' check (char_length(participant_home_break) <= 120),
  participant_birth_date date not null,
  participant_gender text not null
    check (participant_gender in ('Male', 'Female', 'Other', 'Prefer not to say')),
  participant_contact_number text not null check (char_length(participant_contact_number) between 5 and 40),
  participant_email text not null check (char_length(participant_email) between 3 and 254),
  participant_shirt_size text not null
    check (participant_shirt_size in ('XS', 'S', 'M', 'L', 'XL', 'XXL')),
  division text not null check (division in (
    'mens_open_shortboard',
    'womens_open_shortboard',
    'mens_open_longboard',
    'womens_open_longboard',
    'junior_boys',
    'junior_girls',
    'masters'
  )),
  age_proof_path text not null check (char_length(age_proof_path) <= 500),
  minor_waiver_path text check (minor_waiver_path is null or char_length(minor_waiver_path) <= 500),
  consented_at timestamptz not null default now(),
  registered_at timestamptz not null default now(),
  status text not null default 'registered'
    check (status in ('registered', 'cancelled')),
  unique (event_id, member_user_id)
);

create index event_registrations_member_registered_idx
  on public.event_registrations (member_user_id, registered_at desc);
create index event_registrations_event_status_idx
  on public.event_registrations (event_id, status, registered_at);

alter table public.event_registrations enable row level security;

create policy "Members can read their own event registrations"
  on public.event_registrations for select
  to authenticated
  using (member_user_id = auth.uid());

create policy "Admins can read event registrations"
  on public.event_registrations for select
  to authenticated
  using (public.is_admin());

create policy "Members can read events they registered for"
  on public.events for select
  to authenticated
  using (exists (
    select 1
      from public.event_registrations as registration
     where registration.event_id = events.id
       and registration.member_user_id = auth.uid()
  ));

grant select on public.event_registrations to authenticated;
revoke insert, update, delete on public.event_registrations from anon, authenticated;

insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
)
values (
  'event-registration-documents',
  'event-registration-documents',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'application/pdf']
)
on conflict (id) do update
set name = excluded.name,
    public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Members can upload their own event registration documents"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'event-registration-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
    and storage.extension(name) in ('jpg', 'jpeg', 'png', 'pdf')
  );

create policy "Members and admins can read event registration documents"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'event-registration-documents'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_admin()
    )
  );

create policy "Members can remove their own event registration documents"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'event-registration-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create table public.member_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  message text not null check (char_length(message) between 1 and 1000),
  notification_type text not null check (notification_type in (
    'event_published',
    'registration_open',
    'registration_closing',
    'event_starting',
    'registration_confirmed',
    'ranking_update',
    'ranking_changed'
  )),
  event_id uuid references public.events(id) on delete set null,
  athlete_profile_key text,
  season_year integer,
  division_label text,
  previous_rank text,
  new_rank text,
  related_url text,
  idempotency_key text not null unique,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index member_notifications_recipient_created_idx
  on public.member_notifications (recipient_user_id, created_at desc);
create index member_notifications_unread_idx
  on public.member_notifications (recipient_user_id, created_at desc)
  where not is_read;

alter table public.member_notifications enable row level security;

create policy "Members can read their own notifications"
  on public.member_notifications for select
  to authenticated
  using (recipient_user_id = auth.uid());

create policy "Members can mark their own notifications as read"
  on public.member_notifications for update
  to authenticated
  using (recipient_user_id = auth.uid())
  with check (recipient_user_id = auth.uid());

grant select on public.member_notifications to authenticated;
grant update (is_read) on public.member_notifications to authenticated;
revoke insert, delete on public.member_notifications from anon, authenticated;

create or replace function public.create_event_audience_notifications(
  target_event public.events,
  target_type text,
  target_suffix text,
  target_title text,
  target_message text
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  inserted_count integer;
begin
  if target_type not in ('event_published', 'registration_open', 'registration_closing', 'event_starting') then
    raise exception 'Invalid event notification type';
  end if;

  insert into public.member_notifications (
    recipient_user_id, title, message, notification_type, event_id,
    related_url, idempotency_key
  )
  select
    link.member_user_id,
    target_title,
    target_message,
    target_type,
    target_event.id,
    '/event.html?slug=' || target_event.slug,
    'event:' || target_event.id::text || ':' || link.member_user_id::text || ':' || target_suffix
  from public.member_athlete_profile_links as link
  join public.member_profiles as profile
    on profile.user_id = link.member_user_id
   and profile.notify_events
  where target_event.publication_status = 'published'
  on conflict (idempotency_key) do nothing;

  get diagnostics inserted_count = row_count;
  return inserted_count;
end;
$$;

revoke all on function public.create_event_audience_notifications(
  public.events, text, text, text, text
) from public, anon, authenticated;

create or replace function public.notify_when_event_is_published()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.publication_status = 'published'
     and (tg_op = 'INSERT' or old.publication_status is distinct from 'published') then
    perform public.create_event_audience_notifications(
      new,
      'event_published',
      'published',
      'New UPSA event: ' || new.name,
      'A new event has been published. Open the event page for details and registration dates.'
    );
  end if;
  return new;
end;
$$;

create trigger notify_event_published
  after insert or update of publication_status on public.events
  for each row execute function public.notify_when_event_is_published();

create or replace function public.register_for_event(
  target_event_id uuid,
  target_participant_name text,
  target_participant_address text,
  target_participant_home_break text,
  target_participant_birth_date date,
  target_participant_gender text,
  target_participant_contact_number text,
  target_participant_email text,
  target_participant_shirt_size text,
  target_division text,
  target_age_proof_path text,
  target_minor_waiver_path text,
  target_accepted_terms boolean
)
returns public.event_registrations
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  linked_athlete public.member_athlete_profile_links%rowtype;
  target_event public.events%rowtype;
  registration public.event_registrations%rowtype;
  participant_age integer;
  manila_today date := (now() at time zone 'Asia/Manila')::date;
begin
  if current_user_id is null then
    raise exception 'Sign in to register for an event';
  end if;

  if not exists (
    select 1
      from public.user_profiles
     where id = current_user_id
       and account_status = 'active'
  ) then
    raise exception 'This account is not active';
  end if;

  select *
    into linked_athlete
    from public.member_athlete_profile_links
   where member_user_id = current_user_id;

  if not found then
    raise exception 'Complete UPSA athlete profile verification before registering';
  end if;

  select *
    into target_event
    from public.events
   where id = target_event_id
     and publication_status = 'published'
   for share;

  if not found then
    raise exception 'This event is unavailable';
  end if;
  if target_event.registration_opens_at is null
     or now() < target_event.registration_opens_at then
    raise exception 'Registration has not opened';
  end if;
  if target_event.registration_closes_at is null
     or now() >= target_event.registration_closes_at then
    raise exception 'Registration is closed';
  end if;

  if nullif(trim(target_participant_name), '') is null
     or char_length(trim(target_participant_name)) > 160
     or target_participant_address is null
     or nullif(trim(target_participant_address), '') is null
     or char_length(trim(target_participant_address)) > 500
     or char_length(coalesce(target_participant_home_break, '')) > 120
     or target_participant_birth_date is null
     or target_participant_birth_date > manila_today
     or target_participant_gender is null
     or target_participant_gender not in ('Male', 'Female', 'Other', 'Prefer not to say')
     or target_participant_contact_number is null
     or char_length(trim(target_participant_contact_number)) not between 5 and 40
     or target_participant_email is null
     or char_length(trim(target_participant_email)) not between 3 and 254
     or target_participant_email !~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     or target_participant_shirt_size is null
     or target_participant_shirt_size not in ('XS', 'S', 'M', 'L', 'XL', 'XXL')
     or target_division is null
     or target_division not in (
       'mens_open_shortboard',
       'womens_open_shortboard',
       'mens_open_longboard',
       'womens_open_longboard',
       'junior_boys',
       'junior_girls',
       'masters'
     )
     or target_accepted_terms is distinct from true then
    raise exception 'Complete all required participant and registration fields';
  end if;

  participant_age := extract(year from age(manila_today, target_participant_birth_date));
  if participant_age <= 18 then
    if target_division not in (
      'junior_boys',
      'junior_girls',
      'mens_open_longboard',
      'womens_open_longboard'
    ) then
      raise exception 'Junior surfers may register only for Junior or Open Longboard divisions';
    end if;
    if nullif(target_minor_waiver_path, '') is null then
      raise exception 'A signed minor waiver is required for participants 18 and below';
    end if;
  elsif target_division in ('junior_boys', 'junior_girls') then
    raise exception 'Junior divisions are only available to participants 18 and below';
  elsif target_division = 'masters' and participant_age < 40 then
    raise exception 'The Masters division is only available to participants 40 and above';
  elsif nullif(target_minor_waiver_path, '') is not null then
    raise exception 'A minor waiver should only be submitted for participants 18 and below';
  end if;

  if target_age_proof_path is null
     or target_age_proof_path !~ (
       '^' || current_user_id::text || '/' || target_event_id::text || '/age-proof-[A-Za-z0-9_-]+[.](jpg|jpeg|png|pdf)$'
     )
     or not exists (
       select 1
         from storage.objects
        where bucket_id = 'event-registration-documents'
          and name = target_age_proof_path
     ) then
    raise exception 'Upload a valid ID or birth certificate';
  end if;

  if participant_age <= 18 and (
       target_minor_waiver_path !~ (
         '^' || current_user_id::text || '/' || target_event_id::text || '/minor-waiver-[A-Za-z0-9_-]+[.](jpg|jpeg|png|pdf)$'
       )
       or not exists (
         select 1
           from storage.objects
          where bucket_id = 'event-registration-documents'
            and name = target_minor_waiver_path
       )
     ) then
    raise exception 'Upload a valid signed minor waiver';
  end if;

  insert into public.event_registrations (
    event_id,
    member_user_id,
    source_athlete_id,
    athlete_profile_key,
    participant_name,
    participant_address,
    participant_home_break,
    participant_birth_date,
    participant_gender,
    participant_contact_number,
    participant_email,
    participant_shirt_size,
    division,
    age_proof_path,
    minor_waiver_path
  )
  values (
    target_event.id,
    current_user_id,
    linked_athlete.source_athlete_id,
    linked_athlete.athlete_profile_key,
    trim(target_participant_name),
    trim(target_participant_address),
    trim(coalesce(target_participant_home_break, '')),
    target_participant_birth_date,
    target_participant_gender,
    trim(target_participant_contact_number),
    lower(trim(target_participant_email)),
    target_participant_shirt_size,
    target_division,
    target_age_proof_path,
    nullif(target_minor_waiver_path, '')
  )
  returning * into registration;

  insert into public.member_notifications (
    recipient_user_id, title, message, notification_type, event_id,
    athlete_profile_key, related_url, idempotency_key
  )
  select
    current_user_id,
    'Registration confirmed',
    'You are registered for ' || target_event.name || '.',
    'registration_confirmed',
    target_event.id,
    linked_athlete.athlete_profile_key,
    '/event.html?slug=' || target_event.slug,
    'registration:' || registration.id::text || ':confirmed'
  where exists (
    select 1
      from public.member_profiles
     where user_id = current_user_id
       and notify_events
  )
  on conflict (idempotency_key) do nothing;

  return registration;
exception
  when unique_violation then
    raise exception 'This athlete is already registered for this event';
end;
$$;

revoke all on function public.register_for_event(
  uuid, text, text, text, date, text, text, text, text, text, text, text, boolean
) from public, anon;
grant execute on function public.register_for_event(
  uuid, text, text, text, date, text, text, text, text, text, text, text, boolean
) to authenticated;

create or replace function public.notify_when_ranking_changes()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_year integer;
  target_division text;
  target_key text;
  notification_title text;
  notification_message text;
begin
  if tg_op = 'UPDATE' and old.rank_value is not distinct from new.rank_value then
    return new;
  end if;
  if new.source_athlete_id is null then
    return new;
  end if;

  select season.year, division.display_name
    into target_year, target_division
    from public.seasons as season
    join public.divisions as division on division.season_id = season.id
   where season.id = new.season_id
     and division.id = new.division_id;

  target_key := case
    when tg_op = 'INSERT' then
      'ranking-entry:' || new.id::text || ':published'
    else
      'ranking-entry:' || new.id::text || ':rank:'
        || coalesce(old.rank_value::text, 'none') || ':'
        || coalesce(new.rank_value::text, 'none')
  end;
  notification_title := case
    when tg_op = 'INSERT' then 'Official ranking update'
    else 'Your ranking changed'
  end;
  notification_message := case
    when tg_op = 'INSERT' then
      coalesce(target_year::text, 'Current') || ' ' || coalesce(target_division, 'division')
        || ' rankings have been updated.'
    else
      coalesce(target_year::text, 'Current') || ' ' || coalesce(target_division, 'division')
        || ' ranking moved from #' || coalesce(old.rank_value::text, '—')
        || ' to #' || coalesce(new.rank_value::text, '—') || '.'
  end;

  insert into public.member_notifications (
    recipient_user_id, title, message, notification_type, athlete_profile_key,
    season_year, division_label, previous_rank, new_rank, related_url, idempotency_key
  )
  select
    link.member_user_id,
    notification_title,
    notification_message,
    case when tg_op = 'INSERT' then 'ranking_update' else 'ranking_changed' end,
    link.athlete_profile_key,
    target_year,
    target_division,
    case when tg_op = 'INSERT' then null else old.rank_label end,
    new.rank_label,
    '/athlete-profile.html?athlete=' || link.athlete_profile_key,
    target_key || ':' || link.member_user_id::text
  from public.member_athlete_profile_links as link
  join public.member_profiles as profile
    on profile.user_id = link.member_user_id
   and profile.notify_rankings
  where link.source_athlete_id = new.source_athlete_id
  on conflict (idempotency_key) do nothing;

  return new;
end;
$$;

create trigger notify_ranking_entry_inserted
  after insert on public.ranking_entries
  for each row execute function public.notify_when_ranking_changes();

create trigger notify_ranking_entry_changed
  after update of rank_value on public.ranking_entries
  for each row execute function public.notify_when_ranking_changes();

create or replace function public.generate_scheduled_event_notifications()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  event_row public.events%rowtype;
  inserted_total integer := 0;
  inserted_count integer;
  days_until_close integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the scheduled server process can generate event notifications';
  end if;

  for event_row in
    select *
      from public.events
     where publication_status = 'published'
  loop
    if event_row.registration_opens_at is not null
       and event_row.registration_opens_at <= now()
       and event_row.registration_opens_at > now() - interval '24 hours' then
      inserted_count := public.create_event_audience_notifications(
        event_row,
        'registration_open',
        'registration-open',
        'Registration is open',
        'Registration is now open for ' || event_row.name || '.'
      );
      inserted_total := inserted_total + inserted_count;
    end if;

    if event_row.registration_closes_at is not null
       and event_row.registration_closes_at > now()
       and event_row.registration_closes_at <= now() + interval '72 hours' then
      days_until_close := greatest(1, ceil(extract(epoch from (event_row.registration_closes_at - now())) / 86400)::integer);
      inserted_count := public.create_event_audience_notifications(
        event_row,
        'registration_closing',
        'registration-closing',
        'Registration deadline approaching',
        'Registration for ' || event_row.name || ' closes in about '
          || days_until_close::text || ' day(s).'
      );
      inserted_total := inserted_total + inserted_count;
    end if;

    if event_row.start_date is not null
       and event_row.start_date >= (now() at time zone 'Asia/Manila')::date
       and event_row.start_date <= (now() at time zone 'Asia/Manila')::date + 7 then
      inserted_count := public.create_event_audience_notifications(
        event_row,
        'event_starting',
        'event-starting',
        'Competition starts soon',
        event_row.name || ' is scheduled to start within the next 7 days.'
      );
      inserted_total := inserted_total + inserted_count;
    end if;
  end loop;

  return inserted_total;
end;
$$;

revoke all on function public.generate_scheduled_event_notifications() from public, anon, authenticated;
grant execute on function public.generate_scheduled_event_notifications() to service_role;

-- Existing sync-created events stay marked as website_sync. Manual admin event
-- edits are not overwritten by the existing static-list synchronization RPC.
create or replace function public.admin_sync_dashboard_events(target_events jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  event_json jsonb;
  imported_events integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Only an active administrator can sync dashboard events';
  end if;
  if jsonb_typeof(target_events) is distinct from 'array' then
    raise exception 'An events array is required';
  end if;

  for event_json in select value from jsonb_array_elements(target_events)
  loop
    if nullif(event_json->>'name', '') is null
       or nullif(event_json->>'slug', '') is null then
      raise exception 'Every event must include a name and slug';
    end if;

    insert into public.events (
      name, slug, description, location, start_date, end_date, category,
      featured_image_path, publication_status, external_url, source_type
    )
    values (
      event_json->>'name',
      event_json->>'slug',
      nullif(event_json->>'description', ''),
      nullif(event_json->>'location', ''),
      nullif(event_json->>'start_date', '')::date,
      nullif(event_json->>'end_date', '')::date,
      nullif(event_json->>'category', ''),
      nullif(event_json->>'featured_image_path', ''),
      'published',
      nullif(event_json->>'external_url', ''),
      'website_sync'
    )
    on conflict (slug) do update
      set name = excluded.name,
          description = excluded.description,
          location = excluded.location,
          start_date = excluded.start_date,
          end_date = excluded.end_date,
          category = excluded.category,
          featured_image_path = excluded.featured_image_path,
          publication_status = excluded.publication_status,
          external_url = excluded.external_url
      where public.events.source_type = 'website_sync';

    imported_events := imported_events + 1;
  end loop;

  return jsonb_build_object('events_synced', imported_events);
end;
$$;

revoke all on function public.admin_sync_dashboard_events(jsonb) from public;
grant execute on function public.admin_sync_dashboard_events(jsonb) to authenticated;

grant select on public.events to anon, authenticated;
grant insert, update, delete on public.events to authenticated;

notify pgrst, 'reload schema';
