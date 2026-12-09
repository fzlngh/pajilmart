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
node scripts/api-smoke.mjs        # 73 skenario API end-to-end
node scripts/cleanup-test-data.mjs # bersihkan akun/order/kupon/produk uji
```

`api-smoke.mjs` memakai sesi admin lewat magic link Supabase (password admin asli tidak diubah), menguji katalog, keranjang, checkout + idempotency, invoice & webhook Xendit, struk, ulasan, refund, kasir/POS, dan RBAC. Data uji memakai email `@pajilatest.com` dan produk sementara agar katalog asli tidak habis.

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
