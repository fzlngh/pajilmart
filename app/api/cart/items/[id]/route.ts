import type { NextRequest } from "next/server";
import { z } from "zod";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";

export const dynamic = "force-dynamic";


const quantitySchema = z.object({
  quantity: z.number().int().min(0).max(100000),
});

function itemIdFrom(params: { id: string }): string {
  const parsed = z.string().uuid().safeParse(params.id);
  if (!parsed.success) throw new HttpError("ID item keranjang tidak valid", 400);
  return parsed.data;
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const itemId = itemIdFrom(await params);
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.cart");
    const body = await parseBody(req, quantitySchema);

    const { error } = await ctx.userClient.rpc("update_cart_item", {
      p_item_id: itemId,
      p_quantity: body.quantity,
    });
    if (error) throw new HttpError(error.message, error.code === "42501" ? 403 : 422);

    return ok({ ok: true });
  })(request);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const itemId = itemIdFrom(await params);
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.cart");

    const { error } = await ctx.userClient.rpc("update_cart_item", {
      p_item_id: itemId,
      p_quantity: 0,
    });
    if (error) throw new HttpError(error.message, error.code === "42501" ? 403 : 422);

    return ok({ ok: true });
  })(request);
}
