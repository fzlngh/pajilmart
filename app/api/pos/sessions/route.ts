import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError, parseBody } from "@/lib/server/http";
import { openSessionSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

export const GET = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "pos.sessions");
  const cashierId =
    ctx.role === "admin" ? req.nextUrl.searchParams.get("cashier_id")?.trim() || ctx.userId : ctx.userId;

  const { data: session, error } = await ctx.admin
    .from("cashier_sessions")
    .select("*")
    .eq("cashier_id", cashierId)
    .eq("status", "OPEN")
    .order("opened_at", { ascending: false })
    .maybeSingle();
  if (error) throw new HttpError(error.message, 500);

  let movements: unknown[] = [];
  if (session) {
    const { data, error: movementError } = await ctx.admin
      .from("cash_movements")
      .select("*")
      .eq("session_id", session.id)
      .order("created_at", { ascending: false });
    if (movementError) throw new HttpError(movementError.message, 500);
    movements = data ?? [];
  }

  return ok({ session: session ?? null, movements });
});

export const POST = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "pos.sessions");
  const body = await parseBody(req, openSessionSchema);

  // open_cashier_session() sets cashier_id from auth.uid().
  const { data: sessionId, error } = await ctx.userClient.rpc("open_cashier_session", {
    p_opening_cash: body.opening_cash,
    p_notes: body.notes ?? null,
  });
  if (error || !sessionId) throw new HttpError(error?.message ?? "Failed to open session", 422);

  const { data: session, error: lookupError } = await ctx.admin
    .from("cashier_sessions")
    .select("*")
    .eq("id", sessionId)
    .maybeSingle();
  if (lookupError) throw new HttpError(lookupError.message, 500);
  if (!session) throw new HttpError("Session not found", 404);

  return ok(session, {}, 201);
});
