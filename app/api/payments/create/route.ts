import type { NextRequest } from "next/server";
import { createXenditInvoice } from "@/lib/xendit";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";
import { paymentCreateSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

// Broad groups shown in the store checkout. "all" leaves the channel list to
// the merchant's Xendit configuration.
function xenditPaymentMethods(choice: string | null | undefined): string[] | undefined {
  switch ((choice ?? "").trim().toLowerCase()) {
    case "qris":
      return ["QRIS"];
    case "va":
    case "virtual_account":
      return ["BCA_VA", "BNI_VA", "BRI_VA", "MANDIRI_VA", "PERMATA_VA"];
    case "ewallet":
    case "e-wallet":
      return ["GOPAY", "SHOPEEPAY", "DANA", "OVO", "LINKAJA"];
    case "card":
      return ["CREDIT_CARD"];
    case "all":
    case "":
    default:
      return undefined;
  }
}

export async function POST(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.checkout");
    const body = await parseBody(req, paymentCreateSchema);

    const { data: order, error: orderError } = await ctx.admin
      .from("orders")
      .select(
        "id, order_number, grand_total, customer_id, cashier_id, channel, payment_status, order_status"
      )
      .eq("id", body.order_id)
      .maybeSingle();
    if (orderError || !order) throw new HttpError("Pesanan tidak ditemukan", 404);

    if (ctx.role === "user" && order.customer_id !== ctx.userId) {
      throw new HttpError("Forbidden", 403);
    }
    if (
      ctx.role === "kasir" &&
      order.cashier_id !== ctx.userId &&
      order.channel !== "online"
    ) {
      throw new HttpError("Forbidden", 403);
    }
    if (order.payment_status === "PAID" || order.order_status !== "PENDING_PAYMENT") {
      throw new HttpError("Pesanan ini tidak dapat dibayar", 400);
    }

    const { data: orderItems, error: itemsError } = await ctx.admin
      .from("order_items")
      .select("product_id, product_name, unit_price, quantity")
      .eq("order_id", order.id);
    if (itemsError) throw new HttpError(itemsError.message, 500);

    const accountId = order.customer_id ?? ctx.userId;
    const [{ data: profile }, { data: authUser }] = await Promise.all([
      ctx.admin
        .from("profiles")
        .select("display_name, phone")
        .eq("id", accountId)
        .maybeSingle(),
      ctx.admin.auth.admin.getUserById(accountId),
    ]);

    let invoice: Awaited<ReturnType<typeof createXenditInvoice>>;
    try {
      const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/+$/, "");
      invoice = await createXenditInvoice({
        externalId: String(order.order_number),
        amount: Number(order.grand_total),
        description: `Pembayaran ${order.order_number}`,
        customer: {
          given_name: profile?.display_name || ctx.name || "Pelanggan",
          email: authUser.user?.email || undefined,
          phone_number: profile?.phone || undefined,
        },
        items: (orderItems ?? []).map((item) => ({
          id: String(item.product_id),
          name: String(item.product_name),
          price: Number(item.unit_price),
          quantity: Number(item.quantity),
        })),
        paymentMethods: xenditPaymentMethods(body.payment_method),
        successRedirectUrl: appUrl
          ? `${appUrl}/orders/${encodeURIComponent(order.id)}`
          : undefined,
        failureRedirectUrl: appUrl
          ? `${appUrl}/orders/${encodeURIComponent(order.id)}`
          : undefined,
        invoiceDuration: 1800,
      });
    } catch (error) {
      throw new HttpError(
        error instanceof Error ? error.message : "Gagal membuat invoice Xendit",
        502
      );
    }

    const { error: updateError } = await ctx.admin
      .from("payments")
      .update({
        provider: "xendit",
        provider_order_id: String(order.order_number),
        provider_transaction_id: invoice.id,
        payment_method: body.payment_method || "xendit_invoice",
      })
      .eq("order_id", order.id);
    if (updateError) throw new HttpError(updateError.message, 500);

    return ok({
      invoice_id: invoice.id,
      invoice_url: invoice.invoice_url,
      external_id: invoice.external_id,
      status: invoice.status,
      order_id: order.id,
      order_number: order.order_number,
    });
  })(request);
}
