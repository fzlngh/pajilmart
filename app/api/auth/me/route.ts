import type { NextRequest } from "next/server";
import { authorize, HttpError, ok, withRoute } from "@/lib/server/http";

export const dynamic = "force-dynamic";


export async function GET(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const ctx = await authorize(req);

    const { data: profile, error } = await ctx.admin
      .from("profiles")
      .select("id, display_name, username, role, phone, avatar_url, is_active")
      .eq("id", ctx.userId)
      .maybeSingle();
    if (error || !profile) throw new HttpError("Profil tidak ditemukan", 404);

    const { data: authUser, error: authError } = await ctx.admin.auth.admin.getUserById(
      ctx.userId
    );
    if (authError || !authUser.user) throw new HttpError("Akun tidak ditemukan", 404);

    return ok({ ...profile, email: authUser.user.email ?? null });
  })(request);
}
