create table write_check_private.admin_attempts (
  bucket timestamptz not null,
  actor text not null,
  attempts integer not null check (attempts between 0 and 60),
  primary key (bucket, actor)
);
create table write_check_private.admin_sessions (
  session_hash text primary key check (session_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null
);
alter table write_check_private.admin_attempts enable row level security;
alter table write_check_private.admin_sessions enable row level security;
revoke all on write_check_private.admin_attempts, write_check_private.admin_sessions from public, anon, authenticated, service_role;

create or replace function public.write_check_admin_attempt(p_token text, p_actor text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  slot timestamptz := pg_catalog.date_bin('15 minutes', statement_timestamp(), '2000-01-01 00:00:00+00'::timestamptz);
  total integer;
begin
  perform write_check_private.require_token(p_token);
  if p_actor is null or p_actor !~ '^[0-9a-f]{64}$' then raise exception using errcode='22023', message='invalid actor'; end if;
  delete from write_check_private.admin_attempts a where a.bucket < slot - interval '15 minutes';
  delete from write_check_private.admin_sessions s where s.expires_at <= statement_timestamp();
  insert into write_check_private.admin_attempts values (slot, 'global', 0) on conflict do nothing;
  select a.attempts into total from write_check_private.admin_attempts a
    where a.bucket=slot and a.actor='global' for update;
  if total >= 60 then return false; end if;
  insert into write_check_private.admin_attempts as a values (slot, p_actor, 1)
    on conflict (bucket, actor) do update set attempts=a.attempts+1 where a.attempts < 8;
  if not found then return false; end if;
  update write_check_private.admin_attempts set attempts=attempts+1 where bucket=slot and actor='global';
  return true;
end;
$$;

create or replace function public.write_check_admin_open_session(p_token text, p_session text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform write_check_private.require_token(p_token);
  if p_session is null or p_session !~ '^[0-9a-f]{64}$' then raise exception using errcode='22023', message='invalid session'; end if;
  insert into write_check_private.admin_sessions(session_hash,expires_at)
    values (p_session,statement_timestamp()+interval '1 hour');
  return true;
end;
$$;

create or replace function write_check_private.require_admin_session(p_session text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_session is null or not exists (
    select 1 from write_check_private.admin_sessions s
     where s.session_hash = p_session and s.expires_at > statement_timestamp()
  ) then raise exception using errcode='PT401', message='admin session expired'; end if;
end;
$$;

create or replace function public.write_check_admin_close_session(p_token text, p_session text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform write_check_private.require_token(p_token);
  delete from write_check_private.admin_sessions where session_hash=p_session;
  return true;
end;
$$;

revoke all on function write_check_private.require_admin_session(text) from public, anon, authenticated, service_role;
revoke all on function public.write_check_admin_attempt(text,text), public.write_check_admin_open_session(text,text), public.write_check_admin_close_session(text,text) from public, anon, authenticated, service_role;
grant execute on function public.write_check_admin_attempt(text,text), public.write_check_admin_open_session(text,text), public.write_check_admin_close_session(text,text) to anon;
