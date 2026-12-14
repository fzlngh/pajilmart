import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError, parseBody } from "@/lib/server/http";
import { categorySchema } from "@/lib/validations";
import { getAnonClient } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

export const GET = withRoute(async (req: NextRequest) => {
  const includeInactive = req.nextUrl.searchParams.get("active") === "false";
  const client = includeInactive
    ? (await authorize(req, "admin.products")).admin
    : getAnonClient();
  let query = client
    .from("categories")
    .select("*", { count: "exact" });
  if (!includeInactive) query = query.eq("is_active", true);
  const { data, error, count } = await query.order("name", { ascending: true });
  if (error) throw new HttpError(error.message, 500);

  return ok({ items: data ?? [], total: count ?? 0 });
});

export const POST = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "admin.products");
  const body = await parseBody(req, categorySchema);

  const { data: row, error } = await ctx.admin
    .from("categories")
    .insert({
      name: body.name,
      slug: body.slug,
      description: body.description ?? null,
      parent_id: body.parent_id ?? null,
      is_active: body.is_active ?? true,
    })
    .select("*")
    .single();
  if (error?.code === "23505") throw new HttpError("Nama atau slug kategori sudah digunakan.", 409);
  if (error || !row) throw new HttpError(error?.message ?? "Failed to create category", 400);

  return ok(row, {}, 201);
});
