-- Metadata only. Old basic events have no reliable record of the requested mode.
alter table write_check_private.check_events add column completion_path text
  check (completion_path is null or
    (mode='gpt' and completion_path='gpt') or
    (mode='basic' and completion_path in ('basic','daily_limit','provider_limit','unconfigured',
      'access_denied','no_excerpt','quota_unavailable','provider_error','timeout','invalid_response','transport')));

create table write_check_private.result_access (
  event_id uuid not null references write_check_private.check_events(id) on delete cascade,
  opened_at timestamptz not null default clock_timestamp()
);
alter table write_check_private.result_access enable row level security;
revoke all on write_check_private.result_access from public, anon, authenticated, service_role;
create index write_check_access_time_idx on write_check_private.result_access(opened_at desc);

-- Keep the old API callable during deployment. Reuse its authorization, validation,
-- idempotency, opt-in retention and withdrawal logic in this same transaction.
create function write_check_private.write_check_record_outcome(
  p_token text, p_id uuid, p_mode text, p_field text, p_purpose text, p_genre text, p_input text,
  p_sentences int, p_review int, p_signals jsonb, p_consent boolean, p_delete_hash text, p_report jsonb, p_outcome text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare receipt jsonb;
begin
  receipt := write_check_private.write_check_record(p_token,p_id,p_mode,p_field,p_purpose,p_genre,
    p_input,p_sentences,p_review,p_signals,p_consent,p_delete_hash,p_report);
  if p_outcome is null then raise sqlstate '22023' using message='missing completion path'; end if;
  if (receipt->>'created')::boolean then
    update write_check_private.check_events set completion_path=p_outcome where id=p_id;
  end if;
  return receipt;
end;
$$;
revoke all on function write_check_private.write_check_record_outcome(text,uuid,text,text,text,text,text,int,int,jsonb,boolean,text,jsonb,text) from public, anon, authenticated, service_role;
grant execute on function write_check_private.write_check_record_outcome(text,uuid,text,text,text,text,text,int,int,jsonb,boolean,text,jsonb,text) to anon;

create function public.write_check_record_outcome(
  p_token text, p_id uuid, p_mode text, p_field text, p_purpose text, p_genre text, p_input text,
  p_sentences int, p_review int, p_signals jsonb, p_consent boolean, p_delete_hash text, p_report jsonb, p_outcome text
) returns jsonb language sql security invoker set search_path = ''
  return write_check_private.write_check_record_outcome(p_token,p_id,p_mode,p_field,p_purpose,p_genre,
    p_input,p_sentences,p_review,p_signals,p_consent,p_delete_hash,p_report,p_outcome);
revoke all on function public.write_check_record_outcome(text,uuid,text,text,text,text,text,int,int,jsonb,boolean,text,jsonb,text) from public, anon, authenticated, service_role;
grant execute on function public.write_check_record_outcome(text,uuid,text,text,text,text,text,int,int,jsonb,boolean,text,jsonb,text) to anon;

create or replace function write_check_private.write_check_detail(p_token text,p_session text,p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare payload jsonb;
begin
  perform write_check_private.require_token(p_token);
  perform write_check_private.require_admin_session(p_session);
  select jsonb_build_object('id',r.event_id,'text',r.report#>>'{basic,text}','report',r.report,
    'expires_at',r.expires_at) into payload from write_check_private.retained r
    where event_id=p_id and expires_at>statement_timestamp();
  if found then
    insert into write_check_private.result_access(event_id) values (p_id);
  end if;
  return payload;
end;
$$;

-- HYUNDO Master exposes api; clean installs without that schema expose public.
do $$
begin
  if to_regprocedure('api.write_check_detail(text,text,uuid)') is not null then
    alter function public.write_check_record_outcome(text,uuid,text,text,text,text,text,int,int,jsonb,boolean,text,jsonb,text) set schema api;
    alter function api.write_check_detail(text,text,uuid) volatile;
  else
    alter function public.write_check_detail(text,text,uuid) volatile;
  end if;
end;
$$;

create or replace function write_check_private.write_check_dashboard(p_token text,p_session text,p_days integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform write_check_private.require_token(p_token);
  perform write_check_private.require_admin_session(p_session);
  if p_days is null or p_days not in (7,30,90) then raise sqlstate '22023' using message = 'invalid period'; end if;
  with boundary as (
    select (now() at time zone 'Asia/Seoul')::date as today
  ), events as materialized (
    select e.*, (e.created_at at time zone 'Asia/Seoul') as local_time
    from write_check_private.check_events e, boundary b
    where e.created_at >= (b.today - (p_days-1))::timestamp at time zone 'Asia/Seoul'
      and e.created_at < (b.today + 1)::timestamp at time zone 'Asia/Seoul'
  ), outcomes as (
    select coalesce(completion_path,case when mode='gpt' then 'gpt' else 'legacy_basic' end) as label,
      count(*) as count from events group by 1
  ), access_log as (
    select a.event_id,a.opened_at from write_check_private.result_access a, boundary b
    where a.opened_at >= (b.today-(p_days-1))::timestamp at time zone 'Asia/Seoul'
      and a.opened_at > statement_timestamp()-interval '30 days'
    order by a.opened_at desc,a.event_id limit 25
  ), daily as (
    select local_time::date as day, count(*) filter(where mode='basic') as basic,
      count(*) filter(where mode='gpt') as gpt from events group by 1
  ), hourly as (
    select extract(hour from local_time)::int as hour,count(*) as count from events group by 1
  ), categories as (
    select t.kind,t.label,count(*) as count from events e
    cross join lateral (values ('fields',e.field),('purposes',e.purpose),('genres',e.genre),('inputs',e.input_method)) t(kind,label)
    group by 1,2
  ), patterns as (
    select field,purpose,mode,input_method,count(*) as count from events group by 1,2,3,4
    order by count desc,field,purpose,mode,input_method limit 12
  ), signals as (
    select s.label,sum(s.value::int) as count from events e
    cross join lateral jsonb_each_text(e.signals) s(label,value) group by 1
  ), recent as (
    select e.id,e.created_at,e.mode,e.field,e.purpose,e.genre,e.input_method,e.sentence_count,e.review_count,
      e.retain_consent,e.expires_at,e.withdrawn_at,
      exists(select from write_check_private.retained r where r.event_id=e.id and r.expires_at>now()) as has_content
    from events e where e.retain_consent order by e.created_at desc,e.id limit 25
  )
  select jsonb_build_object(
    'total',count(*),'basic',count(*) filter(where mode='basic'),'gpt',count(*) filter(where mode='gpt'),
    'retained',(select count(*) from events e join write_check_private.retained r on r.event_id=e.id where r.expires_at>now()),
    'outcomes',coalesce((select jsonb_agg(to_jsonb(o) order by count desc,label) from outcomes o),'[]'),
    'access_log',coalesce((select jsonb_agg(to_jsonb(a) order by opened_at desc,event_id) from access_log a),'[]'),
    'days',(select jsonb_agg(jsonb_build_object('day',b.today-n,'basic',coalesce(d.basic,0),'gpt',coalesce(d.gpt,0)) order by n desc)
            from boundary b cross join generate_series(0,p_days-1) n left join daily d on d.day=b.today-n),
    'hours',(select jsonb_agg(jsonb_build_object('hour',n,'count',coalesce(h.count,0)) order by n)
             from generate_series(0,23) n left join hourly h on h.hour=n),
    'fields',coalesce((select jsonb_agg(jsonb_build_object('label',label,'count',count) order by count desc,label) from categories where kind='fields'),'[]'),
    'purposes',coalesce((select jsonb_agg(jsonb_build_object('label',label,'count',count) order by count desc,label) from categories where kind='purposes'),'[]'),
    'patterns',coalesce((select jsonb_agg(to_jsonb(p) order by count desc,field,purpose,mode,input_method) from patterns p),'[]'),
    'genres',coalesce((select jsonb_agg(jsonb_build_object('label',label,'count',count) order by count desc,label) from categories where kind='genres'),'[]'),
    'inputs',coalesce((select jsonb_agg(jsonb_build_object('label',label,'count',count) order by count desc,label) from categories where kind='inputs'),'[]'),
    'signals',coalesce((select jsonb_agg(to_jsonb(s) order by count desc,label) from signals s),'[]'),
    'recent',coalesce((select jsonb_agg(to_jsonb(r) order by created_at desc,id) from recent r),'[]')
  ) into result from events;
  return result;
end;
$$;

create or replace function write_check_private.purge_expired() returns void
language sql security invoker set search_path = '' as $$
  delete from write_check_private.retained where expires_at <= now();
  delete from write_check_private.result_access where opened_at <= now() - interval '30 days';
$$;

notify pgrst, 'reload schema';
