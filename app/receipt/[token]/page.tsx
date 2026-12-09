"use client";

import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ShieldAlert } from "lucide-react";
import { apiGet } from "@/lib/api";
import { formatDate, formatRupiah } from "@/lib/calculations";
import { ErrorBox, SkeletonRows } from "@/components/store/ui";

// Hanya data minimal yang ditampilkan (PRD 8.1): tanpa alamat, email,
// telepon, atau identitas pelanggan.
interface PublicReceipt {
  valid: boolean;
  receipt_number?: string;
  issued_at?: string;
  store_name?: string;
  total?: number;
  payment_status?: string;
  order_status?: string | null;
  channel?: string;
}

const CHANNEL_LABEL: Record<string, string> = {
  online: "Online",
  pos: "Kasir (POS)",
  admin: "Admin",
};

export default function ReceiptVerifyPage() {
  const params = useParams<{ token: string }>();
  const token = typeof params?.token === "string" ? params.token : "";

  const query = useQuery({
    queryKey: ["receipt-verify", token],
    queryFn: () => apiGet<PublicReceipt>(`/api/receipts/verify?token=${encodeURIComponent(token)}`),
    enabled: token.length > 0,
    retry: false,
  });

  const receipt = query.data;
  const found = Boolean(receipt && receipt.receipt_number);
  // Struk hanya dinyatakan LUNAS bila status pembayaran terverifikasi PAID.
  const isPaid = found && receipt?.valid === true && receipt?.payment_status === "PAID";

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md space-y-4">
        <h1 className="ds-title text-center text-xl">Verifikasi struk</h1>

        {query.isPending ? (
          <SkeletonRows count={3} />
        ) : query.isError ? (
          <ErrorBox
            message="Struk tidak dapat diverifikasi. Pastikan kode QR atau tautan benar."
            onRetry={() => void query.refetch()}
          />
        ) : !found || !receipt ? (
          <div className="ds-card ds-empty text-center" role="status">
            <ShieldAlert className="mx-auto h-10 w-10 text-amber-500" aria-hidden="true" />
            <p className="mt-3 text-base font-semibold text-slate-800">Struk tidak ditemukan</p>
            <p className="mt-1 text-sm">Kode verifikasi tidak cocok dengan data kami.</p>
          </div>
        ) : (
          <article className="ds-card space-y-4" aria-live="polite">
            <div className="flex items-center gap-3">
              {isPaid ? (
                <CheckCircle2 className="h-8 w-8 text-green-600" aria-hidden="true" />
              ) : (
                <ShieldAlert className="h-8 w-8 text-amber-500" aria-hidden="true" />
              )}
              <div>
                <p className="text-base font-semibold text-slate-900">
                  {isPaid ? "Struk valid" : "Pembayaran belum terverifikasi"}
                </p>
                <p className="ds-muted text-sm">{receipt.store_name}</p>
              </div>
            </div>

            <dl className="divide-y divide-slate-100 text-sm">
              <Row label="Nomor struk" value={receipt.receipt_number ?? "-"} />
              <Row label="Tanggal" value={receipt.issued_at ? formatDate(receipt.issued_at) : "-"} />
              <Row label="Kanal" value={CHANNEL_LABEL[receipt.channel ?? ""] ?? receipt.channel ?? "-"} />
              <Row label="Total" value={formatRupiah(receipt.total ?? 0)} strong />
              <div className="flex items-center justify-between py-2">
                <dt className="ds-muted">Status pembayaran</dt>
                <dd>
                  <span className={`ds-badge ${isPaid ? "ds-badge-green" : "ds-badge-amber"}`}>
                    {isPaid ? "LUNAS" : receipt.payment_status ?? "-"}
                  </span>
                </dd>
              </div>
            </dl>

            <p className="ds-muted text-xs">
              Halaman ini hanya menampilkan informasi minimal untuk verifikasi keaslian struk.
            </p>
          </article>
        )}
      </div>
    </main>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <dt className="ds-muted">{label}</dt>
      <dd className={strong ? "font-semibold text-slate-900" : "text-slate-800"}>{value}</dd>
    </div>
  );
}
