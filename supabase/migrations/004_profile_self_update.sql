-- Izinkan customer mengubah data profilnya sendiri tanpa bisa mengubah
-- role / status akun. Aman dijalankan ulang.
begin;

-- Column-level grant from the legacy schema is revoked: role changes must go
-- through trusted admin services only.
revoke update (role) on public.profiles from authenticated;
grant update (display_name, phone, avatar_url) on public.profiles to authenticated;
grant update on public.profiles to service_role;

create or replace function public.lock_sensitive_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $fn$
begin
  -- Trusted server code (service_role) may change privileged fields; only
  -- direct client updates by non-admins are restricted.
  if not (public.is_admin() or coalesce(auth.role(), '') = 'service_role') then
    new.role := old.role;
    new.is_active := old.is_active;
    new.username := old.username;
  end if;
  return new;
end;
$fn$;

revoke all on function public.lock_sensitive_profile_fields() from public, anon, authenticated;

drop trigger if exists profiles_lock_sensitive_fields on public.profiles;
create trigger profiles_lock_sensitive_fields
  before update on public.profiles
  for each row execute function public.lock_sensitive_profile_fields();

drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

commit;
