import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError, parseBody } from "@/lib/server/http";
import { stockAdjustSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

export const POST = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "admin.inventory");
  const body = await parseBody(req, stockAdjustSchema);

  // adjust_stock() checks is_admin() via auth.uid(), so it must run with the
  // caller's token rather than the service-role client (which has no auth.uid()).
  const { error } = await ctx.userClient.rpc("adjust_stock", {
    p_product_id: body.product_id,
    p_change: body.change_amount,
    p_reason: body.reason,
  });
  if (error) throw new HttpError(error.message, 422);

  return ok({ ok: true });
});
