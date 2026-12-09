// Server-only Xendit Invoice helper. Uses fetch + Node crypto; no SDK required.
// Xendit sandbox and production share https://api.xendit.co — the key determines mode.
import { createHmac, timingSafeEqual } from "node:crypto";

export interface XenditInvoiceItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
}

export interface XenditCustomer {
  given_name: string;
  email?: string;
  phone_number?: string;
}

export interface XenditCallback {
  id?: string;
  external_id?: string;
  status?: string;
  amount?: number | string;
  paid_at?: string;
  payment_method?: string;
  payment_channel?: string;
  currency?: string;
  description?: string;
  created?: string;
  updated?: string;
  [key: string]: unknown;
}

export interface XenditInvoice {
  id: string;
  external_id: string;
  status: string;
  invoice_url: string;
  amount: number;
  expiry_date?: string;
  description?: string;
  payment_methods?: string[];
  [key: string]: unknown;
}

function config() {
  const secretKey = process.env.XENDIT_SECRET_KEY;
  if (!secretKey) throw new Error("XENDIT_SECRET_KEY belum dikonfigurasi");
  return {
    secretKey,
    baseUrl: "https://api.xendit.co",
    callbackToken: process.env.XENDIT_CALLBACK_TOKEN ?? "",
    webhookSecret: process.env.XENDIT_WEBHOOK_SECRET ?? "",
    appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "",
  };
}

function authHeader(): string {
  const { secretKey } = config();
  return `Basic ${Buffer.from(`${secretKey}:`).toString("base64")}`;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { baseUrl } = config();
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: authHeader(),
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });
  const text = await response.text();
  let parsed: T & { message?: string; error_code?: string };
  try {
    parsed = (text ? JSON.parse(text) : {}) as T & { message?: string };
  } catch {
    throw new Error("Xendit mengembalikan respons non-JSON");
  }
  if (!response.ok) {
    throw new Error(parsed.message || `Xendit error ${response.status}`);
  }
  return parsed;
}

export async function createXenditInvoice(payload: {
  externalId: string;
  amount: number;
  description: string;
  customer: XenditCustomer;
  items?: XenditInvoiceItem[];
  paymentMethods?: string[];
  callbackUrl?: string;
  successRedirectUrl?: string;
  failureRedirectUrl?: string;
  invoiceDuration?: number;
}): Promise<XenditInvoice> {
  const { appUrl } = config();
  const description =
    payload.items?.length && payload.items.length <= 3
      ? `${payload.description} — ${payload.items.map((i) => `${i.name} x${i.quantity}`).join(", ")}`.slice(0, 150)
      : payload.description.slice(0, 150);

  return request<XenditInvoice>("/v2/invoices", {
    method: "POST",
    body: JSON.stringify({
      external_id: payload.externalId,
      amount: payload.amount,
      description,
      currency: "IDR",
      customer: {
        given_name: payload.customer.given_name.slice(0, 50),
        email: payload.customer.email || undefined,
        phone_number: payload.customer.phone_number || undefined,
      },
      invoice_duration: payload.invoiceDuration ?? 1800,
      ...(payload.paymentMethods?.length ? { payment_methods: payload.paymentMethods } : {}),
      ...(payload.callbackUrl
        ? { callback_url: payload.callbackUrl }
        : appUrl
          ? { callback_url: `${appUrl}/api/payments/xendit/webhook` }
          : {}),
      ...(payload.successRedirectUrl || appUrl
        ? { success_redirect_url: payload.successRedirectUrl || `${appUrl}/orders` }
        : {}),
      ...(payload.failureRedirectUrl || appUrl
        ? { failure_redirect_url: payload.failureRedirectUrl || `${appUrl}/orders` }
        : {}),
    }),
  });
}

/** Verify the shared callback token sent in the x-callback-token header. */
export function verifyCallbackToken(tokenHeader: string | null | undefined): boolean {
  const { callbackToken } = config();
  if (!callbackToken || !tokenHeader) return false;
  const a = Buffer.from(callbackToken);
  const b = Buffer.from(tokenHeader);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Optional HMAC verification when XENDIT_WEBHOOK_SECRET is configured. */
export function verifyCallbackSignature(
  rawBody: string,
  signatureHeader: string | null | undefined
): boolean {
  const { webhookSecret } = config();
  if (!webhookSecret) return true; // token check is enough by default
  if (!signatureHeader) return false;
  const expected = createHmac("sha256", webhookSecret).update(rawBody).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function getXenditInvoiceByExternalId(externalId: string): Promise<XenditInvoice | null> {
  const result = await request<XenditInvoice[]>(
    `/v2/invoices?external_id=${encodeURIComponent(externalId)}`
  );
  return Array.isArray(result) && result.length ? result[0] : null;
}

export async function getXenditInvoice(invoiceId: string): Promise<XenditInvoice> {
  return request<XenditInvoice>(`/v2/invoices/${encodeURIComponent(invoiceId)}`);
}

export async function refundXenditInvoice(payload: {
  invoiceId: string;
  amount: number;
  reason: string;
}): Promise<{ id: string; status: string; invoice_id: string; amount: number }> {
  return request("/v2/refunds", {
    method: "POST",
    body: JSON.stringify({
      invoice_id: payload.invoiceId,
      amount: payload.amount,
      reason: payload.reason.slice(0, 200),
    }),
  });
}

export function mapXenditStatus(status: string): "SETTLEMENT" | "PENDING" | "EXPIRED" | "FAILED" | "CANCELLED" | "REFUNDED" {
  switch (String(status).toUpperCase()) {
    case "PAID":
    case "SETTLED":
      return "SETTLEMENT";
    case "PENDING":
      return "PENDING";
    case "EXPIRED":
      return "EXPIRED";
    case "FAILED":
      return "FAILED";
    case "CANCELLED":
      return "CANCELLED";
    case "REFUND":
    case "REFUNDED":
      return "REFUNDED";
    default:
      return "FAILED";
  }
}

export function callbackEventKey(payload: XenditCallback): string {
  return `${payload.id ?? payload.external_id ?? "unknown"}:${String(payload.status ?? "PENDING").toUpperCase()}:${String(payload.paid_at ?? "")}`;
}
