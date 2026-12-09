import type { NextRequest } from "next/server";
import { authorize, HttpError, ok, withRoute } from "@/lib/server/http";

export const dynamic = "force-dynamic";


export async function GET(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.orders");
    const params = req.nextUrl.searchParams;

    const rawLimit = Number(params.get("limit") ?? "20");
    const limit = Number.isFinite(rawLimit)
      ? Math.min(100, Math.max(1, Math.floor(rawLimit)))
      : 20;
    const cursor = params.get("cursor");
    const status = params.get("status");
    const channel = params.get("channel");

    let query = ctx.admin.from("orders").select("*, order_items(*)");

    if (ctx.role === "user") {
      query = query.eq("customer_id", ctx.userId);
    } else if (ctx.role === "kasir") {
      // Kasir melihat pesanan yang ditanganinya serta semua pesanan online.
      query = query.or(`cashier_id.eq.${ctx.userId},channel.eq.online`);
    }

    if (cursor) query = query.lt("created_at", cursor);
    if (status) query = query.eq("order_status", status);
    if (channel) query = query.eq("channel", channel);

    const { data, error } = await query
      .order("created_at", { ascending: false })
      .limit(limit + 1);
    if (error) throw new HttpError(error.message, 500);

    const rows = data ?? [];
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const next_cursor = hasMore ? (items[items.length - 1]?.created_at ?? null) : null;

    return ok({ items, next_cursor });
  })(request);
}
