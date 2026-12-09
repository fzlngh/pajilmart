import type { NextRequest } from "next/server";
import { z } from "zod";
import { withRoute, authorize, ok, HttpError, parseBody } from "@/lib/server/http";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

const reprintSchema = z.object({
  order_id: z.string().uuid(),
  reason: z.string().trim().max(300).optional().nullable(),
});

export const POST = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "pos.receipts");
  const body = await parseBody(req, reprintSchema);

  const { data: token, error } = await ctx.admin.rpc("issue_receipt", {
    p_order_id: body.order_id,
  });
  if (error || !token) throw new HttpError(error?.message ?? "Failed to issue receipt", 422);

  const { data: receipt, error: receiptError } = await ctx.admin
    .from("receipts")
    .select("id")
    .eq("order_id", body.order_id)
    .maybeSingle();
  if (receiptError) throw new HttpError(receiptError.message, 500);
  if (!receipt) throw new HttpError("Receipt not found", 404);

  const { error: eventError } = await ctx.admin.from("receipt_events").insert({
    receipt_id: receipt.id,
    event_type: "reprint",
    actor_id: ctx.userId,
    reason: body.reason ?? null,
  });
  if (eventError) throw new HttpError(eventError.message, 500);

  return ok({ token });
});
