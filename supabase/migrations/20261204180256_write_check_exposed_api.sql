-- HYUNDO Master exposes only its existing api schema through the Data API.
-- A standard Supabase project without that schema keeps the public RPCs.
do $$
begin
  if pg_catalog.to_regnamespace('api') is not null then
    if not pg_catalog.has_schema_privilege('anon','api','USAGE') then
      raise exception 'The selected API schema must already permit RPC access';
    end if;
    alter function public.write_check_admin_attempt(text,text) set schema api;
    alter function public.write_check_admin_close_session(text,text) set schema api;
    alter function public.write_check_admin_open_session(text,text) set schema api;
    alter function public.write_check_dashboard(text,text,integer) set schema api;
    alter function public.write_check_detail(text,text,uuid) set schema api;
    alter function public.write_check_record(text,uuid,text,text,text,text,text,integer,integer,jsonb,boolean,text,jsonb) set schema api;
    alter function public.write_check_withdraw(text,text) set schema api;
  end if;
end $$;
notify pgrst, 'reload schema';
