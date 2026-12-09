import type { NextRequest } from "next/server";
import { z } from "zod";
import { withRoute, authorize, ok, HttpError, type RequestContext, parseBody } from "@/lib/server/http";
import { refundXenditInvoice, getXenditInvoiceByExternalId } from "@/lib/xendit";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  action: z.enum(["approve", "process"]),
  note: z.string().trim().max(500).optional().nullable(),
});

async function idFromRequest(context: RouteContext): Promise<string> {
  return (await context.params).id;
}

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

export const PATCH = withRoute(async (req: NextRequest, context: RouteContext) => {
  const ctx = await authorize(req, "admin.refunds");
  const id = await idFromRequest(context);
  const body = await parseBody(req, patchSchema);

  const { data: refund, error: refundError } = await ctx.admin
    .from("refunds")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (refundError) throw new HttpError(refundError.message, 500);
  if (!refund) throw new HttpError("Refund not found", 404);

  const { data: order, error: orderError } = await ctx.admin
    .from("orders")
    .select("id, order_number, grand_total, payment_status")
    .eq("id", refund.order_id)
    .maybeSingle();
  if (orderError) throw new HttpError(orderError.message, 500);
  if (!order) throw new HttpError("Order not found", 404);

  if (body.action === "approve") {
    const { data: row, error } = await ctx.admin
      .from("refunds")
      .update({ status: "APPROVED", approved_by: ctx.userId })
      .eq("id", id)
      .select("*")
      .single();
    if (error || !row) throw new HttpError(error?.message ?? "Failed to approve refund", 400);

    await ctx.admin.from("audit_logs").insert({
      actor_id: ctx.userId,
      action: "refund.approve",
      entity: "refunds",
      entity_id: id,
      before_data: refund,
      after_data: row,
    });
    return ok(row);
  }

  await ctx.admin.from("refunds").update({ status: "PROCESSING" }).eq("id", id);
  const row = await processRefund(
    ctx,
    refund,
    order,
    Number(refund.amount),
    body.note?.trim() || String(refund.reason)
  );
  return ok(row);
});
