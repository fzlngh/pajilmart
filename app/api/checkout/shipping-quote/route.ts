import type { NextRequest } from "next/server";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";
import { shippingQuoteSchema } from "@/lib/validations";
import { drivingDistanceMeters } from "@/lib/openstreetmap";
import { estimateShippingCost } from "@/lib/calculations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const POST = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "store.checkout");
  if (ctx.role !== "user") throw new HttpError("Hanya pelanggan yang dapat meminta ongkir.", 403);
  const body = await parseBody(req, shippingQuoteSchema);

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
  if (addressError || settingsError) throw new HttpError(addressError?.message ?? settingsError?.message ?? "Gagal membaca alamat/rute.", 500);
  if (!address || address.customer_id !== ctx.userId) throw new HttpError("Alamat pengiriman tidak ditemukan.", 404);
  if (address.latitude == null || address.longitude == null) {
    throw new HttpError("Pilih ulang alamat dari OpenStreetMap untuk menghitung ongkir.", 422);
  }
  if (settings?.shipping_origin_latitude == null || settings.shipping_origin_longitude == null) {
    throw new HttpError("Lokasi asal toko belum diatur. Hubungi admin toko.", 422);
  }

  const { data: totals, error: totalsError } = await ctx.userClient.rpc("calculate_order_totals", {
    p_items: body.items,
    p_fulfillment: "delivery",
    p_address_id: body.address_id,
    p_coupon_code: body.coupon_code ?? null,
  });
  if (totalsError) throw new HttpError(totalsError.message, 422);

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
  const distanceKm = Math.round((route.distanceMeters / 1000) * 100) / 100;
  if (distanceKm > 1000) throw new HttpError("Alamat pengiriman berada di luar jangkauan maksimum 1000 km.", 422);
  const items = body.items.reduce((sum, item) => sum + item.quantity, 0);

  let freeShipping = false;
  const couponId = totals && typeof totals === "object" && "coupon_id" in totals
    ? totals.coupon_id
    : null;
  if (typeof couponId === "string") {
    const { data: coupon, error: couponError } = await ctx.admin
      .from("coupons")
      .select("type")
      .eq("id", couponId)
      .maybeSingle();
    if (couponError) throw new HttpError(couponError.message, 500);
    freeShipping = coupon?.type === "free_shipping";
  }

  return ok({
    distance_km: distanceKm,
    distance_meters: route.distanceMeters,
    duration: route.duration,
    shipping_cost: freeShipping ? 0 : estimateShippingCost(distanceKm, items),
    free_shipping: freeShipping,
  });
});
