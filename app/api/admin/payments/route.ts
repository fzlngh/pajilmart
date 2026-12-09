import type { NextRequest } from "next/server";
import { z } from "zod";
import { withRoute, authorize, ok, HttpError, parseBody } from "@/lib/server/http";
import { getXenditInvoiceByExternalId, mapXenditStatus } from "@/lib/xendit";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

const reconcileSchema = z.object({ order_id: z.string().uuid() });

function intParam(req: NextRequest, name: string, fallback: number, min: number, max: number): number {
  const raw = req.nextUrl.searchParams.get(name);
  if (raw === null || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new HttpError(`${name} must be a number`, 400);
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export const GET = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "admin.payments");
  const status = req.nextUrl.searchParams.get("status")?.trim() ?? "";
  const provider = req.nextUrl.searchParams.get("provider")?.trim() ?? "";
  const limit = intParam(req, "limit", 50, 1, 100);
  const offset = intParam(req, "offset", 0, 0, 1_000_000);

  let query = ctx.admin
    .from("payments")
    .select("*, orders(order_number, customer_id)", { count: "exact" });
  if (status) query = query.eq("transaction_status", status);
  if (provider) query = query.eq("provider", provider);

  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) throw new HttpError(error.message, 500);

  return ok({ items: data ?? [], total: count ?? 0 });
});

export const POST = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "admin.payments");
  const body = await parseBody(req, reconcileSchema);

  const { data: order, error: orderError } = await ctx.admin
    .from("orders")
    .select("id, order_number, payment_status")
    .eq("id", body.order_id)
    .maybeSingle();
  if (orderError) throw new HttpError(orderError.message, 500);
  if (!order) throw new HttpError("Order not found", 404);

  let invoice: Awaited<ReturnType<typeof getXenditInvoiceByExternalId>>;
  try {
    invoice = await getXenditInvoiceByExternalId(String(order.order_number));
  } catch (error) {
    throw new HttpError(error instanceof Error ? error.message : "Xendit status check failed", 502);
  }
  if (!invoice) throw new HttpError("Invoice Xendit tidak ditemukan", 404);

  const internalStatus = mapXenditStatus(invoice.status);
  const { data: result, error: rpcError } = await ctx.admin.rpc("handle_payment_notification", {
    p_order_number: order.order_number,
    p_transaction_status: internalStatus === "REFUNDED" ? "REFUND" : internalStatus,
    p_status_code: internalStatus,
    p_gross_amount: Number(invoice.amount ?? 0),
    p_fraud_status: null,
    p_provider_transaction_id: invoice.id ?? null,
    p_raw_event: invoice,
  });
  if (rpcError) throw new HttpError(rpcError.message, 422);

  return ok({ reconciled: true, result });
});
