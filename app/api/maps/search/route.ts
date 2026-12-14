import type { NextRequest } from "next/server";
import { authorize, HttpError, ok, withRoute } from "@/lib/server/http";
import { searchAddresses } from "@/lib/openstreetmap";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = withRoute(async (req: NextRequest) => {
  await authorize(req, "store.account");
  const query = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (query.length < 3) throw new HttpError("Masukkan minimal 3 karakter untuk mencari alamat.", 422);
  if (query.length > 200) throw new HttpError("Pencarian alamat terlalu panjang.", 422);

  try {
    return ok(await searchAddresses(query));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Pencarian OpenStreetMap gagal.";
    throw new HttpError(message, message.includes("HTTP") ? 502 : 503);
  }
});
