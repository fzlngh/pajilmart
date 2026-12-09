import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError } from "@/lib/server/http";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

function intParam(req: NextRequest, name: string, fallback: number, min: number, max: number): number {
  const raw = req.nextUrl.searchParams.get(name);
  if (raw === null || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new HttpError(`${name} must be a number`, 400);
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export const GET = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "admin.audit");
  const entity = req.nextUrl.searchParams.get("entity")?.trim() ?? "";
  const actorId = req.nextUrl.searchParams.get("actor_id")?.trim() ?? "";
  const limit = intParam(req, "limit", 50, 1, 100);
  const offset = intParam(req, "offset", 0, 0, 1_000_000);

  let query = ctx.admin.from("audit_logs").select("*", { count: "exact" });
  if (entity) query = query.eq("entity", entity);
  if (actorId) query = query.eq("actor_id", actorId);

  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) throw new HttpError(error.message, 500);

  return ok({ items: data ?? [], total: count ?? 0 });
});
