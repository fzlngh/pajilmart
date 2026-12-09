import type { NextRequest } from "next/server";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";
import { cancelOrderSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";


const cancelBodySchema = cancelOrderSchema.omit({ order_id: true });

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.orders");

    // Body bersifat opsional; jika tidak ada, gunakan objek kosong.
    const rawBody = await req.clone().text();
    const body = rawBody.trim()
      ? await parseBody(req, cancelBodySchema)
      : { reason: null };

    // cancel_order_v2 memeriksa auth.uid()/is_staff(), jadi gunakan sesi user.
    const { error } = await ctx.userClient.rpc("cancel_order_v2", {
      p_order_id: id,
      p_reason: body.reason ?? null,
    });
    if (error) {
      const status =
        error.code === "42501"
          ? 403
          : error.code === "P0002"
            ? 404
            : 400;
      throw new HttpError(error.message, status);
    }

    return ok({ ok: true });
  })(request);
}
