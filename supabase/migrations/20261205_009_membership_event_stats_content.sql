-- Membership eligibility, event registration fees, regional analytics, and page content.
-- Apply after migrations 001-008 in staging before production.

alter table public.events
  add column if not exists entry_fee numeric(10, 2)
    check (entry_fee is null or entry_fee >= 0);

alter table public.membership_applications
  add column if not exists one_time_event_id uuid
    references public.events(id) on delete set null;

alter table public.event_registrations
  add column if not exists participant_region text not null default 'Unspecified'
    check (participant_region in (
      'Unspecified',
      'National Capital Region',
      'Cordillera Administrative Region',
      'Ilocos Region',
      'Cagayan Valley',
      'Central Luzon',
      'CALABARZON',
      'MIMAROPA',
      'Bicol Region',
      'Western Visayas',
      'Negros Island Region',
      'Central Visayas',
      'Eastern Visayas',
      'Zamboanga Peninsula',
      'Northern Mindanao',
      'Davao Region',
      'SOCCSKSARGEN',
      'Caraga',
      'Bangsamoro Autonomous Region in Muslim Mindanao'
    )),
  add column if not exists entry_fee_amount numeric(10, 2) not null default 0
    check (entry_fee_amount >= 0),
  add column if not exists payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'paid')),
  add column if not exists payment_updated_at timestamptz,
  add column if not exists payment_updated_by uuid references auth.users(id) on delete set null;

create index if not exists membership_applications_one_time_event_idx
  on public.membership_applications (one_time_event_id)
  where one_time_event_id is not null;

create index if not exists event_registrations_payment_status_idx
  on public.event_registrations (event_id, payment_status, status);

