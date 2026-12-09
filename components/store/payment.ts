"use client";

import { apiPost } from "@/lib/api";
import { isRecord, pickString } from "@/components/store/utils";

export interface PaymentIntent {
  invoice_id: string;
  invoice_url: string;
  external_id: string;
}

/** Creates an Xendit invoice on the server. Nominal comes from the database. */
export async function createPaymentIntent(
  orderId: string,
  paymentMethod = "all"
): Promise<PaymentIntent> {
  const response = await apiPost<unknown>("/api/payments/create", {
    order_id: orderId,
    payment_method: paymentMethod,
  });
  const invoiceUrl =
    pickString(response, ["invoice_url", "redirect_url", "payment_url"]) ||
    (isRecord(response) && isRecord(response.invoice)
      ? pickString(response.invoice, ["invoice_url"])
      : "");
  if (!invoiceUrl) {
    throw new Error("URL pembayaran tidak tersedia. Silakan coba lagi.");
  }
  return {
    invoice_id: pickString(response, ["invoice_id", "id"]),
    invoice_url: invoiceUrl,
    external_id: pickString(response, ["external_id", "order_number"]),
  };
}

/** Redirects the browser to the hosted Xendit invoice page. */
export async function payOrder(
  orderId: string,
  paymentMethod = "all"
): Promise<"pending"> {
  const intent = await createPaymentIntent(orderId, paymentMethod);
  if (typeof window !== "undefined") window.location.assign(intent.invoice_url);
  return "pending";
}
