import type { OrderStatus, PaymentStatus } from "@/lib/types";

const ORDER_LABELS: Partial<Record<OrderStatus | string, string>> = {
  PENDING_APPROVAL: "Menunggu Persetujuan Ongkir",
  PENDING_PAYMENT: "Menunggu Pembayaran",
  CONFIRMED: "Dikonfirmasi",
  PROCESSING: "Diproses",
  READY_FOR_PICKUP: "Siap Diambil",
  SHIPPED: "Dikirim",
  DELIVERED: "Terkirim",
  COMPLETED: "Selesai",
  CANCELLED: "Dibatalkan",
  FAILED: "Gagal",
  RETURN_REQUESTED: "Permintaan Retur",
  RETURNED: "Dikembalikan",
};

const ORDER_TONES: Partial<Record<OrderStatus | string, string>> = {
  PENDING_APPROVAL: "ds-badge-amber",
  PENDING_PAYMENT: "ds-badge-amber",
  CONFIRMED: "ds-badge-blue",
  PROCESSING: "ds-badge-blue",
  READY_FOR_PICKUP: "ds-badge-green",
  SHIPPED: "ds-badge-blue",
  DELIVERED: "ds-badge-green",
  COMPLETED: "ds-badge-green",
  CANCELLED: "ds-badge-red",
  FAILED: "ds-badge-red",
  RETURN_REQUESTED: "ds-badge-amber",
  RETURNED: "ds-badge-amber",
};

const PAYMENT_LABELS: Partial<Record<PaymentStatus | string, string>> = {
  PENDING: "Menunggu",
  PAID: "Lunas",
  EXPIRED: "Kedaluwarsa",
  FAILED: "Gagal",
  CANCELLED: "Dibatalkan",
  REFUNDED: "Dikembalikan",
};

const PAYMENT_TONES: Partial<Record<PaymentStatus | string, string>> = {
  PENDING: "ds-badge-amber",
  PAID: "ds-badge-green",
  EXPIRED: "ds-badge-red",
  FAILED: "ds-badge-red",
  CANCELLED: "ds-badge-red",
  REFUNDED: "ds-badge-blue",
};

interface StatusBadgeProps {
  status: string | null | undefined;
  kind?: "order" | "payment";
}

export function StatusBadge({ status, kind = "order" }: StatusBadgeProps) {
  const value = status ?? "-";
  const label =
    kind === "payment"
      ? PAYMENT_LABELS[value] ?? value
      : ORDER_LABELS[value] ?? value;
  const tone =
    kind === "payment"
      ? PAYMENT_TONES[value] ?? ""
      : ORDER_TONES[value] ?? "";

  return <span className={`ds-badge ${tone}`.trim()}>{label}</span>;
}