create or replace function public.get_my_event_membership_status(target_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  current_email text;
  manila_today date := (now() at time zone 'Asia/Manila')::date;
  annual_expiry date;
  one_time_event_id uuid;
begin
  if current_user_id is null then
    raise exception 'Sign in to check membership status';
  end if;

  select lower(trim(email))
    into current_email
    from auth.users
   where id = current_user_id
     and email_confirmed_at is not null;

  if current_email is null then
    return jsonb_build_object(
      'membership_type', 'None',
      'status', 'No active membership',
      'valid_until', null,
      'event_id', null
    );
  end if;

  if not exists (
    select 1
      from public.events
     where id = target_event_id
  ) then
    raise exception 'This event is unavailable';
  end if;

  select make_date(extract(year from application.submitted_at at time zone 'Asia/Manila')::integer, 12, 31)
    into annual_expiry
    from public.membership_applications as application
   where lower(trim(application.applicant_email)) = current_email
     and application.review_status = 'approved'
     and application.payment_status = 'confirmed'
     and regexp_replace(lower(application.membership_plan), '[^a-z]', '', 'g') like '%annual%'
     and make_date(extract(year from application.submitted_at at time zone 'Asia/Manila')::integer, 12, 31) >= manila_today
   order by application.submitted_at desc
   limit 1;

  if annual_expiry is not null then
    return jsonb_build_object(
      'membership_type', 'Annual',
      'status', 'Active',
      'valid_until', annual_expiry,
      'event_id', null
    );
  end if;

  select application.one_time_event_id
    into one_time_event_id
    from public.membership_applications as application
   where lower(trim(application.applicant_email)) = current_email
     and application.review_status = 'approved'
     and application.payment_status = 'confirmed'
     and regexp_replace(lower(application.membership_plan), '[^a-z]', '', 'g') like '%onetime%'
     and application.one_time_event_id = target_event_id
   order by application.submitted_at desc
   limit 1;

  if one_time_event_id is not null then
    return jsonb_build_object(
      'membership_type', 'One-Time',
      'status', 'Active',
      'valid_until', null,
      'event_id', one_time_event_id
    );
  end if;

  return jsonb_build_object(
    'membership_type', 'None',
    'status', 'No active membership',
    'valid_until', null,
    'event_id', null
  );
end;
$$;

revoke all on function public.get_my_event_membership_status(uuid) from public, anon;
grant execute on function public.get_my_event_membership_status(uuid) to authenticated;

create or replace function public.admin_update_membership_application_details(
  target_application_id uuid,
  new_review_status text,
  new_payment_status text,
  new_review_notes text,
  new_one_time_event_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  application_row public.membership_applications%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Only an active administrator can update membership applications';
  end if;
  if new_review_status not in ('pending', 'under_review', 'approved', 'rejected') then
    raise exception 'Invalid membership review status';
  end if;
  if new_payment_status not in ('unverified', 'pending', 'confirmed', 'rejected', 'not_required') then
    raise exception 'Invalid payment status';
  end if;
  if char_length(coalesce(new_review_notes, '')) > 1000 then
    raise exception 'Review notes must be 1000 characters or fewer';
  end if;

  select *
    into application_row
    from public.membership_applications
   where id = target_application_id
   for update;

  if not found then
    raise exception 'Membership application does not exist';
  end if;
  if new_one_time_event_id is not null
     and regexp_replace(lower(application_row.membership_plan), '[^a-z]', '', 'g') not like '%onetime%' then
    raise exception 'Only One-Time Membership applications can be assigned to an event';
  end if;
  if regexp_replace(lower(application_row.membership_plan), '[^a-z]', '', 'g') like '%onetime%'
     and new_review_status = 'approved'
     and new_payment_status = 'confirmed'
     and new_one_time_event_id is null then
    raise exception 'Select the event covered by this One-Time Membership before approving it as paid';
  end if;
  if new_one_time_event_id is not null and not exists (
    select 1
      from public.events
     where id = new_one_time_event_id
  ) then
    raise exception 'The selected event does not exist';
  end if;

  update public.membership_applications
     set review_status = new_review_status,
         payment_status = new_payment_status,
         review_notes = coalesce(new_review_notes, ''),
         one_time_event_id = new_one_time_event_id,
         reviewed_by = auth.uid(),
         reviewed_at = timezone('utc', now()),
         updated_at = timezone('utc', now())
   where id = target_application_id;

  insert into public.admin_activity_logs (
    actor_profile_id, action, entity_type, entity_id, changes
  )
  values (
    auth.uid(),
    'review_membership_application',
    'membership_application',
    target_application_id,
    jsonb_build_object(
      'review_status', jsonb_build_object('old', application_row.review_status, 'new', new_review_status),
      'payment_status', jsonb_build_object('old', application_row.payment_status, 'new', new_payment_status),
      'one_time_event_id', jsonb_build_object('old', application_row.one_time_event_id, 'new', new_one_time_event_id)
    )
  );
end;
$$;

revoke all on function public.admin_update_membership_application_details(uuid, text, text, text, uuid) from public;
grant execute on function public.admin_update_membership_application_details(uuid, text, text, text, uuid) to authenticated;

create or replace function public.admin_update_event_registration_payment(
  target_registration_id uuid,
  new_payment_status text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  registration_row public.event_registrations%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Only an active administrator can update registration payments';
  end if;
  if new_payment_status not in ('paid', 'unpaid') then
    raise exception 'Payment status must be paid or unpaid';
  end if;

  select *
    into registration_row
    from public.event_registrations
   where id = target_registration_id
   for update;

  if not found then
    raise exception 'Event registration does not exist';
  end if;

  update public.event_registrations
     set payment_status = new_payment_status,
         payment_updated_at = timezone('utc', now()),
         payment_updated_by = auth.uid()
   where id = target_registration_id;

  insert into public.admin_activity_logs (
    actor_profile_id, action, entity_type, entity_id, changes
  )
  values (
    auth.uid(),
    'update_event_registration_payment',
    'event_registration',
    target_registration_id,
    jsonb_build_object(
      'payment_status', jsonb_build_object('old', registration_row.payment_status, 'new', new_payment_status)
    )
  );
end;
$$;

revoke all on function public.admin_update_event_registration_payment(uuid, text) from public;
grant execute on function public.admin_update_event_registration_payment(uuid, text) to authenticated;

drop function if exists public.register_for_event(
  uuid, text, text, text, date, text, text, text, text, text, text, text, boolean
);

create function public.register_for_event(
  target_event_id uuid,
  target_participant_name text,
  target_participant_address text,
  target_participant_region text,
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
  current_email text;
  linked_athlete public.member_athlete_profile_links%rowtype;
  target_event public.events%rowtype;
  registration public.event_registrations%rowtype;
  existing_division text;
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
  if target_event.entry_fee is null then
    raise exception 'The event registration fee has not been set. Contact UPSA.';
  end if;

  if concat_ws(' ', target_event.category, target_event.name)
     ~* 'national([[:space:]]+surfing)?[[:space:]]+tour' then
    select lower(trim(email))
      into current_email
      from auth.users
     where id = current_user_id
       and email_confirmed_at is not null;

    if current_email is null or not (
      exists (
        select 1
          from public.membership_applications as application
         where lower(trim(application.applicant_email)) = current_email
           and application.review_status = 'approved'
           and application.payment_status = 'confirmed'
           and regexp_replace(lower(application.membership_plan), '[^a-z]', '', 'g') like '%annual%'
           and make_date(extract(year from application.submitted_at at time zone 'Asia/Manila')::integer, 12, 31) >= manila_today
      )
      or exists (
        select 1
          from public.membership_applications as application
         where lower(trim(application.applicant_email)) = current_email
           and application.review_status = 'approved'
           and application.payment_status = 'confirmed'
           and regexp_replace(lower(application.membership_plan), '[^a-z]', '', 'g') like '%onetime%'
           and application.one_time_event_id = target_event.id
      )
    ) then
      raise exception 'An active UPSA Annual or One-Time membership for this National Tour event is required';
    end if;
  end if;

  if nullif(trim(target_participant_name), '') is null
     or char_length(trim(target_participant_name)) > 160
     or target_participant_address is null
     or nullif(trim(target_participant_address), '') is null
     or char_length(trim(target_participant_address)) > 500
     or target_participant_region is null
     or target_participant_region not in (
       'National Capital Region',
       'Cordillera Administrative Region',
       'Ilocos Region',
       'Cagayan Valley',
       'Central Luzon',
       'CALABARZON',
       'MIMAROPA',
       'Bicol Region',
       'Western Visayas',
       'Negros Island Region',
       'Central Visayas',
       'Eastern Visayas',
       'Zamboanga Peninsula',
       'Northern Mindanao',
       'Davao Region',
       'SOCCSKSARGEN',
       'Caraga',
       'Bangsamoro Autonomous Region in Muslim Mindanao'
     )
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

  select division
    into existing_division
    from public.event_registrations
   where event_id = target_event.id
     and member_user_id = current_user_id;

  if found then
    if existing_division in ('mens_open_shortboard', 'womens_open_shortboard', 'junior_boys', 'junior_girls')
       and target_division in ('mens_open_shortboard', 'womens_open_shortboard', 'junior_boys', 'junior_girls') then
      raise exception 'Double shortboard divisions are not allowed. Only one division may be entered per event.';
    end if;
    raise exception 'Only one division may be entered per event for each account.';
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
    participant_region,
    participant_home_break,
    participant_birth_date,
    participant_gender,
    participant_contact_number,
    participant_email,
    participant_shirt_size,
    division,
    age_proof_path,
    minor_waiver_path,
    entry_fee_amount
  )
  values (
    target_event.id,
    current_user_id,
    linked_athlete.source_athlete_id,
    linked_athlete.athlete_profile_key,
    trim(target_participant_name),
    trim(target_participant_address),
    target_participant_region,
    trim(coalesce(target_participant_home_break, '')),
    target_participant_birth_date,
    target_participant_gender,
    trim(target_participant_contact_number),
    lower(trim(target_participant_email)),
    target_participant_shirt_size,
    target_division,
    target_age_proof_path,
    nullif(target_minor_waiver_path, ''),
    target_event.entry_fee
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

revoke all on function public.register_for_event(uuid, text, text, text, text, date, text, text, text, text, text, text, text, boolean) from public, anon;
grant execute on function public.register_for_event(uuid, text, text, text, text, date, text, text, text, text, text, text, text, boolean) to authenticated;

create table public.site_page_content (
  page_path text primary key
    check (
      page_path ~ '^/[A-Za-z0-9._/-]+$'
      and page_path not like '%..%'
      and page_path not like '%//%'
    ),
  content_html text not null default ''
    check (char_length(content_html) <= 100000),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.site_page_content enable row level security;

create policy "Published site page content is readable"
  on public.site_page_content for select
  to anon, authenticated
  using (true);

create policy "Admins manage site page content"
  on public.site_page_content for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select on public.site_page_content to anon, authenticated;
revoke insert, update, delete on public.site_page_content from anon, authenticated;
grant insert, update, delete on public.site_page_content to authenticated;

insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
)
values (
  'site-content-images',
  'site-content-images',
  true,
  8388608,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set name = excluded.name,
    public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Public can read site content images"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'site-content-images');

create policy "Admins can upload site content images"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'site-content-images'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_admin()
  );

create policy "Admins can update site content images"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'site-content-images'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_admin()
  )
  with check (
    bucket_id = 'site-content-images'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_admin()
  );

create policy "Admins can delete site content images"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'site-content-images'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_admin()
  );

grant select on public.news_articles to anon, authenticated;
grant insert, update, delete on public.news_articles to authenticated;
