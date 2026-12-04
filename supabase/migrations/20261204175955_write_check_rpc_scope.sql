-- PostgREST exposes the public invoker functions. Every privileged implementation lives
-- in the non-exposed schema and verifies the app token before accessing its own tables.
grant usage on schema write_check_private to anon;

alter function public.write_check_record(text, uuid, text, text, text, text, text, int, int, jsonb, boolean, text, jsonb) set schema write_check_private;
create function public.write_check_record(p_token text, p_id uuid, p_mode text, p_field text, p_purpose text, p_genre text, p_input text, p_sentences int, p_review int, p_signals jsonb, p_consent boolean, p_delete_hash text, p_report jsonb)
  returns jsonb language sql security invoker set search_path = ''
  return write_check_private.write_check_record(p_token, p_id, p_mode, p_field, p_purpose, p_genre, p_input, p_sentences, p_review, p_signals, p_consent, p_delete_hash, p_report);
revoke all on function public.write_check_record(text, uuid, text, text, text, text, text, int, int, jsonb, boolean, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.write_check_record(text, uuid, text, text, text, text, text, int, int, jsonb, boolean, text, jsonb) to anon;

alter function public.write_check_withdraw(text, text) set schema write_check_private;
create function public.write_check_withdraw(p_token text, p_delete_hash text)
  returns jsonb language sql security invoker set search_path = ''
  return write_check_private.write_check_withdraw(p_token, p_delete_hash);
revoke all on function public.write_check_withdraw(text, text) from public, anon, authenticated, service_role;
grant execute on function public.write_check_withdraw(text, text) to anon;

alter function public.write_check_detail(text, text, uuid) set schema write_check_private;
create function public.write_check_detail(p_token text, p_session text, p_id uuid)
  returns jsonb language sql stable security invoker set search_path = ''
  return write_check_private.write_check_detail(p_token, p_session, p_id);
revoke all on function public.write_check_detail(text, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.write_check_detail(text, text, uuid) to anon;

alter function public.write_check_dashboard(text, text, int) set schema write_check_private;
create function public.write_check_dashboard(p_token text, p_session text, p_days int)
  returns jsonb language sql stable security invoker set search_path = ''
  return write_check_private.write_check_dashboard(p_token, p_session, p_days);
revoke all on function public.write_check_dashboard(text, text, int) from public, anon, authenticated, service_role;
grant execute on function public.write_check_dashboard(text, text, int) to anon;

alter function public.write_check_admin_attempt(text, text) set schema write_check_private;
create function public.write_check_admin_attempt(p_token text, p_actor text)
  returns boolean language sql security invoker set search_path = ''
  return write_check_private.write_check_admin_attempt(p_token, p_actor);
revoke all on function public.write_check_admin_attempt(text, text) from public, anon, authenticated, service_role;
grant execute on function public.write_check_admin_attempt(text, text) to anon;

alter function public.write_check_admin_open_session(text, text) set schema write_check_private;
create function public.write_check_admin_open_session(p_token text, p_session text)
  returns boolean language sql security invoker set search_path = ''
  return write_check_private.write_check_admin_open_session(p_token, p_session);
revoke all on function public.write_check_admin_open_session(text, text) from public, anon, authenticated, service_role;
grant execute on function public.write_check_admin_open_session(text, text) to anon;

alter function public.write_check_admin_close_session(text, text) set schema write_check_private;
create function public.write_check_admin_close_session(p_token text, p_session text)
  returns boolean language sql security invoker set search_path = ''
  return write_check_private.write_check_admin_close_session(p_token, p_session);
revoke all on function public.write_check_admin_close_session(text, text) from public, anon, authenticated, service_role;
grant execute on function public.write_check_admin_close_session(text, text) to anon;
