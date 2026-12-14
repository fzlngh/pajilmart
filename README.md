# Pajila — Integrated Commerce Management System

Platform perdagangan terintegrasi: **E-Commerce + Point of Sale + Inventory + Xendit + Supabase**, dengan tiga role: **Admin/Owner**, **Kasir**, dan **Customer**.

Dibangun dengan Next.js 14 App Router, TypeScript, Tailwind CSS, Supabase PostgreSQL/Auth, dan Xendit Invoice. Sesuai dengan PRD `Integrated Commerce Management System` v1.0.

---

## Arsitektur singkat

| Layer | Teknologi |
| --- | --- |
| Web | Next.js App Router, React, TypeScript, Tailwind CSS |
| Data | Supabase PostgreSQL + migrations + RLS |
| Auth | Supabase Auth (register/login/reset, session) |
| Otorisasi | RBAC di server + Row Level Security |
| Payment | Xendit Invoice + callback idempotent + rekonsiliasi |
| State | TanStack Query (server state), React state (UI lokal) |
| Chart | Recharts |
| Deploy | Vercel + Supabase |

Domain dipisah dalam service-boundaries yang jelas: `auth`, `catalog`, `inventory`, `orders`, `payments`, `pos`, `receipts`, `analytics`. Semua operasi finansial dan stok dihitung di server / fungsi database atomik.

Prinsip penting:
- Harga, pajak, ongkir, dan total **selalu dihitung ulang di server** (`calculate_order_totals`).
- Stok `on_hand`/`reserved` diubah lewat RPC atomik (`reserve_stock`, `commit_stock`, `release_stock`, `adjust_stock`) — bukan pola baca→cek→update di JavaScript.
- Status `PAID` **hanya** berasal dari callback Xendit terverifikasi atau transaksi tunai POS yang sah.
- Callback dan checkout memakai **idempotency key** + unique constraint.
- Role tidak bisa diubah oleh pemilik akun; RLS mengunci akses lintas customer/role.

---

## Setup

### 1. Supabase

Buat project Supabase, lalu jalankan SQL berikut **berurutan** di SQL Editor:

1. `supabase/schema.sql` — fondasi lama: profiles, products, sales, trigger auth, RLS dasar, bucket foto.
2. `supabase/migrations/001_prd_baseline.sql` — seluruh tabel commerce baru, RLS, dan fungsi atomik.
3. `supabase/migrations/002_wishlist_and_history.sql` — wishlist dan price history.
4. `supabase/migrations/003_service_role_grants.sql` — grant EXECUTE RPC untuk service role.
5. `supabase/migrations/004_profile_self_update.sql` — izin update profil sendiri + penguncian field sensitif.
6. `supabase/migrations/005_xendit_provider.sql` — provider pembayaran Xendit (mengganti Midtrans).
7. `supabase/migrations/006_profile_service_role_trigger.sql` — izinkan server (service role) mengubah `role`/`is_active` profil; wajib agar tambah/nonaktifkan kasir bekerja.
8. `supabase/migrations/007_cart_uniqueness.sql` — gabungkan baris cart duplikat dan tegakkan satu baris per produk/varian, termasuk produk tanpa varian.
9. `supabase/migrations/008_allow_db_admin_profile_changes.sql` — izinkan SQL Editor/Table Editor Supabase (sesi `postgres`) mengubah `role`/`is_active` profil. Tanpa ini, perubahan role lewat database dikembalikan ke nilai lama oleh trigger pengunci.
10. `supabase/migrations/009_pickup_token_flow.sql` — kode ambil (`pickup_token`) dibuat otomatis saat pembayaran pesanan pickup, dan verifikasi kode hanya menyelesaikan pesanan yang sudah berstatus `READY_FOR_PICKUP`.
11. `supabase/migrations/010_delivery_shipping_approval.sql` — dasar status pesanan delivery.
12. `supabase/migrations/011_distance_based_shipping.sql` — rumus ongkir jarak dan jumlah barang.
13. `supabase/migrations/012_unique_product_names.sql` — cegah nama produk duplikat tanpa mengubah primary key numerik yang dipakai relasi produk lain.
14. `supabase/migrations/013_google_maps_delivery.sql` — koordinat alamat, ongkir rute, dan konfirmasi paket oleh pelanggan.
15. `supabase/migrations/014_openstreetmap_location_reference.sql` — ganti referensi alamat Google menjadi referensi penyedia peta generik.

