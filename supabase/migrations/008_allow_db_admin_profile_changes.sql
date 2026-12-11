-- ============================================================================
-- Izinkan sesi database tepercaya mengubah role / status profil.
--
-- Sebelumnya trigger hanya mengizinkan public.is_admin() atau JWT
-- service_role. Saat SQL dijalankan dari Supabase SQL Editor / Table Editor,
-- auth.role() kosong dan auth.uid() null, sehingga perubahan role langsung
-- dikembalikan ke nilai lama (role tidak bisa diganti menjadi admin).
--
-- Perbaikan: sesi database dengan session_user postgres / supabase_admin
-- (SQL Editor, Table Editor, migrasi) ikut diizinkan. Request dari client
-- tetap tidak bisa, karena PostgREST memakai session_user "authenticator".
--
-- Aman dijalankan berulang kali.
-- ============================================================================
begin;

create or replace function public.lock_sensitive_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $fn$
begin
  if not (
    public.is_admin()
    or coalesce(auth.role(), '') = 'service_role'
    or session_user in (
      'postgres',
      'supabase_admin',
      'supabase_auth_admin',
      'service_role',
      'dashboard_user'
    )
  ) then
    new.role := old.role;
    new.is_active := old.is_active;
    new.username := old.username;
  end if;
  return new;
end;
$fn$;

revoke all on function public.lock_sensitive_profile_fields() from public, anon, authenticated;

-- Pastikan trigger terpasang (migration 004 sudah memasangnya; ini menjaga
-- file tetap aman bila dijalankan sendiri).
drop trigger if exists profiles_lock_sensitive_fields on public.profiles;
create trigger profiles_lock_sensitive_fields
  before update on public.profiles
  for each row execute function public.lock_sensitive_profile_fields();

commit;
