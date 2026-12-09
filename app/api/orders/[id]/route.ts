import type { NextRequest } from "next/server";
import { authorize, HttpError, ok, withRoute } from "@/lib/server/http";

export const dynamic = "force-dynamic";


export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.orders");

    const { data: order, error } = await ctx.admin
      .from("orders")
      .select("*, order_items(*)")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new HttpError(error.message, 500);
    if (!order) throw new HttpError("Pesanan tidak ditemukan", 404);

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

    return ok(order);
  })(request);
}
