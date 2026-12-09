import type { NextRequest } from "next/server";
import { z } from "zod";
import { withRoute, authorize, ok, HttpError, type RequestContext, parseBody } from "@/lib/server/http";
import { refundSchema } from "@/lib/validations";
import { refundXenditInvoice, getXenditInvoiceByExternalId } from "@/lib/xendit";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().nonnegative().default(0),
});

async function processRefund(
  ctx: RequestContext,
  refund: Record<string, unknown>,
  order: Record<string, unknown>,
  amount: number,
  reason: string
) {
  const { data: payment, error: paymentError } = await ctx.admin
    .from("payments")
    .select("*")
    .eq("order_id", order.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (paymentError) throw new HttpError(paymentError.message, 500);
  if (!payment) throw new HttpError("Payment not found for this order", 404);
  if (payment.provider !== "xendit") {
    throw new HttpError("Hanya pembayaran Xendit yang dapat direfund otomatis", 422);
  }
  let invoiceId = payment.provider_transaction_id ? String(payment.provider_transaction_id) : "";
  if (!invoiceId) {
    const invoice = await getXenditInvoiceByExternalId(String(order.order_number));
    invoiceId = invoice?.id ?? "";
  }
  if (!invoiceId) throw new HttpError("Invoice Xendit tidak ditemukan", 404);
  if (amount > Number(order.grand_total ?? 0)) {
    throw new HttpError("Refund amount exceeds the order total", 422);
  }

  let result: Record<string, unknown>;
  try {
    result = await refundXenditInvoice({ invoiceId, amount, reason });
  } catch (error) {
    throw new HttpError(error instanceof Error ? error.message : "Refund failed", 502);
  }
  const providerRefundId =
    result.id === null || result.id === undefined ? null : String(result.id);

  const { data: succeeded, error: updateError } = await ctx.admin
    .from("refunds")
    .update({
      status: "SUCCEEDED",
      payment_id: payment.id,
      provider_refund_id: providerRefundId,
      approved_by: ctx.userId,
    })
    .eq("id", refund.id)
    .select("*")
    .single();
  if (updateError || !succeeded) {
    throw new HttpError(updateError?.message ?? "Failed to update refund", 500);
  }

  const { error: orderError } = await ctx.admin
    .from("orders")
    .update({ payment_status: "REFUNDED" })
    .eq("id", order.id);
  if (orderError) throw new HttpError(orderError.message, 500);

  await ctx.admin.from("audit_logs").insert({
    actor_id: ctx.userId,
    action: "refund.process",
    entity: "refunds",
    entity_id: String(refund.id),
    after_data: { status: "SUCCEEDED", amount, provider_refund_id: providerRefundId },
  });

  return succeeded;
}

export const GET = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "admin.orders");
  const params = listQuerySchema.parse({
    limit: req.nextUrl.searchParams.get("limit") ?? undefined,
    offset: req.nextUrl.searchParams.get("offset") ?? undefined,
  });

  const { data, error, count } = await ctx.admin
    .from("refunds")
    .select("*, orders(id, order_number, grand_total, customer_id)", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(params.offset, params.offset + params.limit - 1);
  if (error) throw new HttpError(error.message, 500);

  return ok({ items: data ?? [], total: count ?? 0 });
});

export const POST = withRoute(async (req: NextRequest) => {
  const body = await parseBody(req, refundSchema);
  const isRequest = body.action === "request";
  const ctx = await authorize(req, isRequest ? "store.orders" : "admin.refunds");

  const { data: order, error: orderError } = await ctx.admin
    .from("orders")
    .select("id, order_number, customer_id, grand_total, payment_status")
    .eq("id", body.order_id)
    .maybeSingle();
  if (orderError) throw new HttpError(orderError.message, 500);
  if (!order) throw new HttpError("Order not found", 404);

  if (isRequest) {
    const isStaff = ctx.role === "admin" || ctx.role === "kasir";
    if (!isStaff && order.customer_id !== ctx.userId) {
      throw new HttpError("You are not allowed to request a refund for this order", 403);
    }

    const { data: row, error } = await ctx.admin
      .from("refunds")
      .insert({
        order_id: body.order_id,
        amount: body.amount,
        reason: body.reason,
        requested_by: ctx.userId,
        status: "REQUESTED",
      })
      .select("*")
      .single();
    if (error || !row) throw new HttpError(error?.message ?? "Failed to request refund", 400);
    return ok(row, {}, 201);
  }

  const { data: existing, error: lookupError } = await ctx.admin
    .from("refunds")
    .select("*")
    .eq("order_id", body.order_id)
    .in("status", body.action === "approve" ? ["REQUESTED"] : ["APPROVED", "PROCESSING", "REQUESTED"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lookupError) throw new HttpError(lookupError.message, 500);
  if (!existing) throw new HttpError("No pending refund found for this order", 404);

  if (body.action === "approve") {
    const { data: row, error } = await ctx.admin
      .from("refunds")
      .update({ status: "APPROVED", approved_by: ctx.userId })
      .eq("id", existing.id)
      .select("*")
      .single();
    if (error || !row) throw new HttpError(error?.message ?? "Failed to approve refund", 400);

    await ctx.admin.from("audit_logs").insert({
      actor_id: ctx.userId,
      action: "refund.approve",
      entity: "refunds",
      entity_id: String(row.id),
      after_data: { status: "APPROVED" },
    });
    return ok(row);
  }

  await ctx.admin
    .from("refunds")
    .update({ status: "PROCESSING" })
    .eq("id", existing.id);
  const row = await processRefund(ctx, existing, order, body.amount, body.reason);
  return ok(row);
});
