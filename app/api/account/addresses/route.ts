import type { NextRequest } from "next/server";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";
import { addressSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";


export async function GET(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.account");

    const { data, error } = await ctx.userClient
      .from("customer_addresses")
      .select("*")
      .eq("customer_id", ctx.userId)
      .order("created_at", { ascending: false });
    if (error) throw new HttpError(error.message, 500);

    return ok(data ?? []);
  })(request);
}

export async function POST(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.account");
    const body = await parseBody(req, addressSchema);

    if (body.is_default) {
      // Indeks unik hanya mengizinkan satu alamat utama per pelanggan.
      const { error: unsetError } = await ctx.admin
        .from("customer_addresses")
        .update({ is_default: false })
        .eq("customer_id", ctx.userId)
        .eq("is_default", true);
      if (unsetError) throw new HttpError(unsetError.message, 500);
    }

    const { data, error } = await ctx.userClient
      .from("customer_addresses")
      .insert({
        customer_id: ctx.userId,
        label: body.label,
        recipient_name: body.recipient_name,
        phone: body.phone,
        address_line: body.address_line,
        city: body.city,
        postal_code: body.postal_code,
        location_place_id: body.location_place_id ?? null,
        latitude: body.latitude ?? null,
        longitude: body.longitude ?? null,
        is_default: body.is_default ?? false,
      })
      .select("*")
      .single();
    if (error) throw new HttpError(error.message, error.code === "23505" ? 409 : 422);

    return ok(data);
  })(request);
}
