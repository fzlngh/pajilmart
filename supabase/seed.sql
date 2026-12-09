-- Data contoh untuk development/staging. JANGAN jalankan di production.
-- Jalankan setelah migration 001 dan 002.

insert into public.store_settings (id, store_name, address, phone, email, tax_percent, service_fee, shipping_flat, receipt_footer)
values (1, 'Toko Pajila', 'Jl. Contoh No. 1, Kota', '021-0000-0000', 'admin@toko.local', 0, 0, 15000, 'Terima kasih telah berbelanja di Toko Pajila')
on conflict (id) do update set
  store_name = excluded.store_name,
  address = excluded.address,
  phone = excluded.phone,
  tax_percent = excluded.tax_percent,
  shipping_flat = excluded.shipping_flat;

insert into public.categories (name, slug, description)
values
  ('Makanan', 'makanan', 'Produk makanan dan camilan'),
  ('Minuman', 'minuman', 'Minuman kemasan dan segar'),
  ('Kebutuhan Rumah', 'kebutuhan-rumah', 'Perlengkapan rumah tangga')
on conflict (slug) do nothing;

insert into public.products (nama, harga, stok, kategori, sku, barcode, description, weight_gram, is_active, category_id)
select v.nama, v.harga, v.stok, v.kategori, v.sku, v.barcode, v.description, v.weight_gram, true, c.id
from (values
  ('Kopi Susu Kemasan', 18000, 50, 'Minuman', 'KopiSusu250', '8991000000001', 'Kopi susu kemasan 250 ml', 260),
  ('Teh Botol', 12000, 80, 'Minuman', 'TehBotol350', '8991000000002', 'Teh botol 350 ml', 360),
  ('Keripik Singkong Original', 22000, 40, 'Makanan', 'KripSing150', '8991000000003', 'Keripik singkong 150 gram', 160),
  ('Biskuit Roma Kelapa', 15000, 60, 'Makanan', 'BiskuitRoma', '8991000000004', 'Biskuit kelapa 100 gram', 110),
  ('Sabun Cuci Piring', 25000, 30, 'Kebutuhan Rumah', 'SabunCuci500', '8991000000005', 'Sabun cuci piring 500 ml', 520)
) as v(nama, harga, stok, kategori, sku, barcode, description, weight_gram)
join public.categories c on c.slug = case v.kategori when 'Minuman' then 'minuman' when 'Makanan' then 'makanan' else 'kebutuhan-rumah' end
where not exists (select 1 from public.products p where p.sku = v.sku);

insert into public.inventory (product_id, on_hand)
select p.id, p.stok from public.products p
on conflict (product_id) do nothing;

insert into public.coupons (code, type, value, min_subtotal, is_active, usage_limit)
values
  ('HEMAT10', 'percent', 10, 50000, true, 100),
  ('ONGKIR', 'free_shipping', 0, 100000, true, 50)
on conflict (code) do nothing;