Seluruh file aman dijalankan ulang. Migration 001 mengarsipkan tabel `orders`/`order_items` lama menjadi `legacy_orders`/`legacy_order_items` untuk keperluan audit, lalu membuat tabel `orders`/`order_items` baru sesuai PRD.

Untuk ongkir otomatis tidak diperlukan API key. Cari dan pilih alamat asal toko melalui OpenStreetMap pada **Admin → Pengaturan**. Pencarian memakai layanan publik Nominatim dan rute memakai OSRM; layanan gratis publik dapat membatasi permintaan dan tidak menyediakan SLA.

### 2. Bootstrap admin

Daftar akun pertama lewat halaman `/daftar` (atau endpoint `POST /api/auth/register`), lalu promosikan menjadi admin dengan salah satu SQL siap pakai:

- `supabase/add-admin.sql` — **disarankan**: promosikan akun yang sudah terdaftar. Ubah `target_email`, jalankan di SQL Editor. Aman diulang dan membuat ulang profil bila baris profilnya hilang.
- `supabase/add-admin-new.sql` — membuat akun admin baru dari nol (langsung mengisi `auth.users` + `auth.identities`). Ubah email/password/nama/username lalu jalankan.

Contoh isi `add-admin.sql`:

```sql
do $$
declare target_email text := 'admin@example.com'; -- GANTI
...
```

Setelah dijalankan, login lewat `/login` dan akun akan diarahkan ke `/admin/dashboard`.

Admin selanjutnya dibuat dari halaman **Admin → Kasir** (`/admin/cashiers`). Kasir tidak tersedia di registrasi publik.

### 3. Environment

Salin `.env.example` ke `.env.local` dan isi:

```
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
NEXT_PUBLIC_APP_URL=https://<domain>   # asal situs; dipakai untuk redirect invoice/callback
SUPABASE_SERVICE_ROLE_KEY=...          # server-only
XENDIT_SECRET_KEY=xnd_test_...         # server-only
XENDIT_CALLBACK_TOKEN=...              # server-only
```

`SUPABASE_SERVICE_ROLE_KEY` dan `XENDIT_SECRET_KEY` **tidak boleh** diberi awalan `NEXT_PUBLIC_` dan tidak boleh masuk ke client bundle/log.

> Register customer tetap bekerja dengan Supabase Auth anon walau service role key belum diisi (akun baru memerlukan verifikasi email). Untuk endpoint admin dan auto-confirm akun tanpa email, **`SUPABASE_SERVICE_ROLE_KEY` wajib diganti** dengan `service_role` key asli dari Supabase Settings → API. Nilai `your-service-role-key` adalah placeholder dan akan menghasilkan `Invalid API key`.

### 4. Install & jalankan

```bash
npm install
npm run dev
```

Buka:
- `/` — katalog customer
- `/login`, `/daftar` — autentikasi
- `/cart`, `/checkout`, `/orders` — alur belanja
- `/admin` — pintu masuk area admin/owner (dashboard dan seluruh menu admin)
- `/admin/cashiers` — manajemen akun dan tombol tambah kasir
- `/kasir/terminal` — terminal kasir; menu lainnya ada di `/kasir/transaksi`, `/kasir/struk`, `/kasir/sesi`

### 5. Xendit

Gunakan akun sandbox (kunci `xnd_test_...`) terlebih dahulu. Set callback URL di dashboard Xendit ke:

```
https://<domain>/api/payments/xendit/webhook
```

Pastikan metode pembayaran yang diinginkan sudah diaktifkan pada akun merchant. Callback diverifikasi memakai `x-callback-token` (dan opsional HMAC `XENDIT_WEBHOOK_SECRET`). Detail alur mengikuti dokumentasi Xendit terbaru.

---

## Role & akses

| Area | Admin/Owner | Kasir | Customer |
| --- | --- | --- | --- |
| Dashboard admin | ✅ | ❌ | ❌ |
| Kelola produk/kategori/stok | ✅ | read-only POS | read katalog |
| POS & sesi kasir | ✅ | ✅ (session sendiri) | ❌ |
| Belanja online | preview | ❌ | ✅ |
| Lihat order | semua | yang ditangani | sendiri |
| Refund | approve/process | request/escalate | submit request |
| Audit log | ✅ | ❌ | ❌ |

