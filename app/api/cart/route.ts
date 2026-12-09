import type { NextRequest } from "next/server";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";
import { cartItemSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";


type Joined<T> = T | T[] | null | undefined;

function single<T>(value: Joined<T>): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

type CartProduct = {
  id: number;
  nama: string;
  harga: number;
  foto_url: string | null;
  sku: string | null;
  stok: number;
} | null;

type CartVariant = {
  id: string;
  name: string;
  price_adjustment: number;
} | null;

export async function GET(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.cart");

    const { data: cart, error: cartError } = await ctx.userClient
      .from("carts")
      .select("id")
      .eq("customer_id", ctx.userId)
      .maybeSingle();
    if (cartError) throw new HttpError(cartError.message, 500);
    if (!cart) return ok([]);

    const { data, error } = await ctx.userClient
      .from("cart_items")
      .select(
        "id, product_id, variant_id, quantity, product:products(id, nama, harga, foto_url, sku, stok), variant:product_variants(id, name, price_adjustment)"
      )
      .eq("cart_id", cart.id)
      .order("created_at", { ascending: true });
    if (error) throw new HttpError(error.message, 500);

    const items = (data ?? []).map((item) => {
      const product = single<CartProduct>(item.product);
      const variant = single<CartVariant>(item.variant);
      const unit_price = (product?.harga ?? 0) + (variant?.price_adjustment ?? 0);
      return {
        id: item.id,
        product_id: item.product_id,
        variant_id: item.variant_id,
        quantity: item.quantity,
        product,
        variant,
        unit_price,
        line_total: unit_price * item.quantity,
      };
    });

    return ok(items);
  })(request);
}

export async function POST(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.cart");
    const body = await parseBody(req, cartItemSchema);

    // add_to_cart bergantung pada auth.uid() (ensure_cart), jadi dipanggil
    // dengan token pengguna, bukan service role.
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
  })(request);
}
