import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError, parseBody } from "@/lib/server/http";
import { closeSessionSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

export const POST = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "pos.sessions");
  const body = await parseBody(req, closeSessionSchema);

  // close_cashier_session() uses auth.uid() for ownership and audit fields.
  const { error } = await ctx.userClient.rpc("close_cashier_session", {
    p_session_id: body.session_id,
    p_actual_closing_cash: body.actual_closing_cash,
    p_notes: body.notes ?? null,
  });
  if (error) throw new HttpError(error.message, 422);

  const { data: session, error: lookupError } = await ctx.admin
    .from("cashier_sessions")
    .select("*")
    .eq("id", body.session_id)
    .maybeSingle();
  if (lookupError) throw new HttpError(lookupError.message, 500);
  if (!session) throw new HttpError("Session not found", 404);

  return ok(session);
});
