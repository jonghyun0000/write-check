-- Run in a disposable PostgreSQL database after all migrations using the public API schema. All fixtures are rolled back.
\set ON_ERROR_STOP on
begin;
insert into write_check_private.server_credentials(singleton,token_sha256)
  values(true,sha256(convert_to('write-check-synthetic-test-token-0123456789','UTF8')))
  on conflict(singleton) do update set token_sha256=excluded.token_sha256;
set local role anon;
do $$
declare
  tok constant text := 'write-check-synthetic-test-token-0123456789';
  session_hash constant text := repeat('c',64);
  id1 constant uuid := 'ad39a56e-c977-46c6-94e5-f460f761448e';
  id2 constant uuid := 'f1c63c18-5391-425a-9960-9686436f650a';
  id3 constant uuid := '124a0c7d-83e3-4c51-bf27-0b581bd33d04';
  signals constant jsonb := '{"length":0,"source":0,"flow":0,"repetition":0,"endings":0,"gpt":0}';
  basic constant jsonb := '{"basic":{"text":"합성 학생 글.","options":{"genre":"보고서"},"sentences":[{}],"counts":{"total":1,"review":0}}}';
  res jsonb; dashboard jsonb; before_total int;
begin
  assert not has_table_privilege('anon','write_check_private.retained','SELECT');
  assert not has_table_privilege('anon','write_check_private.result_access','SELECT,INSERT');
  assert not has_table_privilege('authenticated','write_check_private.result_access','SELECT,INSERT');
  assert not has_table_privilege('service_role','write_check_private.result_access','SELECT,INSERT');
  assert not has_function_privilege('authenticated','public.write_check_record_outcome(text,uuid,text,text,text,text,text,int,int,jsonb,boolean,text,jsonb,text)','EXECUTE');
  assert not has_table_privilege('authenticated','write_check_private.check_events','SELECT');
  assert not has_table_privilege('service_role','write_check_private.retained','SELECT');
  assert not has_function_privilege('anon','write_check_private.require_token(text)','EXECUTE');
  assert not exists(select from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and left(p.proname,12)='write_check_' and p.prosecdef);
  begin
    perform public.write_check_dashboard('bad',session_hash,7);
    raise exception 'accepted a bad token';
  exception when sqlstate 'PT403' then null; end;
  begin
    perform public.write_check_dashboard(tok,'invalid-session',7);
    raise exception 'accepted a bad admin session';
  exception when sqlstate 'PT401' then null; end;
  perform public.write_check_admin_open_session(tok,session_hash);
  before_total := (public.write_check_dashboard(tok,session_hash,7)->>'total')::int;
  res := public.write_check_record(tok,id1,'basic','미선택','미선택','보고서','paste',1,0,signals,false,null,null);
  assert (res->>'created')::boolean and not (res->>'saved')::boolean;
  begin
    perform public.write_check_record(tok,id1,'basic','미선택','미선택','보고서','paste',1,0,signals,false,null,basic);
    raise exception 'accepted nonconsensual source text';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.write_check_record(tok,id1,'basic','미선택','미선택','보고서','paste',1,0,signals||'{"identifier":0}',false,null,null);
    raise exception 'accepted arbitrary keys in metadata';
  exception when invalid_parameter_value then null; end;
  res := public.write_check_record(tok,id2,'basic','교육','제출 전 퇴고','보고서','pdf',1,0,signals,true,repeat('d',64),basic);
  assert (res->>'saved')::boolean and (res->>'created')::boolean;
  assert abs(extract(epoch from ((res->>'expires_at')::timestamptz-now()))-2592000) < 1;
  res := public.write_check_record(tok,id2,'basic','교육','제출 전 퇴고','보고서','pdf',1,0,signals,true,repeat('a',64),basic);
  assert (res->>'saved')::boolean and not (res->>'created')::boolean;
  begin
    perform public.write_check_detail(tok,'invalid-session',id2);
    raise exception 'accepted an invalid session';
  exception when sqlstate 'PT401' then null; end;
  assert public.write_check_detail(tok,session_hash,id1) is null;
  assert public.write_check_detail(tok,session_hash,id2)->>'text'='합성 학생 글.';
  res := public.write_check_record(tok,id3,'gpt','교육','제출 전 퇴고','보고서','pdf',1,0,signals,true,repeat('9',64),
    basic || '{"advanced":{"notes":[],"reviewedIds":["s1"]}}');
  assert (res->>'saved')::boolean;
  dashboard := public.write_check_dashboard(tok,session_hash,7);
  assert (select count(*)=1 from jsonb_array_elements(dashboard->'access_log') a where a->>'event_id'=id2::text);
  assert not exists (select from jsonb_array_elements(dashboard->'access_log') a where a->>'event_id'=id1::text);
  assert (dashboard->>'total')::int=before_total+3;
  assert jsonb_array_length(dashboard->'hours')=24 and jsonb_array_length(dashboard->'days')=7;
  assert exists(select from jsonb_array_elements(dashboard->'patterns') row where row->>'field'='교육' and row->>'purpose'='제출 전 퇴고');
  assert dashboard::text not like '%합성 학생 글%';
  assert not exists(select from jsonb_array_elements(dashboard->'recent') row where row->>'id'=id1::text);
  assert exists(select from jsonb_array_elements(dashboard->'recent') row where row->>'id'=id2::text and (row->>'has_content')::boolean);
  perform public.write_check_withdraw(tok,repeat('a',64));
  assert public.write_check_detail(tok,session_hash,id2) is not null;
  perform public.write_check_withdraw(tok,repeat('d',64));
  perform public.write_check_withdraw(tok,repeat('d',64));
  assert public.write_check_detail(tok,session_hash,id2) is null;
  res := public.write_check_record(tok,id2,'basic','교육','제출 전 퇴고','보고서','pdf',1,0,signals,true,repeat('d',64),basic);
  assert not (res->>'saved')::boolean and not (res->>'created')::boolean;
  declare
    measure_id uuid := gen_random_uuid();
    initial bigint;
  begin
    select coalesce(sum((o->>'count')::bigint),0) into initial from jsonb_array_elements(dashboard->'outcomes') o where o->>'label'='daily_limit';
    begin
      perform public.write_check_record_outcome(tok,measure_id,'basic','교육','제출 전 퇴고','보고서','pdf',1,0,signals,false,null,null,'raw student identifier');
      raise exception 'invalid label accepted';
    exception when check_violation then null; end;
    res := public.write_check_record_outcome(tok,measure_id,'basic','교육','제출 전 퇴고','보고서','pdf',1,0,signals,false,null,null,'daily_limit');
    assert (res->>'created')::boolean;
    res := public.write_check_record_outcome(tok,measure_id,'basic','교육','제출 전 퇴고','보고서','pdf',1,0,signals,false,null,null,'transport');
    assert not (res->>'created')::boolean;
    dashboard := public.write_check_dashboard(tok,session_hash,7);
    assert (select (o->>'count')::bigint=initial+1 from jsonb_array_elements(dashboard->'outcomes') o where o->>'label'='daily_limit');
    assert (select sum((o->>'count')::int)=(dashboard->>'total')::int from jsonb_array_elements(dashboard->'outcomes') o);
  end;
end;
$$;
reset role;
update write_check_private.retained set expires_at=now()-interval '1 second' where event_id='124a0c7d-83e3-4c51-bf27-0b581bd33d04';
do $$
begin
  assert public.write_check_detail('write-check-synthetic-test-token-0123456789',repeat('c',64),'124a0c7d-83e3-4c51-bf27-0b581bd33d04') is null;
  assert (select count(*)=2 from write_check_private.result_access where event_id='f1c63c18-5391-425a-9960-9686436f650a');
  insert into write_check_private.result_access(event_id, opened_at) values ('124a0c7d-83e3-4c51-bf27-0b581bd33d04',now()-interval '31 days');
  perform write_check_private.purge_expired();
  assert not exists(select from write_check_private.result_access where opened_at<=now()-interval '30 days');
  assert not exists(select from write_check_private.retained where event_id='124a0c7d-83e3-4c51-bf27-0b581bd33d04');
end;
$$;
rollback;
