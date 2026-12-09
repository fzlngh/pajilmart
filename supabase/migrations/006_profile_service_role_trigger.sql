-- Allow trusted server code (service_role) to update privileged profile fields.
-- Without this, the profiles_lock_sensitive_fields trigger silently reverts
-- role/is_active changes made by admin API routes running with the service key,
-- which broke cashier creation and role assignment.
-- Safe to run repeatedly.
begin;

create or replace function public.lock_sensitive_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $fn$
begin
  if not (public.is_admin() or coalesce(auth.role(), '') = 'service_role') then
    new.role := old.role;
    new.is_active := old.is_active;
    new.username := old.username;
  end if;
  return new;
end;
$fn$;

revoke all on function public.lock_sensitive_profile_fields() from public, anon, authenticated;

commit;
