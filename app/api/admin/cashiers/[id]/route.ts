import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError, parseBody } from "@/lib/server/http";
import { updateCashierSchema } from "@/lib/validations";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

async function idFromRequest(context: RouteContext): Promise<string> {
  return (await context.params).id;
}

export const PATCH = withRoute(async (req: NextRequest, context: RouteContext) => {
  const ctx = await authorize(req, "admin.cashiers");
  const id = await idFromRequest(context);
  const body = await parseBody(req, updateCashierSchema);
  if (body.user_id !== id) throw new HttpError("user_id does not match the cashier id", 400);

  const { data: before, error: lookupError } = await ctx.admin
    .from("profiles")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (lookupError) throw new HttpError(lookupError.message, 500);
  if (!before) throw new HttpError("Cashier not found", 404);

  // Keep at least one active admin so the store can never be locked out.
  if (body.is_active === false && before.role === "admin" && before.is_active) {
    const { count, error: countError } = await ctx.admin
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "admin")
      .eq("is_active", true);
    if (countError) throw new HttpError(countError.message, 500);
    if ((count ?? 0) <= 1) throw new HttpError("Cannot deactivate the last active admin", 409);
  }

  const patch: Record<string, unknown> = {};
  if (body.full_name !== undefined) patch.display_name = body.full_name;
  if (body.role !== undefined) patch.role = body.role;
  if (body.is_active !== undefined) patch.is_active = body.is_active;

  const { data: row, error } = patch.display_name || patch.role || patch.is_active !== undefined
    ? await ctx.admin.from("profiles").update(patch).eq("id", id).select("*").single()
    : { data: before, error: null };
  if (error || !row) throw new HttpError(error?.message ?? "Failed to update cashier", 400);

  // Revoking/allowing access at the Auth layer keeps existing sessions from lingering.
  if (body.is_active === false) {
    const { error: banError } = await ctx.admin.auth.admin.updateUserById(id, {
      ban_duration: "876000h",
    });
    if (banError) throw new HttpError(banError.message, 500);
  } else if (body.is_active === true) {
    const { error: unbanError } = await ctx.admin.auth.admin.updateUserById(id, {
      ban_duration: "none",
    });
    if (unbanError) throw new HttpError(unbanError.message, 500);
  }

  await ctx.admin.from("audit_logs").insert({
    actor_id: ctx.userId,
    action: "cashier.update",
    entity: "profiles",
    entity_id: id,
    before_data: before,
    after_data: row,
  });

  return ok(row);
});
