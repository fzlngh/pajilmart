import type { NextRequest } from "next/server";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";
import { cartItemSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";

// POST /api/cart/items — add or increment an item in the caller's cart.
// The UI posts here; /api/cart remains the read endpoint (plus a POST alias).
export const POST = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "store.cart");
  const body = await parseBody(req, cartItemSchema);

  // add_to_cart depends on auth.uid() (ensure_cart), so it is called with the
  // user's token instead of the service-role client.
  const { data: itemId, error } = await ctx.userClient.rpc("add_to_cart", {
    p_product_id: body.product_id,
    p_variant_id: body.variant_id ?? null,
    p_quantity: body.quantity,
  });
  if (error) {
    const status = error.code === "P0002" ? 404 : error.code === "22000" ? 409 : 422;
    throw new HttpError(error.message, status);
  }

  return ok({ item_id: itemId });
});
