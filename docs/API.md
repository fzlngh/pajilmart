# API Contract

Semua endpoint mengembalikan:

```json
{ "data": { "...": "..." }, "error": null, "meta": { "request_id": "..." } }
```

Request bertipe JSON. Endpoint authenticated mengirim Bearer token Supabase:

```
Authorization: Bearer <access_token>
```

Input divalidasi dengan Zod di server. Error memakai HTTP status yang sesuai (`401`, `403`, `404`, `422`, `500`) dengan field `error` berisi pesan yang aman.

---

## Auth & akun

| Method | Path | Akses | Fungsi |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | Public | Registrasi customer (role `user`, tidak bisa memilih role) |
| GET | `/api/auth/me` | Authenticated | Profil + role sesi aktif |
| GET | `/api/account/profile` | Customer | Ambil profil |
| PATCH | `/api/account/profile` | Customer | Ubah nama/telepon |
| GET | `/api/account/addresses` | Customer | Daftar alamat |
| POST | `/api/account/addresses` | Customer | Tambah alamat |
| PATCH/DELETE | `/api/account/addresses/:id` | Customer | Ubah/hapus alamat |
| GET/POST/DELETE | `/api/account/wishlist` | Customer | Wishlist |
| GET/PATCH | `/api/account/notifications` | Customer | Notifikasi |

## Katalog & review

| Method | Path | Akses | Fungsi |
| --- | --- | --- | --- |
| GET | `/api/products` | Public | Katalog: `q`, `kategori`, `category_id`, `min_price`, `max_price`, `limit`, `offset`, `active` |
| GET | `/api/products/:id` | Public | Detail + varian + gambar |
| POST | `/api/products` | Admin | Buat produk |
| PATCH/DELETE | `/api/products/:id` | Admin | Ubah / arsipkan produk |
| GET | `/api/categories` | Public | Kategori aktif |
| GET | `/api/categories?active=false` | Admin | Semua kategori |
| POST | `/api/categories` | Admin | Tambah kategori |
| PATCH | `/api/categories/:id` | Admin | Arsipkan kategori |
| GET/POST | `/api/reviews` | Public / Customer | Ulasan produk |

## Cart & checkout

| Method | Path | Akses | Fungsi |
| --- | --- | --- | --- |
| GET/POST | `/api/cart` | Customer | Lihat / tambah item |
| POST | `/api/cart/items` | Customer | Tambah item (dipakai UI) |
| PATCH/DELETE | `/api/cart/items/:id` | Customer | Ubah qty / hapus |
| POST | `/api/checkout/preview` | Customer | Hitung estimasi total (server) |
| POST | `/api/checkout/shipping-quote` | Customer | Hitung jarak rute berkendara dan ongkir OpenStreetMap/OSRM |
| GET | `/api/maps/search?q=...` | Customer / staff | Cari alamat menggunakan OpenStreetMap |
| POST | `/api/checkout` | Customer | Buat order + reservasi stok (butuh `idempotency_key`) |
| GET | `/api/orders` | Sesuai role | Daftar order (own / handled / all) |
| GET | `/api/orders/:id` | Sesuai role | Detail order |
| POST | `/api/orders/:id/cancel` | Authorized | Batalkan order belum dibayar |
| POST | `/api/orders/:id/confirm-delivery` | Pemilik pesanan | Konfirmasi paket diterima setelah status `SHIPPED` |

## Pembayaran

| Method | Path | Akses | Fungsi |
| --- | --- | --- | --- |
| POST | `/api/payments/create` | Owner order / kasir | Buat Xendit Invoice; nominal dari database dan kembalikan invoice_url |
| POST | `/api/payments/xendit/webhook` | Provider | Verifikasi callback token + event idempotent |
| GET/POST | `/api/admin/payments` | Admin | Daftar payment / rekonsiliasi status ke Xendit |

Callback **tidak** memakai session user. Status dari browser/redirect tidak pernah dianggap bukti pembayaran. Verifikasi memakai header `x-callback-token` yang harus sama dengan `XENDIT_CALLBACK_TOKEN`; opsional HMAC SHA-256 via `XENDIT_WEBHOOK_SECRET` pada header `x-xendit-signature`. RPC database mencocokkan `external_id` dan `amount` terhadap order sebelum mengubah status menjadi `PAID`.

## POS & kasir

| Method | Path | Akses | Fungsi |
| --- | --- | --- | --- |
| GET/POST | `/api/pos/transactions` | Kasir/Admin | Daftar / buat transaksi POS |
| GET/POST | `/api/pos/sessions` | Kasir/Admin | Sesi aktif / buka sesi |
| POST | `/api/pos/sessions/close` | Kasir/Admin | Tutup sesi + hitung selisih kas |
| POST | `/api/pos/sessions/cash-movement` | Kasir/Admin | Kas masuk/keluar |
| POST | `/api/pos/receipts/reprint` | Kasir/Admin | Cetak ulang + audit event |

## Struk

| Method | Path | Akses | Fungsi |
| --- | --- | --- | --- |
| GET | `/api/receipts/verify?token=...` | Public | Verifikasi struk (data minimal, tanpa PII) |
| POST | `/api/receipts/pickup` | Kasir/Admin | Validasi QR pickup sekali pakai |

## Admin

| Method | Path | Akses | Fungsi |
| --- | --- | --- | --- |
| GET/POST | `/api/admin/cashiers` | Admin | Kelola akun kasir |
| PATCH | `/api/admin/cashiers/:id` | Admin | Ubah role / nonaktifkan |
| POST | `/api/admin/stock/adjust` | Admin | Adjustment stok + ledger |
| GET | `/api/admin/inventory` | Admin | Stok, reserved, low stock |
| GET/POST | `/api/admin/refunds` | Admin / Customer | Request & kelola refund |
| PATCH | `/api/admin/refunds/:id` | Admin | Approve / process refund |
| GET | `/api/admin/reports` | Admin | Dashboard & analitik |
| GET | `/api/admin/audit-logs` | Admin | Jejak tindakan sensitif |
| GET/PATCH | `/api/admin/settings` | Public / Admin | Konfigurasi toko |
| GET/POST | `/api/admin/coupons` | Admin | Kupon |
| POST | `/api/admin/orders/:id/status` | Admin | Transisi status order |
| GET | `/api/pos/shipping-approvals` | Kasir dengan sesi aktif | Daftar pengiriman yang menunggu persetujuan |
| POST | `/api/pos/shipping-approvals/:id` | Kasir dengan sesi aktif | Isi jarak dan setujui ongkir pengiriman |

---

## Idempotency

Kirim `idempotency_key` unik pada `POST /api/checkout`, `POST /api/pos/transactions`, dan gunakan header `Idempotency-Key` untuk permintaan pembayaran. Klik ganda atau retry jaringan tidak akan membuat order/transaksi ganda. Callback Xendit memiliki `event_key` unik dan diproses sekali.