RBAC di server (`lib/permissions.ts`) diperkuat RLS di database. Menyembunyikan tombol di UI bukan satu-satunya kontrol.

---

## Struktur penting

```
app/
  (store) → /, /products, /cart, /checkout, /orders, /account/*
  admin/  → /admin/dashboard, products, inventory, orders, payments,
            refunds, cashiers, sessions, reports, audit-logs, settings
  kasir/  → /kasir/terminal, transaksi, struk, sesi (area kasir; API tetap `/api/pos/*`)
  pos/    → halaman kompatibilitas untuk tautan lama
  api/    → route handlers (auth, catalog, cart, checkout, orders,
            payments, pos, admin, receipts)
  receipt/[token] → verifikasi struk publik (data minimal)
components/
  providers.tsx, store/*, admin/*, pos/*
lib/
  types.ts, permissions.ts, calculations.ts, validations.ts
  supabase.ts (browser), supabase-server.ts (anon/admin)
  server/http.ts, api.ts, xendit.ts
supabase/
  schema.sql, migrations/001_prd_baseline.sql, migrations/002_wishlist_and_history.sql
```

Halaman lama (`/dashboard`, `/produk`, `/transaksi`, `/riwayat`, `/belanja`, `/pengguna`, `/pesanan-masuk`) tetap tersedia sebagai kompatibilitas; modul baru memakai rute di atas.

---

## Status machine

- **Order**: `PENDING_PAYMENT → CONFIRMED → PROCESSING → READY_FOR_PICKUP | SHIPPED → COMPLETED / DELIVERED`, dengan terminal `CANCELLED`, `FAILED`, `RETURN_REQUESTED`, `RETURNED`.
- **Payment**: `PENDING → PAID | EXPIRED | FAILED | CANCELLED`, refund tercatat terpisah `REQUESTED → APPROVED → PROCESSING → SUCCEEDED | FAILED`.

Transisi divalidasi di RPC `update_order_status`; tidak boleh mundur sembarangan.

---

## Deploy checklist

- [ ] Pemisahan project Supabase dev/staging/production.
- [ ] Migration dijalankan sebelum deploy aplikasi.
- [ ] Callback production terdaftar di Xendit, HTTPS aktif.
- [ ] Semua environment variable terisi; tidak ada secret di `NEXT_PUBLIC_*`.
- [ ] Sandbox E2E: register → cart → checkout → invoice Xendit → callback → fulfillment → struk.
- [ ] POS: buka sesi → tunai & digital → tutup sesi → print struk.
- [ ] Uji RLS lintas role, konkurensi stok, idempotency webhook/checkout.
- [ ] Backup/restore database diuji; monitoring & alert aktif.
- [ ] UAT owner sebelum rilis.

---

## Catatan migrasi data

- `sales`/`sale_items` lama dipertahankan sebagai histori dan tidak dihapus.
- `orders` lama direname menjadi `legacy_orders` beserta itemnya; tidak ada data transaksi yang dihapus.
- `products.stok` kini merupakan mirror dari `inventory.on_hand` (trigger). Penyesuaian stok wajib lewat RPC `adjust_stock` agar ledger `inventory_movements` tetap lengkap.

## Status implementasi

Seluruh modul PRD sudah ada dan lolos `tsc --noEmit` serta `next build`:
database/RPC (migrations 001–011), library bersama, API (customer, admin, POS, callback Xendit),
UI store (`/`, `/products`, `/cart`, `/checkout`, `/orders`, `/account/*`, `/receipt/[token]`),
UI admin (`/admin/*`) dan UI kasir (`/kasir/*`, alias kompatibilitas `/pos/*`). Login mengarahkan ke area sesuai role
(`dashboardHref`). Halaman legacy (`/produk`, `/transaksi`, `/belanja`, dst.) masih dipertahankan.

Belum diverifikasi end-to-end (butuh Supabase + akun sandbox Xendit sungguhan): alur pembayaran
sandbox per channel, callback nyata, dan pengujian RLS/konkurensi di `docs/TESTING.md`.
