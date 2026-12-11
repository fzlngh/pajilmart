-- ============================================================================
-- OPSI B — Buat akun Admin baru langsung dari SQL
--
-- Jalankan di Supabase Dashboard → SQL Editor → New query → Run.
-- Tidak perlu mendaftar lewat /daftar.
--
-- PENTING:
--   1. Ganti email, password, nama, dan username di blok declare.
--   2. Gunakan password yang kuat (minimal 8 karakter).
--   3. Setelah berhasil, login lewat /login dengan email & password tersebut.
--
-- Opsi ini menulis langsung ke auth.users + auth.identities (khusus Supabase
-- SQL Editor). Bila ingin cara paling aman, daftarkan akun lewat /daftar lalu
-- jalankan add-admin.sql.
-- ============================================================================
create extension if not exists pgcrypto;

do $$
declare
  admin_email    text := 'admin2@example.com';    -- GANTI
  admin_password text := 'GantiPasswordKuat123!'; -- GANTI
  admin_name     text := 'Admin Baru';            -- GANTI
  admin_username text := 'adminbaru';             -- GANTI
  new_id         uuid := gen_random_uuid();
begin
  if admin_username !~ '^[a-z0-9_]{3,32}$' then
    raise exception 'Username harus 3-32 karakter: huruf kecil, angka, atau underscore.';
  end if;

  if char_length(admin_password) < 8 then
    raise exception 'Password minimal 8 karakter.';
  end if;

  if exists (select 1 from auth.users where lower(email) = lower(admin_email)) then
    raise exception 'Email % sudah terdaftar. Gunakan add-admin.sql untuk mempromosikannya.', admin_email;
  end if;

  if exists (select 1 from public.profiles where username = admin_username) then
    raise exception 'Username % sudah dipakai.', admin_username;
  end if;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, created_at, updated_at,
    raw_app_meta_data, raw_user_meta_data
  ) values (
    '00000000-0000-0000-0000-000000000000',
    new_id,
    'authenticated',
    'authenticated',
    lower(admin_email),
    crypt(admin_password, gen_salt('bf')),
    now(), now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('display_name', admin_name, 'username', admin_username)
  );

  insert into auth.identities (
    user_id, identity_data, provider, provider_id,
    last_sign_in_at, created_at, updated_at
  ) values (
    new_id,
    jsonb_build_object(
      'sub', new_id::text,
      'email', lower(admin_email),
      'email_verified', true
    ),
    'email',
    new_id::text,
    now(), now(), now()
  );

  -- Trigger on_auth_user_created membuat profil role 'user'; promosikan.
  update public.profiles
     set role = 'admin',
         is_active = true,
         display_name = admin_name,
         username = admin_username
   where id = new_id;

  if not found then
    insert into public.profiles (id, display_name, username, role, is_active)
    values (new_id, admin_name, admin_username, 'admin', true);
  end if;

  raise notice 'Admin baru dibuat: %', admin_email;
end $$;

-- Cek hasilnya:
-- select id, display_name, username, role, is_active
-- from public.profiles
-- where role = 'admin'
-- order by created_at;
