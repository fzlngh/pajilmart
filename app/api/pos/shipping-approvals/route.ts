import type { NextRequest } from "next/server";
import { authorize, HttpError, ok, withRoute } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export const GET = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "pos.shipping");

  if (ctx.role === "kasir") {
    const { data: session, error: sessionError } = await ctx.admin
      .from("cashier_sessions")
      .select("id")
      .eq("cashier_id", ctx.userId)
      .eq("status", "OPEN")
      .maybeSingle();
    if (sessionError) throw new HttpError(sessionError.message, 500);
    if (!session) throw new HttpError("Sesi kasir aktif diperlukan untuk melihat pengiriman.", 409);
  }

  const { data, error } = await ctx.admin
    .from("orders")
    .select("*, order_items(*)")
    .eq("fulfillment_type", "delivery")
    .eq("order_status", "PENDING_APPROVAL")
    .eq("payment_status", "PENDING")
    .order("created_at", { ascending: true })
    .limit(100);
  if (error) throw new HttpError(error.message, 500);

  return ok({ items: data ?? [] });
});
