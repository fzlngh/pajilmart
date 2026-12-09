import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError, parseBody } from "@/lib/server/http";
import { cashMovementSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

export const POST = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "pos.sessions");
  const body = await parseBody(req, cashMovementSchema);

  // record_cash_movement() checks session ownership using auth.uid().
  const { data: movementId, error } = await ctx.userClient.rpc("record_cash_movement", {
    p_session_id: body.session_id,
    p_type: body.type,
    p_amount: body.amount,
    p_reason: body.reason,
  });
  if (error || !movementId) throw new HttpError(error?.message ?? "Failed to record cash movement", 422);

  const { data: movement, error: lookupError } = await ctx.admin
    .from("cash_movements")
    .select("*")
    .eq("id", movementId)
    .maybeSingle();
  if (lookupError) throw new HttpError(lookupError.message, 500);
  if (!movement) throw new HttpError("Cash movement not found", 404);

  return ok(movement, {}, 201);
});
