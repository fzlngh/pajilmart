import type { NextRequest } from "next/server";
import { z } from "zod";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";
import { addressSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";


const patchSchema = addressSchema.partial() satisfies z.ZodType;

type RouteContext = { params: Promise<{ id: string }> };

async function assertOwnership(
  ctx: Awaited<ReturnType<typeof authorize>>,
  id: string
) {
  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) throw new HttpError("ID alamat tidak valid", 400);

  const { data: address, error } = await ctx.admin
    .from("customer_addresses")
    .select("id, customer_id")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new HttpError(error.message, 500);
  if (!address) throw new HttpError("Alamat tidak ditemukan", 404);
  if (address.customer_id !== ctx.userId) throw new HttpError("Forbidden", 403);
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.account");
    await assertOwnership(ctx, id);

    const body = await parseBody(req, patchSchema);
    if (Object.keys(body).length === 0) {
      throw new HttpError("Tidak ada data yang diperbarui", 400);
    }

    if (body.is_default === true) {
      const { error: unsetError } = await ctx.admin
        .from("customer_addresses")
        .update({ is_default: false })
        .eq("customer_id", ctx.userId)
        .eq("is_default", true)
        .neq("id", id);
      if (unsetError) throw new HttpError(unsetError.message, 500);
    }

    const { data, error } = await ctx.userClient
      .from("customer_addresses")
      .update({
        label: body.label,
        recipient_name: body.recipient_name,
        phone: body.phone,
        address_line: body.address_line,
        city: body.city,
        postal_code: body.postal_code,
        location_place_id: body.location_place_id,
        latitude: body.latitude,
        longitude: body.longitude,
        is_default: body.is_default,
      })
      .eq("id", id)
      .eq("customer_id", ctx.userId)
      .select("*")
      .maybeSingle();
    if (error) throw new HttpError(error.message, error.code === "23505" ? 409 : 422);

    return ok(data);
  })(request);
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.account");
    await assertOwnership(ctx, id);

    const { error } = await ctx.userClient
      .from("customer_addresses")
      .delete()
      .eq("id", id)
      .eq("customer_id", ctx.userId);
    if (error) throw new HttpError(error.message, 500);

    return ok({ ok: true });
  })(request);
}
