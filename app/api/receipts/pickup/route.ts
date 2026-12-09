import type { NextRequest } from "next/server";
import { z } from "zod";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";

export const dynamic = "force-dynamic";


const pickupSchema = z.object({
  token: z.string().trim().min(1).max(128),
});

export async function POST(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "pos.receipts");
    const body = await parseBody(req, pickupSchema);

    // verify_pickup_token memeriksa is_staff() dari auth.uid(), jadi harus
    // dipanggil dengan sesi kasir/admin yang bersangkutan.
    const { data, error } = await ctx.userClient.rpc("verify_pickup_token", {
      p_token: body.token,
    });
    if (error) {
      const status = error.code === "42501" ? 403 : 422;
      throw new HttpError(error.message, status);
    }

    return ok(data);
  })(request);
}
