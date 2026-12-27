-- PostgREST requires table-level GRANTs in addition to RLS policies.

grant usage on schema public to anon, authenticated, service_role;

grant select on table public.courses to anon, authenticated;

grant select on table public.profiles to authenticated;
grant update (display_name) on table public.profiles to authenticated;

grant select, update on table public.course_assignments to authenticated;

grant select on table public.course_attempts to authenticated;

grant select on table public.course_reporters to authenticated;