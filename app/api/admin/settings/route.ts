import type { NextRequest } from "next/server";
import { withRoute, authorize, ok, HttpError, parseBody } from "@/lib/server/http";
import { storeSettingsSchema } from "@/lib/validations";
import { getAnonClient } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";


export const runtime = "nodejs";

export const GET = withRoute(async (_req: NextRequest) => {
  const { data, error } = await getAnonClient()
    .from("store_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw new HttpError(error.message, 500);
  if (!data) throw new HttpError("Store settings not found", 404);

  return ok(data);
});

export const PATCH = withRoute(async (req: NextRequest) => {
  const ctx = await authorize(req, "admin.settings");
  const patch = await parseBody(req, storeSettingsSchema.partial());

  const { data: before, error: lookupError } = await ctx.admin
    .from("store_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();
  if (lookupError) throw new HttpError(lookupError.message, 500);
  if (!before) throw new HttpError("Store settings not found", 404);

  const payload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) payload[key] = value;
  }
  if (Object.keys(payload).length === 0) throw new HttpError("No settings fields to update", 400);

  const { data: row, error } = await ctx.admin
    .from("store_settings")
    .update(payload)
    .eq("id", 1)
    .select("*")
    .single();
  if (error || !row) throw new HttpError(error?.message ?? "Failed to update settings", 400);

  await ctx.admin.from("audit_logs").insert({
    actor_id: ctx.userId,
    action: "settings.update",
    entity: "store_settings",
    entity_id: "1",
    before_data: before,
    after_data: row,
  });

  return ok(row);
});
