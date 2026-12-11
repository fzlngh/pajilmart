-- ============================================================================
-- Perbaikan login admin
--
-- Jalankan di Supabase Dashboard → SQL Editor → New query → Run.
--
-- Isi skrip:
--   1. Menghapus akun auth yang rusak (penyebab "Database error loading user"
--      dan "Database error finding users").
--   2. Memastikan profil admin utama ada, aktif, dan berrole admin.
--   3. (Opsional) mereset password admin — aktifkan bila perlu.
-- ============================================================================
do $$
declare
  broken_user_id uuid := '5688e219-c39b-46fe-b134-58a76c07dbcc'; -- akun auth rusak
  admin_email    text := 'pajila@gmail.com';                     -- GANTI bila perlu
  admin_id       uuid;
  base_username  text;
  final_username text;
  display_name   text;
  suffix         integer := 0;
begin
  -- 1) Bersihkan akun auth yang rusak beserta identity-nya.
  delete from auth.identities where user_id = broken_user_id;
  delete from auth.users where id = broken_user_id;

  -- 2) Pastikan akun admin utama ada.
  select u.id into admin_id
  from auth.users u
  where lower(u.email) = lower(admin_email);

  if admin_id is null then
    raise exception 'Akun % tidak ditemukan di auth.users.', admin_email;
  end if;

  if not exists (select 1 from public.profiles where id = admin_id) then
    select coalesce(
             nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
             split_part(admin_email, '@', 1)
           )
      into display_name
    from auth.users u
    where u.id = admin_id;

    base_username := lower(regexp_replace(
      coalesce(
        (select nullif(btrim(u.raw_user_meta_data ->> 'username'), '')
           from auth.users u where u.id = admin_id),
        split_part(admin_email, '@', 1)
      ), '[^a-z0-9_]', '_', 'g'));
    base_username := left(btrim(base_username, '_'), 32);
    if char_length(base_username) < 3 then
      base_username := 'admin';
    end if;

    final_username := base_username;
    while exists (select 1 from public.profiles where username = final_username) loop
      suffix := suffix + 1;
      final_username := left(base_username, 27) || '_' || suffix;
    end loop;

    insert into public.profiles (id, display_name, username, role, is_active)
    values (admin_id, left(display_name, 100), final_username, 'admin', true);
  end if;

  update public.profiles
     set role = 'admin',
         is_active = true
   where id = admin_id;

  raise notice 'Admin siap: % (%)', admin_email, admin_id;
end $$;

-- ============================================================================
-- OPSIONAL — reset password admin
--
-- Hapus tanda komentar di bawah dan ganti password bila lupa password login.
-- ============================================================================
-- create extension if not exists pgcrypto;
-- update auth.users
--    set encrypted_password = crypt('PasswordBaru123!', gen_salt('bf')),
--        updated_at = now()
--  where lower(email) = lower('pajila@gmail.com');

-- Cek hasil:
-- select id, display_name, username, role, is_active
-- from public.profiles
-- where role = 'admin'
-- order by created_at;
