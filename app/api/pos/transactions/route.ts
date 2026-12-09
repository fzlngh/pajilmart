import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError, parseBody } from "@/lib/server/http";
import { posTransactionSchema } from "@/lib/validations";
import { createXenditInvoice } from "@/lib/xendit";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

export const GET = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "pos.transactions");

  const { data, error, count } = await ctx.admin
    .from("orders")
    .select("*, order_items(*), payments(*)", { count: "exact" })
    .eq("channel", "pos")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new HttpError(error.message, 500);

  return ok({ items: data ?? [], total: count ?? 0 });
});

export const POST = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "pos.terminal");
  const body = await parseBody(req, posTransactionSchema);

  // pos_checkout() relies on auth.uid() to identify the cashier and validate
  // the session, so the call must carry the caller's token.
  const { data: orderId, error } = await ctx.userClient.rpc("pos_checkout", {
    p_items: body.items,
    p_payment_method: body.payment_method,
    p_paid_amount: body.paid_amount,
    p_session_id: body.session_id ?? null,
    p_customer_id: body.customer_id ?? null,
    p_idempotency_key: body.idempotency_key,
    p_discount: body.discount ?? 0,
  });
  if (error || !orderId) throw new HttpError(error?.message ?? "Checkout failed", 422);

  const { data: order, error: orderError } = await ctx.admin
    .from("orders")
    .select("id, order_number, grand_total, payment_status, order_items(*)")
    .eq("id", orderId)
    .maybeSingle();
  if (orderError) throw new HttpError(orderError.message, 500);
  if (!order) throw new HttpError("Created order not found", 404);

  if (body.payment_method === "xendit") {
    const items = (Array.isArray(order.order_items) ? order.order_items : []).map(
      (item) => ({
        id: String(item.product_id ?? item.id),
        name: String(item.product_name ?? "Produk"),
        price: Number(item.unit_price ?? 0),
        quantity: Number(item.quantity ?? 1),
      })
    );
    let invoice: Awaited<ReturnType<typeof createXenditInvoice>>;
    try {
      const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/+$/, "");
      invoice = await createXenditInvoice({
        externalId: String(order.order_number),
        amount: Number(order.grand_total),
        description: `Pembayaran POS ${order.order_number}`,
        customer: { given_name: ctx.name || "Kasir" },
        items,
        successRedirectUrl: appUrl
          ? `${appUrl}/pos/receipts?order_id=${encodeURIComponent(order.id)}`
          : undefined,
        failureRedirectUrl: appUrl
          ? `${appUrl}/pos/receipts?order_id=${encodeURIComponent(order.id)}`
          : undefined,
        invoiceDuration: 1800,
      });
    } catch (invoiceError) {
      throw new HttpError(
        invoiceError instanceof Error
          ? invoiceError.message
          : "Gagal membuat invoice Xendit",
        502
      );
    }
    const { error: paymentUpdateError } = await ctx.admin
      .from("payments")
      .update({
        provider: "xendit",
        provider_order_id: String(order.order_number),
        provider_transaction_id: invoice.id,
      })
      .eq("order_id", order.id);
    if (paymentUpdateError) throw new HttpError(paymentUpdateError.message, 500);

    return ok({
      order_id: order.id,
      invoice_id: invoice.id,
      invoice_url: invoice.invoice_url,
      external_id: invoice.external_id,
      payment_method: body.payment_method,
    });
  }

  // Cash totals come from the persisted order, never from the request body.
  return ok({
    order_id: order.id,
    invoice_url: null,
    change: Math.max(0, (body.paid_amount ?? 0) - Number(order.grand_total ?? 0)),
    payment_method: body.payment_method,
  });
});
