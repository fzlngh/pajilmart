import type { NextRequest } from "next/server";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";
import { checkoutPreviewSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";


export async function POST(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.checkout");
    const body = await parseBody(req, checkoutPreviewSchema);

    // calculate_order_totals memeriksa alamat milik auth.uid(), jadi harus
    // dipanggil dengan sesi pengguna.
    const { data, error } = await ctx.userClient.rpc("calculate_order_totals", {
      p_items: body.items,
      p_fulfillment: body.fulfillment_type,
      p_address_id: body.address_id ?? null,
      p_coupon_code: body.coupon_code ?? null,
    });
    if (error) {
      const status =
        error.code === "P0002" ? 404 : error.code === "42501" ? 403 : 422;
      throw new HttpError(error.message, status);
    }

    return ok(data);
  })(request);
}
