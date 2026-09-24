-- supabase/migrations/0004_allow_service_role_set_role.sql
-- Allow service_role (server-only, trusted) to change profiles.role so the seed can
-- bootstrap the first admin. The original trigger blocked even service_role, because
-- is_admin() reads auth.uid() which is NULL under service_role. service_role already
-- bypasses RLS; it is the trusted server-side identity.
create or replace function public.protect_profile_fields() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.role is distinct from old.role or new.email is distinct from old.email or new.id is distinct from old.id)
     and auth.role() is distinct from 'service_role'
     and not public.is_admin() then
    raise exception 'not allowed to change role/email/id';
  end if;
  return new;
end $$;
