import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType } from "zod";
import { getAdminClient, getUserClient } from "@/lib/supabase-server";
import { requirePermission, type Permission } from "@/lib/permissions";
import type { ApiResponse, Role } from "@/lib/types";

export class HttpError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function requestId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `req_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

export function ok<T>(data: T, meta: Record<string, unknown> = {}, status = 200) {
  return NextResponse.json<ApiResponse<T>>(
    { data, error: null, meta: { request_id: requestId(), ...meta } },
    { status }
  );
}

export function fail(message: string, status = 400, meta: Record<string, unknown> = {}) {
  return NextResponse.json<ApiResponse<null>>(
    { data: null, error: message, meta: { request_id: requestId(), ...meta } },
    { status }
  );
}

export interface RequestContext {
  userId: string;
  role: Role;
  name: string;
  token: string;
  requestId: string;
  admin: ReturnType<typeof getAdminClient>;
  userClient: ReturnType<typeof getUserClient>;
}

function extractToken(req: NextRequest): string {
  const header = req.headers.get("authorization") ?? "";
  if (header.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  return req.cookies.get("sb-access-token")?.value ?? "";
}

export async function authorize(
  req: NextRequest,
  permission?: Permission
): Promise<RequestContext> {
  const token = extractToken(req);
  if (!token) throw new HttpError("Authentication required", 401);

  const admin = getAdminClient();
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new HttpError("Invalid or expired session", 401);

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("id, display_name, role, is_active")
    .eq("id", data.user.id)
    .maybeSingle();

  if (profileError || !profile || !profile.is_active) {
    throw new HttpError("Active profile not found", 403);
  }

  const role = profile.role as Role;
  if (!["admin", "kasir", "user"].includes(role)) {
    throw new HttpError("Invalid role", 403);
  }
  if (permission) requirePermission(role, permission);

  return {
    userId: data.user.id,
    role,
    name: profile.display_name,
    token,
    requestId: requestId(),
    admin,
    userClient: getUserClient(token),
  };
}

export async function parseBody<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError("Request body must be valid JSON", 400);
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new HttpError(validationMessage(result.error), 422);
  }
  return result.data;
}

export function validationMessage(error: ZodError): string {
  const first = error.issues[0];
  if (!first) return "Invalid input";
  return `${first.path.join(".") || "body"}: ${first.message}`;
}

export function withRoute<Args extends [] | [context: unknown]>(
  handler: (req: NextRequest, ...args: Args) => Promise<NextResponse>
): (req: NextRequest, ...args: Args) => Promise<NextResponse> {
  return async (req: NextRequest, ...args: Args) => {
    try {
      return await handler(req, ...args);
    } catch (error) {
      if (error instanceof HttpError) return fail(error.message, error.status);
      if (error instanceof ZodError) return fail(validationMessage(error), 422);
      const status = (error as { status?: number })?.status;
      if (status === 403) return fail("Forbidden", 403);
      console.error("[api]", error);
      const message = error instanceof Error ? error.message : "Internal server error";
      return fail(message, 500);
    }
  };
}

export function requireSearchParam(req: NextRequest, name: string): string {
  const value = req.nextUrl.searchParams.get(name);
  if (!value) throw new HttpError(`${name} is required`, 400);
  return value;
}
