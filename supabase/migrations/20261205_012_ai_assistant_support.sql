-- Private member-status lookup and rate-limit storage for the UPSA AI assistant.
-- Apply after migrations 001-011 in staging, then verify the functions before production.

create or replace function public.get_my_membership_application_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  current_email text;
  application_status jsonb;
begin
  if current_user_id is null then
    raise exception 'Sign in to check your membership application';
  end if;

  select lower(trim(email))
    into current_email
    from auth.users
   where id = current_user_id
     and email_confirmed_at is not null;

  if current_email is null then
    return jsonb_build_object('found', false, 'reason', 'email_not_confirmed');
  end if;

  select jsonb_build_object(
      'found', true,
      'membership_plan', membership_plan,
      'review_status', review_status,
      'payment_status', payment_status,
      'submitted_at', submitted_at
    )
    into application_status
    from public.membership_applications
   where lower(trim(applicant_email)) = current_email
   order by submitted_at desc, created_at desc
   limit 1;

  return coalesce(application_status, jsonb_build_object('found', false));
end;
$$;

revoke all on function public.get_my_membership_application_status() from public, anon;
grant execute on function public.get_my_membership_application_status() to authenticated;

create table public.ai_assistant_rate_limits (
  key_hash text primary key
    check (key_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null,
  request_count integer not null
    check (request_count > 0),
  updated_at timestamptz not null default now()
);

alter table public.ai_assistant_rate_limits enable row level security;
revoke all on public.ai_assistant_rate_limits from public, anon, authenticated;
grant all on public.ai_assistant_rate_limits to service_role;

create or replace function public.consume_upsa_ai_rate_limit(
  client_key_hash text,
  max_requests integer,
  window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_time_value timestamptz := now();
  current_count integer;
begin
  if client_key_hash !~ '^[0-9a-f]{64}$'
     or max_requests not between 1 and 100
     or window_seconds not between 1 and 3600 then
    raise exception 'Invalid rate-limit parameters';
  end if;

  insert into public.ai_assistant_rate_limits as existing (
    key_hash, window_started_at, request_count, updated_at
  )
  values (
    client_key_hash, current_time_value, 1, current_time_value
  )
  on conflict (key_hash) do update
    set window_started_at = case
          when existing.window_started_at <= current_time_value - make_interval(secs => window_seconds)
            then current_time_value
          else existing.window_started_at
        end,
        request_count = case
          when existing.window_started_at <= current_time_value - make_interval(secs => window_seconds)
            then 1
          else existing.request_count + 1
        end,
        updated_at = current_time_value
  returning request_count into current_count;

  if random() < 0.01 then
    delete from public.ai_assistant_rate_limits
     where updated_at < current_time_value - interval '2 days';
  end if;

  return current_count <= max_requests;
end;
$$;

revoke all on function public.consume_upsa_ai_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_upsa_ai_rate_limit(text, integer, integer) to service_role;
