import type { NextRequest } from "next/server";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";
import { profileSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";


const PROFILE_FIELDS = "id, display_name, username, role, phone, avatar_url, is_active";

export async function GET(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.account");

    const { data, error } = await ctx.userClient
      .from("profiles")
      .select(PROFILE_FIELDS)
      .eq("id", ctx.userId)
      .maybeSingle();
    if (error || !data) throw new HttpError("Profil tidak ditemukan", 404);

    return ok(data);
  })(request);
}

export async function PATCH(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req, "store.account");
    const body = await parseBody(req, profileSchema);

    const { data, error } = await ctx.userClient
      .from("profiles")
      .update({ display_name: body.display_name, phone: body.phone ?? null })
      .eq("id", ctx.userId)
      .select(PROFILE_FIELDS)
      .maybeSingle();
    if (error) throw new HttpError(error.message, 422);
    if (!data) throw new HttpError("Profil tidak ditemukan", 404);

    return ok(data);
  })(request);
}
