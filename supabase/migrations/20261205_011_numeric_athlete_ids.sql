-- Align automatically issued Athlete IDs with the numeric IDs in official rankings.

do $$
declare
  highest_numeric_id bigint;
  legacy_link record;
  candidate_id bigint;
  new_athlete_id text;
begin
  select coalesce(max(existing_ids.value), 25000)
    into highest_numeric_id
    from (
      select source_athlete_id::bigint as value
        from public.ranking_entries
       where source_athlete_id ~ '^[0-9]{5}$'
      union all
      select source_athlete_id::bigint
        from public.athletes
       where source_athlete_id ~ '^[0-9]{5}$'
      union all
      select source_athlete_id::bigint
        from public.athlete_source_identities
       where source_athlete_id ~ '^[0-9]{5}$'
      union all
      select source_athlete_id::bigint
        from public.member_athlete_profile_links
       where source_athlete_id ~ '^[0-9]{5}$'
      union all
      select source_athlete_id::bigint
        from public.member_athlete_profile_claims
       where source_athlete_id ~ '^[0-9]{5}$'
      union all
      select source_athlete_id::bigint
        from public.event_registrations
       where source_athlete_id ~ '^[0-9]{5}$'
    ) as existing_ids;

  if highest_numeric_id > 99999 then
    raise exception 'Existing numeric Athlete IDs exceed the supported five-digit range.';
  end if;

  perform setval(
    'public.member_new_athlete_id_seq',
    greatest(highest_numeric_id, 25000),
    true
  );

  for legacy_link in
    select member_user_id, source_athlete_id
      from public.member_athlete_profile_links
     where identity_type = 'new'
       and source_athlete_id ~ '^UPSA-N[0-9]+$'
     order by created_at, member_user_id
     for update
  loop
    if exists (
      select 1
        from public.ranking_entries
       where source_athlete_id = legacy_link.source_athlete_id
    ) or exists (
      select 1
        from public.athletes
       where source_athlete_id = legacy_link.source_athlete_id
    ) or exists (
      select 1
        from public.athlete_source_identities
       where source_athlete_id = legacy_link.source_athlete_id
    ) then
      raise exception 'Legacy ID % is already used in official athlete data; resolve it manually before applying this migration.',
        legacy_link.source_athlete_id;
    end if;

    if exists (
      select 1
        from public.member_athlete_profile_claims
       where source_athlete_id = legacy_link.source_athlete_id
         and status in ('pending', 'approved')
    ) then
      raise exception 'Legacy ID % has an active claim; resolve it manually before applying this migration.',
        legacy_link.source_athlete_id;
    end if;

    if exists (
      select 1
        from public.event_registrations
       where source_athlete_id = legacy_link.source_athlete_id
         and member_user_id <> legacy_link.member_user_id
    ) then
      raise exception 'Legacy ID % is attached to registrations for another account.',
        legacy_link.source_athlete_id;
    end if;

    loop
      candidate_id := nextval('public.member_new_athlete_id_seq');
      if candidate_id > 99999 then
        raise exception 'No unused five-digit Athlete IDs remain.';
      end if;
      new_athlete_id := candidate_id::text;

      exit when not exists (
        select 1 from public.ranking_entries
         where source_athlete_id = new_athlete_id
      )
      and not exists (
        select 1 from public.athletes
         where source_athlete_id = new_athlete_id
      )
      and not exists (
        select 1 from public.athlete_source_identities
         where source_athlete_id = new_athlete_id
      )
      and not exists (
        select 1 from public.member_athlete_profile_links
         where source_athlete_id = new_athlete_id
      )
      and not exists (
        select 1 from public.member_athlete_profile_claims
         where source_athlete_id = new_athlete_id
      )
      and not exists (
        select 1 from public.event_registrations
         where source_athlete_id = new_athlete_id
      );
    end loop;

    update public.member_athlete_profile_links
       set source_athlete_id = new_athlete_id,
           athlete_profile_key = 'id:' || new_athlete_id
     where member_user_id = legacy_link.member_user_id;

    update public.event_registrations
       set source_athlete_id = new_athlete_id,
           athlete_profile_key = 'id:' || new_athlete_id
     where member_user_id = legacy_link.member_user_id
       and source_athlete_id = legacy_link.source_athlete_id;

    update public.member_notifications
       set athlete_profile_key = 'id:' || new_athlete_id
     where recipient_user_id = legacy_link.member_user_id
       and athlete_profile_key = 'id:' || legacy_link.source_athlete_id;
  end loop;
end;
$$;

create or replace function public.create_my_new_athlete_id()
returns text
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  account_status_value public.account_status;
  existing_link public.member_athlete_profile_links%rowtype;
  candidate_id bigint;
  generated_athlete_id text;
begin
  if current_user_id is null then
    raise exception 'Sign in to create a new athlete ID';
  end if;
  if not exists (
    select 1
      from auth.users as auth_user
     where auth_user.id = current_user_id
       and auth_user.email_confirmed_at is not null
  ) then
    raise exception 'Confirm your account email before creating an Athlete ID';
  end if;

  select profile.account_status
    into account_status_value
    from public.user_profiles as profile
   where profile.id = current_user_id
   for update;

  if not found or account_status_value <> 'active' then
    raise exception 'This account is not active';
  end if;

  select *
    into existing_link
    from public.member_athlete_profile_links as link
   where link.member_user_id = current_user_id;

  if found then
    if existing_link.identity_type = 'new' then
      return existing_link.source_athlete_id;
    end if;
    raise exception 'An existing athlete profile is already connected to this account';
  end if;

  if exists (
    select 1
      from public.member_athlete_profile_claims as claim
     where claim.claimant_user_id = current_user_id
       and claim.status in ('pending', 'approved')
  ) then
    raise exception 'Resolve your existing Athlete ID request before creating a new athlete ID';
  end if;

  loop
    candidate_id := nextval('public.member_new_athlete_id_seq');
    if candidate_id > 99999 then
      raise exception 'No unused five-digit Athlete IDs remain. Contact UPSA.';
    end if;
    generated_athlete_id := candidate_id::text;

    exit when not exists (
      select 1
        from public.member_athlete_profile_links as link
       where link.source_athlete_id = generated_athlete_id
    )
    and not exists (
      select 1
        from public.ranking_entries as ranking
       where ranking.source_athlete_id = generated_athlete_id
    )
    and not exists (
      select 1
        from public.athletes as athlete
       where athlete.source_athlete_id = generated_athlete_id
    )
    and not exists (
      select 1
        from public.athlete_source_identities as identity
       where identity.source_athlete_id = generated_athlete_id
    )
    and not exists (
      select 1
        from public.member_athlete_profile_claims as claim
       where claim.source_athlete_id = generated_athlete_id
    )
    and not exists (
      select 1
        from public.event_registrations as registration
       where registration.source_athlete_id = generated_athlete_id
    );
  end loop;

  insert into public.member_athlete_profile_links (
    member_user_id,
    source_athlete_id,
    athlete_profile_key,
    identity_type
  )
  values (
    current_user_id,
    generated_athlete_id,
    'id:' || generated_athlete_id,
    'new'
  );

  return generated_athlete_id;
end;
$$;

revoke all on function public.create_my_new_athlete_id() from public, anon;
grant execute on function public.create_my_new_athlete_id() to authenticated;
