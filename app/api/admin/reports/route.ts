import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError } from "@/lib/server/http";
import { lineTotal } from "@/lib/calculations";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

type Range = "today" | "yesterday" | "7d" | "30d" | "month" | "custom";

function startOfUtcDay(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

function resolveRange(req: NextRequest): { label: Range; start: Date; end: Date } {
  const params = req.nextUrl.searchParams;
  const range = (params.get("range") ?? "7d") as Range;
  const now = new Date();
  const today = startOfUtcDay(now);

  switch (range) {
    case "today":
      return { label: range, start: today, end: new Date(today.getTime() + 86_400_000) };
    case "yesterday":
      return {
        label: range,
        start: new Date(today.getTime() - 86_400_000),
        end: today,
      };
    case "7d":
      return { label: range, start: new Date(today.getTime() - 6 * 86_400_000), end: new Date(today.getTime() + 86_400_000) };
    case "30d":
      return { label: range, start: new Date(today.getTime() - 29 * 86_400_000), end: new Date(today.getTime() + 86_400_000) };
    case "month":
      return {
        label: range,
        start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
        end: new Date(today.getTime() + 86_400_000),
      };
    case "custom": {
      const from = params.get("from");
      const to = params.get("to");
      if (!from || !to) throw new HttpError("from and to are required for a custom range", 400);
      const start = new Date(from);
      const endDate = new Date(to);
      if (Number.isNaN(start.getTime()) || Number.isNaN(endDate.getTime())) {
        throw new HttpError("Invalid from/to date", 400);
      }
      return {
        label: range,
        start,
        // `to` is inclusive at day precision.
        end: new Date(endDate.getTime() + 86_400_000),
      };
    }
    default:
      throw new HttpError("Invalid range", 400);
  }
}

export const GET = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "admin.reports");
  const { label, start, end } = resolveRange(req);

  const { data: orders, error } = await ctx.admin
    .from("orders")
    .select(
      "id, order_number, customer_id, channel, grand_total, order_status, payment_status, created_at, payments(provider, transaction_status), order_items(product_id, product_name, quantity, unit_price, discount_total, line_total)"
    )
    .gte("created_at", start.toISOString())
    .lt("created_at", end.toISOString())
    .order("created_at", { ascending: false })
    .limit(10_000);
  if (error) throw new HttpError(error.message, 500);

  const rows = orders ?? [];
  const paid = rows.filter((order) => order.payment_status === "PAID");
  const revenue = paid.reduce((sum, order) => sum + Number(order.grand_total ?? 0), 0);
  const pendingCount = rows.filter((order) => order.payment_status === "PENDING").length;
  const cancelledCount = rows.filter(
    (order) => order.payment_status === "CANCELLED" || order.order_status === "CANCELLED"
  ).length;
  const customerCount = new Set(
    rows.map((order) => order.customer_id).filter((value): value is string => Boolean(value))
  ).size;

  const dailyMap = new Map<string, { date: string; revenue: number; orders: number }>();
  for (const order of paid) {
    const date = String(order.created_at ?? "").slice(0, 10);
    if (!date) continue;
    const entry = dailyMap.get(date) ?? { date, revenue: 0, orders: 0 };
    entry.revenue += Number(order.grand_total ?? 0);
    entry.orders += 1;
    dailyMap.set(date, entry);
  }
  const daily = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

  const productMap = new Map<
    number,
    { id: number; name: string; product_name: string; quantity: number; revenue: number }
  >();
  for (const order of paid) {
    const items = Array.isArray(order.order_items) ? order.order_items : [];
    for (const item of items) {
      if (item.product_id === null || item.product_id === undefined) continue;
      const id = Number(item.product_id);
      const entry = productMap.get(id) ?? {
        id,
        name: String(item.product_name ?? "Produk"),
        product_name: String(item.product_name ?? "Produk"),
        quantity: 0,
        revenue: 0,
      };
      entry.quantity += Number(item.quantity ?? 0);
      // Stored unit prices are authoritative; discount is applied server-side.
      entry.revenue += lineTotal(
        Number(item.unit_price ?? 0),
        Number(item.quantity ?? 0),
        Number(item.discount_total ?? 0)
      );
      productMap.set(id, entry);
    }
  }
  const topProducts = Array.from(productMap.values())
    .sort((a, b) => b.revenue - a.revenue || b.quantity - a.quantity)
    .slice(0, 10);

  const productIds = new Set<number>();
  for (const order of rows) {
    const items = Array.isArray(order.order_items) ? order.order_items : [];
    for (const item of items) {
      if (item.product_id !== null && item.product_id !== undefined) {
        productIds.add(Number(item.product_id));
      }
    }
  }

  const posOrders = rows.filter((order) => order.channel === "pos");
  const onlineOrders = rows.filter((order) => order.channel !== "pos");
  const channelRevenue = (list: typeof rows) =>
    list.filter((order) => order.payment_status === "PAID").reduce(
      (sum, order) => sum + Number(order.grand_total ?? 0),
      0
    );

  const { data: stockRows, error: stockError } = await ctx.admin
    .from("inventory")
    .select("product_id, on_hand, reserved, products(id, nama, harga, sku, stok, min_stock)")
    .order("product_id", { ascending: true })
    .limit(10_000);
  if (stockError) throw new HttpError(stockError.message, 500);

  const lowStock = (stockRows ?? [])
    .map((row) => {
      const product = Array.isArray(row.products) ? row.products[0] : row.products;
      const available = Number(row.on_hand ?? 0) - Number(row.reserved ?? 0);
      return {
        ...(product ?? {}),
        id: Number(row.product_id),
        stok: available,
        on_hand: Number(row.on_hand ?? 0),
        reserved: Number(row.reserved ?? 0),
        min_stock: Number(product?.min_stock ?? 0),
      };
    })
    .filter((item) => item.stok <= item.min_stock)
    .slice(0, 10);

  const recentOrders = rows.slice(0, 10).map((order) => ({
    id: order.id,
    order_number: order.order_number,
    customer_id: order.customer_id,
    channel: order.channel,
    grand_total: Number(order.grand_total ?? 0),
    order_status: order.order_status,
    payment_status: order.payment_status,
    created_at: order.created_at,
  }));

  return ok({
    range: { label, from: start.toISOString(), to: end.toISOString() },
    summary: {
      revenue,
      orders: rows.length,
      customers: customerCount,
      products: productIds.size,
      pending_payments: pendingCount,
      cancelled: cancelledCount,
      aov: rows.length ? Math.round(revenue / rows.length) : 0,
    },
    revenue,
    order_count: rows.length,
    pending_count: pendingCount,
    cancelled_count: cancelledCount,
    customer_count: customerCount,
    product_count: productIds.size,
    pos_orders: posOrders.length,
    online_orders: onlineOrders.length,
    by_channel: [
      { channel: "pos", orders: posOrders.length, revenue: channelRevenue(posOrders) },
      { channel: "online", orders: onlineOrders.length, revenue: channelRevenue(onlineOrders) },
    ],
    daily,
    top_products: topProducts,
    low_stock: lowStock,
    recent_orders: recentOrders,
  });
});
