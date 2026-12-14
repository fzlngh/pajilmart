import type { NextRequest } from "next/server";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";
import { checkoutSchema } from "@/lib/validations";
import { drivingDistanceMeters } from "@/lib/openstreetmap";

export const dynamic = "force-dynamic";


export async function POST(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.checkout");
    if (ctx.role !== "user") throw new HttpError("Hanya pelanggan yang dapat checkout.", 403);
    const body = await parseBody(req, checkoutSchema);

    let deliveryDistanceKm: number | null = null;
    if (body.fulfillment_type === "delivery") {
      if (!body.address_id) throw new HttpError("Alamat pengiriman wajib dipilih.", 422);
      const [{ data: address, error: addressError }, { data: settings, error: settingsError }] =
        await Promise.all([
          ctx.admin
            .from("customer_addresses")
            .select("id, customer_id, latitude, longitude")
            .eq("id", body.address_id)
            .maybeSingle(),
          ctx.admin
            .from("store_settings")
            .select("shipping_origin_latitude, shipping_origin_longitude")
            .eq("id", 1)
            .maybeSingle(),
        ]);
      if (addressError || settingsError) throw new HttpError(addressError?.message ?? settingsError?.message ?? "Gagal membaca rute pengiriman.", 500);
      if (!address || address.customer_id !== ctx.userId) throw new HttpError("Alamat pengiriman tidak ditemukan.", 404);
      if (address.latitude == null || address.longitude == null) {
        throw new HttpError("Pilih ulang alamat dari OpenStreetMap sebelum checkout.", 422);
      }
      if (settings?.shipping_origin_latitude == null || settings.shipping_origin_longitude == null) {
        throw new HttpError("Lokasi asal toko belum diatur oleh admin.", 422);
      }
      let route: Awaited<ReturnType<typeof drivingDistanceMeters>>;
      try {
        route = await drivingDistanceMeters(
          { latitude: settings.shipping_origin_latitude, longitude: settings.shipping_origin_longitude },
          { latitude: address.latitude, longitude: address.longitude }
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : "Perhitungan rute OpenStreetMap gagal.";
        throw new HttpError(message, message.includes("HTTP") ? 502 : 503);
      }
      deliveryDistanceKm = Math.round((route.distanceMeters / 1000) * 100) / 100;
      if (deliveryDistanceKm > 1000) {
        throw new HttpError("Alamat pengiriman berada di luar jangkauan maksimum 1000 km.", 422);
      }
    }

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

    if (deliveryDistanceKm !== null) {
      const { error: quoteError } = await ctx.admin.rpc("apply_order_shipping_quote", {
        p_order_id: orderId,
        p_customer_id: ctx.userId,
        p_distance_km: deliveryDistanceKm,
      });
      if (quoteError) {
        throw new HttpError(
          `Pesanan dibuat, tetapi ongkir otomatis belum dapat diterapkan: ${quoteError.message}. Silakan coba checkout kembali.`,
          503
        );
      }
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
