// All money values are integer Rupiah. The server is the only source of truth.

export interface TotalsInput {
  subtotal: number;
  discount?: number;
  taxPercent?: number;
  shipping?: number;
  serviceFee?: number;
}

export interface TotalsOutput {
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  shippingCost: number;
  serviceFee: number;
  grandTotal: number;
}

export function calculateTotals(input: TotalsInput): TotalsOutput {
  const subtotal = Math.max(0, Math.trunc(input.subtotal));
  const discountTotal = Math.min(subtotal, Math.max(0, Math.trunc(input.discount ?? 0)));
  const taxable = subtotal - discountTotal;
  const taxTotal = Math.round((taxable * Math.max(0, input.taxPercent ?? 0)) / 100);
  const shippingCost = Math.max(0, Math.trunc(input.shipping ?? 0));
  const serviceFee = Math.max(0, Math.trunc(input.serviceFee ?? 0));

  return {
    subtotal,
    discountTotal,
    taxTotal,
    shippingCost,
    serviceFee,
    grandTotal: taxable + taxTotal + shippingCost + serviceFee,
  };
}

export function lineTotal(unitPrice: number, quantity: number, discount = 0): number {
  return Math.max(0, unitPrice * Math.max(1, Math.trunc(quantity)) - Math.max(0, discount));
}

export function estimateShippingCost(distanceKm: number, totalItems: number): number {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) return 0;
  const km = Math.max(1, Math.ceil(distanceKm));
  const items = Math.max(1, totalItems);
  return 5000 + (km - 1) * 5000 + Math.floor((items - 1) / 5) * 10000;
}

export function formatRupiah(value: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value || 0);
}

export function formatDate(value: string | Date, withTime = true): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: withTime ? "short" : undefined,
  }).format(date);
}

export function generateOrderNumber(prefix = "INV"): string {
  const now = new Date();
  const date = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const random = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `${prefix}-${date}-${random}`;
}

export function generatePublicToken(): string {
  const bytes = new Uint8Array(18);
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 18)}`;
}

export function changeAmount(paid: number, total: number): number {
  return Math.max(0, Math.trunc(paid) - Math.trunc(total));
}
