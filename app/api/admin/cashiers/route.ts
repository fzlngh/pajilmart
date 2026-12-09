import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError, parseBody } from "@/lib/server/http";
import { createCashierSchema } from "@/lib/validations";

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
  const ctx = await authorize(req, "admin.cashiers");
  const limit = intParam(req, "limit", 100, 1, 200);
  const offset = intParam(req, "offset", 0, 0, 1_000_000);

  const { data, error, count } = await ctx.admin
    .from("profiles")
    .select("id, display_name, username, role, is_active, created_at", { count: "exact" })
    .in("role", ["admin", "kasir"])
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) throw new HttpError(error.message, 500);

  return ok({ items: data ?? [], total: count ?? 0 });
});

export const POST = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "admin.cashiers");
  const body = await parseBody(req, createCashierSchema);
  const email = body.email.trim().toLowerCase();

  const { data: duplicate } = await ctx.admin
    .from("profiles")
    .select("id")
    .eq("username", body.username)
    .maybeSingle();
  if (duplicate) throw new HttpError("Username is already in use", 409);

  // The DB trigger creates a profile with role 'user' from the metadata below.
  const { data: created, error: createError } = await ctx.admin.auth.admin.createUser({
    email,
    password: body.password,
    email_confirm: true,
    user_metadata: {
      display_name: body.full_name,
      full_name: body.full_name,
      username: body.username,
    },
  });
  if (createError || !created.user) {
    const conflict =
      createError?.status === 422 ||
      /already|registered|exists|duplicate/i.test(createError?.message ?? "");
    throw new HttpError(
      conflict ? "Email is already registered" : createError?.message ?? "Failed to create cashier",
      409
    );
  }

  const userId = created.user.id;
  const { data: profile, error: profileError } = await ctx.admin
    .from("profiles")
    .update({ role: body.role, display_name: body.full_name, username: body.username })
    .eq("id", userId)
    .select("id, display_name, username, role, is_active")
    .maybeSingle();
  if (profileError || !profile) {
    await ctx.admin.auth.admin.deleteUser(userId);
    throw new HttpError("Failed to assign the cashier profile", 409);
  }

  await ctx.admin.from("audit_logs").insert({
    actor_id: ctx.userId,
    action: "cashier.create",
    entity: "profiles",
    entity_id: userId,
    after_data: { ...profile, email },
  });

  return ok({ id: userId, email, role: body.role }, {}, 201);
});
