# Testing & Acceptance Criteria

Ringkasan rencana pengujian dari PRD. Semua skenario kritis harus lulus sebelum production.

## Unit
- Kalkulasi harga, diskon, pajak, ongkir, biaya layanan (`lib/calculations.ts`).
- Permission matrix (`lib/permissions.ts`) untuk ketiga role.
- State transition order & payment (`update_order_status`, `mark_order_paid`).
- Verifikasi callback Xendit (`verifyCallbackToken`, opsional `verifyCallbackSignature`).

## Integrasi database / RPC
- `calculate_order_totals` mengabaikan nominal dari browser.
- `create_order` idempotent: idempotency key yang sama mengembalikan order yang sama.
- Reservasi stok: `on_hand - reserved` tidak pernah negatif.
- `commit_stock` mengurangi `on_hand` dan `reserved` dalam satu transaksi.
- `release_stock` mengembalikan reservasi saat expired/cancel.
- `mark_order_paid`: callback duplikat tidak memproses ulang (`payment_events.event_key` unik).
- Selisih nominal webhook ditolak.
- POS tunai: stok berkurang tepat sekali, struk terbit, sesi kasir tercatat.
- `adjust_stock` menulis `inventory_movements` dengan actor + alasan.

## RLS & RBAC
- Customer A tidak bisa membaca order, alamat, cart, notifikasi, atau struk Customer B.
- Kasir tidak bisa memanggil endpoint admin (request manual tetap ditolak server).
- Role tidak bisa diubah oleh pemilik akun lewat client.
- `payment_events` dan `audit_logs` tidak bisa ditulis dari client.

## Concurrency & idempotency
- Dua checkout bersamaan untuk stok terakhir → hanya satu yang sukses.
- Callback yang dikirim ulang → satu order PAID, satu event record.
- Klik ganda checkout → satu order.

## E2E customer
`register → verifikasi → login → tambah alamat → cart → preview → checkout → invoice Xendit sandbox → callback → status CONFIRMED → pickup/delivery → COMPLETED → verifikasi struk`.

## E2E POS
`buka sesi → cari/scan produk → tunai & digital → kembalian → cetak struk → kas in/out → tutup sesi → selisih kas`.

## Alur pickup (ambil di toko)
1. Checkout pelanggan dengan `fulfillment_type = pickup` lalu bayar; `mark_order_paid` mengisi `pickup_token` berformat `PK-XXXXXXXX`.
2. Admin membuka `/admin/orders` dan mengubah status `CONFIRMED → PROCESSING → READY_FOR_PICKUP`. Kode ambil baru muncul di halaman pesanan pelanggan setelah status `READY_FOR_PICKUP`.
3. Kasir membuka `/kasir/struk`, mengisi kode pada panel **Verifikasi pengambilan pesanan**, lalu menekan **Verifikasi & selesaikan** (`POST /api/receipts/pickup`).
4. Verifikasi yang berhasil mengubah order menjadi `COMPLETED`, menghapus token, dan menulis audit `order.pickup`.
5. Kode yang sama tidak bisa dipakai dua kali; verifikasi saat status masih `CONFIRMED`/`PROCESSING` ditolak dengan pesan “Pesanan belum ditandai siap diambil”.

## Alur pengiriman OpenStreetMap

