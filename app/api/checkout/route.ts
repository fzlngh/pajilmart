import type { NextRequest } from "next/server";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";
import { checkoutSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";


export async function POST(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.checkout");
    const body = await parseBody(req, checkoutSchema);

    // create_order membaca auth.uid() dan membatasi peran 'user', jadi RPC
    // ini wajib dipanggil dengan token pengguna.
    const { data: orderId, error } = await ctx.userClient.rpc("create_order", {
      p_items: body.items,
      p_fulfillment: body.fulfillment_type,
      p_address_id: body.address_id ?? null,
      p_coupon_code: body.coupon_code ?? null,
      p_idempotency_key: body.idempotency_key,
      p_notes: body.notes ?? null,
    });
    if (error) {
      const status =
        error.code === "42501" ? 403 : error.code === "P0002" ? 404 : 422;
      throw new HttpError(error.message, status);
    }

    const { data: order, error: orderError } = await ctx.admin
      .from("orders")
      .select("order_number, grand_total")
      .eq("id", orderId)
      .maybeSingle();
    if (orderError || !order) throw new HttpError("Pesanan tidak ditemukan", 404);

    return ok({
      order_id: orderId,
      order_number: order.order_number,
      grand_total: order.grand_total,
    });
  })(request);
}
