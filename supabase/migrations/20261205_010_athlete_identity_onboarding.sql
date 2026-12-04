-- Secure account linking for existing athletes and automatic IDs for new athletes.

alter table public.member_athlete_profile_links
  add column if not exists identity_type text not null default 'existing'
    check (identity_type in ('existing', 'new'));

create sequence if not exists public.member_new_athlete_id_seq;

create index if not exists ranking_entries_source_athlete_id_idx
  on public.ranking_entries (source_athlete_id)
  where source_athlete_id is not null;

create policy "Admins can read all athlete profile links"
  on public.member_athlete_profile_links for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Members can submit their own athlete profile claims"
  on public.member_athlete_profile_claims;

create policy "Members can submit their own athlete profile claims"
  on public.member_athlete_profile_claims for insert
  to authenticated
  with check (
    claimant_user_id = auth.uid()
    and status = 'pending'
    and review_notes = ''
    and reviewed_at is null
    and not exists (
      select 1
        from public.member_athlete_profile_links as link
       where link.member_user_id = auth.uid()
    )
  );

create or replace function public.lock_member_athlete_claim_owner()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  account_status_value public.account_status;
begin
  if new.claimant_user_id is distinct from auth.uid() then
    raise exception 'You can only request a link for your own account';
  end if;
  if not exists (
    select 1
      from auth.users as auth_user
     where auth_user.id = new.claimant_user_id
       and auth_user.email_confirmed_at is not null
  ) then
    raise exception 'Confirm your account email before requesting an athlete profile link';
  end if;

  select profile.account_status
    into account_status_value
    from public.user_profiles as profile
   where profile.id = new.claimant_user_id
   for update;

  if not found or account_status_value <> 'active' then
    raise exception 'This account is not active';
  end if;
  if exists (
    select 1
      from public.member_athlete_profile_links as link
     where link.member_user_id = new.claimant_user_id
  ) then
    raise exception 'An athlete profile is already connected to this account';
  end if;

  return new;
end;
$$;

revoke all on function public.lock_member_athlete_claim_owner() from public, anon, authenticated;

drop trigger if exists lock_member_athlete_claim_owner
  on public.member_athlete_profile_claims;

create trigger lock_member_athlete_claim_owner
  before insert on public.member_athlete_profile_claims
  for each row execute function public.lock_member_athlete_claim_owner();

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
    generated_athlete_id := 'UPSA-N' || lpad(
      nextval('public.member_new_athlete_id_seq')::text,
      6,
      '0'
    );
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

create or replace function public.admin_review_member_athlete_claim(
  target_claim_id uuid,
  decision text,
  reviewer_notes text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  claim_row public.member_athlete_profile_claims%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Only an active administrator can review athlete claims';
  end if;
  if decision is null or decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected';
  end if;
  if char_length(coalesce(reviewer_notes, '')) > 1000 then
    raise exception 'Review notes must be 1000 characters or fewer';
  end if;

  select *
    into claim_row
    from public.member_athlete_profile_claims
   where id = target_claim_id
   for update;

  if not found or claim_row.status <> 'pending' then
    raise exception 'Athlete claim does not exist or is no longer pending';
  end if;

  perform 1
    from public.user_profiles as profile
   where profile.id = claim_row.claimant_user_id
   for update;

  if decision = 'approved' then
    if not exists (
      select 1
        from public.user_profiles as profile
        join auth.users as auth_user on auth_user.id = profile.id
       where profile.id = claim_row.claimant_user_id
         and profile.account_status = 'active'
         and auth_user.email_confirmed_at is not null
    ) then
      raise exception 'The claimant account must be active with a confirmed email before approval.';
    end if;

    if not exists (
      select 1
        from public.ranking_entries as ranking
       where ranking.source_athlete_id = claim_row.source_athlete_id
    ) then
      raise exception 'Athlete ID was not found in synced rankings. Sync official rankings before approving this request.';
    end if;

    if exists (
      select seasons.year
        from public.ranking_entries as ranking
        join public.seasons as seasons on seasons.id = ranking.season_id
       where ranking.source_athlete_id = claim_row.source_athlete_id
       group by seasons.year
      having count(distinct lower(trim(ranking.source_name))) > 1
    ) then
      raise exception 'This Athlete ID maps to conflicting names in the same ranking year and needs UPSA data review.';
    end if;

    if exists (
      select 1
        from public.member_athlete_profile_links as link
       where link.source_athlete_id = claim_row.source_athlete_id
          or link.member_user_id = claim_row.claimant_user_id
    ) then
      raise exception 'This Athlete ID or account is already connected to another verified athlete profile.';
    end if;

    insert into public.member_athlete_profile_links (
      member_user_id,
      source_athlete_id,
      athlete_profile_key,
      identity_type
    )
    values (
      claim_row.claimant_user_id,
      claim_row.source_athlete_id,
      'id:' || claim_row.source_athlete_id,
      'existing'
    );
  end if;

  update public.member_athlete_profile_claims
     set status = decision,
         review_notes = coalesce(reviewer_notes, ''),
         reviewed_at = timezone('utc', now())
   where id = target_claim_id;

  insert into public.admin_activity_logs (
    actor_profile_id,
    action,
    entity_type,
    entity_id,
    changes
  )
  values (
    auth.uid(),
    'review_athlete_profile_claim',
    'member_athlete_profile_claim',
    target_claim_id,
    jsonb_build_object(
      'status', jsonb_build_object('old', 'pending', 'new', decision),
      'source_athlete_id', claim_row.source_athlete_id
    )
  );
end;
$$;

revoke all on function public.admin_review_member_athlete_claim(uuid, text, text) from public;
grant execute on function public.admin_review_member_athlete_claim(uuid, text, text) to authenticated;
