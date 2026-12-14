import type { NextRequest } from "next/server";
import { z } from "zod";
import { authorize, HttpError, ok, parseBody, withRoute } from "@/lib/server/http";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export const PATCH = withRoute(async (req: NextRequest, context: RouteContext) => {
  const ctx = await authorize(req, "admin.products");
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) throw new HttpError("ID kategori tidak valid.", 400);
  const { is_active: isActive } = await parseBody(
    req,
    z.object({ is_active: z.boolean() })
  );
  const { data: category, error } = await ctx.admin
    .from("categories")
    .update({ is_active: isActive })
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (error) throw new HttpError(error.message, 500);
  if (!category) throw new HttpError("Kategori tidak ditemukan.", 404);
  return ok(category);
});
