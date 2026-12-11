-- ============================================================================
-- OPSI A (DISARANKAN) — Promosikan akun yang sudah terdaftar menjadi Admin
--
-- Jalankan di Supabase Dashboard → SQL Editor → New query → Run.
--
-- Akun harus sudah dibuat lebih dulu lewat halaman /daftar (atau Supabase
-- Dashboard → Authentication → Users). Opsi ini aman dijalankan berulang kali
-- dan juga membuat ulang baris profil bila profilnya hilang.
--
-- GANTI 'admin@example.com' dengan email admin yang dimaksud.
-- ============================================================================
do $$
declare
  target_email   text := 'admin@example.com'; -- GANTI
  target_id      uuid;
  base_username  text;
  final_username text;
  display_name   text;
  suffix         integer := 0;
begin
  select u.id
    into target_id
  from auth.users u
  where lower(u.email) = lower(target_email);

  if target_id is null then
    raise exception
      'Akun % belum terdaftar. Daftarkan dulu lewat /daftar, atau gunakan add-admin-new.sql.',
      target_email;
  end if;

  -- Lengkapi profil bila barisnya tidak ada (akun auth tetap ada).
  if not exists (select 1 from public.profiles where id = target_id) then
    select coalesce(
             nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
             split_part(target_email, '@', 1)
           )
      into display_name
    from auth.users u
    where u.id = target_id;

    base_username := lower(
      regexp_replace(
        coalesce(
          (select nullif(btrim(u.raw_user_meta_data ->> 'username'), '')
             from auth.users u where u.id = target_id),
          split_part(target_email, '@', 1)
        ),
        '[^a-z0-9_]', '_', 'g'
      )
    );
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
    values (target_id, left(display_name, 100), final_username, 'admin', true);
  end if;

  update public.profiles
     set role = 'admin',
         is_active = true
   where id = target_id;

  raise notice 'Admin aktif: % (%)', target_email, target_id;
end $$;

-- Cek hasilnya:
-- select id, display_name, username, role, is_active
-- from public.profiles
-- where role = 'admin'
-- order by created_at;