1. Tidak perlu API key. Pencarian alamat memakai Nominatim dan jarak rute berkendara memakai OSRM.
2. Admin buka **Pengaturan**, cari alamat toko, pilih hasil OpenStreetMap, lalu simpan titik asal.
3. Pelanggan pilih atau simpan alamat dengan mencari dan memilih hasil OpenStreetMap. Alamat lama tanpa koordinat perlu dipilih ulang.
4. Di checkout delivery, pastikan jarak rute berkendara dan ongkir muncul sebelum membuat order. Ongkir memakai jarak OSRM dan rumus jarak/jumlah barang; kupon gratis ongkir tetap berlaku.
5. Checkout menghitung ulang rute di server, membuat order berstatus `PENDING_PAYMENT`, lalu pelanggan membayar Xendit.
6. Admin memperbarui status order delivery `PROCESSING → SHIPPED` ketika paket diserahkan untuk dikirim.
7. Login sebagai pemilik order, buka detail pesanan berstatus `SHIPPED` dan pembayaran `PAID`, lalu pilih **Paket sudah diterima**. Status menjadi `COMPLETED`; user lain atau order yang belum dikirim harus ditolak.
8. Uji ketika layanan pencarian/rute tidak tersedia, dengan alamat lama tanpa koordinat, kupon ongkir, alamat di luar jangkauan, serta rute yang tidak ditemukan; checkout harus menampilkan error dan tidak membuat order yang bisa dibayar. Layanan publik gratis tidak memberikan SLA dan bisa membatasi permintaan.

## Produk dan kategori admin

1. Buka `/admin/categories`, tambah kategori, lalu pastikan kategori tampil di daftar.
2. Buka `/admin/products` → **Tambah produk**. Kategori dipilih dari dropdown kategori aktif; produk tidak dapat disimpan tanpa nama, harga, dan kategori.
3. Tambahkan produk dengan nama yang sama (termasuk beda kapitalisasi atau spasi di tepi), lalu pastikan ditolak dengan pesan nama sudah digunakan. Uji juga saat mengubah nama produk.
4. Arsipkan kategori dan pastikan kategori itu tidak bisa dipilih untuk produk baru.
5. Terapkan `supabase/migrations/012_unique_product_names.sql` sebelum menguji batasan nama unik. Migration sengaja berhenti jika database sudah memiliki duplikat nama; rapikan duplikat yang ada sebelum menjalankannya.

## Security
- Rate limit login/register/reset.
- IDOR pada endpoint order/address/receipt.
- XSS pada field teks & nama produk.
- File upload: tipe/ukuran dibatasi; bucket privat memakai signed URL.
- Tidak ada secret (`SUPABASE_SERVICE_ROLE_KEY`, `XENDIT_SECRET_KEY`, `XENDIT_CALLBACK_TOKEN`) di bundle frontend/log.

## Smoke test otomatis

Dengan dev server berjalan di `http://localhost:3000` dan `.env.local` terisi:

```bash
set -a && source .env.local && set +a
node scripts/api-smoke.mjs        # seluruh skenario API end-to-end (termasuk pickup & persetujuan ongkir)
node scripts/cleanup-test-data.mjs # bersihkan akun/order/kupon/produk uji
```

`api-smoke.mjs` memakai sesi admin lewat magic link Supabase (password admin asli tidak diubah), menguji katalog, keranjang, checkout + idempotency, invoice & webhook Xendit, struk, ulasan, refund, kasir/POS, dan RBAC. Data uji memakai email `@pajilatest.com` dan produk sementara agar katalog asli tidak habis.

Untuk memverifikasi pemisahan halaman per peran (admin/kasir tidak bisa masuk halaman customer, dan sebaliknya) dengan browser sungguhan:

```bash
node scripts/route-guard-test.mjs   # butuh Chrome; set CHROME_PATH bila lokasinya berbeda
```

Tes ini membuat sesi admin/kasir/customer sementara, membuka halaman lewat Chrome headless, lalu memastikan setiap peran dialihkan ke area yang benar.

## Definition of Done
- Acceptance criteria terpenuhi & direview owner.
- Validasi client + server; aturan bisnis ditegakkan server/database.
- RLS diuji untuk semua role relevan.
- State loading/empty/error/success tersedia.
- Unit/integration/e2e lulus.
- Audit log untuk tindakan sensitif.
- Dokumentasi endpoint & env diperbarui.
- Tidak ada data sensitif di log/bundle.
- UAT staging dengan skenario gagal sebelum rilis.
